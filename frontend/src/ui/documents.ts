// The File menu: new, open, save, export.
import type { Editor } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { APP_NAME, FORMAT_VERSION, type ExportFormat, type OpenedFile } from '../../../shared/app.ts';
import type { Action } from '../core/feature.ts';
import type { Generated } from '../core/generate.ts';
import { importTypst } from '../core/import-typst.ts';
import { importLyx } from '../lyx/import.ts';
import { isLyx } from '../lyx/read.ts';
import { documentNamed, documentOpened, withPictures } from '../core/pictures.ts';
import { newSettings, settingsFromFile, settingsToSave } from '../core/defaults.ts';
import { state, updateSettings } from '../core/state.ts';
import { desktop } from './desktop.ts';
import { chooseFrom, confirmDialog, showNotices, toast, toastLater } from './dialog.ts';

/** A recovery file is written this long after the last change, and at least every MAX_WAIT while typing goes on. */
const AUTOSAVE_DELAY = 2_000;
const MAX_WAIT = 10_000;
const time = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export function createDocuments(editor: Editor, produce: () => Generated, onChange: () => void, onOpen: () => void) {
  const content = () => JSON.stringify({ app: APP_NAME, version: FORMAT_VERSION, settings: settingsToSave(state.settings), content: editor.getJSON() }, null, 1);
  const suggestedName = () => state.name ?? (state.settings.title || 'Untitled');

  // Autosave. Everything that touches the recovery file waits in one line.
  let line: Promise<unknown> = Promise.resolve();
  const inLine = <T>(run: () => Promise<T>): Promise<T> => {
    const result = line.then(run);
    line = result.catch(() => {});
    return result;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waitingSince = 0;
  let saving = 0;
  let failed = false;
  let recoveryFile: string | null = null;

  const autosave = () => {
    clearTimeout(timer);
    timer = undefined;
    if (saving) return schedule();
    void inLine(async () => {
      if (!state.dirty || saving) return;
      try {
        const file = await desktop.autosave(state.path, content());
        const isNew = recoveryFile !== file;
        recoveryFile = file;
        if (isNew) toastLater(`Not saved yet. A recovery copy is kept in ${file}`, () => state.path === null && recoveryFile === file, 6000);
        failed = false;
      } catch (error) {
        if (!failed) toast(`No recovery copy could be kept: ${(error as Error).message}`, 'error');
        failed = true;
      }
      onChange();
    });
  };
  function schedule() {
    const now = Date.now();
    if (timer === undefined) waitingSince = now;
    clearTimeout(timer);
    timer = setTimeout(autosave, Math.max(0, Math.min(AUTOSAVE_DELAY, waitingSince + MAX_WAIT - now)));
  }
  window.addEventListener('blur', () => { if (timer !== undefined) autosave(); });

  /** The recovery file of the document that was open is done with. */
  const finishRecovery = (outcome: 'saved' | 'discarded', next?: string) => {
    recoveryFile = next ?? null;
    return inLine(() => desktop.finishRecovery(outcome, next));
  };

  const setFile = (file: { path: string | null; name: string | null; modified: number | null }, dirty: boolean) => {
    Object.assign(state, { path: file.path, name: file.name, modified: file.modified, dirty });
    documentNamed(file.name);
    onChange();
  };

  /** Replaces the open document. Throws, changing nothing, if the file is not a document. */
  function show({ content: text, assets, recoveries: _, recoveredFrom, ...file }: Omit<OpenedFile, 'name'> & { name: string | null }) {
    const imported = assets ? (isLyx(text) ? importLyx : importTypst)(text, assets) : null;
    const parsed = imported ?? parse(text);
    if (parsed?.content?.type !== 'doc') throw new Error(`This is not a ${APP_NAME} document`);
    if (parsed.version > FORMAT_VERSION) throw new Error(`This document was made with a newer ${APP_NAME}`);
    const doc = editor.schema.nodeFromJSON(parsed.content);
    doc.check();
    onOpen();
    documentOpened(file.name);
    // A fresh state, so that undo cannot bring back the previous document.
    editor.view.updateState(EditorState.create({ doc, plugins: editor.state.plugins }));
    updateSettings(settingsFromFile(parsed.settings));
    editor.commands.focus('start'); // the editor may add a last empty paragraph here: not a change of the user's
    void finishRecovery('discarded', recoveredFrom);
    setFile(file, !!recoveredFrom);
    if (recoveredFrom) toast('Unsaved work restored. Save to keep it.', 'info', 6000);
    if (imported?.notices) void showNotices(state.name ?? '', imported.notices);
    else if (imported) toast(imported.raw ? 'Opened as a new document. What has no counterpart here is in Typst blocks.' : 'Opened as a new document.');
  }

  /** If there is unsaved work for a document being opened, asks which of the two to open. */
  async function withRecovery(file: OpenedFile): Promise<OpenedFile | null> {
    const found = file.recoveries ?? [];
    if (!found.length) return file;
    const index = await chooseFrom(`"${file.name}" has unsaved work`, [
      ...found.map(({ file: path, modified }) => ({ text: `Restore the unsaved work of ${time(modified)}`, hint: path })),
      { text: `Open the version saved ${time(file.modified!)}`, hint: 'The unsaved work goes to the recycle bin' },
    ], '');
    if (index === null) return null;
    if (index < found.length) return desktop.openRecovery(found[index]!.file);
    await desktop.discardRecoveries(found.map(({ file: path }) => path));
    return file;
  }

  /** Offers all unsaved work there is. */
  async function recover() {
    const found = await desktop.recoveries();
    const index = await chooseFrom('Recover unsaved work', found.map(({ name, file, modified, savedAt }) => ({
      text: `${name} – ${time(modified)}`, hint: `${savedAt ? `Last saved ${time(savedAt)}` : 'Never saved'} · ${file}`,
    })), 'There is no unsaved work to recover.');
    if (index !== null && await mayDiscard()) show(await desktop.openRecovery(found[index]!.file));
  }

  const mayDiscard = async () => !state.dirty
    || !!await confirmDialog('Unsaved changes', 'The open document has changes that are not saved. Continue without saving them?', 'Discard changes');

  /** Resolves with whether the document is now safely on disk. */
  async function save(as = false): Promise<boolean> {
    saving++;
    try { return await inLine(() => saveInLine(as)); } finally { saving--; }
  }
  async function saveInLine(as: boolean): Promise<boolean> {
    // Typing may go on while saving: only what was sent counts as saved.
    const saved = content();
    const request = { path: as ? null : state.path, suggestedName: suggestedName(), content: saved, expected: state.modified };
    let result = await desktop.save(request);
    if (result.status === 'conflict'
      && await confirmDialog('Replace file?', `"${state.name}" was changed outside ${APP_NAME} since you opened it. Replace it with this version?`, 'Replace')) {
      result = await desktop.save({ ...request, force: true });
    }
    if (result.status !== 'saved') return false;
    recoveryFile = null;
    await desktop.finishRecovery('saved').catch(() => {}); // the document itself is safe
    setFile(result, content() !== saved);
    if (state.dirty) schedule();
    toast(`Saved "${result.name}"`);
    return !state.dirty;
  }

  async function open(recentPath?: string) {
    if (!await mayDiscard()) return;
    const file = await desktop.open(recentPath);
    const chosen = file && await withRecovery(file);
    if (chosen) show(chosen);
  }

  async function openRecent() {
    const files = await desktop.recent();
    const index = await chooseFrom('Recent documents', files.map(({ name, path }) => ({ text: name, hint: path })), 'No documents yet.');
    if (index !== null) await open(files[index]!.path);
  }

  async function exportAs(format: ExportFormat) {
    const { source, assets } = await withPictures(produce, desktop.latex);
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
    show({ content: JSON.stringify({ content: { type: 'doc', content: [{ type: 'paragraph' }] }, settings: newSettings() }), path: null, name: null, modified: null });
  });

  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return;
    // By position on the keyboard, so that it also works in a Hebrew layout.
    const run = { KeyS: event.shiftKey ? undefined : saveNow, KeyO: event.shiftKey ? undefined : openNow, KeyN: event.shiftKey ? undefined : newDocument, F12: saveAs }[event.code];
    if (!run) return;
    event.preventDefault();
    run();
  });
  desktop.onOpenFile(safely(async (file: OpenedFile) => {
    if (!await mayDiscard()) return;
    const chosen = await withRecovery(file);
    if (chosen) show(chosen);
  }));
  desktop.onOfferRecovery(safely(recover));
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
    [
      { label: 'Recover unsaved work…', run: safely(recover) },
      { label: 'Show the recovery file', run: safely(async () => { if (!await desktop.showRecovery()) toast('There is none: everything is saved.'); }) },
    ],
    [{ label: 'Tour of the features', run: safely(async () => { if (await mayDiscard()) show({ ...await desktop.openTour(), name: null }); }) }],
  ];
  return { menu, /** Call on every change. */ changed: schedule, recoveryFile: () => recoveryFile };
}

function parse(text: string) {
  try { return JSON.parse(text); } catch { return null; }
}
