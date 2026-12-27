// The shortcuts that work everywhere in the window, also in a formula, and Ctrl+Shift+P: every command, by its name.
import type { Editor } from '@tiptap/core';
import type { Action } from '../core/feature.ts';
import { features } from '../features/index.ts';
import { shortcutText } from './dom.ts';
import { runLyx } from './lyx-run.ts';
import { TEMPLATES, activeField } from './math-bar.ts';
import { searchList, type Row } from './search-list.ts';

const mac = /Mac/.test(navigator.platform);

/** Whether these keys were pressed. By the place of the key where the keyboard writes no Latin letters, such as in Hebrew. */
export function isPressed(event: KeyboardEvent, shortcut: string): boolean {
  const parts = shortcut.split('-');
  const key = parts.pop()!;
  const has = (name: string) => parts.includes(name);
  const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (has('Mod') !== command || (!has('Mod') && (event.ctrlKey || event.metaKey)) || has('Alt') !== event.altKey || has('Shift') !== event.shiftKey) return false;
  return event.key.toLowerCase() === key.toLowerCase() || (key.length === 1 && !/^[a-z]$/i.test(event.key) && event.code === `Key${key.toUpperCase()}`);
}

export function listenEverywhere(actions: Action[], editor: Editor) {
  window.addEventListener('keydown', (event) => {
    if (event.repeat && !/^F\d+$/.test(event.key)) return;
    if (document.querySelector('dialog[open]')) return;
    const action = actions.find(({ shortcut }) => shortcut && isPressed(event, shortcut));
    if (!action) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    action.run(editor);
  }, { capture: true });
}

/** Other names people know things by. */
const WORDS: Record<string, string> = {
  'Bold': 'strong thick', 'Italic': 'emphasis slanted', 'Bullet list': 'itemize unordered points', 'Enumeration': 'numbered ordered list enumerate', 'Code box': 'listing program verbatim',
  'Page break': 'new page', 'Table of contents': 'outline toc', 'LaTeX (TikZ, any package)': 'tex tikzpicture diagram', 'Image…': 'picture photo graphics', 'Export PDF…': 'print', 'Find…': 'search', 'Find and replace…': 'search substitute change',
  'Go to…': 'outline navigate jump heading theorem', 'Count words': 'statistics characters length', 'Clear formatting': 'remove plain style', 'Duplicate paragraph': 'copy line', 'Delete paragraph': 'remove line', 'Document settings…': 'page margins font preamble language title author',
  'Display formula': 'equation math', 'Inline formula': 'equation math', 'Non-breaking space': 'protected nbsp', 'Cross-reference…': 'ref label', 'Citation…': 'cite source',
};

export async function showCommands(editor: Editor, everywhere: Action[], menus: Action[]): Promise<void> {
  const field = activeField();
  const { $from } = editor.state.selection;
  const within = new Set(Array.from({ length: $from.depth + 1 }, (_, i) => $from.node(i).type.name));
  type Entry = Row & { run: () => unknown };
  const entry = (action: Action, run: () => unknown, words = ''): Entry => ({ text: action.label, hint: shortcutText(action.shortcut), icon: action.icon ?? '', words: `${words} ${WORDS[action.label] ?? ''}`, run });
  /** Of the text: behind the formula the cursor is in. */
  const inText = (action: Action) => () => {
    if (field?.isConnected) { field.focus(); field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })); }
    action.run(editor);
  };
  const written = features.flatMap((feature) => [...(feature.toolbar ?? []), ...(feature.commands ?? []), ...(feature.insert ?? []).map((action) => ({ ...action, inserts: true }))]);
  const entries: Entry[] = [
    // What can be done with what the cursor is in comes first.
    ...features.flatMap((feature) => Object.entries(feature.config ?? {}).filter(([name]) => within.has(name)).flatMap(([, { title, actions = [] }]) => actions.map((action) => entry({ ...action, label: `${title}: ${action.label.toLowerCase()}` }, inText(action))))),
    ...[...everywhere, ...menus].map((action) => entry(action, () => { if (field?.isConnected) field.focus(); return action.run(editor); })),
    ...written.map((action) => entry(action, inText(action), 'inserts' in action ? 'insert' : '')),
    ...TEMPLATES.flatMap(([icon, title, what]) => {
      const [label, latex = ''] = title.split(/\s{2,}/);
      return [entry({ label: `Formula: ${label!.toLowerCase()}`, icon, run() {} }, async () => {
        if (field?.isConnected) field.focus();
        await runLyx(typeof what === 'string' ? `math-template ${what}` : 'math-mode', { editor, actions: [] }); // which opens a formula if there is none
        const now = activeField();
        if (typeof what !== 'string' && now) what(now);
      }, `math ${latex}`)];
    }),
  ];
  const chosen = await searchList('Commands', entries, 'What would you like to do?');
  if (chosen !== null) await entries[chosen]!.run();
  else if (field?.isConnected) field.focus();
}
