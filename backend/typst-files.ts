// Typst source files on disk: exporting one with everything it needs, and collecting what an existing one uses.
import { cp, mkdir, readFile, readdir } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import type { Assets, CompileRequest } from '../shared/app.ts';
import { isAssetName, writeSafely } from './files.ts';

const USED_FILE = /"([^"\n]+\.(?:png|jpe?g|gif|svg|webp|pdf|bib|ya?ml|typ|csv|json|toml|xml|txt|csl))"/gi;
const MAX_SIZE = 50 * 1024 * 1024;

/**
 * Writes `path`, and next to it a folder with the images, the bibliography and the fonts the source uses.
 * Any Typst can then compile it, on any computer.
 */
export async function exportTypst(path: string, { source, assets }: CompileRequest, fonts: string): Promise<void> {
  const folder = `${basename(path, extname(path))}-files`;
  const target = join(dirname(path), folder);
  let text = source;
  for (const [name, base64] of Object.entries(assets)) {
    if (!isAssetName(name)) throw new Error(`Bad asset name: ${name}`);
    const inFolder = name.startsWith(`${folder}/`) ? name : `${folder}/${name}`;
    text = text.replaceAll(`"${name}"`, `"${inFolder}"`);
    await writeSafely(join(dirname(path), inFolder), Buffer.from(base64, 'base64'));
  }
  const used = (await readdir(fonts)).filter((file) => {
    const family = /^(\w+)-(?:Regular|Bold|Italic|BoldItalic|LICENSE)\.\w+$/.exec(file)?.[1];
    return family && source.includes(`"${family.replace(/(?<=[a-z])(?=[A-Z])/g, ' ')}"`);
  });
  if (used.length) {
    await mkdir(join(target, 'fonts'), { recursive: true });
    for (const file of used) await cp(join(fonts, file), join(target, 'fonts', file));
    text = `// Compile with: typst compile --font-path "${folder}/fonts" "${basename(path)}"\n${text}`;
  }
  await writeSafely(path, text);
}

/** The files a Typst file mentions, and those mentioned by Typst files it includes. Never looks outside its folder. */
export async function collectAssets(path: string, source: string): Promise<Assets> {
  const root = dirname(path);
  const assets: Assets = {};
  let total = 0;
  const visit = async (text: string, folder: string): Promise<void> => {
    for (const [, name] of text.matchAll(USED_FILE)) {
      const file = name!.startsWith('/') ? join(root, name!) : resolve(folder, name!);
      const key = relative(root, file).split(sep).join('/');
      if (key in assets || !isAssetName(key)) continue;
      const content = await readFile(file).catch(() => null);
      if (!content) continue;
      total += content.length;
      if (total > MAX_SIZE) throw new Error('The files this document uses are too large');
      assets[key] = content.toString('base64');
      if (/\.typ$/i.test(key)) await visit(content.toString('utf8'), dirname(file));
    }
  };
  await visit(source, root);
  return assets;
}
