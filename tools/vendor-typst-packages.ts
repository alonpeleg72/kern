// Copies Typst packages, with all they depend on, into assets/typst so that they work offline:
// `node tools/vendor-typst-packages.ts`. Needed only to change PACKAGES. Their imports are pointed
// at the local copies; nothing else in them changes.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { localImports } from '../backend/compiler.ts';

/** The newest versions that work with the bundled Typst (0.14). The drawing dialog uses cetz 0.4.2. */
const PACKAGES = [
  'cetz:0.4.2', 'cetz:0.5.2', // drawing
  'cetz-plot:0.1.3', 'lilaq:0.7.0', // plots
  'fletcher:0.5.8', 'finite:0.5.1', // diagrams, automata
  'physica:0.9.8', 'unify:0.8.1', 'zero:0.7.1', // physics notation, units, numbers
  'zap:0.6.0', 'quill:0.8.0', // electric and quantum circuits
  'chemformula:0.1.3', 'alchemist:0.2.0', // chemistry
  'curryst:0.6.0', // proof trees
  'showybox:2.0.4', 'codly:1.3.0', // boxes, code
];

const out = resolve(import.meta.dirname, '../assets/typst');
const work = mkdtempSync(join(out, '../typst-new-'));
const folderOf = (spec: string) => spec.replace(':', '-');
const entries: Record<string, string> = {};

const typstFiles = (folder: string) => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.typ'));
const code = (text: string) => text.replace(/^\s*\/\/.*$/gm, ''); // imports in comments are examples

async function add(spec: string): Promise<void> {
  if (`@preview/${spec}` in entries) return;
  entries[`@preview/${spec}`] = '';
  const folder = join(work, folderOf(spec));
  const response = await fetch(`https://packages.typst.org/preview/${folderOf(spec)}.tar.gz`);
  if (!response.ok) throw new Error(`${spec}: ${response.status}`);
  mkdirSync(folder);
  execFileSync('tar', ['-xzf', '-'], { cwd: folder, input: Buffer.from(await response.arrayBuffer()) });
  for (const extra of ['gallery', 'docs', 'doc', 'tests', 'examples', 'manual', 'assets/images']) rmSync(join(folder, extra), { recursive: true, force: true });
  const entry = /^\s*entrypoint\s*=\s*"(.+)"/m.exec(readFileSync(join(folder, 'typst.toml'), 'utf8'))![1];
  entries[`@preview/${spec}`] = `/${folderOf(spec)}/${entry}`;
  const needed = typstFiles(folder).flatMap((file) =>
    [...code(readFileSync(join(folder, file), 'utf8')).matchAll(/import\s+"@preview\/([\w-]+:[\d.]+)"/g)].map((match) => match[1]!));
  await Promise.all([...new Set(needed)].map(add));
}

try {
  await Promise.all(PACKAGES.map(add));
  const sorted = Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)));
  for (const path of Object.values(sorted)) {
    const name = path.split('/')[1]!;
    const folder = join(work, name);
    for (const file of typstFiles(folder)) {
      const text = readFileSync(join(folder, file), 'utf8')
        // "/src/x.typ" means the package's own folder, which is no longer the root.
        .replace(/"(\/\w[\w./-]*)"/g, (whole, inner: string) => (existsSync(join(folder, inner)) ? `"/${name}${inner}"` : whole));
      writeFileSync(join(folder, file), localImports(text, sorted));
    }
  }
  writeFileSync(join(work, 'packages.json'), `${JSON.stringify(sorted, null, 2)}\n`);
  rmSync(out, { recursive: true, force: true });
  renameSync(work, out);
  console.log(Object.keys(sorted).join('\n'));
} finally {
  rmSync(work, { recursive: true, force: true });
}
