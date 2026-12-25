import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getSchema } from '@tiptap/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ASSETS, BUNDLED_PACKAGES, compile } from '../backend/compiler.ts';
import { isAssetName } from '../backend/files.ts';
import { collectAssets, exportTypst } from '../backend/typst-files.ts';
import { settings as tourSettings, tour } from '../examples/tour.ts';
import type { DocNode } from '../frontend/src/core/feature.ts';
import { importTypst } from '../frontend/src/core/import-typst.ts';
import { features } from '../frontend/src/features/index.ts';
import { typesetAll } from './helpers.ts';

const schema = getSchema(features.flatMap((feature) => feature.extensions ?? []));
let folder: string;
beforeAll(async () => { folder = await mkdtemp(join(tmpdir(), 'kern-typ-')); });
afterAll(async () => { await rm(folder, { recursive: true, force: true }); });

const sample = `#set page(paper: "a5")
#let shout(x) = [*#x!*]

= Introduction <intro>
Some *bold*, _italic_ and \`code\` text, a formula $x^2 + alpha/2$ and a
second line. See @intro, #link("https://typst.app")[the site]#footnote[With $y$.].

- one
- two
  + nested
  + more

$ sum_(i=1)^n i = (n(n+1))/2 $ <eq>

\`\`\`python
def f():

    return 1
\`\`\`

#shout[Hey] and more text.

#if true [
  Shown

  twice
] else [no]

#quote(block: true)[Wise words]

שלום, 5 \\* 3 -- fine.`;

describe('opening Typst files', () => {
  const types = (source: string) => importTypst(source).content.content!.map(({ type }) => type);
  test('everything known becomes editable, the rest stays Typst', async () => {
    const { content, settings, raw } = importTypst(sample);
    expect(content.content!.map(({ type }) => type)).toEqual(['rawTypst', 'heading', 'paragraph', 'bulletList', 'mathBlock', 'codeBlock', 'rawTypst', 'quote', 'paragraph']);
    expect(raw).toBe(2);
    schema.nodeFromJSON(content).check();
    const paragraph = content.content![2]!.content!;
    expect(paragraph.find(({ marks }) => marks?.[0]?.type === 'bold')?.text).toBe('bold');
    expect(paragraph.find(({ type }) => type === 'mathInline')?.attrs?.latex).toContain('\\alpha');
    expect(paragraph.map(({ type }) => type)).toEqual(expect.arrayContaining(['reference', 'footnote']));
    expect(content.content![5]!.content![0]!.text).toBe('def f():\n\n    return 1');
    expect(content.content!.at(-1)!.content![0]!.text).toBe('שלום, 5 * 3 – fine.');
    expect((await typesetAll(content.content!, settings)).errors).toEqual([]);
  });
  test('awkward input is kept, never lost', () => {
    for (const source of ['#let x = 1', '#table(columns: 2)[a][b]', '$ #sym.alpha $', '$ myname + x $', 'a formula $myname$', '#context { counter(page).get() }', '*unclosed', '#show "a": it => {\n  it\n\n  it\n}']) {
      const [first] = importTypst(source).content.content!;
      expect(first).toEqual({ type: 'rawTypst', content: [{ type: 'text', text: source }] });
    }
    expect(types('')).toEqual(['paragraph']);
    expect(types('// only a comment')).toEqual(['paragraph']);
    expect(types('a // comment\nb')).toEqual(['paragraph']);
    expect(types('see http://a.b/c.')).toEqual(['paragraph']);
  });
  test("Kern's own export comes back", async () => {
    const original = await typesetAll(tour.content as DocNode[], tourSettings);
    const { content, settings } = importTypst(original.source, original.assets);
    schema.nodeFromJSON(content).check();
    expect(settings).toMatchObject({ lang: 'he', title: tourSettings.title, headingNumbering: '1.1', font: 'New Computer Modern' });
    const again = await typesetAll(content.content!, settings);
    expect(again.errors).toEqual([]);
    expect(again.pages).toHaveLength(original.pages.length);
  });
});

test('files next to a Typst file come along; files elsewhere do not', async () => {
  await mkdir(join(folder, 'doc/parts'), { recursive: true });
  await writeFile(join(folder, 'secret.txt'), 'secret');
  await writeFile(join(folder, 'doc/a.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
  await writeFile(join(folder, 'doc/parts/b.typ'), '#image("../a.svg") #read("c.txt")');
  await writeFile(join(folder, 'doc/parts/c.txt'), 'see');
  const source = '#include "parts/b.typ"\n#read("../secret.txt")';
  const assets = await collectAssets(join(folder, 'doc/main.typ'), source);
  expect(Object.keys(assets).sort()).toEqual(['a.svg', 'parts/b.typ', 'parts/c.txt']);
  expect(compile({ source: '#include "parts/b.typ"', assets }).diagnostics).toEqual([]);
});

test('an exported Typst file has everything it needs', async () => {
  const { source, assets } = await typesetAll(tour.content as DocNode[], tourSettings);
  const path = join(folder, 'out.typ');
  await exportTypst(path, { source, assets }, join(ASSETS, 'fonts'));
  const files = await readdir(join(folder, 'out-files'), { recursive: true });
  expect(files.some((name) => /DavidLibre-Italic\.ttf$/.test(name))).toBe(true);
  expect(files).toContain('refs.bib');
  // Compiles from what is on disk alone.
  const written = await readFile(path, 'utf8');
  expect(compile({ source: written, assets: await collectAssets(path, written) }).diagnostics.filter(({ severity }) => severity === 'error')).toEqual([]);
});

test('asset names stay inside', () => {
  for (const name of ['../x', '/x', 'a/../b', 'C:/x', 'a\\b', '', '.', 'a/']) expect(isAssetName(name), name).toBe(false);
  for (const name of ['refs.bib', 'images/תמונה 1.png', 'a/b/c.typ']) expect(isAssetName(name), name).toBe(true);
  expect(() => compile({ source: 'x', assets: { 'cetz-0.4.2/src/lib.typ': '' } })).toThrow('Bad asset name');
});

test.each(Object.keys(BUNDLED_PACKAGES))('%s works offline', (spec) => {
  expect(compile({ source: `#import "${spec}"\n#import "${spec}": *\nx`, assets: {} }).diagnostics.filter(({ severity }) => severity === 'error')).toEqual([]);
});
