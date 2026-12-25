import { openDialog } from './dialog.ts';
import { h } from './dom.ts';

export interface SymbolGroup { name: string; items: (readonly [symbol: string, name: string, shown?: string])[] }

export function pickSymbol(title: string, groups: SymbolGroup[]): Promise<string | null> {
  return openDialog<string>(title, (close) => {
    const list = h('div', { class: 'symbols' });
    const show = (query: string) => list.replaceChildren(...groups.flatMap(({ name, items }) => {
      const found = items.filter(([, label]) => `${label} ${name}`.toLowerCase().includes(query.toLowerCase()));
      return found.length ? [h('h3', {}, name), h('div', {}, ...found.map(([symbol, label, shown]) =>
        h('button', { type: 'button', title: label, onclick: () => close(symbol) }, shown ?? symbol)))] : [];
    }));
    show('');
    return [h('input', { type: 'search', placeholder: 'Search…', oninput: (event: Event) => show((event.target as HTMLInputElement).value) }), list];
  });
}
