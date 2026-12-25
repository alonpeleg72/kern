// Tables, with a grid to choose the size.
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import type { Editor } from '@tiptap/core';
import { fieldAttributes, type DocNode, type Feature, type Field } from '../core/feature.ts';
import { args, num, plainText } from '../core/typst.ts';
import { pickGridSize } from '../ui/grid-picker.ts';

const FIELDS: Field[] = [
  { key: 'lines', label: 'Lines', type: 'select', default: 'grid', options: [['grid', 'All'], ['book', 'Horizontal only'], ['none', 'None']] },
  { key: 'cellAlign', label: 'Cells', type: 'select', default: 'center', options: [['start', 'Start'], ['center', 'Center'], ['end', 'End']] },
  { key: 'fit', label: 'Fit to contents', type: 'toggle', default: false },
];

const StyledTable = Table.extend({
  addAttributes() { return { ...this.parent?.(), ...fieldAttributes(FIELDS) }; },
});

const command = (label: string, icon: string, name: 'addRowAfter' | 'addColumnAfter' | 'deleteRow' | 'deleteColumn' | 'mergeOrSplit' | 'toggleHeaderRow' | 'deleteTable') => ({
  label, icon, run: (editor: Editor) => void editor.chain().focus()[name]().run(),
});

function columnWidths(rows: DocNode[], fit: boolean): string {
  const widths = (rows[0]?.content ?? []).flatMap(({ attrs }) =>
    Array.from({ length: num(attrs?.colspan, 1) }, (_, i) => attrs?.colwidth?.[i] as number | undefined));
  if (fit || !widths.length) return String(widths.length || 1);
  const known = widths.filter((width): width is number => !!width);
  const average = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  return `(${widths.map((width) => `${+((width ?? average) / average).toFixed(2)}fr`).join(', ')},)`;
}

export const tables: Feature = {
  name: 'tables',
  extensions: [StyledTable.configure({ resizable: true }), TableRow, TableHeader, TableCell],
  nodes: {
    table: (node, ctx) => ctx.directed(plainText(node), () => {
      const rows = node.content ?? [];
      const { lines, cellAlign, fit } = node.attrs ?? {};
      const cell = ({ type, attrs = {}, content }: DocNode) => {
        const body = type === 'tableHeader' ? `#strong[${ctx.blocks(content)}]` : ctx.blocks(content);
        const spans = args({
          colspan: num(attrs.colspan, 1) > 1 ? String(attrs.colspan) : undefined,
          rowspan: num(attrs.rowspan, 1) > 1 ? String(attrs.rowspan) : undefined,
        });
        return spans ? `table.cell(${spans})[${body}]` : `[${body}]`;
      };
      const written = rows.map((row) => (row.content ?? []).map(cell).join(', '));
      // A header repeats on every page, which Typst only allows without row spans leaving it.
      const isHeader = rows[0]?.content?.every(({ type, attrs }) => type === 'tableHeader' && num(attrs?.rowspan, 1) === 1);
      if (isHeader) written[0] = `table.header(${written[0]})`;
      return `#align(center, table(\n  ${args({
        columns: columnWidths(rows, !!fit),
        align: `${/^(start|end)$/.test(cellAlign) ? cellAlign : 'center'} + horizon`,
        stroke: lines === 'none' ? 'none' : lines === 'book' ? '(x: none, y: 0.5pt)' : '0.5pt',
        inset: '0.6em',
      })},\n${written.filter(Boolean).map((row) => `  ${row},`).join('\n')}\n))`;
    }),
  },
  config: {
    table: {
      title: 'Table', fields: FIELDS,
      actions: [
        command('Add row', '+ row', 'addRowAfter'), command('Add column', '+ col', 'addColumnAfter'),
        command('Delete row', '− row', 'deleteRow'), command('Delete column', '− col', 'deleteColumn'),
        command('Merge or split cells', '⇹', 'mergeOrSplit'), command('Toggle header row', 'Header', 'toggleHeaderRow'),
        command('Delete table', '✕', 'deleteTable'),
      ],
    },
  },
  insert: [{
    label: 'Table…', icon: '▦',
    run: async (editor) => {
      const size = await pickGridSize('Table size');
      if (size) editor.chain().focus().insertTable({ rows: size.rows, cols: size.columns, withHeaderRow: true }).run();
    },
  }],
};
