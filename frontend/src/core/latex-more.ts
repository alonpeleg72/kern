// LaTeX's math that the translator (tex2typst) does not know, written in Typst here. Each such part of a formula is
// translated on its own and leaves one sign behind, which holds its place while the rest is translated.
import { DELIMITERS, FUNCTIONS, SPACES, SYMBOLS } from '../math/model.ts';
import { symbolMap } from 'tex2typst';
import { chemistry } from './chemistry.ts';
import { Colors } from './colors.ts';
import { expandMacros, parseMacros, readArgument, readOptional, withoutComments } from './macros.ts';
import { str } from './typst.ts';

/** Thrown when something is known to nobody here. TeX may know it. */
export class Unknown extends Error {}

export interface Pieces { latex: string; pieces: string[] }
interface Around { display: boolean; colors: Colors; /** Of a whole formula; throws Unknown. */ translate(latex: string, display: boolean): string }

const HOLDER = 0xe100;
const HOLDERS = /\s*([\uE100-\uEFFF])\s*/g;

/** Puts the pieces where they belong. */
export function insertPieces(typst: string, pieces: string[]): string {
  return typst.replace(HOLDERS, (all, sign: string, at: number) => {
    const piece = pieces[sign.charCodeAt(0) - HOLDER]!;
    const next = typst[at + all.length] ?? '';
    // Typst shows spaces beside content that is not math of its own.
    if (piece[0] !== '#') return `${/^\s/.test(all) || /[A-Za-z.)\]"]$/.test(typst.slice(0, at)) ? ' ' : ''}${piece}${/\s$/.test(all) || /[A-Za-z(]/.test(next) ? ' ' : ''}`;
    const lineEnds = typst[at - 1] === '\\' && typst[at - 2] !== '\\'; // a \ right before a sign would mean that sign
    return `${lineEnds ? ' ' : ''}${piece}${/^[_^'),]?$/.test(next) ? '' : ';'}`;
  });
}

const CLASS: Record<string, string> = { bin: 'binary', rel: 'relation', open: 'opening', close: 'closing', punct: 'punctuation' };
/** Signs whose translation has another meaning than LaTeX's. */
const OTHERWISE = new Set(['lhd', 'rhd', 'unlhd', 'unrhd', 'diamond', 'Box', 'square']);
const LIMITS = new Set(['injlim', 'projlim', 'varinjlim', 'varprojlim', 'varliminf', 'varlimsup', 'argmax', 'argmin']);
const LETTERS = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ');
const ACCENTS: Record<string, string> = { acute: 'acute', grave: 'grave', breve: 'breve', check: 'caron', mathring: 'circle', widecheck: 'caron', overleftrightarrow: 'arrow.l.r', overparen: 'paren.t', overbracket: 'bracket.t' };
const UNDER: Record<string, string> = { underrightarrow: 'arrow.r', underleftarrow: 'arrow.l', underleftrightarrow: 'arrow.l.r' };
const ARROWS: Record<string, string> = {
  xrightarrow: 'arrow.r', xleftarrow: 'arrow.l', xleftrightarrow: 'arrow.l.r', xRightarrow: 'arrow.r.double', xLeftarrow: 'arrow.l.double', xLeftrightarrow: 'arrow.l.r.double', xmapsto: 'arrow.r.bar',
  xhookrightarrow: 'arrow.r.hook', xhookleftarrow: 'arrow.l.hook', xtwoheadrightarrow: 'arrow.r.twohead', xtwoheadleftarrow: 'arrow.l.twohead', xlongequal: '=', xtofrom: 'arrows.rl',
  xrightharpoonup: 'harpoon.rt', xrightharpoondown: 'harpoon.rb', xleftharpoonup: 'harpoon.lt', xleftharpoondown: 'harpoon.lb', xrightleftharpoons: 'harpoons.rtlb', xleftrightharpoons: 'harpoons.ltrb',
  xRightleftharpoons: 'harpoons.rtlb', xLeftrightharpoons: 'harpoons.ltrb',
};
/** Fonts: commands with a part, and the old ones that go on to the end of the group. */
const FONTS: Record<string, string> = {
  mathscr: 'scr', mathfrak: 'frak', mathup: 'upright', mathnormal: 'italic', Bbb: 'bb', mathbfup: 'bold upright', mathbfit: 'bold italic', mathbffrak: 'bold frak', mathbfscr: 'bold scr', mathbfcal: 'bold cal', mathsfup: 'sans upright', mathsfit: 'sans italic',
  mathbfsf: 'bold sans', mathbfsfup: 'bold sans', mathbfsfit: 'bold italic sans', symrm: 'upright', symup: 'upright', symnormal: 'italic', symbf: 'bold', symbfup: 'bold upright', symit: 'italic', symbfit: 'bold italic', symbb: 'bb', symfrak: 'frak', symbffrak: 'bold frak',
  symscr: 'scr', symbfscr: 'bold scr', symsf: 'sans', symsfup: 'sans', symbfsf: 'bold sans', symbfsfup: 'bold sans', symsfit: 'italic sans', symbfsfit: 'bold italic sans', symtt: 'mono', symcal: 'cal', symbfcal: 'bold cal',
};
const SWITCHES: Record<string, string> = {
  rm: 'upright', bf: 'bold upright', it: 'italic', mit: 'italic', sf: 'sans', tt: 'mono', cal: 'cal', scr: 'scr', frak: 'frak', oldstyle: '', boldmath: 'bold', displaystyle: 'display', textstyle: 'inline', scriptstyle: 'script', scriptscriptstyle: 'sscript',
};
const SIZES: Record<string, number> = { Tiny: .5, tiny: .5, scriptsize: .7, footnotesize: .8, small: .9, normalsize: 1, large: 1.2, Large: 1.44, LARGE: 1.728, huge: 2.074, Huge: 2.488 };
/** Text -> how Typst makes it so. */
const TEXTS: Record<string, string> = { text: '', textrm: '', textnormal: '', textup: '', mbox: '', hbox: '', textmd: '', textbf: 'weight: "bold"', textit: 'style: "italic"', textsl: 'style: "italic"', emph: 'style: "italic"', textsc: 'features: ("smcp",)', textsf: 'sans', texttt: 'mono' };
const TEXT_SIGNS: Record<string, string> = {
  textbackslash: '\\', textbar: '|', textbraceleft: '{', textbraceright: '}', textbullet: '•', textellipsis: '…', dots: '…', ldots: '…', textemdash: '—', textendash: '–', textexclamdown: '¡', textquestiondown: '¿', textgreater: '>', textless: '<',
  textquotedblleft: '“', textquotedblright: '”', textquoteleft: '‘', textquoteright: '’', textunderscore: '_', textvisiblespace: '␣', textdollar: '$', textasciicircum: '^', textasciitilde: '~', textasteriskcentered: '∗', textdagger: '†', textdaggerdbl: '‡',
  textordfeminine: 'ª', textordmasculine: 'º', textparagraph: '¶', textperiodcentered: '·', textsection: '§', textacutedbl: '˝', textasciiacute: '´', textasciibreve: '˘', textasciicaron: 'ˇ', textasciidieresis: '¨', textasciimacron: '¯', textgravedbl: '˵', texttildelow: '˷',
  textbaht: '฿', textcent: '¢', textcolonmonetary: '₡', textcurrency: '¤', textdong: '₫', texteuro: '€', textflorin: 'ƒ', textguarani: '₲', textlira: '₤', textnaira: '₦', textpeso: '₱', textsterling: '£', textwon: '₩', textyen: '¥', textcircledP: '℗', textcopyleft: '🄯',
  textcopyright: '©', textregistered: '®', textservicemark: '℠', texttrademark: '™', textbardbl: '‖', textbigcircle: '◯', textblank: '␢', textbrokenbar: '¦', textdiscount: '⁒', textestimated: '℮', textinterrobang: '‽', textinterrobangdown: '⸘', textmusicalnote: '♪', textnumero: '№', textopenbullet: '◦',
  textpertenthousand: '‱', textperthousand: '‰', textrecipe: '℞', textreferencemark: '※', textlangle: '〈', textrangle: '〉', textlbrackdbl: '⟦', textrbrackdbl: '⟧', textlquill: '⁅', textrquill: '⁆', textcelsius: '℃', textdegree: '°', textdiv: '÷', textdownarrow: '↓',
  textfractionsolidus: '⁄', textleftarrow: '←', textlnot: '¬', textmho: '℧', textminus: '−', textmu: 'µ', textohm: 'Ω', textonehalf: '½', textonequarter: '¼', textonesuperior: '¹', textpm: '±', textrightarrow: '→', textsurd: '√', textthreequarters: '¾', textthreesuperior: '³',
  texttimes: '×', texttwosuperior: '²', textuparrow: '↑', textborn: '★', textdied: '†', textdivorced: '⚮', textmarried: '⚭', textcompwordmark: '', ohm: 'Ω', degree: '°', celsius: '℃', perthousand: '‰', micro: 'µ', copyright: '©', pounds: '£', S: '§', P: '¶', dag: '†', ddag: '‡', ss: 'ß', aa: 'å', AA: 'Å', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ',
};
const COMBINING: Record<string, string> = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030c', H: '\u030b', c: '\u0327', k: '\u0328', r: '\u030a', d: '\u0323', b: '\u0331' };

