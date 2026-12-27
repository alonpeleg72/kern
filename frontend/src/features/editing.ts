// Commands for what is already written. They are found by name with Ctrl+Shift+P.
import type { Editor } from '@tiptap/core';
import { Fragment, type Node } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection, type Command, type EditorState } from '@tiptap/pm/state';
import type { Action, Feature } from '../core/feature.ts';
import { languageNow } from './text.ts';
import { toast } from '../ui/dialog.ts';

/** The blocks the selection is in, as children of what holds them: a paragraph, a whole item of a list, several of either. */
function blocksHere({ selection: { $from, $to } }: EditorState): { parent: Node; start: number; first: number; last: number } | null {
  const range = $from.blockRange($to);
  if (!range) return null;
  let { depth } = range;
  let [first, last] = [range.startIndex, range.endIndex];
  // The first paragraph of an item stands for the item.
  while (depth > 0 && first === 0 && $from.node(depth).type.name === 'listItem') { depth--; first = $from.index(depth); last = $to.indexAfter(depth); }
  return { parent: $from.node(depth), start: $from.start(depth), first, last };
}
const sizeOf = (nodes: Node[]) => nodes.reduce((sum, { nodeSize }) => sum + nodeSize, 0);
const childrenOf = (parent: Node, from: number, to: number) => Array.from({ length: to - from }, (_, i) => parent.child(from + i));

/** Keeps the selection on what it was on, moved by so much. */
function shifted({ selection }: EditorState, doc: Node, by: number): Selection {
  if (selection instanceof NodeSelection) return NodeSelection.create(doc, selection.from + by);
  return TextSelection.between(doc.resolve(selection.anchor + by), doc.resolve(selection.head + by));
}

/** Past the block above or below. */
export const moveBlocks = (up: boolean): Command => (state, dispatch) => {
  const here = blocksHere(state);
  if (!here) return false;
  const { parent, start, first, last } = here;
  if (up ? first === 0 : last === parent.childCount) return false;
  const moving = childrenOf(parent, first, last);
  const other = parent.child(up ? first - 1 : last);
  const swapped = up ? [...moving, other] : [other, ...moving];
  const [from, to] = [up ? first - 1 : first, up ? last : last + 1];
  if (!parent.canReplace(from, to, Fragment.from(swapped))) return false; // the caption of a figure stays where it is
  if (dispatch) {
    const at = start + sizeOf(childrenOf(parent, 0, from));
    const tr = state.tr.replaceWith(at, at + sizeOf(swapped), swapped);
    dispatch(tr.setSelection(shifted(state, tr.doc, up ? -other.nodeSize : other.nodeSize)).scrollIntoView());
  }
  return true;
};

/** A copy below, with the cursor in it. Labels are not copied: each belongs to one thing. */
export const duplicateBlocks: Command = (state, dispatch) => {
  const here = blocksHere(state);
  if (!here) return false;
  const { parent, start, first, last } = here;
  const without = (node: Node): Node => {
    if (node.isText) return node;
    const inner: Node[] = [];
    node.forEach((child) => { inner.push(without(child)); });
    return node.type.create('label' in node.attrs ? { ...node.attrs, label: '' } : node.attrs, inner, node.marks);
  };
  const copies = childrenOf(parent, first, last).map(without);
  if (!parent.canReplace(last, last, Fragment.from(copies))) return false;
  if (dispatch) {
    const tr = state.tr.insert(start + sizeOf(childrenOf(parent, 0, last)), copies);
    dispatch(tr.setSelection(shifted(state, tr.doc, sizeOf(copies))).scrollIntoView());
  }
  return true;
};

export const deleteBlocks: Command = (state, dispatch) => {
  const here = blocksHere(state);
  if (!here) return false;
  const { parent, start, first, last } = here;
  const from = start + sizeOf(childrenOf(parent, 0, first));
  const to = from + sizeOf(childrenOf(parent, first, last));
  const { tr } = state;
  if (parent.canReplace(first, last)) tr.delete(from, to);
  else if (state.selection.$from.parent.isTextblock) tr.delete(state.selection.$from.start(), state.selection.$to.end()); // the only one there: emptied
  else return false;
  dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size)))).scrollIntoView());
  return true;
};

