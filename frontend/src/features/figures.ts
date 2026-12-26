// Images, and floats with an editable caption.
import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { LABEL_FIELD, fieldAttributes, type Context, type DocNode, type Feature, type Field } from '../core/feature.ts';
import { args, num, plainText, str } from '../core/typst.ts';
import { pickFile, readAsDataUrl } from '../ui/files.ts';

const IMAGE_FIELDS: Field[] = [
  { key: 'width', label: 'Width (%)', type: 'number', default: 60, min: 5, max: 100, step: 5 },
  { key: 'align', label: 'Position', type: 'select', default: 'center', options: [['start', 'Start'], ['center', 'Center'], ['end', 'End']] },
  { key: 'rotate', label: 'Turn (°)', type: 'number', default: 0, min: -360, max: 360, step: 15 },
  { key: 'alt', label: 'Description', type: 'text', default: '' },
];
const FLOAT_FIELDS: Field[] = [
  { key: 'kind', label: 'Counted as', type: 'select', default: 'image', options: [['image', 'Figure'], ['table', 'Table'], ['raw', 'Listing']] },
  { key: 'placement', label: 'Placement', type: 'select', default: 'none', options: [['none', 'Here'], ['auto', 'Automatic'], ['top', 'Top of page'], ['bottom', 'Bottom of page']] },
  { key: 'columns', label: 'Side by side', type: 'number', default: 1, min: 1, max: 4 },
  { key: 'captionTop', label: 'Caption above', type: 'toggle', default: false },
  LABEL_FIELD,
];
const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/svg+xml,image/webp';

async function insertImages(editor: Editor, files: File[], position?: number) {
  const images = files.filter((file) => IMAGE_ACCEPT.split(',').includes(file.type));
  const nodes = await Promise.all(images.map(async (file) => ({ type: 'image', attrs: { src: await readAsDataUrl(file), alt: '' } })));
  editor.chain().focus().insertContentAt(position ?? editor.state.selection, nodes).run();
}

const Image = Node.create({
  name: 'image', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({
    src: { default: '', parseHTML: (element) => element.getAttribute('src') },
    ...fieldAttributes(IMAGE_FIELDS),
  }),
  // Only embedded images: a web address would work in the editor but not in Typst.
  parseHTML: () => [{ tag: 'img[src^="data:"]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['img', mergeAttributes(HTMLAttributes, {
    style: `width:${node.attrs.width}%;margin-inline:${node.attrs.align === 'start' ? '0 auto' : node.attrs.align === 'end' ? 'auto 0' : 'auto'}${node.attrs.rotate ? `;rotate:${node.attrs.rotate}deg` : ''}`,
  })],
  addProseMirrorPlugins() {
    const { editor } = this;
    const take = (event: Event, files: FileList | undefined, position?: number) => {
      const images = [...(files ?? [])].filter((file) => file.type.startsWith('image/'));
      if (!images.length) return false;
      event.preventDefault();
      void insertImages(editor, images, position);
      return true;
    };
    return [new Plugin({ props: {
      handlePaste: (_, event) => take(event, event.clipboardData?.files),
      handleDrop: (view, event) => take(event, event.dataTransfer?.files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos),
    } })];
  },
});

const Float = Node.create({
  name: 'float', group: 'block', content: 'block+ caption', defining: true, isolating: true,
  addAttributes: () => fieldAttributes(FLOAT_FIELDS),
  parseHTML: () => [{ tag: 'figure' }],
  renderHTML: ({ node, HTMLAttributes }) => ['figure', mergeAttributes(HTMLAttributes, {
    'data-kind-name': node.attrs.kind, style: `--columns:${node.attrs.columns}`,
    class: `float${node.attrs.captionTop ? ' caption-top' : ''}`,
  }), 0],
});

