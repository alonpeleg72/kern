// LaTeX formulas -> Typst math, for everything Typst can write itself. See math.ts for the rest.
import { symbolMap, tex2typst } from 'tex2typst';

const MACROS: Record<string, string> = {
  '\\differentialD': '\\mathrm{d}', '\\capitalDifferentialD': '\\mathrm{D}',
  '\\exponentialE': '\\mathrm{e}', '\\imaginaryI': '\\mathrm{i}', '\\imaginaryJ': '\\mathrm{j}',
  '\\mleft': '\\left', '\\mright': '\\right',
  '\\R': '\\mathbb{R}', '\\N': '\\mathbb{N}', '\\Z': '\\mathbb{Z}', '\\Q': '\\mathbb{Q}', '\\C': '\\mathbb{C}',
  '\\eq': '=', '\\lt': '<', '\\gt': '>', '\\dfrac': '\\frac', '\\tfrac': '\\frac', '\\stackrel': '\\overset',
};
export const HEBREW_RUN = /[\u0590-\u05FF\uFB1D-\uFB4F](?:[\u0590-\u05FF\uFB1D-\uFB4F\s"'-]*[\u0590-\u05FF\uFB1D-\uFB4F])?/g;
const TEXT_COMMAND = /(\\(?:text\w*|mathrm|mbox|hbox|operatorname\*?)\s*\{[^{}]*\})/;

/** Everything Typst's math understands by name. Any other word in a translation is a command left untranslated. */
const FUNCTIONS = `frac binom sqrt root text op mat vec cases cancel lr mid abs norm floor ceil round limits scripts
  overline underline overbrace underbrace overbracket underbracket overparen underparen accent grave acute breve
  bold italic upright sans frak mono bb cal scr serif class attach stretch`.split(/\s+/);
const NAMES = `hat tilde macron dash dot diaer circle caron arrow display inline script sscript primes thin med thick quad wide square sin cos tan cot sec csc sinh cosh tanh coth sech csch arcsin arccos arctan arg deg det dim exp gcd lcm hom id im inf
  ker lg lim liminf limsup ln log max min mod Pr sup tr sinc ctg tg none dif Dif`.split(/\s+/);
const KNOWN = new Set([...FUNCTIONS, ...NAMES, ...[...symbolMap.values()].filter((name) => /^[A-Za-z.]+$/.test(name))]);

/** Without its argument, such a word would be printed as it is. */
const NOT_CALLED = new RegExp(`(?<![\\w.])(?:${FUNCTIONS.join('|')})(?![\\w.(])`);
/** Translated, but to something else than LaTeX shows. Found by comparing all commands with MathJax. */
const DIFFERENT = new RegExp([
  /\\(?:tiny|smash|acute|grave|breve|underparen|underbracket|overparen|overbracket|substack|[rl]hd|diamond|cal|scr|frak|mathring)(?![A-Za-z])/,
  /\\begin\{(?:alignat\*?|alignedat|subarray)\}/,
  /\\begin\{array\}\{(?![c|\s]*\})/, // columns that are not centered
].map((pattern) => pattern.source).join('|'));

/** Whether Typst math uses only names that everybody's Typst has. */
export const isStandardMath = (typst: string) =>
  [...typst.replace(/"(?:\\.|[^"\\])*"/g, '').matchAll(/[A-Za-z][A-Za-z.]*[A-Za-z]/g)].every(([word]) => KNOWN.has(word));

/** LaTeX with the parts that mean the same thing written one way, for both Typst and MathJax. */
export function normalizeLatex(latex: string): string {
  // \placeholder{} is an empty slot of a template.
  const input = latex.replace(/\\placeholder(\[[^\]]*\])?\{([^{}]*)\}/g, (_, __, body) => body || '\\square ')
    .replace(/\\sqrt\s*(\[[^\]]*\])?\s*\{\s*\}/g, (_, index = '') => `\\sqrt${index}{\\square }`) // Typst refuses an empty root
    .replace(/^\s*(?:\\\(([\s\S]*)\\\)|\\\[([\s\S]*)\\\]|\$\$?([^$]*)\$\$?)\s*$/, (_, a, b, c) => a ?? b ?? c)
    .replace(/\\(begin|end)\{(gather|gathered|split)\*?\}/g, '\\$1{aligned}').replace(/\\(?:begin|end)\{(?:equation|displaymath|math)\*?\}/g, '')
    .replace(/\\(?:label\{[^{}]*\}|nonumber|notag)(?![A-Za-z])/g, '')
    .replace(/\\tag(\*?)\{([^{}]*)\}/g, (_, star, body) => `\\qquad\\text{${star ? body : `(${body})`}}`);
  // Hebrew letters are words, not variables: keep them together.
  return input.split(TEXT_COMMAND)
    .map((part, i) => (i % 2 ? part : part.replace(HEBREW_RUN, (run) => `\\text{${run}}`))).join('');
}

/** The formula in Typst math, or null if it needs something Typst does not have. */
export function latexToTypst(normalized: string, display = true): string | null {
  if (DIFFERENT.test(normalized) || (!display && /\\(?:dfrac|dbinom)(?![A-Za-z])/.test(normalized))) return null;
  let typst: string;
  try {
    typst = tex2typst(normalized, { customTexMacros: MACROS, fracToSlash: false });
  } catch { return null; }
  const words = typst.replace(/"(?:\\.|[^"\\])*"/g, '').replace(/#(?:h|v)\([^()]*\)|\w+:|#none/g, '');
  if (/[#\\](?![\s\\#${}[\]_^&;,/'"*`|()<>=~@%:.!?+-])/.test(words)) return null;
  if (NOT_CALLED.test(words)) return null;
  for (const [word] of words.matchAll(/[A-Za-z][A-Za-z.]*[A-Za-z]/g)) if (!KNOWN.has(word)) return null;
  return typst
    .replace(/(?<![\w."])square(?![\w."])/g, 'square.stroked')
    .replace(/\^prime(?![\w.])/g, "'")
    .replace(/(?<![\w.])middle (\S+)/g, 'mid($1)')
    // |x| rather than | x |: Typst keeps the spaces inside bars.
    .replace(/(?<!\|)\| (?=[\w(])/g, '|').replace(/(?<=[\w)']) \|(?!\|)/g, '|')
    .trim();
}
