type Props = Record<string, unknown>;
type Child = globalThis.Node | string | null | undefined | false;

/** h('button', { class: 'x', onclick: f }, 'text') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value as EventListener);
    else if (key === 'html') element.innerHTML = value as string; // only for icons in our own code
    else if (key === 'value') (element as HTMLInputElement).value = String(value);
    else element.setAttribute(key, value === true ? '' : String(value));
  }
  element.append(...children.filter((child): child is globalThis.Node | string => !!child));
  return element;
}

/** Keeps focus (and so the selection) in the editor when a button is pressed. */
export const keepFocus = (event: Event) => event.preventDefault();

const KEYS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
export function shortcutText(shortcut?: string): string {
  const mac = /Mac/.test(navigator.platform);
  return (shortcut ?? '').split('-').map((key) => ({ Mod: mac ? '⌘' : 'Ctrl', Alt: mac ? '⌥' : 'Alt' })[key] ?? KEYS[key] ?? (key.length === 1 ? key.toUpperCase() : key)).join('+');
}
