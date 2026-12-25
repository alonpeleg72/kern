// A LaTeX formula in a Typst document. Three ways, best first:
// 1. Typst's own math, which looks, breaks and copies best;
// 2. drawn by MathJax, for what Typst cannot write;
// 3. drawn by TeX itself, for commands of LaTeX packages.
import type { Context } from './feature.ts';
import { latexToTypst, normalizeLatex } from './latex.ts';
import { expandMacros } from './macros.ts';
import { drawMath, type DrawnMath } from './mathjax.ts';
import { escapeText, str } from './typst.ts';

type MathContext = Pick<Context, 'warn' | 'macros' | 'settings' | 'picture' | 'svg'>;

/** Text for between $ and $. A formula nothing understands is shown in red instead of breaking the document. */
export function math(latex: string, ctx: MathContext, display = false): string {
  if (!latex.trim()) return 'square.stroked.dotted';
  const expanded = expandMacros(latex, ctx.macros);
  const input = normalizeLatex(expanded);
  const native = latexToTypst(input, display);
  if (native !== null) return native || 'space';

  let drawn: DrawnMath;
  try {
    drawn = drawMath(input, display, ctx.settings.hebrewFont);
  } catch (error) {
    const own = /\\begin\{(?:align|gather|equation|multline|flalign|alignat|eqnarray)\*?\}/.test(expanded);
    const picture = ctx.picture(own ? expanded : `$${display ? '\\displaystyle ' : ''}${expanded}$`);
    if (!picture) return 'dots.h'; // being made
    if ('error' in picture) {
      ctx.warn(`Formula ${latex.length > 60 ? `${latex.slice(0, 60)}…` : latex}: ${(error as Error).message}`);
      return `#text(fill: red)[${escapeText(latex)}]`;
    }
    // TeX set it at 10 pt.
    return placed(picture.file, (picture.height + picture.depth) / 10, picture.depth / 10, latex);
  }
  return placed(ctx.svg(drawn.svg), drawn.height, drawn.depth, latex);
}

const placed = (file: string, height: number, depth: number, latex: string) =>
  `#box(baseline: ${depth.toFixed(3)}em, image(${str(file)}, height: ${height.toFixed(3)}em, alt: ${str(latex)}))`;
