// Ctrl+G: everything in the document one may want to go to.
import type { Editor } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { ENVIRONMENTS } from '../features/environments.ts';
import { searchList, type Row } from './search-list.ts';

const short = (text: string) => { const line = text.replace(/\s+/g, ' ').trim(); return line.length > 90 ? `${line.slice(0, 89)}…` : line; };
/** With its formulas, which plain text leaves out. */
const textOf = (node: Node): string => {
  let text = '';
  node.descendants((child) => { if (text.length > 120) return false; if (child.isText) text += child.text; else if (/^math/.test(child.type.name)) text += ` ${child.attrs.latex} `; else if (child.isBlock) text += ' '; return true; });
  return short(text);
};

export function placesIn(doc: Node): (Row & { pos: number })[] {
  const places: (Row & { pos: number })[] = [];
  let level = 0;
  doc.descendants((node, pos) => {
    const { name } = node.type;
    const add = (kind: string, text: string, icon: string, own = false) => { places.push({ pos, text: text || kind, hint: kind, words: `${kind} ${node.attrs.label ?? ''}`, icon, level: own ? level - 1 : level }); };
    if (name === 'heading') { level = node.attrs.level; add(`Heading ${level}`, textOf(node), '', true); }
    else if (name === 'environment') { const env = ENVIRONMENTS[node.attrs.kind]; add(node.attrs.called || (env ? env.en : 'Theorem'), short(node.attrs.title || textOf(node)), '§'); }
    else if (name === 'float') add({ table: 'Table', raw: 'Listing' }[node.attrs.kind as string] ?? 'Figure', textOf(node.lastChild!), '▣');
    else if (name === 'mathBlock' && (node.attrs.label || node.attrs.numbered === 'yes')) add('Equation', short(node.attrs.latex), '∑');
    else if (name === 'algorithm' && node.attrs.title) add('Algorithm', short(node.attrs.title), '{ }');
    else if (name === 'noteBlock') add('Note', short(node.attrs.title || textOf(node)), '✎');
    return !node.isTextblock;
  });
  return places;
}

export async function goTo(editor: Editor): Promise<void> {
  const places = placesIn(editor.state.doc);
  const here = editor.state.selection.from;
  const chosen = await searchList('Go to', places, 'Heading, theorem, figure, equation…', { ordered: true, at: Math.max(0, places.findLastIndex(({ pos }) => pos <= here)), empty: 'Headings, theorems, figures and labelled equations will be listed here.' });
  if (chosen === null) return;
  const { state, view } = editor;
  const { pos } = places[chosen]!;
  const node = state.doc.nodeAt(pos)!;
  view.focus();
  view.dispatch(state.tr.setSelection(node.isAtom ? NodeSelection.create(state.doc, pos) : TextSelection.near(state.doc.resolve(pos + 1))));
  const dom = view.nodeDOM(pos);
  if (dom instanceof HTMLElement) dom.scrollIntoView({ block: 'start' });
  document.querySelector('.desk')!.scrollTop -= 20;
}
