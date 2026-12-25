// Interactive formulas. MathLive does the editing (type \alpha, / for fractions, ^ and _);
// core/latex.ts translates its LaTeX to Typst.
import { InputRule, Node, mergeAttributes, type Editor, type NodeViewRenderer } from '@tiptap/core';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { MathfieldElement } from 'mathlive';
import { LABEL_FIELD, fieldAttributes, jsonAttribute, type Feature, type Field } from '../core/feature.ts';
import { math as toTypst } from '../core/generate.ts';
import { setActiveField } from '../ui/math-bar.ts';

const BLOCK_FIELDS: Field[] = [
  { key: 'numbered', label: 'Number', type: 'select', default: 'auto', options: [['auto', 'As in document settings'], ['yes', 'Always'], ['no', 'Never']] },
  LABEL_FIELD,
];

const formulaView = (display: boolean): NodeViewRenderer => ({ node: initial, editor, getPos }) => {
  let node = initial;
  const dom = document.createElement(display ? 'div' : 'span');
  dom.className = display ? 'math-block' : 'math-inline';
  const field = document.createElement('math-field') as MathfieldElement;
  field.dir = 'ltr';
  field.defaultMode = display ? 'math' : 'inline-math';
  field.mathVirtualKeyboardPolicy = 'manual';
  field.smartFence = true;
  field.value = node.attrs.latex;
  dom.append(field);

  const position = () => getPos() ?? 0;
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
  field.addEventListener('focusout', () => setActiveField(null, field));
  // Capture, because MathLive handles keys inside its shadow DOM.
  field.addEventListener('keydown', (event) => {
    const empty = !field.value;
    const insideTable = /\\begin\{/.test(field.value);
    if (event.key === 'Escape' || (event.key === 'Enter' && !event.ctrlKey && !insideTable)) leave('after');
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
      node = updated;
      if (field.value !== node.attrs.latex) field.setValue(node.attrs.latex, { silenceNotifications: true });
      return true;
    },
    selectNode() {
      dom.classList.add('selected');
      if (!field.hasFocus()) requestAnimationFrame(() => field.isConnected && dom.classList.contains('selected') && field.focus());
    },
    deselectNode: () => dom.classList.remove('selected'),
    stopEvent: () => true,
    ignoreMutation: () => true,
    destroy: () => setActiveField(null, field),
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

function insertFormula(editor: Editor, type: 'mathInline' | 'mathBlock') {
  const { from, to } = editor.state.selection;
  const latex = editor.state.doc.textBetween(from, to, ' ');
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
  extensions: [InlineMath, BlockMath],
  nodes: {
    mathInline: (node, ctx) => `$${toTypst(node.attrs?.latex ?? '', ctx)}$`,
    mathBlock(node, ctx) {
      const body = `$ ${toTypst(node.attrs?.latex ?? '', ctx)} $`;
      const { numbered } = node.attrs ?? {};
      // A referenced equation needs a number to be called by.
      const wanted = ctx.isReferenced(node) || numbered === 'yes' || (ctx.settings.numberEquations && numbered !== 'no');
      const equation = wanted === ctx.settings.numberEquations ? body
        : `#math.equation(block: true, numbering: ${wanted ? '"(1)"' : 'none'}, ${body})`;
      return equation + ctx.label(node);
    },
  },
  config: { mathBlock: { title: 'Equation', fields: BLOCK_FIELDS } },
  insert: [
    { label: 'Inline formula', icon: '𝑥', shortcut: 'Mod-m', run: (editor) => insertFormula(editor, 'mathInline') },
    { label: 'Display formula', icon: '∑', shortcut: 'Mod-Shift-m', run: (editor) => insertFormula(editor, 'mathBlock') },
  ],
};
