// Code boxes and algorithms (pseudocode), with automatic indentation.
import { Extension, Node, mergeAttributes, type Editor } from '@tiptap/core';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { common, createLowlight } from 'lowlight';
import { LABEL_FIELD, fieldAttributes, type Context, type Feature, type Field } from '../core/feature.ts';
import { nameOf } from '../core/languages.ts';
import { args, color, detectDirection, escapeText, fence, num, plainText, str } from '../core/typst.ts';

const LANGUAGES = [['', 'Plain text'], ['python', 'Python'], ['c', 'C'], ['cpp', 'C++'], ['csharp', 'C#'], ['java', 'Java'], ['javascript', 'JavaScript'], ['typescript', 'TypeScript'], ['rust', 'Rust'], ['go', 'Go'], ['sql', 'SQL'], ['bash', 'Bash'], ['r', 'R'], ['xml', 'HTML / XML'], ['css', 'CSS'], ['json', 'JSON']] as const;
/** Where Typst's name for a language differs. */
const TYPST_LANGUAGE: Record<string, string> = { csharp: 'cs', xml: 'html' };

const CODE_FIELDS: Field[] = [
  { key: 'language', label: 'Language', type: 'select', default: '', options: LANGUAGES },
  { key: 'title', label: 'Title', type: 'text', default: '' },
  { key: 'numbers', label: 'Line numbers', type: 'toggle', default: true },
  { key: 'start', label: 'First line', type: 'number', default: 1, min: 0 },
  { key: 'keywords', label: 'Extra keywords (comma separated)', type: 'text', default: '' },
  { key: 'keywordColor', label: 'Keyword colour', type: 'color', default: '#c01c28' },
  { key: 'background', label: 'Background', type: 'color', default: '#f6f6f6' },
  { key: 'frame', label: 'Frame', type: 'toggle', default: true },
];
const ALGORITHM_FIELDS: Field[] = [
  { key: 'title', label: 'Title', type: 'text', default: '' },
  { key: 'numbered', label: 'Numbered', type: 'toggle', default: true },
  { key: 'numbers', label: 'Line numbers', type: 'toggle', default: true },
  LABEL_FIELD,
];
const ALGORITHM_KEYWORDS = [
  'input', 'output', 'require', 'ensure', 'if', 'then', 'else', 'elif', 'for', 'each', 'all', 'to', 'downto', 'while', 'do', 'repeat', 'until',
  'return', 'function', 'procedure', 'end', 'break', 'continue', 'and', 'or', 'not', 'in', 'true', 'false',
  'קלט', 'פלט', 'אם', 'אז', 'אחרת', 'עבור', 'לכל', 'כל עוד', 'בצע', 'חזור', 'עד', 'החזר', 'פונקציה', 'סיום', 'וגם', 'או', 'לא',
];
const CODE_NODES = ['codeBlock', 'algorithm', 'rawTypst', 'latex'];

const CodeBlock = CodeBlockLowlight.extend({
  addAttributes: () => fieldAttributes(CODE_FIELDS),
  parseHTML: () => [{ tag: 'pre', preserveWhitespace: 'full' }],
  renderHTML({ node, HTMLAttributes }) {
    return ['pre', mergeAttributes(HTMLAttributes, {
      class: 'code', dir: 'ltr', style: `background:${node.attrs.background || 'transparent'}`,
      ...(node.attrs.title ? { 'data-heading': node.attrs.title } : {}),
    }), ['code', {}, 0]];
  },
});

const Algorithm = Node.create({
  name: 'algorithm', group: 'block', content: 'text*', marks: '', code: true, defining: true, priority: 110,
  addAttributes: () => fieldAttributes(ALGORITHM_FIELDS),
  parseHTML: () => [{ tag: 'pre[data-type="algorithm"]', preserveWhitespace: 'full' }],
  renderHTML: ({ node, HTMLAttributes }) => ['pre', mergeAttributes(HTMLAttributes, {
    'data-type': 'algorithm', class: 'algorithm', dir: 'auto', 'data-heading': node.attrs.title || ' ',
  }), 0],
});

