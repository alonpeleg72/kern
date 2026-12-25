// Builds the LaTeX file for one formula or picture, and reads what TeX has to say about it.
import type { LatexRequest } from '../../shared/app.ts';

const HEBREW_RUN = /[\u0590-\u05FF\uFB1D-\uFB4F](?:[\u0590-\u05FF\uFB1D-\uFB4F "'־,.-]*[\u0590-\u05FF\uFB1D-\uFB4F])?/g;

/** Loaded without asking when the code uses them. */
const AUTOMATIC: [RegExp, string][] = [
  [/\\begin\{tikzcd\}/, '\\usepackage{tikz-cd}'],
  [/\\begin\{(axis|semilogxaxis|semilogyaxis|loglogaxis|polaraxis)\}|\\addplot/, '\\usepackage{pgfplots}'],
  [/\\begin\{circuitikz\}|to\s*\[\s*(R|C|L|V|battery\d?)\b/, '\\usepackage{circuitikz}'],
  [/\\chemfig/, '\\usepackage{chemfig}'],
  [/\\tdplot/, '\\usepackage{tikz-3dplot}'],
  [/\\begin\{feynhand\}/, '\\usepackage{tikz-feynhand}'],
];
/** Code that is one picture is as wide as the picture; anything else is set in lines as wide as a page's text. */
const PICTURE = /^\s*(\\begin\{(tikzpicture|tikzcd|circuitikz|tabular|array|picture)\}[\s\S]*\\end\{\2\}|\\(tikz|chemfig|includegraphics)\b[\s\S]*|\$[^$]+\$)\s*$/;

/** `hebrew` writes a run of Hebrew letters, which plain LaTeX does not know. */
export function buildDocument({ preamble, body, width }: LatexRequest, engine: 'bundled' | 'installed', hebrew?: (run: string) => string): string {
  const whole = /^([\s\S]*?)\\begin\{document\}([\s\S]*?)(?:\\end\{document\}|$)/.exec(body);
  const typed = (whole ? whole[2]! : body).trim();
  const code = hebrew ? typed.replace(HEBREW_RUN, hebrew) : typed;
  const own = `${preamble}\n${whole ? whole[1]! : ''}`.replace(/\\documentclass\s*(\[[^\]]*\])?\s*\{[^}]*\}/g, '');
  const automatic = AUTOMATIC.filter(([used, line]) => used.test(code) && !own.includes(line.slice(12, -1))).map(([, line]) => line);
  const box = PICTURE.test(code) ? `\\ignorespaces\n${code}\n\\unskip` : `\\begin{minipage}{${width}pt}\n${code}\n\\end{minipage}`;
  return [
    engine === 'installed' ? '\\documentclass{article}\n\\usepackage{tikz}'
      : '\\renewcommand{\\textbullet}{\\ensuremath{\\bullet}}', // the usual one needs a font that is not bundled
    '\\usepackage{amsmath}\\usepackage{amssymb}', ...automatic, own,
    '\\begin{document}',
    `\\setbox0=\\hbox{${engine === 'bundled' ? '\\special{kern:here}' : ''}${box}}`,
    '\\typeout{KERN-SIZE \\the\\wd0 \\the\\ht0 \\the\\dp0}',
    ...(engine === 'installed' ? [
      '\\ifdefined\\pdfhorigin\\pdfhorigin=0pt\\pdfvorigin=0pt\\hoffset=0pt\\voffset=0pt\\else\\hoffset=-1in\\voffset=-1in\\fi',
      '\\pdfpagewidth=\\wd0 \\pdfpageheight=\\dimexpr\\ht0+\\dp0\\relax',
      '\\shipout\\box0',
      '\\end{document}',
    ] : ['\\shipout\\box0', '\\end{document}']),
  ].filter(Boolean).join('\n');
}

export interface Size { width: number; height: number; depth: number }

export function readSize(log: string): Size | null {
  const [, width, height, depth] = /KERN-SIZE ([\d.-]+)pt\s*([\d.-]+)pt\s*([\d.-]+)pt/.exec(log.replace(/\r?\n(?=[\d.]*pt)/g, '')) ?? [];
  return width === undefined ? null : { width: +width, height: +height!, depth: +depth! };
}

/** TeX's first complaint, with the piece of code it is about. */
export function readError(log: string): string {
  const [, message = 'LaTeX could not typeset this', rest = ''] = /^! (?:LaTeX Error: |Package )?(.*)$([\s\S]*)/m.exec(log) ?? [];
  const near = /^l\.\d+ (.*)$/m.exec(rest)?.[1]?.trim();
  // Some packages say what is wrong only on a later line.
  const detail = /Error:\s*$/.test(message) ? ` ${/^[(\s]*(?:\w+\))?\s*(\S.*)$/m.exec(rest)?.[1] ?? ''}` : '';
  return `${message.trim()}${detail}${near && !near.includes('\\begin{document}') && !/^\\(setbox|csname)/.test(near) ? ` (near ${near.slice(-60)})` : ''}`;
}
