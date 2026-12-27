// Formulas the formula editor cannot show, drawn by Typst just as on the pages.
import { fullPreamble } from '../core/defaults.ts';
import type { DocNode, Feature } from '../core/feature.ts';
import { generate } from '../core/generate.ts';
import { openDocumentId, withPictures } from '../core/pictures.ts';
import { state } from '../core/state.ts';
import { desktop } from './desktop.ts';

/** Sizes in em. */
export interface FormulaPicture { url: string; height: number; depth: number }
interface Wanted { latex: string; display: boolean }

const MAX_KEPT = 500;
const made = new Map<string, Promise<FormulaPicture | null>>();
let waiting: { wanted: Wanted; done(picture: FormulaPicture | null): void }[] = [];

/** Null if nobody understands the formula. */
export function formulaPicture(latex: string, display: boolean, features: readonly Feature[]): Promise<FormulaPicture | null> {
  const key = JSON.stringify([openDocumentId(), latex, display, fullPreamble(state.settings), state.settings.fontSize, state.settings.hebrewFont]);
  let picture = made.get(key);
  if (!picture) {
    if (made.size >= MAX_KEPT) made.clear();
    // Those of a document that is being opened are asked for together, and drawn together.
    if (!waiting.length) setTimeout(() => { const all = waiting; waiting = []; void drawAll(all, features); });
    made.set(key, picture = new Promise((done) => waiting.push({ wanted: { latex, display }, done })));
  }
  return picture;
}

async function drawAll(all: typeof waiting, features: readonly Feature[]) {
  const pictures = await draw(all.map(({ wanted }) => wanted), features);
  if (pictures) all.forEach(({ done }, i) => done(pictures[i]!));
  // One that cannot be typeset must not take the others with it.
  else if (all.length === 1) all[0]!.done(null);
  else for (const half of [all.slice(0, all.length >> 1), all.slice(all.length >> 1)]) await drawAll(half, features);
}

async function draw(formulas: Wanted[], features: readonly Feature[]): Promise<FormulaPicture[] | null> {
  const { fontSize } = state.settings;
  const doc: DocNode = { type: 'doc', content: formulas.map((attrs) => ({ type: 'formulaPicture', attrs })) };
  try {
    const { source, assets, warnings } = await withPictures(
      () => generate(doc, { ...state.settings, latexPreamble: fullPreamble(state.settings), title: '', author: '', date: '', columns: 1, bibliography: '', pageFill: '' }, features), desktop.latex);
    if (warnings.length) return null;
    const { pages } = await desktop.compile({ source, assets });
    // Each formula has two pages: itself, and one as wide as it goes below the line.
    if (pages?.length !== 2 * formulas.length) return null;
    return formulas.map((_, i) => {
      const page = pages[2 * i]!;
      return { url: `data:image/svg+xml,${encodeURIComponent(page.svg!)}`, height: page.height / fontSize, depth: (pages[2 * i + 1]!.width - 1) / fontSize };
    });
  } catch { return null; }
}
