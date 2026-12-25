// Keys inside formulas that work as in LyX: Space or Enter finishes a typed \command and goes into its
// first empty part, and Alt+M followed by a letter inserts a structure.
import type { MathfieldElement } from 'mathlive';
import { fullPreamble } from '../core/defaults.ts';
import { expandMacros, parseMacros } from '../core/macros.ts';
import { drawMath } from '../core/mathjax.ts';
import { state } from '../core/state.ts';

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

/** How many parts a command needs: 1 for \sqrt, 2 for \frac, 0 for \alpha. */
export function partsOf(command: string, preamble = ''): number {
  const macros = parseMacros(preamble);
  const own = macros.get(command.slice(1)) ?? macros.get(command);
  if (own) return own.args - (own.optional === null ? 0 : 1);
  for (let parts = 0; parts <= 3; parts++) {
    try {
      drawMath(expandMacros(command + '{a}'.repeat(parts), macros), true, '');
      return parts;
    } catch { /* needs more, or is unknown */ }
  }
  return 0;
}

/** Letters typed after these are in that style, until Space or an arrow. */
const FONTS: Record<string, Record<string, string>> = {
  mathbb: { variant: 'double-struck' }, mathcal: { variant: 'calligraphic' }, mathscr: { variant: 'script' }, mathfrak: { variant: 'fraktur' },
  mathsf: { variant: 'sans-serif' }, mathtt: { variant: 'monospace' }, mathrm: { variantStyle: 'up' }, mathbf: { variantStyle: 'bold' }, mathit: { variantStyle: 'italic' },
  text: {}, textrm: {}, textnormal: {}, mbox: {}, hbox: {}, textbf: { fontSeries: 'b' }, textit: { fontShape: 'it' }, textsf: { fontFamily: 'sans-serif' }, texttt: { fontFamily: 'monospace' },
};

interface Internals { model: { atoms: LatexAtom[] }; defaultStyle: object; styleBias: string }
interface LatexAtom { type: string; value?: string; isSuggestion?: boolean }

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

  const typedCommand = () => internals().model.atoms.filter(({ type, isSuggestion }) => type === 'latex' && !isSuggestion).map(({ value }) => value).join('');

  function finishCommand(): boolean {
    const typed = typedCommand();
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
    // A new \ ends the command before it.
    if (field.mode === 'latex' && event.key === '\\' && /^\\[a-zA-Z]+$/.test(typedCommand())) { finishCommand(); return false; }
    if (field.mode === 'latex' && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key === ' ' || event.key === 'Enter')) return finishCommand();
    return false;
  };
}
