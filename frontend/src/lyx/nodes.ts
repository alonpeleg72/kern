// Building blocks of a document being read from LyX or LaTeX. While it is read, the content of a paragraph may hold
// more than the editor allows: whole blocks, and the stand-ins below. `paragraphs` and `settle` (import.ts) sort that out.
import type { DocNode } from '../core/feature.ts';

export type Mark = NonNullable<DocNode['marks']>[number];

/** LaTeX code among the text, read by tex.ts. */
export const tex = (code: string): DocNode => ({ type: 'tex', text: code });
/** A \label, which belongs to whatever it is in. */
export const labelNode = (name: string): DocNode => ({ type: 'label', attrs: { name } });
export const PAR: DocNode = { type: 'par' };

const INLINE = new Set(['text', 'mathInline', 'hardBreak', 'note', 'footnote', 'reference', 'citation', 'horizontalSpace', 'logo', 'drawingInline', 'tex', 'label']);
export const isInline = ({ type }: DocNode) => INLINE.has(type);

/** In the order the editor wants them. */
const ORDER = ['link', 'textStyle', 'bold', 'code', 'italic', 'strike', 'underline', 'highlight', 'subscript', 'superscript', 'smallCaps'];
const MONOSPACE = 'DejaVu Sans Mono'; // comes with Typst

/** Marks of the same kind become one; code, which the editor keeps free of other marks, becomes a font next to them. */
export function joinMarks(marks: Mark[]): Mark[] {
  const kinds = new Map<string, Mark>();
  const add = (mark: Mark) => kinds.set(mark.type, { type: mark.type, ...(mark.attrs || kinds.get(mark.type)?.attrs ? { attrs: { ...kinds.get(mark.type)?.attrs, ...mark.attrs } } : {}) });
  marks.forEach(add);
  if (kinds.has('code') && kinds.size > 1) { kinds.delete('code'); add({ type: 'textStyle', attrs: { fontFamily: MONOSPACE } }); }
  if (kinds.has('superscript')) kinds.delete('subscript');
  return [...kinds.values()].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
}

export const text = (value: string, marks: Mark[] = []): DocNode => ({ type: 'text', text: value, ...(marks.length ? { marks: joinMarks(marks) } : {}) });
export const paragraph = (content: DocNode[], attrs?: Record<string, unknown>): DocNode =>
  ({ type: 'paragraph', ...(attrs && Object.keys(attrs).length ? { attrs } : {}), ...(content.length ? { content } : {}) });
export const code = (type: 'latex' | 'codeBlock' | 'rawTypst' | 'algorithm', source: string, attrs?: Record<string, unknown>): DocNode =>
  ({ type, ...(attrs ? { attrs } : {}), content: source ? [{ type: 'text', text: source }] : [] });
export const note = (value: string, kind = 'note'): DocNode => ({ type: 'note', attrs: { text: value, kind } });

const sameMarks = (a: DocNode, b: DocNode) => JSON.stringify(a.marks ?? []) === JSON.stringify(b.marks ?? []);
const isSpace = (node: DocNode | undefined) => node?.type === 'hardBreak' || (node?.type === 'text' && !node.text!.replace(/[ \n\t]+/g, ''));

/** Neighbouring texts as one, single spaces, and nothing empty at the ends. */
export function tidy(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  for (const node of nodes) {
    const last = out.at(-1);
    if (node.type === 'text' && last?.type === 'text' && sameMarks(node, last)) out[out.length - 1] = { ...last, text: last.text! + node.text! };
    else if (node.type !== 'text' || node.text) out.push(node);
  }
  const visible = out.map((node, i) => {
    if (node.type !== 'text') return node;
    let value = node.text!.replace(/[ \t\n]+/g, ' ');
    const before = out[i - 1];
    if (!before || before.type === 'hardBreak' || (before.type === 'text' && /[ \n]$/.test(before.text!))) value = value.replace(/^ /, '');
    // As LyX writes it in Hebrew abbreviations.
    return { ...node, text: value.replace(/(?<=[\u05D0-\u05EA])[”“״](?=[\u05D0-\u05EA])/g, '"') };
  }).filter((node) => node.type !== 'text' || node.text);
  while (isSpace(visible[0])) visible.shift();
  while (isSpace(visible.at(-1))) visible.pop();
  const last = visible.at(-1);
  if (last?.type === 'text') visible[visible.length - 1] = { ...last, text: last.text!.replace(/ $/, '') };
  return visible;
}

/** The paragraphs of what was one, with the blocks that stood in it between them. */
export function paragraphs(mixed: DocNode[], attrs?: Record<string, unknown>): DocNode[] {
  const out: DocNode[] = [];
  let line: DocNode[] = [];
  const flush = () => { const content = tidy(line); if (content.length) out.push(paragraph(content, attrs)); line = []; };
  for (const node of mixed) {
    if (isInline(node)) line.push(node);
    else { flush(); if (node !== PAR) out.push(node); }
  }
  flush();
  return out;
}

/** Blocks as text that fits in one line, such as a caption. */
export function flatten(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  for (const node of nodes) {
    const inner = isInline(node) ? null : node.type === 'mathBlock' ? [{ type: 'mathInline', attrs: { latex: node.attrs!.latex } }]
      : node.type === 'latex' ? [{ type: 'mathInline', attrs: { latex: `\\text{${node.content?.[0]?.text ?? ''}}` } }] : flatten(node.content ?? []);
    if (!inner) { out.push(node); continue; }
    if (out.length && inner.length && node.type !== 'mathBlock' && out.at(-1)!.type !== 'mathInline') out.push({ type: 'hardBreak' });
    out.push(...inner);
  }
  return tidy(out);
}

/** As plain text in which $...$ is math, for titles. */
export const plain = (nodes: DocNode[]): string => nodes.map((node) => node.type === 'text' || node.type === 'tex' ? node.text!
  : node.type === 'mathInline' || node.type === 'mathBlock' ? `$${node.attrs!.latex}$` : node.type === 'hardBreak' ? ' '
    : node.type === 'logo' ? ({ latex: 'LaTeX', tex: 'TeX', lyx: 'LyX' } as Record<string, string>)[node.attrs!.name] ?? '' : node.type === 'note' ? ''
      : node.type === 'footnote' ? ` (${node.attrs!.text})` : node.type === 'citation' ? `[${node.attrs!.key}]` : node.type === 'reference' ? `[${node.attrs!.target}]`
        : plain(node.content ?? [])).join('').replace(/\s+/g, ' ').trim();

/** Something every container needs at least one of. */
export const some = (blocks: DocNode[]) => (blocks.length ? blocks : [paragraph([])]);
