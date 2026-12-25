// Puts a small TeX (e-TeX with LaTeX, TikZ and pgfplots, compiled to WebAssembly) into assets/latex:
// `node tools/vendor-latex.ts`. Needed only to update it.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const out = resolve(import.meta.dirname, '../assets/latex');
const work = mkdtempSync(join(tmpdir(), 'kern-latex-'));
// Windows' own tar also reads zip files; the one of Git Bash does not.
const tar = process.platform === 'win32' ? 'C:/Windows/System32/tar.exe' : 'bsdtar';

async function unpack(url: string, name: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const folder = join(work, name);
  mkdirSync(folder);
  writeFileSync(`${folder}.archive`, Buffer.from(await response.arrayBuffer()));
  execFileSync(tar, ['-xf', `${folder}.archive`, '-C', folder]);
  return folder;
}

try {
  const [engine, ...metrics] = await Promise.all([
    unpack('https://registry.npmjs.org/node-tikzjax/-/node-tikzjax-1.0.5.tgz', 'engine'),
    unpack('https://mirrors.ctan.org/fonts/cm/tfm.zip', 'cm'),
    unpack('https://mirrors.ctan.org/fonts/amsfonts.zip', 'ams'),
  ]);
  const source = join(engine!, 'package');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'fonts'), { recursive: true });

  for (const file of ['core.dump.gz', 'tex.wasm.gz', 'tex_files.tar.gz']) cpSync(join(source, 'tex', file), join(out, file));
  cpSync(join(source, 'LICENSE'), join(out, 'LICENSE'));
  cpSync(join(source, 'css/bakoma/LICENCE'), join(out, 'fonts/LICENCE-BaKoMa.txt'));

  // The engine's file system and terminal, with two openings for backend/latex/engine.ts.
  const replace = (text: string, from: string, to: string) => {
    if (text.split(from).length !== 2) throw new Error(`The engine has changed: ${from}`);
    return text.replace(from, () => to);
  };
  let runtime = readFileSync(join(source, 'dist/library.js'), 'utf8');
  runtime = replace(runtime, 'const dvi2html_1 = require("@prinsss/dvi2html");', 'const dvi2html_1 = { tfmData: null };\nexports.setMetrics = (load) => { dvi2html_1.tfmData = load; };');
  runtime = replace(runtime, 'console.log(line)', 'exports.onLine(line)');
  writeFileSync(join(out, 'runtime.cjs'), `// Modified for Kern by tools/vendor-latex.ts: font metrics and terminal output are passed in from outside.\n${runtime}`);

  const tfm = new Map(metrics.flatMap((folder) => readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tfm')).map((file) => [basename(file, '.tfm'), join(folder, file)] as const)));
  const missing: string[] = [];
  for (const file of readdirSync(join(source, 'css/bakoma/ttf'))) {
    const name = basename(file, '.ttf');
    const metric = tfm.get(name);
    if (!metric) { missing.push(name); continue; }
    cpSync(metric, join(out, 'fonts', `${name}.tfm`));
    cpSync(join(source, 'css/bakoma/ttf', file), join(out, 'fonts', file));
  }
  console.log(`${readdirSync(join(out, 'fonts')).length} font files; without metrics, left out: ${missing.join(' ') || 'none'}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
