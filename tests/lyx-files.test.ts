import { expect, test } from 'vitest';
import { fullPreamble, loadDefaults } from '../frontend/src/core/defaults.ts';
import { readBindings, readMacroFile, stepsOf } from '../frontend/src/core/lyx-files.ts';
import { delimiters, insertTemplate, readAligned, splitAtRelation, writeAligned } from '../frontend/src/core/lyx-insert.ts';
import { parseMacros } from '../frontend/src/core/macros.ts';

const BIND = String.raw`## made by LyX
Format 5
\unbind "C-q" "lyx-quit"
\bind "C-S-parenleft" "math-delim ( )"
\bind "C-bracketleft" "math-delim [ ]"
\bind "M-m g a" "math-insert \\alpha"
\bind "M-m g" "math-insert \\text{\"x\"}"
\bind "M-ג" "math-insert \\in"
\bind "M-m u" "command-sequence math-insert \\sum; math-superscript; cell-backward; math-subscript;"
\bind "M-x" "cut"
\unbind "M-x" "cut"
`;
const MACROS = String.raw`#LyX 2.3 created this file.
\begin_document
\begin_header
\begin_preamble
% \newcommand{\old}{x}
\newcommand{\cupdot}{\charfusion[\mathbin]{\cup}{\cdot}}
\end_preamble
\begin_inset FormulaMacro
\newcommand{\ownReal}{\mathbb{R}}
{\mathbb{R}}
\end_inset
\begin_inset FormulaMacro
\newcommand{\ownCup}{\mathbin{\cupdot}}
{\mathbin{\dot{\cup}}}
\end_inset
\begin_inset FormulaMacro
\newcommand{\pair}[2]{\left(#1,
 #2\right)}
\end_inset
`;

test('shortcuts, by place on the keyboard; later lines count', () => {
  expect(readBindings(BIND).map(({ strokes, keys, command }) => [strokes.join(' '), keys, command])).toEqual([
    ['CS-Digit9', 'Ctrl+Shift+(', 'math-delim ( )'], ['C-BracketLeft', 'Ctrl+[', 'math-delim [ ]'], ['M-KeyM M-KeyG'.replace('M-KeyG', '-KeyG'), 'Alt+M  G', '\\text{"x"}'].map((x, i) => (i === 2 ? `math-insert ${x}` : x)),
    ['M-KeyD', 'Alt+ג', 'math-insert \\in'], ['M-KeyM -KeyU', 'Alt+M  U', 'command-sequence math-insert \\sum; math-superscript; cell-backward; math-subscript;'],
  ]);
  expect(stepsOf('command-sequence math-insert \\sum; math-superscript;')).toEqual(['math-insert \\sum', 'math-superscript']);
});
test('macros of a LyX file', () => {
  const macros = parseMacros(readMacroFile(MACROS));
  expect([...macros.keys()]).toEqual(['cupdot', 'ownReal', 'ownCup', 'pair']);
  expect(macros.get('ownCup')!.body).toBe('\\mathbin{\\dot{\\cup}}');
  expect(macros.get('pair')).toEqual({ args: 2, optional: null, body: '\\left(#1, #2\\right)' });
});
test('they are used in every document', () => {
  loadDefaults({ id: 'me', preamble: '\\newcommand{\\mine}{x}', files: [{ name: 'user.bind', text: BIND }, { name: 'Macros.lyx', text: MACROS }] });
  expect([...parseMacros(fullPreamble({ latexPreamble: '' })).keys()]).toEqual(['cupdot', 'ownReal', 'ownCup', 'pair', 'mine']);
  loadDefaults({ id: 'me' });
});

const insert = (latex: string) => insertTemplate(latex, '\\newcommand{\\kali}{x}\n\\newcommand{\\pv}[1]{\\left(#1\\right)}', (name) => ({ '\\frac': 2, '\\sqrt': 1 })[name] ?? 0);
test.each([
  ['\\alpha', '\\alpha'], ['\\sqrt', '\\sqrt{#0}'], ['\\frac', '\\frac{#0}{#?}'], ['\\kali', '\\kali'], ['\\pv', '\\left(#0\\right)'], ['\\root', '\\sqrt[#?]{#0}'],
  ['\\left\\Vert \\right\\Vert', '\\left\\Vert #0\\right\\Vert'], ['\\stackrel{}{=}', '\\stackrel{#0}{=}'],
  ['\\begin{pmatrix}  & \\\\  &', '\\begin{pmatrix}#? & #?\\\\ #? & #?\\end{pmatrix}'], ['\\begin{bmatrix}\\\\ \\\\ \\end{bmatrix}', '\\begin{bmatrix}#?\\\\ #?\\end{bmatrix}'],
  ['\\begin{bmatrix}\\begin{array}{c|c} & \\\\ \\end{array}\\end{bmatrix}', '\\begin{bmatrix}\\begin{array}{c|c}#? & #?\\end{array}\\end{bmatrix}'],
])('LyX inserts %s', (given, wanted) => expect(insert(given)).toBe(wanted));
test('brackets, and equations in columns', () => {
  expect(['( )', '{ }', '. |', 'langle rangle', '\\| \\|'].map(delimiters)).toEqual(['\\left( #0\\right)', '\\left\\{ #0\\right\\}', '\\left. #0\\right|', '\\left\\langle #0\\right\\rangle', '\\left\\| #0\\right\\|']);
  expect(splitAtRelation('f(x)=y')).toBe('f(x) & =y');
  expect(splitAtRelation('\\left(a=b\\right)\\le c')).toBe('\\left(a=b\\right) & \\le c');
  expect(splitAtRelation('\\left\\{a\\right\\}+b')).toBe('\\left\\{a\\right\\}+b & \\placeholder{}');
  const rows = readAligned('\\begin{aligned}a & =\\begin{pmatrix}1 & 2\\\\ 3 & 4\\end{pmatrix}\\\\ b & c\\end{aligned}');
  expect(rows).toEqual([['a', '=\\begin{pmatrix}1 & 2\\\\ 3 & 4\\end{pmatrix}'], ['b', 'c']]);
  expect(readAligned(writeAligned(rows!))).toEqual(rows);
});
