import type { Field } from '../core/feature.ts';
import { h } from './dom.ts';
import { createControl, type Control, type FieldValue } from './form.ts';

/** Shows a modal; resolves with what `close` was given, or null if dismissed. */
export function openDialog<T>(title: string, build: (close: (result: T | null) => void) => HTMLElement[], className = ''): Promise<T | null> {
  return new Promise((resolve) => {
    // Answers at once. The event comes later, when the text has the keyboard again and the next key may be there already.
    const close = (result: T | null) => { answer = result; dialog.close(); dialog.remove(); resolve(result); };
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

export function buttons(close: () => void, accept: string, more: HTMLElement[] = []): HTMLElement {
  return h('footer', {}, ...more, h('span', { class: 'space' }), h('button', { type: 'button', onclick: close }, 'Cancel'), h('button', { type: 'submit', class: 'primary' }, accept));
}

export function promptForm(title: string, groups: readonly Field[] | Record<string, readonly Field[]>, values: Record<string, any>, accept = 'OK',
  /** More buttons, given the values as they are and a way to change them. */
  more: (values: Record<string, any>, set: (changes: Record<string, any>) => void) => HTMLElement[] = () => []) {
  const result = { ...values };
  const controls = new Map<string, Control>();
  const set = (changes: Record<string, any>) => { for (const [key, value] of Object.entries(changes)) { result[key] = value; controls.get(key)?.set(value); } };
  const section = (fields: readonly Field[]) => fields.map((field) => {
    const control = createControl(field, result[field.key] ?? field.default, (value: FieldValue) => { result[field.key] = value; });
    controls.set(field.key, control);
    return control.element;
  });
  return openDialog<Record<string, any>>(title, (close) => [
    h('form', { onsubmit: (event: Event) => { event.preventDefault(); close(result); } },
      h('div', { class: 'form' }, ...(Array.isArray(groups) ? section(groups)
        : Object.entries(groups).map(([name, fields]) => h('fieldset', {}, h('legend', {}, name), ...section(fields))))),
      buttons(() => close(null), accept, more(result, set))),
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

/** What came out differently in a document made by another program. */
export async function showNotices(name: string, notices: string[]): Promise<void> {
  if (!notices.length) { toast('Opened as a new document. Everything has a counterpart here.', 'info', 5000); return; }
  await openDialog(`"${name}" was opened as a new document`, (close) => [
    h('p', {}, 'The original file was not changed. Everything in it is here, but some of it looks different. Notes in yellow do not print.'),
    h('ul', { class: 'notices' }, ...notices.map((notice) => h('li', { dir: 'auto' }, notice))),
    h('footer', {}, h('span', { class: 'space' }), h('button', { type: 'button', class: 'primary', onclick: () => close(null) }, 'OK')),
  ]);
}

export function toast(message: string, kind: 'info' | 'error' = 'info', duration = kind === 'error' ? 8000 : 2500) {
  const element = h('div', { class: `toast ${kind}`, role: 'status' }, message);
  // One at a time, except that errors stay until they have been read.
  document.querySelectorAll('.toast.info').forEach((old) => old.remove());
  document.body.append(element);
  setTimeout(() => element.remove(), duration);
}

/** For what nobody asked about: waits until the notice on screen has been read, and is left out if it is no longer true by then. */
export function toastLater(message: string, isTrue: () => boolean, duration: number) {
  if (!isTrue()) return;
  if (document.querySelector('.toast.info')) setTimeout(() => toastLater(message, isTrue, duration), 200);
  else toast(message, 'info', duration);
}
