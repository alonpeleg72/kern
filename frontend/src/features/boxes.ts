// Text boxes and math boxes: one node with different starting options.
import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { fieldAttributes, type Context, type DocNode, type Feature, type Field } from '../core/feature.ts';
import { args, color, num, plainText } from '../core/typst.ts';

const FIELDS: Field[] = [
  { key: 'title', label: 'Title', type: 'text', default: '' },
  { key: 'fill', label: 'Background', type: 'color', default: '#e8f1ff' },
  { key: 'stroke', label: 'Border', type: 'color', default: '#1c66dc' },
  { key: 'thickness', label: 'Border width (pt)', type: 'number', default: 1, min: 0, max: 10, step: 0.5 },
  { key: 'radius', label: 'Corner radius (pt)', type: 'number', default: 4, min: 0, max: 40 },
  { key: 'inset', label: 'Padding (em)', type: 'number', default: 0.8, min: 0, max: 5, step: 0.1 },
  { key: 'width', label: 'Width', type: 'select', default: '100%', options: [['100%', 'Full'], ['75%', '75%'], ['50%', '50%'], ['auto', 'Fit contents']] },
  { key: 'align', label: 'Contents', type: 'select', default: 'start', options: [['start', 'Start'], ['center', 'Center'], ['end', 'End']] },
  { key: 'breakable', label: 'May split across pages', type: 'toggle', default: true },
];

const Box = Node.create({
  name: 'box', group: 'block', content: 'block+', defining: true,
  addAttributes: () => fieldAttributes(FIELDS),
  parseHTML: () => [{ tag: 'div[data-type="box"]' }],
  renderHTML({ node, HTMLAttributes }) {
    const { title, fill, stroke, thickness, radius, inset, width, align } = node.attrs;
    return ['div', mergeAttributes(HTMLAttributes, {
      'data-type': 'box', class: 'box',
      style: `--box-stroke:${stroke || 'transparent'};background:${fill || 'transparent'};border:${thickness}pt solid ${stroke || 'transparent'};`
        + `border-radius:${radius}pt;padding:${inset}em;width:${width === 'auto' ? 'fit-content' : width};text-align:${align}`,
      ...(title ? { 'data-heading': title } : {}),
    }), 0];
  },
});

const insertBox = (attrs: Record<string, unknown>, content?: object[]) => (editor: Editor) => {
  if (content) editor.chain().focus().insertContent({ type: 'box', attrs, content }).run();
  else editor.chain().focus().wrapIn('box', attrs).run();
};

function writeBox({ attrs = {}, content }: DocNode, ctx: Context): string {
  return `#text-box(${args({
    title: attrs.title ? `[${ctx.rich(attrs.title)}]` : undefined,
    fill: color(attrs.fill),
    'stroke-color': color(attrs.stroke),
    thickness: `${num(attrs.thickness, 1)}pt`,
    radius: `${num(attrs.radius, 4)}pt`,
    inset: `${num(attrs.inset, 0.8)}em`,
    width: /^(\d+%|auto)$/.test(attrs.width) ? attrs.width : '100%',
    align: /^(start|center|end)$/.test(attrs.align) ? attrs.align : 'start',
    breakable: String(attrs.breakable !== false),
  })})[\n${ctx.blocks(content)}\n]`;
}

export const boxes: Feature = {
  name: 'boxes',
  extensions: [Box],
  nodes: {
    box: (node, ctx) => ctx.directed(plainText(node), () => writeBox(node, ctx)),
  },
  config: { box: { title: 'Box', fields: FIELDS } },
  insert: [
    { label: 'Text box', icon: '▭', run: insertBox({}) },
    { label: 'Math box', icon: '⊞', run: insertBox({ width: 'auto', align: 'center', fill: '#fff9db', stroke: '#f08c00' }, [{ type: 'mathBlock' }]) },
  ],
};
