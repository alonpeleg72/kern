// Small helpers for writing valid Typst.
import type { Direction, DocNode } from './feature.ts';

const HEBREW = '\\u0590-\\u05FF\\uFB1D-\\uFB4F';

/** Escapes plain text for Typst markup. */
export function escapeText(text: string): string {
  return text
    .replace(/[\\#$*_`<>@[\]~/]/g, '\\$&')
    .replace(/-(?=[-?])/g, '\\-')
    .replace(/\.(?=\.\.)/g, '\\.')
    // Gershayim typed as a plain quote (צה"ל) must not become a curly quote.
    .replace(new RegExp(`(?<=[${HEBREW}])["'](?=[${HEBREW}])`, 'g'), '\\$&')
    // At the start of a block these would begin a list, term or heading.
    .replace(/^(\s*)([-+=])/, '$1\\$2')
    .replace(/^(\s*\d+)\./, '$1\\.');
}

/** A Typst string literal. */
export function str(text: string): string {
  return `"${text.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '').replace(/\t/g, '\\t')}"`;
}

/** A colour, or `none`. Never passes unchecked input through. */
export function color(value: unknown): string {
  const text = String(value ?? '');
  if (/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(text)) return `rgb("${text}")`;
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(text);
  return rgb ? `rgb(${rgb.slice(1).join(', ')})` : 'none';
}

export function num(value: unknown, fallback = 0): number {
  const result = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(result) ? result : fallback;
}

/** `name(key: value, ...)`, leaving out undefined arguments. */
export function args(values: Record<string, string | undefined>): string {
  return Object.entries(values).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`).join(', ');
}

/** Joins inline pieces, ending code with `;` where the next text would be read as part of it. */
export function joinInline(pieces: string[]): string {
  let out = '';
  pieces.forEach((piece, i) => {
    const before = pieces[i - 1] ?? '';
    const continues = /^[([.;]/.test(piece) || (/[\w-]$/.test(before) && /^[\p{L}\p{N}_-]/u.test(piece));
    out += (before.startsWith('#') && continues ? ';' : '') + piece;
  });
  return out;
}

/** Fenced raw text, with a fence longer than any run of backticks inside. */
export function fence(code: string, lang = ''): string {
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map(([run]) => run.length));
  const ticks = '`'.repeat(longest + 1);
  return `${ticks}${/^[\w+#-]+$/.test(lang) ? lang : ''}\n${code}\n${ticks}`;
}

export function plainText(node: DocNode): string {
  return node.text ?? (node.content ?? []).map(plainText).join('');
}

/** Direction of the first strong letter, like dir="auto" in HTML. */
export function detectDirection(text: string): Direction | null {
  const first = /[A-Za-z\u00C0-\u024F\u0370-\u052F\u0590-\u08FF\uFB1D-\uFDFF]/.exec(text)?.[0];
  if (!first) return null;
  return /[\u0590-\u08FF\uFB1D-\uFDFF]/.test(first) ? 'rtl' : 'ltr';
}

export function countLetters(text: string): { hebrew: number; latin: number } {
  return { hebrew: text.match(/[\u0590-\u08FF\uFB1D-\uFDFF]/g)?.length ?? 0, latin: text.match(/[A-Za-z\u00C0-\u052F]/g)?.length ?? 0 };
}

/** Turns anything typed as a label into something Typst accepts. */
export function cleanLabel(label: unknown): string {
  return String(label ?? '').trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_:-]/gu, '');
}
