// Builds the LaTeX file for one formula or picture, and reads what TeX has to say about it.
import type { LatexRequest } from '../../shared/app.ts';

const HEBREW_RUN = /[\u0590-\u05FF\uFB1D-\uFB4F](?:[\u0590-\u05FF\uFB1D-\uFB4F "'־,.-]*[\u0590-\u05FF\uFB1D-\uFB4F])?/g;

/** Loaded without asking when the code uses them. */
const AUTOMATIC: [RegExp, string][] = [
  [/\\begin\{tikzcd\}/, '\\usepackage{tikz-cd}'],
  [/\\begin\{(axis|semilogxaxis|semilogyaxis|loglogaxis|polaraxis)\}|\\addplot/, '\\usepackage{pgfplots}'],
  [/\\begin\{circuitikz\}|to\s*\[\s*(R|C|L|V|battery\d?)\b|\[[^\]]*\b((x?n?or|n?and|not|buffer) port|npn|pnp|[np]mos|[np]igfete?|op amp|american)\b/, '\\usepackage{circuitikz}'],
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
  const box = PICTURE.test(code.replace(/^(\s*%.*\n)+/, '')) ? `\\ignorespaces\n${code}\n\\unskip` : `\\begin{minipage}{${width}pt}\n${code}\n\\end{minipage}`;
  return [
    engine === 'installed' ? '\\documentclass{article}\n\\usepackage{tikz}'
      // The usual ones need fonts that are not bundled.
      : '\\renewcommand{\\textbullet}{\\ensuremath{\\bullet}}\\renewcommand{\\textdollar}{\\char"24 }',
    '\\usepackage{amsmath}\\usepackage{amssymb}', engine === 'bundled' ? `\\let\\boldsymbol\\pmb${TRANSFORMS}` : '', ...automatic, own,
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

/** Scaling and turning are the printer's work; here dvi.ts does it. */
const TRANSFORMS = String.raw`\makeatletter\def\Gscale@start{\special{kern:scale \Gscale@x\space\Gscale@y}}\def\Gscale@end{\special{kern:end}}\def\Grot@start{\special{kern:rotate \Grot@angle}}\def\Grot@end{\special{kern:end}}\makeatother`;

const DEFINITION = /\\(usepackage|RequirePackage|definecolor|providecolor|colorlet|usetikzlibrary|usepgfplotslibrary|tikzset|pgfplotsset|ctikzset|tikzstyle|newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|def)(?![A-Za-z])\*?/g;
/** Part of what every picture starts with. */
const LOADED = new Set(['tikz', 'pgf', 'xcolor', 'color', 'graphicx', 'graphics', 'amsmath', 'amssymb', 'amsfonts']);
/** What marks a change of language or direction, which one picture does without. */
const LANGUAGES = ['LR', 'RL', 'textenglish', 'texthebrew', 'textLR', 'textRL'].map((name) => `\\providecommand{\\${name}}[1]{#1}`).join('');

/**
 * A preamble written for a whole document, with only what a picture needs of it: packages that exist here, colours,
 * settings of TikZ, and the commands `body` uses, straight away or through others.
 */
export function reducedPreamble(preamble: string, body: string, hasPackage: (name: string) => boolean): string {
  const clean = preamble.replace(/(?<!\\)%.*$/gm, '');
  const setup: string[] = [];
  const commands = new Map<string, string>();
  for (let match; (match = DEFINITION.exec(clean));) {
    const kind = match[1]!;
    let at = DEFINITION.lastIndex;
    const skip = () => { at += /^\s*/.exec(clean.slice(at))![0].length; };
    const group = (open = '{', close = '}') => {
      skip();
      if (clean[at] !== open) return '';
      const from = at;
      for (let depth = 0; at < clean.length; at++) {
        if (clean[at] === '\\') at++;
        else if (clean[at] === open) depth++;
        else if (clean[at] === close && --depth === 0) { at++; break; }
      }
      return clean.slice(from + 1, at - 1);
    };
    const start = match.index;
    if (/command$|Command$|Operator$|^def$/.test(kind)) {
      skip();
      const name = clean[at] === '{' ? group().trim() : /^\\(?:[A-Za-z@]+|.)/.exec(clean.slice(at))?.[0] ?? '';
      if (clean[at - 1] !== '}') at += name.length;
      if (kind === 'def') at += /^[^{]*/.exec(clean.slice(at))![0].length;
      else while (group('[', ']')) skip();
      group();
      commands.set(name, clean.slice(start, at));
    } else if (/^(usepackage|RequirePackage)$/.test(kind)) {
      const options = group('[', ']');
      // The large ones only if they are used: together they are more than fits in TeX's memory.
      const unused = (name: string) => AUTOMATIC.some(([used, line]) => line.endsWith(`{${name}}`) && !used.test(body));
      const names = group().split(',').map((name) => name.trim()).filter((name) => !LOADED.has(name) && hasPackage(name) && !unused(name));
      if (names.length) setup.push(`\\usepackage${options ? `[${options}]` : ''}{${names.join(',')}}`);
    } else {
      group('[', ']');
      while (group()) skip();
      // Which version of pgfplots to look like: a newer one than ours, it may be.
      setup.push(clean.slice(start, at).trim().replace(/\bcompat\s*=\s*[\w.]+\s*,?/, ''));
    }
    DEFINITION.lastIndex = Math.max(at, start + 1);
  }
  const used = new Map<string, string>();
  const need = (code: string) => {
    for (const [name] of code.matchAll(/\\(?:[A-Za-z@]+|.)/g)) {
      const definition = commands.get(name);
      if (definition && !used.has(name)) { used.set(name, ''); need(definition); used.delete(name); used.set(name, definition); }
    }
  };
  const has = (name: string) => setup.some((line) => line.startsWith('\\usepackage') && line.includes(name)) || AUTOMATIC.some(([used, line]) => line.endsWith(`{${name}}`) && used.test(body));
  const kept = setup.filter((line) => !(/^\\(pgfplotsset|usepgfplotslibrary)/.test(line) && !has('pgfplots')) && !(line.startsWith('\\ctikzset') && !has('circuitikz')));
  need(body + kept.join('\n'));
  return [...kept, ...used.values(), LANGUAGES].join('\n');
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
