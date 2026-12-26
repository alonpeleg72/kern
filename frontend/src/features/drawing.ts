// CeTZ drawings: made by hand in a dialog, from a template, or as CeTZ code.
import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { fieldAttributes, jsonAttribute, type DocNode, type Feature, type Field } from '../core/feature.ts';
import { generate } from '../core/generate.ts';
import { withPictures } from '../core/pictures.ts';
import { shapesToCetz, type Shape } from '../core/shapes.ts';
import { state } from '../core/state.ts';
import { num } from '../core/typst.ts';
import { desktop } from '../ui/desktop.ts';
import { openDrawDialog } from '../ui/draw-dialog.ts';
import { features } from './index.ts';

/** The newest CeTZ that works with the bundled Typst (0.14). Update both together. */
export const CETZ_IMPORT = '#import "@preview/cetz:0.4.2"';

const FIELDS: Field[] = [
  { key: 'scale', label: 'Scale (%)', type: 'number', default: 100, min: 10, max: 400, step: 10 },
  { key: 'align', label: 'Position', type: 'select', default: 'center', options: [['start', 'Start'], ['center', 'Center'], ['end', 'End']] },
];

async function edit(editor: Editor, pos: number | null, attrs: { code: string; shapes: Shape[] | null }) {
  const result = await openDrawDialog(attrs);
  if (!result) return;
  if (pos === null) editor.chain().focus().insertContent({ type: 'drawing', attrs: result }).run();
  else editor.commands.command(({ tr }) => !!tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)?.attrs, ...result }));
}

/** Typesets one drawing alone, for the picture inside the editor and the dialog. */
export async function drawingPicture(attrs: Record<string, unknown>): Promise<{ url: string } | { error: string }> {
  const doc: DocNode = { type: 'doc', content: [
    { type: 'rawTypst', content: [{ type: 'text', text: '#set page(width: auto, height: auto, margin: 4pt, numbering: none)' }] },
    { type: 'drawing', attrs },
  ] };
  const { source, assets } = await withPictures(
    () => generate(doc, { ...state.settings, title: '', author: '', date: '', columns: 1, bibliography: '' }, features), desktop.latex);
  const { pages, diagnostics } = await desktop.compile({ source, assets });
  const svg = pages?.[0]?.svg;
  return svg ? { url: `data:image/svg+xml,${encodeURIComponent(svg)}` } : { error: diagnostics[0]?.message ?? 'Unknown error' };
}

const Drawing = Node.create({
  name: 'drawing', group: 'block', atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ code: jsonAttribute('code', '')!, shapes: jsonAttribute('shapes', null)!, ...fieldAttributes(FIELDS) }),
  parseHTML: () => [{ tag: 'div[data-type="drawing"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'drawing' })],
  addNodeView: () => ({ node: initial, editor, getPos }) => {
    let node = initial;
    let version = 0;
    const dom = document.createElement('div');
    dom.className = 'drawing';
    dom.title = 'Double-click to edit';
    const draw = async () => {
      const mine = ++version;
      const picture = await drawingPicture(node.attrs).catch((error: Error) => ({ error: error.message }));
      if (mine !== version) return;
      if ('url' in picture) {
        const image = document.createElement('img');
        image.src = picture.url;
        dom.replaceChildren(image);
      } else dom.textContent = `Drawing: ${picture.error}`;
    };
    dom.addEventListener('dblclick', () => void edit(editor, getPos() ?? null, node.attrs as { code: string; shapes: Shape[] | null }));
    void draw();
    return {
      dom,
      update(updated) {
        if (updated.type !== node.type) return false;
        node = updated;
        void draw();
        return true;
      },
      ignoreMutation: () => true,
    };
  },
});

export const drawing: Feature = {
  name: 'drawing',
  extensions: [Drawing],
  nodes: {
    drawing({ attrs = {} }, ctx) {
      const code = attrs.shapes ? shapesToCetz(attrs.shapes, ctx.rich) : String(attrs.code ?? '');
      if (!code.trim()) return '';
      ctx.need(CETZ_IMPORT);
      const position = /^(start|end)$/.test(attrs.align) ? attrs.align : 'center';
      return `#align(${position}, cetz.canvas(length: ${num(attrs.scale, 100) / 100}cm, {\nimport cetz.draw: *\n${code}\n}))`;
    },
  },
  config: {
    drawing: {
      title: 'Drawing', fields: FIELDS,
      actions: [{ label: 'Edit drawing…', run: (editor) => {
        const { from } = editor.state.selection;
        const node = editor.state.doc.nodeAt(from);
        if (node?.type.name === 'drawing') void edit(editor, from, node.attrs as { code: string; shapes: Shape[] | null });
      } }],
    },
  },
  insert: [{ label: 'Drawing…', icon: '✎', shortcut: 'Mod-Shift-d', run: (editor) => void edit(editor, null, { code: '', shapes: [] }) }],
};
