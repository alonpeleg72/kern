import { join } from 'node:path';
import { ASSETS, compile } from '../backend/compiler.ts';
import { LatexEngine } from '../backend/latex/engine.ts';
import type { DocNode } from '../frontend/src/core/feature.ts';
import { generate, type Generated } from '../frontend/src/core/generate.ts';
import { withPictures } from '../frontend/src/core/pictures.ts';
import { defaultSettings, type Settings } from '../frontend/src/core/settings.ts';
import { features } from '../frontend/src/features/index.ts';

export const text = (value: string, marks?: DocNode['marks']): DocNode => ({ type: 'text', text: value, ...(marks ? { marks } : {}) });
export const p = (...content: (string | DocNode)[]): DocNode => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
export const inlineMath = (latex: string): DocNode => ({ type: 'mathInline', attrs: { latex } });
export const latexBlock = (code: string): DocNode => ({ type: 'latex', content: [text(code)] });

export const latexEngine = new LatexEngine(join(ASSETS, 'latex'), join(ASSETS, 'fonts/DavidLibre-Regular.ttf'));

function finish(generated: Generated) {
  const result = compile(generated);
  const body = generated.source.split('// ---- Document ----')[1]!.trim();
  return { ...generated, ...result, body, errors: result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message) };
}
const produce = (content: DocNode[], settings: Partial<Settings>) => () => generate({ type: 'doc', content }, { ...defaultSettings(), lang: 'he', ...settings }, features);

export const typeset = (content: DocNode[], settings: Partial<Settings> = {}) => finish(produce(content, settings)());
/** Also makes the pictures TeX is needed for. */
export const typesetAll = async (content: DocNode[], settings: Partial<Settings> = {}) =>
  finish(await withPictures(produce(content, settings), (request) => latexEngine.render(request)));
