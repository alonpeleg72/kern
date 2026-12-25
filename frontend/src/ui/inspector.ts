// The options bar: shows the settings of whatever the cursor is in, generated from each feature's `config`.
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { features } from '../features/index.ts';
import { h, keepFocus } from './dom.ts';
import { createControl, type Control } from './form.ts';

const configs = Object.assign({}, ...features.map((feature) => feature.config)) as NonNullable<(typeof features)[number]['config']>;

interface Found { type: string; pos: number; attrs: Record<string, any> }

/** Configurable nodes around the cursor, innermost first. */
function surrounding(editor: Editor): Found[] {
  const { selection } = editor.state;
  const found: Found[] = [];
  if (selection instanceof NodeSelection) found.push({ type: selection.node.type.name, pos: selection.from, attrs: selection.node.attrs });
  for (let depth = selection.$from.depth; depth > 0; depth--) {
    const node = selection.$from.node(depth);
    found.push({ type: node.type.name, pos: selection.$from.before(depth), attrs: node.attrs });
  }
  return found.filter(({ type }) => configs[type]);
}

export function createInspector(editor: Editor): HTMLElement {
  const element = h('div', { class: 'inspector', hidden: true });
  let shown = '';
  let controls: { index: number; key: string; control: Control }[] = [];
  let current: Found[] = [];

  function update() {
    current = surrounding(editor);
    const key = current.map(({ type, pos }) => `${type}@${pos}`).join();
    element.hidden = !current.length;
    if (key !== shown) {
      // While typing in a control the document changes under it, but the nodes stay the same.
      shown = key;
      controls = [];
      element.replaceChildren(...current.map(({ type, attrs }, index) => {
        const { title, fields, actions = [] } = configs[type]!;
        return h('div', { class: 'inspector-row' }, h('strong', {}, title),
          ...fields.map((field) => {
            const control = createControl(field, attrs[field.key] ?? field.default, (value) => {
              const { pos } = current[index]!;
              editor.commands.command(({ tr }) => !!tr.setNodeAttribute(pos, field.key, value));
            });
            controls.push({ index, key: field.key, control });
            return control.element;
          }),
          ...actions.map(({ label, icon, run }) => h('button', { type: 'button', title: label, onmousedown: keepFocus, onclick: () => run(editor) }, icon ?? label)));
      }));
      return;
    }
    for (const { index, key: field, control } of controls) {
      if (document.activeElement !== control.input) control.set(current[index]!.attrs[field]);
    }
  }
  editor.on('transaction', update);
  update();
  return element;
}
