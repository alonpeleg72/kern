// A formula as the editor sees it: rows of atoms, some of which have rows (cells) of their own. Read from LaTeX and
// written as LaTeX. What it does not know is kept word for word and reported, so that nothing is ever lost.
import { readArgument, type Macros } from '../core/macros.ts';
import table from './symbols.json' with { type: 'json' };

/** How TeX spaces a sign. */
export type Kind = 'ord' | 'op' | 'bin' | 'rel' | 'open' | 'close' | 'punct' | 'inner';
/**
 * sym: one sign; space; style: \displaystyle or \color for all that follows; command: \frac, \hat, \mathbf…, by `latex`;
 * script: what is above and below the atom before it; delim: \left…\right; array: \begin…\end; text: words;
 * macro: one of the user's; param: a part of a macro, in its meaning; slot: an empty part within a row;
 * note: \label and the like; raw: not known.
 */
export type Type = 'sym' | 'space' | 'style' | 'command' | 'script' | 'delim' | 'array' | 'text' | 'group' | 'macro' | 'param' | 'slot' | 'note' | 'raw';

export class Cell {
  atoms: Atom[] = [];
  parent: Atom | null = null;
  /** Left empty on purpose, such as the first column of a line that goes on. Others are written as a box to fill. */
  blank = false;
  /** Opened with a typed {, so that } leaves it. */
  braced = false;
  element: Element | null = null;
  constructor(atoms: Atom[] = []) { this.splice(0, 0, atoms); }
  splice(at: number, remove: number, atoms: Atom[] = []): Atom[] {
    for (const atom of atoms) atom.cell = this;
    return this.atoms.splice(at, remove, ...atoms);
  }
}

export class Atom {
  cell: Cell | null = null;
  cells: Cell[] = [];
  element: Element | null = null;
  kind: Kind = 'ord';
  text = '';
  /** \limits and \nolimits. */
  limits: boolean | null = null;
  /** Of a script: whether it has a lower and an upper part, in this order. */
  lower = false;
  upper = false;
  left = '';
  right = '';
  /** The closing bracket was not typed yet. */
  ghost = false;
  columns = 1;
  /** The columns of an array as they are written. */
  spec = '';
  /** Before and after each row: \hline, [2pt]. */
  before: string[] = [];
  after: string[] = [];
  /** An argument that is not a formula: a colour, or the part in [ ]. */
  option: string | null = null;
  /** Words begun by typing Hebrew, which end when something else is typed. */
  auto = false;
  type: Type;
  /** The command, sign or environment, as in LaTeX. */
  latex: string;
  constructor(type: Type, latex: string, cells: Cell[] = []) { this.type = type; this.latex = latex; this.setCells(cells); }
  setCells(cells: Cell[]) { this.cells = cells; for (const cell of cells) cell.parent = this; }
  get rows() { return this.cells.length / this.columns; }
}

