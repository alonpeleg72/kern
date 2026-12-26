import { joinPreambles } from '../frontend/src/core/defaults.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { compile } from '../backend/compiler.ts';
import { buildDocument } from '../backend/latex/document.ts';
import { expandMacros, parseMacros } from '../frontend/src/core/macros.ts';
import prelude from '../frontend/src/core/prelude.typ?raw';
import { latexToTypst, normalizeLatex } from '../frontend/src/core/latex.ts';
import { inlineMath, latexBlock, latexEngine, p, typeset, typesetAll } from './helpers.ts';

test('every LaTeX math command that has a meaning can be typeset', () => {
  // Practically all of LaTeX, AMS, mathtools, mhchem and more, each in a form that makes sense.
  const commands: string[] = JSON.parse(readFileSync(new URL('latex-commands.json', import.meta.url), 'utf8'));
  const typst = commands.map((latex) => latexToTypst(normalizeLatex(latex)));
  expect(commands.filter((_, i) => typst[i] === null)).toEqual([]);
  const { diagnostics } = compile({ source: [prelude, ...typst.map((one) => `$ ${one} $`)].join('\n'), assets: {} });
  const first = prelude.split('\n').length;
  expect(diagnostics.filter(({ severity }) => severity === 'error').map(({ message, line }) => `${message}: ${commands[(line ?? 0) - first]}`)).toEqual([]);
});

test('the best way is chosen', () => {
  const way = (latex: string) => typeset([p(inlineMath(latex))]).body;
  expect(way('\\frac{a}{b}')).toContain('$frac(a, b)$');
  for (const latex of ['\\boxed{x}', '\\ce{2H2 + O2 -> 2H2O}', '\\xrightarrow[a]{b}', '\\smash{x}', '\\acute{e}', '\\cancelto{0}{x}', '\\dv{f}{x}', '\\begin{array}{lr}a&b\\end{array}',
    '\\begin{prooftree}\\AxiomC{$A$}\\UnaryInfC{$B$}\\end{prooftree}', '\\textcolor{red}{x}', '\\bra{\\psi}\\ketbra{a}{b}']) {
    const { body, errors, warnings } = typeset([p(inlineMath(latex))]);
    expect(body, latex).not.toContain('image(');
    expect([...errors, ...warnings], latex).toEqual([]);
  }
  for (const latex of ['\\[x\\]', '$x$', '\\(x\\)', '\\begin{equation}x\\label{a}\\end{equation}', 'x\\nonumber']) expect(latexToTypst(normalizeLatex(latex)), latex).toBe('x');
  expect(latexToTypst(normalizeLatex('\\begin{gather}a\\\\b\\end{gather}'))).not.toBeNull();
});

describe('own commands', () => {
  const macros = parseMacros('\\newcommand{\\RR}{\\mathbb{R}} % reals\n\\newcommand\\norm[1]{\\left\\|#1\\right\\|}\n\\newcommand{\\pair}[2][0]{(#1,#2)}\n\\def\\half#1{\\frac{#1}{2}}\n\\DeclareMathOperator*{\\argmax}{arg\\,max}\n\\newcommand{\\loop}{\\loop\\loop}');
  test.each([
    ['\\RR^n', '\\mathbb{R}^n'], ['\\norm{\\RR}', '\\left\\|\\mathbb{R}\\right\\|'], ['\\pair{x}', '(0,x)'], ['\\pair[1]{x}', '(1,x)'],
    ['\\half{a}', '\\frac{a}{2}'], ['\\argmax_x', '\\operatorname*{arg\\,max}_x'], ['\\RRx', '\\RRx'], ['\\\\RR', '\\\\RR'],
  ])('%s', (latex, expected) => expect(expandMacros(latex, macros)).toBe(expected));
  test('one that contains itself does not hang', () => expect(expandMacros('\\loop', macros)).toContain('\\loop'));
  test('in a document', () => {
    const { errors, warnings, body } = typeset([p(inlineMath('\\RR'))], { latexPreamble: '\\newcommand{\\RR}{\\mathbb{R}}' });
    expect([...errors, ...warnings]).toEqual([]);
    expect(body).toContain('$RR$');
  });
});

describe('LaTeX blocks', () => {
  test.each([
    ['TikZ', '\\begin{tikzpicture}\\draw[->] (0,0) -- (2,1) node[right] {$x^2$ שלום};\\end{tikzpicture}'],
    ['a commutative diagram', '\\begin{tikzcd}A \\arrow[r,"f"] & B\\end{tikzcd}'],
    ['a plot', '\\begin{tikzpicture}\\begin{axis}\\addplot{x^2};\\end{axis}\\end{tikzpicture}'],
    ['a circuit', '\\begin{circuitikz}\\draw (0,0) to[R] (2,0);\\end{circuitikz}'],
    ['a molecule', '\\chemfig{H-C(-[2]H)=O}'],
    ['text', 'Some \\textbf{text} \\begin{itemize}\\item one\\end{itemize}\\[\\sum_i\\boxed{i}\\] \\begin{tabular}{|c|r|}\\hline a & b\\\\\\hline\\end{tabular}'],
    ['a whole document', '\\documentclass[12pt]{article}\n\\usepackage{amsmath}\\newcommand{\\foo}{bar}\n\\begin{document}\n\\foo\n\\end{document}'],
  ])('%s', async (_, code) => {
    const { errors, warnings, svg } = await typesetAll([latexBlock(code)]);
    expect([...errors, ...warnings]).toEqual([]);
    expect(svg).toContain('<image');
  });
  test('mistakes are explained and do not break the document', async () => {
    const { errors, warnings } = await typesetAll([p('x'), latexBlock('a \\nope b'), latexBlock('\\begin{tikzpicture}\\draw (0,0) -- ;\\end{tikzpicture}')]);
    expect(errors).toEqual([]);
    expect(warnings[0]).toMatch(/Undefined control sequence.*\\nope/);
    expect(warnings).toHaveLength(2);
  });
  test('the engine works again after a mistake, and one request at a time', async () => {
    const run = (body: string) => latexEngine.render({ preamble: '', body, width: 400 });
    const results = await Promise.allSettled([run('$a$'), run('\\nope'), run('$b$')]);
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });
  test('missing packages are named, for the installed TeX to take over', async () => {
    // The user's preamble and the document's may define the same command.
    await latexEngine.render({ preamble: joinPreambles('\\newcommand{\\RR}{A}', '\\newcommand{\\RR}{B}'), body: '\\RR', width: 400 });
    await expect(latexEngine.render({ preamble: '\\usepackage{siunitx}', body: '\\qty{3}{m}', width: 400 })).rejects.toThrow('siunitx.sty');
  });
  test('formulas only TeX can do', async () => {
    const { errors, warnings, body } = await typesetAll([p(inlineMath('\\hbox to 2em{\\hrulefill}'))]);
    expect([...errors, ...warnings]).toEqual([]);
    expect(body).toContain('#box(baseline');
  });
  test('packages are added only if the document does not', () => {
    const build = (preamble: string) => buildDocument({ preamble, body: '\\begin{tikzcd}A\\end{tikzcd}', width: 1 }, 'installed');
    expect(build('').match(/tikz-cd/g)).toHaveLength(1);
    expect(build('\\usepackage{tikz-cd}').match(/tikz-cd/g)).toHaveLength(1);
  });
});
