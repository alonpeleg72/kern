import { compile } from '../backend/compiler.ts';
import type { DocNode } from '../frontend/src/core/feature.ts';
import { generate } from '../frontend/src/core/generate.ts';
import { defaultSettings, type Settings } from '../frontend/src/core/settings.ts';
import { features } from '../frontend/src/features/index.ts';

export const text = (value: string, marks?: DocNode['marks']): DocNode => ({ type: 'text', text: value, ...(marks ? { marks } : {}) });
export const p = (...content: (string | DocNode)[]): DocNode => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });

export function typeset(content: DocNode[], settings: Partial<Settings> = {}) {
  const generated = generate({ type: 'doc', content }, { ...defaultSettings(), ...settings }, features);
  const result = compile(generated);
  const body = generated.source.split('// ---- Document ----')[1]!.trim();
  return { ...generated, ...result, body, errors: result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message) };
}
