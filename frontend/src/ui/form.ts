// Builds a form control from a Field description.
import type { Field } from '../core/feature.ts';
import { h } from './dom.ts';

export type FieldValue = string | number | boolean;
export interface Control { element: HTMLElement; input: HTMLElement; set(value: FieldValue): void }

export function createControl(field: Field, initial: FieldValue, onChange: (value: FieldValue) => void): Control {
  const label = (...children: (HTMLElement | string)[]) => h('label', { class: `field field-${field.type}` }, h('span', {}, field.label), ...children);

  if (field.type === 'toggle') {
    const input = h('input', { type: 'checkbox', onchange: () => onChange(input.checked) });
    const set = (value: FieldValue) => { input.checked = !!value; };
    set(initial);
    return { element: label(input), input, set };
  }
  if (field.type === 'select') {
    const input = h('select', { onchange: () => onChange(input.value) }, ...(field.options ?? []).map(([value, text]) => h('option', { value }, text)));
    const set = (value: FieldValue) => { input.value = String(value); };
    set(initial);
    return { element: label(input), input, set };
  }
  if (field.type === 'color') {
    const input = h('input', { type: 'color', oninput: () => { clear.hidden = false; input.classList.remove('empty'); onChange(input.value); } });
    const clear = h('button', { type: 'button', class: 'clear', title: 'No colour', onclick: () => { set(''); onChange(''); } }, '✕');
    const set = (value: FieldValue) => {
      input.value = value ? String(value) : '#ffffff';
      input.classList.toggle('empty', !value);
      clear.hidden = !value;
    };
    set(initial);
    return { element: label(h('span', { class: 'color' }, input, clear)), input, set };
  }
  if (field.type === 'textarea') {
    const input = h('textarea', { rows: 8, placeholder: field.key.endsWith('reamble') ? '\\newcommand{\\RR}{\\mathbb{R}}\n\\usepackage{…}' : undefined, dir: 'auto', spellcheck: 'false', oninput: () => onChange(input.value) });
    const set = (value: FieldValue) => { input.value = String(value ?? ''); };
    set(initial);
    return { element: label(input), input, set };
  }
  const numeric = field.type === 'number';
  const input = h('input', {
    type: field.type, dir: numeric ? 'ltr' : 'auto', min: field.min, max: field.max, step: field.step,
    oninput: () => {
      if (!numeric) return onChange(input.value);
      const value = input.valueAsNumber;
      if (Number.isFinite(value)) onChange(Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, value)));
    },
  });
  const set = (value: FieldValue) => { input.value = String(value ?? ''); };
  set(initial);
  return { element: label(input), input, set };
}
