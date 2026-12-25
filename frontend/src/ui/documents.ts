// The File menu: new, open, save, export.
import type { Editor } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { APP_NAME, FORMAT_VERSION, type ExportFormat, type OpenedFile } from '../../../shared/app.ts';
import type { Action } from '../core/feature.ts';
import type { Generated } from '../core/generate.ts';
import { defaultSettings } from '../core/settings.ts';
import { state, updateSettings } from '../core/state.ts';
import { desktop } from './desktop.ts';
import { chooseFrom, confirmDialog, toast } from './dialog.ts';

export function createDocuments(editor: Editor, produce: () => Generated, onChange: () => void) {
  const content = () => JSON.stringify({ app: APP_NAME, version: FORMAT_VERSION, settings: state.settings, content: editor.getJSON() }, null, 1);
  const suggestedName = () => state.name ?? (state.settings.title || 'Untitled');

  const setFile = (file: { path: string | null; name: string | null; modified: number | null }, dirty: boolean) => {
    Object.assign(state, { path: file.path, name: file.name, modified: file.modified, dirty });
    onChange();
  };

  /** Replaces the open document. Throws, changing nothing, if the file is not a document. */
  function show({ content: text, ...file }: Omit<OpenedFile, 'name'> & { name: string | null }) {
    const parsed = parse(text);
    if (parsed?.content?.type !== 'doc') throw new Error(`This is not a ${APP_NAME} document`);
    if (parsed.version > FORMAT_VERSION) throw new Error(`This document was made with a newer ${APP_NAME}`);
    const doc = editor.schema.nodeFromJSON(parsed.content);
    doc.check();
    // A fresh state, so that undo cannot bring back the previous document.
    editor.view.updateState(EditorState.create({ doc, plugins: editor.state.plugins }));
    updateSettings({ ...defaultSettings(), ...parsed.settings });
    editor.commands.focus('start'); // the editor may add a last empty paragraph here: not a change of the user's
    setFile(file, false);
  }

  const mayDiscard = async () => !state.dirty
    || !!await confirmDialog('Unsaved changes', 'The open document has changes that are not saved. Continue and lose them?', 'Discard changes');

  /** Resolves with whether the document is now safely on disk. */
  async function save(as = false): Promise<boolean> {
    // Typing may go on while saving: only what was sent counts as saved.
    const saved = content();
    const request = { path: as ? null : state.path, suggestedName: suggestedName(), content: saved, expected: state.modified };
    let result = await desktop.save(request);
    if (result.status === 'conflict'
      && await confirmDialog('Replace file?', `"${state.name}" was changed outside ${APP_NAME} since you opened it. Replace it with this version?`, 'Replace')) {
      result = await desktop.save({ ...request, force: true });
    }
    if (result.status !== 'saved') return false;
    setFile(result, content() !== saved);
    toast(`Saved "${result.name}"`);
    return !state.dirty;
  }

  async function open(recentPath?: string) {
    if (!await mayDiscard()) return;
    const file = await desktop.open(recentPath);
    if (file) show(file);
  }

  async function openRecent() {
    const files = await desktop.recent();
    const index = await chooseFrom('Recent documents', files.map(({ name, path }) => ({ text: name, hint: path })), 'No documents yet.');
    if (index !== null) await open(files[index]!.path);
  }

  async function exportAs(format: ExportFormat) {
    const { source, assets } = produce();
    const path = await desktop.exportDocument({ source, assets }, format, suggestedName());
    if (path) toast(`Exported to ${path}`);
  }

  /** Reports failures instead of losing them in a promise. */
  const safely = <A extends unknown[]>(run: (...args: A) => Promise<unknown>) => (...args: A) =>
    void run(...args).catch((error: Error) => toast(error.message, 'error'));

  const saveNow = safely(() => save());
  const saveAs = safely(() => save(true));
  const openNow = safely(() => open());
  const newDocument = safely(async () => {
    if (!await mayDiscard()) return;
    const { lang } = state.settings;
    show({ content: JSON.stringify({ content: { type: 'doc', content: [{ type: 'paragraph' }] }, settings: { lang } }), path: null, name: null, modified: null });
  });

  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return;
    // By position on the keyboard, so that it also works in a Hebrew layout.
    const run = { KeyS: event.shiftKey ? undefined : saveNow, KeyO: event.shiftKey ? undefined : openNow, KeyN: event.shiftKey ? undefined : newDocument, F12: saveAs }[event.code];
    if (!run) return;
    event.preventDefault();
    run();
  });
  desktop.onOpenFile(safely(async (file: OpenedFile) => { if (await mayDiscard()) show(file); }));
  desktop.onSaveAndClose(safely(async () => { if (await save()) desktop.close(); }));

  const menu: Action[][] = [
    [
      { label: 'New', shortcut: 'Mod-n', run: newDocument },
      { label: 'Open…', shortcut: 'Mod-o', run: openNow },
      { label: 'Recent…', run: safely(openRecent) },
      { label: 'Save', shortcut: 'Mod-s', run: saveNow },
      { label: 'Save as…', shortcut: 'Mod-F12', run: saveAs },
    ],
    [
      { label: 'Export PDF…', run: safely(() => exportAs('pdf')) },
      { label: 'Export SVG…', run: safely(() => exportAs('svg')) },
      { label: 'Export Typst source…', run: safely(() => exportAs('typ')) },
    ],
    [{ label: 'Tour of the features', run: safely(async () => { if (await mayDiscard()) show({ ...await desktop.openTour(), name: null }); }) }],
  ];
  return { menu };
}

function parse(text: string) {
  try { return JSON.parse(text); } catch { return null; }
}
