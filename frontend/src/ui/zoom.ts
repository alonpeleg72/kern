// How large the document is shown: Ctrl and + or -, Ctrl and the wheel, or the buttons in the top bar. Only on screen;
// the document itself does not change. Text is broken anew to fit, so nobody has to scroll sideways to read a line.
import type { EditorView } from '@tiptap/pm/view';
import { h, keepFocus, shortcutText } from './dom.ts';

const STEPS = [.5, .6, .7, .8, .9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const root = document.documentElement;
let now = 1;
let place: ((change: () => void, at?: { x: number; y: number }) => void) | undefined;
const label = h('button', { type: 'button', title: `Back to 100% (${shortcutText('Mod')}+0)`, onclick: () => setZoom(1) });

function setZoom(next: number, at?: { x: number; y: number }) {
  now = Math.min(STEPS.at(-1)!, Math.max(STEPS[0]!, next));
  localStorage.setItem('zoom', String(now));
  const change = () => root.style.setProperty('--zoom', String(now));
  if (place) place(change, at); else change();
  label.textContent = `${Math.round(now * 100)}%`;
  label.setAttribute('aria-label', `Zoom: ${label.textContent}. Back to 100%`);
}
const step = (by: 1 | -1, at?: { x: number; y: number }) => setZoom((by > 0 ? STEPS.find((one) => one > now + .005) : STEPS.findLast((one) => one < now - .005)) ?? now, at);

/** LyX's commands for this. Answers undefined for any other. */
export function lyxZoom(command: string): (() => void) | undefined {
  const found = /^\s*buffer-zoom(-in|-out)?(?:\s+(\d+))?\s*$/.exec(command);
  if (!found) return undefined;
  const [, way, percent] = found;
  if (!way) return () => setZoom(percent ? +percent / 100 : 1);
  const by = way === '-in' ? 1 : -1;
  return () => (percent ? setZoom(now + by * +percent / 100) : step(by));
}

export function createZoom(view: EditorView, desk: HTMLElement, preview: HTMLElement) {
  // What the cursor or the mouse is at stays where it is on the screen.
  place = (change, at) => {
    const box = desk.getBoundingClientRect();
    const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const inside = ({ x, y }: { x: number; y: number }, { left, right, top, bottom }: DOMRect) => x >= left && x <= right && y >= top && y <= bottom;
    const cursor = view.coordsAtPos(view.state.selection.from);
    const inText = at && inside(at, box) ? at : null;
    // Also a line at the edge, only part of which is seen.
    const byCursor = !inText && cursor.bottom > box.top && cursor.top < box.bottom;
    const position = !box.width ? null : byCursor ? view.state.selection.from
      : view.posAtCoords({ left: (inText ?? middle).x, top: (inText ?? middle).y })?.pos ?? null;
    const top = position === null ? 0 : view.coordsAtPos(position).top;
    const pages = preview.getBoundingClientRect();
    const point = at && inside(at, pages) ? { x: at.x - pages.left, y: at.y - pages.top } : { x: desk.querySelector('[dir=rtl].paper') ? preview.clientWidth : 0, y: 0 }; // where lines begin
    const before = { width: preview.scrollWidth, height: preview.scrollHeight, left: preview.scrollLeft, top: preview.scrollTop };
    change();
    if (position !== null) desk.scrollTop += view.coordsAtPos(position).top - top;
    if (position !== null && byCursor) {
      // Larger, it may no longer fit where it was.
      const line = view.coordsAtPos(position);
      const room = Math.min(20, box.height / 10);
      if (line.bottom > box.bottom - room) desk.scrollTop += line.bottom - box.bottom + room;
      else if (line.top < box.top + room) desk.scrollTop += line.top - box.top - room;
    }
    preview.scrollLeft = (before.left + point.x) * (preview.scrollWidth / before.width) - point.x;
    preview.scrollTop = (before.top + point.y) * (preview.scrollHeight / before.height) - point.y;
  };
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return;
    if (/^[+=]$/.test(event.key)) step(1);
    else if (/^[-_−]$/.test(event.key)) step(-1);
    else if (event.key === '0' || (event.code === 'Digit0' && !event.shiftKey)) setZoom(1);
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });
  window.addEventListener('wheel', (event) => {
    if (!event.ctrlKey || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    // Two fingers on a touchpad come as many small turns of a wheel.
    const at = { x: event.clientX, y: event.clientY };
    if (Math.abs(event.deltaY) < 40) setZoom(now * Math.exp(-event.deltaY / 100), at);
    else step(event.deltaY < 0 ? 1 : -1, at);
  }, { passive: false, capture: true });

  // The edge of a column is moved as far as the mouse went, not as far as that would be at 100%.
  let from: number | null = null;
  window.addEventListener('mousedown', (event) => { from = view.dom.classList.contains('resize-cursor') ? event.clientX : null; }, { capture: true });
  for (const type of ['mousemove', 'mouseup'] as const) {
    window.addEventListener(type, (event) => {
      if (from === null || !event.isTrusted) return;
      const start = from;
      if (type === 'mouseup') from = null;
      if (now === 1) return;
      event.stopImmediatePropagation();
      event.target!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: event.buttons, clientX: start + (event.clientX - start) / now, clientY: event.clientY }));
    }, { capture: true });
  }

  setZoom(Number(localStorage.getItem('zoom')) || 1);
  // The cursor stays in the text or formula while these are pressed.
  return h('div', { class: 'zoom', role: 'group', 'aria-label': 'Zoom', onmousedown: keepFocus },
    h('button', { type: 'button', title: `Smaller (${shortcutText('Mod')}+−)`, 'aria-label': 'Smaller', onclick: () => step(-1) }, '−'), label,
    h('button', { type: 'button', title: `Larger (${shortcutText('Mod')}++)`, 'aria-label': 'Larger', onclick: () => step(1) }, '+'));
}
