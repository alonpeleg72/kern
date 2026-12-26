// Paragraphs, headings, character styles, colours, direction, alignment, indentation.
import { Extension, Mark } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style';
import StarterKit from '@tiptap/starter-kit';
import type { Editor } from '@tiptap/core';
import type { Node as ProseNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { jsonAttribute, type Context, type DocNode, type Feature, type Field } from '../core/feature.ts';
import { documentLanguage } from '../core/generate.ts';
import { languageOf, nameOf } from '../core/languages.ts';
import { state } from '../core/state.ts';
import { args, color, detectDirection, num, plainText, str } from '../core/typst.ts';
import { shownName } from './environments.ts';

const BLOCKS = ['paragraph', 'heading'];
const MAX_INDENT = 8;

/** Alignment, direction, indentation, line spacing and background of a paragraph. */
const BlockStyle = Extension.create({
  name: 'blockStyle',
  addGlobalAttributes() {
    const styled = (key: string, value: unknown, style: (value: any) => string) => {
      const attribute = jsonAttribute(key, value);
      return { ...attribute, renderHTML: (attrs: Record<string, any>) =>
        (attrs[key] === value ? {} : { ...attribute!.renderHTML!(attrs), style: style(attrs[key]) }) };
    };
    return [{
      types: BLOCKS,
      attributes: {
        dir: {
          default: null,
          parseHTML: (element) => (/^(rtl|ltr)$/.test(element.dir) ? element.dir : null),
          renderHTML: (attrs) => (attrs.dir ? { dir: attrs.dir } : {}),
        },
        align: styled('align', null, (v) => `text-align: ${v}`),
        indent: styled('indent', 0, (v) => `margin-inline-start: ${v * 2}em`),
        spacing: styled('spacing', null, (v) => `line-height: ${v * 1.6}`),
        fill: styled('fill', '', (v) => `background: ${v}`),
      },
    }];
  },
  addProseMirrorPlugins() {
    // Automatic direction, by the same rule the Typst output uses. Text without letters
    // follows its surroundings, which dir="auto" cannot do.
    const directions = new WeakMap<ProseNode, ReturnType<typeof detectDirection>>();
    const directionOf = (node: ProseNode) => {
      if (!directions.has(node)) directions.set(node, detectDirection(node.type.name === 'algorithm' ? node.textContent.replace(/\$[^$]*\$/g, '') : node.textContent));
      return directions.get(node)!;
    };
    // Blocks holding something style.css numbers: see .counted there.
    const holding = new WeakMap<ProseNode, boolean>();
    const holdsNumbered = (block: ProseNode) => {
      if (!holding.has(block)) {
        let holds = false;
        block.descendants(({ type }) => { holds ||= /^(heading|mathBlock|environment|footnote)$/.test(type.name); return !holds; });
        holding.set(block, holds);
      }
      return holding.get(block)!;
    };
    return [new Plugin({ props: { decorations: ({ doc }) => {
      const found: Decoration[] = [];
      doc.forEach((block, pos) => { if (holdsNumbered(block)) found.push(Decoration.node(pos, pos + block.nodeSize, { class: 'counted' })); });
      doc.descendants((node, pos) => {
        if (!/^(paragraph|heading|caption|bulletList|orderedList|environment|box|quote|float|table|algorithm)$/.test(node.type.name)) return;
        const dir = node.attrs.dir ? null : directionOf(node);
        const name = node.type.name === 'environment' ? shownName(node.attrs, node.attrs.called || nameOf(node.attrs.kind, languageOf(node.textContent, languageNow(doc))), state.settings) : null;
        if (dir || name) found.push(Decoration.node(pos, pos + node.nodeSize, { ...(dir ? { dir } : {}), ...name }));
      });
      return DecorationSet.create(doc, found);
    } } })];
  },
  addKeyboardShortcuts() {
    const indent = (step: number) => () => {
      const { $from } = this.editor.state.selection;
      // Lists, tables and code have their own meaning for Tab.
      for (let depth = $from.depth; depth > 0; depth--) {
        if (/^(listItem|tableCell|tableHeader|codeBlock|algorithm)$/.test($from.node(depth).type.name)) return false;
      }
      changeIndent(this.editor, step);
      return true;
    };
    return { Tab: indent(1), 'Shift-Tab': indent(-1) };
  },
});

const known = new WeakMap<object, { given: string; language: string }>();
/** The language of the open document. */
export function languageNow(doc: { toJSON(): unknown }): string {
  const { lang, title } = state.settings;
  const given = `${lang} ${title}`;
  let found = known.get(doc);
  if (found?.given !== given) known.set(doc, found = { given, language: documentLanguage(doc.toJSON() as DocNode, state.settings) });
  return found.language;
}

export function setBlock(editor: Editor, attrs: Record<string, unknown>) {
  const chain = editor.chain().focus();
  for (const type of BLOCKS) chain.updateAttributes(type, attrs);
  chain.run();
}

function changeIndent(editor: Editor, step: number) {
  setBlock(editor, { indent: Math.min(MAX_INDENT, Math.max(0, num(blockAttr(editor, 'indent')) + step)) });
}

export const blockAttr = (editor: Editor, key: string) => editor.state.selection.$from.parent.attrs[key];

/** Writes a paragraph or heading, wrapping it only if it differs from the defaults. */
function styledBlock(node: DocNode, ctx: Context, write: () => string): string {
  const { dir, align, indent, spacing, fill } = node.attrs ?? {};
  const direction = dir ?? detectDirection(plainText(node)) ?? ctx.dir;
  const lang = languageOf(plainText(node), direction === 'rtl' ? 'he' : 'en');
  const options = args({
    dir: direction === ctx.dir ? undefined : direction,
    lang: direction === ctx.dir || /^(he|en)$/.test(lang) ? undefined : str(lang),
    align: align ? (align === 'justify' ? '"justify"' : String(align)) : undefined,
    indent: indent ? String(num(indent)) : undefined,
    spacing: spacing ? String(num(spacing, 1)) : undefined,
    fill: fill ? color(fill) : undefined,
  });
  const body = ctx.withDir(direction, write);
  return options && body.trim() ? `#para(${options})[\n${body}\n]` : body;
}

const NUMBER_FIELD: Field = { key: 'number', label: 'Number', type: 'select', default: 'auto', options: [['auto', 'As in Document'], ['no', 'None'], ['part', 'Part I, II…']] };
const PART: Record<string, string> = { he: 'חלק', ar: 'الجزء', de: 'Teil', fr: 'Partie', es: 'Parte', it: 'Parte', pt: 'Parte', nl: 'Deel', pl: 'Część', cs: 'Část', sk: 'Časť', ru: 'Часть', uk: 'Частина', bg: 'Част', sv: 'Del', da: 'Del', nb: 'Del', fi: 'Osa', hu: 'rész', ro: 'Partea', tr: 'Kısım', el: 'Μέρος', ja: '部', zh: '部分', ko: '부' };
/** How many parts have been written so far. */
const parts = new WeakMap<Context, number>();
const roman = (n: number): string => {
  for (const [value, sign] of [[50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) if (n >= value) return sign + roman(n - value);
  return '';
};

const align = (value: string | null, label: string, icon: string, shortcut: string) => ({
  label, icon, shortcut,
  run: (editor: Editor) => setBlock(editor, { align: value }),
  isActive: (editor: Editor) => (blockAttr(editor, 'align') ?? null) === value,
});

const mark = (name: string, label: string, icon: string, shortcut?: string) => ({
  label, icon, shortcut,
  run: (editor: Editor) => void editor.chain().focus().toggleMark(name).run(),
  isActive: (editor: Editor) => editor.isActive(name),
});

const bars = (...widths: [number, number][]) =>
  `<svg viewBox="0 0 16 16"><path stroke="currentColor" stroke-width="1.5" d="${widths.map(([x, w], i) => `M${x} ${3 + i * 3.3}h${w}`).join('')}"/></svg>`;

export const text: Feature = {
  name: 'text',
  extensions: [
    // Features that need more than the stock version bring their own.
    StarterKit.configure({ codeBlock: false, blockquote: false, orderedList: false, link: false, horizontalRule: false, heading: { levels: [1, 2, 3, 4, 5, 6] } }),
    TextStyle, Color, FontFamily, FontSize,
    Highlight.configure({ multicolor: true }), Subscript, Superscript, BlockStyle,
    Mark.create({ name: 'smallCaps', parseHTML: () => [{ tag: 'span.small-caps' }], renderHTML: () => ['span', { class: 'small-caps' }, 0] }),
  ],
  nodes: {
    paragraph: (node, ctx) => styledBlock(node, ctx, () => ctx.inline(node.content)),
    heading: (node, ctx) => styledBlock(node, ctx, () => {
      const { level = 1, number } = node.attrs ?? {};
      const body = ctx.inline(node.content);
      if (number === 'part') {
        const count = (parts.get(ctx) ?? 0) + 1;
        parts.set(ctx, count);
        return `#part-heading([${PART[languageOf(plainText(node), ctx.lang)] ?? 'Part'} ${roman(count)}], [${body}])${ctx.label(node)}`;
      }
      return number === 'no' ? `#heading(level: ${level}, numbering: none)[${body}]${ctx.label(node)}` : `${'='.repeat(level)} ${body}${ctx.label(node)}`;
    }),
    hardBreak: () => '#linebreak()',
  },
  marks: {
    bold: (body) => `#strong[${body}]`,
    italic: (body) => `#emph[${body}]`,
    underline: (body) => `#underline[${body}]`,
    strike: (body) => `#strike[${body}]`,
    subscript: (body) => `#sub[${body}]`,
    superscript: (body) => `#super[${body}]`,
    smallCaps: (body) => `#smallcaps[${body}]`,
    code: (body) => `#raw(${str(body)})`,
    highlight: (body, attrs) => `#highlight(fill: ${color(attrs.color ?? '#fff3a3')})[${body}]`,
    textStyle: (body, attrs, ctx) => {
      const fill = color(attrs.color);
      const options = args({
        fill: fill === 'none' ? undefined : fill,
        // The Hebrew font stands in for letters the chosen one lacks, such as Arial's Hebrew italics.
        font: attrs.fontFamily ? `(${str(String(attrs.fontFamily).replace(/["']/g, ''))}, ${str(ctx.settings.hebrewFont)})` : undefined,
        size: attrs.fontSize ? `${num(attrs.fontSize, 12)}pt` : undefined,
      });
      return options ? `#text(${options})[${body}]` : body;
    },
  },
  config: {
    heading: {
      title: 'Heading',
      fields: [NUMBER_FIELD, { key: 'label', label: 'Label (for references)', type: 'text', default: '' }],
    },
  },
  toolbar: [
    mark('bold', 'Bold', '<b>B</b>', 'Mod-b'),
    mark('italic', 'Italic', '<i>I</i>', 'Mod-i'),
    mark('underline', 'Underline', '<u>U</u>', 'Mod-u'),
    mark('strike', 'Strikethrough', '<s>S</s>', 'Mod-Shift-s'),
    mark('subscript', 'Subscript', 'x<sub>2</sub>', 'Mod-,'),
    mark('superscript', 'Superscript', 'x<sup>2</sup>', 'Mod-.'),
    mark('code', 'Inline code', '&lt;&gt;', 'Mod-e'),
    align(null, 'Align to start', bars([2, 12], [2, 8], [2, 12], [2, 6]), 'Mod-Shift-l'),
    align('center', 'Center', bars([2, 12], [4, 8], [2, 12], [5, 6]), 'Mod-Shift-e'),
    align('end', 'Align to end', bars([2, 12], [6, 8], [2, 12], [8, 6]), 'Mod-Shift-r'),
    align('justify', 'Justify', bars([2, 12], [2, 12], [2, 12], [2, 12]), 'Mod-Shift-j'),
    { label: 'Decrease indent', icon: '⇤', run: (editor) => changeIndent(editor, -1) },
    { label: 'Increase indent', icon: '⇥', run: (editor) => changeIndent(editor, 1) },
    ...(['rtl', 'ltr'] as const).map((dir) => ({
      label: dir === 'rtl' ? 'Right to left (click again for automatic)' : 'Left to right (click again for automatic)',
      icon: dir === 'rtl' ? '¶←' : '→¶',
      shortcut: dir === 'rtl' ? 'Mod-Alt-r' : 'Mod-Alt-l',
      run: (editor: Editor) => setBlock(editor, { dir: blockAttr(editor, 'dir') === dir ? null : dir }),
      isActive: (editor: Editor) => blockAttr(editor, 'dir') === dir,
    })),
  ],
};
// Headings carry a label so that they can be referenced, and may do without a number.
text.extensions!.push(Extension.create({
  name: 'headingLabel',
  addGlobalAttributes: () => [{ types: ['heading'], attributes: { label: jsonAttribute('label', '')!, number: jsonAttribute('number', 'auto')! } }],
}));
