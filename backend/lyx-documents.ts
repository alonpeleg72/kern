// LyX documents on disk: reading one, which may be compressed, and collecting the files it uses.
import { readFile, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import type { Assets } from '../shared/app.ts';

const MAX_TEXT = 200 * 1024 * 1024;
const MAX_FILES = 100 * 1024 * 1024;
const PICTURE = /\.(png|jpe?g|gif|svg|webp|pdf)$/i;
/** What may be used from outside the document's folder. LyX documents often keep these elsewhere. */
const ANYWHERE = /\.(png|jpe?g|gif|svg|webp|pdf|bib|lyx)$/i;
const ENDINGS = ['', '.png', '.jpg', '.jpeg', '.pdf', '.svg'];

export async function readLyxText(path: string): Promise<string> {
  if ((await stat(path)).size > MAX_TEXT) throw new Error('This file is too large');
  const data = await readFile(path);
  const text = data[0] === 0x1f && data[1] === 0x8b ? await promisify(gunzip)(data, { maxOutputLength: MAX_TEXT }) : data;
  return text.toString('utf8').replace(/^\uFEFF/, '');
}

/** The names of files in a LyX or LaTeX file, as they are written there. */
function mentioned(text: string): string[] {
  const plain = text.replace(/\n?\\backslash\n/g, '\\');
  return [
    ...[...plain.matchAll(/^\s*(?:filename|template) "?([^"\n]+?)"?\s*$/gm)].map((match) => match[1]!),
    ...[...plain.matchAll(/^bibfiles "([^"\n]*)"|\\begin_inset LatexCommand \\bibtex(?:\[[^\]]*\])?\{([^}\n]*)\}/gm)].flatMap((match) => (match[1] ?? match[2]!).split(',')).map((name) => (/\.bib$/i.test(name.trim()) ? name.trim() : `${name.trim()}.bib`)),
    ...[...plain.matchAll(/\\(?:includegraphics\*?(?:\[[^\]]*\])?|input|include|verbatiminput\*?|lstinputlisting(?:\[[^\]]*\])?)\s*\{([^{}\n]+)\}/g)].map((match) => match[1]!),
  ];
}

/**
 * The files a LyX document uses, and those used by documents included in it, by the names written there.
 * Within its folder anything; elsewhere on this computer only pictures, sources and documents; on the network nothing,
 * since merely looking for \\server\file tells that server who is asking.
 * `toSvg` turns a PDF into something the editor can show.
 */
export async function collectLyxFiles(path: string, source: string, toSvg: (pdf: string) => Promise<Uint8Array>): Promise<Assets> {
  const root = dirname(resolve(path));
  const assets: Assets = {};
  const visited = new Set([resolve(path)]);
  let total = 0;
  const visit = async (text: string, folder: string, prefix: string): Promise<void> => {
    for (const written of new Set(mentioned(text))) {
      const name = written.replaceAll('\\', '/').replace(/^\.\//, '');
      if (!name || /^\/\/|^[a-z]{2,}:|[\0<>|?*]/i.test(name)) continue;
      const key = isAbsolute(name) ? name : prefix + name;
      if (Object.hasOwn(assets, key)) continue;
      for (const ending of ENDINGS) {
        const file = isAbsolute(name) ? resolve(name + ending) : join(folder, name + ending);
        if (/^\\\\|^\/\//.test(file) && !file.startsWith(root + sep)) break;
        if (!file.startsWith(root + sep) && !ANYWHERE.test(file)) continue;
        const info = await stat(file).catch(() => null);
        if (!info?.isFile() || total + info.size > MAX_FILES) continue;
        const isDocument = /\.lyx$/i.test(file);
        const content = isDocument ? Buffer.from(await readLyxText(file).catch(() => '')) : await readFile(file).catch(() => null);
        if (!content?.length) continue;
        total += content.length;
        assets[key] = content.toString('base64');
        if (PICTURE.test(file) && content.toString('latin1', 0, 5) === '%PDF-') {
          const svg = await toSvg(assets[key]).catch(() => null);
          if (svg) assets[key] = Buffer.from(svg).toString('base64');
        }
        if (/\.(lyx|tex)$/i.test(file) && !visited.has(file)) {
          visited.add(file);
          const below = key.includes('/') ? key.replace(/[^/]*$/, '') : '';
          await visit(content.toString('utf8'), isDocument ? dirname(file) : folder, isDocument ? below : prefix);
        }
        break;
      }
    }
  };
  await visit(source, root, '');
  return assets;
}
