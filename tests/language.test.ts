import { describe, expect, test } from 'vitest';
import type { DocNode } from '../frontend/src/core/feature.ts';
import { importTypst } from '../frontend/src/core/import-typst.ts';
import { documentLanguage } from '../frontend/src/core/generate.ts';
import { LANGUAGES } from '../frontend/src/core/languages.ts';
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

const SENTENCES: Record<string, [string, string]> = {
  en: ['Every group has a unit, and it is the only one.', 'Theorem'], he: ['לכל חבורה יש יחידה אחת ויחידה.', 'משפט'], ar: ['كل زمرة لها عنصر محايد وحيد.', 'مبرهنة'], fa: ['هر گروه یک عنصر همانی یکتا دارد.', 'قضیه'],
  fr: ['Tout groupe possède un élément neutre, et il est unique dans le groupe.', 'Théorème'], de: ['Jede Gruppe hat ein neutrales Element, und es ist eindeutig.', 'Satz'], es: ['Todo grupo tiene un elemento neutro y es el único que lo cumple.', 'Teorema'],
  it: ['Ogni gruppo ha un elemento neutro, che è unico per il gruppo.', 'Teorema'], pt: ['Todo grupo tem um elemento neutro, e não existe outro que o seja.', 'Teorema'], nl: ['Elke groep heeft een neutraal element, en dat is uniek.', 'Stelling'],
  pl: ['Każda grupa ma element neutralny i jest on jedyny, to znaczy nie ma innego.', 'Twierdzenie'], cs: ['Každá grupa má neutrální prvek a ten je jediný, který to splňuje.', 'Věta'], sk: ['Každá grupa má neutrálny prvok a ten je jediný, ktorý to spĺňa, keď sa hľadá.', 'Veta'],
  hr: ['Svaka grupa ima neutralni element i on je jedini za koji to vrijedi.', 'Teorem'], hu: ['Minden csoportnak van egységeleme, és ez az egy létezik.', 'Tétel'], ro: ['Orice grup are un element neutru și acesta este unic în grup.', 'Teoremă'],
  tr: ['Her grubun bir birim elemanı vardır ve bu tektir.', 'Teorem'], sv: ['Varje grupp har ett neutralt element, och det är entydigt.', 'Sats'], da: ['Enhver gruppe har et neutralt element, og det er entydigt givet af gruppen.', 'Sætning'],
  nb: ['Enhver gruppe har et nøytralt element, og det er entydig gitt av gruppen.', 'Teorem'], fi: ['Jokaisella ryhmällä on neutraalialkio, ja se on yksikäsitteinen.', 'Lause'], id: ['Setiap grup memiliki unsur identitas yang tunggal dan ini adalah satu.', 'Teorema'],
  vi: ['Mọi nhóm đều có một phần tử đơn vị và nó là duy nhất.', 'Định lý'], ru: ['Всякая группа имеет единицу, и это единственный элемент.', 'Теорема'], uk: ['Кожна група має одиницю, і вона єдина.', 'Теорема'], bg: ['Всяка група има единица и тя е единствена, като се знае, че това е така за всички.', 'Теорема'],
  el: ['Κάθε ομάδα έχει μοναδικό ουδέτερο στοιχείο.', 'Θεώρημα'], zh: ['每个群都有唯一的单位元。', '定理'], ja: ['すべての群には単位元がただ一つ存在する。', '定理'], ko: ['모든 군은 유일한 항등원을 가진다.', '정리'],
};
test('every language has all names, and an example here', () => {
  expect(Object.keys(SENTENCES).sort()).toEqual(Object.keys(LANGUAGES).sort());
  for (const [code, { kinds }] of Object.entries(LANGUAGES)) expect([code, kinds.split(',').filter(Boolean).length]).toEqual([code, 16]);
});
test.each(Object.entries(SENTENCES))('a document in "%s" is recognised and compiles', (code, [sentence, name]) => {
  const { source, errors } = auto([{ type: 'contents' }, { type: 'heading', attrs: { level: 1 }, content: [text(sentence)] }, theorem(p(sentence)), p(sentence, reference)]);
  expect(source).toContain(`lang: "${code}"`);
  expect(source).toContain(`[${name}]`);
  expect(errors).toEqual([]);
});
test('a part in another alphabet has its own language', () => {
  const english = p('This is an English document, with a good number of words, so that it is certain. '.repeat(3));
  expect(auto([english, theorem(p(SENTENCES.ru![0]))]).body).toContain('#[#set text(dir: ltr, lang: "ru")\n#environment(');
  expect(auto([english, theorem(p(SENTENCES.ru![0]))]).body).toContain('[Теорема]');
  expect(auto([p(SENTENCES.he![0]), p(SENTENCES.ar![0])]).body).not.toContain('#para');
  expect(auto([english, p(SENTENCES.ar![0])]).body).toContain('#para(dir: rtl, lang: "ar")');
});
