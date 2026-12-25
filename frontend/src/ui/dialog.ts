import type { Field } from '../core/feature.ts';
import { h } from './dom.ts';
import { createControl, type FieldValue } from './form.ts';

/** Shows a modal; resolves with what `close` was given, or null if dismissed. */
export function openDialog<T>(title: string, build: (close: (result: T | null) => void) => HTMLElement[], className = ''): Promise<T | null> {
  return new Promise((resolve) => {
    const close = (result: T | null) => { answer = result; dialog.close(); };
    let answer: T | null = null;
    const dialog = h('dialog', { class: className, onclose: () => { dialog.remove(); resolve(answer); } });
    dialog.append(
      h('header', {}, h('h2', {}, title), h('button', { type: 'button', class: 'icon', title: 'Close', onclick: () => close(null) }, '✕')),
      ...build(close),
    );
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function buttons(close: () => void, accept: string): HTMLElement {
  return h('footer', {}, h('button', { type: 'button', onclick: close }, 'Cancel'), h('button', { type: 'submit', class: 'primary' }, accept));
}

export function promptForm(title: string, groups: readonly Field[] | Record<string, readonly Field[]>, values: Record<string, any>, accept = 'OK') {
  const result = { ...values };
  const section = (fields: readonly Field[]) => fields.map((field) =>
    createControl(field, result[field.key] ?? field.default, (value: FieldValue) => { result[field.key] = value; }).element);
  return openDialog<Record<string, any>>(title, (close) => [
    h('form', { onsubmit: (event: Event) => { event.preventDefault(); close(result); } },
      h('div', { class: 'form' }, ...(Array.isArray(groups) ? section(groups)
        : Object.entries(groups).map(([name, fields]) => h('fieldset', {}, h('legend', {}, name), ...section(fields))))),
      buttons(() => close(null), accept)),
  ]);
}

/** Lets the user pick one row; resolves with its index. */
export function chooseFrom(title: string, items: { text: string; hint?: string }[], empty: string): Promise<number | null> {
  return openDialog<number>(title, (close) => [
    items.length
      ? h('ul', { class: 'choices' }, ...items.map(({ text, hint }, i) =>
        h('li', {}, h('button', { type: 'button', dir: 'auto', onclick: () => close(i) }, text, hint ? h('small', {}, hint) : null))))
      : h('p', {}, empty),
  ]);
}

export function confirmDialog(title: string, message: string, accept: string): Promise<true | null> {
  return openDialog<true>(title, (close) => [
    h('form', { onsubmit: (event: Event) => { event.preventDefault(); close(true); } }, h('p', {}, message), buttons(() => close(null), accept)),
  ]);
}

export function toast(message: string, kind: 'info' | 'error' = 'info') {
  const element = h('div', { class: `toast ${kind}`, role: 'status' }, message);
  document.body.append(element);
  setTimeout(() => element.remove(), kind === 'error' ? 8000 : 2500);
}
