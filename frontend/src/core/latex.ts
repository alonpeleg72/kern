// LaTeX formulas -> Typst math, for everything Typst can write itself. What the translator lacks is in latex-more.ts; see math.ts for the rest.
import { symbolMap, tex2typst } from 'tex2typst';
import { Colors } from './colors.ts';
import { insertPieces, takeOut } from './latex-more.ts';

const MACROS: Record<string, string> = {
  '\\differentialD': '\\mathrm{d}', '\\capitalDifferentialD': '\\mathrm{D}',
  '\\exponentialE': '\\mathrm{e}', '\\imaginaryI': '\\mathrm{i}', '\\imaginaryJ': '\\mathrm{j}',
  '\\mleft': '\\left', '\\mright': '\\right',
  '\\R': '\\mathbb{R}', '\\N': '\\mathbb{N}', '\\Z': '\\mathbb{Z}', '\\Q': '\\mathbb{Q}', '\\C': '\\mathbb{C}',
  '\\eq': '=', '\\lt': '<', '\\gt': '>', '\\dfrac': '\\frac', '\\tfrac': '\\frac', '\\stackrel': '\\overset',
};
export const HEBREW_RUN = /[\u0590-\u05FF\uFB1D-\uFB4F](?:[\u0590-\u05FF\uFB1D-\uFB4F\s"'-]*[\u0590-\u05FF\uFB1D-\uFB4F])?/g;
/** Commands of small packages that are a character, and those that only say which way to write. */
const CHARACTERS: Record<string, string> = { smiley: '☺', frownie: '☹', blacksmiley: '☻', lightning: '↯', davidsstar: '✡', DavidStar: '✡', sun: '☼', phone: '☎', checked: '✓', female: '♀', male: '♂' };
const CHARACTER = new RegExp(`\\\\(${Object.keys(CHARACTERS).join('|')})(?![A-Za-z])\\s*(?:\\{\\})?`, 'g');
const TEXT_IN_TEXT = /(\\(?:text\w*|mbox|hbox)\s*\{(?:[^{}\\]|\\[^A-Za-z])*)\\(?:text|mbox|hbox)\s*\{([^{}]*)\}/;
const TEXT_COMMAND = /(\\(?:text\w*|mathrm|mbox|hbox|operatorname\*?)\s*\{[^{}]*\})/;

/** Everything Typst's math understands by name. Any other word in a translation is a command left untranslated. */
const FUNCTIONS = `frac binom sqrt root text op mat vec cases cancel lr mid abs norm floor ceil round limits scripts
  overline underline overbrace underbrace overbracket underbracket overparen underparen accent grave acute breve
  bold italic upright sans frak mono bb cal scr serif class attach stretch`.split(/\s+/);
const NAMES = `hat tilde macron dash dot diaer circle caron arrow display inline script sscript primes thin med thick quad wide square sin cos tan cot sec csc sinh cosh tanh coth sech csch arcsin arccos arctan arg deg det dim exp gcd lcm hom id im inf
  ker lg lim liminf limsup ln log max min mod Pr sup tr sinc ctg tg none dif Dif`.split(/\s+/);
const KNOWN = new Set([...FUNCTIONS, ...NAMES, ...[...symbolMap.values()].filter((name) => /^[A-Za-z.]+$/.test(name))]);

/** Names that take what is in the brackets after them. After any other, brackets are only brackets: x in (0, 1]. */
const CALLABLE = new Set([...FUNCTIONS, ...NAMES]);

/** Without its argument, such a word would be printed as it is. */
const NOT_CALLED = new RegExp(`(?<![\\w.])(?:${FUNCTIONS.join('|')})(?![\\w.(])`);
/** Whether Typst math uses only names that everybody's Typst has. */
export const isStandardMath = (typst: string) =>
  [...typst.replace(/"(?:\\.|[^"\\])*"/g, '').matchAll(/[A-Za-z][A-Za-z.]*[A-Za-z]/g)].every(([word]) => KNOWN.has(word));

/** LaTeX with the parts that mean the same thing written one way, for both Typst and TeX. */
export function normalizeLatex(latex: string): string {
  // \placeholder{} is an empty slot of a template.
  let plain = latex.replace(CHARACTER, (_, name) => CHARACTERS[name]!).replace(/\\ensuremath(?![A-Za-z])/g, '').replace(/\\(?:LR|RL|textenglish|texthebrew|textLR|textRL)(?=\s*\{)/g, '\\text');
  while (TEXT_IN_TEXT.test(plain)) plain = plain.replace(TEXT_IN_TEXT, '$1$2');
  const input = plain.replace(/\\placeholder(\[[^\]]*\])?\{([^{}]*)\}/g, (_, __, body) => body || '\\square ')
    .replace(/\\sqrt\s*(\[[^\]]*\])?\s*\{\s*\}/g, (_, index = '') => `\\sqrt${index}{\\square }`) // Typst refuses an empty root
    .replace(/^\s*(?:\\\(([\s\S]*)\\\)|\\\[([\s\S]*)\\\]|\$\$?([^$]*)\$\$?)\s*$/, (_, a, b, c) => a ?? b ?? c)
    .replace(/\\(begin|end)\{(gather|gathered|split)\*?\}/g, '\\$1{aligned}').replace(/\\(?:begin|end)\{(?:equation|displaymath|math)\*?\}/g, '')
    .replace(/\\(?:label\{[^{}]*\}|nonumber|notag)(?![A-Za-z])/g, '')
    // LaTeX leaves room before the conditions.
    .replace(/\\begin\{cases\}((?:(?!\\begin\{)[\s\S])*?)\\end\{cases\}/g, (_, body) => `\\begin{cases}${body.replace(/(?<!\\)&(?!\s*\\q?quad)/g, '&\\quad ')}\\end{cases}`)
    .replace(/\\hspace\*/g, '\\hspace')
    .replace(/(^\s*|\{\s*\})(?=[_^])/g, '\\text{\uE001}') // an index of nothing
    .replace(/\\tag(\*?)\{([^{}]*)\}/g, (_, star, body) => `\\qquad\\text{${star ? body : `(${body})`}}`);
  // Hebrew letters are words, not variables: keep them together.
  return input.split(TEXT_COMMAND)
    .map((part, i) => (i % 2 ? part : part.replace(HEBREW_RUN, (run) => `\\text{${run}}`))).join('');
}

const QUOTE = '\uE000';

/**
 * "{x|" may stand alone in a formula, but within the brackets of a function Typst takes the closing one for its other half.
 * Those are escaped. Null if a function is left open all the same.
 */
function closeCalls(typst: string): string | null {
  const escaped = new Set<number>();
  for (;;) {
    const open: { at: number; call: boolean }[] = [];
    /** Brackets closed by one of another kind. */
    const odd: number[] = [];
    for (const { 0: piece, index } of typst.matchAll(/"(?:\\.|[^"\\])*"|\\.|(?:(?<![\w.])[A-Za-z][A-Za-z.]*[A-Za-z])?\(|[[{)\]}]/g)) {
      const at = index + piece.length - 1;
      const sign = piece.at(-1)!;
      if (/^["\\]/.test(piece) || escaped.has(at)) continue;
      if (/[([{]/.test(sign)) { open.push({ at, call: piece.length > 1 && CALLABLE.has(piece.slice(0, -1)) }); continue; }
      const last = open.at(-1);
      if (!last || (last.call && sign !== ')')) continue;
      open.pop();
      if (!last.call && '([{'.indexOf(typst[last.at]!) !== ')]}'.indexOf(sign)) odd.push(last.at);
    }
    const left = open.find(({ call }) => call);
    if (!left) break;
    const guilty = open.findLast(({ at, call }) => !call && at > left.at)?.at ?? odd.findLast((at) => at > left.at);
    if (guilty === undefined) return null;
    escaped.add(guilty);
  }
  return [...escaped].sort((a, b) => b - a).reduce((text, at) => `${text.slice(0, at)}\\${text.slice(at)}`, typst);
}

/** The formula in Typst math, or null if it needs something Typst does not have. */
/** What is written over or under something, marked so that it stays together: tex2typst forgets its brackets. */
const GROUP = ['\uE002', '\uE003'];
function groupStacked(latex: string): string {
  const stacked = /\\(?:overset|underset|stackrel)\s*\{/g;
  let out = '';
  let from = 0;
  while (stacked.exec(latex)) {
    const start = stacked.lastIndex;
    let end = start;
    for (let depth = 1; end < latex.length; end++) {
      if (latex[end] === '\\') end++;
      else if (latex[end] === '{') depth++;
      else if (latex[end] === '}' && --depth === 0) break;
    }
    const inside = latex.slice(start, end);
    if (inside.trim().length < 2 || end >= latex.length) continue;
    out += latex.slice(from, start) + GROUP[0] + groupStacked(inside) + GROUP[1];
    from = stacked.lastIndex = end;
  }
  return out + latex.slice(from);
}

export function latexToTypst(normalized: string, display = true, colors = COLORS): string | null {
  try { return translate(normalized, display, colors); } catch { return null; }
}

const COLORS = new Colors();

/** Throws if something is not known. */
function translate(latex: string, display: boolean, colors: Colors): string {
  const { latex: known, pieces } = takeOut(latex, { display, colors, translate: (part, big) => translate(normalizeLatex(part), big, colors) });
  const typst = translateKnown(known);
  if (typst === null) throw new Error('This formula could not be translated');
  return insertPieces(typst, pieces);
}

function translateKnown(normalized: string): string | null {
  let typst: string;
  try {
    // A quote, as in Hebrew abbreviations, would end the text it is in.
    typst = tex2typst(groupStacked(normalized).replaceAll('"', QUOTE), { customTexMacros: MACROS, fracToSlash: false })
      .replace(/\uE002\s*/g, '(').replace(/\s*\uE003/g, ')');
  } catch { return null; }
  const words = typst.replace(/"(?:\\.|[^"\\])*"/g, '').replace(/#(?:h|v)\([^()]*\)|\w+:|#none/g, '');
  if (/[#\\](?![\s\\#${}[\]_^&;,/'"*`|()<>=~@%:.!?+-])/.test(words)) return null;
  if (NOT_CALLED.test(words)) return null;
  for (const [word] of words.matchAll(/[A-Za-z][A-Za-z.]*[A-Za-z]/g)) if (!KNOWN.has(word)) return null;
  const balanced = closeCalls(typst);
  return balanced === null ? null : balanced.replaceAll('\uE001', '').replaceAll(QUOTE, '\\"').split(/("(?:\\.|[^"\\])*")/).map((part, i) => (i % 2 ? part : part
    .replace(/(?<![\w."#])([A-Za-z][A-Za-z.]*[A-Za-z])\(/g, (all, name) => (CALLABLE.has(name) ? all : `${name} (`))
    .replace(/#none(?=[_^])/g, '""')
    // An empty numerator or denominator.
    .replace(/(?<![\w.])(frac|binom)\((?=\s*,)/g, '$1(""').replace(/((?<![\w.])(?:frac|binom)\([^()]*,)\s*\)/g, '$1 "")'))).join('')
    .replace(/(?<![\w."])square(?![\w."])/g, 'square.stroked').replace(/(?<![\w."])alef(?![A-Za-z."])/g, 'aleph')
    .replace(/\^prime(?![\w.])/g, "'")
    .replace(/(?<![\w.])middle (\S+)/g, 'mid($1)')
    // |x| rather than | x |: Typst keeps the spaces inside bars.
    .replace(/(?<!\|)\| (?=[\w(])/g, '|').replace(/(?<=[\w)']) \|(?!\|)/g, '|')
    .trim();
}
