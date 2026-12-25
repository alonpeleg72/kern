import { describe, expect, test } from 'vitest';
import { nextIndent } from '../frontend/src/features/code.ts';
import { latexToTypst } from '../frontend/src/core/latex.ts';
import { cleanLabel, color, detectDirection, escapeText, joinInline } from '../frontend/src/core/typst.ts';
import { p, text, typeset } from './helpers.ts';

/** The text Typst really shows, read back from the compiled document. */
const nasty = ['# not code', '- not a list', '+ no', '= no heading', '1. no', '/ term: no', '*a* _b_ `c` $d$ <e> @f [g] ~h', '// no comment', '/* no', '\\', 'a -- b --- c ... d', 'https://x.y', 'צה"ל', "ג'ירפה", '"quoted"', '#{', ']', '-', '=', '1.'];

describe('writing Typst', () => {
  test.each(nasty)('text %j stays text', (value) => {
    expect(typeset([p(value)]).errors).toEqual([]);
    for (const mark of ['bold', 'italic', 'link', 'code']) {
      const marked = text(value, [{ type: mark, attrs: { href: 'https://a.b' } }]);
      expect(typeset([p(marked, value, marked, '(x) [y] .z ;w')]).errors).toEqual([]);
    }
  });
  test('escaping', () => {
    expect(escapeText('- a')).toBe('\\- a');
    expect(escapeText('12. a')).toBe('12\\. a');
    expect(joinInline(['#strong[a]', '(b)'])).toBe('#strong[a];(b)');
    expect(joinInline(['#logo-tex', 'abc'])).toBe('#logo-tex;abc');
    expect(joinInline(['#strong[a]', ' b'])).toBe('#strong[a] b');
  });
  test('colours cannot smuggle code', () => {
    expect(color('#ff0000')).toBe('rgb("#ff0000")');
    expect(color('red); #evil(')).toBe('none');
  });
  test('direction and labels', () => {
    expect(detectDirection('12 שלום abc')).toBe('rtl');
    expect(detectDirection('(abc) שלום')).toBe('ltr');
    expect(detectDirection('123')).toBeNull();
    expect(cleanLabel('  משפט 1 <x>')).toBe('משפט-1-x');
  });
  test('automatic indentation', () => {
    expect(nextIndent('    if x:', '    ')).toBe('        ');
    expect(nextIndent('  a = 1', '  ')).toBe('  ');
  });
});

describe('math', () => {
  const formulas = [
    '\\frac{a}{b}', '\\sqrt[3]{x}', 'x^{\\prime}', "f''(x)", '\\begin{bmatrix}\\placeholder{} & 2\\\\ 3 & 4\\end{bmatrix}', '\\begin{Vmatrix}a\\end{Vmatrix}',
    '\\begin{matrix}1&2\\end{matrix}', '\\begin{aligned}a&=b\\\\ &=c\\end{aligned}', 'אם x>0 אז y', '\\text{אם } x', '\\exponentialE^{\\imaginaryI\\pi}', '\\mleft(\\frac12\\mright)',
    '\\left\\lbrace x\\middle|y\\right\\rbrace', '\\left\\Vert x\\right\\Vert', '\\left|x\\right|', '\\lim_{n\\to\\infty}a_n', '\\operatorname{rank}(A)', '\\overline{AB}\\ne\\emptyset', '\\vec{v}\\cdot\\hat{u}',
    '\\underbrace{a+b}_{n}', '\\forall\\varepsilon\\exists\\delta', '\\mathcal{L}\\mathbb{R}\\mathfrak{g}\\mathbf{v}', 'A\\subseteq B\\iff A\\cap B=A', '\\binom{n}{k}', '\\sum_{i=1}^{n}\\frac{1}{i}', 'a//b', 'xyz', '\\left(\\right)', '\\R\\to\\N', '\\dfrac12', '\\cancel{x}', '\\nabla\\times F', '\\oiint', 'x_{}', '^2',
    '\\int\\!\\!\\!\\int', '\\langle x,y\\rangle', '\\lfloor x\\rfloor', '\\stackrel{!}{=}', '\\overset{a}{b}', '\\mathrm{d}x', '\\dots', '\\textcolor{red}{x}', 'a\\bmod b', '\\neg p\\land q\\lor r', 'x\\,y\\;z\\quad w', '50\\%', '\\{1,2\\}', 'a;b', 'f(a,b;c)',
  ];
  test.each(formulas)('%s', (latex) => {
    const { errors, warnings, body } = typeset([p({ type: 'mathInline', attrs: { latex } }), { type: 'mathBlock', attrs: { latex } }]);
    expect(errors, body).toEqual([]);
    expect(warnings, body).toEqual([]);
  });
  test.each(['\\foo+1', 'x#y', 'a"b', '\\boxed{x}'])('%s is not supported: warns, but the document compiles', (latex) => {
    const { errors, warnings } = typeset([p({ type: 'mathInline', attrs: { latex } })]);
    expect(errors).toEqual([]);
    expect(warnings).toHaveLength(1);
  });
  test('details', () => {
    expect(latexToTypst('שלום עולם').typst).toBe('"שלום עולם"');
    expect(latexToTypst('x^{\\prime}').typst).toBe("x'");
    expect(latexToTypst('\\foo').unknown).toEqual(['foo']);
    expect(typeset([p({ type: 'mathInline', attrs: { latex: '\\foo' } })]).warnings[0]).toMatch('\\foo');
  });
});
