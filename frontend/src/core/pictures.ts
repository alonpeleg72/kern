// Pictures made by TeX. Making one takes time, while a document is generated in one go: whatever is
// missing is noted, made, and the document generated again.
import type { LatexPicture, LatexRequest } from '../../../shared/app.ts';

export type Picture = LatexPicture | { error: string };
const MAX_KEPT = 500;
const made = new Map<string, Picture>();
let missing = new Map<string, LatexRequest>();

/** Null: not there yet. */
export function latexPicture(request: LatexRequest): Picture | null {
  const key = JSON.stringify(request);
  const picture = made.get(key);
  if (!picture) { missing.set(key, request); return null; }
  made.delete(key); // move to the end: the oldest unused go first
  made.set(key, picture);
  return picture;
}

/** Runs `produce` until it has every picture it asks for. `early` gets the first result, if pictures are still missing in it. */
export async function withPictures<T>(produce: () => T, render: (request: LatexRequest) => Promise<LatexPicture>, early?: (result: T) => void): Promise<T> {
  for (let first = true; ; first = false) {
    missing = new Map();
    const result = produce();
    if (!missing.size) return result;
    if (first) early?.(result);
    await Promise.all([...missing].map(async ([key, request]) => {
      made.set(key, await render(request).catch((error: Error) => ({ error: error.message })));
    }));
    for (const key of made.keys()) { if (made.size <= MAX_KEPT) break; made.delete(key); }
  }
}
