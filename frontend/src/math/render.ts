// Draws a formula with the browser's own layout of formulas (MathML), in the font Typst uses. The spaces between signs are
// set here, as TeX and Typst set them. Each atom and cell remembers its element, for the cursor and the mouse.
import { parseMacros, type Macros } from '../core/macros.ts';
import { ACCENTS, ARROWS, BELOW, Cell, DELIMITERS, ENVIRONMENTS, FENCED, FONTS, SPACES, UPRIGHT, hasLimits, isAligned, parse, type Atom, type Kind } from './model.ts';

const MATHML = 'http://www.w3.org/1998/Math/MathML';
type Attributes = Record<string, string | number | boolean | undefined>;
function m(tag: string, attributes: Attributes = {}, ...children: (Element | string | null)[]): MathMLElement {
  const element = document.createElementNS(MATHML, tag) as MathMLElement;
  for (const [key, value] of Object.entries(attributes)) if (value !== undefined) element.setAttribute(key, String(value));
  element.append(...children.filter((child) => child !== null));
  return element;
}
const operator = (text: string, more: Attributes = {}) => m('mo', { stretchy: false, symmetric: false, lspace: '0', rspace: '0', form: 'infix', ...more }, text);
const space = (width: number, more: Attributes = {}) => m('mspace', { width: `${width}em`, ...more });

// --- Letters in their styles, which Unicode has as letters of their own ---
const STARTS: Record<string, [latin: number, digits?: number, greek?: number]> = {
  bold: [0x1d400, 0x1d7ce, 0x1d6a8], italic: [0x1d434, undefined, 0x1d6e2], bolditalic: [0x1d468, 0x1d7ce, 0x1d71c], script: [0x1d49c], cal: [0x1d49c],
  fraktur: [0x1d504], double: [0x1d538, 0x1d7d8], sans: [0x1d5a0, 0x1d7e2], mono: [0x1d670, 0x1d7f6],
};
const EXCEPTIONS: Record<string, Record<string, string>> = {
  italic: { h: 'ℎ' }, script: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' },
  fraktur: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' }, double: { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
};
const GREEK_SIGNS: Record<string, number> = { '∂': 25 + 26, 'ϵ': 52, 'ϑ': 53, 'ϰ': 54, 'ϕ': 55, 'ϱ': 56, 'ϖ': 57 };
export function styled(text: string, font: string | null): string {
  const code = text.codePointAt(0)!;
  const latin = /^[A-Za-z]$/.test(text);
  const lower = /^[α-ω]$/.test(text) || text in GREEK_SIGNS;
  const upper = /^[Α-ΡΣ-Ω]$/.test(text);
  const style = font ?? (latin || lower ? 'italic' : 'upright');
  const start = STARTS[style];
  if (!start) return text;
  if (latin) {
    const found = EXCEPTIONS[style === 'cal' ? 'script' : style]?.[text] ?? String.fromCodePoint(start[0] + (code >= 97 ? code - 97 + 26 : code - 65));
    // The font has two hands: \mathcal and \mathscr.
    return style === 'cal' ? `${found}\uFE00` : style === 'script' ? `${found}\uFE01` : found;
  }
  if (/^\d$/.test(text) && start[1]) return String.fromCodePoint(start[1] + code - 48);
  if ((lower || upper) && start[2]) return String.fromCodePoint(start[2] + (upper ? code - 0x391 : GREEK_SIGNS[text] ?? code - 0x3b1 + 26));
  return text;
}

// --- Space between signs, in 18ths of an em, as in TeX ---
const GAPS: Partial<Record<Kind, Partial<Record<Kind, number>>>> = {
  ord: { op: 3, bin: 4, rel: 5, inner: 3 }, op: { ord: 3, op: 3, rel: 5, inner: 3 }, bin: { ord: 4, op: 4, open: 4, inner: 4 }, rel: { ord: 5, op: 5, open: 5, inner: 5 },
  close: { op: 3, bin: 4, rel: 5, inner: 3 }, punct: { ord: 3, op: 3, rel: 3, open: 3, close: 3, punct: 3, inner: 3 }, inner: { ord: 3, op: 3, bin: 4, rel: 5, open: 3, punct: 3, inner: 3 },
};
const inScripts = (before: Kind, after: Kind) => before === 'op' ? after !== 'rel' && after !== 'inner' : after === 'op' && before !== 'rel' && before !== 'punct';

