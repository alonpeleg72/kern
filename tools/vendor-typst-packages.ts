// Copies Typst packages into assets/typst so that they work offline: `node tools/vendor-typst-packages.ts`.
// Their imports are pointed at the local copies; nothing else in them changes.
// Needed only to change a version, together with BUNDLED_PACKAGES in backend/compiler.ts.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BUNDLED_PACKAGES, localImports } from '../backend/compiler.ts';

const out = resolve(import.meta.dirname, '../assets/typst');

for (const [spec, entry] of Object.entries(BUNDLED_PACKAGES)) {
  const [, name, version] = /^@preview\/(.+):(.+)$/.exec(spec)!;
  const folder = join(out, name!);
  const response = await fetch(`https://packages.typst.org/preview/${name}-${version}.tar.gz`);
  if (!response.ok) throw new Error(`${spec}: ${response.status}`);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  execFileSync('tar', ['-xzf', '-'], { cwd: folder, input: Buffer.from(await response.arrayBuffer()) });
  for (const extra of ['gallery', 'docs', 'tests']) rmSync(join(folder, extra), { recursive: true, force: true });
  for (const file of readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.typ'))) {
    const text = localImports(readFileSync(join(folder, file), 'utf8').replaceAll('"/src/', `"/${name}/src/`));
    writeFileSync(join(folder, file), text);
  }
  console.log(`${spec} -> ${entry}`);
}
