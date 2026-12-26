// Quotes, page breaks, manual spacing, and raw Typst and LaTeX for whatever the editor lacks.
import { Node, mergeAttributes } from '@tiptap/core';
import { fieldAttributes, type Feature, type Field } from '../core/feature.ts';
import { args, num, plainText, str } from '../core/typst.ts';

const SPACE_FIELDS: Field[] = [
  { key: 'amount', label: 'Height (em)', type: 'number', default: 2, min: -10, max: 60, step: 0.5 },
  { key: 'stretch', label: 'Fill the page', type: 'toggle', default: false },
];
const HSPACE_FIELDS: Field[] = [
  { key: 'amount', label: 'Width (em)', type: 'number', default: 2, min: -10, max: 60, step: 0.5 },
  { key: 'stretch', label: 'Fill the line', type: 'toggle', default: false },
];
const LATEX_FIELDS: Field[] = [
  { key: 'scale', label: 'Scale (%)', type: 'number', default: 100, min: 10, max: 400, step: 10 },
  { key: 'align', label: 'Position', type: 'select', default: 'center', options: [['start', 'Start'], ['center', 'Center'], ['end', 'End']] },
  { key: 'alt', label: 'Description', type: 'text', default: '' },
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

const Latex = Node.create({
  name: 'latex', group: 'block', content: 'text*', marks: '', code: true, defining: true,
  addAttributes: () => fieldAttributes(LATEX_FIELDS),
  parseHTML: () => [{ tag: 'pre[data-type="latex"]', preserveWhitespace: 'full' }],
  renderHTML: ({ HTMLAttributes }) => ['pre', mergeAttributes(HTMLAttributes, { 'data-type': 'latex', class: 'latex', dir: 'ltr' }), 0],
});

export const layout: Feature = {
  name: 'layout',
  extensions: [
    Quote, RawTypst, Latex,
    marker('pageBreak', [], () => 'Page break'),
    marker('divider', [], () => ''),
    marker('verticalSpace', SPACE_FIELDS, ({ amount, stretch }) => (stretch ? '↕' : `↕ ${amount} em`)),
    marker('horizontalSpace', HSPACE_FIELDS, ({ amount, stretch }) => (stretch ? '↔' : `↔ ${amount} em`), true),
  ],
  nodes: {
    quote: (node, ctx) => ctx.directed(plainText(node), () => `#quote(${args({
      block: 'true', attribution: node.attrs?.attribution ? `[${ctx.rich(node.attrs.attribution)}]` : undefined,
    })})[\n${ctx.blocks(node.content)}\n]`),
    // Within something, Typst has no page breaks, but a break to the next column does the same.
    pageBreak: (_, ctx) => (ctx.nested ? '#colbreak(weak: true)' : '#pagebreak(weak: true)'),
    divider: () => '#line(length: 100%, stroke: 0.5pt)',
    verticalSpace: (node) => (node.attrs?.stretch ? '#v(1fr)' : `#v(${num(node.attrs?.amount, 2)}em)`),
    horizontalSpace: (node) => (node.attrs?.stretch ? '#h(1fr)' : `#h(${num(node.attrs?.amount, 2)}em)`),
    latex(node, ctx) {
      const code = plainText(node);
      if (!code.trim()) return '';
      const picture = ctx.picture(code);
      if (!picture) return '';
      if ('error' in picture) {
        ctx.warn(`LaTeX: ${picture.error}`);
        return `#text(fill: red)[LaTeX: #${str(picture.error)}]`;
      }
      const { scale, align, alt } = node.attrs ?? {};
      const width = picture.width * num(scale, 100) / 100;
      return `#align(${/^(start|end)$/.test(align) ? align : 'center'}, layout(size => image(${str(picture.file)}, width: calc.min(${width.toFixed(2)}pt, size.width)${alt ? `, alt: ${str(alt)}` : ''})))`;
    },
    rawTypst: (node) => (node.content ?? []).map((child) => child.text).join(''),
  },
  config: {
    quote: { title: 'Quote', fields: QUOTE_FIELDS },
    latex: { title: 'LaTeX', fields: LATEX_FIELDS },
    verticalSpace: { title: 'Vertical space', fields: SPACE_FIELDS },
    horizontalSpace: { title: 'Horizontal space', fields: HSPACE_FIELDS },
  },
  insert: [
    { label: 'Quote', icon: '❝', shortcut: 'Mod-Shift-b', run: (e) => void e.chain().focus().wrapIn('quote').run() },
    { label: 'Page break', icon: '⤓', shortcut: 'Mod-Enter', run: (e) => void e.chain().focus().insertContent({ type: 'pageBreak' }).run() },
    { label: 'Divider', icon: '―', run: (e) => void e.chain().focus().insertContent({ type: 'divider' }).run() },
    { label: 'Vertical space', icon: '↕', run: (e) => void e.chain().focus().insertContent({ type: 'verticalSpace' }).run() },
    { label: 'Horizontal space', icon: '↔', run: (e) => void e.chain().focus().insertContent({ type: 'horizontalSpace' }).run() },
    { label: 'LaTeX (TikZ, any package)', icon: 'TeX', shortcut: 'Mod-Shift-t', run: (e) => void e.chain().focus().insertContent({ type: 'latex' }).run() },
    { label: 'Raw Typst', icon: '#', run: (e) => void e.chain().focus().insertContent({ type: 'rawTypst' }).run() },
  ],
};
