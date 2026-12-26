// Interactive formulas. MathLive does the editing (type \alpha, / for fractions, ^ and _);
// core/latex.ts translates its LaTeX to Typst.
import { fullPreamble } from '../core/defaults.ts';
import { InputRule, Node, mergeAttributes, type Editor, type NodeViewRenderer } from '@tiptap/core';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { MathfieldElement } from 'mathlive';
import { LABEL_FIELD, fieldAttributes, jsonAttribute, type Feature, type Field } from '../core/feature.ts';
import { normalizeLatex } from '../core/latex.ts';
import { expandMacros, parseMacros } from '../core/macros.ts';
import { drawMath } from '../core/mathjax.ts';
import { math as toTypst } from '../core/math.ts';
import { onSettingsChange, state } from '../core/state.ts';
import { setActiveField } from '../ui/math-bar.ts';
import { createMathKeys } from '../ui/math-keys.ts';
import { createMathMarks } from '../ui/math-marks.ts';
import { ZoneKeys, selectZone, selectZoneInFormula } from '../ui/select-zone.ts';

const LATEX_FIELD: Field = { key: 'latex', label: 'LaTeX', type: 'text', default: '' };
const BLOCK_FIELDS: Field[] = [
  { key: 'numbered', label: 'Number', type: 'select', default: 'auto', options: [['auto', 'As in document settings'], ['yes', 'Always'], ['no', 'Never']] },
  LABEL_FIELD,
];

/** Lets the formula editor show the user's own commands. */
function teachMacros(field: MathfieldElement) {
  const own = [...parseMacros(fullPreamble(state.settings))].map(([name, { args, body }]) => [name, { args, def: body }]);
  if (own.length) field.macros = { ...field.macros, ...Object.fromEntries(own) };
}

/** The formula as a picture, for commands the formula editor cannot show; their LaTeX if only TeX knows them. */
function showDrawn(target: HTMLElement, latex: string, display: boolean) {
  try {
    const expanded = normalizeLatex(expandMacros(latex, parseMacros(fullPreamble(state.settings))));
    const { svg, height, depth } = drawMath(expanded, display, state.settings.hebrewFont);
    const image = document.createElement('img');
    image.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    image.alt = latex;
    image.style.cssText = `height: ${height}em; vertical-align: ${-depth}em`;
    target.replaceChildren(image);
  } catch { target.textContent = latex; }
}

