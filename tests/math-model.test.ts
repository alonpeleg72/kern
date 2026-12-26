import { expect, test } from 'vitest';
import { parseMacros } from '../frontend/src/core/macros.ts';
import { parse, write } from '../frontend/src/math/model.ts';
import { inlineMath, p, typeset } from './helpers.ts';

const again = (latex: string, macros = '') => { const { atoms, unknown } = parse(latex, parseMacros(macros)); return [write(atoms), unknown] as const; };

test.each([
  'a^2+b^2=c^2', '\\frac{a}{b}c', '\\sqrt[3]{x+1}', 'a\\subseteq b', '\\in\\mathcal{F}\\mathbb{R}f\\left(\\right)', '\\left\\langle x\\right\\rangle', 'x^{\\placeholder{}}+1', '\\sum_{n}^{\\placeholder{}}',
  '\\begin{pmatrix}1 & 2\\\\ 3 & 4\\end{pmatrix}', '\\begin{array}{c|c}a & b\\\\ \\hline c & d\\end{array}', '\\begin{aligned}a & =b\\\\  & =c\\end{aligned}', '\\text{if so}y', '\\text{50\\% of $x$ {\\bf y}}', '\\int\\limits_0^1x\\,\\mathrm{d}x',
  '\\lim_{\\placeholder{}\\to\\infty}', '\\underbrace{a+b}_{n}', '\\textcolor{#ff0000}{x}', '\\operatorname*{argmin}_{x}', "f''\\left(x\\right)", '{}^{a}\\!/_{b}', '\\not=', '\\big(x\\big)', '\\xrightarrow[a]{b}', '\\substack{a\\\\ b}', '\\boxed{E=mc^2}', '\\braket{a|b}\\ket{0}', '\\xrightleftharpoons{k}', 'x\\label{a b}',
])('%s is written as it was read', (latex) => expect(again(latex)).toEqual([latex, []]));

test.each([['\\frac12', '\\frac{1}{2}'], ['a \\over b', '\\frac{a}{b}'], ['E\\cap{n-1 \\choose k}+1', 'E\\cap{\\binom{n-1}{k}}+1'], ['G\\slash e', 'G/e'], ['x^\\alpha', 'x^{\\alpha}'], ['\\mathbb R', '\\mathbb{R}'], ['a % note\n+b', 'a+b'], ['נפח=5', '\\text{נפח}=5'], ['a≤b', 'a\\le b'], ['\\sqrt{}', '\\sqrt{\\placeholder{}}'], ['x^2_1', 'x_1^2']])('%s means %s', (latex, written) => expect(again(latex)).toEqual([written, []]));

test.each(['\\cancelto{0}{x}', '\\ce{2H2 + O2 -> 2H2O}', 'a\\foo b', '\\begin{prooftree}x\\end{prooftree}', '\\frac{a', 'a}b', 'a&b', '\\left(x'])('%s is not known, and does not stop the reader', (latex) => {
  expect(again(latex)[1].length).toBeGreaterThan(0);
});
test('own commands keep their name and have parts', () => {
  const own = '\\newcommand{\\norm}[1]{\\|#1\\|}\\newcommand{\\RR}{\\mathbb{R}}\\newcommand{\\p}[2][x]{#1_{#2}}';
  expect(again('\\RR x+\\norm{a}+\\p{b}+\\p[y]{b}', own)).toEqual(['\\RR x+\\norm{a}+\\p{b}+\\p[y]{b}', []]);
});
test.each(['\\textcolor{#ff0000}{x}', '\\boldsymbol{x}', 'a\\coloneqq b', '\\left\\{1,2\\right\\}', '\\left[0,1\\right)', 'x\\mapsto y\\pm1\\ldots', '\\begin{aligned}a & =b\\\\  & =c\\end{aligned}', '\\begin{pmatrix}1 & \\placeholder{}\\end{pmatrix}', '50\\%', '\\text{a\\_b}', '\\{1\\}'])('%s, as the editor writes it, can be typeset', (latex) => {
  const { errors, warnings } = typeset([p(inlineMath(again(latex)[0]))]);
  expect([errors, warnings]).toEqual([[], []]);
});
