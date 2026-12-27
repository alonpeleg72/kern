import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { getSchema } from '@tiptap/core';
import { expect, test } from 'vitest';
import { BUNDLED_PACKAGES, exportDocument } from '../backend/compiler.ts';
import { settings, tour } from '../examples/tour.ts';
import type { DocNode } from '../frontend/src/core/feature.ts';
import { bibKeys } from '../frontend/src/core/generate.ts';
import { algorithmLines } from '../frontend/src/features/code.ts';
import { ENVIRONMENTS } from '../frontend/src/features/environments.ts';
import { features } from '../frontend/src/features/index.ts';
import { TEMPLATES } from '../frontend/src/ui/draw-templates.ts';
import { p, text, typeset, typesetAll } from './helpers.ts';

const schema = getSchema(features.flatMap((feature) => feature.extensions ?? []));

test('every node and mark of the editor can be typeset', () => {
  const nodes = Object.assign({}, ...features.map((feature) => feature.nodes));
  const marks = Object.assign({}, ...features.map((feature) => feature.marks));
  // These are written by their parents.
  const inner = ['doc', 'text', 'listItem', 'tableRow', 'tableCell', 'tableHeader', 'caption'];
  expect(Object.keys(schema.nodes).filter((name) => !(name in nodes) && !inner.includes(name))).toEqual([]);
  expect(Object.keys(schema.marks).filter((name) => !(name in marks))).toEqual([]);
});

test('shortcuts are unique', () => {
  const all = features.flatMap((f) => [...(f.toolbar ?? []), ...(f.insert ?? []), ...(f.commands ?? [])]).flatMap((a) => a.shortcut ?? []);
  expect(all.filter((s, i) => all.indexOf(s) !== i)).toEqual([]);
});

test.each(['he', 'en'] as const)('the tour uses every node and compiles (%s)', async (lang) => {
  const document = schema.nodeFromJSON(tour);
  document.check();
  const used = new Set<string>();
  document.descendants((node) => void used.add(node.type.name));
  expect(Object.keys(schema.nodes).filter((name) => !used.has(name) && !['doc', 'hardBreak'].includes(name))).toEqual([]);
  const result = await typesetAll(document.toJSON().content, { ...settings, lang });
  expect(result.errors).toEqual([]);
  expect(result.warnings).toEqual([]);
  expect(result.pages.length).toBeGreaterThan(1);
  const pdf = exportDocument(result, 'pdf');
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  if (process.env.TOUR_OUT) writeFileSync(`${process.env.TOUR_OUT}/tour-${lang}.pdf`, pdf);
});

test('empty nodes of every kind compile', () => {
  for (const type of Object.values(schema.nodes)) {
    if (['doc', 'text', 'listItem', 'tableRow', 'tableCell', 'tableHeader', 'caption'].includes(type.name)) continue;
    const node = type.createAndFill()!.toJSON() as DocNode;
    expect(typeset([type.isInline ? p(node) : node]).errors, type.name).toEqual([]);
  }
});

test.each(Object.entries(TEMPLATES))('drawing template: %s', (_, code) => {
  expect(typeset([{ type: 'drawing', attrs: { code, shapes: null } }]).errors).toEqual([]);
});

test('environments: numbering, references, separate counters', () => {
  const content = Object.keys(ENVIRONMENTS).flatMap((kind): DocNode[] => [
    { type: 'environment', attrs: { kind, numbered: true, label: kind }, content: [p('x')] }, p({ type: 'reference', attrs: { target: kind } }),
  ]);
  for (const separateEnvCounters of [true, false]) expect(typeset(content, { separateEnvCounters }).errors).toEqual([]);
});

test('environments: how a name is shown', () => {
  const named = (kind: string, attrs: object, settings = {}) => {
    const result = typeset([{ type: 'environment', attrs: { kind, numbered: true, label: 'a', title: 'First rule', ...attrs }, content: [p('x')] }, p({ type: 'reference', attrs: { target: 'a' } })], settings);
    expect(result.errors).toEqual([]);
    return result.body;
  };
  expect(named('theorem', {})).toContain('[Theorem], title: [First rule], accent');
  expect(named('theorem', { nameAs: 'dash' })).toContain('[Theorem], title: [First rule], dash: true');
  expect(named('theorem', { nameAs: 'dash' })).toContain('#ref(<a>)');
  const only = named('theorem', { nameAs: 'only' });
  expect(only).toContain('"env", [First rule], numbered: false');
  expect(only).toContain('#link(<a>)[First rule]');
  // The document's choice, unless the box has its own; without a name nothing changes.
  expect(named('proof', {}, { nameAs: 'only' })).toContain('[First rule], numbered: false');
  expect(named('proof', { nameAs: 'parens' }, { nameAs: 'only' })).toContain('[Proof], title: [First rule], numbered');
  expect(named('theorem', { title: '', nameAs: 'only' })).toContain('"env", [Theorem], accent');
});

