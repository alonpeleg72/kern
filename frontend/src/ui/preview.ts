// The right-hand pane: typeset pages or the generated Typst, and problems.
import type { Diagnostic, Page } from '../../../shared/app.ts';
import type { Generated } from '../core/generate.ts';
import { withPictures } from '../core/pictures.ts';
import { desktop } from './desktop.ts';
import { h } from './dom.ts';

const darkPages = () => {
  const { theme, pages } = document.documentElement.dataset;
  return theme === 'dark' && pages === 'dark';
};

// Turns a photo's colours back, over white: a see-through chart would otherwise vanish in the dark.
const PHOTO = `<defs><filter id="kern-photo" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feFlood flood-color="#fff" result="w"/><feMerge><feMergeNode in="w"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
const BACK = 'style="filter: url(#kern-photo) invert(1) hue-rotate(180deg)"';

/** How long typing has to pause. A document that takes longer waits longer, so that work is not started only to be thrown away. */
const SHORTEST = 40;
const LONGEST = 250;

export function createPreview(produce: () => Generated, goToBlock: (index: number) => void) {
  const pages = h('div', { class: 'pages' });
  const source = h('pre', { class: 'source', dir: 'ltr', hidden: true });
  const problems = h('ul', { class: 'problems' });
  const status = h('span', { class: 'status' });
  const element = h('section', { class: 'preview', tabindex: '-1' }, pages, source, problems);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;

  let took = 0;
  let fresh = true;
  interface View { page: Page & { svg: string }; near: boolean; url: string }
  let views = new Map<HTMLElement, View>();
  /** The picture of a page, ready to be shown. */
  async function draw(view: View): Promise<HTMLImageElement> {
    // Dark pages are recoloured as a whole (style.css); photos on them are turned back here.
    const svg = !darkPages() ? view.page.svg
      : view.page.svg.replace(/<svg [^>]*>/, (tag) => tag + PHOTO).replace(/<image (?=[^>]*?href="data:image\/(?!svg))/g, `<image ${BACK} `);
    // An <img> cannot run scripts, whatever the document contains. Load it before showing it to avoid flicker.
    const image = h('img', { src: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), alt: '' });
    await image.decode().catch(() => {});
    return image;
  }
  function put(page: HTMLElement, view: View, image: HTMLImageElement | null) {
    if (view.url) URL.revokeObjectURL(view.url);
    view.url = image?.src ?? '';
    page.replaceChildren(...(image ? [image] : []));
  }
  // Pages are drawn when they come near.
  const watcher = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const page = target as HTMLElement;
      const view = views.get(page);
      if (!view) continue;
      view.near = isIntersecting;
      if (!isIntersecting) put(page, view, null);
      else if (!page.firstChild) void draw(view).then((image) => { if (views.get(page) === view && view.near && !page.firstChild) put(page, view, image); else URL.revokeObjectURL(image.src); });
    }
  }, { root: element, rootMargin: '100% 0px' });

  async function showPages(typeset: Page[], anew = false) {
    const old = [...views];
    const drawings = new Map(old.map(([, { page }]) => [page.id, page.svg]));
    const next = await Promise.all(typeset.map(async (page, i): Promise<[HTMLElement, View, HTMLImageElement | null]> => {
      const [element, before] = old[i] ?? [];
      if (element && before && !anew && before.page.id === page.id) return [element, before, null];
      const view = { page: { ...page, svg: page.svg ?? drawings.get(page.id)! }, near: before?.near ?? i < 2, url: '' };
      return [h('div', { class: 'page', role: 'img', 'aria-label': `Page ${i + 1}`, style: `aspect-ratio:${page.width}/${page.height}` }), view, view.near ? await draw(view) : null];
    }));
    views = new Map(next.map(([page, view]) => [page, view]));
    for (const [page, view] of old) if (!views.has(page)) { watcher.unobserve(page); if (view.url) URL.revokeObjectURL(view.url); }
    for (const [i, [page, view, image]] of next.entries()) {
      if (image) put(page, view, image);
      if (pages.children[i] === page) continue;
      if (pages.children[i]) pages.children[i].replaceWith(page); else pages.append(page);
      watcher.observe(page);
    }
    while (pages.children.length > next.length) pages.lastElementChild!.remove();
  }

  function showProblems(diagnostics: Diagnostic[], { warnings, blockLines }: Generated) {
    const errors = diagnostics.filter(({ severity }) => severity === 'error');
    // Fallback fonts are listed for all platforms, so some are always missing.
    const notes = diagnostics.filter(({ severity, message }) => severity === 'warning' && !/^unknown font family/.test(message));
    problems.replaceChildren(
      ...[...errors, ...notes].map(({ severity, message, line }) => {
        const block = line === null ? -1 : blockLines.findLastIndex((start) => start <= line);
        return h('li', { class: severity }, block >= 0
          ? h('button', { type: 'button', title: 'Go to this place', onclick: () => goToBlock(block) }, message) : message);
      }),
      ...warnings.map((message) => h('li', { class: 'warning' }, message)),
    );
    return errors.length;
  }

  async function run() {
    if (running) { again = true; return; }
    running = true;
    const started = performance.now();
    try {
      // The first pages of a document are shown before its pictures are ready.
      let early: Promise<unknown> | undefined;
      const generated = await withPictures(produce, desktop.latex, fresh ? (text) => {
        early = desktop.compile({ source: text.source, assets: text.assets }).then(({ pages: found }) => {
          status.textContent = 'Drawing pictures…';
          return found && showPages(found);
        }).catch(() => {});
      } : undefined);
      await early;
      fresh = false;
      source.textContent = generated.source;
      const result = await desktop.compile({ source: generated.source, assets: generated.assets, have: [...views.values()].map(({ page }) => page.id) });
      if (result.pages) await showPages(result.pages); // otherwise the last good version stays on screen
      const errors = showProblems(result.diagnostics, generated);
      status.textContent = errors ? 'Has errors: showing the last good version'
        : `${result.pages!.length} page${result.pages!.length === 1 ? '' : 's'} · ${Math.round(performance.now() - started)} ms`;
      status.classList.toggle('error', errors > 0);
    } catch (error) {
      status.textContent = (error as Error).message;
      status.classList.add('error');
    } finally {
      took = performance.now() - started;
      running = false;
      if (again) { again = false; void run(); }
    }
  }

  return {
    element, status,
    /** Another document: it is not worth waiting for all of it. */
    opened() { fresh = true; },
    refresh() { clearTimeout(timer); timer = setTimeout(run, Math.min(LONGEST, Math.max(SHORTEST, took / 3))); },
    /** After a change of colours. */
    recolour() { void showPages([...views.values()].map(({ page }) => page), true); },
    showSource(on: boolean) { source.hidden = !on; pages.hidden = on; },
  };
}
