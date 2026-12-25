// The live grid for choosing the size of a table or matrix.
import { openDialog } from './dialog.ts';
import { h } from './dom.ts';

const SIZE = 10;
export interface GridSize { rows: number; columns: number; option: string }

export function pickGridSize(title: string, options: readonly (readonly [value: string, label: string])[] = []): Promise<GridSize | null> {
  return openDialog<GridSize>(title, (close) => {
    let option = options[0]?.[0] ?? '';
    const caption = h('p', { class: 'grid-caption' }, 'Move over the grid, then click');
    const cells = Array.from({ length: SIZE * SIZE }, (_, i) => {
      const rows = Math.floor(i / SIZE) + 1;
      const columns = (i % SIZE) + 1;
      const show = () => {
        caption.textContent = `${rows} × ${columns}`;
        cells.forEach((cell, j) => cell.classList.toggle('on', Math.floor(j / SIZE) < rows && j % SIZE < columns));
      };
      return h('button', { type: 'button', 'aria-label': `${rows} by ${columns}`, onpointerenter: show, onfocus: show, onclick: () => close({ rows, columns, option }) });
    });
    const choices = options.map(([value, label], i) => h('label', {},
      h('input', { type: 'radio', name: 'option', checked: i === 0, onchange: () => { option = value; } }), label));
    return [
      choices.length ? h('div', { class: 'grid-options' }, ...choices) : h('span'),
      h('div', { class: 'grid', dir: 'ltr' }, ...cells), caption,
    ];
  });
}
