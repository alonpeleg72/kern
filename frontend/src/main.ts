// Puts the pieces together.
import { Editor, Extension } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { goToNext, isFormula } from './features/editing.ts';
import { APP_NAME, type Defaults } from '../../shared/app.ts';
import type { Action, DocNode } from './core/feature.ts';
import { generate } from './core/generate.ts';
import { defaults, fullPreamble, loadDefaults, newSettings, pickDefaults } from './core/defaults.ts';
import { SETTING_FIELDS, defaultSettings } from './core/settings.ts';
import { onSettingsChange, state, updateSettings } from './core/state.ts';
import { languageDirection } from './core/languages.ts';
import { features } from './features/index.ts';
import { editBibliography } from './features/references.ts';
import { languageNow } from './features/text.ts';
import './fonts.css';
import './style.css';
import { openDialog, promptForm, toast } from './ui/dialog.ts';
import { desktop } from './ui/desktop.ts';
import { listenEverywhere, showCommands } from './ui/commands.ts';
import { createDocuments } from './ui/documents.ts';
import { createFindBar } from './ui/find-bar.ts';
import { goTo } from './ui/go-to.ts';
import { h, shortcutText } from './ui/dom.ts';
import { createInspector } from './ui/inspector.ts';
import { createLyxFiles } from './ui/lyx-files.ts';
import { MathField } from './math/field.ts';
import { createMathBar } from './ui/math-bar.ts';
import { CHORDS } from './ui/math-keys.ts';
import { createPreview } from './ui/preview.ts';
import { createMenu, createToolbar, insertGroups } from './ui/toolbar.ts';
import { createZoom } from './ui/zoom.ts';

customElements.define('math-field', MathField);

try { loadDefaults(await desktop.defaults()); } catch (error) { toast(`Your defaults could not be read: ${(error as Error).message}`, 'error'); }
Object.assign(state.settings, newSettings());

const allActions = features.flatMap((feature) => [...(feature.toolbar ?? []), ...(feature.insert ?? []), ...(feature.commands ?? [])]);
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

const produce = () => generate(editor.getJSON() as DocNode, { ...state.settings, latexPreamble: fullPreamble(state.settings) }, features);
const preview = createPreview(produce, (index) => {
  if (view === 'pages') setView('both');
  let position = 0;
  editor.state.doc.forEach((_, offset, i) => { if (i === index) position = offset; });
  editor.view.dispatch(editor.state.tr.setSelection(Selection.near(editor.state.doc.resolve(position + 1))).scrollIntoView());
  editor.view.focus();
});

const title = h('span', { class: 'document-name', dir: 'auto' });
const showTitle = () => {
  title.textContent = `${state.name ?? 'Untitled'}${state.dirty ? ' •' : ''}`;
  title.title = documents.recoveryFile() ? `Recovery copy: ${documents.recoveryFile()}` : '';
  desktop.setState({ name: state.name, dirty: state.dirty });
};
const documents = createDocuments(editor, produce, showTitle, preview.opened);

function applyLanguage() {
  paper.dir = languageDirection(languageNow(editor.state.doc));
  paper.classList.toggle('long', editor.state.doc.childCount > 150);
}
function applySettings() {
  const { font, hebrewFont, fontSize, pageFill, headingNumbering, numberEquations } = state.settings;
  applyLanguage();
  editor.view.dispatch(editor.state.tr); // theorems may have another name now
  paper.style.setProperty('--font', `"${font}", "New Computer Modern", "${hebrewFont}"`);
  paper.style.setProperty('--size', `${fontSize}pt`);
  paper.style.background = pageFill || '';
  paper.classList.toggle('number-headings', !!headingNumbering);
  paper.classList.toggle('number-equations', numberEquations);
  preview.refresh();
}
const changed = () => { state.dirty = true; showTitle(); documents.changed(); };
onSettingsChange(() => { applySettings(); changed(); });
editor.on('update', () => { applyLanguage(); changed(); preview.refresh(); });

