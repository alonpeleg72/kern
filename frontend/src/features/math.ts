// Interactive formulas. math/field.ts does the editing; core/latex.ts translates its LaTeX to Typst.
import { fullPreamble } from '../core/defaults.ts';
import { Extension, InputRule, Node, mergeAttributes, type Editor, type NodeViewRenderer } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, Plugin, Selection, TextSelection } from '@tiptap/pm/state';
import { LABEL_FIELD, fieldAttributes, jsonAttribute, type Feature, type Field } from '../core/feature.ts';
import { parseMacros } from '../core/macros.ts';
import { math as toTypst } from '../core/math.ts';
import { onSettingsChange, state } from '../core/state.ts';
import type { MathField, Side } from '../math/field.ts';
import { parse } from '../math/model.ts';
import { formulaPicture } from '../ui/formula-picture.ts';
import { setActiveField } from '../ui/math-bar.ts';
import { createMathKeys } from '../ui/math-keys.ts';
import { ZoneKeys, selectZone, selectZoneInFormula } from '../ui/select-zone.ts';

const LATEX_FIELD: Field = { key: 'latex', label: 'LaTeX', type: 'text', default: '' };
const BLOCK_FIELDS: Field[] = [
  { key: 'numbered', label: 'Number', type: 'select', default: 'auto', options: [['auto', 'As in document settings'], ['yes', 'Always'], ['no', 'Never']] },
  LABEL_FIELD,
];

/** From where the cursor comes into the next formula that is selected. Set by the key that does it. */
let coming: Parameters<MathField['enter']>[0] = 'new';

/** The formula as a picture, for commands the formula editor cannot show; their LaTeX if nobody knows them. */
async function showDrawn(target: HTMLElement, latex: string, display: boolean) {
  target.dataset.latex = latex;
  if (!target.firstChild) target.textContent = latex;
  const { features } = await import('./index.ts'); // which has this one too
  const picture = await formulaPicture(latex, display, features);
  if (target.dataset.latex !== latex) return; // changed meanwhile
  if (!picture) { target.textContent = latex; return; }
  const image = document.createElement('img');
  image.src = picture.url;
  image.alt = latex;
  image.style.cssText = `height: ${picture.height}em; vertical-align: ${-picture.depth}em`;
  target.replaceChildren(image);
}

const formulaView = (display: boolean): NodeViewRenderer => ({ node: initial, editor, getPos }) => {
  let node = initial;
  const position = () => getPos() ?? 0;
  const dom = document.createElement(display ? 'div' : 'span');
  dom.className = display ? 'math-block' : 'math-inline';
  const field = document.createElement('math-field') as MathField;
  field.setUp(display);
  const drawn = document.createElement('span');
  drawn.className = 'math-drawn';
  drawn.dir = 'ltr';
  drawn.addEventListener('mousedown', (event) => {
    event.preventDefault();
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position())));
    editor.view.focus();
  });
  dom.append(field, drawn);
  const handled = createMathKeys(field);

  /** Edited in place if the formula editor knows every command; otherwise shown, and edited in the options bar. */
  const choose = () => {
    const editable = !field.unknown.length;
    field.hidden = !editable;
    drawn.hidden = editable;
    if (!editable) void showDrawn(drawn, node.attrs.latex, display);
  };
  const load = () => {
    field.load(node.attrs.latex, parseMacros(fullPreamble(state.settings)));
    if (!field.hasCursor) choose();
  };
  load();

  const leave = (side: Side | 'after') => {
    const { state, view } = editor;
    const rtl = getComputedStyle(dom.parentElement ?? dom).direction === 'rtl';
    const before = side === 'up' || side === (rtl ? 'right' : 'left');
    const pos = before ? position() : position() + node.nodeSize;
    const { tr } = state;
    const next = display ? Selection.findFrom(tr.doc.resolve(pos), before ? -1 : 1, true) : null;
    if (next) tr.setSelection(next);
    else if (display) {
      tr.insert(pos, state.schema.nodes.paragraph!.create());
      tr.setSelection(TextSelection.create(tr.doc, pos + 1));
    } else {
      // To the line above or below, if the paragraph has one there.
      const box = field.caretBox();
      const whole = dom.getBoundingClientRect();
      const there = box && (side === 'up' || side === 'down') ? view.posAtCoords({ left: box.x, top: side === 'up' ? whole.top - 6 : whole.bottom + 6 }) : null;
      tr.setSelection(there && there.inside >= 0 ? TextSelection.near(tr.doc.resolve(there.pos), before ? -1 : 1) : TextSelection.create(tr.doc, pos));
    }
    view.dispatch(tr.scrollIntoView());
    view.focus();
  };

  field.addEventListener('input', () => {
    const { tr } = editor.state;
    const pos = position();
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex: field.value });
    tr.setSelection(NodeSelection.create(tr.doc, pos));
    // One history for text and formulas: a structure is a step of its own, letters typed together are one.
    editor.view.dispatch(field.ownStep ? closeHistory(tr) : tr);
  });
  field.history = (what, until) => {
    for (let i = 0; i < (until === undefined ? 1 : 40); i++) if (field.value === until || !editor.commands[what]()) break;
    // It may have been something in the text, or the formula itself.
    const { selection } = editor.state;
    if (!field.isConnected || !(selection instanceof NodeSelection) || selection.from !== getPos()) editor.view.focus();
  };
  field.addEventListener('leave', (event) => leave((event as CustomEvent<Side>).detail));
  field.addEventListener('focusin', () => {
    setActiveField(field);
    const { selection, tr, doc } = editor.state;
    if (selection.from !== position() || !(selection instanceof NodeSelection)) {
      editor.view.dispatch(tr.setSelection(NodeSelection.create(doc, position())));
    }
  });
  field.addEventListener('focusout', () => {
    setActiveField(null, field);
    field.unknown = parse(field.value, field.macros).unknown;
    choose();
  });
  const stopListening = onSettingsChange(load);
  // Capture, because the keys are pressed inside its shadow DOM.
  field.addEventListener('keydown', (event) => {
    const empty = !field.value && field.pending === null;
    const all = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.code === 'KeyA';
    if (empty && (event.key === 'Backspace' || event.key === 'Delete')) {
      const pos = position();
      editor.view.dispatch(closeHistory(editor.state.tr.delete(pos, pos + node.nodeSize)));
      editor.view.focus();
    } else if (all) {
      if (field.pending !== null) field.finish();
      if (!selectZoneInFormula(field)) { selectZone(editor); editor.view.focus(); }
    } else if (handled(event)) { /* done */ } else if (event.key === 'Escape' || event.key === 'Tab' || (event.key === 'Enter' && !event.ctrlKey)) leave('after');
    else return;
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
      const from = coming;
      coming = 'new';
      // At once, but after the editor is done: the next key belongs to the formula already.
      if (!field.hidden && !field.hasCursor) queueMicrotask(() => { if (field.isConnected && !field.hasCursor && dom.classList.contains('selected')) field.enter(from); });
    },
    deselectNode: () => dom.classList.remove('selected'),
    stopEvent: () => true,
    ignoreMutation: () => true,
    destroy() { stopListening(); setActiveField(null, field); },
  };
};