// --- What there is ---
const EXTRA: Record<string, [string, Kind]> = {
  langle: ['⟨', 'open'], rangle: ['⟩', 'close'], lfloor: ['⌊', 'open'], rfloor: ['⌋', 'close'], lceil: ['⌈', 'open'], rceil: ['⌉', 'close'], lbrace: ['{', 'open'], rbrace: ['}', 'close'], lbrack: ['[', 'open'], rbrack: [']', 'close'],
  lvert: ['|', 'open'], rvert: ['|', 'close'], lVert: ['‖', 'open'], rVert: ['‖', 'close'], vert: ['|', 'ord'], Vert: ['‖', 'ord'], ulcorner: ['⌜', 'open'], urcorner: ['⌝', 'close'], llcorner: ['⌞', 'open'], lrcorner: ['⌟', 'close'], lgroup: ['⟮', 'open'], rgroup: ['⟯', 'close'],
  uparrow: ['↑', 'rel'], downarrow: ['↓', 'rel'], updownarrow: ['↕', 'rel'], Uparrow: ['⇑', 'rel'], Downarrow: ['⇓', 'rel'], Updownarrow: ['⇕', 'rel'],
  implies: ['⟹', 'rel'], impliedby: ['⟸', 'rel'], iff: ['⟺', 'rel'], coloneqq: ['≔', 'rel'], coloneq: ['≔', 'rel'], eqqcolon: ['≕', 'rel'], eqcolon: ['≕', 'rel'], eq: ['=', 'rel'],
  lparen: ['(', 'open'], rparen: [')', 'close'], lmoustache: ['⎰', 'open'], rmoustache: ['⎱', 'close'], Coloneqq: ['⩴', 'rel'], Coloneq: ['⩴', 'rel'], dblcolon: ['∷', 'rel'],
  smiley: ['☺', 'ord'], frownie: ['☹', 'ord'], blacksmiley: ['☻', 'ord'], lightning: ['↯', 'ord'], davidsstar: ['✡', 'ord'],
  R: ['ℝ', 'ord'], N: ['ℕ', 'ord'], Z: ['ℤ', 'ord'], Q: ['ℚ', 'ord'], C: ['ℂ', 'ord'], backslash: ['\\', 'ord'], oiint: ['∯', 'op'], oiiint: ['∰', 'op'], models: ['⊨', 'rel'],
  differentialD: ['d', 'ord'], capitalDifferentialD: ['D', 'ord'], exponentialE: ['e', 'ord'], imaginaryI: ['i', 'ord'], imaginaryJ: ['j', 'ord'],
};
export const SYMBOLS = new Map(Object.entries({ ...table as unknown as Record<string, [string, Kind]>, ...EXTRA }));
/** Printed upright although they are single letters. */
export const UPRIGHT = new Set(['\\differentialD', '\\capitalDifferentialD', '\\exponentialE', '\\imaginaryI', '\\imaginaryJ']);

export const FUNCTIONS = new Map([
  ...'sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan arg deg dim exp hom ker lg ln log'.split(' ').map((name) => [name, name] as const),
  ...'det gcd inf lim max min sup Pr'.split(' ').map((name) => [name, name] as const), ['limsup', 'lim sup'], ['liminf', 'lim inf'], ['injlim', 'inj lim'], ['projlim', 'proj lim'],
]);
const WITH_LIMITS = /^\\(det|gcd|inf|lim|max|min|sup|Pr|limsup|liminf|injlim|projlim|operatorname\*)/;
/** Whether what belongs to an operator goes above and below it (where there is room). */
export const hasLimits = (atom: Atom): boolean => atom.limits ?? (WITH_LIMITS.test(atom.latex) || /^\\(over|under)(brace|bracket|paren)$|^\\mathop$/.test(atom.latex)
  || (atom.kind === 'op' && atom.type === 'sym' && SYMBOLS.has(atom.latex.slice(1)) && !/[∫∬∭⨌∮∯∰]/.test(atom.text)));

