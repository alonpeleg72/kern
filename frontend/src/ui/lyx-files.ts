// LyX files the user gives: dropped on the window, or added in the dialog. Their shortcuts and macros work in every document.
import type { Editor } from '@tiptap/core';
import type { Defaults } from '../../../shared/app.ts';
import { defaults, isShortcutFile } from '../core/defaults.ts';
import type { Action } from '../core/feature.ts';
import { readBindings, readMacroFile, strokeId, type Binding } from '../core/lyx-files.ts';
import { parseMacros } from '../core/macros.ts';
import { openDialog, toast } from './dialog.ts';
import { h } from './dom.ts';
import { isSupported, missingCommands, runLyx } from './lyx-run.ts';
import { activeField } from './math-bar.ts';
import { CHORDS } from './math-keys.ts';

const ACCEPTED = /\.(bind|lyx|module|inc|sty|tex)$/i;
type File = Defaults['files'][number];

export function createLyxFiles(editor: Editor, actions: Action[], save: (changes: Partial<Defaults>) => Promise<boolean>, onChange: () => void) {
  const where = { editor, actions };
  let bindings: Binding[] = [];
  let byKeys = new Map<string, Binding>();
  let beginnings = new Set<string>();

  function read() {
    bindings = readBindings(defaults.files.filter(({ name }) => isShortcutFile(name)).map(({ text }) => text).join('\n'));
    byKeys = new Map(bindings.map((binding) => [binding.strokes.join(' '), binding]));
    beginnings = new Set(bindings.flatMap(({ strokes }) => strokes.slice(1).map((_, i) => strokes.slice(0, i + 1).join(' '))));
  }
  read();

  // One shortcut after another, also when keys come faster than formulas open.
  let line: Promise<unknown> = Promise.resolve();
  let running = 0;
  const run = (command: string) => {
    document.body.dataset.running = String(++running);
    line = line.then(() => runLyx(command, where)).catch((error: Error) => toast(error.message, 'error'))
      .finally(() => { if (--running) return; delete document.body.dataset.running; });
  };

  let pressed = '';
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const forget = () => { pressed = ''; clearTimeout(waiting); };
  window.addEventListener('keydown', (event) => {
    if (!event.isTrusted || !bindings.length || /^(Shift|Alt|Control|Meta|AltGraph)$/.test(event.key)) return;
    const field = activeField();
    if (document.querySelector('dialog[open]') || !(field || editor.view.hasFocus())) { forget(); return; }
    const held = event.ctrlKey || event.metaKey || event.altKey;
    // A plain key belongs to typing, unless a formula is being written.
    if (!pressed && !held && !field && !/^F\d+$/.test(event.code)) return;
    const stroke = strokeId(event.ctrlKey || event.metaKey, event.altKey, event.shiftKey, event.code);
    const keys = pressed ? `${pressed} ${stroke}` : stroke;
    const began = !!pressed;
    const first = pressed;
    forget();
    const binding = byKeys.get(keys);
    if (beginnings.has(keys)) {
      pressed = keys;
      waiting = setTimeout(forget, 5_000);
    } else if (binding && isSupported(binding.command, where)) run(binding.command);
    else if (binding && began) toast(`${binding.keys} does something in LyX that Kern does not have: ${binding.command}`, 'info', 5000);
    else if (began) {
      // Kern's own keys stay where the file says nothing.
      const own = first === 'M-KeyM' ? CHORDS[event.code] : undefined;
      if (own) run(`math-template ${own[1]}`);
    } else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });
  window.addEventListener('blur', forget);
  window.addEventListener('pointerdown', forget, { capture: true });

  const contents = ({ name, text }: File) => {
    const count = isShortcutFile(name) ? readBindings(text).length : parseMacros(readMacroFile(text)).size;
    return { count, what: `${count} ${isShortcutFile(name) ? 'shortcut' : 'macro'}${count === 1 ? '' : 's'}` };
  };

  async function change(files: File[]): Promise<boolean> {
    if (!await save({ files })) return false;
    read();
    onChange();
    return true;
  }

  async function add(given: Iterable<globalThis.File>) {
    const added: File[] = [];
    for (const file of given) {
      const one = { name: file.name, text: (await file.text()).replace(/^\uFEFF/, '') };
      if (!ACCEPTED.test(file.name) || !contents(one).count) toast(`"${file.name}" has no LyX shortcuts or macros in it`, 'error');
      else added.push(one);
    }
    if (!added.length) return;
    const names = new Set(added.map(({ name }) => name));
    if (await change([...defaults.files.filter(({ name }) => !names.has(name)), ...added])) {
      toast(`Added ${added.map((file) => `${contents(file).what} from "${file.name}"`).join(' and ')}. They work in every document.`, 'info', 6000);
    }
  }

  const isOurs = (event: DragEvent) => [...event.dataTransfer?.files ?? []].some(({ name }) => ACCEPTED.test(name));
  window.addEventListener('dragover', (event) => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
  window.addEventListener('drop', (event) => {
    if (!isOurs(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void add([...event.dataTransfer!.files].filter(({ name }) => ACCEPTED.test(name))).then(() => { if (document.querySelector('dialog.lyx')) redraw(); });
  }, { capture: true });

  let redraw = () => {};
  function show() {
    const body = h('div', {});
    const search = h('input', { type: 'search', placeholder: 'Search keys or commands', 'aria-label': 'Search shortcuts' });
    const picker = h('input', { type: 'file', multiple: true, accept: '.bind,.lyx,.module,.inc,.sty,.tex', hidden: true });
    picker.addEventListener('change', () => void add(picker.files ?? []).then(() => { picker.value = ''; redraw(); }));
    const table = h('table', { class: 'help' });
    let rows: { row: HTMLElement; text: string }[] = [];
    const filter = () => { const wanted = search.value.toLowerCase(); for (const { row, text } of rows) row.hidden = !text.includes(wanted); };
    search.addEventListener('input', filter);
    redraw = () => {
      let lacking = 0;
      rows = bindings.map(({ keys, command }) => {
        const missing = missingCommands(command);
        const problem = !isSupported(command, where) ? 'Not in Kern' : missing.length ? `Not defined: ${missing.join(', ')}` : '';
        if (problem) lacking++;
        const row = h('tr', { class: problem ? 'lacking' : undefined }, h('td', {}, h('kbd', {}, keys)),
          h('td', { dir: 'ltr' }, h('code', {}, command.replace(/^command-sequence /, '')), problem ? h('small', {}, problem) : null));
        return { row, text: `${keys} ${command} ${problem}`.toLowerCase() };
      });
      // What cannot be used comes first: that is what there is to know.
      rows.sort((a, b) => Number(b.row.className === 'lacking') - Number(a.row.className === 'lacking'));
      table.replaceChildren(...rows.map(({ row }) => row));
      body.replaceChildren(
        h('p', {}, 'Drop your LyX files here, or anywhere on the window: shortcuts (user.bind, in LyX\'s folder under "bind") and documents with macros (.lyx). They work in every document.'),
        h('ul', { class: 'files' }, ...defaults.files.map((file) => h('li', {}, h('strong', {}, file.name), h('small', {}, contents(file).what),
          h('button', { type: 'button', onclick: () => void change(defaults.files.filter((one) => one !== file)).then(() => redraw()) }, 'Remove')))),
        h('button', { type: 'button', class: 'primary', onclick: () => picker.click() }, 'Add a file…'), picker,
        ...(bindings.length ? [h('p', {}, lacking ? `${bindings.length - lacking} of ${bindings.length} shortcuts work here. The others are listed first.` : `All ${bindings.length} shortcuts work here.`), search] : []));
      filter();
    };
    redraw();
    void openDialog('LyX shortcuts and macros', () => [body, table], 'lyx').then(() => { redraw = () => {}; });
  }
  return { show, /** For tests. */ run };
}
