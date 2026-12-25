// Quotes, page breaks, manual spacing, and raw Typst for whatever the editor lacks.
import { Node, mergeAttributes } from '@tiptap/core';
import { fieldAttributes, type Feature, type Field } from '../core/feature.ts';
import { args, num } from '../core/typst.ts';

const SPACE_FIELDS: Field[] = [{ key: 'amount', label: 'Height (em)', type: 'number', default: 2, min: -10, max: 60, step: 0.5 }];
const HSPACE_FIELDS: Field[] = [
  { key: 'amount', label: 'Width (em)', type: 'number', default: 2, min: -10, max: 60, step: 0.5 },
  { key: 'stretch', label: 'Fill the line', type: 'toggle', default: false },
];
const QUOTE_FIELDS: Field[] = [{ key: 'attribution', label: 'Attribution', type: 'text', default: '' }];

const Quote = Node.create({
  name: 'quote', group: 'block', content: 'block+', defining: true,
  addAttributes: () => fieldAttributes(QUOTE_FIELDS),
  parseHTML: () => [{ tag: 'blockquote' }],
  renderHTML: ({ node, HTMLAttributes }) =>
    ['blockquote', mergeAttributes(HTMLAttributes, node.attrs.attribution ? { 'data-by': `— ${node.attrs.attribution}` } : {}), 0],
});

const marker = (name: string, fields: Field[], text: (attrs: Record<string, any>) => string, inline = false) => Node.create({
  name, group: inline ? 'inline' : 'block', inline, atom: true, selectable: true,
  addAttributes: () => fieldAttributes(fields),
  parseHTML: () => [{ tag: `[data-type="${name}"]` }],
  renderHTML: ({ node, HTMLAttributes }) =>
    [inline ? 'span' : 'div', mergeAttributes(HTMLAttributes, { 'data-type': name, class: 'marker' }), text(node.attrs)],
});

const RawTypst = Node.create({
  name: 'rawTypst', group: 'block', content: 'text*', marks: '', code: true, defining: true,
  parseHTML: () => [{ tag: 'pre[data-type="rawTypst"]', preserveWhitespace: 'full' }],
  renderHTML: () => ['pre', { 'data-type': 'rawTypst', class: 'raw-typst', dir: 'ltr' }, 0],
});

export const layout: Feature = {
  name: 'layout',
  extensions: [
    Quote, RawTypst,
    marker('pageBreak', [], () => 'Page break'),
    marker('divider', [], () => ''),
    marker('verticalSpace', SPACE_FIELDS, ({ amount }) => `↕ ${amount} em`),
    marker('horizontalSpace', HSPACE_FIELDS, ({ amount, stretch }) => (stretch ? '↔' : `↔ ${amount} em`), true),
  ],
  nodes: {
    quote: (node, ctx) => `#quote(${args({
      block: 'true', attribution: node.attrs?.attribution ? `[${ctx.rich(node.attrs.attribution)}]` : undefined,
    })})[\n${ctx.blocks(node.content)}\n]`,
    pageBreak: () => '#pagebreak(weak: true)',
    divider: () => '#line(length: 100%, stroke: 0.5pt)',
    verticalSpace: (node) => `#v(${num(node.attrs?.amount, 2)}em)`,
    horizontalSpace: (node) => (node.attrs?.stretch ? '#h(1fr)' : `#h(${num(node.attrs?.amount, 2)}em)`),
    rawTypst: (node) => (node.content ?? []).map((child) => child.text).join(''),
  },
  config: {
    quote: { title: 'Quote', fields: QUOTE_FIELDS },
    verticalSpace: { title: 'Vertical space', fields: SPACE_FIELDS },
    horizontalSpace: { title: 'Horizontal space', fields: HSPACE_FIELDS },
  },
  insert: [
    { label: 'Quote', icon: '❝', shortcut: 'Mod-Shift-b', run: (e) => void e.chain().focus().wrapIn('quote').run() },
    { label: 'Page break', icon: '⤓', shortcut: 'Mod-Enter', run: (e) => void e.chain().focus().insertContent({ type: 'pageBreak' }).run() },
    { label: 'Divider', icon: '―', run: (e) => void e.chain().focus().insertContent({ type: 'divider' }).run() },
    { label: 'Vertical space', icon: '↕', run: (e) => void e.chain().focus().insertContent({ type: 'verticalSpace' }).run() },
    { label: 'Horizontal space', icon: '↔', run: (e) => void e.chain().focus().insertContent({ type: 'horizontalSpace' }).run() },
    { label: 'Raw Typst', icon: '#', run: (e) => void e.chain().focus().insertContent({ type: 'rawTypst' }).run() },
  ],
};
