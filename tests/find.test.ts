import { getSchema } from '@tiptap/core';
import { EditorState, NodeSelection, TextSelection, type Command } from '@tiptap/pm/state';
import { expect, test } from 'vitest';
import { Finder, replaceHits, type FindOptions } from '../frontend/src/core/find.ts';
import type { DocNode } from '../frontend/src/core/feature.ts';
import { changeCase, count, deleteBlocks, duplicateBlocks, goToNext, isFormula, isHeading, moveBlocks } from '../frontend/src/features/editing.ts';
import { features } from '../frontend/src/features/index.ts';
import { fits } from '../frontend/src/ui/search-list.ts';
import { p, text } from './helpers.ts';

const schema = getSchema(features.flatMap((feature) => feature.extensions ?? []));
const docOf = (...content: DocNode[]) => { const doc = schema.nodeFromJSON({ type: 'doc', content }); doc.check(); return doc; };
const m = (latex: string): DocNode => ({ type: 'mathInline', attrs: { latex } });
const find = (content: DocNode[], query: string, options?: FindOptions) => {
  const doc = docOf(...content);
  return new Finder(query, options).find(doc).map(({ from, to, attr, start, end }) => (attr ? `${attr}:${String(doc.nodeAt(from)!.attrs[attr]).slice(start, end)}` : doc.textBetween(from, to)));
};
const replace = (content: DocNode[], query: string, by: string, options?: FindOptions) => {
  const { tr } = EditorState.create({ doc: docOf(...content) });
  const done = replaceHits(tr, new Finder(query, options).find(tr.doc), by);
  tr.doc.check();
  return { done, doc: tr.doc };
};
const bold = [{ type: 'bold' }];

test('text is found across formats, whatever its capitals, quotes and vowels', () => {
  expect(find([p(text('The gr'), text('oup', bold), text(' of Groups'))], 'group')).toEqual(['group', 'Group']);
  expect(find([p('Group group')], 'group', { matchCase: true })).toEqual(['group']);
  expect(find([p('group groups')], 'group', { wholeWords: true })).toEqual(['group']);
  expect(find([p('שָׁלוֹם שלום')], 'שלום')).toEqual(['שָׁלוֹם', 'שלום']);
  expect(find([p('חבורה וחבורות')], 'חבורה', { wholeWords: true })).toEqual(['חבורה']);
  expect(find([p('צה״ל, it’s')], 'צה"ל')).toEqual(['צה״ל']);
  expect(find([p('aaa')], 'aa')).toEqual(['aa']);
  expect(find([p('ab'), p('cd')], 'bc')).toEqual([]);
  expect(find([p(text('a'), m('x'), text('b'))], 'ab')).toEqual([]);
  expect(find([p('x')], '')).toEqual([]);
});

test('formulas are searched as LaTeX, and commands are one sign', () => {
  const formulas = [p(m('\\alpha+a_{1}'), m('x^{2}+y')), { type: 'mathBlock', attrs: { latex: '\\begin{pmatrix}a&b\\end{pmatrix}' } }];
  expect(find(formulas, 'a')).toEqual(['latex:a', 'latex:a']);
  expect(find(formulas, '\\alpha')).toEqual(['latex:\\alpha']);
  expect(find(formulas, 'x^2 + y')).toEqual(['latex:x^{2}+y']);
  expect(find(formulas, 'matrix')).toEqual([]);
  expect(find(formulas, '\\al')).toEqual([]);
  expect(find(formulas, 'a', { formulas: false })).toEqual([]);
});

test('footnotes, names, captions, tables and code are searched, in the order they are read', () => {
  const content: DocNode[] = [
    { type: 'environment', attrs: { kind: 'theorem', title: 'key one' }, content: [p(text('key two'), { type: 'footnote', attrs: { text: 'key three' } }, text(' key four'))] },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('key five')] }] }] },
    { type: 'float', content: [p('x'), { type: 'caption', content: [text('key six')] }] }, { type: 'codeBlock', content: [text('key seven')] },
  ];
  expect(find(content, 'key')).toEqual(['title:key', 'key', 'text:key', 'key', 'key', 'key', 'key']);
  const { done, doc } = replace(content, 'key', 'a longer word');
  expect(done).toBe(7);
  expect(find(doc.toJSON().content, 'a longer word')).toHaveLength(7);
  expect(find(doc.toJSON().content, 'key')).toEqual([]);
});

test('replacing keeps the format, and never breaks a formula', () => {
  expect(replace([p(text('a '), text('cat', bold))], 'cat', 'dog').doc.toJSON().content[0].content[1]).toMatchObject({ text: 'dog', marks: bold });
  expect(replace([p('a cat')], ' cat', '').doc.textContent).toBe('a');
  const latex = (from: string, query: string, by: string) => { const { done, doc } = replace([p(m(from))], query, by); return [done, doc.firstChild!.firstChild!.attrs.latex]; };
  expect(latex('x^{2}+x', 'x', 'y')).toEqual([2, 'y^{2}+y']);
  expect(latex('x^{2}+1', 'x^2', 'y')).toEqual([1, 'y+1']);
  expect(latex('ab', 'a', '\\alpha')).toEqual([1, '\\alpha b']);
  expect(latex('\\frac{a}{b}', 'a', '\\frac{1')).toEqual([0, '\\frac{a}{b}']);
  expect(latex('\\frac{ab}{c}', 'bc', 'd')).toEqual([0, '\\frac{ab}{c}']);
});