interface Around { font: string | null; script: boolean; macros: Macros; /** Of the macro being drawn. */ parts: Cell[] | null; /** Not to be edited: the inside of a macro. */ copy: boolean; depth: number }
interface Piece { element: Element; kind: Kind }

const isPrime = (atom?: Atom) => atom?.type === 'sym' && atom.latex === "'";
/** Its own row, with a mark at the baseline for the cursor. */
function drawCell(cell: Cell, around: Around, boxed = true, continues = false): MathMLElement {
  const row = m('mrow', { class: 'cell' }, m('mspace', { class: 'base', width: '0', height: '0', depth: '0' }));
  if (!cell.atoms.length) row.append(boxed && !cell.blank ? m('mspace', { class: 'slot', width: '.6em', height: '.68em', depth: '.06em' }) : space(.12));
  else row.append(...drawAtoms(cell.atoms, around, continues));
  if (!around.copy) cell.element = row;
  return row;
}

function drawAtoms(atoms: Atom[], around: Around, continues = false): Element[] {
  const pieces: Piece[] = [];
  let rest: Element | null = null;
  for (let i = 0; i < atoms.length; i++) {
    const atom = atoms[i]!;
    if (atom.type === 'style') {
      const mark = keep(atom, m('mspace', { width: '0' }), around);
      const level = { '\\displaystyle': [true, 0], '\\textstyle': [false, 0], '\\scriptstyle': [false, 1], '\\scriptscriptstyle': [false, 2] }[atom.latex];
      rest = m('mstyle', level ? { displaystyle: level[0] as boolean, scriptlevel: level[1] as number } : { style: `color: ${atom.option}` }, mark, ...drawAtoms(atoms.slice(i + 1), around));
      break;
    }
    // A sign with its primes and scripts is one thing.
    const prefix = isPrime(atom) || atom.type === 'script';
    const base: Piece = prefix ? { element: m('mrow'), kind: 'ord' } : drawAtom(atom, around);
    let next = prefix ? i : i + 1;
    const small = { ...around, script: true };
    const primes: Element[] = [];
    while (isPrime(atoms[next])) { const prime = atoms[next++]!; primes.push(keep(prime, operator('′'), around)); }
    const script = atoms[next]?.type === 'script' ? atoms[next++]! : null;
    if (primes.length || script) {
      const lower = script?.lower ? drawCell(script.cells[0]!, small) : null;
      const top = script?.upper ? drawCell(script.cells.at(-1)!, small) : null;
      if (!script) { base.element = m('mrow', {}, base.element, ...primes); pieces.push(base); i = next - 1; continue; }
      // The font has primes that are up already.
      const upper = primes.length ? m('mrow', {}, m('mpadded', { voffset: '-.55em' }, m('mstyle', { scriptlevel: '-1' }, ...primes)), top) : top;
      const above = !prefix && !primes.length && hasLimits(atom);
      const tag = above ? (lower && upper ? 'munderover' : lower ? 'munder' : 'mover') : lower && upper ? 'msubsup' : lower ? 'msub' : 'msup';
      const element = m(tag, {}, base.element, lower, upper);
      base.element = keep(script, element, around);
    }
    pieces.push(base);
    i = next - 1;
  }
  // A sign between two things is not one that stands before a thing: a-b, but -b. At the end it waits for what is still to be
  // typed, so that nothing jumps.
  pieces.forEach((piece, i) => {
    if (piece.kind !== 'bin') return;
    const before = i ? pieces[i - 1]!.kind : continues ? 'ord' : null;
    const after = pieces[i + 1]?.kind;
    if (!before || /^(op|bin|rel|open|punct)$/.test(before) || (after && /^(rel|close|punct)$/.test(after))) piece.kind = 'ord';
  });
  const elements: Element[] = [];
  let before: Kind | null = continues ? 'ord' : null;
  for (const { element, kind } of pieces) {
    const gap = before ? GAPS[before]?.[kind] ?? 0 : 0;
    if (gap && (!around.script || inScripts(before!, kind))) elements.push(space(Number((gap / 18).toFixed(3))));
    elements.push(element);
    before = kind;
  }
  return rest ? [...elements, rest] : elements;
}

function keep(atom: Atom, element: Element, around: Around): Element {
  if (!around.copy) atom.element = element;
  return element;
}

