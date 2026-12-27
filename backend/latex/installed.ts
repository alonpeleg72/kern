// Uses the TeX installed on the computer (MiKTeX, TeX Live, MacTeX), for whatever the bundled one lacks.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, relative, resolve } from 'node:path';
import type { LatexPicture, LatexRequest } from '../../shared/app.ts';
import { buildDocument, readError, readSize } from './document.ts';

/** Long enough for MiKTeX to fetch a package the first time it is used. */
const TIMEOUT = 120_000;
const FOLDERS = [...(process.env.PATH ?? '').split(delimiter), '/Library/TeX/texbin', '/usr/local/bin', '/usr/bin'];

/** A document reads and writes only in the folder made for it: otherwise it could show any file of the user. MiKTeX does not know TeX Live's settings, and has its own; what those let through, strangersIn finds. */
const CONFINED = { openin_any: 'p', openout_any: 'p', MIKTEX_CORE_ALLOWUNSAFEINPUTFILES: 'false', MIKTEX_CORE_ALLOWUNSAFEOUTPUTFILES: 'false' };

function find(program: string): string | null {
  const name = process.platform === 'win32' ? `${program}.exe` : program;
  return FOLDERS.filter(Boolean).map((folder) => join(folder, name)).find((path) => existsSync(path)) ?? null;
}

export const hasInstalledTex = () => !!(find('pdflatex') ?? find('xelatex'));

/** Whether an error of the bundled TeX may be due to something a full one has. */
export const mayNeedFullTex = (error: string) =>
  /not found|undefined|unknown|unicode|not loadable|not set up|unavailable|no output|could not typeset|capacity exceeded|I do not know/i.test(error);

/** What packages and fonts are made of. They are no secrets, and may be anywhere. */
const PARTS = /\.(sty|cls|clo|def|fd|ldf|ltx|fmt|tfm|vf|pfb|pfm|afm|enc|map|ttf|otf|ttc|tec)$/i;
/**
 * The files of the user that were read, from TeX's own record of what it opened. MiKTeX lets \openin read anything,
 * whatever its settings; then the picture is not shown, so that nobody gets it with the document.
 */
export function strangersIn(record: string, folder: string): string[] {
  const inside = (path: string) => { const way = relative(folder, path); return !way.startsWith('..') && !isAbsolute(way); };
  return [...record.matchAll(/^INPUT (.+?)\r?$/gm)].map(([, path]) => resolve(folder, path!))
    .filter((path) => !inside(path) && !PARTS.test(path) && !/[\\/]\.?miktex(-texmf)?[\\/]/i.test(path));
}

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
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'kern-tex-')));
  try {
    await writeFile(join(folder, 'input.tex'), buildDocument(complete, 'installed', setup ? (run) => `\\hbox{\\kernhebrew\\TeXXeTstate=1\\beginR ${run}\\endR}` : undefined));
    const output = await new Promise<string>((resolve, reject) => {
      execFile(program, ['-interaction=nonstopmode', '-halt-on-error', '-no-shell-escape', '-recorder', 'input.tex'], {
        cwd: folder, timeout: TIMEOUT, windowsHide: true, maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, ...CONFINED, max_print_line: '1000' },
      }, (error, stdout) => (error?.killed ? reject(new Error('LaTeX took too long')) : resolve(stdout)));
    });
    if (/^This is .*MiKTeX/.test(output)) {
      const record = await readFile(join(folder, 'input.fls'), 'utf8').catch(() => null);
      if (record === null || strangersIn(record, folder).length) throw new Error('This LaTeX reads a file of this computer, which documents may not do');
    }
    const pdf = await readFile(join(folder, 'input.pdf')).catch(() => null);
    const size = readSize(output);
    if (/^! /m.test(output) || !pdf || !size) throw new Error(readError(output));
    return { type: 'pdf', data: pdf.toString('base64'), ...size };
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
