// Puts the pieces together.
import { Editor, Extension } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { MathfieldElement } from 'mathlive';
import 'mathlive/fonts.css';
import { APP_NAME } from '../../shared/app.ts';
import type { DocNode } from './core/feature.ts';
import { generate } from './core/generate.ts';
import { SETTING_FIELDS } from './core/settings.ts';
import { onSettingsChange, state, updateSettings } from './core/state.ts';
import { features } from './features/index.ts';
import { editBibliography } from './features/references.ts';
import './fonts.css';
import './style.css';
import { openDialog, promptForm } from './ui/dialog.ts';
import { desktop } from './ui/desktop.ts';
import { createDocuments } from './ui/documents.ts';
import { h, shortcutText } from './ui/dom.ts';
import { createInspector } from './ui/inspector.ts';
import { createMathBar } from './ui/math-bar.ts';
import { createPreview } from './ui/preview.ts';
import { createMenu, createToolbar, insertGroups } from './ui/toolbar.ts';

MathfieldElement.fontsDirectory = null; // loaded by fonts.css
MathfieldElement.soundsDirectory = null;

const allActions = features.flatMap((feature) => [...(feature.toolbar ?? []), ...(feature.insert ?? [])]);
const Shortcuts = Extension.create({
  name: 'shortcuts', priority: 900,
  addKeyboardShortcuts() {
    return Object.fromEntries(allActions.filter((action) => action.shortcut).map((action) =>
      [action.shortcut!, () => { action.run(this.editor); return true; }]));
  },
});

const paper = h('div', { class: 'paper' });
const editor = new Editor({
  element: paper,
  extensions: [...features.flatMap((feature) => feature.extensions ?? []), Shortcuts],
  editorProps: { attributes: { 'aria-label': 'Document', spellcheck: 'true' } },
});

const produce = () => generate(editor.getJSON() as DocNode, state.settings, features);
const preview = createPreview(produce, (index) => {
  let position = 0;
  editor.state.doc.forEach((_, offset, i) => { if (i === index) position = offset; });
  editor.view.dispatch(editor.state.tr.setSelection(Selection.near(editor.state.doc.resolve(position + 1))).scrollIntoView());
  editor.view.focus();
});

const title = h('span', { class: 'document-name', dir: 'auto' });
const showTitle = () => {
  title.textContent = `${state.name ?? 'Untitled'}${state.dirty ? ' •' : ''}`;
  desktop.setState({ name: state.name, dirty: state.dirty });
};
const documents = createDocuments(editor, produce, showTitle);

function applySettings() {
  const { lang, font, hebrewFont, fontSize, pageFill, headingNumbering, numberEquations } = state.settings;
  paper.dir = lang === 'he' ? 'rtl' : 'ltr';
  paper.dataset.lang = lang;
  paper.style.setProperty('--font', `"${font}", "${hebrewFont}"`);
  paper.style.setProperty('--size', `${fontSize}pt`);
  paper.style.background = pageFill || '';
  paper.classList.toggle('number-headings', !!headingNumbering);
  paper.classList.toggle('number-equations', numberEquations);
  preview.refresh();
}
const changed = () => { state.dirty = true; showTitle(); };
onSettingsChange(() => { applySettings(); changed(); });
editor.on('update', () => { changed(); preview.refresh(); });

async function editSettings() {
  const values = await promptForm('Document settings', SETTING_FIELDS, state.settings);
  if (values) updateSettings(values);
}
const showHelp = () => void openDialog('Shortcuts', () => [h('table', { class: 'help' }, ...[
  ...allActions.filter((action) => action.shortcut).map(({ label, shortcut }) => [label, shortcutText(shortcut)]),
  ['Formula while typing', '$x^2$'], ['Heading while typing', '# text'], ['List while typing', '- text  or  1. text'], ['Code while typing', '```'],
].map(([label, keys]) => h('tr', {}, h('td', {}, label), h('td', {}, h('kbd', {}, keys)))))]);

const viewButton = h('button', { type: 'button', onclick: () => {
  const on = viewButton.classList.toggle('active');
  preview.showSource(on);
} }, 'Typst source');
const paneButton = h('button', { type: 'button', class: 'active', onclick: () => {
  main.classList.toggle('no-preview', !paneButton.classList.toggle('active'));
} }, 'Preview');

const main = h('main', {}, h('section', { class: 'desk' }, paper), preview.element);
document.querySelector('#app')!.append(
  h('header', { class: 'top' },
    h('img', { src: '/logo.png', alt: '' }), h('strong', {}, APP_NAME),
    createMenu('File', documents.menu, editor), createMenu('Insert', insertGroups(), editor),
    h('button', { type: 'button', onclick: () => void editSettings() }, 'Document'),
    h('button', { type: 'button', onclick: () => void editBibliography() }, 'Bibliography'),
    h('button', { type: 'button', onclick: showHelp }, 'Shortcuts'),
    title, preview.status, viewButton, paneButton),
  createToolbar(editor), createMathBar(), createInspector(editor), main);
applySettings();
showTitle();
editor.commands.focus();
desktop.ready();

if (import.meta.env.DEV) Object.assign(window, { editor, produce });