const formulaView = (display: boolean): NodeViewRenderer => ({ node: initial, editor, getPos }) => {
  let node = initial;
  const position = () => getPos() ?? 0;
  const dom = document.createElement(display ? 'div' : 'span');
  dom.className = display ? 'math-block' : 'math-inline';
  const field = document.createElement('math-field') as MathfieldElement;
  field.dir = 'ltr';
  field.defaultMode = display ? 'math' : 'inline-math';
  field.mathVirtualKeyboardPolicy = 'manual';
  field.smartFence = true;
  const drawn = document.createElement('span');
  drawn.className = 'math-drawn';
  drawn.dir = 'ltr';
  drawn.addEventListener('mousedown', (event) => {
    event.preventDefault();
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position())));
    editor.view.focus();
  });
  field.value = node.attrs.latex;
  dom.append(field, drawn);
  const marks = createMathMarks(field, dom);
  const handled = createMathKeys(field);

  /** Edited in place if the formula editor knows every command; otherwise shown, and edited in the options bar. */
  const choose = () => {
    const editable = !field.errors.length;
    field.hidden = !editable;
    drawn.hidden = editable;
    if (!editable) showDrawn(drawn, node.attrs.latex, display);
  };
  let mounted = false;
  const load = () => {
    if (!mounted) { field.value = node.attrs.latex; return; }
    teachMacros(field);
    field.setValue(node.attrs.latex, { silenceNotifications: true });
    choose();
  };

  const leave = (side: 'before' | 'after') => {
    const { state, view } = editor;
    const pos = side === 'before' ? position() : position() + node.nodeSize;
    const { tr } = state;
    if (display) {
      const next = Selection.findFrom(tr.doc.resolve(pos), side === 'before' ? -1 : 1, true);
      if (next) tr.setSelection(next);
      else {
        tr.insert(pos, state.schema.nodes.paragraph!.create());
        tr.setSelection(TextSelection.create(tr.doc, pos + 1));
      }
    } else tr.setSelection(TextSelection.create(tr.doc, pos));
    view.dispatch(tr.scrollIntoView());
    view.focus();
  };

  field.addEventListener('input', () => {
    editor.view.dispatch(editor.state.tr.setNodeMarkup(position(), undefined, { ...node.attrs, latex: field.value }));
  });
  field.addEventListener('move-out', (event) => {
    event.preventDefault();
    leave(/backward|upward/.test((event as CustomEvent).detail.direction) ? 'before' : 'after');
  });
  field.addEventListener('focusin', () => {
    setActiveField(field);
    const { selection, tr, doc } = editor.state;
    if (selection.from !== position() || !(selection instanceof NodeSelection)) {
      editor.view.dispatch(tr.setSelection(NodeSelection.create(doc, position())));
    }
  });
  field.addEventListener('focusout', () => { setActiveField(null, field); choose(); });
  field.addEventListener('mount', () => { mounted = true; load(); }, { once: true }); // errors are known only from then on
  const stopListening = onSettingsChange(load);
  // Capture, because MathLive handles keys inside its shadow DOM.
  field.addEventListener('keydown', (event) => {
    // A command still being typed is not in the value yet.
    const empty = !field.value && field.mode !== 'latex';
    const insideTable = /\\begin\{/.test(field.value);
    const all = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.code === 'KeyA' && field.mode !== 'latex';
    if (handled(event)) { /* done */ } else if (all) {
      if (!selectZoneInFormula(field)) { selectZone(editor); editor.view.focus(); }
    } else if (event.key === 'Escape' || (event.key === 'Enter' && !event.ctrlKey && !insideTable)) leave('after');
    else if (empty && (event.key === 'Backspace' || event.key === 'Delete')) {
      const pos = position();
      editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
      editor.view.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true });

  return {
    dom,
    update(updated) {
      if (updated.type !== node.type) return false;
      const changed = updated.attrs.latex !== node.attrs.latex;
      node = updated;
      if (changed && field.value !== node.attrs.latex) load();
      return true;
    },
    selectNode() {
      dom.classList.add('selected');
      if (!field.hidden && !field.hasFocus()) requestAnimationFrame(() => field.isConnected && dom.classList.contains('selected') && field.focus());
    },
    deselectNode: () => dom.classList.remove('selected'),
    stopEvent: () => true,
    ignoreMutation: () => true,
    destroy() { stopListening(); marks.destroy(); setActiveField(null, field); },
  };
};

const latexAttribute = { latex: jsonAttribute('latex', '')! };

const InlineMath = Node.create({
  name: 'mathInline', group: 'inline', inline: true, atom: true,
  addAttributes: () => latexAttribute,
  parseHTML: () => [{ tag: 'span[data-type="mathInline"]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'mathInline' })],
  addNodeView: () => formulaView(false),
  addInputRules() {
    // Typing $x^2$ also works.
    return [new InputRule({
      find: /\$([^$\s](?:[^$]*[^$\s])?)\$$/,
      handler: ({ state, range, match }) => {
        state.tr.replaceWith(range.from, range.to, this.type.create({ latex: match[1] }));
      },
    })];
  },
});

const BlockMath = Node.create({
  name: 'mathBlock', group: 'block', atom: true,
  addAttributes: () => ({ ...latexAttribute, ...fieldAttributes(BLOCK_FIELDS) }),
  parseHTML: () => [{ tag: 'div[data-type="mathBlock"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'mathBlock' })],
  addNodeView: () => formulaView(true),
});

/** The new formula holds `latex`, or else the selected text. */
export function insertFormula(editor: Editor, type: 'mathInline' | 'mathBlock', latex?: string) {
  // Never in place of a formula that is still selected, only after it.
  const { selection } = editor.state;
  if (selection instanceof NodeSelection && /^math/.test(selection.node.type.name)) editor.commands.setTextSelection(selection.to);
  const { from, to } = editor.state.selection;
  latex ??= editor.state.doc.textBetween(from, to, ' ');
  editor.chain().focus().insertContent({ type, attrs: { latex } }).command(({ tr }) => {
    // Put the cursor into the new formula: it is the last one before the insertion's end.
    let found = -1;
    tr.doc.nodesBetween(Math.max(0, from - 1), Math.min(tr.doc.content.size, tr.selection.to + 1), (node, pos) => {
      if (node.type.name === type && pos >= from - 1) found = pos;
    });
    if (found >= 0) tr.setSelection(NodeSelection.create(tr.doc, found));
    return true;
  }).run();
}

export const math: Feature = {
  name: 'math',
  extensions: [InlineMath, BlockMath, ZoneKeys],
  nodes: {
    mathInline: (node, ctx) => `$${toTypst(node.attrs?.latex ?? '', ctx)}$`,
    mathBlock(node, ctx) {
      const body = `$ ${toTypst(node.attrs?.latex ?? '', ctx, true)} $`;
      const { numbered } = node.attrs ?? {};
      // A referenced equation needs a number to be called by.
      const wanted = ctx.isReferenced(node) || numbered === 'yes' || (ctx.settings.numberEquations && numbered !== 'no');
      const equation = wanted === ctx.settings.numberEquations ? body
        : `#math.equation(block: true, numbering: ${wanted ? '"(1)"' : 'none'}, ${body})`;
      return equation + ctx.label(node);
    },
  },
  config: {
    mathInline: { title: 'Formula', fields: [LATEX_FIELD] },
    mathBlock: { title: 'Equation', fields: [LATEX_FIELD, ...BLOCK_FIELDS] },
  },
  insert: [
    { label: 'Inline formula', icon: '𝑥', shortcut: 'Mod-m', run: (editor) => insertFormula(editor, 'mathInline') },
    { label: 'Display formula', icon: '∑', shortcut: 'Mod-Shift-m', run: (editor) => insertFormula(editor, 'mathBlock') },
  ],
};