/** Widths in em. */
export const SPACES: Record<string, number> = {
  '\\,': 3 / 18, '\\thinspace': 3 / 18, '\\:': 4 / 18, '\\>': 4 / 18, '\\medspace': 4 / 18, '\\;': 5 / 18, '\\thickspace': 5 / 18, '\\!': -3 / 18, '\\negthinspace': -3 / 18,
  '\\ ': 1 / 3, '\\space': 1 / 3, '~': 1 / 3, '\\enspace': .5, '\\enskip': .5, '\\quad': 1, '\\qquad': 2,
};
export const FONTS: Record<string, string> = {
  mathbb: 'double', mathcal: 'cal', mathscr: 'script', mathfrak: 'fraktur', mathsf: 'sans', mathtt: 'mono', mathrm: 'upright', mathup: 'upright', mathnormal: 'italic', mathit: 'italic', mathbf: 'bold', boldsymbol: 'bolditalic', bm: 'bolditalic', pmb: 'bolditalic', Bbb: 'double', frak: 'fraktur',
};
export const TEXTS = new Set('text textrm textnormal textup mbox hbox textbf textit textsf texttt'.split(' '));
/** Accent -> its sign, and whether it is as wide as what is below it. */
export const ACCENTS: Record<string, [string, boolean]> = {
  hat: ['ˆ', false], check: ['ˇ', false], tilde: ['˜', false], acute: ['´', false], grave: ['`', false], dot: ['˙', false], ddot: ['¨', false], dddot: ['⃛', false], ddddot: ['⃜', false], breve: ['˘', false], bar: ['¯', false], vec: ['→', false], mathring: ['˚', false],
  widehat: ['\u0302', true], widetilde: ['~', true], widecheck: ['\u030C', true], overrightarrow: ['→', true], overleftarrow: ['←', true], overleftrightarrow: ['↔', true], overbrace: ['⏞', true], overbracket: ['⎴', true], overparen: ['⏜', true],
};
export const BELOW: Record<string, [string, boolean]> = {
  underbrace: ['⏟', true], underbracket: ['⎵', true], underparen: ['⏝', true], underrightarrow: ['→', true], underleftarrow: ['←', true], underleftrightarrow: ['↔', true],
};
export const ARROWS: Record<string, string> = {
  xrightarrow: '→', xleftarrow: '←', xleftrightarrow: '↔', xRightarrow: '⇒', xLeftarrow: '⇐', xLeftrightarrow: '⇔', xmapsto: '↦', xhookrightarrow: '↪', xhookleftarrow: '↩',
  xtwoheadrightarrow: '↠', xtwoheadleftarrow: '↞', xlongequal: '=', xtofrom: '⇄', xrightharpoonup: '⇀', xrightharpoondown: '⇁', xleftharpoonup: '↼', xleftharpoondown: '↽', xrightleftharpoons: '⇌', xleftrightharpoons: '⇋',
};
const CLASSES: Record<string, Kind> = { mathord: 'ord', mathop: 'op', mathbin: 'bin', mathrel: 'rel', mathopen: 'open', mathclose: 'close', mathpunct: 'punct', mathinner: 'inner' };
/** Commands that put brackets around their part, and whether these grow with it. */
export const FENCED: Record<string, [string, string, boolean]> = {
  bra: ['⟨', '|', false], ket: ['|', '⟩', false], braket: ['⟨', '⟩', false], Bra: ['⟨', '|', true], Ket: ['|', '⟩', true], Braket: ['⟨', '⟩', true],
};
/** Commands with parts -> how many. */
export const PARTS: Record<string, number> = {
  frac: 2, dfrac: 2, tfrac: 2, cfrac: 2, binom: 2, dbinom: 2, tbinom: 2, overset: 2, underset: 2, stackrel: 2, sqrt: 1, overline: 1, underline: 1, boxed: 1, cancel: 1, bcancel: 1, xcancel: 1,
  phantom: 1, hphantom: 1, vphantom: 1, smash: 1, pmod: 1, pod: 1, mod: 1,
  ...Object.fromEntries([ACCENTS, BELOW, ARROWS, FONTS, CLASSES, FENCED].flatMap((names) => Object.keys(names).map((name) => [name, 1]))),
};
const STYLES = new Set(['displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle']);
const BIG = /^(big|Big|bigg|Bigg)[lrm]?$/;
/** Environment -> the brackets around it. */
export const ENVIRONMENTS: Record<string, [string, string]> = {
  matrix: ['', ''], smallmatrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], cases: ['{', ''], dcases: ['{', ''], rcases: ['', '}'], array: ['', ''],
  ...Object.fromEntries('aligned align align* alignat alignat* alignedat flalign flalign* split eqnarray eqnarray* gathered gather gather* multline multline* equation equation*'.split(' ').map((name) => [name, ['', '']])),
};
export const isAligned = (env: string) => /^(aligned|align|alignat|alignedat|flalign|split|eqnarray)\*?$/.test(env);
const CHARS: Record<string, [string, Kind]> = {
  '-': ['−', 'bin'], '+': ['+', 'bin'], '*': ['∗', 'bin'], '=': ['=', 'rel'], '<': ['<', 'rel'], '>': ['>', 'rel'], ':': [':', 'rel'], ',': [',', 'punct'], ';': [';', 'punct'], '(': ['(', 'open'], '[': ['[', 'open'], ')': [')', 'close'], ']': [']', 'close'], '!': ['!', 'close'], '?': ['?', 'close'], '\'': ['′', 'ord'],
};
const ESCAPED: Record<string, [string, Kind]> = { '\\{': ['{', 'open'], '\\}': ['}', 'close'], '\\|': ['‖', 'ord'], '\\%': ['%', 'ord'], '\\#': ['#', 'ord'], '\\&': ['&', 'ord'], '\\_': ['_', 'ord'], '\\$': ['$', 'ord'] };
export const DELIMITERS: Record<string, string> = {
  '.': '', '\\{': '{', '\\}': '}', '\\|': '‖', '/': '/', '<': '⟨', '>': '⟩', ...Object.fromEntries('()[]|'.split('').map((one) => [one, one])),
  ...Object.fromEntries('langle rangle lfloor rfloor lceil rceil lbrace rbrace lbrack rbrack lvert rvert lVert rVert vert Vert lgroup rgroup ulcorner urcorner llcorner lrcorner uparrow downarrow updownarrow Uparrow Downarrow Updownarrow backslash'.split(' ').map((name) => [`\\${name}`, EXTRA[name]![0]])),
};
export const HEBREW = /[\u0590-\u05FF\uFB1D-\uFB4F]/;

