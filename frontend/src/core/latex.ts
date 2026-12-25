// The math editor speaks LaTeX; Typst has its own math language.
import { symbolMap, tex2typst } from 'tex2typst';

const MACROS: Record<string, string> = {
  '\\differentialD': '\\mathrm{d}', '\\capitalDifferentialD': '\\mathrm{D}',
  '\\exponentialE': '\\mathrm{e}', '\\imaginaryI': '\\mathrm{i}', '\\imaginaryJ': '\\mathrm{j}',
  '\\mleft': '\\left', '\\mright': '\\right',
  '\\R': '\\mathbb{R}', '\\N': '\\mathbb{N}', '\\Z': '\\mathbb{Z}', '\\Q': '\\mathbb{Q}', '\\C': '\\mathbb{C}',
  '\\eq': '=', '\\lt': '<', '\\gt': '>', '\\dfrac': '\\frac', '\\tfrac': '\\frac', '\\stackrel': '\\overset',
};
const HEBREW_RUN = /[\u0590-\u05FF\uFB1D-\uFB4F](?:[\u0590-\u05FF\uFB1D-\uFB4F\s"'-]*[\u0590-\u05FF\uFB1D-\uFB4F])?/g;
const TEXT_COMMAND = /(\\(?:text\w*|mathrm|operatorname\*?)\s*\{[^{}]*\})/;
/** Commands whose Typst function happens to have the same name. */
const SAME_NAME = new Set(['frac', 'binom', 'text', 'overbrace', 'underbrace', 'cancel', 'cases', 'mat', 'op', 'left', 'right', 'middle', 'begin', 'end', 'operatorname', 'square']);

export interface MathResult { typst: string; unknown: string[] }

export function latexToTypst(latex: string): MathResult {
  // \placeholder{} is an empty slot of a template.
  let input = latex.replace(/\\placeholder(\[[^\]]*\])?\{([^{}]*)\}/g, (_, __, body) => body || '\\square ');
  // Hebrew letters are words, not variables: keep them together.
  input = input.split(TEXT_COMMAND)
    .map((part, i) => (i % 2 ? part : part.replace(HEBREW_RUN, (run) => `\\text{${run}}`))).join('');

  const convert = (extra: Record<string, string> = {}) =>
    tex2typst(input, { customTexMacros: { ...MACROS, ...extra }, fracToSlash: false });

  let typst = convert();
  const withoutStrings = typst.replace(/"(?:\\.|[^"\\])*"/g, '');
  const unknown = [...new Set([...input.matchAll(/\\([A-Za-z]+)/g)].map((match) => match[1]!))].filter((name) =>
    !symbolMap.has(name) && !SAME_NAME.has(name) && !(`\\${name}` in MACROS)
    && new RegExp(`(?<![\\w.])${name}(?![\\w.])`).test(withoutStrings));
  if (unknown.length) typst = convert(Object.fromEntries(unknown.map((name) => [`\\${name}`, `\\text{${name}}`])));

  typst = typst
    .replace(/(?<![\w."])square(?![\w."])/g, 'square.stroked')
    .replace(/\^prime(?![\w.])/g, "'")
    .replace(/(?<![\w.])middle (\S+)/g, 'mid($1)')
    // |x| rather than | x |: Typst keeps the spaces inside bars.
    .replace(/(?<!\|)\| (?=[\w(])/g, '|').replace(/(?<=[\w)']) \|(?!\|)/g, '|')
    .trim();
  return { typst, unknown };
}
