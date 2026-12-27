// Buttons shown while a formula is being edited.
import type { MathField } from '../math/field.ts';
import { h, keepFocus } from './dom.ts';
import { pickGridSize } from './grid-picker.ts';

let active: MathField | null = null;
const listeners = new Set<(field: MathField | null) => void>();

export const activeField = () => active;

/** Pass `leaving` when a field loses focus, so that it cannot clear its successor. */
export function setActiveField(field: MathField | null, leaving?: MathField) {
  if (!field && active !== leaving) return;
  active = field;
  listeners.forEach((listener) => listener(active));
}

const DELIMITERS = [['pmatrix', '( )'], ['bmatrix', '[ ]'], ['vmatrix', '| |'], ['Vmatrix', '‖ ‖'], ['Bmatrix', '{ }'], ['matrix', 'none']] as const;
const slot = '\\placeholder{}';

/** [button, tooltip, LaTeX or what to do]. #0 is the selection, #? an empty part. */
export const TEMPLATES: [string, string, string | ((field: MathField) => void)][] = [
  ['a⁄b', 'Fraction  /', (field) => field.fraction()], ['x²', 'Power  ^', (field) => field.toScript(true)], ['x₂', 'Index  _', (field) => field.toScript(false)],
  ['√', 'Root  \\sqrt', '\\sqrt{#0}'], ['ⁿ√', 'n-th root', '\\sqrt[#?]{#0}'],
  ['∑', 'Sum  \\sum', '\\sum_{#?}^{#?}'], ['∏', 'Product  \\prod', '\\prod_{#?}^{#?}'], ['∫', 'Integral  \\int', '\\int_{#?}^{#?}#?\\,\\mathrm{d}x'],
  ['lim', 'Limit  \\lim', '\\lim_{#?\\to\\infty}'], ['|x|', 'Absolute value', '\\left|#0\\right|'], ['‖x‖', 'Norm', '\\left\\Vert#0\\right\\Vert'],
  ['{ ⋮', 'Cases', `\\begin{cases}${slot} & ${slot}\\\\ ${slot} & ${slot}\\end{cases}`],
  ['= ⋮', 'Aligned equations', `\\begin{aligned}${slot} &= ${slot}\\\\ &= ${slot}\\end{aligned}`],
  ['x̄', 'Overline', '\\overline{#0}'], ['vec', 'Vector', '\\vec{#0}'], ['x̂', 'Hat', '\\hat{#0}'], ['⏟', 'Brace below', '\\underbrace{#0}_{#?}'],
  ['Text', 'Words inside a formula  \\text', '\\text{#0}'],
];
const TABLE_COMMANDS = [['+row', 'Add row', 'addRow'], ['+col', 'Add column', 'addColumn'], ['−row', 'Delete row', 'removeRow'], ['−col', 'Delete column', 'removeColumn']] as const;

async function insertMatrix() {
  const field = active;
  if (!field) return;
  const size = await pickGridSize('Matrix size', DELIMITERS);
  field.focus();
  if (!size) return;
  const row = Array(size.columns).fill(slot).join(' & ');
  field.insert(`\\begin{${size.option}}${Array(size.rows).fill(row).join('\\\\ ')}\\end{${size.option}}`);
}

export function createMathBar(): HTMLElement {
  const button = (icon: string, title: string, run: () => void) => h('button', { type: 'button', title, onpointerdown: keepFocus, onmousedown: keepFocus, onclick: run }, icon);
  const bar = h('div', { class: 'math-bar', hidden: true },
    ...TEMPLATES.map(([icon, title, latex]) => button(icon, title, () => {
      if (!active) return;
      if (active.pending !== null) active.finish();
      if (typeof latex === 'string') active.insert(latex); else latex(active);
    })),
    button('▦ Matrix', 'Matrix…', () => void insertMatrix()),
    ...TABLE_COMMANDS.map(([icon, title, command]) => button(icon, title, () => active?.[command]())),
    h('small', {}, 'Type a name, e.g. sqrt or alpha, then Tab. Space leaves this part, Enter the formula.'));
  listeners.add((field) => { bar.hidden = !field; });
  return bar;
}
