// A formula one can write in: the cursor, the selection, and what typing, deleting and the mouse do. As in LyX and Word
// every structure has parts, and the arrow keys go through them. Names, shortcuts and Tab are in ui/math-keys.ts.
import type { Macros } from '../core/macros.ts';
import { Atom, Cell, HEBREW, addScript, fromCharacter, letter, parse, removeScript, script, scriptPart, sign, write } from './model.ts';
import { draw, fitBrackets, newMath } from './render.ts';
import css from './field.css?inline';

export interface Place { cell: Cell; index: number }
/** Atoms beside each other. */
export interface Range { cell: Cell; from: number; to: number }
export type Side = 'left' | 'right' | 'up' | 'down';
interface Conversion { before: string; path: number[]; now: string; at: string; word: boolean }

const clone = (atoms: Atom[], macros: Macros) => parse(write(atoms), macros).atoms;
const isWords = (cell: Cell) => cell.parent?.type === 'text';
const isFont = (atom: Atom | null) => atom?.type === 'command' && /^\\(math[a-z]+|boldsymbol|bm|pmb)$/.test(atom.latex);
const isEmpty = (atom: Atom) => atom.cells.length > 0 && atom.cells.every((cell) => !cell.atoms.length);
/** Parts that can be gone into: those that are shown. */
const parts = (atom: Atom | undefined) => (atom?.cells ?? []).filter((cell) => cell.element);
const CLOSING: Record<string, string> = { '(': ')', '[': ']', '\\{': '\\}' };

/** Signs typed with several keys. By what is there already, the longest first. */
const SIGNS: [string[], string][] = ([
  ['< - >', '\\leftrightarrow'], ['- - >', '\\longrightarrow'], ['| - >', '\\mapsto'], ['- >', '\\to'], ['= >', '\\Rightarrow'], ['\\le >', '\\Leftrightarrow'], ['< =', '\\le'], ['> =', '\\ge'], ['! =', '\\ne'],
  ['+ -', '\\pm'], ['< <', '\\ll'], ['> >', '\\gg'], [': =', '\\coloneqq'], ['\\sim \\sim', '\\approx'], ['. . .', '\\ldots'],
] as [string, string][]).map(([typed, sign]) => [typed.split(' '), sign]);

let sheet: CSSStyleSheet | undefined;
const FONT = '16px "Kern Math"';
/** Formulas without the cursor get their brackets right once they are on screen, all together: one by one each would lay out the page. */
const drawnAnew = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
  const fields = entries.map(({ target }) => target as MathField);
  for (const field of fields) drawnAnew!.unobserve(field);
  // In another font the sizes would be wrong.
  if (!document.fonts.check(FONT)) { void document.fonts.load(FONT).then(() => { for (const field of fields) if (field.isConnected) drawnAnew!.observe(field); }); return; }
  const fits = fields.map((field) => fitBrackets(field.formula));
  for (const fit of fits) fit();
});
// There is no page when documents are only compiled, as in the tests.
const Base = typeof HTMLElement === 'undefined' ? class {} as typeof HTMLElement : HTMLElement;

/**
 * Tells of itself with the events `input` (the formula changed), `cursor`, and `leave` (with a Side in detail: the cursor
 * goes on beyond the formula).
 */
export class MathField extends Base {
  root = new Cell();
  macros: Macros = new Map();
  /** What the formula has that the editor does not know; then it should be shown, not edited. */
  unknown: string[] = [];
  cell = this.root;
  index = 0;
  /** The other end of the selection. */
  anchor: Place | null = null;
  /** A \command being typed. */
  pending: string | null = null;
  /** Whether the last change should be undone by itself. */
  ownStep = false;
  /** Finishes the pending command. Set by ui/math-keys.ts. */
  finish: () => void = () => { this.pending = null; };
  /** Undoes in the document, up to where the formula was as given. Set by features/math.ts. */
  history: (what: 'undo' | 'redo', until?: string) => void = () => {};
  /** Behind these a new word begins, though the letters touch: a Space was typed there. */
  ends = new WeakSet<Atom>();
  /** Words the user took back stay letters. By their last letter. */
  letters = new WeakSet<Atom>();
  /** What was selected when the word being typed began. */
  held: { latex: string; cell: Cell; start: number; before: string; path: number[] } | null = null;
  private last: Conversion | null = null;
  /** Where the cursor was when the formula was this. For going back. */
  private memory = new Map<string, number[]>();
  private stepNext = false;
  private math!: Element;
  private typed!: HTMLTextAreaElement;
  private marks!: HTMLElement;
  private caret!: HTMLElement;
  private chosen!: HTMLElement;
  private wish: number | null = null;
  private resized: ResizeObserver | null = null;
  private built = false;

