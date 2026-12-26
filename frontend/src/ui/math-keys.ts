// Keys inside formulas that work as in LyX: Space or Enter finishes a typed \command and goes into its
// first empty part, and Alt+M followed by a letter inserts a structure. The \ can be left out: a whole word that is
// the name of something becomes it when Tab is pressed, and only then: it could also be letters multiplied.
import type { MathfieldElement } from 'mathlive';
import { fullPreamble } from '../core/defaults.ts';
import { normalizeLatex } from '../core/latex.ts';
import { expandMacros, parseMacros } from '../core/macros.ts';
import { drawMath } from '../core/mathjax.ts';
import { state } from '../core/state.ts';
import { commandParts, meaningOf, type Meaning } from '../core/words.ts';
import { insertTemplate } from '../core/lyx-insert.ts';
import { h } from './dom.ts';

/** #0 is what is selected, or an empty part; #? an empty part. By place on the keyboard, for Hebrew layouts. */
export const CHORDS: Record<string, [string, string]> = {
  KeyF: ['Fraction', '\\frac{#0}{#?}'], KeyS: ['Square root', '\\sqrt{#0}'], KeyR: ['n-th root', '\\sqrt[#?]{#0}'],
  KeyU: ['Sum', '\\sum_{#?}^{#?}'], KeyI: ['Integral', '\\int_{#?}^{#?}'], KeyP: ['Partial derivative sign', '\\partial'], Digit8: ['Infinity', '\\infty'],
  KeyH: ['Hat', '\\hat{#0}'], KeyV: ['Vector', '\\vec{#0}'], Minus: ['Overline', '\\overline{#0}'], KeyX: ['Times', '\\times'],
};
const GREEK: Record<string, string> = {
  a: 'alpha', b: 'beta', c: 'chi', d: 'delta', e: 'epsilon', f: 'phi', g: 'gamma', h: 'eta', i: 'iota', k: 'kappa', l: 'lambda', m: 'mu', n: 'nu',
  o: 'omega', p: 'pi', q: 'vartheta', r: 'rho', s: 'sigma', t: 'tau', u: 'upsilon', x: 'xi', y: 'theta', z: 'zeta',
};
const CAPITALS = 'dfglopsuxy';

export const partsOf = (command: string, preamble = ''): number => commandParts(command, preamble) ?? 0;
/** Whether formulas can use a command: the user's own, or one LaTeX has. */
export const isKnown = (command: string, preamble: string): boolean => commandParts(command, preamble) !== null;

/** Letters typed after these are in that style, until Space or an arrow. */
const FONTS: Record<string, Record<string, string>> = {
  mathbb: { variant: 'double-struck' }, mathcal: { variant: 'calligraphic' }, mathscr: { variant: 'script' }, mathfrak: { variant: 'fraktur' },
  mathsf: { variant: 'sans-serif' }, mathtt: { variant: 'monospace' }, mathrm: { variantStyle: 'up' }, mathbf: { variantStyle: 'bold' }, mathit: { variantStyle: 'italic' }, boldsymbol: { variantStyle: 'bold' }, bm: { variantStyle: 'bold' },
  text: {}, textrm: {}, textnormal: {}, mbox: {}, hbox: {}, textbf: { fontSeries: 'b' }, textit: { fontShape: 'it' }, textsf: { fontFamily: 'sans-serif' }, texttt: { fontFamily: 'monospace' },
};

interface Internals { model: { root: { verbatimLatex?: string }; atoms: LatexAtom[]; position: number }; defaultStyle: object; styleBias: string }
interface LatexAtom { type: string; value?: string; isSuggestion?: boolean; style?: object; parent?: LatexAtom; rightDelim?: string; parentBranch?: unknown }