const Caption = Node.create({
  name: 'caption', content: 'inline*', defining: true,
  parseHTML: () => [{ tag: 'figcaption' }],
  renderHTML: () => ['figcaption', 0],
  addKeyboardShortcuts() {
    return {
      // Enter in a caption continues after the float.
      Enter: () => {
        const { $from } = this.editor.state.selection;
        if ($from.parent.type.name !== 'caption') return false;
        const after = $from.after($from.depth - 1);
        return this.editor.chain().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).run();
      },
    };
  },
});

/** While a float is being written. */
const inside = new WeakSet<Context>();

const insertFloat = (kind: string, content: () => object | null) => (editor: Editor) => {
  const body = content() ?? { type: 'paragraph' };
  editor.chain().focus().insertContent({ type: 'float', attrs: { kind, captionTop: kind === 'table' }, content: [body, { type: 'caption' }] }).run();
};

export const figures: Feature = {
  name: 'figures',
  extensions: [Image, Float, Caption],
  nodes: {
    image({ attrs = {} }, ctx) {
      const file = ctx.asset(String(attrs.src ?? ''));
      if (!file) {
        ctx.warn('An image could not be read; use PNG, JPEG, GIF, WebP or SVG');
        return '';
      }
      const position = /^(start|end)$/.test(attrs.align) ? attrs.align : 'center';
      const image = `image(${str(file)}, width: ${num(attrs.width, 60)}%${attrs.alt ? `, alt: ${str(attrs.alt)}` : ''})`;
      return `#align(${position}, ${num(attrs.rotate) ? `rotate(${num(attrs.rotate)}deg, reflow: true, ${image})` : image})`;
    },
    float: (node, ctx) => ctx.directed(plainText(node), () => {
      const { kind, placement, columns, captionTop } = node.attrs ?? {};
      const parts = (node.content ?? []).filter((child) => child.type !== 'caption');
      const caption = node.content?.find((child) => child.type === 'caption');
      const count = Math.max(1, Math.round(num(columns, 1)));
      // Figures within a figure are its (a), (b)...
      const isPart = inside.has(ctx);
      const hasParts = parts.some(({ type }) => type === 'float');
      if (!isPart) inside.add(ctx);
      const body = count > 1
        ? `#grid(columns: (1fr,) * ${count}, gutter: 1em, align: center + horizon,\n${parts.map((part: DocNode) => `[${ctx.blocks([part])}],`).join('\n')}\n)`
        : ctx.blocks(parts);
      const hasCaption = caption && (plainText(caption).trim() || caption.content?.length);
      const figure = `#figure(${args({
        kind: isPart ? '"part"' : /^(table|raw)$/.test(kind) ? kind : 'image',
        ...(isPart ? { supplement: '[]', numbering: '"(a)"' } : {}),
        placement: !isPart && /^(auto|top|bottom)$/.test(placement) ? placement : undefined,
        caption: hasCaption ? `figure.caption(${isPart ? 'separator: [ ], ' : ''}position: ${captionTop ? 'top' : 'bottom'})[${ctx.inline(caption.content)}]` : undefined,
      })})[\n${hasParts && !isPart ? '#counter(figure.where(kind: "part")).update(0)\n' : ''}${body}\n]${ctx.label(node)}`;
      if (!isPart) inside.delete(ctx);
      return figure;
    }),
  },
  config: { image: { title: 'Image', fields: IMAGE_FIELDS }, float: { title: 'Float', fields: FLOAT_FIELDS } },
  insert: [
    { label: 'Image…', icon: '🖼', run: async (editor) => {
      const file = await pickFile(IMAGE_ACCEPT);
      if (file) await insertImages(editor, [file]);
    } },
    { label: 'Figure float', icon: '⧉', run: insertFloat('image', () => null) },
    { label: 'Table float', icon: '⧉', run: insertFloat('table', () => ({
      type: 'table', content: ['tableHeader', 'tableCell'].map((type) => ({
        type: 'tableRow', content: [1, 2, 3].map(() => ({ type, content: [{ type: 'paragraph' }] })),
      })),
    })) },
    { label: 'Listing float', icon: '⧉', run: insertFloat('raw', () => ({ type: 'codeBlock' })) },
  ],
};