  // --- The element ---
  setUp(display: boolean) {
    if (this.built) return;
    this.built = true;
    const shadow = this.attachShadow({ mode: 'open', delegatesFocus: true });
    if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(css); }
    shadow.adoptedStyleSheets = [sheet];
    const layer = (name: string) => { const element = document.createElement('span'); element.className = name; element.setAttribute('aria-hidden', 'true'); return element; };
    this.math = newMath(display);
    this.chosen = layer('chosen');
    this.marks = layer('math-marks');
    this.caret = layer('caret');
    this.caret.hidden = true;
    this.typed = document.createElement('textarea');
    this.typed.setAttribute('aria-label', 'Formula');
    this.typed.setAttribute('autocapitalize', 'off');
    this.typed.spellcheck = false;
    shadow.append(this.chosen, this.math, this.marks, this.caret, this.typed);
    this.typed.addEventListener('beforeinput', (event) => {
      if (event.inputType === 'insertText' && event.data && !event.isComposing) { event.preventDefault(); this.type(event.data); } else if (!event.isComposing && event.inputType !== 'insertCompositionText') event.preventDefault();
    });
    this.typed.addEventListener('compositionend', (event) => { this.typed.value = ''; if (event.data) this.type(event.data); });
    this.typed.addEventListener('copy', (event) => this.copy(event));
    this.typed.addEventListener('cut', (event) => { this.copy(event); if (this.selected) this.edit(() => this.removeSelection(), true); });
    this.typed.addEventListener('paste', (event) => { event.preventDefault(); this.paste(event.clipboardData?.getData('text/plain') ?? ''); });
    this.addEventListener('pointerdown', (event) => this.pressed(event));
    this.addEventListener('mousedown', (event) => event.preventDefault()); // the focus stays in the text area
    this.addEventListener('focusin', () => this.refresh());
    this.addEventListener('focusout', () => {
      if (this.pending !== null) this.finish();
      for (const atom of this.everyAtom()) atom.ghost = false;
      this.anchor = null;
      this.redraw();
    });
    this.resized = new ResizeObserver(() => { if (this.hasCursor) this.refresh(); });
    this.redraw();
  }
  connectedCallback() { this.resized?.observe(this); if (this.built) drawnAnew?.observe(this); }
  disconnectedCallback() { this.resized?.disconnect(); drawnAnew?.unobserve(this); }
  get formula() { return this.math; }
  override focus() { this.typed?.focus({ preventScroll: true }); }
  get hasCursor() { return this.isConnected && !this.hidden && !!this.shadowRoot?.activeElement; }

  // --- The formula ---
  get value(): string { return write(this.root.atoms); }
  set value(latex: string) { this.load(latex); }
  /** From outside: the document changed, or the user's commands. */
  load(latex: string, macros = this.macros) {
    this.macros = macros;
    const { atoms, unknown } = parse(latex, macros);
    this.root = new Cell(atoms);
    this.unknown = unknown;
    this.pending = null;
    this.held = null;
    this.anchor = null;
    this.follow(this.memory.get(latex) ?? null);
    this.redraw();
  }
  /** What is selected, for getValue. */
  get selection(): Range { return this.range(); }
  getValue(range?: Range): string { return range ? write(range.cell.atoms.slice(range.from, range.to)) : this.value; }
  get mode(): 'math' | 'text' | 'latex' { return this.pending !== null ? 'latex' : isWords(this.cell) ? 'text' : 'math'; }
  get inFont() { return isFont(this.cell.parent); }
  get atTop() { return this.cell === this.root; }
  get atEnd() { return this.atTop && this.index === this.root.atoms.length; }
  private *everyAtom(cell = this.root): Generator<Atom> { for (const atom of cell.atoms) { yield atom; for (const part of atom.cells) yield* this.everyAtom(part); } }

  /** The way to a place, from the outside in: atom, part, atom, part, …, index. */
  path(place: Place = this): number[] {
    const steps = [place.index];
    for (let cell = place.cell; cell.parent; cell = cell.parent.cell!) steps.unshift(cell.parent.cell!.atoms.indexOf(cell.parent), cell.parent.cells.indexOf(cell));
    return steps;
  }
  /** Goes there, or as near as there still is; null for the end. */
  follow(path: number[] | null) {
    this.cell = this.root;
    this.index = path ? 0 : this.root.atoms.length;
    for (let i = 0; path && i < path.length; i += 2) {
      const next = i + 2 < path.length ? this.cell.atoms[path[i]!]?.cells[path[i + 1]!] : undefined;
      if (!next) { this.index = Math.min(path[i]!, this.cell.atoms.length); break; }
      this.cell = next;
    }
  }

  /** Every change goes through here. `own`: it is undone by itself, not with the typing around it. */
  edit(change: () => void, own = false) {
    const before = this.value;
    this.memory.set(before, this.path());
    if (this.memory.size > 300) this.memory.delete(this.memory.keys().next().value!);
    change();
    this.wish = null;
    this.redraw();
    const now = this.value;
    if (now !== before) {
      this.ownStep = own || this.stepNext;
      this.stepNext = own;
      this.dispatchEvent(new Event('input', { bubbles: true }));
    }
    this.memory.set(now, this.path());
    this.moved();
  }
  /** Puts another formula here, as a change of its own. */
  replace(latex: string, path: number[] | null = null) {
    this.edit(() => { this.root = new Cell(parse(latex, this.macros).atoms); this.anchor = null; this.follow(path); }, true);
  }

  // --- Taking back a conversion ---
  /** Changes something that was typed into something else; Backspace or Ctrl+Z right after it brings back what was typed. */
  convert(change: () => void, word: boolean, before = this.value, path = this.path()) {
    this.edit(change, true);
    this.last = { before, path, now: this.value, at: this.path().join(), word };
  }
  takeBack(): boolean {
    const { last } = this;
    this.last = null;
    if (!last || this.pending !== null || this.value !== last.now || this.path().join() !== last.at) return false;
    this.history('undo', last.before);
    if (this.value !== last.before) this.replace(last.before, last.path);
    this.follow(last.path);
    const atom = this.cell.atoms[this.index - 1];
    if (atom && last.word) this.letters.add(atom);
    this.moved();
    return true;
  }

  // --- Where the cursor is ---
  get selected() { const { from, to } = this.range(); return to > from; }
  /** What is selected; with ends in different parts, all of what holds both. */
  range(): Range {
    const { cell, index, anchor } = this;
    if (!anchor) return { cell, from: index, to: index };
    const way = (place: Place) => { const cells = [{ cell: place.cell, from: place.index, to: place.index }]; for (let at = place.cell; at.parent; at = at.parent.cell!) { const i = at.parent.cell!.atoms.indexOf(at.parent); cells.push({ cell: at.parent.cell!, from: i, to: i + 1 }); } return cells; };
    const others = way(anchor);
    for (const one of way({ cell, index })) {
      const other = others.find((candidate) => candidate.cell === one.cell);
      if (other) return { cell: one.cell, from: Math.min(one.from, other.from), to: Math.max(one.to, other.to) };
    }
    return { cell, from: index, to: index };
  }
  select(cell: Cell, from: number, to: number) { this.anchor = { cell, index: from }; this.go(cell, to, true); }
  go(cell: Cell, index: number, extend = false) {
    if (!extend) this.anchor = null; else this.anchor ??= { cell: this.cell, index: this.index };
    this.cell = cell;
    this.index = index;
    this.moved();
  }
  private moved() {
    if (this.anchor && this.anchor.cell === this.cell && this.anchor.index === this.index) this.anchor = null;
    this.memory.set(this.value, this.path());
    this.refresh();
    if (this.hasCursor) this.caret.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.dispatchEvent(new Event('cursor'));
  }
  /** The cursor comes from the text, or the formula is new. 'all' selects it, 'kept' leaves the cursor where it was. */
  enter(from: 'start' | 'end' | 'all' | 'new' | 'kept' | { x: number; up: boolean }) {
    this.focus();
    if (from === 'kept') { this.moved(); return; }
    if (typeof from === 'object') { const box = this.getBoundingClientRect(); const place = this.placeAt(from.x, from.up ? box.bottom - 3 : box.top + 3); this.go(place.cell, place.index); this.wish = from.x; return; }
    this.go(this.root, from === 'start' || from === 'new' ? 0 : this.root.atoms.length);
    if (from === 'all') this.select(this.root, 0, this.root.atoms.length);
    if (from === 'new') this.stepNext = true;
    if (from === 'new' && !this.nextEmpty()) this.go(this.root, this.root.atoms.length);
  }
  private leave(side: Side) { this.dispatchEvent(new CustomEvent('leave', { detail: side })); }

  /** One step with an arrow key. */
  step(back: boolean, extend = false) {
    if (this.pending !== null) this.finish();
    this.wish = null;
    if (!extend && this.selected) { const { cell, from, to } = this.range(); this.go(cell, back ? from : to); return; }
    const { cell, index } = this;
    const beside = cell.atoms[back ? index - 1 : index];
    if (beside) {
      const inner = extend ? [] : parts(beside);
      if (inner.length) { const next = back ? inner.at(-1)! : inner[0]!; this.go(next, back ? next.atoms.length : 0); } else this.go(cell, index + (back ? -1 : 1), extend);
      return;
    }
    if (!cell.parent) { if (!extend) this.leave(back ? 'left' : 'right'); return; }
    if (!extend && this.toPart(back ? -1 : 1, back)) return;
    this.out(back, extend);
  }
  /** To the part of the same structure after this one, or before. */
  toPart(by: number, end = by < 0): boolean {
    const all = parts(this.cell.parent ?? undefined);
    const next = all[all.indexOf(this.cell) + by];
    if (!next) return false;
    this.go(next, end ? next.atoms.length : 0);
    return true;
  }
  /** Out of the structure, behind it or before it. */
  out(back = false, extend = false): boolean {
    const { parent } = this.cell;
    if (!parent) return false;
    this.go(parent.cell!, parent.cell!.atoms.indexOf(parent) + (back ? 0 : 1), extend);
    return true;
  }
  toEdge(back: boolean, extend = false) {
    const edge = back ? 0 : this.cell.atoms.length;
    if (this.index === edge && this.cell.parent && !extend) this.go(this.root, back ? 0 : this.root.atoms.length); else this.go(this.cell, edge, extend);
  }
  word(back: boolean, extend = false) {
    const { atoms } = this.cell;
    let at = this.index;
    const step = back ? -1 : 1;
    const next = () => atoms[back ? at - 1 : at];
    if (!next()) { this.step(back, extend); return; }
    const plain = (atom?: Atom) => atom?.type === 'sym' && /^[\p{L}\d]$/u.test(atom.latex);
    if (plain(next())) while (plain(next())) at += step; else { at += step; while (next()?.type === 'script') at += step; }
    this.go(this.cell, at, extend);
  }

  /** To what is above or below on the screen. */
  vertical(up: boolean, extend = false) {
    const x = this.wish ?? this.caretBox()?.x ?? 0;
    // Beside something with a part up there, that is where to go.
    if (!extend) for (const atom of [this.cell.atoms[this.index - 1], this.cell.atoms[this.index]]) {
      const part = atom?.type === 'script' ? scriptPart(atom, up) : null;
      if (part?.element) { this.go(part, this.nearest(part, x)); this.wish = x; return; }
    }
    for (let cell = this.cell; cell.parent; cell = cell.parent.cell!) {
      const here = cell.element!.getBoundingClientRect();
      const there = parts(cell.parent).filter((part) => part !== cell).map((part) => ({ part, box: part.element!.getBoundingClientRect() }))
        .filter(({ box }) => (up ? box.top + box.height / 2 < here.top + here.height * .25 && box.bottom <= here.top + here.height / 2 : box.top + box.height / 2 > here.bottom - here.height * .25 && box.top >= here.top + here.height / 2))
        .sort((a, b) => Math.abs(a.box.top - here.top) - Math.abs(b.box.top - here.top) || this.distance(a.box, x) - this.distance(b.box, x));
      const row = there.filter(({ box }) => Math.abs(box.top + box.height / 2 - there[0]!.box.top - there[0]!.box.height / 2) < 6).sort((a, b) => this.distance(a.box, x) - this.distance(b.box, x));
      if (row[0]) { this.go(row[0].part, this.nearest(row[0].part, x), extend); this.wish = x; return; }
      // Between the base and what is above or below it.
      if (cell.parent.type === 'script' && (scriptPart(cell.parent, true) === cell) !== up) { this.go(cell.parent.cell!, cell.parent.cell!.atoms.indexOf(cell.parent) + 1, extend); this.wish = x; return; }
    }
    if (!extend) this.leave(up ? 'up' : 'down');
  }
  private distance(box: DOMRect, x: number) { return x < box.left ? box.left - x : x > box.right ? x - box.right : 0; }

  // --- Where things are on the screen ---
  /** Of the place before the atom with this index. */
  private xAt(cell: Cell, index: number): number {
    if (isWords(cell)) return this.xInWords(cell, index);
    const box = (atom?: Atom) => atom?.element?.getBoundingClientRect();
    const before = box(cell.atoms[index - 1]);
    const after = box(cell.atoms[index]);
    // A base and its script: the cursor between them is behind the base.
    if (before && after && cell.atoms[index]!.type !== 'script' && after.left >= before.right - 1) return (before.right + after.left) / 2;
    if (before) return before.right;
    if (after) return after.left;
    const own = cell.element?.getBoundingClientRect() ?? this.getBoundingClientRect();
    return cell.element?.querySelector('.slot') ? own.left + own.width / 2 : own.left + 1;
  }
  private xInWords(cell: Cell, index: number): number {
    const node = cell.element?.firstChild;
    const own = cell.element?.getBoundingClientRect();
    if (!node || !own || !cell.atoms.length) return own?.left ?? 0;
    const at = cell.atoms.slice(0, Math.max(0, index - 1)).reduce((sum, { text }) => sum + text.length, 0);
    const atom = cell.atoms[Math.max(0, index - 1)]!;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, Math.min(at + atom.text.length, node.textContent!.length));
    const box = range.getBoundingClientRect();
    // Spaces go the way of the words around them.
    const rtl = HEBREW.test(atom.text) || (!/[\p{L}\d]/u.test(atom.text) && HEBREW.test(cell.atoms.map(({ text }) => text).join('')));
    return rtl === (index > 0) ? box.left : box.right;
  }
  private nearest(cell: Cell, x: number): number {
    let best = 0;
    for (let i = 0, least = Infinity; i <= cell.atoms.length; i++) { const far = Math.abs(this.xAt(cell, i) - x); if (far < least) { least = far; best = i; } }
    return best;
  }
  caretBox(): DOMRect | null {
    const { cell, index } = this;
    if (!cell.element?.isConnected) return null;
    const words = isWords(cell);
    const size = parseFloat(getComputedStyle(cell.element).fontSize) * this.scale;
    const mark = words ? null : cell.element.querySelector(':scope > .base');
    const own = cell.element.getBoundingClientRect();
    const baseline = mark ? mark.getBoundingClientRect().bottom : own.bottom - size * .22;
    return new DOMRect(this.xAt(cell, index), baseline - size * .8, 0, size * 1.05);
  }
  /** The page may be shown larger than it is laid out. */
  private get scale() { return this.getBoundingClientRect().width / this.offsetWidth || 1; }
  /** The place at a point of the screen. */
  placeAt(x: number, y: number): Place {
    let cell = this.root;
    for (;;) {
      const within = cell.atoms.find((atom) => { const box = atom.element?.getBoundingClientRect(); return box && parts(atom).length && x >= box.left && x <= box.right; });
      const boxes = parts(within).map((part) => ({ part, box: part.element!.getBoundingClientRect() }));
      const away = (box: DOMRect) => Math.hypot(this.distance(box, x), y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0);
      const near = boxes.sort((a, b) => away(a.box) - away(b.box))[0];
      if (!near) return { cell, index: this.nearest(cell, x) };
      const whole = within!.element!.getBoundingClientRect();
      // At its very edge one is beside it, and on the base of a script not in the script.
      if (within!.type === 'script' ? x < near.box.left - 1 : x - whole.left < 2 || whole.right - x < 2) return { cell, index: cell.atoms.indexOf(within!) + (within!.type !== 'script' && whole.right - x < 2 ? 1 : 0) };
      cell = near.part;
    }
  }
  private pressed(event: PointerEvent) {
    if (event.button) return;
    event.preventDefault();
    if (this.pending !== null) this.finish();
    const place = this.placeAt(event.clientX, event.clientY);
    this.focus();
    this.wish = null;
    if (event.detail === 2) { this.select(place.cell, 0, place.cell.atoms.length); return; }
    if (event.detail > 2) { this.select(this.root, 0, this.root.atoms.length); return; }
    this.go(place.cell, place.index, event.shiftKey);
    this.setPointerCapture(event.pointerId);
    const move = (now: PointerEvent) => { const to = this.placeAt(now.clientX, now.clientY); if (to.cell !== this.cell || to.index !== this.index) this.go(to.cell, to.index, true); };
    const stop = () => { this.removeEventListener('pointermove', move); this.removeEventListener('pointerup', stop); this.removeEventListener('pointercancel', stop); };
    this.addEventListener('pointermove', move);
    this.addEventListener('pointerup', stop);
    this.addEventListener('pointercancel', stop);
  }

  // --- Drawing ---
  redraw() {
    if (!this.built) return;
    for (const atom of this.everyAtom()) { atom.element = null; for (const cell of atom.cells) cell.element = null; }
    draw(this.math, this.root, this.macros);
    if (this.isConnected && !this.hasCursor) { drawnAnew?.unobserve(this); drawnAnew?.observe(this); }
    // The command being typed, where the cursor is.
    if (this.pending !== null) {
      const text = document.createElementNS('http://www.w3.org/1998/Math/MathML', 'mtext');
      text.setAttribute('class', 'pending');
      text.textContent = this.pending;
      const { cell, to } = this.range();
      const before = cell.atoms[to - 1]?.element;
      if (before?.parentElement === cell.element) before!.after(text); else if (to || !cell.element) (before ?? this.math).after(text); else cell.element.querySelector(':scope > .base')!.after(text);
    }
    this.refresh();
  }
  /** The cursor, the selection, and the frames of the parts the cursor is in. */
  refresh() {
    if (!this.built) return;
    if (this.hasCursor) fitBrackets(this.math)();
    else {
      // Nothing to measure: in a document with thousands of formulas that would lay it all out for each of them.
      this.caret.hidden = this.chosen.hidden = true;
      this.marks.replaceChildren();
      return;
    }
    const origin = this.getBoundingClientRect();
    const { scale } = this;
    const border = this.clientLeft;
    const put = (element: HTMLElement, { left, top, width, height }: { left: number; top: number; width: number; height: number }, gap = 0) => {
      element.style.cssText = `left:${(left - origin.left) / scale - border - gap}px;top:${(top - origin.top) / scale - border - gap}px;width:${width / scale + gap * 2}px;height:${height / scale + gap * 2}px`;
    };
    const pending = this.math.querySelector('.pending')?.getBoundingClientRect();
    const box = this.caretBox();
    this.caret.hidden = !box || (this.selected && !pending);
    if (box) {
      if (pending) box.x = pending.right;
      put(this.caret, box);
      // The text area goes along, for the window of input methods.
      this.typed.style.cssText = this.caret.style.cssText.replace(/width:[^;]*;/, 'width:1px;');
      this.caret.getAnimations().forEach((animation) => { animation.currentTime = 0; });
    }
    const { cell, from, to } = this.range();
    this.chosen.hidden = from === to;
    if (!this.chosen.hidden) {
      const boxes = isWords(cell) ? [cell.element!.getBoundingClientRect()] : cell.atoms.slice(from, to).flatMap(({ element }) => element?.getBoundingClientRect() ?? []).filter(({ height }) => height);
      const [one, two] = [this.xAt(cell, from), this.xAt(cell, to)];
      const line = box ?? origin;
      const top = Math.min(...boxes.map(({ top }) => top), cell === this.cell ? line.top : Infinity);
      const bottom = Math.max(...boxes.map(({ bottom }) => bottom), cell === this.cell ? line.bottom : -Infinity);
      put(this.chosen, { left: Math.min(one, two), top, width: Math.abs(two - one), height: bottom - top });
    }
    const frames: HTMLElement[] = [];
    if (this.pending === null) for (let at = this.cell; at.parent; at = at.parent.cell!) {
      if (!at.element) continue;
      const own = at.element.getBoundingClientRect();
      const frame = document.createElement('span');
      frame.className = frames.length ? 'outer' : 'here';
      // Each level a little further out, so that marks of nested parts do not fall on each other.
      const wide = Math.max(own.width, 8 * scale);
      put(frame, { left: own.left - (wide - own.width) / 2, top: own.top, width: wide, height: Math.max(own.height, 8 * scale) }, frames.length ? 3 + frames.length * 2 : 2);
      frames.push(frame);
    }
    this.marks.replaceChildren(...frames);
  }

  // --- Changing ---
  removeSelection(): Atom[] {
    const { cell, from, to } = this.range();
    this.anchor = null;
    this.cell = cell;
    this.index = from;
    return cell.splice(from, to - from);
  }
  /** Puts atoms where the cursor is, in place of the selection or an empty part. */
  put(atoms: Atom[]) {
    if (this.selected) this.removeSelection();
    const { cell } = this;
    if (cell.atoms[this.index]?.type === 'slot') cell.splice(this.index, 1);
    else if (cell.atoms[this.index - 1]?.type === 'slot') cell.splice(--this.index, 1);
    cell.splice(this.index, 0, atoms);
    this.index += atoms.length;
  }
  /** LaTeX with #0 for what is selected (or an empty part), #? for an empty part. */
  insert(template: string, after = false) {
    if (isWords(this.cell)) this.out();
    this.edit(() => this.fill(template, undefined, after), true);
  }
  /** The same as part of a change. `given` is used as if it were selected. */
  fill(template: string, given?: string, after = false) {
    const had = given ?? (this.selected && /#0/.test(template) ? write(this.removeSelection()) : '');
    // Words are not a formula: they start with nothing.
    const latex = template.replace(/#0/, () => had || '\\placeholder{}').replace(/#[0?]/g, '\\placeholder{}').replace(/(\\(?:text[a-z]*|[mh]box)\{)\\placeholder\{\}\}/g, '$1}');
    const { atoms } = parse(latex, this.macros);
    this.put(atoms);
    const first = after ? null : this.emptyIn(atoms);
    if (first) [this.cell, this.index] = [first.cell, first.index];
  }
  /** The first part to be filled, in what was just put in. */
  private emptyIn(atoms: Atom[]): Place | null {
    for (const atom of atoms) {
      if (atom.type === 'slot') return { cell: atom.cell!, index: atom.cell!.atoms.indexOf(atom) };
      for (const cell of atom.cells) {
        if (!cell.atoms.length && !cell.blank && atom.type !== 'group') return { cell, index: 0 };
        const inner = this.emptyIn(cell.atoms);
        if (inner) return inner;
      }
    }
    return null;
  }
  /** To the next empty part after the cursor. */
  nextEmpty(): boolean {
    for (let { cell, index } = this as Place; ;) {
      const found = this.emptyIn(cell.atoms.slice(index));
      if (found && !(found.cell === this.cell && found.index === this.index)) { this.go(found.cell, found.index); return true; }
      if (!cell.parent) return false;
      const atom = cell.parent;
      for (const part of atom.cells.slice(atom.cells.indexOf(cell) + 1)) {
        if (!part.atoms.length && !part.blank) { this.go(part, 0); return true; }
        const inner = this.emptyIn(part.atoms);
        if (inner) { this.go(inner.cell, inner.index); return true; }
      }
      index = atom.cell!.atoms.indexOf(atom) + 1;
      cell = atom.cell!;
    }
  }

  /** Selects what a / or a power typed now would belong to. */
  private chooseOperand() {
    const { cell, index } = this;
    let from = index;
    const belongs = (atom?: Atom) => !!atom && !this.ends.has(atom) && (atom.type === 'script' || atom.type === 'text' || atom.type === 'group' || atom.type === 'delim' || atom.type === 'macro' || atom.type === 'array'
      || (atom.type === 'command' && atom.kind === 'ord') || (atom.type === 'sym' && (atom.kind === 'ord' || atom.latex === '!')));
    while (belongs(cell.atoms[from - 1])) from--;
    // An operator with its limits stays outside.
    while (from < index && cell.atoms[from]!.type === 'script') from++;
    if (from < index) this.anchor = { cell, index: from };
  }
  fraction() {
    const before = this.selected;
    this.edit(() => {
      if (!before) this.chooseOperand();
      let top = this.selected ? this.removeSelection() : [];
      // (a+b)/c needs no brackets any more.
      if (top.length === 1 && top[0]!.type === 'delim' && top[0]!.left === '(' && top[0]!.right === ')') top = top[0]!.cells[0]!.atoms.splice(0);
      const cells = [new Cell(top), new Cell()] as const;
      this.put([new Atom('command', '\\frac', [...cells])]);
      [this.cell, this.index] = [top.length ? cells[1] : cells[0], 0];
    }, true);
  }
  /** Up to the power or down to the index of what is before the cursor. */
  toScript(upper: boolean) {
    if (isWords(this.cell)) this.out();
    if (this.selected) { const { cell, to } = this.range(); this.go(cell, to); }
    const beside = [this.cell.atoms[this.index - 1], this.cell.atoms[this.index]].find((atom) => atom?.type === 'script');
    const there = beside && scriptPart(beside, upper);
    if (there) { this.go(there, there.atoms.length); return; }
    this.edit(() => {
      let part: Cell;
      if (beside) part = addScript(beside, upper);
      else { part = new Cell(); const { cell, index } = this; cell.splice(index, 0, [script(upper ? null : part, upper ? part : null)]); }
      [this.cell, this.index] = [part, 0];
    }, true);
  }

  // --- Typing ---
  type(text: string) { for (const character of text) this.key(character); }
  private key(character: string) {
    if (isWords(this.cell)) {
      const { parent } = this.cell;
      if (parent!.auto && !HEBREW.test(character) && !/[\s"'\-\u05BE]/.test(character)) {
        while (this.cell.atoms.at(-1)?.text === ' ') this.cell.splice(-1, 1);
        this.out();
      } else { this.edit(() => this.put([letter(character)])); return; }
    }
    if (this.pending !== null) {
      if (/[A-Za-z]/.test(character) && /^\\[A-Za-z]*$/.test(this.pending)) { this.pending += character; this.redraw(); this.moved(); return; }
      if (this.pending === '\\') {
        this.pending = null;
        if (character === '\\') { if (this.arrayHere()) this.addRow(); else this.redraw(); return; }
        if (/[{}|%#&_$]/.test(character)) { this.edit(() => this.put([sign(`\\${character}`)])); return; }
        if (/[,;:! ]/.test(character)) { this.edit(() => this.put(parse(`\\${character}`).atoms)); return; }
        this.redraw();
      } else {
        // \left( is typed as (.
        if (/^\\(left|right)$/.test(this.pending)) { this.pending = null; this.redraw(); } else this.finish();
        if (character === ' ') return;
        if (character === '{' && !this.cell.atoms.length && this.cell.parent) { this.cell.braced = true; return; }
        if (character === '\\') { this.key(character); return; }
        if (isWords(this.cell)) { this.key(character); return; }
      }
    }
    switch (character) {
      case '\\': this.pending = '\\'; this.redraw(); this.moved(); return;
      case ' ': this.blankKey(); return;
      case '^': case '_': this.toScript(character === '^'); return;
      case '/': this.fraction(); return;
      case '(': case '[': this.open(character); return;
      case '{':
        if (!this.cell.atoms.length && this.cell.parent && !this.selected && this.cell.parent.type !== 'delim' && this.cell.parent.type !== 'array') this.cell.braced = true; else this.open('\\{');
        return;
      case ')': case ']': this.closed(character); return;
      case '}': {
        if (this.cell.braced) { this.cell.braced = false; if (!this.toPart(1, true)) this.out(); } else this.closed('\\}');
        return;
      }
      case '&': if (this.arrayHere()) this.nextColumn(); return;
      case '~': this.edit(() => this.put([sign('\\sim')])); this.signs(); return;
      case '%': case '#': case '$': this.edit(() => this.put([sign(`\\${character}`)])); return;
    }
    if (HEBREW.test(character)) {
      const words = new Atom('text', '\\text', [new Cell([letter(character)])]);
      words.auto = true;
      this.edit(() => { this.put([words]); [this.cell, this.index] = [words.cells[0]!, 1]; }, true);
      return;
    }
    const over = this.selected && /[A-Za-z]/.test(character) ? { range: this.range(), before: this.value, path: this.path() } : null;
    const latex = over ? this.getValue(over.range) : '';
    this.edit(() => this.put([fromCharacter(character)]), !!over);
    if (over && latex) this.held = { latex, cell: over.range.cell, start: over.range.from, before: over.before, path: over.path };
    this.signs();
  }
  /** -> becomes an arrow, and so on. */
  private signs() {
    const { cell, index } = this;
    for (const [typed, latex] of SIGNS) {
      const there = cell.atoms.slice(Math.max(0, index - typed.length), index);
      if (there.length !== typed.length || there.some((atom, i) => atom.latex !== typed[i] || atom.type !== 'sym')) continue;
      this.convert(() => { cell.splice(index - typed.length, typed.length); this.index -= typed.length; this.put([sign(latex)]); }, false);
      return;
    }
  }
  /** Space: out of the part, as in LyX. Between letters it only ends a word. */
  private blankKey() {
    const before = this.cell.atoms[this.index - 1];
    if (before) this.ends.add(before);
    if (this.selected) this.go(this.range().cell, this.range().to);
    if (this.cell.parent && !(this.cell.parent.type === 'delim' && this.cell.parent.ghost)) this.out(); else this.moved();
  }
  private open(bracket: string) {
    this.edit(() => {
      const inner = new Cell(this.selected ? this.removeSelection() : []);
      const atom = new Atom('delim', '', [inner]);
      atom.left = bracket;
      atom.right = CLOSING[bracket]!;
      atom.ghost = !inner.atoms.length;
      this.put([atom]);
      if (atom.ghost) [this.cell, this.index] = [inner, 0];
    }, true);
  }
  private closed(bracket: string) {
    // The bracket still open around the cursor.
    for (let { cell } = this; cell.parent; cell = cell.parent.cell!) {
      const { parent } = cell;
      if (parent.type !== 'delim') continue;
      const complete = !parent.ghost && parent.right === bracket && cell === this.cell && this.index === cell.atoms.length;
      if (!parent.ghost && !complete) break;
      this.edit(() => {
        // Typed further left than what is inside: the rest goes out.
        const rest = cell === this.cell ? cell.splice(this.index, cell.atoms.length) : [];
        parent.right = bracket;
        parent.ghost = false;
        this.cell = parent.cell!;
        this.index = this.cell.atoms.indexOf(parent) + 1;
        this.cell.splice(this.index, 0, rest);
      });
      return;
    }
    // One that was left open further back takes in what is between.
    const { cell, index } = this;
    const from = cell.atoms.slice(0, index).findLastIndex((atom) => atom.type === 'delim' && atom.ghost);
    if (from >= 0) {
      this.edit(() => {
        const atom = cell.atoms[from]!;
        const between = cell.splice(from + 1, index - from - 1);
        atom.cells[0]!.splice(atom.cells[0]!.atoms.length, 0, between);
        atom.right = bracket;
        atom.ghost = false;
        this.index = from + 1;
      }, true);
    } else this.edit(() => this.put([sign(bracket)]));
  }

  // --- Deleting ---
  backspace() {
    if (this.pending !== null) {
      this.pending = this.pending.length > 1 ? this.pending.slice(0, -1) : null;
      this.redraw();
      this.moved();
      return;
    }
    if (this.selected) { this.edit(() => this.removeSelection(), true); return; }
    const { cell, index } = this;
    if (!index) { if (cell.parent) this.dissolve(cell); return; }
    const before = cell.atoms[index - 1]!;
    if (before.type === 'raw' && /^\\[A-Za-z]+$/.test(before.latex)) {
      this.edit(() => { cell.splice(index - 1, 1); this.index--; });
      this.pending = before.latex.slice(0, -1);
      this.redraw();
      this.moved();
    } else if (!parts(before).length || isEmpty(before) || (isFont(before) && before.cells[0]!.atoms.length === 1)) this.edit(() => { cell.splice(index - 1, 1); this.index--; });
    else if (before.type === 'script' || before.type === 'text' || isFont(before)) {
      const last = parts(before).at(-1)!;
      this.go(last, last.atoms.length);
      if (last.atoms.length) this.backspace();
    } else this.select(cell, index - 1, index); // seen first, gone the second time
  }
  /** Backspace at the start of a part: the structure goes, what is in it stays. */
  private dissolve(cell: Cell) {
    const atom = cell.parent!;
    const row = atom.cell!;
    const at = row.atoms.indexOf(atom);
    const all = parts(atom);
    if (isEmpty(atom)) { this.edit(() => { row.splice(at, 1); [this.cell, this.index] = [row, at]; }, true); return; }
    if (atom.type === 'script') {
      this.edit(() => { const inner = cell.splice(0, cell.atoms.length); removeScript(atom, cell); row.splice(at + (atom.cells.length ? 1 : 0), atom.cells.length ? 0 : 1, inner); [this.cell, this.index] = [row, at + (atom.cells.length ? 1 : 0)]; }, true);
    } else if (all.indexOf(cell) > 0) this.toPart(-1, true);
    else if (atom.type === 'array' || atom.type === 'macro') this.out(true);
    else if (atom.type === 'text' && !atom.auto) this.out(true);
    else this.edit(() => { const inner = atom.cells.flatMap((part) => part.splice(0, part.atoms.length)); row.splice(at, 1, inner); [this.cell, this.index] = [row, at]; }, true);
  }
  delete() {
    if (this.pending !== null) this.finish();
    if (this.selected) { this.edit(() => this.removeSelection(), true); return; }
    const { cell, index } = this;
    const next = cell.atoms[index];
    if (!next) { if (cell.parent && isEmpty(cell.parent)) this.dissolve(cell); else if (cell.parent && !this.toPart(1)) this.out(); return; }
    if (!parts(next).length || isEmpty(next) || (isFont(next) && next.cells[0]!.atoms.length === 1)) this.edit(() => cell.splice(index, 1)); else this.select(cell, index, index + 1);
  }
  /** Deletes as far as a movement goes. */
  deleteTo(move: () => void) { if (!this.selected) move(); if (this.selected) this.edit(() => this.removeSelection(), true); }

  // --- Rows and columns ---
  /** The array around the cursor, and the cell of it the cursor is in. */
  arrayHere(): { atom: Atom; at: number } | null {
    for (let { cell } = this; cell.parent; cell = cell.parent.cell!) if (cell.parent.type === 'array') return { atom: cell.parent, at: cell.parent.cells.indexOf(cell) };
    return null;
  }
  private newCells(atom: Atom, count: number) { return Array.from({ length: count }, () => { const cell = new Cell(); cell.blank = !/matrix$|^cases$/.test(atom.latex); return cell; }); }
  addRow() {
    const here = this.arrayHere();
    if (!here) return;
    const { atom, at } = here;
    this.edit(() => {
      const row = Math.floor(at / atom.columns) + 1;
      atom.setCells([...atom.cells.slice(0, row * atom.columns), ...this.newCells(atom, atom.columns), ...atom.cells.slice(row * atom.columns)]);
      atom.before.splice(row, 0, '');
      atom.after.splice(row, 0, '');
      [this.cell, this.index, this.anchor] = [atom.cells[row * atom.columns]!, 0, null];
    }, true);
  }
  addColumn() {
    const here = this.arrayHere();
    if (!here || here.atom.latex === 'substack') return;
    const { atom, at } = here;
    this.edit(() => {
      const { columns, rows } = atom;
      const column = at % columns + 1;
      atom.setCells(Array.from({ length: rows }, (_, row) => [...atom.cells.slice(row * columns, row * columns + column), ...this.newCells(atom, 1), ...atom.cells.slice(row * columns + column, (row + 1) * columns)]).flat());
      atom.columns++;
      if (atom.latex === 'array') atom.spec += 'c'; else if (/^alignat|^alignedat/.test(atom.latex)) atom.spec = String(Math.ceil(atom.columns / 2));
      if (/^gather/.test(atom.latex)) atom.latex = atom.latex.replace('gathered', 'aligned').replace('gather', 'align');
      [this.cell, this.index, this.anchor] = [atom.cells[Math.floor(at / columns) * atom.columns + column]!, 0, null];
    }, true);
  }
  private nextColumn() { const { atom, at } = this.arrayHere()!; if ((at + 1) % atom.columns) this.go(atom.cells[at + 1]!, 0); else this.addColumn(); }
  removeRow() { this.shrink(false); }
  removeColumn() { this.shrink(true); }
  private shrink(column: boolean) {
    const here = this.arrayHere();
    if (!here) return;
    const { atom, at } = here;
    const { columns, rows } = atom;
    this.edit(() => {
      if ((column ? columns : rows) === 1) { const row = atom.cell!; const place = row.atoms.indexOf(atom); row.splice(place, 1); [this.cell, this.index] = [row, place]; return; }
      const [r, c] = [Math.floor(at / columns), at % columns];
      atom.setCells(atom.cells.filter((_, i) => (column ? i % columns !== c : Math.floor(i / columns) !== r)));
      if (column) { atom.columns--; if (atom.latex === 'array') { let seen = 0; atom.spec = atom.spec.replace(/[lcr]/g, (one) => (seen++ === c ? '' : one)); } } else { atom.before.splice(r, 1); atom.after.splice(r, 1); }
      const next = Math.min(r, atom.rows - 1) * atom.columns + Math.min(c, atom.columns - 1);
      [this.cell, this.index] = [atom.cells[next]!, 0];
    }, true);
  }

  /** Gives what is selected a colour ('' for none) or makes it bold. */
  dress(command: string) {
    if (!this.selected) return;
    this.edit(() => {
      const atoms = this.removeSelection();
      const start = this.index;
      const plain = atoms.length === 1 && atoms[0]!.type === 'command' && atoms[0]!.latex === '\\textcolor' ? atoms[0]!.cells[0]!.atoms.splice(0) : atoms;
      const dressed = command ? parse(command.replace('#0', () => write(plain)), this.macros).atoms : plain;
      this.put(dressed);
      this.anchor = { cell: this.cell, index: start };
    }, true);
  }

  // --- The clipboard: LaTeX ---
  private copy(event: ClipboardEvent) {
    event.preventDefault();
    const range = this.range();
    if (range.to > range.from) event.clipboardData?.setData('text/plain', isWords(range.cell) ? range.cell.atoms.slice(range.from, range.to).map(({ text }) => text).join('') : this.getValue(range));
  }
  paste(text: string) {
    if (!text) return;
    if (isWords(this.cell)) { this.edit(() => this.put([...text.replace(/\s+/g, ' ')].map(letter)), true); return; }
    const latex = text.trim().replace(/^(\$\$?)([\s\S]*)\1$/, '$2').replace(/^\\[([]([\s\S]*)\\[)\]]$/, '$1');
    this.edit(() => this.put(clone(parse(latex, this.macros).atoms, this.macros)), true);
  }
}
