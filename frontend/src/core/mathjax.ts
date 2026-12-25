// Draws formulas Typst has no way to write. MathJax knows nearly all of LaTeX's math, and its letters
// have the same design as Typst's (Computer Modern), so such formulas do not stand out.
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { SVG } from 'mathjax-full/js/output/svg.js';

/** `require` and `autoload` load files, `html` makes links and scripts, the others hide mistakes. */
const LEFT_OUT = ['require', 'autoload', 'html', 'noerrors', 'noundefined', 'physics', 'setoptions'];

type Convert = (latex: string, display: boolean) => string;
let engines: { plain: Convert; physics: Convert } | undefined;

function create(packages: string[]): Convert {
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const document = mathjax.document('', {
    InputJax: new TeX({ packages, formatError: (_: unknown, error: Error) => { throw error; } }),
    OutputJax: new SVG({ fontCache: 'none' }),
  });
  return (latex, display) => adaptor.innerHTML(document.convert(latex, { display }));
}

export interface DrawnMath { svg: string; /** In em. */ height: number; depth: number }

/** Throws if MathJax does not know something either. */
export function drawMath(latex: string, display: boolean, hebrewFont: string): DrawnMath {
  const packages = AllPackages.filter((name) => !LEFT_OUT.includes(name));
  // The physics package changes the meaning of ordinary commands (\div, \Re), so it is only a second choice.
  engines ??= { plain: create(packages), physics: create([...packages, 'physics']) };
  let svg: string;
  try { svg = engines.plain(latex, display); } catch (error) {
    try { svg = engines.physics(latex, display); } catch { throw error; }
  }
  if (/data-mjx-error|<merror|data-mml-node="merror"/.test(svg)) throw new Error('This formula could not be drawn');
  const [, , top, , height] = /viewBox="([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+)"/.exec(svg)?.map(Number) ?? [];
  if (!height) throw new Error('This formula could not be drawn');
  return {
    svg: svg.replace(/^<svg style="[^"]*"/, '<svg').replaceAll('currentColor', '#000')
      .replace(/font-family="[^"]*"/g, `font-family="${hebrewFont}"`),
    height: height / 1000,
    depth: (top! + height) / 1000,
  };
}