async function editSettings() {
  const fields = { ...SETTING_FIELDS, 'LaTeX preamble': [...SETTING_FIELDS['LaTeX preamble'], MY_PREAMBLE] };
  const button = (label: string, title: string, onclick: () => void) => h('button', { type: 'button', title, onclick }, label);
  const values = await promptForm('Document settings', fields, { ...state.settings, myPreamble: defaults.preamble }, 'OK', (current, set) => [
    button('Make these my defaults', 'New documents will start with these settings, except the title, the date and this document\'s preamble', () =>
      void saveDefaults({ settings: pickDefaults(current) }).then((saved) => { if (saved) toast('New documents will start with these settings'); })),
    button('Use my defaults', 'Give this document the settings new documents start with', () => {
      const { author, ...settings } = pickDefaults(newSettings());
      set(author ? { ...settings, author } : settings);
    }),
    button('Original settings', 'Give this document the settings Kern came with', () => { const { author: _, ...settings } = pickDefaults(defaultSettings()); set(settings); }),
  ]);
  if (!values) return;
  const { myPreamble, ...settings } = values;
  // At once: until then the change would not count as unsaved, and could go to another document opened meanwhile.
  updateSettings(settings);
  if (myPreamble !== defaults.preamble && await saveDefaults({ preamble: myPreamble })) defaultsChanged();
}
/** Macros are taught to formulas, and the pages are made anew, as after a change of the settings; the document itself did not change. */
function defaultsChanged() {
  const { dirty } = state;
  updateSettings({});
  state.dirty = dirty;
  showTitle();
}
const MY_PREAMBLE = { key: 'myPreamble', label: 'Mine, in every document', type: 'textarea', default: '' } as const;
async function saveDefaults(changes: Partial<Defaults>): Promise<boolean> {
  try {
    await desktop.setDefaults({ ...defaults, ...changes });
    Object.assign(defaults, changes);
    return true;
  } catch (error) {
    toast(`Your defaults could not be saved: ${(error as Error).message}`, 'error');
    return false;
  }
}
const findBar = createFindBar(editor);
/** The text must be on screen for these. */
const inEditor = (run: () => unknown) => () => { if (view === 'pages') setView('both'); void run(); };
const nextFormula = (back: boolean) => inEditor(() => { goToNext(isFormula, back)(editor.state, editor.view.dispatch); if (!editor.isActive('mathInline') && !editor.isActive('mathBlock')) editor.view.focus(); });
/** These work wherever the cursor is, also in a formula. */
const everywhere: Action[] = [
  { label: 'Find…', shortcut: 'Mod-f', run: inEditor(() => findBar.open(false)) },
  // Cmd+H hides an app on a Mac.
  { label: 'Find and replace…', shortcut: /Mac/.test(navigator.platform) ? undefined : 'Mod-h', run: inEditor(() => findBar.open(true)) },
  { label: 'Find the next one', shortcut: 'F3', run: inEditor(() => findBar.step()) },
  { label: 'Find the one before', shortcut: 'Shift-F3', run: inEditor(() => findBar.step(true)) },
  { label: 'Go to…', shortcut: 'Mod-g', run: inEditor(() => goTo(editor)) },
  { label: 'All commands…', shortcut: 'Mod-Shift-p', run: inEditor(() => showCommands(editor, everywhere.filter(({ label }) => label !== 'All commands…'), menuActions())) },
  { label: 'Next formula', shortcut: 'F6', run: nextFormula(false) },
  { label: 'Previous formula', shortcut: 'Shift-F6', run: nextFormula(true) },
];
const menuActions = (): Action[] => [
  ...documents.menu.flat(),
  { label: 'Document settings…', run: () => void editSettings() }, { label: 'Edit the bibliography…', run: () => void editBibliography() },
  { label: 'Shortcuts', run: showHelp }, { label: 'LyX shortcuts and macros…', run: () => lyxFiles.show() },
  ...Object.entries(VIEWS).map(([name, [label, key]]) => ({ label: `View: ${label.toLowerCase()}`, shortcut: key, run: () => setView(name as View) })),
  { label: 'View: Typst source', run: () => viewButton.click() }, { label: 'Dark or light theme', run: () => themeButton.click() },
];
const lyxFiles = createLyxFiles(editor, [...allActions, ...everywhere], saveDefaults, defaultsChanged);
listenEverywhere(everywhere, editor); // after the user's own LyX shortcuts, which come first
const showHelp = () => void openDialog('Shortcuts', (close) => [h('p', {}, 'Used to your own LyX shortcuts? ',
  h('button', { type: 'button', onclick: () => { close(null); lyxFiles.show(); } }, 'Add your LyX files…')), h('table', { class: 'help' }, ...[
  ...[...everywhere, ...allActions].filter((action) => action.shortcut).map(({ label, shortcut }) => [label, shortcutText(shortcut)]),
  ...Object.values(VIEWS).map(([label, key]) => [`View: ${label.toLowerCase()}`, key]),
  ['Larger, smaller, normal size', ['+', '−', '0'].map((key) => `${shortcutText('Mod')}+${key}`).join('   ')], ['Larger or smaller with the mouse', `${shortcutText('Mod')}+wheel`],
  ...Object.entries(CHORDS).map(([code, [label]]) => [`In a formula: ${label.toLowerCase()}`, `Alt+M  ${code.replace(/^(Key|Digit)/, '').replace('Minus', '-')}`]),
  ['In a formula: Greek letter', 'Alt+M  G  a'], ['In a formula: leave this part', 'Space'],
  ['In a formula: put a command around the selection', '\\overbrace  Space'], ['Select this part, then the one around it', shortcutText('Mod-a')],
  ['Formula while typing', '$x^2$'], ['Heading while typing', '# text'], ['List while typing', '- text  or  1. text'], ['Code while typing', '```'],
].map(([label, keys]) => h('tr', {}, h('td', {}, label), h('td', {}, h('kbd', {}, keys)))))]);