/** How many parts a command has that the editor knows itself, or null. */
export function ownParts(command: string): number | null {
  const name = command.slice(1);
  if (Object.hasOwn(PARTS, name)) return PARTS[name]!;
  if (TEXTS.has(name)) return 1;
  return SYMBOLS.has(name) || FUNCTIONS.has(name) || STYLES.has(name) || Object.hasOwn(SPACES, command) ? 0 : null;
}
export const COMMAND_NAMES = [...new Set([...Object.keys(PARTS), ...SYMBOLS.keys(), ...FUNCTIONS.keys(), 'text', 'textbf', 'textit', 'quad', 'qquad'])];

// --- Making atoms ---
export function sign(latex: string): Atom {
  const atom = new Atom('sym', latex);
  [atom.text, atom.kind] = CHARS[latex] ?? ESCAPED[latex] ?? SYMBOLS.get(latex.slice(1)) ?? [latex, 'ord'];
  return atom;
}
const TEXT_ESCAPES: Record<string, string> = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '%': '\\%', '$': '\\$', '#': '\\#', '&': '\\&', _: '\\_', '^': '\\^{}', '~': '\\~{}' };
/** One letter within words. */
export function letter(character: string): Atom {
  const atom = new Atom('sym', TEXT_ESCAPES[character] ?? character);
  atom.text = character;
  return atom;
}
export function script(lower: Cell | null, upper: Cell | null): Atom {
  const atom = new Atom('script', '', [lower, upper].filter((cell) => cell !== null));
  atom.lower = !!lower;
  atom.upper = !!upper;
  return atom;
}
export const scriptPart = (atom: Atom, upper: boolean): Cell | null => (upper ? (atom.upper ? atom.cells.at(-1)! : null) : atom.lower ? atom.cells[0]! : null);
export function addScript(atom: Atom, upper: boolean): Cell {
  const cell = scriptPart(atom, upper) ?? new Cell();
  if (!atom.cells.includes(cell)) atom.setCells(upper ? [...atom.cells, cell] : [cell, ...atom.cells]);
  if (upper) atom.upper = true; else atom.lower = true;
  return cell;
}
export function removeScript(atom: Atom, cell: Cell) {
  if (scriptPart(atom, true) === cell) atom.upper = false; else atom.lower = false;
  atom.setCells(atom.cells.filter((one) => one !== cell));
}

// --- Reading ---
export interface Parsed { atoms: Atom[]; unknown: string[] }

class Reader {
  at = 0;
  unknown: string[] = [];
  private text: string;
  private macros: Macros;
  constructor(text: string, macros: Macros) { this.text = text; this.macros = macros; }

  private blank() { while (/\s/.test(this.text[this.at] ?? '') || (this.text[this.at] === '%' && this.text[this.at - 1] !== '\\')) { if (this.text[this.at] === '%') while (this.at < this.text.length && this.text[this.at] !== '\n') this.at++; else this.at++; } }
  private peek() { return /^\\(?:[A-Za-z]+|[\s\S])?/.exec(this.text.slice(this.at, this.at + 60))?.[0] ?? String.fromCodePoint(this.text.codePointAt(this.at) ?? 32); }
  private raw(latex: string) { this.unknown.push(latex); return new Atom('raw', latex); }
  /** {this}, word for word. */
  private braces(): string {
    const found = readArgument(this.text, this.at);
    this.at = found?.end ?? this.text.length;
    return found?.value ?? '';
  }
  private brackets(): string | null {
    const found = /^\s*\[((?:[^\][{}]|\{[^{}]*\})*)\]/.exec(this.text.slice(this.at));
    if (!found) return null;
    this.at += found[0].length;
    return found[1]!;
  }