/** Written in simpler LaTeX: how many parts, and what stands for them. Those of the physics package that only it has included. */
const REWRITTEN: Record<string, [number, string]> = {
  cfrac: [2, '\\frac{\\displaystyle #1}{\\displaystyle #2}'], splitfrac: [2, '\\begin{array}{l}#1\\\\ #2\\end{array}'], splitdfrac: [2, '\\begin{array}{l}\\displaystyle #1\\\\ \\displaystyle #2\\end{array}'],
  ketbra: [2, '\\left|#1\\right\\rangle\\left\\langle #2\\right|'], Ketbra: [2, '\\left|#1\\right\\rangle\\left\\langle #2\\right|'], bra: [1, '\\langle #1|'], ket: [1, '|#1\\rangle'], braket: [1, '\\langle #1\\rangle'],
  Bra: [1, '\\left\\langle #1\\right|'], Ket: [1, '\\left|#1\\right\\rangle'], Braket: [1, '\\left\\langle #1\\right\\rangle'], set: [1, '\\{#1\\}'], Set: [1, '\\left\\{#1\\right\\}'],
  abs: [1, '\\left|#1\\right|'], norm: [1, '\\left\\Vert #1\\right\\Vert'], qty: [1, '\\left\\{#1\\right\\}'], eval: [1, '\\left.#1\\right|'], order: [1, '\\mathcal{O}\\left(#1\\right)'], comm: [2, '\\left[#1,#2\\right]'], commutator: [2, '\\left[#1,#2\\right]'],
  acomm: [2, '\\left\\{#1,#2\\right\\}'], pb: [2, '\\left\\{#1,#2\\right\\}'], dyad: [2, '\\left|#1\\right\\rangle\\left\\langle #2\\right|'], ip: [2, '\\left\\langle #1\\middle|#2\\right\\rangle'], innerproduct: [2, '\\left\\langle #1\\middle|#2\\right\\rangle'],
  ev: [1, '\\left\\langle #1\\right\\rangle'], expval: [1, '\\left\\langle #1\\right\\rangle'], mel: [3, '\\left\\langle #1\\middle|#2\\middle|#3\\right\\rangle'], matrixel: [3, '\\left\\langle #1\\middle|#2\\middle|#3\\right\\rangle'],
  vb: [1, '\\mathbf{#1}'], vectorbold: [1, '\\mathbf{#1}'], va: [1, '\\vec{\\mathbf{#1}}'], vu: [1, '\\hat{\\mathbf{#1}}'], grad: [0, '\\boldsymbol{\\nabla}'], curl: [0, '\\boldsymbol{\\nabla}\\times'], divergence: [0, '\\boldsymbol{\\nabla}\\cdot'], laplacian: [0, '\\nabla^{2}'],
  cp: [0, '\\boldsymbol{\\times}'], dotproduct: [0, '\\boldsymbol{\\cdot}'], crossproduct: [0, '\\boldsymbol{\\times}'], qq: [1, '\\quad\\text{#1}\\quad'], qc: [0, ',\\quad'], qand: [0, '\\quad\\text{and}\\quad'], qor: [0, '\\quad\\text{or}\\quad'], qif: [0, '\\quad\\text{if}\\quad'],
  qthen: [0, '\\quad\\text{then}\\quad'], qwhere: [0, '\\quad\\text{where}\\quad'], qfor: [0, '\\quad\\text{for}\\quad'], qall: [0, '\\quad\\text{all}\\quad'], mqty: [1, '\\begin{matrix}#1\\end{matrix}'], pmqty: [1, '\\begin{pmatrix}#1\\end{pmatrix}'],
  bmqty: [1, '\\begin{bmatrix}#1\\end{bmatrix}'], vmqty: [1, '\\begin{vmatrix}#1\\end{vmatrix}'], smqty: [1, '\\begin{smallmatrix}#1\\end{smallmatrix}'], tr: [0, '\\operatorname{tr}'], Tr: [0, '\\operatorname{Tr}'], rank: [0, '\\operatorname{rank}'], erf: [0, '\\operatorname{erf}'], Res: [0, '\\operatorname{Res}'],
  refeq: [1, '\\text{(???)}'], pu: [1, '\\mathrm{#1}'], unit: [1, '\\mathrm{#1}'], mathmbox: [1, '{#1}'], cramped: [1, '{#1}'], mathord: [1, '{#1}'], matrix: [1, '\\begin{matrix}#1\\end{matrix}'], pmatrix: [1, '\\begin{pmatrix}#1\\end{pmatrix}'], cases: [1, '\\begin{cases}#1\\end{cases}'],
  smallint: [0, '\\textstyle\\int'], idotsint: [0, '\\int\\cdots\\int'], And: [0, '\\;\\&\\;'], negmedspace: [0, '\\hspace{-0.222em}'], negthickspace: [0, '\\hspace{-0.278em}'], nobreakspace: [0, '\\ '], enspace: [0, '\\hspace{0.5em}'], enskip: [0, '\\hspace{0.5em}'], negthinspace: [0, '\\!'], thinspace: [0, '\\,'], medspace: [0, '\\:'], thickspace: [0, '\\;'], space: [0, '\\ '],
  iff: [0, '\\Longleftrightarrow'], impliedby: [0, '\\Longleftarrow'], lnot: [0, '\\neg'], owns: [0, '\\ni'], tripledash: [0, '\\text{---}'], centercolon: [0, '\\mathrel{:}'], ordinarycolon: [0, ':'],
  Eqqcolon: [0, '\\mathrel{=\\!\\!::}'], Eqcolon: [0, '\\mathrel{-\\!\\!::}'], colonapprox: [0, '\\mathrel{:\\!\\!\\approx}'], Colonapprox: [0, '\\mathrel{::\\!\\!\\approx}'], colonsim: [0, '\\mathrel{:\\!\\!\\sim}'], Colonsim: [0, '\\mathrel{::\\!\\!\\sim}'],
  nuparrow: [0, '\\mathrel{\\cancel{\\uparrow}}'], ndownarrow: [0, '\\mathrel{\\cancel{\\downarrow}}'],
  longrightleftharpoons: [0, '\\xrightleftharpoons{}'], longRightleftharpoons: [0, '\\xrightleftharpoons{}'], longLeftrightharpoons: [0, '\\xleftrightharpoons{}'], longleftrightarrows: [0, '\\xtofrom{}'],
};
const NOTHING = new Set(['label', 'nonscript', 'strut', 'mathstrut', 'relax', 'allowbreak', 'nobreak', 'displaylimits', 'adjustlimits', 'noindent', 'centering', 'arraystretch', 'newtagform', 'renewtagform', 'usetagform']);
/** Environments that differ from a simpler one by a star, a part or their size. */
const GATHERED: Record<string, string> = { alignat: 'aligned', alignedat: 'aligned', xalignat: 'aligned', xxalignat: 'aligned', flalign: 'aligned', multlined: 'aligned' };
const FENCES: Record<string, [string, string]> = { matrix: ['.', '.'], pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['\\{', '\\}'], vmatrix: ['|', '|'], Vmatrix: ['\\|', '\\|'] };
const FENCE = /^empheq(big)?(l|r)(brace|brack|angle|paren|vert|Vert|floor|ceil)$/;

