// A LaTeX formula in a Typst document: written in Typst's own math, which looks, breaks and copies best, or else drawn by
// TeX itself, for commands of LaTeX packages.
import { Colors } from './colors.ts';
import type { Context } from './feature.ts';
import { latexToTypst, normalizeLatex } from './latex.ts';
import { expandMacros } from './macros.ts';
import { escapeText, str } from './typst.ts';

type MathContext = Pick<Context, 'warn' | 'macros' | 'settings' | 'picture'>;

/** Translated formulas of the last documents. After each key all formulas are asked for again, and nearly all are as they were. */
const translated = new Map<string, string | null>();
const MAX_KEPT = 30_000;
let preamble = '';
let colors = new Colors();

function inTypst(latex: string, ctx: MathContext, display: boolean): string | null {
  if (ctx.settings.latexPreamble !== preamble) { // other macros and colours
    translated.clear();
    preamble = ctx.settings.latexPreamble;
    colors = new Colors();
    colors.learn(preamble);
  }
  const key = (display ? 'D' : 'I') + latex;
  let typst = translated.get(key);
  if (typst === undefined) {
    if (translated.size >= MAX_KEPT) translated.clear();
    translated.set(key, typst = latexToTypst(normalizeLatex(expandMacros(latex, ctx.macros)), display, colors));
  }
  return typst;
}

/** Text for between $ and $. A formula nothing understands is shown in red instead of breaking the document. */
export function math(latex: string, ctx: MathContext, display = false): string {
  if (!latex.trim()) return 'square.stroked.dotted';
  const native = inTypst(latex, ctx, display);
  if (native !== null) return native || 'space';
  const expanded = expandMacros(latex, ctx.macros);
  const own = /\\begin\{(?:align|gather|equation|multline|flalign|alignat|eqnarray)\*?\}/.test(expanded);
  const picture = ctx.picture(own ? expanded : `$${display ? '\\displaystyle ' : ''}${expanded}$`);
  if (!picture) return 'dots.h'; // being made
  if ('error' in picture) {
    ctx.warn(`Formula ${latex.length > 60 ? `${latex.slice(0, 60)}…` : latex}: ${picture.error}`);
    return `#text(fill: red)[${escapeText(latex)}]`;
  }
  // TeX set it at 10 pt.
  const [height, depth] = [(picture.height + picture.depth) / 10, picture.depth / 10];
  return `#box(baseline: ${depth.toFixed(3)}em, image(${str(picture.file)}, height: ${height.toFixed(3)}em, alt: ${str(latex)}))`;
}
