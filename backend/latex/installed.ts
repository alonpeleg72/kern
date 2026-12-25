// Uses the TeX installed on the computer (MiKTeX, TeX Live, MacTeX), for whatever the bundled one lacks.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { LatexPicture, LatexRequest } from '../../shared/app.ts';
import { buildDocument, readError, readSize } from './document.ts';

/** Long enough for MiKTeX to fetch a package the first time it is used. */
const TIMEOUT = 120_000;
const FOLDERS = [...(process.env.PATH ?? '').split(delimiter), '/Library/TeX/texbin', '/usr/local/bin', '/usr/bin'];

function find(program: string): string | null {
  const name = process.platform === 'win32' ? `${program}.exe` : program;
  return FOLDERS.filter(Boolean).map((folder) => join(folder, name)).find((path) => existsSync(path)) ?? null;
}

export const hasInstalledTex = () => !!(find('pdflatex') ?? find('xelatex'));

/** Whether an error of the bundled TeX may be due to something a full one has. */
export const mayNeedFullTex = (error: string) =>
  /not found|undefined|unknown|unicode|not loadable|not set up|unavailable|no output|could not typeset|capacity exceeded|I do not know/i.test(error);

/** `fonts`: the folder with the fonts that ship with the app. */
export async function renderInstalled(request: LatexRequest, fonts: string): Promise<LatexPicture> {
  const everything = request.preamble + request.body;
  // XeTeX for system fonts and scripts beyond Latin. Not LuaTeX: its Lua could read and write any file.
  const modern = /fontspec|polyglossia|unicode-math|[^\u0000-\u024f\u2000-\u22ff]/.test(everything);
  // Hebrew works without any setup, unless the document brings its own.
  const setup = modern && /[\u0590-\u05FF]/.test(request.body) && !/fontspec|polyglossia|bidi/.test(everything);
  const files = 'Extension=.ttf,UprightFont=*-Regular,BoldFont=*-Bold,ItalicFont=*-Italic,BoldItalicFont=*-BoldItalic';
  const complete = setup ? { ...request, preamble: `\\usepackage{fontspec}\\newfontfamily\\kernhebrew[Path=${fonts.replaceAll('\\', '/')}/,${files}]{DavidLibre}\n${request.preamble}` } : request;
  const program = (modern ? find('xelatex') : null) ?? find('pdflatex') ?? find('xelatex');
  if (!program) throw new Error('No TeX is installed');
  const folder = await mkdtemp(join(tmpdir(), 'kern-tex-'));
  try {
    await writeFile(join(folder, 'input.tex'), buildDocument(complete, 'installed', setup ? (run) => `\\hbox{\\kernhebrew\\TeXXeTstate=1\\beginR ${run}\\endR}` : undefined));
    const output = await new Promise<string>((resolve, reject) => {
      execFile(program, ['-interaction=nonstopmode', '-halt-on-error', '-no-shell-escape', 'input.tex'], {
        cwd: folder, timeout: TIMEOUT, windowsHide: true, maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, openin_any: 'p', openout_any: 'p', max_print_line: '1000' },
      }, (error, stdout) => (error?.killed ? reject(new Error('LaTeX took too long')) : resolve(stdout)));
    });
    const pdf = await readFile(join(folder, 'input.pdf')).catch(() => null);
    const size = readSize(output);
    if (/^! /m.test(output) || !pdf || !size) throw new Error(readError(output));
    return { type: 'pdf', data: pdf.toString('base64'), ...size };
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