  all(): Parsed {
    const atoms = this.row();
    while (this.at < this.text.length) {
      const stop = this.peek();
      this.at += stop.length;
      atoms.push(this.raw(stop), ...this.row());
    }
    return { atoms, unknown: this.unknown };
  }

  /** Up to a }, &, \\, \right or \end, which is left for the caller. */
  row(stop = ''): Atom[] {
    const atoms: Atom[] = [];
    for (;;) {
      this.blank();
      if (this.at >= this.text.length) return atoms;
      const token = this.peek();
      if (token === stop || token === '}' || token === '&' || token === '\\\\' || token === '\\cr' || token === '\\right' || token === '\\end') return atoms;
      if (token === '^' || token === '_') {
        this.at++;
        const upper = token === '^';
        const last = atoms.at(-1);
        const cell = this.argument();
        if (last?.type === 'script' && !scriptPart(last, upper)) { last.setCells(upper ? [...last.cells, cell] : [cell, ...last.cells]); if (upper) last.upper = true; else last.lower = true; } else atoms.push(script(upper ? null : cell, upper ? cell : null));
      } else if (token === '\\limits' || token === '\\nolimits') {
        this.at += token.length;
        if (atoms.length) atoms.at(-1)!.limits = token === '\\limits'; else atoms.push(this.raw(token));
      } else if (token === '\\choose' || token === '\\over') {
        // TeX's own way, which LyX writes: what is before goes over what is after.
        this.at += token.length;
        return [new Atom('command', token === '\\over' ? '\\frac' : '\\binom', [new Cell(atoms), new Cell(this.row(stop))])];
      } else atoms.push(...this.one());
    }
  }

