// Ctrl+F and Ctrl+H. core/find.ts does the finding; what is found is marked in the text while the bar is open.
import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Finder, replaceHits, type FindOptions, type Hit } from '../core/find.ts';
import { toast } from './dialog.ts';
import { h, keepFocus, shortcutText } from './dom.ts';
import { activeField } from './math-bar.ts';

interface Found { finder: Finder; hits: Hit[]; now: number; shown: DecorationSet }
const key = new PluginKey<Found | null>('find');
const same = (a: Hit | undefined, b: Hit | undefined) => !!a && !!b && a.from === b.from && a.start === b.start;

export function createFindBar(editor: Editor) {
  const mark = (hits: Hit[], now: number) => {
    const current = hits[now];
    const nodes = new Set<number>(); // a formula with several is marked once
    return DecorationSet.create(editor.state.doc, hits.flatMap((hit) => {
      const here = hit.attr ? current?.attr !== undefined && current.from === hit.from : hit === current;
      if (!hit.attr) return Decoration.inline(hit.from, hit.to, { class: here ? 'found here' : 'found' });
      if (nodes.has(hit.from)) return [];
      nodes.add(hit.from);
      // The name of a box: only that is marked, or what is found inside could not be seen.
      const node = editor.state.doc.nodeAt(hit.from)!;
      const kind = node.isBlock && !node.isAtom ? 'found-name' : 'found';
      return Decoration.node(hit.from, hit.to, { class: here ? `${kind} here` : kind });
    }));
  };
  editor.registerPlugin(new Plugin<Found | null>({
    key,
    state: { init: () => null, apply: (tr, found) => { const next = tr.getMeta(key) as Found | null | undefined; return next !== undefined ? next : found && tr.docChanged ? { ...found, shown: found.shown.map(tr.mapping, tr.doc) } : found; } },
    props: { decorations: (state) => key.getState(state)?.shown },
  }));
  const found = () => key.getState(editor.state) ?? null;
  const show = (next: Found | null) => editor.view.dispatch(editor.state.tr.setMeta(key, next).setMeta('addToHistory', false));

  const options: FindOptions = { matchCase: false, wholeWords: false, formulas: true };
  const input = h('input', { type: 'text', dir: 'auto', placeholder: 'Find', 'aria-label': 'Find', oninput: () => search(true) });
  const other = h('input', { type: 'text', dir: 'auto', placeholder: 'Replace with', 'aria-label': 'Replace with' });
  const counter = h('span', { class: 'count', role: 'status' });
  const toggle = (name: keyof FindOptions, text: string, title: string) => {
    const button = h('button', { type: 'button', title, 'aria-pressed': String(options[name]), class: options[name] ? 'active' : '', onmousedown: keepFocus, onclick: () => {
      options[name] = !options[name];
      button.classList.toggle('active', options[name]);
      button.setAttribute('aria-pressed', String(options[name]));
      search(true);
    } }, text);
    return button;
  };
  const press = (text: string, title: string, run: () => void) => h('button', { type: 'button', title, onmousedown: keepFocus, onclick: run }, text);
  const more = press('⇄', /Mac/.test(navigator.platform) ? 'Replace' : 'Replace (Ctrl+H)', () => open(!!replacing.hidden));
  const replacing = h('div', { class: 'row', hidden: true }, other, press('Replace', 'Replace this one, and go to the next (Enter)', () => replaceOne()), press('All', 'Replace all of them', () => replaceAll()));
  const bar = h('div', { class: 'find-bar', role: 'search', hidden: true },
    h('div', { class: 'row' }, input, counter, press('↑', 'The one before (Shift+Enter, Shift+F3)', () => step(true)), press('↓', 'The next one (Enter, F3)', () => step()),
      toggle('matchCase', 'Aa', 'Tell capitals from small letters'), toggle('wholeWords', '|ab|', 'Whole words only'), toggle('formulas', '𝑥', 'Also in formulas, as LaTeX: \\alpha, x^2'), more, press('✕', 'Close (Esc)', () => close())),
    replacing);

  /** Where the search began: letters added to what is sought do not make it wander off. */
  let origin = 0;
  function search(anew = false) {
    if (bar.hidden) return;
    const { doc } = editor.state;
    const before = found();
    const finder = !anew && before?.finder.query === input.value ? before.finder : new Finder(input.value, { ...options });
    const hits = finder.find(doc);
    let now = anew ? hits.findIndex(({ from }) => from >= origin) : hits.findIndex((hit) => same(hit, before?.hits[before.now]));
    if (now < 0 && hits.length) now = anew ? 0 : Math.min(before?.now ?? 0, hits.length - 1);
    show({ finder, hits, now, shown: mark(hits, now) });
    count();
    if (anew && hits.length) reveal();
  }
  function count() {
    const { hits = [], now = -1 } = found() ?? {};
    counter.textContent = !input.value ? '' : hits.length ? `${now + 1} of ${hits.length}` : 'Not found';
    bar.classList.toggle('none', !!input.value && !hits.length);
  }
  /** Brings the current one to the middle, without taking the keyboard from the bar. */
  function reveal() {
    const { hits, now } = found()!;
    const hit = hits[now]!;
    const { view, state } = editor;
    // Not the formula itself: it would take the keyboard.
    const selection = hit.attr ? TextSelection.near(state.doc.resolve(hit.from), -1) : TextSelection.create(state.doc, hit.from, hit.to);
    if (!activeField()) view.dispatch(state.tr.setSelection(selection).setMeta('addToHistory', false));
    const node = hit.attr ? view.nodeDOM(hit.from) : view.domAtPos(hit.from, 1).node;
    const element = node instanceof HTMLElement ? node : node?.parentElement;
    element?.scrollIntoView({ block: hit.attr && element.offsetHeight > 300 ? 'start' : 'center' });
    // A long paragraph: its line, not its middle.
    const desk = bar.parentElement!.querySelector('.desk')!;
    const box = desk.getBoundingClientRect();
    if (!hit.attr) { const line = view.coordsAtPos(hit.from); if (line.top < box.top + 60 || line.bottom > box.bottom - 20) desk.scrollTop += line.top - box.top - box.height / 2; }
  }
  function step(back = false) {
    if (bar.hidden) { open(false); return; }
    const last = found();
    if (!last?.hits.length) return;
    const { finder, hits } = last;
    const now = (last.now + (back ? -1 : 1) + hits.length) % hits.length;
    show({ finder, hits, now, shown: mark(hits, now) });
    origin = hits[now]!.from;
    count();
    reveal();
  }

  function replaceOne() {
    const last = found();
    const hit = last?.hits[last.now];
    if (!hit) return;
    const { tr } = editor.state;
    if (!replaceHits(tr, [hit], other.value)) { toast('Replacing this would break the formula. Change it by hand.', 'error'); return; }
    // On from behind what was put there, which may contain what is sought.
    const behind = hit.attr ? { from: hit.from, start: hit.start! + other.value.length } : { from: hit.from + other.value.length, start: 0 };
    editor.view.dispatch(closeHistory(tr));
    const { finder, hits } = found()!;
    if (!hits.length) { count(); return; }
    const next = hits.findIndex(({ from, start = 0 }) => from > behind.from || (from === behind.from && start >= behind.start));
    const now = Math.max(0, next);
    show({ finder, hits, now, shown: mark(hits, now) });
    count();
    reveal();
  }
  function replaceAll() {
    const { hits = [] } = found() ?? {};
    if (!hits.length) return;
    const { tr } = editor.state;
    const done = replaceHits(tr, hits, other.value);
    if (done) editor.view.dispatch(closeHistory(tr));
    const left = hits.length - done;
    toast(`Replaced ${done}${left ? `. ${left} in formulas could not be: change them by hand` : ''}. ${shortcutText('Mod-z')} takes it back.`, 'info', 5000);
  }

  function open(replace: boolean) {
    const field = activeField();
    const { selection, doc } = editor.state;
    const chosen = field ? (field.selected ? field.getValue(field.selection) : '')
      : selection instanceof TextSelection && !selection.empty && selection.$from.sameParent(selection.$to) ? doc.textBetween(selection.from, selection.to) : '';
    const wasOpen = !bar.hidden;
    const inBar = bar.contains(document.activeElement);
    bar.hidden = false;
    replacing.hidden = !replace;
    more.classList.toggle('active', replace);
    if (!inBar) { origin = selection.from; if (chosen && chosen.length < 200) input.value = chosen; }
    const next = replace && wasOpen && inBar ? other : input;
    next.focus();
    next.select();
    if (!inBar || !wasOpen) search(true);
  }
  function close() {
    if (bar.hidden) return;
    const last = found();
    const hit = last?.hits[last.now];
    bar.hidden = true;
    show(null);
    editor.view.focus();
    // On with what was found: in the formula, or with the options of the footnote.
    if (hit?.attr && editor.state.doc.nodeAt(hit.from)?.isAtom) editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, hit.from)));
  }

  bar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    else if (event.key === 'Enter' && event.target === other) { if (event.ctrlKey || event.metaKey) replaceAll(); else replaceOne(); }
    else if (event.key === 'Enter' && event.target === input) step(event.shiftKey);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  editor.on('update', () => search());
  return { element: bar, open, step, close };
}
