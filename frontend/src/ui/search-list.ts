// A list to type in: the rows that fit are shown, the arrows choose, Enter takes one.
import { openDialog } from './dialog.ts';
import { h } from './dom.ts';

export interface Row { text: string; hint?: string; icon?: string; /** Also found by these words. */ words?: string; level?: number }

const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036F\u0591-\u05C7]/g, '');
/** How well a row fits what was typed, 0 if it does not. All words must be there, in any order. */
export function fits({ text, words = '' }: Row, typed: string): number {
  const wanted = plain(typed).split(/\s+/).filter(Boolean);
  const own = plain(text);
  const all = `${own} ${plain(words)}`;
  let score = 1;
  for (const word of wanted) {
    const at = all.indexOf(word);
    if (at < 0) return 0;
    const begins = at === 0 || /[^\p{L}\p{N}]/u.test(all[at - 1]!);
    score += (begins ? 4 : 0) + (at < own.length ? 2 : 0) + (at === 0 ? 2 : 0);
  }
  return score;
}

const MOST = 200;

/** Resolves with the index of the chosen row, or null. */
export function searchList(title: string, rows: Row[], placeholder: string, options: { empty?: string; /** Keeps the rows in their order. */ ordered?: boolean; at?: number } = {}): Promise<number | null> {
  return openDialog<number>(title, (close) => {
    let shown: number[] = [];
    let now = 0;
    const list = h('ul', { class: 'choices', role: 'listbox', id: 'search-list' });
    const input = h('input', { type: 'search', dir: 'auto', placeholder, 'aria-label': placeholder, role: 'combobox', 'aria-controls': 'search-list', 'aria-expanded': 'true', autofocus: true, oninput: () => draw() });
    const choose = (index: number) => {
      list.children[now]?.querySelector('button')?.classList.remove('active');
      now = index;
      const button = list.children[now]?.querySelector('button');
      button?.classList.add('active');
      button?.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', button?.id ?? '');
    };
    const draw = () => {
      const typed = input.value.trim();
      const scores = rows.map((row) => (typed ? fits(row, typed) : 1));
      shown = rows.map((_, i) => i).filter((i) => scores[i]);
      if (!options.ordered) shown.sort((a, b) => scores[b]! - scores[a]! || a - b);
      list.replaceChildren(...shown.slice(0, MOST).map((i) => {
        const { text, hint, icon, level = 0 } = rows[i]!;
        return h('li', {}, h('button', { type: 'button', role: 'option', id: `row-${i}`, tabindex: -1, style: `padding-inline-start:${8 + level * 16}px`, onclick: () => close(i) },
          icon ? h('span', { class: 'menu-icon', html: icon }) : null, h('span', { dir: 'auto' }, text), hint ? h('kbd', {}, hint) : null));
      }), ...(shown.length ? shown.length > MOST ? [h('li', { class: 'rest' }, `… and ${shown.length - MOST} more`)] : [] : [h('li', { class: 'rest' }, rows.length ? 'Nothing fits' : options.empty ?? 'Nothing here')]));
      choose(typed ? 0 : Math.max(0, shown.indexOf(options.at ?? 0)));
    };
    input.addEventListener('keydown', (event) => {
      const last = Math.min(shown.length, MOST) - 1;
      if (event.key === 'ArrowDown') choose(now >= last ? 0 : now + 1);
      else if (event.key === 'ArrowUp') choose(now <= 0 ? last : now - 1);
      else if (event.key === 'PageDown') choose(Math.min(last, now + 10));
      else if (event.key === 'PageUp') choose(Math.max(0, now - 10));
      else if (event.key === 'Enter') { if (shown[now] !== undefined) close(shown[now]!); }
      else if (event.key === 'Escape') close(null); // at once; by itself it would only empty the field
      else return;
      event.preventDefault();
    });
    draw();
    requestAnimationFrame(() => choose(now)); // on screen only now
    return [input, list];
  }, 'search-list');
}
