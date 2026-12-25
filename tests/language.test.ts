import { describe, expect, test } from 'vitest';
import type { DocNode } from '../frontend/src/core/feature.ts';
import { importTypst } from '../frontend/src/core/import-typst.ts';
import { documentLanguage } from '../frontend/src/core/generate.ts';
import { defaultSettings } from '../frontend/src/core/settings.ts';
import { inlineMath, p, text, typeset } from './helpers.ts';

const auto = (content: DocNode[]) => typeset(content, { lang: 'auto' });
const theorem = (...content: DocNode[]): DocNode => ({ type: 'environment', attrs: { kind: 'theorem', numbered: true, label: 'a' }, content });
const reference: DocNode = { type: 'reference', attrs: { target: 'a' } };

test('new documents find out their language by themselves', () => {
  const language = (...content: DocNode[]) => documentLanguage({ type: 'doc', content }, defaultSettings());
  expect(language(p('Hello'))).toBe('en');
  expect(language(p('שלום'))).toBe('he');
  expect(language(p(''))).toBe('en');
  expect(language(p('A long English text about the word שלום in Hebrew'))).toBe('en');
  expect(language(p('טקסט עברי עם המונח Fourier transform באמצע'))).toBe('he');
  expect(language(p('קוד:'), { type: 'codeBlock', content: [text('a very long program in English letters')] })).toBe('he');
});

test('an English document needs nothing special', () => {
  const { source, body, errors } = auto([{ type: 'heading', attrs: { level: 1 }, content: [text('Intro')] }, p('See ', reference, '.'), theorem(p('If ', inlineMath('x'), ' then y.'))]);
  expect(errors).toEqual([]);
  expect(source).toContain('lang: "en"');
  expect(body).toContain('[Theorem]');
  expect(body).not.toContain('dir:');
  expect(source.split('// ---- Document ----')[1]).not.toMatch(/[\u0590-\u05FF]/);
});

describe('each block is in its own language', () => {
  const hebrew = p('זהו מסמך בעברית עם הרבה מאוד מילים בעברית, כדי שזו תהיה שפת המסמך.');
  const english = p('This is an English document, with a good number of words.');
  test('theorems', () => {
    expect(auto([hebrew, theorem(p('Every group has a unit.'))]).body).toContain('[Theorem]');
    expect(auto([hebrew, theorem(p(inlineMath('x=1')))]).body).toContain('[משפט]');
    expect(auto([english, theorem(p('לכל חבורה יש יחידה'))]).body).toContain('[משפט]');
  });
  test.each([
    ['algorithm', { type: 'algorithm', attrs: { title: 'A' }, content: [text('return $x$')] }],
    ['box', { type: 'box', attrs: { title: 'Note' }, content: [p('English')] }],
    ['quote', { type: 'quote', content: [p('English')] }],
    ['table', { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('first')] }, { type: 'tableCell', content: [p('second')] }] }] }],
    ['float', { type: 'float', attrs: { kind: 'image', placement: 'top', label: 'a' }, content: [p('x'), { type: 'caption', content: [text('English')] }] }],
  ] as [string, DocNode][])('%s', (_, node) => {
    const { body, errors } = auto([hebrew, node, p('ראו ', reference)]);
    if (node.type === 'float') expect(errors).toEqual([]);
    expect(body).toContain('#set text(dir: ltr, lang: "en")');
  });
  test('titles and footnotes', () => {
    const { source, errors } = typeset([english, p('הערה', { type: 'footnote', attrs: { text: 'בעברית' } })], { lang: 'auto', title: 'כותרת', author: 'Me' });
    expect(errors).toEqual([]);
    expect(source).toContain('#title-block([#[#set text(dir: rtl, lang: "he")\nכותרת\n]], [Me], [])');
    expect(source).toContain('#footnote[#[#set text(dir: rtl, lang: "he")\nבעברית\n]]');
    const back = importTypst(source);
    expect(back.settings.title).toBe('כותרת');
    expect(back.raw).toBe(0);
  });
  test('references to them still work', () => {
    expect(auto([hebrew, theorem(p('English')), p('ראו ', reference)]).errors).toEqual([]);
  });
});
