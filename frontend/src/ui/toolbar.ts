// The formatting toolbar and the Insert menu, generated from the features.
import type { Editor } from '@tiptap/core';
import { FONTS } from '../core/settings.ts';
import { blockAttr, setBlock } from '../features/text.ts';
import { features } from '../features/index.ts';
import type { Action } from '../core/feature.ts';
import { h, keepFocus, shortcutText } from './dom.ts';
import { createControl } from './form.ts';

const tooltip = ({ label, shortcut }: Action) => (shortcut ? `${label} (${shortcutText(shortcut)})` : label);

export function createToolbar(editor: Editor): HTMLElement {
  const refreshers: (() => void)[] = [];
  const undoable = (label: string, icon: string, name: 'undo' | 'redo') =>
    h('button', { type: 'button', title: label, onmousedown: keepFocus, onclick: () => editor.chain().focus()[name]().run() }, icon);

  const select = (label: string, options: [string, string][], read: () => string, write: (value: string) => void) => {
    const element = h('select', { title: label, 'aria-label': label, onchange: () => write(element.value) }, ...options.map(([value, text]) => h('option', { value }, text)));
    refreshers.push(() => {
      const value = read();
      element.value = value;
      // Show values that came from elsewhere, such as pasted text.
      if (element.value !== value) { element.append(h('option', { value }, value)); element.value = value; }
    });
    return element;
  };

  const style = select('Paragraph style', [['0', 'Normal text'], ['1', 'Heading 1'], ['2', 'Heading 2'], ['3', 'Heading 3'], ['4', 'Heading 4'], ['5', 'Heading 5'], ['6', 'Heading 6']],
    () => (editor.isActive('heading') ? String(editor.getAttributes('heading').level) : '0'),
    (value) => (value === '0' ? editor.chain().focus().setParagraph().run() : editor.chain().focus().setHeading({ level: +value as 1 }).run()));
  const font = select('Font', [['', 'Document font'], ...FONTS.map((name): [string, string] => [name, name])],
    () => (editor.getAttributes('textStyle').fontFamily ?? '').replace(/["']/g, ''),
    (value) => (value ? editor.chain().focus().setFontFamily(value).run() : editor.chain().focus().unsetFontFamily().run()));
  const size = select('Font size', [['', 'Size'], ...[8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48].map((n): [string, string] => [`${n}pt`, String(n)])],
    () => editor.getAttributes('textStyle').fontSize ?? '',
    (value) => (value ? editor.chain().focus().setFontSize(value).run() : editor.chain().focus().unsetFontSize().run()));
  const spacing = select('Line spacing', [['', 'Line spacing'], ...['1', '1.15', '1.5', '2', '2.5', '3'].map((n): [string, string] => [n, `× ${n}`])],
    () => String(blockAttr(editor, 'spacing') ?? ''), (value) => setBlock(editor, { spacing: value ? +value : null }));

  const colour = (label: string, read: () => string, write: (value: string) => void) => {
    const control = createControl({ key: label, label, type: 'color', default: '' }, '', (value) => write(String(value)));
    refreshers.push(() => { if (document.activeElement !== control.input) control.set(/^#[\da-f]{6}$/i.test(read()) ? read() : ''); });
    return control.element;
  };
  // No .focus() here: it would close the colour picker while it is being dragged.
  const colours = [
    colour('Text', () => editor.getAttributes('textStyle').color ?? '', (v) => (v ? editor.chain().setColor(v).run() : editor.chain().unsetColor().run())),
    colour('Highlight', () => editor.getAttributes('highlight').color ?? '', (v) => (v ? editor.chain().setHighlight({ color: v }).run() : editor.chain().unsetHighlight().run())),
    colour('Paragraph', () => blockAttr(editor, 'fill') ?? '', (v) => {
      editor.chain().updateAttributes('paragraph', { fill: v }).updateAttributes('heading', { fill: v }).run();
    }),
  ];

  const actions = features.flatMap((feature) => feature.toolbar ?? []).map((action) => {
    const button = h('button', { type: 'button', title: tooltip(action), 'aria-label': action.label, html: action.icon, onmousedown: keepFocus, onclick: () => action.run(editor) });
    if (action.isActive) refreshers.push(() => button.classList.toggle('active', action.isActive!(editor)));
    return button;
  });

  const bar = h('div', { class: 'toolbar', role: 'toolbar' },
    undoable('Undo (Ctrl+Z)', '↶', 'undo'), undoable('Redo (Ctrl+Y)', '↷', 'redo'), style, font, size, ...actions, spacing, ...colours);
  const refresh = () => refreshers.forEach((run) => run());
  editor.on('transaction', refresh);
  refresh();
  return bar;
}

/** A drop-down of actions. */
export function createMenu(label: string, groups: Action[][], editor: Editor): HTMLElement {
  const menu = h('details', { class: 'menu' }, h('summary', { onmousedown: keepFocus }, label),
    h('div', { class: 'menu-items' }, ...groups.filter((group) => group.length).map((group) => h('div', { class: 'menu-group' }, ...group.map((action) =>
      h('button', { type: 'button', onmousedown: keepFocus, onclick: () => { menu.open = false; action.run(editor); } },
        h('span', { class: 'menu-icon' }, action.icon ?? ''), h('span', {}, action.label), h('kbd', {}, shortcutText(action.shortcut))))))));
  document.addEventListener('pointerdown', (event) => { if (!menu.contains(event.target as globalThis.Node)) menu.open = false; });
  menu.addEventListener('keydown', (event) => { if (event.key === 'Escape') menu.open = false; });
  return menu;
}

export const insertGroups = () => features.map((feature) => feature.insert ?? []);