/** Rows and cells of a table, without what is in groups and other environments. */
export function splitTable(body: string): string[][] {
  const rows: string[][] = [['']];
  let depth = 0;
  for (let at = 0; at < body.length; at++) {
    const row = rows.at(-1)!;
    let piece = body[at]!;
    if (piece === '\\') {
      piece = /^\\(?:(?:begin|end)\s*\{[^{}]*\}|[A-Za-z]+|[\s\S]?)/.exec(body.slice(at))![0];
      if (/^\\(begin|left)(?![A-Za-z])/.test(piece)) depth++;
      else if (/^\\(end|right)(?![A-Za-z])/.test(piece)) depth--;
      at += piece.length - 1;
      if (!depth && (piece === '\\\\' || piece === '\\cr' || piece === '\\tabularnewline')) {
        const gap = /^\*?\s*\[[^\]]*\]/.exec(body.slice(at + 1))?.[0] ?? '';
        at += gap.length;
        rows.push(['']);
        continue;
      }
    } else if (piece === '{') depth++;
    else if (piece === '}') depth--;
    else if (piece === '&' && !depth) { row.push(''); continue; }
    row[row.length - 1] += piece;
  }
  if (rows.length > 1 && rows.at(-1)!.join('').trim() === '') rows.pop();
  return rows;
}

const length = (value: string): string | null => {
  const [, number, unit] = /^\s*(-?\d*\.?\d+)\s*(em|ex|pt|mm|cm|in|mu|bp|pc|px)/.exec(value) ?? [];
  if (!unit) return null;
  const scale = ({ ex: [.43, 'em'], mu: [1 / 18, 'em'], bp: [1, 'pt'], pc: [12, 'pt'], px: [.75, 'pt'] } as Record<string, [number, string]>)[unit] ?? [1, unit];
  return `${+(+number! * scale[0]).toFixed(4)}${scale[1]}`;
};

/** Words in quotes, in another font. */
function styled(words: string, look: string): string {
  if (look === 'sans' || look === 'mono') return `#$${look}(upright(${words}))$`;
  return `#text(${look}, $${/bold/.test(look) ? `bold(upright(${words}))` : /italic/.test(look) ? `italic(${words})` : `upright(${words})`}$)`;
}

class Reader {
  readonly pieces: string[] = [];
  private readonly around: Around;
  /** Inside how many groups. */
  private depth = 0;
  constructor(around: Around) { this.around = around; }

  private hold(typst: string): string {
    if (this.pieces.length > 0xe00) throw new Unknown('This formula is too long');
    this.pieces.push(typst);
    return `{${String.fromCharCode(HOLDER + this.pieces.length - 1)}}`;
  }
  /** A formula as an argument of a Typst function, whatever brackets and commas are in it. */
  private math(latex: string, display = false): string {
    const typst = latex.trim() ? this.around.translate(latex, display) : '""';
    return `#$${typst || '""'}$`;
  }
  private color(name: string, model?: string): string {
    const color = this.around.colors.hex(name, model);
    if (!color) throw new Unknown(`The colour ${name} is not known`);
    return `rgb(${str(color)})`;
  }

  /** What \text{…} and the like say, with formulas and commands inside. */
  private words(source: string, look: string): string {
    const out: string[] = [];
    let plain = '';
    const flush = () => { if (plain) out.push(look ? styled(str(plain), look) : str(plain)); plain = ''; };
    for (let at = 0; at < source.length;) {
      const sign = source[at]!;
      if (sign === '$') {
        const end = source.indexOf('$', at + 1);
        if (end < 0) throw new Unknown('A $ is missing');
        flush();
        out.push(this.math(source.slice(at + 1, end)));
        at = end + 1;
      } else if (sign === '{') {
        const group = readArgument(source, at);
        if (!group) throw new Unknown('A } is missing');
        flush();
        if (group.value) out.push(this.words(group.value, look));
        at = group.end;
      } else if (sign === '~') { plain += '\u00a0'; at++;
      } else if (sign === '\\') {
        const [all, name] = /^\\([A-Za-z]+|[\s\S]?)\s*/.exec(source.slice(at))!;
        const after = at + (/^\\[A-Za-z]/.test(all) ? all.length : 2);
        if (Object.hasOwn(TEXTS, name!)) {
          const part = readArgument(source, after);
          if (!part) throw new Unknown(`\\${name} has nothing to write`);
          flush();
          if (part.value) out.push(this.words(part.value, TEXTS[name!]! || look));
          at = part.end;
        } else if (Object.hasOwn(SIZES, name!)) {
          flush();
          out.push(`#text(${SIZES[name!]}em, $${this.words(source.slice(after), look) || '""'}$)`);
          break;
        } else if (/^(?:color|textcolor)$/.test(name!)) {
          const model = readOptional(source, after);
          const color = readArgument(source, model?.end ?? after);
          const part = name === 'textcolor' && color ? readArgument(source, color.end) : { value: source.slice(color?.end ?? 0), end: source.length };
          if (!color || !part) throw new Unknown(`\\${name} needs a colour`);
          flush();
          out.push(`#text(fill: ${this.color(color.value, model?.value)}, $${this.words(part.value, look) || '""'}$)`);
          at = part.end;
        } else if (Object.hasOwn(TEXT_SIGNS, name!)) { plain += TEXT_SIGNS[name!]; at = after + (/^\{\}/.exec(source.slice(after))?.[0].length ?? 0);
        } else if (Object.hasOwn(COMBINING, name!)) {
          const letter = readArgument(source, after);
          if (!letter) throw new Unknown(`\\${name} has no letter`);
          plain += (letter.value.replace(/\\([ij])(?![A-Za-z])/, '$1') + COMBINING[name!]).normalize('NFC');
          at = letter.end;
        } else if (/^[{}$&#%_ ]$/.test(name!)) { plain += name; at = after;
        } else if (/^[,;:!]$/.test(name!)) { plain += name === '!' ? '' : '\u2009'; at = after;
        } else if (/^(rm|normalfont|textstyle|displaystyle|protect|selectfont|upshape|mdseries|rmfamily)$/.test(name!)) at = after;
        else if (/^(bf|bfseries|it|itshape|em|sl|sf|sffamily|tt|ttfamily)$/.test(name!)) {
          flush();
          const kind = /^b/.test(name!) ? 'textbf' : /^(i|e|sl)/.test(name!) ? 'textit' : /^s/.test(name!) ? 'textsf' : 'texttt';
          const rest = this.words(source.slice(after), TEXTS[kind]!);
          if (rest) out.push(rest);
          break;
        } else { // a sign, or something of math
          flush();
          const [command] = /^\\[A-Za-z]+(?:\s*(?:\[[^\]]*\]|\{(?:[^{}]|\{[^{}]*\})*\}))*/.exec(source.slice(at)) ?? [''];
          if (!command) throw new Unknown(`${all} is not known`);
          out.push(this.math(command));
          at += command.length;
        }
      } else { plain += sign === '\n' ? ' ' : sign; at++; }
    }
    flush();
    if (!out.length) return '';
    // Pieces beside each other, with no spaces of Typst's between them.
    const body = out.reduce((all, piece) => all + (all && piece[0] === '"' && !all.endsWith('"') ? ';' : '') + (piece[0] === '"' && all.endsWith('"') ? `#${piece}` : piece), '');
    return out.length === 1 ? out[0]! : `#$${body}$`;
  }