const fonts = new WeakMap<MathfieldElement, (style: object) => void>();
/** What is typed next is in this font; '' for no special one. Answers whether there is such a font. */
export function startFont(field: MathfieldElement, name: string): boolean {
  if (name && !FONTS[name]) return false;
  fonts.get(field)?.(FONTS[name] ?? {});
  return true;
}

/** Returns a handler of keydown events; it answers whether it dealt with the key. */
export function createMathKeys(field: MathfieldElement) {
  const internals = () => (field as unknown as { _mathfield: Internals })._mathfield;
  let styled = false;
  let chord: '' | 'structure' | 'greek' = '';
  const insert = (latex: string) => field.insert(latex, { format: 'latex', focus: true, selectionMode: 'placeholder' });

  function setStyle(style: object) {
    internals().defaultStyle = style;
    internals().styleBias = 'none';
    styled = Object.keys(style).length > 0;
  }

  fonts.set(field, setStyle);
  // The first letter of a formula is remembered as it was typed, without its font, and saved so. Forget that.
  field.addEventListener('input', () => {
    if (styled) internals().model.root.verbatimLatex = undefined;
  }, { capture: true });

  const typedCommand = () => internals().model.atoms.filter(({ type, isSuggestion }) => type === 'latex' && !isSuggestion).map(({ value }) => value).join('');

  // --- A name typed over a selection is put around it, as in LyX ---
  /** What was selected when the name was begun, and where the name begins. */
  let held: { latex: string; start: number; before: string; at: number } | null = null;

  /** Before a key does what it does. */
  function hold(event: KeyboardEvent) {
    if (/^(Shift|CapsLock)$/.test(event.key)) return;
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (plain && field.mode === 'math' && !field.selectionIsCollapsed && /^[A-Za-z\\]$/.test(event.key)) {
      const latex = field.getValue(field.selection, 'latex');
      const places = field.selection.ranges.flat();
      held = /^\s*(\\placeholder\{\}\s*)?$/.test(latex) ? null : { latex, start: Math.min(...places), before: field.value, at: Math.max(...places) };
      // The editor does not begin a command while something is selected.
      if (event.key === '\\') { field.executeCommand('deleteBackward'); if (held) held.start = field.position; }
      return;
    }
    if (!held || field.mode === 'latex') return;
    // Still at the name? Correcting it is fine.
    const goesOn = plain && (/^[A-Za-z.]$/.test(event.key) || event.key === 'Tab' || (event.key === 'Backspace' && field.position > held.start + 1));
    if (!goesOn) held = null;
  }

  /** The template with what was selected in its first part. */
  const around = (template: string, latex: string) => template.replace(template.includes('#0') ? '#0' : '#?', () => latex);

  function wrap(template: string) {
    const { latex, before, at } = held!;
    held = null;
    insert(around(template, latex));
    last = { value: field.value, position: field.position, before, at };
  }

  function finishCommand(typed = typedCommand()): boolean {
    if (held) {
      const name = typed.slice(1);
      const preamble = fullPreamble(state.settings);
      const template = FONTS[name] ? `${typed}{#0}` : /^[A-Za-z]+$/.test(name) && isKnown(typed, preamble) ? insertTemplate(typed, preamble, (one) => partsOf(one, preamble)) : '';
      if (/#[0?]/.test(template)) {
        field.executeCommand(['complete', 'reject']);
        wrap(template);
        return true;
      }
      held = null;
    }
    const style = FONTS[typed.slice(1)];
    if (style) {
      field.executeCommand(['complete', 'reject']);
      if (/^\\(text|mbox|hbox)/.test(typed)) field.executeCommand(['switchMode', 'text']);
      setStyle(style);
      return true;
    }
    const parts = /^\\[a-zA-Z]+$/.test(typed) ? partsOf(typed, fullPreamble(state.settings)) : 0;
    if (parts) {
      field.executeCommand(['complete', 'reject']);
      insert(typed + '{#?}'.repeat(parts));
    } else field.executeCommand(['complete', 'accept']);
    return true;
  }

  // --- Words without a backslash ---
  /** Behind these a new word begins, though the letters touch: a Space was typed there. */
  const ends = new WeakSet<LatexAtom>();
  /** Words the user took back stay letters. By their last letter. */
  const letters = new WeakSet<LatexAtom>();
  /** The last word that became something, to take it back. */
  let last: { value: string; position: number; before: string; at: number; word?: boolean } | null = null;

  /** Whether a letter was given a font; the editor marks ordinary ones "normal". */
  const inFont = ({ style }: LatexAtom) => Object.entries(style ?? {}).some(([key, value]) => /^variant/.test(key) && value && value !== 'normal');

  /** The letters just before the cursor. */
  function wordHere(): string | null {
    if (field.mode !== 'math' || styled || !field.selectionIsCollapsed) return null;
    const { atoms, position } = internals().model;
    const here = atoms[position];
    let text = '';
    let start = position;
    for (let atom = here; atom && atom.type !== 'first' && atom.parent === here!.parent && atom.parentBranch === here!.parentBranch; atom = atoms[--start]) {
      if (ends.has(atom) || !/^[A-Za-z.]$/.test(atom.value ?? '') || inFont(atom)) break;
      text = atom.value + text;
    }
    text = text.replace(/^\.+/, '');
    return text.length > 1 ? text : null;
  }

  /** The word before the cursor and what it means. */
  function meaningHere(): { word: string; meaning: Meaning } | null {
    const word = wordHere();
    const { atoms, position } = internals().model;
    if (!word || letters.has(atoms[position]!)) return null;
    if (held && position - word.length !== held.start) held = null;
    const meaning = meaningOf(word, fullPreamble(state.settings));
    return meaning && { word, meaning };
  }

  /** Answers whether there was a word to convert. */
  function convertWord(): boolean {
    const found = meaningHere();
    if (!found) return false;
    const before = field.value;
    const at = field.position;
    for (let i = 0; i < found.word.length; i++) field.executeCommand('deleteBackward');
    if (held) {
      const template = 'font' in found.meaning ? `\\${found.meaning.font}{#0}` : found.meaning.template;
      if (/#[0?]/.test(template)) { wrap(template); return true; }
      held = null;
    }
    if ('font' in found.meaning) startFont(field, found.meaning.font);
    else insert(found.meaning.template);
    last = { value: field.value, position: field.position, before, at, word: true };
    return true;
  }

  function takeBack(): boolean {
    const undo = last;
    last = null;
    if (!undo || field.value !== undo.value || field.position !== undo.position) return false;
    setStyle({});
    field.setValue(undo.before);
    field.position = undo.at;
    const atom = internals().model.atoms[undo.at];
    // What was selected is whole again; otherwise the letters stay letters.
    if (atom && undo.word) letters.add(atom);
    field.dispatchEvent(new Event('input'));
    return true;
  }

  /** Before a key does what it does. Answers whether that was all. */
  function wordKey(event: KeyboardEvent): boolean {
    if (field.mode !== 'math' || event.isComposing) return false;
    if (event.key === 'Backspace') return takeBack();
    // Without a word to convert, Tab goes to the next part. A name typed wrong should not end the formula, though.
    if (event.key === 'Tab' && !event.shiftKey) {
      return convertWord() || (field.position === field.lastOffset && internals().model.atoms[field.position]?.parent?.type === 'root' && !!wordHere());
    }
    if (event.key === ' ') {
      // Behind a space a new word begins. Inside brackets still to be closed by typing, that is all it does.
      const here = internals().model.atoms[field.position];
      if (here && here.type !== 'first') ends.add(here);
      return here?.parent?.rightDelim === '?';
    }
    return false;
  }

  /** What the word being typed would become, beside it. */
  const hint = h('span', { class: 'math-hint', 'aria-hidden': 'true', hidden: true });
  const showHint = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    const found = field.isConnected && field.hasFocus() ? meaningHere() : null;
    const place = found && field.getElementInfo(field.position)?.bounds;
    hint.hidden = !place;
    if (!found || !place) return;
    if (hint.parentElement !== field.parentElement) field.parentElement!.append(hint);
    const shown = 'font' in found.meaning ? `\\${found.meaning.font}{${held ? '#0' : 'ABC'}}` : found.meaning.template;
    const latex = (held ? around(shown, held.latex) : shown).replace(/#[0?]/g, '{\\square}');
    try {
      const { svg, height } = drawMath(normalizeLatex(expandMacros(latex, parseMacros(fullPreamble(state.settings)))), false, state.settings.hebrewFont);
      hint.replaceChildren(h('img', { alt: '', src: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, style: `height:${height}em` }), h('kbd', {}, 'Tab'));
      const box = field.parentElement!.getBoundingClientRect();
      const scale = box.width / field.parentElement!.offsetWidth || 1;
      hint.style.left = `${(place.right - box.left) / scale}px`;
    } catch { hint.hidden = true; }
  }));
  for (const event of ['input', 'selection-change', 'focusout', 'mode-change']) field.addEventListener(event, showHint);
  // Only signs are still converted while typing, such as -> and <=.
  field.addEventListener('mount', () => {
    field.inlineShortcuts = Object.fromEntries(Object.entries(field.inlineShortcuts).filter(([name]) => !/[A-Za-z]/.test(name)));
  }, { once: true });

  return (event: KeyboardEvent): boolean => {
    if (/^(Shift|Alt|Control|Meta|AltGraph)$/.test(event.key)) return false;
    if (chord) {
      const now = chord;
      chord = '';
      if (now === 'greek') {
        const letter = /^Key(.)$/.exec(event.code)?.[1]?.toLowerCase() ?? '';
        const name = GREEK[letter];
        if (name) insert(`\\${event.shiftKey && CAPITALS.includes(letter) ? name[0]!.toUpperCase() + name.slice(1) : name}`);
      } else if (event.code === 'KeyG') chord = 'greek';
      else if (CHORDS[event.code]) insert(CHORDS[event.code]![1]);
      return true;
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyM') { chord = 'structure'; return true; }
    // Out of the words, but still in the formula.
    if (field.mode === 'text' && (event.key === 'Enter' || event.key === 'Escape' || (event.key === 'ArrowRight' && !event.shiftKey && field.position === field.lastOffset))) {
      field.executeCommand(['switchMode', 'math']);
      setStyle({});
      return true;
    }
    if (styled && field.mode === 'math' && /^( |Arrow.*|Enter|Escape|Tab)$/.test(event.key)) {
      setStyle({});
      if (event.key === ' ') return true;
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.code === 'KeyZ' && takeBack()) return true;
    if (!event.ctrlKey && !event.metaKey && !event.altKey && wordKey(event)) return true;
    hold(event);
    if (field.mode === 'latex' && held && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Given up: what was selected comes back.
      if (event.key === 'Escape' || (event.key === 'Backspace' && typedCommand().length <= 1)) {
        const { before, at } = held;
        held = null;
        field.executeCommand(['complete', 'reject']);
        field.setValue(before);
        field.position = at;
        field.dispatchEvent(new Event('input'));
        return true;
      }
      if (event.key === 'Tab') {
        const suggested = internals().model.atoms.filter(({ type }) => type === 'latex').map(({ value }) => value).join('');
        return finishCommand(isKnown(typedCommand(), fullPreamble(state.settings)) ? typedCommand() : suggested);
      }
    }
    // A new \ ends the command before it.
    if (field.mode === 'latex' && event.key === '\\' && /^\\[a-zA-Z]+$/.test(typedCommand())) { finishCommand(); return false; }
    if (field.mode === 'latex' && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key === ' ' || event.key === 'Enter')) return finishCommand();
    return false;
  };
}