  /** What a command is given: {this}, or the next sign. */
  argument(): Cell {
    this.blank();
    const token = this.at < this.text.length ? this.peek() : '}';
    if (token === '{') {
      this.at++;
      const cell = new Cell(this.row());
      this.close('}');
      return this.filled(cell);
    }
    if (/^([}&]|\\(\\|cr|right|end))$/.test(token)) return new Cell();
    return this.filled(new Cell(this.one()));
  }
  private filled(cell: Cell) { if (cell.atoms.length === 1 && cell.atoms[0]!.type === 'slot') cell.splice(0, 1); return cell; }
  private close(token: string) {
    if (this.text.startsWith(token, this.at)) this.at += token.length; else this.unknown.push(token);
  }

  private delimiter(): string {
    this.blank();
    const token = this.peek();
    this.at += token.length;
    if (!Object.hasOwn(DELIMITERS, token)) this.unknown.push(token);
    return token;
  }

  private one(): Atom[] {
    const token = this.peek();
    this.at += token.length;
    if (token === '{') {
      const cell = new Cell(this.row());
      this.close('}');
      return [new Atom('group', '', cell.atoms.length ? [cell] : [])];
    }
    if (token === '~') return [new Atom('space', '~')];
    if (token === '#') {
      const digit = /^\d/.exec(this.text.slice(this.at))?.[0];
      if (digit) { this.at++; return [new Atom('param', digit)]; }
      return [this.raw('\\#')];
    }
    if (HEBREW.test(token)) {
      const run = /^[\u0590-\u05FF\uFB1D-\uFB4F\s"'-]*[\u0590-\u05FF\uFB1D-\uFB4F]/.exec(this.text.slice(this.at))?.[0] ?? '';
      this.at += run.length;
      const atom = new Atom('text', '\\text', [new Cell([...token + run].map(letter))]);
      atom.auto = true;
      return [atom];
    }
    if (!token.startsWith('\\')) return [token.charCodeAt(0) > 127 ? fromCharacter(token) : sign(token)];
    return this.command(token);
  }

  private command(token: string): Atom[] {
    const name = token.slice(1);
    if (Object.hasOwn(SPACES, token)) return [new Atom('space', token)];
    if (/^\\\s$/.test(token)) return [new Atom('space', '\\ ')];
    if (Object.hasOwn(ESCAPED, token)) return [sign(token)];
    const macro = this.macros.get(name);
    if (macro) {
      const option = macro.optional === null ? null : this.brackets();
      const cells = Array.from({ length: macro.args - (macro.optional === null ? 0 : 1) }, () => this.argument());
      const atom = new Atom('macro', token, cells);
      atom.option = option;
      return [atom];
    }
    if (name === 'placeholder') {
      this.brackets();
      const cell = this.argument();
      return cell.atoms.length ? cell.atoms : [new Atom('slot', '')];
    }
    if (name === 'left' || name === 'mleft') {
      const left = this.delimiter();
      const cell = new Cell(this.row());
      const atom = new Atom('delim', '', [this.filled(cell)]);
      atom.left = left;
      if (this.peek() === '\\right') { this.at += 6; atom.right = this.delimiter(); } else { atom.right = '.'; this.unknown.push('\\right'); }
      return [atom];
    }
    if (name === 'middle' || BIG.test(name)) {
      const which = this.delimiter();
      const atom = new Atom('sym', token + which);
      atom.text = DELIMITERS[which] ?? which;
      atom.kind = name.endsWith('l') ? 'open' : name.endsWith('r') ? 'close' : name.endsWith('m') || name === 'middle' ? 'rel' : 'ord';
      return [atom];
    }
    if (name === 'begin') return [this.environment()];
    if (name === 'substack') {
      this.blank();
      if (this.text[this.at] !== '{') return [this.raw(token)];
      this.at++;
      const atom = this.array('substack');
      this.close('}');
      return [atom];
    }
    if (name === 'not') {
      this.blank();
      const next = this.peek();
      const plain = next.startsWith('\\') ? SYMBOLS.get(next.slice(1)) : CHARS[next];
      if (!plain) return [this.raw(token)];
      this.at += next.length;
      const atom = new Atom('sym', token + next);
      [atom.text, atom.kind] = [`${plain[0]}\u0338`.normalize('NFC'), 'rel'];
      return [atom];
    }
    if (TEXTS.has(name)) return [new Atom('text', token, [new Cell(readWords(this.braces()))])];
    if (name === 'operatorname') {
      const star = this.text[this.at] === '*' ? '*' : '';
      this.at += star.length;
      const body = this.braces();
      const atom = new Atom('sym', `${token}${star}{${body}}`);
      atom.text = body.replace(/\\[,;: ]/g, '\u2009').replace(/[{}]|\\mathrm|\\text/g, '');
      atom.kind = 'op';
      if (/\\/.test(atom.text)) this.unknown.push(atom.latex);
      return [atom];
    }
    if (FUNCTIONS.has(name) || name === 'bmod') {
      const atom = new Atom('sym', token);
      [atom.text, atom.kind] = name === 'bmod' ? ['mod', 'bin'] : [FUNCTIONS.get(name)!, 'op'];
      return [atom];
    }
    if (STYLES.has(name)) return [new Atom('style', token)];
    if (name === 'color') { const atom = new Atom('style', token); atom.option = this.braces(); return [atom]; }
    if (name === 'textcolor') {
      const option = this.braces();
      const atom = new Atom('command', token, [this.argument()]);
      atom.option = option;
      return [atom];
    }
    if (/^(notag|nonumber)$/.test(name)) return [new Atom('note', token)];
    if (/^(label|tag)$/.test(name)) {
      const star = this.text[this.at] === '*' ? '*' : '';
      this.at += star.length;
      return [new Atom('note', `${token}${star}{${this.braces()}}`)];
    }
    if (name === 'sqrt' || Object.hasOwn(ARROWS, name)) {
      const option = this.optionalCell();
      return [new Atom('command', token, [...(option ? [option] : []), this.argument()])];
    }
    if (Object.hasOwn(PARTS, name)) {
      const atom = new Atom('command', token, Array.from({ length: PARTS[name]! }, () => this.argument()));
      if (Object.hasOwn(CLASSES, name)) atom.kind = CLASSES[name]!;
      return [atom];
    }
    if (name === 'slash') return [sign('/')];
    if (SYMBOLS.has(name)) return [sign(token)];
    const start = this.at;
    while (/^\s*[{[]/.test(this.text.slice(this.at))) { if (this.brackets() === null) { if (/^\s*\{/.test(this.text.slice(this.at))) this.braces(); else break; } }
    return [this.raw(token + this.text.slice(start, this.at))];
  }

  private optionalCell(): Cell | null {
    this.blank();
    if (this.text[this.at] !== '[') return null;
    this.at++;
    const cell = new Cell(this.row(']'));
    this.close(']');
    return this.filled(cell);
  }

  private environment(): Atom {
    const start = this.at - 6;
    const env = this.braces();
    if (!Object.hasOwn(ENVIRONMENTS, env)) {
      const end = this.text.indexOf(`\\end{${env}}`, this.at);
      this.at = end < 0 ? this.text.length : end + env.length + 6;
      return this.raw(this.text.slice(start, this.at));
    }
    const option = env === 'array' || /^(aligned|gathered)$/.test(env) ? this.brackets() : null;
    const spec = env === 'array' || /^alignat|^alignedat/.test(env) ? this.braces() : '';
    const atom = this.array(env);
    atom.option = option;
    atom.spec = spec;
    if (this.text.startsWith(`\\end{${env}}`, this.at)) this.at += env.length + 6; else this.unknown.push(`\\begin{${env}}`);
    return atom;
  }

  private array(env: string): Atom {
    const atom = new Atom('array', env);
    const rows: Cell[][] = [];
    for (;;) {
      const lines = /^(?:\s*\\(?:hline|hdashline)(?![A-Za-z]))+/.exec(this.text.slice(this.at))?.[0] ?? '';
      this.at += lines.length;
      atom.before.push(lines.trim());
      const row: Cell[] = [];
      for (;;) {
        const cell = new Cell(this.row());
        if (!cell.atoms.length) cell.blank = true;
        row.push(this.filled(cell));
        if (this.text[this.at] !== '&') break;
        this.at++;
      }
      rows.push(row);
      const end = this.peek();
      if (end !== '\\\\' && end !== '\\cr') { atom.after.push(''); break; }
      this.at += end.length;
      const gap = this.brackets();
      atom.after.push(gap === null ? '' : `[${gap}]`);
    }
    // A last \\ with nothing after it makes no row, but may carry a line.
    const last = rows.at(-1)!;
    if (rows.length > 1 && last.length === 1 && last[0]!.blank) { rows.pop(); atom.before[rows.length] ||= ''; } else atom.before.length = rows.length;
    atom.columns = Math.max(...rows.map((row) => row.length));
    atom.setCells(rows.flatMap((row) => [...row, ...Array.from({ length: atom.columns - row.length }, () => { const cell = new Cell(); cell.blank = true; return cell; })]));
    return atom;
  }
}

/** Letters one by one; commands, groups and formulas among them whole. */
function readWords(text: string): Atom[] {
  const atoms: Atom[] = [];
  for (let at = 0; at < text.length;) {
    let source: string;
    if (text[at] === '\\') source = /^\\(?:textbackslash\{\}|[\^~]\{\}|[A-Za-z]+\s*|[\s\S])/.exec(text.slice(at))?.[0] ?? '\\';
    else if (text[at] === '{') source = text.slice(at, readArgument(text, at)?.end ?? text.length);
    else if (text[at] === '$') source = /^\$[^$]*\$?/.exec(text.slice(at))![0];
    else source = String.fromCodePoint(text.codePointAt(at)!);
    const plain = Object.entries(TEXT_ESCAPES).find(([, latex]) => latex === source)?.[0];
    const atom = new Atom('sym', source);
    atom.text = plain ?? (source === '\\ ' || source === '~' ? '\u00a0' : /\s/.test(source) && source.length === 1 ? ' ' : source);
    atoms.push(atom);
    at += source.length;
  }
  return atoms;
}

const NAMES = new Map<string, string>();
for (const [name, [text]] of SYMBOLS) if (!NAMES.has(text) && text.charCodeAt(0) > 127) NAMES.set(text, name);
for (const [text, name] of Object.entries({ '→': 'to', '≤': 'le', '≥': 'ge', '≠': 'ne', '∅': 'emptyset', '⋅': 'cdot', '·': 'cdot', '∣': 'mid', '∧': 'wedge', '∨': 'vee', '−': '', '≈': 'approx', '∼': 'sim', '∋': 'ni', '…': 'ldots', '⋯': 'cdots', '∫': 'int', '∖': 'setminus', 'μ': 'mu', 'Ω': 'Omega', '⊥': 'perp', '⟹': 'implies', '⟺': 'iff' })) NAMES.set(text, name);
/** For a sign that is on the keyboard, or pasted: its command, if it has one. */
export function fromCharacter(character: string): Atom {
  const name = NAMES.get(character);
  return name ? sign(`\\${name}`) : sign(name === '' ? '-' : character);
}

export const parse = (latex: string, macros: Macros = new Map()): Parsed => new Reader(latex, macros).all();

// --- Writing ---
const join = (parts: string[]) => {
  let all = '';
  for (const part of parts) all += (/\\[A-Za-z]+$/.test(all) && /^[A-Za-z]/.test(part) ? ' ' : '') + part;
  return all;
};
const EMPTY = '\\placeholder{}';
const inside = (cell: Cell, empty = EMPTY) => (cell.atoms.length ? write(cell.atoms) : cell.blank ? '' : empty);
/** Letters before a script need no braces, nor does a single digit in one. */
const scripted = (cell: Cell) => { const text = inside(cell); return /^\d$/.test(text) ? text : `{${text}}`; };

function writeOne(atom: Atom): string {
  const { type, latex, cells } = atom;
  const limits = atom.limits === null ? '' : atom.limits ? '\\limits' : '\\nolimits';
  switch (type) {
    case 'slot': return EMPTY;
    case 'param': return `#${latex}`;
    case 'group': return `{${cells[0] ? write(cells[0].atoms) : ''}}`;
    case 'text': return `${latex}{${cells[0]!.atoms.map((one) => one.latex).join('')}}`;
    case 'script': return (atom.lower ? `_${scripted(cells[0]!)}` : '') + (atom.upper ? `^${scripted(cells.at(-1)!)}` : '');
    case 'style': return atom.option === null ? latex : `${latex}{${atom.option}}`;
    case 'delim': return join([`\\left${atom.left}`, inside(cells[0]!, ''), `\\right${atom.right}`]);
    case 'macro': return `${latex}${atom.option === null ? '' : `[${atom.option}]`}${cells.map((cell) => `{${inside(cell)}}`).join('')}`;
    case 'array': {
      const rows = Array.from({ length: atom.rows }, (_, row) => (atom.before[row] ? `${atom.before[row]} ` : '')
        + cells.slice(row * atom.columns, (row + 1) * atom.columns).map((cell) => inside(cell)).join(' & '));
      const last = atom.before[atom.rows];
      const body = rows.map((row, i) => row + (i < rows.length - 1 || last ? `\\\\${atom.after[i] ?? ''} ` : '')).join('') + (last ?? '');
      if (latex === 'substack') return `\\substack{${body}}`;
      return `\\begin{${latex}}${atom.option === null ? '' : `[${atom.option}]`}${latex === 'array' || atom.spec ? `{${atom.spec}}` : ''}${body}\\end{${latex}}`;
    }
    case 'command': {
      const name = latex.slice(1);
      if (name === 'textcolor') return `${latex}{${atom.option}}{${inside(cells[0]!)}}`;
      const optional = (name === 'sqrt' || Object.hasOwn(ARROWS, name)) && cells.length > 1;
      const empty = Object.hasOwn(FONTS, name) ? '' : EMPTY;
      return latex + cells.map((cell, i) => (optional && !i ? `[${inside(cell)}]` : `{${inside(cell, empty)}}`)).join('') + limits;
    }
    default: return latex + limits;
  }
}
export const write = (atoms: Atom[]): string => join(atoms.map(writeOne));
