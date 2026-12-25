// The right-hand pane: typeset pages or the generated Typst, and problems.
import type { CompileResponse, Diagnostic } from '../../../shared/app.ts';
import type { Generated } from '../core/generate.ts';
import { desktop } from './desktop.ts';
import { h } from './dom.ts';

const DELAY = 250;

export function createPreview(produce: () => Generated, goToBlock: (index: number) => void) {
  const pages = h('div', { class: 'pages' });
  const source = h('pre', { class: 'source', dir: 'ltr', hidden: true });
  const problems = h('ul', { class: 'problems' });
  const status = h('span', { class: 'status' });
  const element = h('section', { class: 'preview' }, pages, source, problems);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  let url = '';

  async function showPages({ svg, pages: boxes }: CompileResponse) {
    if (!svg) return; // keep the last good version on screen
    const next = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    // An <img> cannot run scripts, whatever the document contains. Load it before swapping to avoid flicker.
    const image = h('img', { src: next, alt: '' });
    await image.decode().catch(() => {});
    const width = Math.max(...boxes.map((box) => box.width));
    pages.replaceChildren(...boxes.map((box, i) => {
      const copy = image.cloneNode() as HTMLImageElement;
      copy.style.width = `${(width / box.width) * 100}%`;
      copy.style.top = `${(-box.y / box.height) * 100}%`;
      return h('div', { class: 'page', role: 'img', 'aria-label': `Page ${i + 1}`, style: `aspect-ratio:${box.width}/${box.height}` }, copy);
    }));
    if (url) URL.revokeObjectURL(url);
    url = next;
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
      const generated = produce();
      source.textContent = generated.source;
      const result = await desktop.compile(generated);
      await showPages(result);
      const errors = showProblems(result.diagnostics, generated);
      status.textContent = errors ? 'Has errors: showing the last good version'
        : `${result.pages.length} page${result.pages.length === 1 ? '' : 's'} · ${Math.round(performance.now() - started)} ms`;
      status.classList.toggle('error', errors > 0);
    } catch (error) {
      status.textContent = (error as Error).message;
      status.classList.add('error');
    } finally {
      running = false;
      if (again) { again = false; void run(); }
    }
  }

  return {
    element, status,
    refresh() { clearTimeout(timer); timer = setTimeout(run, DELAY); },
    showSource(on: boolean) { source.hidden = !on; pages.hidden = on; },
  };
}
