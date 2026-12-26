// Ctrl+A as in LyX: first all of the zone the cursor is in (what is under a root, a cell, a theorem), and each
// time it is pressed again the zone around that, up to the whole document.
import { Extension, type Editor } from '@tiptap/core';
import { AllSelection, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import type { MathField } from '../math/field.ts';

/** Within a formula. Answers false if all of it is selected already. */
export function selectZoneInFormula(field: MathField): boolean {
  const { cell, from, to } = field.range();
  for (let zone = cell; ; zone = zone.parent.cell!) {
    const whole = zone === cell && from === 0 && to === zone.atoms.length;
    if (zone.atoms.length && !whole) { field.select(zone, 0, zone.atoms.length); return true; }
    if (!zone.parent) return false;
  }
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
