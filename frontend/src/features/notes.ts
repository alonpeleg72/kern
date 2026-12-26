// Notes to oneself: seen in the editor, never printed.
import { Node, mergeAttributes } from '@tiptap/core';
import { fieldAttributes, type Feature, type Field } from '../core/feature.ts';

/** What a note is, and what the editor calls it. Those after the first two come from LyX documents. */
const KINDS = [['note', 'Note'], ['comment', 'Comment'], ['latex', 'LaTeX'], ['index', 'Index'], ['branch', 'Branch'], ['deleted', 'Deleted'], ['picture', 'Picture']] as const;
const KIND: Field = { key: 'kind', label: 'Kind', type: 'select', default: 'note', options: KINDS };
const NOTE_FIELDS: Field[] = [{ key: 'text', label: 'Note', type: 'textarea', default: '' }, KIND];
const BLOCK_FIELDS: Field[] = [KIND, { key: 'title', label: 'Title', type: 'text', default: '' }];
const nameOf = (kind: string) => KINDS.find(([key]) => key === kind)?.[1] ?? 'Note';

const Note = Node.create({
  name: 'note', group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes: () => fieldAttributes(NOTE_FIELDS),
  parseHTML: () => [{ tag: 'span[data-type="note"]' }],
  renderHTML: ({ node: { attrs }, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, {
    'data-type': 'note', class: 'note', dir: 'auto', title: `${nameOf(attrs.kind)}, does not print: ${attrs.text}`,
  }), attrs.text.length > 60 ? `${attrs.text.slice(0, 57)}…` : attrs.text || nameOf(attrs.kind)],
});

const NoteBlock = Node.create({
  name: 'noteBlock', group: 'block', content: 'block+', defining: true,
  addAttributes: () => fieldAttributes(BLOCK_FIELDS),
  parseHTML: () => [{ tag: 'div[data-type="noteBlock"]' }],
  renderHTML: ({ node: { attrs }, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, {
    'data-type': 'noteBlock', class: 'note-block', 'data-heading': `${[nameOf(attrs.kind), attrs.title].filter(Boolean).join(': ')} – does not print`,
  }), 0],
});

export const notes: Feature = {
  name: 'notes',
  extensions: [Note, NoteBlock],
  nodes: { note: () => '', noteBlock: () => '' },
  config: { note: { title: 'Note', fields: NOTE_FIELDS }, noteBlock: { title: 'Note', fields: BLOCK_FIELDS } },
  insert: [
    { label: 'Note that does not print', icon: '✎', run: (e) => void e.chain().focus().wrapIn('noteBlock').run() },
  ],
};
