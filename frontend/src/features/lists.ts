// Bullet lists and enumerations.
import { OrderedList } from '@tiptap/extension-list';
import { fieldAttributes, type Context, type DocNode, type Feature, type Field } from '../core/feature.ts';
import { args, detectDirection, num, plainText, str } from '../core/typst.ts';

const ENUM_FIELDS: Field[] = [
  { key: 'numbering', label: 'Numbering', type: 'select', default: '1.',
    options: [['1.', '1. 2. 3.'], ['1)', '1) 2) 3)'], ['(a)', '(a) (b) (c)'], ['a.', 'a. b. c.'], ['A.', 'A. B. C.'], ['i.', 'i. ii. iii.'], ['I.', 'I. II. III.'], ['א.', 'א. ב. ג.'], ['(א)', '(א) (ב) (ג)']] },
];
/** The matching CSS list style, for the editor. */
const CSS_STYLE: Record<string, string> = { a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman', א: 'hebrew' };

const Enumeration = OrderedList.extend({
  addAttributes() {
    const { numbering } = fieldAttributes(ENUM_FIELDS);
    return {
      ...this.parent?.(),
      numbering: { ...numbering, renderHTML: (attrs) => ({
        ...numbering!.renderHTML!(attrs),
        style: `list-style-type: ${CSS_STYLE[attrs.numbering.replace(/[().]/g, '')] ?? 'decimal'}`,
      }) },
    };
  },
});

function list(node: DocNode, ctx: Context, open: string): string {
  const dir = detectDirection(plainText(node)) ?? ctx.dir;
  const body = ctx.withDir(dir, () => `${open}${(node.content ?? []).map((item) => `[${listItem(item, ctx)}]`).join('')}`);
  return dir === ctx.dir ? body : `#para(dir: ${dir})[\n${body}\n]`;
}

/** A nested list follows its text without a paragraph break, which keeps lists compact. */
function listItem(item: DocNode, ctx: Context): string {
  return (item.content ?? []).reduce((out, child, i) =>
    out + (i === 0 ? '' : /List$/.test(child.type) ? '\n' : '\n\n') + ctx.blocks([child]), '');
}

export const lists: Feature = {
  name: 'lists',
  extensions: [Enumeration],
  nodes: {
    bulletList: (node, ctx) => list(node, ctx, '#list'),
    orderedList: (node, ctx) => list(node, ctx, `#enum(${args({
      numbering: str(node.attrs?.numbering ?? '1.'),
      start: num(node.attrs?.start, 1) === 1 ? undefined : String(num(node.attrs?.start, 1)),
    })})`),
  },
  config: { orderedList: { title: 'Enumeration', fields: [...ENUM_FIELDS, { key: 'start', label: 'Start at', type: 'number', default: 1, min: 0 }] } },
  toolbar: [
    { label: 'Bullet list', icon: '•≡', shortcut: 'Mod-Shift-8', run: (e) => void e.chain().focus().toggleBulletList().run(), isActive: (e) => e.isActive('bulletList') },
    { label: 'Enumeration', icon: '1≡', shortcut: 'Mod-Shift-7', run: (e) => void e.chain().focus().toggleOrderedList().run(), isActive: (e) => e.isActive('orderedList') },
  ],
};