const fence = (delimiter: string, form: 'prefix' | 'postfix', more: Attributes = {}) => {
  const text = DELIMITERS[delimiter] ?? delimiter;
  return text ? operator(text, { form, stretchy: true, symmetric: true, fence: true, ...more }) : m('mspace', { width: '.1em' });
};

/** Brackets in the font: how high each size is, and how wide for each kind, in thousandths of an em. The last is the widest. */
const HEIGHTS = [1001, 1101, 1201, 1451, 1801, 2101, 2401, 3001];
const WIDTHS: Record<string, number[]> = {};
for (const [signs, widths] of [
  ['()', [389, 422, 458, 523, 597, 663, 736, 875]], ['[]', [278, 340, 417, 444, 472, 499, 528, 667]], ['{}', [500, 540, 583, 624, 667, 707, 750, 902]],
  ['⟨⟩', [389, 428, 472, 537, 611, 677, 750, 908]], ['⌊⌋⌈⌉', [444, 458, 472, 499, 528, 555, 583, 667]],
] as const) for (const sign of signs) WIDTHS[sign] = [...widths];

/**
 * The browser keeps room for the widest size of a bracket around every one. Measures the brackets in `math`, which must
 * be on screen, and returns what takes that room away. In two steps, so that many formulas can be measured before any changes.
 */
export function fitBrackets(math: Element): () => void {
  const fits: [Element, string][] = [];
  for (const sign of math.querySelectorAll('mo[stretchy=true]')) {
    const widths = WIDTHS[sign.textContent!];
    if (!widths) continue;
    const { width, height } = sign.getBoundingClientRect();
    const widest = widths.at(-1)!;
    if (!width) continue;
    const tall = height / width * widest; // whatever the zoom and the size of the letters
    const own = widths[HEIGHTS.reduce((best, one, i) => (Math.abs(one - tall) < Math.abs(HEIGHTS[best]! - tall) ? i : best), 0)]!;
    if (own < widest) fits.push([sign, `margin-inline: ${(own - widest) / 2000}em`]);
  }
  return () => { for (const [sign, style] of fits) sign.setAttribute('style', style); };
}

function drawAtom(atom: Atom, around: Around): Piece {
  const { type, latex, cells, text } = atom;
  const name = latex.slice(1);
  const done = (element: Element, kind: Kind = atom.kind): Piece => ({ element: keep(atom, element, around), kind });
  switch (type) {
    case 'sym': {
      if (atom.kind === 'op') {
        const big = [...text].length === 1;
        return done(operator(big ? text : text.replace(/ /g, '\u2009'), { form: 'prefix', largeop: big, symmetric: big, movablelimits: atom.limits ? false : hasLimits(atom), class: big ? undefined : 'name' }));
      }
      if (/^\\(middle|[bB]ig)/.test(latex)) {
        const size = { big: 1.2, Big: 1.8, bigg: 2.4, Bigg: 3 }[/^\\([bB]igg?)/.exec(latex)?.[1] ?? ''];
        return done(operator(text, { stretchy: true, symmetric: true, ...(size ? { minsize: `${size}em`, maxsize: `${size}em` } : {}) }));
      }
      if (/^\d$/.test(text)) return done(m('mn', { mathvariant: 'normal' }, styled(text, around.font)));
      if (/^\p{L}\p{M}?$/u.test(text) || text === '∂' || text === '∇') return done(m('mi', { mathvariant: 'normal' }, UPRIGHT.has(latex) ? text : styled(text, around.font)));
      return done(text.length > 1 && atom.kind === 'bin' ? operator(text, { class: 'name' }) : operator(text));
    }
    case 'space': {
      const width = SPACES[latex] ?? 0;
      return done(space(Number(width.toFixed(3)), { class: 'space' }));
    }
    case 'slot': return done(m('mspace', { class: 'slot', width: '.6em', height: '.68em', depth: '.06em' }));
    case 'group': return done(cells[0] ? drawCell(cells[0], around) : m('mrow'));
    case 'param': return done(around.parts?.[+latex - 1] ? drawPart(around.parts[+latex - 1]!, around) : m('mtext', { class: 'raw' }, `#${latex}`));
    case 'note': return done(m('mtext', { class: 'note' }, latex.replace(/^\\(label|tag)\*?\{(.*)\}$/s, '$2')));
    case 'text': {
      const words = m('mtext', { class: `words ${name}` }, cells[0]!.atoms.map((one) => one.text).join('').replace(/ /g, '\u00a0') || '\u200b');
      if (!around.copy) cells[0]!.element = words;
      return done(words);
    }
    case 'delim': {
      const colour = atom.ghost ? { class: 'ghost' } : {};
      return done(m('mrow', {}, fence(atom.left, 'prefix'), drawCell(cells[0]!, around, false), fence(atom.right, 'postfix', colour)));
    }
    case 'macro': {
      const macro = around.macros.get(name);
      if (!macro || around.depth > 20) return done(m('mtext', { class: 'raw' }, latex));
      const given = macro.optional === null ? cells : [new Cell(parse(atom.option ?? macro.optional, around.macros).atoms), ...cells];
      const body = parse(macro.body, around.macros);
      if (body.unknown.length) return done(m('mrow', {}, m('mtext', { class: 'raw' }, latex), ...cells.map((cell) => drawCell(cell, around))));
      for (const cell of cells) cell.element = null;
      const element = m('mrow', {}, ...drawAtoms(body.atoms, { ...around, parts: given, copy: true, depth: around.depth + 1 }));
      return done(element, body.atoms.length === 1 ? body.atoms[0]!.kind : 'ord');
    }
    case 'array': return done(drawArray(atom, around));
    case 'command': return done(drawCommand(atom, name, around));
    default: return done(m('mtext', { class: 'raw' }, latex));
  }
}

