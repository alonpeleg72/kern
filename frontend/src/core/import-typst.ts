// Typst source -> editor document. Ordinary writing becomes ordinary text, formulas and lists that
// can be edited as usual; whatever has no counterpart in the editor is kept as a Raw Typst block, so
// nothing is lost and the pages come out the same.
import { typst2tex } from 'tex2typst';
import type { Assets } from '../../../shared/app.ts';
import type { DocNode } from './feature.ts';
import { isStandardMath, latexToTypst, normalizeLatex } from './latex.ts';
import { defaultSettings, type Settings } from './settings.ts';

const HEADER_END = '// ---- Document ----';
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' };

/** Thrown when a piece has no counterpart; its whole block is then kept as Typst. */
class Unsupported extends Error {}

const text = (value: string, marks: DocNode['marks'] = []): DocNode => ({ type: 'text', text: value, ...(marks.length ? { marks } : {}) });
const raw = (source: string): DocNode => ({ type: 'rawTypst', content: [text(source)] });

/** The end of the bracket opening at `at`, minding strings, comments, raw text and nesting. */
function closing(source: string, at: number): number {
  const stack: string[] = [];
  for (let i = at; i < source.length; i++) {
    const c = source[i]!;
    const markup = stack.at(-1) === ']';
    if (c === '\\') i++;
    else if (c === '/' && source[i + 1] === '/' && source[i - 1] !== ':') i = (source.indexOf('\n', i) + 1 || source.length + 1) - 1;
    else if (c === '/' && source[i + 1] === '*') i = (source.indexOf('*/', i) + 1 || source.length);
    else if (c === '"' && !markup) { for (i++; i < source.length && source[i] !== '"'; i++) if (source[i] === '\\') i++; }
    else if (c === '`') {
      const fence = /^`+/.exec(source.slice(i))![0];
      if (fence.length === 2) { i++; continue; }
      const end = source.indexOf(fence, i + fence.length);
      if (end < 0) return -1;
      i = end + fence.length - 1;
    } else if (c === '(' && !markup) stack.push(')');
    else if (c === '[') stack.push(']');
    else if (c === '{' && !markup) stack.push('}');
    else if (c === '#' && markup) {
      // Code inside markup: step over its brackets as code.
      const call = /^#[\p{L}_][\p{L}\p{N}_.-]*(?=[({])|^#(?=[({])/u.exec(source.slice(i));
      if (call) {
        const end = closing(source, i + call[0].length);
        if (end < 0) return -1;
        i = end - 1;
      }
    } else if (c === stack.at(-1)) { stack.pop(); if (!stack.length) return i + 1; }
  }
  return -1;
}

function formula(source: string): string {
  // Code, and names defined in the document, would lose their meaning.
  if (/(?<!\\)#/.test(source) || !isStandardMath(source)) throw new Unsupported();
  const latex = typst2tex(source.trim());
  // Only if the way back leads somewhere: otherwise the original is worth more.
  if (!latex.trim() || latexToTypst(normalizeLatex(latex)) === null) throw new Unsupported();
  return latex;
}

/** Kern finds directions out again by itself. */
const withoutDirection = (source: string) => source.replace(/#\[#set text\(dir: \w+, lang: "\w+"\)\n([^\n]*)\n\]/g, '$1');

const string = (literal: string) => literal.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c));

function inline(source: string, marks: NonNullable<DocNode['marks']> = []): DocNode[] {
  const out: DocNode[] = [];
  let plain = '';
  const flush = () => { if (plain) out.push(text(plain, marks)); plain = ''; };
  const add = (...nodes: DocNode[]) => { flush(); out.push(...nodes); };
  const wrapped = (type: string, body: string, attrs?: Record<string, unknown>) => add(...inline(body, [...marks, attrs ? { type, attrs } : { type }]));

  for (let i = 0; i < source.length;) {
    const rest = source.slice(i);
    let match: RegExpExecArray | null;
    if ((match = /^\\u\{([\da-f]+)\}/i.exec(rest))) plain += String.fromCodePoint(parseInt(match[1]!, 16));
    else if ((match = /^\\(?=\s|$)\s*/.exec(rest))) add({ type: 'hardBreak' });
    else if ((match = /^\\([\s\S])/.exec(rest))) plain += match[1];
    else if ((match = /^\/\/.*(\n|$)/.exec(rest)) && source[i - 1] !== ':') { /* a comment */ }
    else if ((match = /^\/\*[\s\S]*?\*\//.exec(rest))) { /* a comment */ }
    else if ((match = /^\$((?:\\[\s\S]|"(?:\\.|[^"\\])*"|[^$"\\])*)\$/.exec(rest))) add({ type: 'mathInline', attrs: { latex: formula(match[1]!) } });
    else if ((match = /^`([^`]+)`/.exec(rest))) add(text(match[1]!, [...marks, { type: 'code' }]));
    else if ((match = /^\*((?:\\[\s\S]|[^*\\])+)\*/.exec(rest))) wrapped('bold', match[1]!);
    else if (!/[\p{L}\p{N}]$/u.test(source.slice(0, i)) && (match = /^_((?:\\[\s\S]|[^_\\])+)_(?![\p{L}\p{N}])/u.exec(rest))) wrapped('italic', match[1]!);
    else if ((match = /^https?:\/\/[^\s<>[\]()]*[^\s<>[\]().,;:!?'"]/.exec(rest))) add(text(match[0], [...marks, { type: 'link', attrs: { href: match[0] } }]));
    else if ((match = /^@([\p{L}\p{N}_][\p{L}\p{N}_:.-]*[\p{L}\p{N}_]|[\p{L}\p{N}_])(?!\[)/u.exec(rest))) add({ type: 'reference', attrs: { target: match[1] } });
    else if (rest[0] === '#') {
      match = call(rest, i, source, wrapped, add);
    } else if ((match = /^---?|^\.\.\.|^~/.exec(rest))) plain += { '--': '–', '---': '—', '...': '…', '~': '\u00a0' }[match[0]];
    else if (/^[*_`$<@]/.test(rest) && !/^<(?![\p{L}])|^@(?![\p{L}\p{N}])/u.test(rest)) throw new Unsupported();
    else if ((match = /^\s+/.exec(rest))) plain += ' ';
    else { match = /^[\s\S]/u.exec(rest)!; plain += match[0]; }
    i += match![0].length;
  }
  flush();
  return out;
}

const SIMPLE_CALLS: Record<string, string> = { strong: 'bold', emph: 'italic', underline: 'underline', strike: 'strike', sub: 'subscript', super: 'superscript' };

/** The functions the editor has marks or nodes for. */
function call(rest: string, at: number, source: string, wrapped: (type: string, body: string, attrs?: Record<string, unknown>) => void, add: (...nodes: DocNode[]) => void): RegExpExecArray {
  const whole = (length: number) => { const match = [source.slice(at, at + length)] as unknown as RegExpExecArray; return match; };
  const skipSemicolon = (end: number) => (rest[end] === ';' ? end + 1 : end);
  const simple = /^#(strong|emph|underline|strike|sub|super)\[/.exec(rest);
  if (simple) {
    const open = simple[0].length - 1;
    const end = closing(rest, open);
    if (end < 0) throw new Unsupported();
    wrapped(SIMPLE_CALLS[simple[1]!]!, rest.slice(open + 1, end - 1));
    return whole(skipSemicolon(end));
  }
  const link = /^#link\("((?:\\.|[^"\\])*)"\)/.exec(rest);
  if (link) {
    const href = string(link[1]!);
    if (rest[link[0].length] !== '[') { wrapped('link', href.replace(/[\\#$*_`<>@[\]~]/g, '\\$&').replace(/\/\//g, '\\/\\/'), { href }); return whole(skipSemicolon(link[0].length)); }
    const end = closing(rest, link[0].length);
    if (end < 0) throw new Unsupported();
    wrapped('link', rest.slice(link[0].length + 1, end - 1), { href });
    return whole(skipSemicolon(end));
  }
  const note = /^#footnote\[/.exec(rest);
  if (note) {
    const end = closing(rest, note[0].length - 1);
    if (end < 0) throw new Unsupported();
    const body = inline(withoutDirection(rest.slice(note[0].length, end - 1)));
    // A footnote here is plain text with formulas.
    if (body.some((node) => node.marks || !/^(text|mathInline)$/.test(node.type))) throw new Unsupported();
    add({ type: 'footnote', attrs: { text: body.map((node) => node.text ?? `$${node.attrs!.latex}$`).join('') } });
    return whole(skipSemicolon(end));
  }
  const other = /^#raw\("((?:\\.|[^"\\])*)"\);?|^#linebreak\(\);?|^#h\((-?[\d.]+)em\);?|^#(?:ref\(<([^>]+)>\));?/.exec(rest);
  if (!other) throw new Unsupported();
  if (other[1] !== undefined) add(text(string(other[1]), [{ type: 'code' }]));
  else if (other[2]) add({ type: 'horizontalSpace', attrs: { amount: +other[2] } });
  else if (other[3]) add({ type: 'reference', attrs: { target: other[3] } });
  else add({ type: 'hardBreak' });
  return other;
}

/** Cuts the source where blocks end: at empty lines, and around everything that stands on lines of its own. */
function split(source: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  const flush = () => { const block = current.join('\n'); if (block.trim()) blocks.push(block); current = []; };
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) { flush(); continue; }
    const heading = /^\s*=+\s/.test(line);
    if (heading) flush();
    // Something that opens a bracket, a formula or a fence goes on until it is closed, empty lines or not.
    const startsBlock = /^\s*(#|\$|```)/.test(line) || /^\s*[-+]\s/.test(line);
    const previous = current.at(-1);
    if (startsBlock && previous !== undefined && /^\s*(#(let|set|show|import|include)\b|```|\$ )/.test(line)) flush();
    current.push(line);
    while (i + 1 < lines.length && unfinished(current.join('\n'))) current.push(lines[++i]!);
    if (heading || (current.length && /^\s*(#(let|set|show|import|include)\b|```)/.test(current[0]!))) flush();
  }
  flush();
  return blocks;
}

function unfinished(block: string): boolean {
  for (let i = 0; i < block.length; i++) {
    const c = block[i];
    if (c === '\\') i++;
    else if (c === '/' && block[i + 1] === '/' && block[i - 1] !== ':') { const end = block.indexOf('\n', i); if (end < 0) return false; i = end; }
    else if (c === '`') {
      const fence = /^`+/.exec(block.slice(i))![0];
      if (fence.length === 2) { i++; continue; }
      const end = block.indexOf(fence, i + fence.length);
      if (end < 0) return true;
      i = end + fence.length - 1;
    } else if (c === '$') {
      let end = i + 1;
      while (end < block.length && block[end] !== '$') {
        if (block[end] === '\\') end++;
        else if (block[end] === '"') { for (end++; end < block.length && block[end] !== '"'; end++) if (block[end] === '\\') end++; }
        end++;
      }
      if (end >= block.length) return true;
      i = end;
    } else if (c === '#') {
      const code = /^#(?:(?:let|set|show|import|include|if|for|while|context)\b[^\n({[]*|[\p{L}_][\p{L}\p{N}_.-]*(?=[({[])|(?=[({[]))/u.exec(block.slice(i));
      if (!code) continue;
      let at = i + code[0].length;
      while (/[({[]/.test(block[at] ?? '')) {
        const end = closing(block, at);
        if (end < 0) return true;
        at = end;
        // `if … {} else {}`, `#show x: it => {}` and the like continue on the same line.
        const more = /^[^\n({[]*(?=[({[])/.exec(block.slice(at));
        if (more && /^#(let|set|show|import|if|for|while|context)/.test(code[0])) at += more[0].length;
      }
      i = at - 1;
    }
  }
  return false;
}

function list(block: string): DocNode {
  const lines = block.split('\n');
  const base = /^\s*/.exec(lines[0]!)![0].length;
  const marker = /^\s*([-+]|\d+\.)\s/.exec(lines[0]!)![1]!;
  const items: string[][] = [];
  for (const line of lines) {
    const found = /^(\s*)([-+]|\d+\.)\s+(.*)$/.exec(line);
    if (found && found[1]!.length === base) {
      if ((found[2] === '-') !== (marker === '-')) throw new Unsupported();
      items.push([found[3]!]);
    } else if (/^\s*/.exec(line)![0].length > base) items.at(-1)!.push(line);
    else throw new Unsupported();
  }
  return {
    type: marker === '-' ? 'bulletList' : 'orderedList',
    ...(/^\d/.test(marker) ? { attrs: { start: parseInt(marker, 10) } } : {}),
    content: items.map((item) => {
      const nested = item.findIndex((line, i) => i > 0 && /^\s*([-+]|\d+\.)\s/.test(line));
      const own = nested < 0 ? item : item.slice(0, nested);
      return { type: 'listItem', content: [{ type: 'paragraph', content: inline(own.map((line) => line.trim()).join('\n')) }, ...(nested < 0 ? [] : [list(item.slice(nested).join('\n'))])] };
    }),
  };
}

function image(source: string, assets: Assets): DocNode | null {
  const [, position, path, options = ''] = /^#(?:align\((?:(start|center|end)),\s*)?image\("([^"]+)"((?:,\s*(?:width:\s*[\d.]+%|alt:\s*"[^"]*"))*)\s*\)\)?$/.exec(source) ?? [];
  const type = MIME[/\.(\w+)$/.exec(path ?? '')?.[1]?.toLowerCase() ?? ''];
  const data = path && assets[path];
  if (!type || !data) return null;
  return { type: 'image', attrs: {
    src: `data:${type};base64,${data}`, width: +(/width:\s*([\d.]+)%/.exec(options)?.[1] ?? 100), align: position ?? 'start', alt: /alt:\s*"([^"]*)"/.exec(options)?.[1] ?? '',
  } };
}

function block(source: string, assets: Assets): DocNode[] {
  const trimmed = source.trim();
  try {
    let match: RegExpExecArray | null;
    if ((match = /^(=+)\s+([\s\S]*?)(?:\s*<([\p{L}\p{N}_:.-]+)>)?$/u.exec(trimmed))) {
      if (match[1]!.length > 4) throw new Unsupported();
      return [{ type: 'heading', attrs: { level: match[1]!.length, label: match[3] ?? '' }, content: inline(match[2]!) }];
    }
    if ((match = /^(`{3,})([\w+#-]*)\n?([\s\S]*?)\n?\s*\1$/.exec(trimmed))) {
      return [{ type: 'codeBlock', attrs: { language: match[2], numbers: false }, content: match[3] ? [text(match[3])] : [] }];
    }
    if ((match = /^\$\s([\s\S]*?)\s\$(?:\s*<([\p{L}\p{N}_:.-]+)>)?$/u.exec(trimmed)) && !/(?<!\\)\$/.test(match[1]!)) {
      return [{ type: 'mathBlock', attrs: { latex: formula(match[1]!), label: match[2] ?? '' } }];
    }
    if (/^([-+]|\d+\.)\s/.test(trimmed)) return [list(source.replace(/^\n+|\s+$/g, ''))];
    if (/^#pagebreak\((weak: true)?\)$/.test(trimmed)) return [{ type: 'pageBreak' }];
    if (/^#outline\(\)$/.test(trimmed)) return [{ type: 'contents' }];
    if ((match = /^#v\((-?[\d.]+)em\)$/.exec(trimmed))) return [{ type: 'verticalSpace', attrs: { amount: +match[1]! } }];
    const picture = image(trimmed, assets);
    if (picture) return [picture];
    // Kern's own way of writing the direction of a paragraph.
    if ((match = /^#para\(dir: (?:rtl|ltr)(?:, lang: "\w+")?\)\[\n([\s\S]*)\n\]$/.exec(trimmed)) && closing(trimmed, trimmed.indexOf('[')) === trimmed.length) return block(match[1]!, assets);
    if ((match = /^#quote\(block: true\)\[/.exec(trimmed)) && closing(trimmed, match[0].length - 1) === trimmed.length) {
      return [{ type: 'quote', content: split(trimmed.slice(match[0].length, -1)).flatMap((part) => block(part, assets)) }];
    }
    const content = inline(trimmed);
    return content.length ? [{ type: 'paragraph', content }] : [];
  } catch (error) {
    if (!(error instanceof Unsupported) && !(error instanceof Error)) throw error;
    return [raw(source)];
  }
}

export interface Imported {
  content: DocNode; settings: Settings; /** How many blocks stayed Typst. */ raw: number;
  /** What is not quite as it was, in words. */ notices?: string[];
}

export function importTypst(source: string, assets: Assets = {}): Imported {
  const settings = defaultSettings();
  let body = source.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  const header = body.indexOf(HEADER_END);
  const setup = body.indexOf('#show: kern.with(');
  if (setup >= 0 && header > setup) {
    // Written by Kern: its set-up is made again on export.
    const read = (key: string) => new RegExp(`^  ${key}: (.*),$`, 'm').exec(body.slice(setup, header))?.[1];
    const plain = (key: string) => /^"(.*)"$/.exec(read(key) ?? '')?.[1];
    const number = (key: string) => (read(key) ? parseFloat(read(key)!) : undefined);
    const found: Partial<Settings> = {
      lang: plain('lang') as Settings['lang'], paper: plain('paper'), margin: number('margin'), columns: number('columns'), font: plain('font'),
      hebrewFont: plain('hebrew-font'), fontSize: number('size'), lineSpacing: number('line-spacing'), paragraphSpacing: number('paragraph-spacing'),
      firstLineIndent: number('first-line-indent'), justify: read('justify') === 'true', headingNumbering: plain('heading-numbering') ?? '',
      numberEquations: read('equation-numbering') !== 'none', pageNumbers: plain('page-numbering') ?? '',
    };
    Object.assign(settings, Object.fromEntries(Object.entries(found).filter(([, value]) => value !== undefined)));
    const title = /^#title-block\(\[(.*)\], \[(.*)\], \[(.*)\]\)$/m.exec(withoutDirection(body.slice(0, header)));
    if (title) [settings.title, settings.author, settings.date] = title.slice(1).map((part) => part.replace(/\\(.)/g, '$1')) as [string, string, string];
    const imports = body.slice(0, setup).match(/^#import "@.*$/gm) ?? [];
    body = [...imports, body.slice(header + HEADER_END.length)].join('\n\n');
  } else {
    // Typst's own defaults, so that the pages look the same.
    Object.assign(settings, { fontSize: 11, headingNumbering: '', pageNumbers: '', font: 'Libertinus Serif' });
  }
  const content = split(body).flatMap((part) => block(part, assets));
  // Neighbouring pieces of Typst belong together: a #let and what uses it.
  const merged: DocNode[] = [];
  for (const node of content) {
    const last = merged.at(-1);
    if (node.type === 'rawTypst' && last?.type === 'rawTypst') last.content![0]!.text += `\n\n${node.content![0]!.text}`;
    else merged.push(node);
  }
  settings.files = assets;
  return { content: { type: 'doc', content: merged.length ? merged : [{ type: 'paragraph' }] }, settings, raw: merged.filter(({ type }) => type === 'rawTypst').length };
}
