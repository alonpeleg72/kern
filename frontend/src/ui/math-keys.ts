// Keys inside formulas that work as in LyX: Space or Enter finishes a typed \command and goes into its
// first empty part, and Alt+M followed by a letter inserts a structure. The \ can be left out: a whole word that is
// the name of something becomes it when Tab is pressed, and only then: it could also be letters multiplied.
import { fullPreamble } from '../core/defaults.ts';
import { normalizeLatex } from '../core/latex.ts';
import { expandMacros, parseMacros } from '../core/macros.ts';
import { drawMath } from '../core/mathjax.ts';
import { state } from '../core/state.ts';
import { commandParts, meaningOf, type Meaning } from '../core/words.ts';
import { insertTemplate } from '../core/lyx-insert.ts';
import type { MathField } from '../math/field.ts';
import { COMMAND_NAMES, FONTS, TEXTS } from '../math/model.ts';
import { picture } from '../math/render.ts';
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

/** What is typed next is in this font, until Space. Answers whether there is such a font. */
export function startFont(field: MathField, name: string): boolean {
  if (!Object.hasOwn(FONTS, name) && !TEXTS.has(name)) return false;
  field.insert(`\\${name}{#0}`);
  return true;
}

/** What a finished \command puts into the formula; null if there is no such command. */
function templateOf(command: string, preamble: string): string | null {
  const name = command.slice(1);
  if (Object.hasOwn(FONTS, name) || TEXTS.has(name)) return `${command}{#0}`;
  return isKnown(command, preamble) ? insertTemplate(command, preamble, (one) => partsOf(one, preamble)) : null;
}
const templateFor = (meaning: Meaning) => ('font' in meaning ? `\\${meaning.font}{#0}` : meaning.template);

