// Ctrl+A as in LyX: first all of the zone the cursor is in (what is under a root, a cell, a theorem), and each
// time it is pressed again the zone around that, up to the whole document.
import { Extension, type Editor } from '@tiptap/core';
import { AllSelection, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import type { MathfieldElement } from 'mathlive';

interface Atom { type: string; parent?: Atom; parentBranch?: string | [number, number]; branch(name: string | [number, number]): Atom[] | undefined }
interface Internals { model: { atoms: Atom[]; position: number } }

/** Within a formula. Answers false if all of it is selected already. */
export function selectZoneInFormula(field: MathfieldElement): boolean {
  const { atoms, position } = (field as unknown as { _mathfield: Internals })._mathfield.model;
  const places = field.selection.ranges.flat();
  const [from, to] = [Math.min(...places), Math.max(...places)];
  const select = (start: number, end: number) => {
    if (start === end || (from <= start && to >= end)) return false;
    field.selection = { ranges: [[start, end]] };
    return true;
  };
  for (let atom = atoms[position]; atom?.parent && atom.parentBranch !== undefined; atom = atom.parent) {
    const zone = atom.parent.branch(atom.parentBranch);
    if (zone?.length && select(atoms.indexOf(zone[0]!), atoms.indexOf(zone.at(-1)!))) return true;
  }
  return select(0, field.lastOffset);
}

const ZONES = /^(environment|box|quote|float|caption|codeBlock|algorithm|latex|rawTypst|tableCell|tableHeader)$/;

/** In the text, or around a formula all of which is selected. */
export function selectZone(editor: Editor): boolean {
  const { state, view } = editor;
  const { selection, doc } = state;
  let place = selection.$from;
  let depth = place.sharedDepth(selection.to);
  if (selection instanceof CellSelection) {
    place = selection.$anchorCell;
    depth = place.depth - 1; // the table
    if (selection.isColSelection() && selection.isRowSelection()) depth--;
  }
  for (; depth > 0; depth--) {
    const node = place.node(depth);
    if (node.type.name === 'table') {
      const start = place.start(depth);
      const last = start + node.content.size - 1 - node.lastChild!.lastChild!.nodeSize;
      view.dispatch(state.tr.setSelection(CellSelection.create(doc, start + 1, last)));
      return true;
    }
    if (!ZONES.test(node.type.name)) continue;
    const zone = TextSelection.between(doc.resolve(place.start(depth)), doc.resolve(place.end(depth)));
    if (zone.empty || (selection.from <= zone.from && selection.to >= zone.to)) continue;
    view.dispatch(state.tr.setSelection(zone));
    return true;
  }
  view.dispatch(state.tr.setSelection(new AllSelection(doc)));
  return true;
}

export const ZoneKeys = Extension.create({
  name: 'zoneKeys', priority: 1000,
  addKeyboardShortcuts() { return { 'Mod-a': ({ editor }) => selectZone(editor) }; },
});