/** A part of a macro. It can be edited where it is first shown. */
function drawPart(cell: Cell, around: Around): Element {
  const free = !cell.element && !!cell.parent;
  return drawCell(cell, { ...around, parts: null, copy: !free });
}

function drawCommand(atom: Atom, name: string, around: Around): Element {
  const { cells } = atom;
  const small = { ...around, script: true };
  const [first, second] = cells as [Cell, Cell];
  if (Object.hasOwn(FONTS, name)) return m('mrow', {}, drawCell(first, { ...around, font: FONTS[name]! }, false));
  if (Object.hasOwn(ACCENTS, name) || Object.hasOwn(BELOW, name)) {
    const [mark, wide] = ACCENTS[name] ?? BELOW[name]!;
    const sign = operator(mark, { stretchy: wide, form: 'postfix', class: name === 'vec' ? 'vec' : undefined });
    if (name === 'bar') return m('mrow', { class: 'bar' }, drawCell(first, around)); // the sign itself would touch the letter
    return name in ACCENTS ? m('mover', { accent: true }, drawCell(first, around), sign) : m('munder', { accentunder: true }, drawCell(first, around), sign);
  }
  if (Object.hasOwn(FENCED, name)) {
    const [left, right, stretchy] = FENCED[name]!;
    return m('mrow', {}, fence(left, 'prefix', { stretchy }), drawCell(first, around), fence(right, 'postfix', { stretchy }));
  }
  if (Object.hasOwn(ARROWS, name)) {
    const label = drawCell(cells.at(-1)!, small);
    const arrow = operator(ARROWS[name]!, { stretchy: true });
    atom.kind = 'rel';
    const pad = (row: Element) => m('mpadded', { lspace: '.4em', width: '+.8em', class: 'label' }, row);
    return cells.length > 1 ? m('munderover', {}, arrow, pad(drawCell(first, small)), pad(label)) : m('mover', {}, arrow, pad(label));
  }
  switch (name) {
    case 'frac': case 'dfrac': case 'tfrac': case 'cfrac': {
      const fraction = m('mfrac', {}, drawCell(first, around), drawCell(second, around));
      return name === 'frac' ? fraction : m('mstyle', { displaystyle: name !== 'tfrac', scriptlevel: 0 }, fraction);
    }
    case 'binom': case 'dbinom': case 'tbinom': {
      const pair = m('mrow', {}, fence('(', 'prefix'), m('mfrac', { linethickness: '0' }, drawCell(first, around), drawCell(second, around)), fence(')', 'postfix'));
      return name === 'binom' ? pair : m('mstyle', { displaystyle: name === 'dbinom', scriptlevel: 0 }, pair);
    }
    case 'sqrt': {
      // As high as the smallest root sign, which would hang down from a single letter.
      const strut = () => m('mspace', { width: '0', height: '.66em', depth: '.2em' });
      return cells.length > 1 ? m('mroot', {}, m('mrow', {}, strut(), drawCell(second, around)), drawCell(first, small)) : m('msqrt', {}, strut(), drawCell(first, around));
    }
    case 'overset': case 'stackrel': {
      atom.kind = name === 'stackrel' ? 'rel' : second.atoms.length === 1 ? second.atoms[0]!.kind : 'ord';
      return m('mover', {}, drawCell(second, around), drawCell(first, small));
    }
    case 'underset': atom.kind = second.atoms.length === 1 ? second.atoms[0]!.kind : 'ord'; return m('munder', {}, drawCell(second, around), drawCell(first, small));
    case 'textcolor': return m('mrow', { style: `color: ${atom.option}` }, drawCell(first, around));
    case 'pmod': return m('mrow', {}, space(.5), operator('('), operator('mod', { class: 'name' }), space(.2), drawCell(first, around), operator(')'));
    case 'pod': return m('mrow', {}, space(.5), operator('('), drawCell(first, around), operator(')'));
    case 'mod': return m('mrow', {}, space(.5), operator('mod', { class: 'name' }), space(.2), drawCell(first, around));
    default: return m('mrow', { class: name }, drawCell(first, around)); // overline, underline, boxed, cancel, phantom…
  }
}