/** The indentation for the line after `line`. */
export function nextIndent(line: string, unit: string): string {
  const current = /^[ \t]*/.exec(line)![0];
  return /[{([:]\s*$|\b(then|do)\s*$/.test(line) ? current + unit : current;
}

function codeContext(editor: Editor) {
  const { $from, $to, from, to } = editor.state.selection;
  if (!CODE_NODES.includes($from.parent.type.name) || !$from.sameParent($to)) return null;
  const { textContent: text } = $from.parent;
  const start = $from.start();
  const lineStart = text.lastIndexOf('\n', from - start - 1) + 1;
  const unit = $from.parent.type.name === 'codeBlock' && /python|java|csharp|rust|cpp|^c$/.test($from.parent.attrs.language) ? '    ' : '  ';
  return { $from, from, to, start, text, lineStart, unit };
}

const CodeKeys = Extension.create({
  name: 'codeKeys', priority: 1000,
  addKeyboardShortcuts() {
    const changeLines = (change: (line: string, unit: string) => string) => () => {
      const at = codeContext(this.editor);
      if (!at) return false;
      const lineEnd = (at.text.indexOf('\n', at.to - at.start) + 1 || at.text.length + 1) - 1;
      const before = at.text.slice(at.lineStart, lineEnd);
      const after = before.split('\n').map((line) => change(line, at.unit)).join('\n');
      if (after === before) return true;
      return this.editor.commands.command(({ tr, state }) => {
        // Insert or remove line by line so that the selection survives.
        let position = at.start + at.lineStart;
        for (const line of before.split('\n')) {
          const difference = change(line, at.unit).length - line.length;
          if (difference > 0) tr.insertText(at.unit, position);
          else if (difference < 0) tr.delete(position, position - difference);
          position += line.length + difference + 1;
        }
        return !!state;
      });
    };
    const indent = changeLines((line, unit) => unit + line);
    return {
      Tab: () => {
        const at = codeContext(this.editor);
        if (!at) return false;
        if (at.from !== at.to) return indent();
        return this.editor.commands.command(({ tr }) => !!tr.insertText(at.unit));
      },
      'Shift-Tab': changeLines((line, unit) => line.slice(Math.min(/^ */.exec(line)![0].length, unit.length))),
      Enter: () => {
        const at = codeContext(this.editor);
        if (!at) return false;
        const caret = at.from - at.start;
        const line = at.text.slice(at.lineStart, caret);
        // Two empty lines at the end: leave the block.
        if (at.from === at.to && caret === at.text.length && /\n[ \t]*\n[ \t]*$/.test(at.text)) {
          const trailing = /\n[ \t]*\n[ \t]*$/.exec(at.text)![0].length;
          return this.editor.chain().command(({ tr }) => !!tr.delete(at.from - trailing, at.from)).exitCode().run();
        }
        return this.editor.commands.command(({ tr }) => !!tr.insertText(`\n${nextIndent(line, at.unit)}`).scrollIntoView());
      },
    };
  },
});

/** Pseudocode lines: indentation, bold keywords, $math$ and // comments. */
export function algorithmLines(code: string, ctx: Context): string {
  const keyword = new RegExp(`(?<![\\p{L}\\p{N}_])(${ALGORITHM_KEYWORDS.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  const lines = code.replace(/\t/g, '  ').split('\n').filter((line) => line.trim());
  const widths: number[] = [];
  return lines.map((line) => {
    const width = /^ */.exec(line)![0].length;
    while (widths.length && widths.at(-1)! >= width) widths.pop();
    widths.push(width);
    const [, body = '', comment] = /^(.*?)(\/\/.*)?$/.exec(line.trim())!;
    const written = body.split(/(\$[^$]+\$)/).map((part, i) => (i % 2 ? ctx.rich(part)
      : part.split(keyword).map((piece, j) => (j % 2 ? `#strong[${escapeText(piece)}];` : escapeText(piece))).join(''))).join('');
    const whole = `${written}${comment ? `#text(fill: luma(120))[${ctx.rich(comment)}]` : ''}`;
    const dir = detectDirection(line.replace(/\$[^$]*\$/g, '')) ?? ctx.dir;
    return `  (${widths.length - 1}, [${dir === ctx.dir ? whole : `#box[#set text(dir: ${dir});${whole}]`}]),`;
  }).join('\n');
}

export const code: Feature = {
  name: 'code',
  extensions: [CodeBlock.configure({ lowlight: createLowlight(common) }), Algorithm, CodeKeys],
  nodes: {
    codeBlock(node, ctx) {
      const { language = '', title, numbers, start, keywords, keywordColor, background, frame } = node.attrs ?? {};
      const words = String(keywords ?? '').split(',').map((word) => word.trim()).filter(Boolean)
        .map((word) => str(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      return `#code-block(${args({
        title: title ? `[${ctx.rich(title)}]` : undefined,
        numbers: numbers === false ? 'false' : undefined,
        start: num(start, 1) === 1 ? undefined : String(Math.round(num(start, 1))),
        fill: color(background),
        frame: frame === false ? 'false' : undefined,
        keywords: words.length ? `(${words.join(', ')},)` : undefined,
        'keyword-color': words.length && color(keywordColor) !== 'none' ? color(keywordColor) : undefined,
      })})[\n${fence(plainText(node), TYPST_LANGUAGE[language] ?? language)}\n]`;
    },
    algorithm(node, ctx) {
      const { title, numbered, numbers } = node.attrs ?? {};
      const words = plainText(node).replace(/\$[^$]*\$/g, '');
      // Names of variables say nothing about the language.
      return ctx.directed(/[^\u0000-\u007f]/.test(words) ? words : words.replace(/[A-Za-z]+/g, 'x'), () => `#algorithm(${args({
        name: `[${nameOf('algorithm', ctx.lang)}]`,
        title: title ? `[${ctx.rich(title)}]` : undefined,
        numbered: numbered === false ? 'false' : undefined,
        numbers: numbers === false ? 'false' : undefined,
      })}, (\n${algorithmLines(plainText(node), ctx)}\n))${ctx.label(node)}`);
    },
  },
  config: {
    codeBlock: { title: 'Code', fields: CODE_FIELDS },
    algorithm: { title: 'Algorithm', fields: ALGORITHM_FIELDS },
  },
  insert: [
    { label: 'Code box', icon: '{ }', shortcut: 'Mod-Alt-c', run: (e) => void e.chain().focus().toggleCodeBlock().run() },
    { label: 'Algorithm', icon: '⚙', run: (e) => void e.chain().focus().insertContent({ type: 'algorithm' }).run() },
  ],
};
