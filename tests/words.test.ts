import { expect, test } from 'vitest';
import { meaningOf } from '../frontend/src/core/words.ts';

const template = (word: string, preamble = '') => { const meaning = meaningOf(word, preamble); return meaning && 'template' in meaning ? meaning.template : null; };

test('names from LaTeX and from Typst', () => {
  for (const word of ['alpha', 'leq', 'cdot', 'approx', 'partial', 'emptyset', 'subseteq', 'in', 'pi', 'sum']) expect(template(word), word).toBe(`\\${word}`);
  expect(template('subset.eq')).toBe('\\subseteq');
  expect(template('arrow.r.double')).toBe('\\Rightarrow');
  expect(template('integral')).toBe('\\int');
  expect(template('RR')).toBe('\\mathbb{R}');
  expect(template('sqrt')).toMatch(/^\\sqrt\{#[0?]\}$/);
  expect(template('frac')).toMatch(/^\\frac\{#[0?]\}\{#[0?]\}$/);
  expect(meaningOf('cal', '')).toEqual({ font: 'mathcal' });
});

test('other words stay letters', () => {
  for (const word of ['pin', 'mind', 'begin', 'xin', 'dx', 'ab', 'the', 'left', 'color', 'constructor', 'a.b', 'x', 'rm']) expect(meaningOf(word, ''), word).toBeNull();
});

test('own macros, also those named like something else', () => {
  const own = '\\newcommand{\\ownReal}{\\mathbb{R}}\\newcommand{\\pair}[2]{(#1,#2)}\\newcommand{\\ip}{x}';
  expect(template('ownReal', own)).toBe('\\ownReal');
  expect(template('pair', own)).toBe('(#0,#?)');
  expect(template('ip', own)).toBe('\\ip');
  expect(meaningOf('ownReal', '')).toBeNull();
});