function drawArray(atom: Atom, around: Around): Element {
  const { latex, cells, columns } = atom;
  const aligned = isAligned(latex);
  const small = latex === 'smallmatrix' || latex === 'substack';
  const specs = latex === 'array' ? [...atom.spec.replace(/[@!><pmb]\{[^{}]*\}/g, '')] : [];
  const letters = specs.filter((one) => /[lcr]/.test(one));
  /** Lines between columns, by the column before them. */
  const lines = new Set<number>();
  let count = 0;
  for (const one of specs) if (one === '|') lines.add(count); else if (/[lcr]/.test(one)) count++;
  const inner = small ? { ...around, script: true } : around;
  const rows = Array.from({ length: atom.rows }, (_, row) => m('mtr', {}, ...cells.slice(row * columns, (row + 1) * columns).map((cell, column) => {
    const align = aligned ? (column % 2 ? 'left' : 'right') : /^(cases|dcases|rcases)$/.test(latex) ? 'left' : { l: 'left', r: 'right' }[letters[column] ?? ''] ?? 'center';
    const gap = aligned ? (column && column % 2 === 0 ? 2 : 0) : column ? (small ? .5 : 1) : 0;
    const style = `text-align:-webkit-${align};padding-left:${gap}em${lines.has(column) ? `;border-left:1px solid${column ? '' : ';padding-left:.4em'}` : ''}${column === columns - 1 && lines.has(columns) ? ';border-right:1px solid;padding-right:.4em' : ''}`
      + `${/hline/.test(atom.before[row] ?? '') ? ';border-top:1px solid' : ''}${row === atom.rows - 1 && /hline/.test(atom.before[atom.rows] ?? '') ? ';border-bottom:1px solid' : ''}`;
    return m('mtd', { style }, drawCell(cell, inner, true, aligned && column % 2 === 1));
  })));
  const displayed = aligned || /^(gather|multline|dcases|equation)/.test(latex);
  const body = m('mtable', { class: small ? 'small' : displayed ? 'wide' : '', displaystyle: displayed, ...(small ? { scriptlevel: '+1' } : {}) }, ...rows);
  const [left, right] = ENVIRONMENTS[latex] ?? ['', ''];
  if (!left && !right) return body;
  return m('mrow', {}, left ? fence(left, 'prefix') : null, body, right ? fence(right, 'postfix') : null);
}

/** Draws the formula into <math>. */
export function draw(target: Element, root: Cell, macros: Macros) {
  target.replaceChildren(drawCell(root, { font: null, script: false, macros, parts: null, copy: false, depth: 0 }, false));
}

/** A formula only to look at, or null if part of it is not known. */
export function picture(latex: string, preamble: string, display = false): Element | null {
  const macros = parseMacros(preamble);
  const { atoms, unknown } = parse(latex, macros);
  if (unknown.length) return null;
  const math = m('math', display ? { display: 'block' } : {});
  draw(math, new Cell(atoms), macros);
  return math;
}
export const newMath = (display: boolean) => m('math', { displaystyle: display });