/** What is selected, or the word at the cursor. */
function wordsHere({ selection }: EditorState): { from: number; to: number } | null {
  if (!selection.empty) return selection;
  const { parent, parentOffset, pos } = selection.$from;
  if (!parent.isTextblock) return null;
  const text = parent.textBetween(0, parent.content.size, undefined, '\uFFFC');
  const before = /[\p{L}\p{M}\p{N}'’]*$/u.exec(text.slice(0, parentOffset))![0].length;
  const after = /^[\p{L}\p{M}\p{N}'’]*/u.exec(text.slice(parentOffset))![0].length;
  return before + after ? { from: pos - before, to: pos + after } : null;
}
const capitals = (text: string) => text.toLowerCase().replace(/(^|[^\p{L}\p{M}\p{N}'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());

/** aa → AA → Aa → aa, or one of them. */
export const changeCase = (to?: 'upper' | 'lower' | 'title'): Command => (state, dispatch) => {
  const words = wordsHere(state);
  if (!words) return false;
  const text = state.doc.textBetween(words.from, words.to, ' ');
  const next = to ?? (text === text.toLowerCase() ? 'upper' : text === text.toUpperCase() ? 'title' : 'lower');
  const change = next === 'upper' ? (one: string) => one.toUpperCase() : next === 'lower' ? (one: string) => one.toLowerCase() : capitals;
  const { tr, schema } = state;
  // What a letter is depends on the one before it, also across a change from bold to normal.
  let before = '';
  state.doc.nodesBetween(words.from, words.to, (node, pos) => {
    if (node.isTextblock) before = '';
    if (!node.isText) return;
    const [from, end] = [Math.max(pos, words.from), Math.min(pos + node.nodeSize, words.to)];
    const old = node.text!.slice(from - pos, end - pos);
    const changed = change(before + old).slice(before.length);
    before = old.slice(-1);
    // A letter that becomes two, such as ß, would move all that follows.
    if (changed !== old && changed.length === old.length) tr.replaceWith(from, end, schema.text(changed, node.marks));
  });
  if (!tr.docChanged) return false;
  dispatch?.(tr.setSelection(state.selection instanceof TextSelection ? TextSelection.create(tr.doc, state.selection.anchor, state.selection.head) : tr.selection));
  return true;
};

/** To the next heading, or formula; from the last one it goes on at the other end. */
export const goToNext = (test: (node: Node) => boolean, back = false): Command => ({ doc, selection, tr }, dispatch) => {
  const places: number[] = [];
  doc.descendants((node, pos) => { if (test(node)) places.push(pos); });
  const here = (pos: number) => { const node = doc.nodeAt(pos)!; return selection.from >= pos && selection.from < pos + node.nodeSize; };
  const others = places.filter((pos) => !here(pos));
  if (!others.length) return false;
  const next = back ? others.findLast((pos) => pos < selection.from) ?? others.at(-1)! : others.find((pos) => pos > selection.from) ?? others[0]!;
  dispatch?.(tr.setSelection(doc.nodeAt(next)!.isAtom ? NodeSelection.create(tr.doc, next) : TextSelection.create(tr.doc, next + 1)).scrollIntoView());
  return true;
};
export const isHeading = (node: Node) => node.type.name === 'heading';
export const isFormula = (node: Node) => /^math/.test(node.type.name);

export interface Counts { words: number; letters: number; withSpaces: number; formulas: number; paragraphs: number }
/** Between two places. A formula is not a word. Notes that do not print are left out. */
export function count(doc: Node, from = 0, to = doc.content.size): Counts {
  const counts: Counts = { words: 0, letters: 0, withSpaces: 0, formulas: 0, paragraphs: 0 };
  const add = (text: string) => {
    counts.words += text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’"״׳.\-־]*/gu)?.length ?? 0;
    const letters = [...text.replace(/[\u0591-\u05C7\uFFFC]/g, '')];
    counts.withSpaces += letters.length;
    counts.letters += letters.filter((letter) => /\S/.test(letter)).length;
  };
  doc.nodesBetween(from, to, (node, pos) => {
    if (/^(noteBlock|rawTypst|latex)$/.test(node.type.name)) return false;
    if (isFormula(node)) counts.formulas++;
    if (node.type.name === 'footnote') add(String(node.attrs.text).replace(/\$[^$]*\$/g, () => { counts.formulas++; return '\uFFFC'; }));
    if (!node.isTextblock) return;
    const text = node.textBetween(Math.max(0, from - pos - 1), Math.min(node.content.size, to - pos - 1), undefined, '\uFFFC');
    if (text.trim()) counts.paragraphs++;
    add(text);
  });
  return counts;
}

function showCount({ state }: Editor) {
  const { selection, doc } = state;
  const part = selection instanceof TextSelection && !selection.empty;
  const { words, letters, withSpaces, formulas, paragraphs } = count(doc, ...part ? [selection.from, selection.to] as const : []);
  const several = (n: number, one: string) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;
  toast(`${part ? 'Selected' : 'Whole document'}: ${several(words, 'word')}, ${several(letters, 'character')} (${withSpaces.toLocaleString('en')} with spaces), ${several(formulas, 'formula')}, ${several(paragraphs, 'paragraph')}`, 'info', 8000);
}

const does = (command: Command) => (editor: Editor) => { command(editor.state, editor.view.dispatch); editor.view.focus(); };
const heading = (level: number): Action => ({ label: `Heading ${level}`, shortcut: `Mod-Alt-${level}`, run: (e) => void e.chain().focus().setHeading({ level: level as 1 }).run() });

export const editing: Feature = {
  name: 'editing',
  commands: [
    { label: 'Move paragraph up', shortcut: 'Alt-ArrowUp', run: does(moveBlocks(true)) },
    { label: 'Move paragraph down', shortcut: 'Alt-ArrowDown', run: does(moveBlocks(false)) },
    { label: 'Duplicate paragraph', shortcut: 'Shift-Alt-ArrowDown', run: does(duplicateBlocks) },
    { label: 'Delete paragraph', shortcut: 'Mod-Shift-k', run: does(deleteBlocks) },
    { label: 'Clear formatting', shortcut: 'Mod-\\', run: (e) => void e.chain().focus().unsetAllMarks().run() },
    { label: 'Change case: aa, AA, Aa', shortcut: 'Mod-Shift-u', run: does(changeCase()) },
    { label: 'UPPER CASE', run: does(changeCase('upper')) },
    { label: 'lower case', run: does(changeCase('lower')) },
    { label: 'Capitals At The Beginning', run: does(changeCase('title')) },
    { label: 'Normal text', shortcut: 'Mod-Alt-0', run: (e) => void e.chain().focus().setParagraph().run() },
    ...[1, 2, 3, 4].map(heading),
    { label: 'Next heading', shortcut: 'Mod-Alt-ArrowDown', run: does(goToNext(isHeading)) },
    { label: 'Previous heading', shortcut: 'Mod-Alt-ArrowUp', run: does(goToNext(isHeading, true)) },
    { label: 'Non-breaking space', shortcut: 'Mod-Shift-Space', run: (e) => void e.chain().focus().insertContent({ type: 'text', text: '\u00A0' }).run() },
    { label: 'Today’s date', run: (e) => void e.chain().focus().insertContent({ type: 'text', text: new Date().toLocaleDateString(languageNow(e.state.doc), { dateStyle: 'long' }) }).run() },
    { label: 'Count words', shortcut: 'Mod-Shift-g', run: showCount },
  ],
};