/** The arrow keys go from the text into a formula at the side they come from, and Backspace selects it before it deletes. */
const FormulaKeys = Extension.create({
  name: 'formulaKeys', priority: 900,
  addProseMirrorPlugins: () => [new Plugin({
    // Undo and redo go to where they changed something, also inside a formula.
    appendTransaction(transactions, before, now) {
      if (!transactions.some((tr) => tr.docChanged && tr.getMeta('history$'))) return null;
      const at = before.doc.content.findDiffStart(now.doc.content);
      const formula = at === null ? null : now.doc.nodeAt(at);
      if (!formula || !/^math/.test(formula.type.name) || before.doc.nodeAt(at!)?.type !== formula.type) return null;
      coming = 'kept';
      return now.tr.setSelection(NodeSelection.create(now.doc, at!)).scrollIntoView();
    },
    props: {
      handleKeyDown(view, { key }) {
        const { selection, tr, doc } = view.state;
        coming = key === 'ArrowRight' ? 'start' : key === 'ArrowLeft' ? 'end' : key === 'Backspace' || key === 'Delete' ? 'all'
          : key === 'ArrowUp' || key === 'ArrowDown' ? { x: view.coordsAtPos(selection.head).left, up: key === 'ArrowUp' } : 'new';
        if (coming !== 'all' || !(selection instanceof TextSelection) || !selection.empty) return false;
        const beside = key === 'Backspace' ? selection.$from.nodeBefore : selection.$from.nodeAfter;
        if (beside?.type.name !== 'mathInline') return false;
        view.dispatch(tr.setSelection(NodeSelection.create(doc, selection.from - (key === 'Backspace' ? beside.nodeSize : 0))));
        return true;
      },
      handleDOMEvents: { mousedown() { coming = 'new'; return false; } },
    },
  })],
});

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
  // The formula takes the focus itself.
  editor.chain().insertContent({ type, attrs: { latex } }).command(({ tr }) => {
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
  extensions: [InlineMath, BlockMath, FormulaKeys, ZoneKeys],
  nodes: {
    /** Not in documents: a formula alone, for the editor (ui/formula-picture.ts). */
    formulaPicture({ attrs }, ctx) {
      const formula = `$${toTypst(attrs?.latex ?? '', ctx, !!attrs?.display)}$`;
      return `#page(width: auto, height: auto, margin: 0pt, fill: none, numbering: none, _equation(math.${attrs?.display ? 'display' : 'inline'}(${formula})))
#context page(width: 1pt + calc.max(0pt, _depth(math.${attrs?.display ? 'display' : 'inline'}(${formula}))), height: 1pt, margin: 0pt, numbering: none)[]`;
    },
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