/** Runs a command with the cursor (or a selection) at the first | marks in the text. */
const at = (content: DocNode[], where: string, command: Command, to = where) => {
  const doc = docOf(...content);
  const [from] = new Finder(where, { matchCase: true }).find(doc);
  const last = new Finder(to, { matchCase: true }).find(doc)[0]!;
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, from!.from, to === where ? from!.from : last.to) });
  const done = command(state, (tr) => { state = state.apply(tr); });
  state.doc.check();
  return { done, state, lines: state.doc.textBetween(0, state.doc.content.size, '|') };
};
const item = (...content: DocNode[]): DocNode => ({ type: 'listItem', content });

test('paragraphs move, are doubled and deleted', () => {
  const three = [p('one'), p('two'), p('three')];
  expect(at(three, 'two', moveBlocks(true)).lines).toBe('two|one|three');
  const down = at(three, 'two', moveBlocks(false));
  expect(down.lines).toBe('one|three|two');
  expect(down.state.selection.$from.parent.textContent).toBe('two');
  expect(at(three, 'one', moveBlocks(false), 'two').lines).toBe('three|one|two');
  expect(at(three, 'one', moveBlocks(true)).done).toBe(false);
  expect(at(three, 'two', duplicateBlocks).lines).toBe('one|two|two|three');
  expect(at(three, 'two', deleteBlocks).lines).toBe('one|three');
  expect(at([p('one')], 'one', deleteBlocks).lines).toBe('');
  const list: DocNode[] = [{ type: 'bulletList', content: [item(p('a1'), p('a2')), item(p('b1'))] }];
  expect(at(list, 'a1', moveBlocks(false)).lines).toBe('b1|a1|a2');
  expect(at(list, 'a2', moveBlocks(true)).done).toBe(true);
  // The caption stays below, and a label is not given twice.
  const float: DocNode[] = [{ type: 'float', content: [p('body'), { type: 'caption', content: [text('under')] }] }, { type: 'heading', attrs: { level: 1, label: 'same' }, content: [text('Title')] }];
  expect(at(float, 'body', moveBlocks(false)).done).toBe(false);
  expect(at(float, 'under', moveBlocks(true)).done).toBe(false);
  expect(at(float, 'Title', duplicateBlocks).state.doc.lastChild!.attrs.label).toBe('');
});

test('capitals, of a word or a selection, and formats stay', () => {
  const words = [p(text('don’t st'), text('op now', bold))];
  expect(at(words, 'now', changeCase()).lines).toBe('don’t stop NOW');
  expect(at(words, 'don', changeCase('title'), 'now').lines).toBe('Don’t Stop Now');
  const upper = at(words, 'don', changeCase(), 'now');
  expect(upper.lines).toBe('DON’T STOP NOW');
  expect(upper.state.doc.firstChild!.childCount).toBe(2);
  expect(at([p('שלום')], 'שלום', changeCase()).done).toBe(false);
});

test('to the next heading or formula, and round', () => {
  const h = (words: string): DocNode => ({ type: 'heading', attrs: { level: 1 }, content: [text(words)] });
  const content = [h('First'), p(text('text '), m('x')), h('Second'), p('end')];
  const where = (from: string, back: boolean) => at(content, from, goToNext(isHeading, back)).state.selection.$from.parent.textContent;
  expect([where('text', false), where('text', true), where('end', false), where('First', true)]).toEqual(['Second', 'First', 'First', 'Second']);
  expect(at(content, 'First', goToNext(isFormula)).state.selection).toBeInstanceOf(NodeSelection);
  expect(at([p('none')], 'none', goToNext(isFormula)).done).toBe(false);
});

test('words are counted without formulas and what does not print', () => {
  const doc = docOf(p(text('Two words '), m('x+y'), { type: 'footnote', attrs: { text: 'and $z$ more' } }), p('צה"ל שָׁלוֹם'), { type: 'noteBlock', content: [p('not this')] });
  expect(count(doc)).toMatchObject({ words: 6, formulas: 2, paragraphs: 2 });
  expect(count(doc, 1, 4)).toMatchObject({ words: 1, letters: 3, formulas: 0 });
});

test('commands are found by words in any order, the best first', () => {
  expect(fits({ text: 'Move paragraph up' }, 'up para')).toBeGreaterThan(0);
  expect(fits({ text: 'Page break', words: 'new page' }, 'new')).toBeGreaterThan(0);
  expect(fits({ text: 'Bold' }, 'italic')).toBe(0);
  expect(fits({ text: 'Table…' }, 'table')).toBeGreaterThan(fits({ text: 'Delete table' }, 'table'));
});