/** Returns a handler of keydown events; it answers whether it dealt with the key. */
export function createMathKeys(field: MathField) {
  let chord: '' | 'structure' | 'greek' = '';
  const preamble = () => fullPreamble(state.settings);

  /** Commands that begin like the one being typed, the likeliest first. */
  function completions(): string[] {
    const typed = field.pending?.slice(1) ?? '';
    if (!typed) return [];
    const names = new Set([...parseMacros(preamble()).keys(), ...COMMAND_NAMES].filter((name) => name.startsWith(typed)));
    if (isKnown(`\\${typed}`, preamble())) names.add(typed);
    return [...names].sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).slice(0, 5).map((name) => `\\${name}`);
  }

  function finish(command = field.pending ?? '') {
    field.pending = null;
    if (command.length < 2) { field.redraw(); return; }
    const template = templateOf(command, preamble());
    if (template === null) field.insert(command, true); // shown in red, and not lost
    else if (field.selected && /#[0?]/.test(template)) field.convert(() => field.fill(template.includes('#0') ? template : template.replace('#?', '#0')), false);
    else field.insert(template);
  }
  field.finish = finish;

  // --- Words without a backslash ---
  /** The letters just before the cursor. */
  function wordHere(): string | null {
    if (field.mode !== 'math' || field.inFont || field.selected) return null;
    const { atoms } = field.cell;
    let text = '';
    for (let at = field.index - 1; at >= 0; at--) {
      const atom = atoms[at]!;
      if (field.ends.has(atom) || atom.type !== 'sym' || !/^[A-Za-z.]$/.test(atom.latex)) break;
      text = atom.latex + text;
    }
    text = text.replace(/^\.+/, '');
    return text.length > 1 ? text : null;
  }
  /** The word before the cursor and what it means; with what it was typed over, if anything. */
  function meaningHere() {
    const word = wordHere();
    if (!word || field.letters.has(field.cell.atoms[field.index - 1]!)) return null;
    const meaning = meaningOf(word, preamble());
    const { held } = field;
    return meaning && { word, template: templateFor(meaning), held: held && held.cell === field.cell && held.start === field.index - word.length ? held : null };
  }
  /** Answers whether there was a word to convert. */
  function convertWord(): boolean {
    const found = meaningHere();
    if (!found) return false;
    const { word, template } = found;
    const held = /#[0?]/.test(template) ? found.held : null;
    const change = () => {
      field.cell.splice(field.index -= word.length, word.length);
      field.fill(held && !template.includes('#0') ? template.replace('#?', '#0') : template, held?.latex);
    };
    if (held) field.convert(change, false, held.before, held.path); else field.convert(change, true);
    field.held = null;
    return true;
  }

  function tab(back: boolean) {
    if (back) { if (!field.toPart(-1) && !field.out(true)) field.go(field.root, 0); return true; }
    if (convertWord()) return true;
    if (field.toPart(1, true) || field.nextEmpty() || field.out()) return true;
    // A name typed wrong should not end the formula.
    if (field.atEnd && !wordHere()) return false;
    field.go(field.root, field.root.atoms.length);
    return true;
  }

  /** What the word being typed would become, beside it; or the commands that begin so. */
  const hint = h('span', { class: 'math-hint', 'aria-hidden': 'true', hidden: true });
  const look = (template: string, given = '') => {
    const latex = template.replace('#0', () => given || (/\\math|\\bold|\\text/.test(template) ? 'ABC' : '\\placeholder{}')).replace(/#[0?]/g, '\\placeholder{}');
    const own = picture(latex, preamble());
    if (own) return own;
    try {
      const { svg, height } = drawMath(normalizeLatex(expandMacros(latex, parseMacros(preamble()))), false, state.settings.hebrewFont);
      return h('img', { alt: '', src: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, style: `height:${height}em` });
    } catch { return null; }
  };
  function showHint() {
    hint.hidden = true;
    const box = field.hasCursor ? field.caretBox() : null;
    if (!box) return;
    if (field.pending !== null) {
      const names = completions();
      if (!names.length) return;
      hint.replaceChildren(...names.map((name, i) => h('span', { class: i ? 'choice' : 'choice first' }, look(templateOf(name, preamble()) ?? name), h('code', {}, name), !i && h('kbd', {}, 'Tab'))));
    } else {
      const found = meaningHere();
      const drawn = found && look(found.template, found.held?.latex);
      if (!drawn) return;
      hint.replaceChildren(drawn, h('kbd', {}, 'Tab'));
    }
    if (hint.parentElement !== field.parentElement) field.parentElement!.append(hint);
    const around = field.parentElement!.getBoundingClientRect();
    const scale = around.width / field.parentElement!.offsetWidth || 1;
    const left = (box.right - around.left) / scale;
    hint.style.left = `${left}px`;
    hint.hidden = false;
    // Not beyond the edge of the paper.
    const over = hint.getBoundingClientRect().right - (field.closest('.paper')?.getBoundingClientRect().right ?? Infinity) + 8;
    if (over > 0) hint.style.left = `${left - over / scale}px`;
  }
  field.addEventListener('cursor', showHint);
  field.addEventListener('focusout', () => { hint.hidden = true; });

  const mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

  return (event: KeyboardEvent): boolean => {
    const { key, shiftKey } = event;
    if (event.isComposing || /^(Shift|Alt|Control|Meta|AltGraph)$/.test(key)) return false;
    if (chord) {
      const now = chord;
      chord = '';
      if (now === 'greek') {
        const letter = /^Key(.)$/.exec(event.code)?.[1]?.toLowerCase() ?? '';
        const name = GREEK[letter];
        if (name) field.insert(`\\${shiftKey && CAPITALS.includes(letter) ? name[0]!.toUpperCase() + name.slice(1) : name}`);
      } else if (event.code === 'KeyG') chord = 'greek';
      else if (CHORDS[event.code]) field.insert(CHORDS[event.code]![1]);
      return true;
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyM') { if (field.pending !== null) finish(); chord = 'structure'; return true; }

    const command = event.ctrlKey || event.metaKey;
    if (command && !event.altKey && event.code === 'KeyZ') {
      if (field.pending !== null) { field.pending = null; field.redraw(); } else if (shiftKey) field.history('redo'); else if (!field.takeBack()) field.history('undo');
      return true;
    }
    if (command && !event.altKey && event.code === 'KeyY') { field.history('redo'); return true; }

    const back = key === 'ArrowLeft' || key === 'Backspace' || key === 'Home';
    const byWord = mac ? event.altKey : event.ctrlKey;
    const byLine = mac && event.metaKey;
    switch (key) {
      case 'ArrowLeft': case 'ArrowRight':
        if (byLine) field.toEdge(back, shiftKey); else if (byWord) field.word(back, shiftKey); else field.step(back, shiftKey);
        return true;
      case 'ArrowUp': case 'ArrowDown':
        if (field.pending !== null) finish();
        field.vertical(key === 'ArrowUp', shiftKey);
        return true;
      case 'Home': case 'End': if (field.pending !== null) finish(); field.toEdge(back, shiftKey); return true;
      case 'Backspace': case 'Delete':
        if (field.pending === null && byLine) field.deleteTo(() => field.toEdge(back, true));
        else if (field.pending === null && byWord) field.deleteTo(() => field.word(back, true));
        else if (key === 'Delete') field.delete();
        else if (!field.takeBack()) field.backspace();
        return true;
    }
    if (command || event.altKey) return false;
    if (field.pending !== null) {
      if (key === 'Tab') { const [first] = completions(); finish(first); return true; }
      if (key === 'Enter') { finish(); return true; }
      if (key === 'Escape') { field.pending = null; field.redraw(); hint.hidden = true; return true; }
      return false;
    }
    // Out of the words, but still in the formula.
    if (field.mode === 'text' && (key === 'Enter' || key === 'Escape')) { field.out(); return true; }
    if (key === 'Tab') return tab(shiftKey);
    if (key === 'Enter' && field.arrayHere()) { field.addRow(); return true; }
    return false;
  };
}
