// Buttons shown while a formula is being edited.
import type { MathfieldElement } from 'mathlive';
import { h, keepFocus } from './dom.ts';
import { pickGridSize } from './grid-picker.ts';

let active: MathfieldElement | null = null;
const listeners = new Set<(field: MathfieldElement | null) => void>();

export const activeField = () => active;

/** Pass `leaving` when a field loses focus, so that it cannot clear its successor. */
export function setActiveField(field: MathfieldElement | null, leaving?: MathfieldElement) {
  if (!field && active !== leaving) return;
  active = field;
  listeners.forEach((listener) => listener(active));
}

const DELIMITERS = [['pmatrix', '( )'], ['bmatrix', '[ ]'], ['vmatrix', '| |'], ['Vmatrix', '‖ ‖'], ['Bmatrix', '{ }'], ['matrix', 'none']] as const;
const TEXT = '\\text{#0}';
const slot = '\\placeholder{}';

/** [button, tooltip, LaTeX]. #@ is the selection or the item before the cursor, #? an empty slot. */
const TEMPLATES: [string, string, string][] = [
  ['a⁄b', 'Fraction  /', '\\frac{#@}{#?}'], ['x²', 'Power  ^', '#@^{#?}'], ['x₂', 'Index  _', '#@_{#?}'],
  ['√', 'Root  \\sqrt', '\\sqrt{#0}'], ['ⁿ√', 'n-th root', '\\sqrt[#?]{#0}'],
  ['∑', 'Sum  \\sum', '\\sum_{#?}^{#?}'], ['∏', 'Product  \\prod', '\\prod_{#?}^{#?}'], ['∫', 'Integral  \\int', '\\int_{#?}^{#?}#?\\,\\mathrm{d}x'],
  ['lim', 'Limit  \\lim', '\\lim_{#?\\to\\infty}'], ['|x|', 'Absolute value', '\\left|#0\\right|'], ['‖x‖', 'Norm', '\\left\\Vert#0\\right\\Vert'],
  ['{ ⋮', 'Cases', `\\begin{cases}${slot} & ${slot}\\\\ ${slot} & ${slot}\\end{cases}`],
  ['= ⋮', 'Aligned equations', `\\begin{aligned}${slot} &= ${slot}\\\\ &= ${slot}\\end{aligned}`],
  ['x̄', 'Overline', '\\overline{#0}'], ['vec', 'Vector', '\\vec{#0}'], ['x̂', 'Hat', '\\hat{#0}'], ['⏟', 'Brace below', '\\underbrace{#0}_{#?}'],
  ['Text', 'Words inside a formula  \\text', TEXT],
];
const TABLE_COMMANDS = [['+row', 'Add row', 'addRowAfter'], ['+col', 'Add column', 'addColumnAfter'], ['−row', 'Delete row', 'removeRow'], ['−col', 'Delete column', 'removeColumn']] as const;

async function insertMatrix() {
  const field = active;
  if (!field) return;
  const size = await pickGridSize('Matrix size', DELIMITERS);
  field.focus();
  if (!size) return;
  const row = Array(size.columns).fill(slot).join(' & ');
  field.insert(`\\begin{${size.option}}${Array(size.rows).fill(row).join('\\\\ ')}\\end{${size.option}}`, { focus: true, selectionMode: 'placeholder' });
}

export function createMathBar(): HTMLElement {
  const button = (icon: string, title: string, run: () => void) => h('button', { type: 'button', title, onpointerdown: keepFocus, onmousedown: keepFocus, onclick: run }, icon);
  const bar = h('div', { class: 'math-bar', hidden: true },
    ...TEMPLATES.map(([icon, title, latex]) => button(icon, title, () => {
      if (latex === TEXT && active?.selectionIsCollapsed) active.executeCommand(['switchMode', 'text']);
      else active?.insert(latex, { focus: true, selectionMode: 'placeholder' });
    })),
    button('▦ Matrix', 'Matrix…', () => void insertMatrix()),
    ...TABLE_COMMANDS.map(([icon, title, command]) => button(icon, title, () => active?.executeCommand(command))),
    h('small', {}, 'Type a name, e.g. sqrt or alpha, then Tab. Space leaves this part, Enter the formula.'));
  listeners.add((field) => { bar.hidden = !field; });
  return bar;
}
