// Shows where the cursor is inside a formula, the way LyX does: the part being edited (what is under a
// root, a numerator, an exponent…) is framed, the parts around it have corner marks, and parts that
// are still empty are boxes to fill in.
import type { MathfieldElement } from 'mathlive';
import { h } from './dom.ts';

/** The part of MathLive's internals needed here: its public interface does not say what is inside what. */
interface Atom { id?: string; type: string; parent?: Atom; parentBranch?: string | [number, number]; branches: string[]; children: Atom[]; branch(name: string | [number, number]): Atom[] | undefined }
interface Model { position: number; atoms: Atom[]; at(offset: number): Atom | undefined }
const modelOf = (field: MathfieldElement) => (field as unknown as { _mathfield?: { model?: Model } })._mathfield?.model;

/** What has parts that are to be filled. Not brackets: f() is fine as it is. */
const FILLED = new Set(['surd', 'genfrac', 'subsup', 'accent', 'overunder', 'extensible-symbol', 'operator', 'line']);

/** `dom` holds the field, and must be positioned. */
export function createMathMarks(field: MathfieldElement, dom: HTMLElement) {
  const layer = h('span', { class: 'math-marks', 'aria-hidden': 'true' });
  dom.append(layer);
  let frame = 0;

  /** The box around atoms, in the page's coordinates. */
  function around(atoms: Atom[]): DOMRect | null {
    const boxes = atoms.flatMap(({ id }) => (id ? [...field.shadowRoot!.querySelectorAll(`[data-atom-id="${id}"]`)] : []))
      .map((element) => element.getBoundingClientRect()).filter(({ height }) => height > 0);
    if (!boxes.length) return null;
    const left = Math.min(...boxes.map((box) => box.left));
    const top = Math.min(...boxes.map((box) => box.top));
    return new DOMRect(left, top, Math.max(...boxes.map((box) => box.right)) - left, Math.max(...boxes.map((box) => box.bottom)) - top);
  }

  function draw() {
    const model = modelOf(field);
    if (!model || !field.isConnected || field.hidden || !field.hasFocus() || field.mode === 'latex') { layer.replaceChildren(); return; }
    const origin = dom.getBoundingClientRect();
    const scale = origin.width / dom.offsetWidth || 1;
    const marks: HTMLElement[] = [];
    let innermost = true;
    for (let atom = model.at(model.position); atom?.parent; atom = atom.parent) {
      if (atom.parentBranch === undefined || (atom.parent.type === 'root')) break;
      const box = around(atom.parent.branch(atom.parentBranch) ?? [atom]) ?? around([atom.parent]);
      if (!box) continue;
      // Each level a little further out, so that marks of nested parts do not fall on each other.
      const gap = innermost ? 2 : 3 + marks.length * 2;
      const width = Math.max(box.width / scale, 8);
      marks.push(h('span', {
        class: innermost ? 'here' : 'outer',
        style: `left:${(box.left - origin.left) / scale - gap}px;top:${(box.top - origin.top) / scale - gap}px;width:${width + gap * 2}px;height:${box.height / scale + gap * 2}px`,
      }));
      innermost = false;
    }
    layer.replaceChildren(...marks);
  }

  /** A part left empty gets a box, so that it can be seen and clicked. */
  function fillEmptyParts() {
    const model = modelOf(field);
    if (!model || !field.selectionIsCollapsed || field.mode !== 'math') return;
    for (let at = model.atoms.length - 1; at > 0; at--) {
      const { type, parent, parentBranch } = model.atoms[at]!;
      if (type !== 'first' || at === model.position || !parent || !FILLED.has(parent.type) || parent.branch(parentBranch!)?.length !== 1) continue;
      const before = model.position;
      field.position = at;
      field.insert('\\placeholder{}', { format: 'latex', selectionMode: 'after', silenceNotifications: true });
      field.position = before > at ? before + 1 : before;
    }
  }
  let filling = false;
  field.addEventListener('selection-change', () => {
    if (filling) return;
    filling = true;
    // After MathLive is done with the key that moved the cursor.
    queueMicrotask(() => { try { fillEmptyParts(); } finally { filling = false; } });
  });

  // MathLive draws in the next frame, so the marks follow in the one after it.
  const refresh = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(draw); });
  };
  for (const event of ['selection-change', 'input', 'focusin', 'focusout', 'mode-change']) field.addEventListener(event, refresh);
  const resized = new ResizeObserver(refresh);
  resized.observe(field);
  return { destroy() { cancelAnimationFrame(frame); resized.disconnect(); } };
}