const viewButton = h('button', { type: 'button', onclick: () => {
  const on = viewButton.classList.toggle('active');
  preview.showSource(on);
  if (on && view === 'editor') setView('both');
} }, 'Typst source');
// What is on screen: the editor, the typeset pages, or both side by side.
const VIEWS = { editor: ['Editor', 'F7'], both: ['Side by side', 'F8'], pages: ['Pages', 'F9'] } as const;
type View = keyof typeof VIEWS;
let view: View = 'both';
const viewButtons = Object.entries(VIEWS).map(([name, [label, key]]) =>
  h('button', { type: 'button', title: key, onclick: () => setView(name as View) }, label));

function setView(next: View) {
  view = next;
  localStorage.setItem('view', view);
  document.querySelector<HTMLElement>('#app')!.dataset.view = view;
  Object.keys(VIEWS).forEach((name, i) => {
    viewButtons[i]!.classList.toggle('active', name === view);
    viewButtons[i]!.setAttribute('aria-pressed', String(name === view));
  });
  if (view === 'pages') preview.element.focus();
  else editor.commands.focus();
}
window.addEventListener('keydown', (event) => {
  const next = Object.keys(VIEWS).find((name) => VIEWS[name as View][1] === event.key) as View | undefined;
  if (!next || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  setView(next);
}, { capture: true });

// Colours. Dark unless chosen otherwise; the typeset pages can stay white. Files and exports are not affected.
const colours = document.documentElement.dataset;
const themeButton = h('button', { type: 'button', onclick: () => setColours(colours.theme === 'dark' ? 'light' : 'dark', colours.pages!) });
const pagesButton = h('button', { type: 'button', class: 'dark-only', title: 'Show the typeset pages dark too. Exports are always as designed.',
  onclick: () => setColours(colours.theme!, colours.pages === 'dark' ? 'light' : 'dark') }, 'Dark pages');

function setColours(theme: string, pages: string) {
  colours.theme = theme;
  colours.pages = pages;
  localStorage.setItem('theme', theme);
  localStorage.setItem('dark-pages', pages);
  themeButton.textContent = theme === 'dark' ? '☀' : '☾';
  themeButton.title = theme === 'dark' ? 'Light theme' : 'Dark theme';
  themeButton.setAttribute('aria-label', themeButton.title);
  pagesButton.classList.toggle('active', pages === 'dark');
  pagesButton.setAttribute('aria-pressed', String(pages === 'dark'));
  desktop.setTheme(theme === 'light' ? 'light' : 'dark');
  preview.recolour();
}
setColours(localStorage.getItem('theme') === 'light' ? 'light' : 'dark', localStorage.getItem('dark-pages') === 'light' ? 'light' : 'dark');

const desk = h('section', { class: 'desk' }, paper);
const main = h('main', {}, desk, preview.element, findBar.element);
document.querySelector('#app')!.append(
  h('header', { class: 'top' },
    h('img', { src: '/logo.png', alt: '' }), h('strong', {}, APP_NAME),
    createMenu('File', [...documents.menu, [{ label: 'LyX shortcuts and macros…', run: lyxFiles.show }]], editor), createMenu('Edit', [everywhere.slice(0, 2), everywhere.slice(4, 6), features.find(({ name }) => name === 'editing')!.commands!], editor), createMenu('Insert', insertGroups(), editor),
    h('button', { type: 'button', onclick: () => void editSettings() }, 'Document'),
    h('button', { type: 'button', onclick: () => void editBibliography() }, 'Bibliography'),
    h('button', { type: 'button', onclick: showHelp }, 'Shortcuts'),
    title, preview.status, pagesButton, themeButton, viewButton, createZoom(editor.view, desk, preview.element), h('div', { class: 'views', role: 'group', 'aria-label': 'View' }, ...viewButtons)),
  createToolbar(editor), createMathBar(), createInspector(editor), main);
applySettings();
showTitle();
const savedView = localStorage.getItem('view');
setView(savedView && savedView in VIEWS ? savedView as View : 'both');
desktop.ready();

if (import.meta.env.DEV) Object.assign(window, { editor, produce, lyxFiles });