test('settings all compile', () => {
  const content: DocNode[] = [{ type: 'heading', attrs: { level: 1, label: 'h' }, content: [text('H')] }, p('x', { type: 'reference', attrs: { target: 'h' } })];
  for (const headingNumbering of ['', '1.1', 'א.1']) for (const pageNumbers of ['', '1', '1 / 1']) {
    expect(typeset(content, { headingNumbering, pageNumbers, columns: 2, pageFill: '#ffffee', firstLineIndent: 1, justify: true, numberEquations: true }).errors).toEqual([]);
  }
});

test('mistakes warn instead of breaking the document', () => {
  const heading: DocNode = { type: 'heading', attrs: { level: 1, label: 'same' }, content: [text('H')] };
  const result = typeset([heading, heading, p({ type: 'reference', attrs: { target: 'gone' } }, { type: 'citation', attrs: { key: 'gone' } }), { type: 'image', attrs: { src: 'https://x.y/z.png' } }, { type: 'bibliography' }]);
  expect(result.errors).toEqual([]);
  expect(result.warnings).toHaveLength(5);
});

test('errors point to their block', () => {
  const { diagnostics, blockLines } = typeset([p('fine'), { type: 'rawTypst', content: [text('\n#nonsense')] }, p('fine')]);
  const { line } = diagnostics.find((d) => d.severity === 'error')!;
  expect(blockLines.findLastIndex((start) => start <= line!)).toBe(1);
});

test('unsafe links are dropped', () => {
  const link = (href: string) => typeset([p(text('x', [{ type: 'link', attrs: { href } }]))]).body;
  expect(link('javascript:alert(1)')).toBe('#para(dir: ltr)[\nx\n]');
  expect(link('https://a.b')).toContain('#link("https://a.b")');
});

test('citations work without an explicit bibliography', () => {
  expect(bibKeys(settings.bibliography)).toEqual(['knuth']);
  const result = typeset([p({ type: 'citation', attrs: { key: 'knuth' } })], { bibliography: settings.bibliography });
  expect(result.errors).toEqual([]);
  expect(result.body).toContain('#bibliography');
});

test('algorithm depth follows indentation', () => {
  const lines = algorithmLines('a\n   b\n      c\n   d\ne', { rich: (s: string) => s } as never);
  expect([...lines.matchAll(/\((\d), /g)].map((m) => m[1])).toEqual(['0', '1', '2', '1', '0']);
});

test('turning a paragraph into another block does not leak attributes', () => {
  const names = (type: string) => Object.keys(schema.nodes[type]!.spec.attrs ?? {});
  expect(names('codeBlock').filter((name) => names('paragraph').includes(name))).toEqual([]);
});

test('drawings use only the bundled CeTZ', () => {
  const { source, errors } = typeset([{ type: 'drawing', attrs: { code: 'circle((0, 0))', shapes: null } }]);
  expect(errors).toEqual([]);
  const imports = [...source.matchAll(/"(@preview\/[^"]+)"/g)].map((match) => match[1]!);
  expect(imports.length).toBeGreaterThan(0);
  expect(imports.filter((name) => !(name in BUNDLED_PACKAGES))).toEqual([]);
  // Nothing inside the bundled packages may go to the network either.
  const folder = new URL('../assets/typst/', import.meta.url);
  for (const file of readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.typ'))) {
    expect(readFileSync(new URL(file.replaceAll('\\', '/'), folder), 'utf8'), file).not.toMatch(/^(?!\s*\/\/).*import\s+"@preview/m);
  }
});

test.each(['David Libre', 'Frank Ruhl Libre', 'Miriam Libre', 'Heebo'])('%s has italics', (hebrewFont) => {
  const glyphs = (...marks: string[]) => typeset([p(text('אבג', marks.map((type) => ({ type }))))], { hebrewFont }).svg!.match(/<path[^>]* d="[^"]+"/g)!.join();
  const looks = [glyphs(), glyphs('italic'), glyphs('bold'), glyphs('bold', 'italic')];
  expect(new Set(looks).size).toBe(4);
});
