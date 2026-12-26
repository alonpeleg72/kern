// Commands typed without a backslash: LaTeX's names, Typst's names, and the user's own macros.
import { symbolMap } from 'tex2typst';
import { insertTemplate } from './lyx-insert.ts';
import { expandMacros, parseMacros } from './macros.ts';
import { ownParts } from '../math/model.ts';
import { latexToTypst, normalizeLatex } from './latex.ts';

/** What a word stands for: something to insert (#0 and #? are empty parts), or a font for the letters after it. */
export type Meaning = { template: string } | { font: string };

/** Words for which neither a LaTeX command nor a Typst symbol of that name is what is meant. */
const MEANINGS: Record<string, string> = {
  not: '\\neg', oo: '\\infty', dif: '\\mathrm{d}', diff: '\\partial', nothing: '\\emptyset', dots: '\\dots', root: '\\sqrt[#?]{#0}', limits: '',
  abs: '\\left|#0\\right|', norm: '\\left\\Vert#0\\right\\Vert', floor: '\\left\\lfloor#0\\right\\rfloor', ceil: '\\left\\lceil#0\\right\\rceil',
  bra: '\\left\\langle#0\\right|', ket: '\\left|#0\\right\\rangle', mat: '\\begin{pmatrix}#? & #?\\\\ #? & #?\\end{pmatrix}', matrix: '\\begin{pmatrix}#? & #?\\\\ #? & #?\\end{pmatrix}',
  argmin: '\\operatorname*{argmin}', argmax: '\\operatorname*{argmax}', lcm: '\\operatorname{lcm}', erf: '\\operatorname{erf}', implies: '\\implies', iff: '\\iff',
};
const FONTS: Record<string, string> = { bb: 'mathbb', cal: 'mathcal', scr: 'mathscr', frak: 'mathfrak', bold: 'mathbf', upright: 'mathrm', sans: 'mathsf', mono: 'mathtt', italic: 'mathit' };
/** LaTeX commands that insert nothing, and names that are more likely letters or part of a sentence. */
const NOT_MEANT = new Set(`bf rm sf tt it sl ce pu ip op pb qc qq va vb vu pv PV tr Tr dd dv ev cp order over atop above label ref eqref tag strut phantom hphantom vphantom
  color textcolor colorbox tiny small large Large LARGE huge Huge normalsize scriptsize smash space notag nonumber left right middle big Big bigg Bigg begin end def let newcommand
  renewcommand require text at image original sun miny lat late smt smte join percent comma ratio natural flat sharp smile frown euro pound yen dollar copyright section qed
  display inline style unicode class hskip mskip kern rule raise lower moveleft moveright vcenter mathord mathop mathbin mathrel mathopen mathclose mathpunct mathinner
  displaystyle textstyle scriptstyle scriptscriptstyle limits nolimits hfil hfill hline cr newline verb bbox cancelto`.split(/\s+/));

/** Typst's name -> LaTeX's names. */
const typstNames = new Map<string, string[]>();
for (const [latex, typst] of symbolMap) {
  if (/^[A-Za-z][A-Za-z.]+$/.test(typst)) typstNames.set(typst, [...typstNames.get(typst) ?? [], `\\${latex}`]);
}
for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') typstNames.set(letter + letter, [`\\mathbb{${letter}}`]);

let known = { preamble: '', parts: new Map<string, number | null>() };
/** How many parts a command needs: 1 for \sqrt, 2 for \frac, 0 for \alpha; null if there is no such command. */
export function commandParts(command: string, preamble: string): number | null {
  if (known.preamble !== preamble) known = { preamble, parts: new Map() };
  let result = known.parts.get(command);
  if (result === undefined) known.parts.set(command, result = tryParts(command, preamble));
  return result;
}
function tryParts(command: string, preamble: string): number | null {
  const macros = parseMacros(preamble);
  const own = macros.get(command.slice(1));
  if (own) return own.args - (own.optional === null ? 0 : 1);
  const parts = ownParts(command);
  if (parts !== null) return parts;
  for (let parts = 0; parts <= 3; parts++) {
    const typst = latexToTypst(normalizeLatex(expandMacros(command + '{a}'.repeat(parts), macros)));
    if (typst === command.slice(1) && !symbolMap.has(typst)) return null; // a name of Typst's
    if (typst !== null) return parts;
  }
  return null;
}

export function meaningOf(word: string, preamble: string): Meaning | null {
  if (!/^[A-Za-z][A-Za-z.]*[A-Za-z]$/.test(word)) return null;
  const template = (command: string) => ({ template: insertTemplate(command, preamble, (one) => commandParts(one, preamble) ?? 0) });
  if (parseMacros(preamble).has(word)) return template(`\\${word}`);
  if (NOT_MEANT.has(word)) return null;
  if (Object.hasOwn(MEANINGS, word)) return MEANINGS[word] ? { template: MEANINGS[word] } : null;
  if (Object.hasOwn(FONTS, word)) return { font: FONTS[word]! };
  if (/^(math(bb|cal|scr|frak|sf|tt|rm|bf|it)|boldsymbol)$/.test(word)) return { font: word };
  if (!word.includes('.') && commandParts(`\\${word}`, preamble) !== null) return template(`\\${word}`);
  for (const command of typstNames.get(word) ?? []) {
    if (command.includes('{')) return { template: command };
    if (commandParts(command, preamble) !== null) return template(command);
  }
  return null;
}
