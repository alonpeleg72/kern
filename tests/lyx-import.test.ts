// Documents made up for these tests, in the forms different versions of LyX write.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { getSchema } from '@tiptap/core';
import { afterAll, expect, test } from 'vitest';
import { collectLyxFiles, readLyxText } from '../backend/lyx-documents.ts';
import type { DocNode } from '../frontend/src/core/feature.ts';
import { features } from '../frontend/src/features/index.ts';
import { importLyx } from '../frontend/src/lyx/import.ts';
import { typeset, typesetAll } from './helpers.ts';

const folder = mkdtempSync(join(tmpdir(), 'kern-lyx-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const file = (body: string, { format = 620, header = '' } = {}) => `#LyX file. See http://www.lyx.org/
\\lyxformat ${format}
\\begin_document
\\begin_header
\\textclass article
${header}\\language english
\\end_header

\\begin_body

${body}
\\end_body
\\end_document
`;
const layout = (name: string, content: string) => `\\begin_layout ${name}\n${content}\n\\end_layout\n\n`;
const inset = (name: string, content: string) => `\n\\begin_inset ${name}\n${content}\n\\end_inset\n`;
const ert = (code: string) => inset('ERT', `status open\n\n${code.split('\n').map((line) => layout('Plain Layout', line.replaceAll('\\', '\n\\backslash\n'))).join('')}`);
const all = (node: DocNode, type: string): DocNode[] => [...(node.type === type ? [node] : []), ...(node.content ?? []).flatMap((child) => all(child, type))];
const words = (node: DocNode): string => node.text ?? (node.content ?? []).map(words).join('');
const schema = getSchema(features.flatMap((feature) => feature.extensions ?? []));
/** Imported, and proved to be a document Kern can open and typeset. */
function open(source: string, assets = {}) {
  const got = importLyx(source, assets);
  schema.nodeFromJSON(got.content).check();
  expect(typeset(got.content.content!, got.settings).errors).toEqual([]);
  return got;
}

test.each([[643, '2.5'], [620, '2.4'], [544, '2.3'], [508, '2.2'], [474, '2.1'], [413, '2.0'], [345, '1.6'], [276, '1.5']])('format %i, of LyX %s', (format) => {
  const { content } = open(file(layout('Section', 'First') + layout('Standard', `Some \n\\series bold\nbold\n\\series default\n text and ${inset('Formula $x^{2}$', '')}.`) + layout('Itemize', 'one') + layout('Itemize', 'two'), { format }));
  expect(all(content, 'heading').map(words)).toEqual(['First']);
  expect(all(content, 'text').find(({ marks }) => marks?.some(({ type }) => type === 'bold'))?.text).toBe('bold');
  expect(all(content, 'mathInline').map(({ attrs }) => attrs!.latex)).toEqual(['x^{2}']);
  expect(all(content, 'listItem').map(words)).toEqual(['one', 'two']);
});

test('something that is not a LyX document is refused', () => {
  expect(() => importLyx('just some text')).toThrow();
});

test('what does not print is kept in notes', () => {
  const { content } = open(file(layout('Standard', `Seen${inset('Note Note', `status open\n\n${layout('Plain Layout', 'remember this')}`)}`)));
  const notes = [...all(content, 'note').map(({ attrs }) => attrs!.text), ...all(content, 'noteBlock').map(words)];
  expect(notes.join()).toContain('remember this');
  expect(typeset(content.content!).body).not.toContain('remember this');
});

test('LaTeX in the document: environments, centred pictures, and code nobody knows', async () => {
  const { content, settings } = open(file(layout('Standard', ert('% only a picture\n\\begin{center}\n\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}\n\\end{center}')) + layout('Standard', `a${ert('\\mysterious{thing}')}b`)));
  const [picture] = all(content, 'latex');
  expect(picture!.attrs?.align).toBe('center');
  expect(words(picture!)).toContain('\\begin{tikzpicture}');
  expect(JSON.stringify(content)).toContain('mysterious');
  const { errors, warnings } = await typesetAll(content.content!, settings);
  expect(errors).toEqual([]);
  // Said, not hidden: LaTeX does not know it either.
  expect(warnings).toEqual([expect.stringContaining('\\mysterious')]);
});

test('compressed documents', async () => {
  const path = join(folder, 'packed.lyx');
  const source = file(layout('Standard', 'שלום'));
  writeFileSync(path, gzipSync(source));
  expect(await readLyxText(path)).toBe(source);
});

test('files: those the document uses, and no others', async () => {
  const inside = join(folder, 'inside');
  mkdirSync(inside);
  writeFileSync(join(inside, 'picture.png'), 'png');
  writeFileSync(join(inside, 'part.tex'), 'tex');
  writeFileSync(join(folder, 'secret.txt'), 'secret');
  writeFileSync(join(folder, 'shared.png'), 'shared');
  const names = ['picture', '../secret.txt', '../shared.png', '//server/share/a.png', '\\\\server\\share\\b.png', 'https://example.com/c.png', 'missing.png'];
  const source = file(names.map((name) => layout('Standard', inset('Graphics', `\tfilename ${name}\n`))).join('') + layout('Standard', ert('\\input{part.tex}')));
  const assets = await collectLyxFiles(join(inside, 'main.lyx'), source, async () => { throw new Error('no PDF here'); });
  expect(Object.keys(assets).sort()).toEqual(['../shared.png', 'part.tex', 'picture']);
});