  /** Where the group ends that `at` is in: a switch such as \color holds until there. */
  private rest(text: string, at: number): number {
    let depth = 0;
    for (let i = at; i < text.length; i++) {
      if (text[i] === '{') i = (readArgument(text, i)?.end ?? text.length) - 1;
      else if (text[i] === '&' && !depth) return i;
      else if (text[i] === '\\') {
        const [command] = /^\\(?:(?:begin|end)\s*\{[^{}]*\}|[A-Za-z]+|[\s\S]?)/.exec(text.slice(i))!;
        if (/^\\(begin|left)(?![A-Za-z])/.test(command)) depth++;
        else if (/^\\(end|right)(?![A-Za-z])/.test(command)) { if (!depth) return i; depth--; }
        else if (!depth && /^\\(\\|middle|cr)$/.test(command)) return i;
        i += command.length - 1;
      }
    }
    return text.length;
  }

  convert(text: string): string {
    let out = '';
    let at = 0;
    const need = (name: string, after: number): string => {
      const part = readArgument(text, after);
      if (!part) throw new Unknown(`\\${name} needs something after it`);
      at = part.end;
      return part.value;
    };
    const optional = (): string | null => { const part = readOptional(text, at); if (part) at = part.end; return part?.value ?? null; };
    const star = (): boolean => { const found = /^\s*\*/.exec(text.slice(at)); if (found) at += found[0].length; return !!found; };

    while (at < text.length) {
      if (text[at] === '{') {
        const group = readArgument(text, at);
        if (!group) throw new Unknown('A } is missing');
        this.depth++;
        out += `{${this.convert(group.value)}}`;
        this.depth--;
        at = group.end;
        continue;
      }
      if (text[at] === '@') { out += this.hold('\\@'); at++; continue; }
      if (text[at] !== '\\') { out += text[at++]; continue; }
      const [all, name] = /^\\([A-Za-z]+|[\s\S]?)/.exec(text.slice(at))! as unknown as [string, string];
      const from = at;
      at += all.length;

      if (name === '#') { out += this.hold('\\#'); continue; }
      const big = /^(big|Big|bigg|Bigg)([lrm]?)$/.exec(name);
      if (big || name === 'middle') {
        const [delimiter] = /^\s*(?:\\(?:[A-Za-z]+|[\s\S])|[\s\S])?/.exec(text.slice(at))!;
        const sign = DELIMITERS[delimiter.trim()];
        if (sign === undefined) throw new Unknown(`\\${name} needs a bracket`);
        at += delimiter.length;
        if (!sign) continue;
        const kind = { l: 'opening', r: 'closing', m: 'relation' }[big?.[2] ?? ''] ?? ('([{⟨⌊⌈'.includes(sign) ? 'opening' : ')]}⟩⌋⌉'.includes(sign) ? 'closing' : 'normal');
        out += this.hold(big ? `class("${kind}", lr(size: #${{ big: 1.2, Big: 1.8, bigg: 2.4, Bigg: 3 }[big[1]!]}em, \\${sign}))` : `mid(\\${sign})`);
        continue;
      }
      if (name === 'begin') {
        const [head, env] = /^\\begin\s*\{([^{}]*)\}/.exec(text.slice(from)) ?? [];
        if (!head) throw new Unknown('\\begin of what?');
        const start = from + head.length;
        let depth = 1;
        let end = -1;
        const marks = /\\(begin|end)\s*\{[^{}]*\}/g;
        marks.lastIndex = start;
        for (let mark; (mark = marks.exec(text));) { depth += mark[1] === 'begin' ? 1 : -1; if (!depth) { end = mark.index; at = marks.lastIndex; break; } }
        if (end < 0) throw new Unknown(`\\end{${env}} is missing`);
        const made = this.environment(env!, text.slice(start, end));
        // Lines within something else have to stay together.
        const lines = /^\\begin\{(?:aligned|gathered|split)\}/.test(made) && (this.depth || out.trim() || text.slice(at).trim());
        out += lines ? this.hold(`#_lines(${this.math(made, true).slice(1)})`) : made;
        continue;
      }
      // Fractions written with the command in the middle.
      if (/^(over|atop|choose|brace|brack|above)$/.test(name)) {
        const above = out;
        if (name === 'above') { const size = /^\s*-?[\d.]+\s*[a-z]{2}/.exec(text.slice(at)); if (size) at += size[0].length; }
        const below = this.convert(text.slice(at));
        if (name === 'over' || name === 'above') return `\\frac{${above}}{${below}}`;
        const stacked = `\\begin{matrix}${above}\\\\ ${below}\\end{matrix}`;
        if (name === 'choose') return `\\binom{${above}}{${below}}`;
        return name === 'atop' ? stacked : name === 'brace' ? `\\left\\{${stacked}\\right\\}` : `\\left[${stacked}\\right]`;
      }
      if (name === 'text' && /^\s*\{\s*\}/.test(text.slice(at))) { need(name, at); out += '{}'; continue; }
      if (name === 'text' && /^\s*\{[^{}\\$]*\}/.test(text.slice(at))) { const [plain] = /^\s*\{[^{}]*\}/.exec(text.slice(at))!; at += plain.length; out += all + plain; continue; }
      if (name === 'text' && /^\s*\{\s*(?:\\ |[^{}\\$])*\s*\}/.test(text.slice(at))) { const part = need(name, at); out += `\\text{${part}}`; continue; }
      if (name === 'nolimits') {
        const operator = /\\[A-Za-z]+\s*$/.exec(out);
        if (operator) out = out.slice(0, operator.index) + this.hold(`scripts(${this.math(operator[0], this.around.display)})`);
        continue;
      }
      if (/^(operatorname|mathrm|hspace)$/.test(name)) {
        const starred = star();
        const value = need(name, at);
        if (name === 'operatorname' && /[\\_^]/.test(value.replace(/\\[,;:! ]/g, ''))) {
          const words = value.replace(/\\(?:[A-Za-z]+(?:\s*\{[^{}]*\})?|[\s\S])|[A-Za-z]{2,}/g, (one) => (one[0] === '\\' ? one : `\\mathrm{${one}}`));
          out += this.hold(`op(${this.math(words)}${starred ? ', limits: #true' : ''})`);
          continue;
        }
        if (name === 'operatorname' && value.trim()) { out += this.hold(`op(${str(value.replace(/\\[,;: ]/g, '\u2009').replace(/\\!/g, '').trim())}${starred ? ', limits: #true' : ''})`); continue; }
        if (name === 'mathrm' && /\\[A-Za-z{}]/.test(value)) { out += this.hold(`upright(${this.math(value.replace(/\\(?:[A-Za-z]+|[\s\S])|[A-Za-z]{2,}/g, (one) => (one[0] === '\\' ? one : `\\mathrm{${one}}`)))})`); continue; }
        out += `${all}${starred && name !== 'hspace' ? '*' : ''}{${name === 'hspace' ? length(value) ?? value : /\\text|\$/.test(value) ? this.convert(value) : value}}`;
        continue;
      }
      if (Object.hasOwn(TEXTS, name)) { const typst = this.words(need(name, at), TEXTS[name]!); if (typst) out += this.hold(typst[0] === '"' ? `upright(${typst})` : typst); continue; }
      if (Object.hasOwn(SWITCHES, name) || Object.hasOwn(SIZES, name) || name === 'color') {
        const model = name === 'color' ? optional() : null;
        const color = name === 'color' ? this.color(need(name, at), model ?? undefined) : '';
        const end = this.rest(text, at);
        const inside = text.slice(at, end);
        at = end;
        if (!inside.trim()) continue;
        const style = SWITCHES[name];
        // Letters after one another are a word in these.
        const words = /^(rm|bf|sf|tt)$/.test(name) ? inside.replace(/\\(?:[A-Za-z]+(?:\s*\{[a-z]+\*?\})?|[\s\S])|[A-Za-z]{2,}/g, (one) => (one[0] === '\\' ? one : `\\mathrm{${one}}`)) : inside;
        if (color) out += this.hold(`#text(fill: ${color}, ${this.math(inside, this.around.display).slice(1)})`);
        else if (style === undefined) out += this.hold(`#text(${SIZES[name]}em, ${this.math(inside, this.around.display).slice(1)})`);
        else out += style ? this.hold(style.split(' ').reduceRight((body, one) => `#$${one}(${body})$`, this.math(words, style === 'display')).slice(2, -1)) : `{${this.convert(inside)}}`;
        continue;
      }
      if (Object.hasOwn(FONTS, name)) { out += this.hold(FONTS[name]!.split(' ').reduceRight((body, one) => `#$${one}(${body})$`, this.math(need(name, at))).slice(2, -1)); continue; }
      if (Object.hasOwn(ACCENTS, name)) {
        const over = this.math(need(name, at));
        out += this.hold(/^over(paren|bracket)$/.test(name) ? `limits(${name}(${over}))` : `accent(${over}, ${ACCENTS[name]})`);
        continue;
      }
      if (name === 'underparen' || name === 'underbracket') { if (name === 'underbracket') { optional(); optional(); } out += this.hold(`limits(${name}(${this.math(need(name, at))}))`); continue; }
      if (Object.hasOwn(UNDER, name)) { out += this.hold(`#_under(${UNDER[name]!.replace(/^/, '$')}$, ${this.math(need(name, at)).slice(1)})`); continue; }
      if (Object.hasOwn(ARROWS, name)) {
        const below = optional();
        const above = need(name, at);
        out += this.hold(`attach(stretch(${ARROWS[name]}, size: #(100% + 1em)), t: ${this.math(above || '\\ ')}${below ? `, b: ${this.math(below)}` : ''})`);
        continue;
      }
      const upright = /^(up|Up)([a-z]+)$/.exec(name);
      if (upright && LETTERS.includes(upright[2]!.replace(/^var/, ''))) {
        const letter = upright[2]!.replace(/^var/, '');
        out += this.hold(`upright(${upright[1] === 'Up' ? letter[0]!.toUpperCase() + letter.slice(1) : letter + (upright[2]!.startsWith('var') !== /^(epsilon|phi)$/.test(letter) ? '.alt' : '')})`);
        continue;
      }
      const fence = FENCE.exec(name);
      if (fence) { out += `\\${fence[2]}${fence[3]}`; continue; }

      switch (name) {
        case 'dfrac': case 'tfrac': case 'dbinom': case 'tbinom': {
          const parts = [need(name, at), need(name, at)].map((part) => this.math(part));
          out += this.hold(`${name[0] === 'd' ? 'display' : 'inline'}(${name.slice(1)}(${parts.join(', ')}))`);
          continue;
        }
        case 'textcolor': { const model = optional(); const color = this.color(need(name, at), model ?? undefined); out += this.hold(`#text(fill: ${color}, ${this.math(need(name, at), this.around.display).slice(1)})`); continue; }
        case 'colorbox': { const model = optional(); const fill = this.color(need(name, at), model ?? undefined); out += this.hold(`#_framed(stroke: none, fill: ${fill}, $${this.words(need(name, at), '') || '""'}$)`); continue; }
        case 'fcolorbox': { const model = optional(); const stroke = this.color(need(name, at), model ?? undefined); const fill = this.color(need(name, at), model ?? undefined); out += this.hold(`#_framed(stroke: .5pt + ${stroke}, fill: ${fill}, $${this.words(need(name, at), '') || '""'}$)`); continue; }
        case 'boxed': case 'Aboxed': out += this.hold(`#_framed(${this.math(need(name, at), true).slice(1)})`); continue;
        case 'fbox': out += this.hold(`#_framed($${this.words(need(name, at), '') || '""'}$)`); continue;
        case 'framebox': case 'makebox': case 'mathmakebox': {
          const width = optional(); optional();
          const inside = name === 'mathmakebox' ? this.math(need(name, at)) : `#$${this.words(need(name, at), '') || '""'}$`;
          const size = width ? length(width) : null;
          out += this.hold(name === 'framebox' ? `#_framed(${size ? `width: ${size}, ` : ''}${inside.slice(1)})` : size ? `#_lap(${size}, center, ${inside.slice(1)})` : inside);
          continue;
        }
        case 'bcancel': case 'xcancel': out += this.hold(`cancel(${this.math(need(name, at))}, ${name[0] === 'b' ? 'inverted' : 'cross'}: #true)`); continue;
        case 'cancelto': { const to = need(name, at); out += this.hold(`attach(cancel(${this.math(need(name, at))}), tr: ${this.math(to)})`); continue; }
        case 'phantom': out += this.hold(`#hide(${this.math(need(name, at)).slice(1)})`); continue;
        case 'hphantom': case 'vphantom': case 'smash': { if (name === 'smash') optional(); out += this.hold(`#_ghost(${str(name)}, ${this.math(need(name, at)).slice(1)})`); continue; }
        case 'llap': case 'rlap': case 'clap': case 'mathllap': case 'mathrlap': case 'mathclap': case 'textllap': case 'textrlap': case 'textclap': case 'crampedllap': case 'crampedrlap': case 'crampedclap': {
          const side = /llap/.test(name) ? 'right' : /rlap/.test(name) ? 'left' : 'center';
          const value = need(name, at);
          out += this.hold(`#_lap(0pt, ${side}, ${/^(math|cramped)/.test(name) ? this.math(value).slice(1) : `$${this.words(value, '') || '""'}$`})`);
          continue;
        }
        case 'overunderset': { const [above, below, base] = [need(name, at), need(name, at), need(name, at)]; out += this.hold(`attach(limits(${this.math(base)}), t: ${this.math(above)}, b: ${this.math(below)})`); continue; }
        case 'stackbin': { const above = need(name, at); out += this.hold(`class("binary", attach(limits(${this.math(need(name, at))}), t: ${this.math(above)}))`); continue; }
        case 'sideset': {
          const [left, right] = [need(name, at), need(name, at)];
          const base = /^\s*(\\[A-Za-z]+(?:\\limits)?)/.exec(text.slice(at));
          if (!base) throw new Unknown('\\sideset needs an operator');
          at += base[0].length;
          const corners = ([[left, 'l'], [right, 'r']] as const).flatMap(([source, side]) => [...source.matchAll(/([_^])\s*(\{(?:[^{}]|\{[^{}]*\})*\}|\\[A-Za-z]+|[^\s])|'/g)].map(([whole, sign, value]) => `${sign === '_' ? 'b' : 't'}${side}: ${this.math(whole === "'" ? '\\prime' : value!)}`));
          out += this.hold(`attach(${[`limits(${this.math(base[1]!.replace('\\limits', ''), this.around.display)})`, ...corners].join(', ')})`);
          continue;
        }
        case 'prescript': { const [above, below, base] = [need(name, at), need(name, at), need(name, at)]; out += this.hold(`attach(${this.math(base)}, tl: ${this.math(above)}, bl: ${this.math(below)})`); continue; }
        case 'substack': case 'crampedsubstack': out += this.stack(need(name, at)); continue;
        case 'mathop': case 'mathbin': case 'mathrel': case 'mathopen': case 'mathclose': case 'mathpunct': case 'mathinner': {
          const kind = CLASS[name.slice(4)] ?? { bin: 'binary', rel: 'relation' }[name.slice(4)];
          const value = need(name, at);
          out += this.hold(name === 'mathop' ? `class("large", limits(${this.math(value)}))` : kind ? `class(${str(kind)}, ${this.math(value)})` : this.math(value));
          continue;
        }
        case 'not': case 'centernot': case 'centerOver': {
          const value = need(name, at).trim();
          const sign = SYMBOLS.get(value.slice(1))?.[0] ?? value;
          const struck = `${sign}\u0338`.normalize('NFC');
          out += [...struck].length === 1 && [...sign].length === 1 ? this.hold(`class("relation", ${struck})`) : this.hold(`class("relation", cancel(${this.math(value)}))`);
          continue;
        }
        case 'nicefrac': case 'sfrac': case 'flatfrac': {
          const [above, below] = [need(name, at), need(name, at)];
          out += name === 'flatfrac' ? this.convert(`{${above}}/{${below}}`) : this.hold(`#$attach("", tr: ${this.math(above)})#h(-.08em)\\/#h(-.08em)attach("", br: ${this.math(below)})$`);
          continue;
        }
        case 'leftroot': case 'uproot': need(name, at); continue;
        case 'surd': out += this.hold('upright("√")'); continue;
        case 'pod': out += this.hold(`quad (${this.math(need(name, at))})`); continue;
        case 'ref': case 'eqref': need(name, at); out += name === 'ref' ? '\\text{???}' : '\\text{(???)}'; continue;
        case 'newline': out += '\\\\'; continue;
        case 'ce': out += this.hold(`#$${chemistry(need(name, at), (latex) => this.around.translate(latex, false))}$`); continue;
        case 'raise': case 'lower': case 'moveleft': case 'moveright': case 'hskip': case 'kern': case 'mskip': case 'mkern': case 'mspace': {
          const found = name === 'mspace' ? null : /^\s*=?\s*\{?\s*(-?[\d.]+\s*[a-z]{2})(?:\s*plus\s*-?[\d.]+\s*[a-z]{2,5})?(?:\s*minus\s*-?[\d.]+\s*[a-z]{2,5})?\}?/.exec(text.slice(at));
          const size = length(name === 'mspace' ? need(name, at) : found?.[1] ?? '');
          if (!size) throw new Unknown(`\\${name} needs a length`);
          if (found) at += found[0].length;
          if (/^(raise|lower|move)/.test(name)) out += this.hold(`#box(baseline: ${name === 'raise' ? '-' : ''}${name.startsWith('move') ? '0pt' : `1 * ${size}`}, ${this.math(this.boxAfter(text, () => at, (to) => { at = to; })).slice(1)})`);
          else out += `\\hspace{${size}}`;
          continue;
        }
        case 'raisebox': { const size = length(need(name, at)); optional(); optional(); if (!size) throw new Unknown('\\raisebox needs a length'); out += this.hold(`#box(baseline: -1 * ${size}, $${this.words(need(name, at), '') || '""'}$)`); continue; }
        case 'rule': { optional(); const [width, height] = [length(need(name, at)), length(need(name, at))]; if (!width || !height) throw new Unknown('\\rule needs two lengths'); out += this.hold(`#box(width: ${width}, height: ${height}, fill: black)`); continue; }
        case 'vcenter': out += `{${this.convert(need(name, at).replace(/^\s*\\hbox/, '\\text'))}}`; continue;
        case 'dv': case 'pdv': case 'derivative': case 'partialderivative': case 'fdv': {
          star();
          const order = optional();
          const d = name === 'fdv' ? '\\delta' : name[0] === 'p' ? '\\partial' : '\\mathrm{d}';
          const [first, ...more] = [need(name, at), ...[1, 2].flatMap(() => (/^\s*\{/.test(text.slice(at)) ? [need(name, at)] : []))];
          const power = order ? `^{${order}}` : '';
          out += this.convert(!more.length ? `\\frac{${d}${power}}{${d} ${first}${power}}` : more.length === 1 ? `\\frac{${d}${power} ${first}}{${d} ${more[0]}${power}}` : `\\frac{${d}^{2} ${first}}{${d} ${more[0]}\\,${d} ${more[1]}}`);
          continue;
        }
        case 'dd': case 'differential': { const order = optional(); const power = order ? `^{${order}}` : ''; out += /^\s*\{/.test(text.slice(at)) ? `\\,\\mathrm{d}${power}{${this.convert(need(name, at))}}` : `\\mathrm{d}${power}`; continue; }
        case 'TeX': case 'LaTeX': out += this.hold(`#logo-${name.toLowerCase()}`); continue;
        case 'newcommand': case 'renewcommand': case 'providecommand': case 'def': case 'DeclareMathOperator': case 'DeclarePairedDelimiter': case 'DeclarePairedDelimiters': case 'newenvironment': case 'renewenvironment':
          throw new Unknown(`\\${name} belongs in the preamble`);
      }
      if (NOTHING.has(name)) { if (/^(label|\w+tagform)$/.test(name)) need(name, at); continue; }
      if (Object.hasOwn(REWRITTEN, name)) {
        const [count, template] = REWRITTEN[name]!;
        // With brackets that are there already: \qty(…), \abs{…}.
        if (name === 'qty' && /^\s*[([|]/.test(text.slice(at))) {
          const open = /^\s*([([|])/.exec(text.slice(at))![1]!;
          const close = { '(': ')', '[': ']', '|': '|' }[open]!;
          const start = text.indexOf(open, at) + 1;
          let end = start;
          for (let depth = 0; end < text.length && !(text[end] === close && !depth); end++) { if (text[end] === open) depth++; else if (text[end] === close) depth--; else if (text[end] === '{') end = (readArgument(text, end)?.end ?? text.length) - 1; }
          out += `\\left${open}${this.convert(text.slice(start, end))}\\right${close}`;
          at = end + 1;
          continue;
        }
        star();
        if (name === 'cfrac') optional();
        if (/^(bra|ket)$/.test(name) && !/^\s*[^\s]/.test(text.slice(at))) throw new Unknown(`\\${name} needs something after it`);
        const parts = Array.from({ length: count }, () => need(name, at));
        out += `{${this.convert(template.replace(/#(\d)/g, (_, n) => ` ${parts[+n - 1]}`))}}`;
        continue;
      }
      if (Object.hasOwn(TEXT_SIGNS, name) && (/^text/.test(name) || !SYMBOLS.has(name)) && !symbolMap.has(name)) { out += this.hold(`upright(${str(TEXT_SIGNS[name]!)})`); continue; }
      if (LIMITS.has(name)) { out += this.hold(name.startsWith('var') ? `limits(${this.math({ varinjlim: '\\underrightarrow{\\lim}', varprojlim: '\\underleftarrow{\\lim}', varliminf: '\\underline{\\lim}', varlimsup: '\\overline{\\lim}' }[name]!)})` : `op(${str(name === 'injlim' ? 'inj lim' : name === 'projlim' ? 'proj lim' : name)}, limits: #true)`); continue; }
      const symbol = SYMBOLS.get(name);
      if (symbol && (!symbolMap.has(name) || OTHERWISE.has(name)) && !FUNCTIONS.has(name) && !Object.hasOwn(SPACES, all) && !/^(R|N|Z|Q|C|eq|lt|gt|differentialD|capitalDifferentialD|exponentialE|imaginaryI|imaginaryJ)$/.test(name)) {
        const [sign, kind] = symbol;
        const typst = /^[\\#$"[\](){}|/_^&;,*`~@<>=:'.!-]$/.test(sign) ? `\\${sign}` : sign;
        out += this.hold(kind === 'op' ? `class("large", ${typst})` : CLASS[kind] ? `class(${str(CLASS[kind]!)}, ${typst})` : typst);
        continue;
      }
      out += all;
    }
    return out;
  }

  /** The \hbox{…} or {…} that \raise moves. */
  private boxAfter(text: string, at: () => number, to: (at: number) => void): string {
    const box = /^\s*\\(hbox|mbox|text)\s*/.exec(text.slice(at()));
    const part = readArgument(text, at() + (box?.[0].length ?? 0));
    if (!part) throw new Unknown('Nothing to move');
    to(part.end);
    return box ? `\\text{${part.value}}` : part.value;
  }

  private stack(body: string): string {
    return this.hold(`#$${splitTable(body).map((row) => this.math(row.join(' '))).join(' \\ ')}$`);
  }

  private environment(env: string, body: string): string {
    const plain = env.replace(/\*$/, '');
    const starred = plain !== env;
    /** What is in braces or brackets right after \begin{…}. */
    const head = (optional: boolean): string | null => {
      const part = optional ? readOptional(body, 0) : /^\s*\{/.test(body) ? readArgument(body, 0) : null;
      if (part) body = body.slice(part.end);
      return part?.value ?? null;
    };
    const same = (name: string, inside = body) => `\\begin{${name}}${splitTable(inside).map((row) => row.map((cell) => this.convert(cell)).join('&')).join('\\\\ ')}\\end{${name}}`;

    if (Object.hasOwn(GATHERED, plain)) {
      if (/^(x{0,2}alignat|alignedat)$/.test(plain)) head(false); else head(true);
      if (plain === 'multlined') return same('aligned', splitTable(body).map((row) => row.join(' ')).join('\\\\ '));
      return same('aligned');
    }
    // Three columns: what is in the middle is the sign between the sides.
    if (plain === 'eqnarray') return same('aligned', splitTable(body).map(([left = '', sign = '', ...right]) => `${left}&${sign}{}${right.join(' ')}`).join('\\\\ '));
    if (plain === 'subarray') { head(false); return this.stack(body); }
    if (plain === 'lgathered' || plain === 'rgathered') return this.table(body, plain[0]!, true);
    if (/^(d|r|dr)?cases$/.test(plain) && env !== 'cases') {
      const display = plain[0] === 'd';
      const rows = splitTable(body).map((row) => row.map((cell, i) => {
        const inside = starred && i ? `\\text{${cell.trim()}}` : cell.replace(/^\s*\\quad/, '');
        return `${display ? 'display(' : ''}${this.math(inside, display)}${display ? ')' : ''}`;
      }).join(' & quad '));
      return this.hold(`cases(${plain.includes('rc') ? 'reverse: #true, ' : ''}${rows.join(', ')})`);
    }
    if (plain === 'numcases' || plain === 'subnumcases') { const before = head(false) ?? ''; return `${this.convert(before)}${this.environment('cases*', body)}`; }
    if (plain === 'empheq') {
      const options = head(true) ?? '';
      const inner = head(false) ?? 'align';
      const [, left = ''] = /left\s*=\s*(\{(?:[^{}]|\{[^{}]*\})*\}|[^,]*)/.exec(options) ?? [];
      const [, right = ''] = /right\s*=\s*(\{(?:[^{}]|\{[^{}]*\})*\}|[^,]*)/.exec(options) ?? [];
      const inside = `\\begin{${/align|flalign/.test(inner) ? 'aligned' : 'gathered'}}${body}\\end{${/align|flalign/.test(inner) ? 'aligned' : 'gathered'}}`;
      const side = (value: string) => value.replace(/^\{([\s\S]*)\}$/, '$1').replace(/\\empheq(?:big)?([lr])([a-zA-Z]+)/, '\\$1$2');
      const [begin, end] = [side(left), side(right)];
      const open = /\\l\w+\s*$/.exec(begin)?.[0] ?? '';
      const close = /^\s*\\r\w+/.exec(end)?.[0] ?? '';
      const whole = `${begin.slice(0, begin.length - open.length)}${open || close ? `\\left${open || '.'}${inside}\\right${close || '.'}` : inside}${end.slice(close.length)}`;
      return this.convert(/box\s*=\s*\\?(fbox|widefbox)/.test(options) ? `\\boxed{${whole}}` : whole);
    }
    if (plain === 'CD') return this.diagram(body);
    if (plain === 'prooftree') return this.proof(body);
    const small = /^([pbBvV]?)smallmatrix$/.exec(plain);
    if (small || (starred && Object.hasOwn(FENCES, plain))) {
      const column = starred ? head(true) ?? 'c' : 'c';
      const [open, close] = FENCES[`${small ? small[1] : plain.replace('matrix', '')}matrix`]!;
      const columns = Math.max(...splitTable(body).map((row) => row.length));
      const table = small ? this.hold(`#$script(#$mat(delim: #none, column-gap: #.4em, row-gap: #.2em, ${splitTable(body).map((row) => row.map((cell) => this.math(cell)).join(', ')).join(' ; ')})$)$`) : this.table(body, column.repeat(columns), false, true);
      return open === '.' ? table : `\\left${open}${table}\\right${close}`;
    }
    if (plain === 'array') {
      head(true);
      const columns = head(false);
      if (columns === null) throw new Unknown('A table needs to be told its columns');
      // Typst's own table is enough for centered columns with lines between them.
      if (/^[c|\s]*$/.test(columns) && !/\\(multicolumn|vline|cline|hdashline|arraystretch)(?![A-Za-z])/.test(body)) {
        const across: number[] = [];
        const rows = splitTable(body).map((row, y) => row.map((cell, x) => (x ? cell : cell.replace(/^(?:\s*\\hline(?![A-Za-z]))+/, () => { across.push(y); return ''; }))));
        if (rows.length > 1 && rows.at(-1)!.join('').trim() === '') rows.pop(); // after the last line
        const width = Math.max(...rows.map((row) => row.length));
        const down = columns.replace(/\s/g, '').split('c').flatMap((part, x) => (part && x <= width ? [x] : []));
        const list = (lines: number[]) => `(${lines.join(', ')},)`;
        const lines = across.length || down.length ? `augment: #(${[across.length && `hline: ${list(across)}`, down.length && `vline: ${list(down)}`, 'stroke: .5pt'].filter(Boolean).join(', ')}), ` : '';
        const cells = rows.map((row) => Array.from({ length: width }, (_, x) => this.math(row[x] ?? '')).join(', '));
        return this.hold(`mat(delim: #none, column-gap: #1em, row-gap: #.5em, ${lines}${cells.join(' ; ')})`);
      }
      return this.table(body, columns);
    }
    if (/^(multline)$/.test(plain)) throw new Unknown(`Only TeX knows ${env}`);
    return same(env);
  }

  /** A table with columns to the left or right, and lines anywhere. */
  private table(body: string, spec: string, display = false, flush = false): string {
    let columns = spec;
    for (let round = 0; round < 5 && /\*\s*\{/.test(columns); round++) columns = columns.replace(/\*\s*\{(\d+)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/, (_, count, what) => what.repeat(Math.min(50, +count)));
    const aligns: string[] = [];
    const lines: string[] = [];
    for (const [part] of columns.replace(/\s+/g, '').matchAll(/[@!><]\{(?:[^{}]|\{[^{}]*\})*\}|[pmb]\{[^{}]*\}|[\s\S]/g)) {
      if (part === '|') lines.push(`grid.vline(x: ${aligns.length}, stroke: .5pt)`);
      else if (part === ':') lines.push(`grid.vline(x: ${aligns.length}, stroke: (thickness: .5pt, dash: "dashed"))`);
      else if (/^[lcr]$/.test(part)) aligns.push({ l: 'left', c: 'center', r: 'right' }[part]!);
      else if (/^[pmb]\{/.test(part)) aligns.push('left');
      else if (!/^[@!]\{\s*(?:\\[,;:! ]|\\quad|\\extracolsep\{[^{}]*\})?\s*\}$/.test(part)) throw new Unknown(`A table with the columns ${spec}`);
    }
    const cells = splitTable(body).flatMap((row, y) => {
      let x = 0;
      const out: string[] = [];
      for (let cell of row) {
        cell = cell.replace(/^\s*(?:\\hline|\\hdashline|\\cline\s*\{\s*(\d+)\s*-\s*(\d+)\s*\})/g, (all, first, last) => { out.push(`grid.hline(y: ${y}, ${first ? `start: ${first - 1}, end: ${last}, ` : ''}stroke: ${/dash/.test(all) ? '(thickness: .5pt, dash: "dashed")' : '.5pt'})`); return ''; });
        while (/^\s*\\hline/.test(cell)) cell = cell.replace(/^\s*\\hline/, '');
        const wide = /^\s*\\multicolumn\s*\{(\d+)\}\s*\{([^{}]*)\}/.exec(cell);
        let align = '';
        let span = 1;
        if (wide) {
          span = +wide[1]!;
          align = { l: 'left', c: 'center', r: 'right' }[/[lcr]/.exec(wide[2]!)?.[0] ?? 'c']!;
          cell = readArgument(cell, wide[0].length)?.value ?? '';
        }
        const inside = this.math(cell, display).slice(1);
        if (y >= 0 && !(row.length === 1 && !cell.trim() && out.length)) out.push(`grid.cell(x: ${x}, y: ${y}${span > 1 ? `, colspan: ${span}` : ''}${align ? `, align: ${align} + horizon` : ''}, ${display ? inside.replace(/^\$([\s\S]*)\$$/, (_, all) => `$display(#$${all}$)$`) : inside})`);
        x += span;
      }
      while (aligns.length < x) aligns.push(aligns.at(-1) ?? 'center');
      return out;
    });
    return this.hold(`#_array((${aligns.join(', ')},), ${flush ? 'flush: true, ' : ''}${[...lines, ...cells].join(', ')})`);
  }

  /** A commutative diagram of the package amscd. */
  private diagram(body: string): string {
    const rows = splitTable(body.replace(/@&/g, '')).map((row) => {
      const cells: string[] = [];
      const source = row.join(' ');
      let at = 0;
      let object = '';
      for (const match of source.matchAll(/@(?:([<>AV()])((?:\{[^{}]*\}|(?!\1)[^{}])*)\1((?:\{[^{}]*\}|(?!\1)[^{}])*)\1|([=|.])|(\\(?:vert|Vert)))/g)) {
        object = source.slice(at, match.index).trim();
        at = match.index + match[0].length;
        const [, sign, first = '', second = '', line] = match;
        const kind = sign === ')' ? '>' : sign === '(' ? '<' : sign;
        const label = (latex: string) => (latex.trim() ? this.math(latex) : '');
        if (kind === '>' || kind === '<') { cells.push(this.math(object), `attach(stretch(arrow.${kind === '>' ? 'r' : 'l'}, size: #(100% + 2.4em)), t: ${label(first) || '#h(1em)'}${label(second) ? `, b: ${label(second)}` : ''})`);
        } else if (kind) cells.push(`#$#$script(${label(first) || '""'})$ stretch(arrow.${kind === 'V' ? 'b' : 't'}, size: #1.8em) #$script(${label(second) || '""'})$$`, '');
        else if (line === '=') cells.push(this.math(object), 'stretch(=, size: #2.4em)');
        else if (line === '.') { if (object) cells.push(this.math(object)); cells.push('', ...(object ? [] : [''])); }
        else cells.push('stretch(parallel, size: #1.8em)', '');
      }
      const last = source.slice(at).trim();
      if (last) cells.push(this.math(last)); else if (cells.at(-1) === '') cells.pop();
      return cells.map((cell) => cell || '""').join(', ');
    });
    return this.hold(`mat(delim: #none, row-gap: #.6em, column-gap: #.4em, ${rows.join(' ; ')})`);
  }

  /** A proof tree of the package bussproofs. */
  private proof(body: string): string {
    const stack: string[] = [];
    let [left, right, line] = ['', '', ''];
    const words = (text: string) => { const typst = this.words(text, ''); return typst ? `$${typst}$` : '[]'; };
    let at = 0;
    for (const match of body.matchAll(/\\([A-Za-z]+)\s*/g)) {
      if (match.index < at) continue;
      const name = match[1]!;
      at = match.index + match[0].length;
      const argument = () => {
        const wrapped = /^\s*\$[^$]*\$/.exec(body.slice(at));
        if (wrapped) { at += wrapped[0].length; return wrapped[0]; }
        const part = readArgument(body, at);
        if (!part) throw new Unknown(`\\${name} needs something after it`);
        at = part.end;
        return part.value;
      };
      const count = { Unary: 1, Binary: 2, Trinary: 3, Quaternary: 4, Quinary: 5 }[/^(\w+?)Inf(?:C)?$/.exec(name)?.[1] ?? ''] ?? { UI: 1, BI: 2, TI: 3 }[name.replace(/C$/, '')];
      if (/^(Axiom|AX)C?$/.test(name)) stack.push(words(argument().replaceAll('\\fCenter', '')));
      else if (count) {
        const conclusion = words(argument().replaceAll('\\fCenter', ''));
        const premises = stack.splice(-count);
        if (premises.length < count) throw new Unknown('The proof tree lacks a premise');
        stack.push(`_rule(${[...premises, conclusion].join(', ')}${left ? `, left: ${left}` : ''}${right ? `, right: ${right}` : ''}${line ? `, line: ${line}` : ''})`);
        [left, right, line] = ['', '', ''];
      } else if (/^(LeftLabel|LL)$/.test(name)) left = words(argument());
      else if (/^(RightLabel|RL)$/.test(name)) right = words(argument());
      else if (/^(no|dotted|dashed|double)Line$/.test(name)) line = str(name.replace('Line', ''));
      else if (/^(alwaysNoLine|alwaysSingleLine|singleLine|DisplayProof|def|fCenter|rootAtBottom|noindent)$/.test(name)) continue;
      else throw new Unknown(`\\${name} is not known in proof trees`);
    }
    if (stack.length !== 1) throw new Unknown('The proof tree has loose ends');
    return this.hold(stack[0]![0] === '_' ? `#${stack[0]}` : `#${stack[0]}`);
  }
}

/** Commands may be defined in the formula itself. How far apart the rows of a table are (\\arraystretch) is not kept. */
function withOwnMacros(latex: string): string {
  const definitions = /\\(?:(?:re)?newcommand|providecommand|def)(?![A-Za-z])\*?/g;
  if (!definitions.test(latex)) return latex;
  let rest = '';
  let from = 0;
  definitions.lastIndex = 0;
  for (let found; (found = definitions.exec(latex));) {
    rest += latex.slice(from, found.index);
    let at = readArgument(latex, definitions.lastIndex)?.end ?? latex.length;
    for (let option; (option = readOptional(latex, at));) at = option.end;
    at += /^(?:#\d)*/.exec(latex.slice(at))![0].length;
    from = definitions.lastIndex = readArgument(latex, at)?.end ?? latex.length;
  }
  return expandMacros(rest + latex.slice(from), new Map([...parseMacros(latex)].filter(([name]) => name !== 'arraystretch')));
}

/** Formulas already in normal form, with everything this file knows taken out of them. */
export function takeOut(latex: string, around: Around): Pieces {
  const reader = new Reader(around);
  const plain = reader.convert(withOwnMacros(withoutComments(latex)));
  return { latex: plain, pieces: reader.pieces };
}
