// LaTeX code written into a LyX document -> the editor's own nodes. Such code often stands around ordinary paragraphs:
// \begin{mybox}{Title} in one place, \end{mybox} pages later. So all blocks of a container are read as one stream.
// What only TeX can set, such as TikZ, is kept as LaTeX, and what only makes sense to LaTeX itself as a note.
import type { DocNode } from '../core/feature.ts';
import { expandMacros, parseMacros, readArgument, type Macros } from '../core/macros.ts';
import { cleanLabel } from '../core/typst.ts';
import type { Colors } from '../core/colors.ts';
import emoji from './emoji.json' with { type: 'json' };
import { flatten, isInline, joinMarks, labelNode, note, paragraphs, plain, code as codeNode, some, text, tidy, type Mark } from './nodes.ts';

interface BoxStyle { args: number; optional: string | null; options: string }
export interface TexContext {
  colors: Colors;
  /** Everything the document defines for LaTeX. */
  preamble: string;
  macros: Macros;
  boxes: Map<string, BoxStyle>;
  listings: Map<string, BoxStyle>;
  theorems: Map<string, { label: string; numbered: boolean }>;
  /** A theorem-like box by its LaTeX name or its label, or null if that is not one. */
  environment(name: string, title: string, label?: string, numbered?: boolean): DocNode | null;
  image(path: string, options: Record<string, string>): DocNode;
  reference(target: string, command: string): DocNode[];
  citation(keys: string, before: string, after: string, command: string): DocNode[];
  heading(level: string, content: DocNode[], numbered: boolean): DocNode;
  report(what: string): void;
}

/** \name[2][default]{...}: the command that defines boxes, wherever it is in `latex`. */
function definitions(latex: string, command: string): [string, BoxStyle][] {
  const found: [string, BoxStyle][] = [];
  for (const match of latex.matchAll(new RegExp(`\\\\(?:re)?${command}\\s*(?:\\[[^\\]]*\\]\\s*)?\\{\\s*\\\\?([\\w*]+)\\s*\\}`, 'g'))) {
    let at = match.index + match[0].length;
    const brackets = () => { const part = /^\s*\[((?:[^[\]]|\[[^\]]*\])*)\]/.exec(latex.slice(at)); if (part) at += part[0].length; return part?.[1] ?? null; };
    const args = parseInt(brackets() ?? '0', 10) || 0;
    const optional = brackets();
    found.push([match[1]!, { args, optional, options: readArgument(latex, at)?.value ?? '' }]);
  }
  return found;
}

/** Learns what a piece of preamble defines. */
export function learn(ctx: TexContext, latex: string) {
  const clean = latex.replace(/(?<!\\)%.*$/gm, '');
  ctx.preamble += `${ctx.preamble ? '\n' : ''}${latex}`;
  ctx.macros = parseMacros(ctx.preamble);
  ctx.colors.learn(latex);
  for (const [name, style] of definitions(clean, 'newtcolorbox')) ctx.boxes.set(name, style);
  for (const [name, style] of definitions(clean, 'newtcblisting')) ctx.listings.set(name, style);
  for (const [, name] of clean.matchAll(/\\(?:lstnewenvironment|newminted(?:\[(?=\w))?)\s*\{(\w+)\}/g)) ctx.listings.set(name!, { args: 0, optional: '', options: '' });
  for (const [, star, name, label] of clean.matchAll(/\\newtheorem(\*?)\s*\{(\w+\*?)\}\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g)) ctx.theorems.set(name!, { label: label!, numbered: !star });
  for (const [, name, label] of clean.matchAll(/\\newtcbtheorem\s*(?:\[[^\]]*\]\s*)?\{(\w+)\}\s*\{([^{}]*)\}/g)) ctx.theorems.set(name!, { label: label!, numbered: true });
}

/** "colback=red!5, title={a, b}" */
export function options(source: string): Record<string, string> {
  const found: Record<string, string> = {};
  let depth = 0;
  let part = '';
  for (const letter of `${source},`) {
    if (letter === ',' && depth === 0) {
      const [, key, value] = /^\s*([^=]*?)\s*(?:=\s*([\s\S]*?)\s*)?$/.exec(part)!;
      if (key) found[key] = value === undefined ? 'true' : /^\{[\s\S]*\}$/.test(value) ? value.slice(1, -1) : value;
      part = '';
    } else {
      if (letter === '{' || letter === '[') depth++;
      if (letter === '}' || letter === ']') depth--;
      part += letter;
    }
  }
  return found;
}

const MATH = /^(equation|align|gather|multline|flalign|alignat|eqnarray|displaymath|math|dmath)\*?$/;
const LISTINGS = /^(lstlisting|verbatim|Verbatim|minted|alltt)\*?$/;
/** Only an effect on what follows, none that shows by itself. */
const SILENT = /^(noindent|indent|centering|raggedright|raggedleft|sloppy|fussy|protect|relax|leavevmode|ignorespaces|unskip|null|strut|normalfont|rmfamily|upshape|mdseries|selectfont|setstretch|onehalfspacing|doublespacing|singlespacing|frenchspacing|nonfrenchspacing|allowbreak|nobreak|begingroup|endgroup|bgroup|egroup|hypersetup|setLTR|setRTL|setlength|addtolength|setcounter|addtocounter|stepcounter|pagestyle|thispagestyle|pagenumbering|enlargethispage|markboth|markright|phantomsection|addcontentsline|FloatBarrier|setstretch|vfill|vfil|bfseries|itshape|ttfamily|sffamily|slshape|scshape|em|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|color|selectlanguage|newline|linebreak|nolinebreak|nopagebreak)$/;
const DEFINES = /^(definecolor|providecolor|colorlet|newcommand|renewcommand|providecommand|DeclareMathOperator|def|let|usetikzlibrary|usepgfplotslibrary|tikzset|pgfplotsset|tikzstyle|lstset|lstdefinelanguage|lstdefinestyle|tcbset|tcbuselibrary|newtcolorbox|newtcblisting|newtheorem|newenvironment|renewenvironment|newtcbtheorem|usepackage|newsavebox|newlength|newcounter)$/;
const MARKS: Record<string, Mark[]> = {
  textbf: [{ type: 'bold' }], textit: [{ type: 'italic' }], emph: [{ type: 'italic' }], textsl: [{ type: 'italic' }], underline: [{ type: 'underline' }], uline: [{ type: 'underline' }], uuline: [{ type: 'underline' }], uwave: [{ type: 'underline' }],
  sout: [{ type: 'strike' }], xout: [{ type: 'strike' }], st: [{ type: 'strike' }], texttt: [{ type: 'code' }], textsc: [{ type: 'smallCaps' }], textsuperscript: [{ type: 'superscript' }], textsubscript: [{ type: 'subscript' }],
  textsf: [{ type: 'textStyle', attrs: { fontFamily: 'Heebo' } }], hl: [{ type: 'highlight' }],
  // Kern finds out directions and languages by itself.
  textenglish: [], texthebrew: [], textlatin: [], LR: [], RL: [], textLR: [], textRL: [], beginL: [], L: [], R: [], text: [], textrm: [], textnormal: [], textup: [], textmd: [], mbox: [], hbox: [], fbox: [], makebox: [], parbox: [], raisebox: [],
};
/** Declarations: they count until the group they are in ends. */
const SWITCHES: Record<string, Mark> = {
  bfseries: { type: 'bold' }, itshape: { type: 'italic' }, slshape: { type: 'italic' }, em: { type: 'italic' }, ttfamily: { type: 'code' }, scshape: { type: 'smallCaps' }, sffamily: MARKS.textsf![0]!,
};
/** Arguments that say how, before the one that is the text. */
const FIRST_ARGUMENTS: Record<string, number> = { parbox: 1, raisebox: 1 };
const LETTERS: Record<string, string> = {
  ldots: '…', dots: '…', textellipsis: '…', slash: '/', textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', textbar: '|', textless: '<', textgreater: '>', textendash: '–', textemdash: '—', textbullet: '•', textperiodcentered: '·',
  textquotedblleft: '“', textquotedblright: '”', textquoteleft: '‘', textquoteright: '’', textquotedbl: '"', textquotesingle: "'", textdegree: '°', texttrademark: '™', textregistered: '®', copyright: '©', textcopyright: '©', pounds: '£', texteuro: '€', euro: '€', textvisiblespace: '␣',
  S: '§', P: '¶', dag: '†', ddag: '‡', ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', o: 'ø', O: 'Ø', aa: 'å', AA: 'Å', l: 'ł', i: 'ı', quad: '\u2003', qquad: '\u2003\u2003', enspace: '\u2002', enskip: '\u2002', thinspace: '\u2009', nobreakspace: '\u00a0', space: ' ', checkmark: '✓',
};
const ACCENTS: Record<string, string> = { '`': '\u0300', "'": '\u0301', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327', r: '\u030A', k: '\u0328', d: '\u0323', b: '\u0331' };
const TONES: Record<string, string> = { light: '\u{1F3FB}', 'medium-light': '\u{1F3FC}', medium: '\u{1F3FD}', 'medium-dark': '\u{1F3FE}', dark: '\u{1F3FF}' };
/** Kern's names of programming languages. */
const LANGUAGES: Record<string, string> = { python: 'python', c: 'c', ansic: 'c', 'c++': 'cpp', cpp: 'cpp', 'c#': 'csharp', csharp: 'csharp', java: 'java', javascript: 'javascript', typescript: 'typescript', rust: 'rust', go: 'go', sql: 'sql', bash: 'bash', sh: 'bash', r: 'r', html: 'xml', xml: 'xml', css: 'css', json: 'json' };

/** A programming language, as its name in Kern and, if Kern has none, as something to show. */
export function language(name: string): { language: string; shown: string } {
  const clean = name.replace(/^\{?\s*(?:\[[^\]]*\])?\s*|\}$/g, '').trim();
  const found = LANGUAGES[clean.toLowerCase()] ?? '';
  return { language: found, shown: found || !clean || /^(plain|text)$/i.test(clean) ? '' : clean };
}

export function emojiNamed(name: string): string | null {
  const names = emoji as Record<string, string>;
  const [, base = name, tone] = /^(.*): ([a-z-]+) skin tone$/.exec(name) ?? [];
  const found = names[name] ?? names[base];
  return found ? (tone && TONES[tone] ? found.replace(/^(.)\uFE0F?/u, `$1${TONES[tone]}`) : found) : null;
}

/** A length in em; `size` is the size of the text in points. Null for one that depends on the page. */
export function toEm(length: string, size = 10): number | null {
  const [, value, unit] = /^\s*([-+]?[\d.]+)\s*(em|ex|pt|bp|cm|mm|in|pc|dd|sp|px|mu)\b/.exec(length) ?? [];
  if (!unit) return null;
  const points = { em: size, ex: size * .43, pt: 1, bp: 1.004, cm: 28.45, mm: 2.845, in: 72.27, pc: 12, dd: 1.07, sp: 0, px: 1, mu: size / 18 }[unit]!;
  return Math.max(-10, Math.min(60, +(+value! * points / size).toFixed(2)));
}

/** A display formula as LaTeX has it -> what Kern keeps, with its labels. */
export function displayMath(source: string): DocNode {
  const labels = [...source.matchAll(/\\label\s*\{([^{}]*)\}/g)].map((match) => match[1]!);
  let latex = source.replace(/\s*\\label\s*\{[^{}]*\}/g, '').trim();
  let numbered = 'no';
  const outer = /^\\begin\{(\w+)(\*?)\}([\s\S]*)\\end\{\1\2\}$/.exec(latex);
  if (outer && MATH.test(outer[1]!)) {
    const [, name, star, body] = outer as unknown as [string, string, string, string];
    if (!star && !/^(displaymath|math)$/.test(name)) numbered = /\\(nonumber|notag)/.test(body) && name === 'equation' ? 'no' : 'yes';
    const inner = body.replace(/\\(nonumber|notag)(?![A-Za-z])/g, '').trim();
    if (/^(equation|displaymath|math|dmath)$/.test(name)) latex = inner;
    // Two columns of signs around the relation: one is enough here.
    else if (name === 'eqnarray') latex = `\\begin{aligned}${inner.replace(/&([^&\\]*(?:\\[^\\&][^&\\]*)*)&/g, '&$1')}\\end{aligned}`;
    else if (name === 'alignat') latex = `\\begin{aligned}${inner.replace(/^\{\d+\}/, '')}\\end{aligned}`;
    else if (name === 'multline') latex = `\\begin{gathered}${inner}\\end{gathered}`;
    else latex = `\\begin{${name === 'gather' ? 'gathered' : 'aligned'}}${inner}\\end{${name === 'gather' ? 'gathered' : 'aligned'}}`;
  } else latex = latex.replace(/^\\\[([\s\S]*)\\\]$|^\$\$([\s\S]*)\$\$$/, (_, a, b) => a ?? b).trim();
  // An empty line ends a formula in TeX, and says nothing here.
  return { type: 'mathBlock', attrs: { latex: latex.replace(/\n\s*\n/g, '\n').trim(), numbered: labels.length && numbered === 'no' ? 'yes' : numbered, label: labels[0] ?? '', ...(labels.length > 1 ? { labels } : {}) } };
}

interface Frame {
  /** The environment, or '' for a group in braces. */ env: string;
  /** Groups in the middle of a line. */ inline: boolean;
  marks: Mark[]; align?: string | undefined;
  /** Definitions and comments that belong to the next picture. */ pending: string[];
  out: DocNode[]; wrap: (blocks: DocNode[]) => DocNode[];
  /** Text of a command that was given its argument in pieces. */ from?: DocNode[];
  source: string;
}

export function weave(blocks: DocNode[], ctx: TexContext, depth = 0): DocNode[] {
  if (!blocks.some((block) => block.content?.some(({ type }) => type === 'tex'))) return blocks;
  return new Weaver(ctx, depth).run(joined(blocks));
}

/** Neighbouring pieces of code as one, and pictures whose code goes over several paragraphs. */
function joined(blocks: DocNode[]): DocNode[] {
  const only = (block: DocNode | undefined) => (block?.type === 'paragraph' && block.content?.length && block.content.every(({ type }) => type === 'tex') ? block.content.map((node) => node.text).join('') : null);
  const out: DocNode[] = [];
  for (let i = 0; i < blocks.length; i++) {
    let source = only(blocks[i]);
    if (source === null) {
      const block = blocks[i]!;
      if (block.type !== 'paragraph') { out.push(block); continue; }
      const content: DocNode[] = [];
      for (const node of block.content ?? []) {
        const last = content.at(-1);
        if (node.type === 'tex' && last?.type === 'tex') content[content.length - 1] = { type: 'tex', text: last.text! + node.text! }; else content.push(node);
      }
      out.push({ ...block, content });
      continue;
    }
    for (;;) {
      const open = /\\begin\{([^{}]+)\}(?![\s\S]*\\end\{\1\})/.exec(source.replace(/(?<!\\)%.*$/gm, ''))?.[1];
      if (!open || !/^(tikz|circuit|tabular|array|longtable|picture|axis|lstlisting|verbatim|minted|scope|forest)/.test(open)) break;
      let end = i + 1;
      while (end < blocks.length && only(blocks[end]) !== null && !only(blocks[end])!.includes(`\\end{${open}}`)) end++;
      if (end >= blocks.length || only(blocks[end]) === null) break;
      source += blocks.slice(i + 1, end + 1).map((block) => `\n${only(block)}`).join('');
      i = end;
    }
    out.push({ ...blocks[i]!, content: [{ type: 'tex', text: source }] });
  }
  return out;
}

class Weaver {
  private readonly ctx: TexContext;
  private readonly depth: number;
  private line: DocNode[] = [];
  private attrs: Record<string, unknown> = {};
  private readonly frames: Frame[] = [{ env: '', inline: false, marks: [], pending: [], out: [], wrap: (blocks) => blocks, source: '' }];

  constructor(ctx: TexContext, depth: number) { this.ctx = ctx; this.depth = depth; }

  run(blocks: DocNode[]): DocNode[] {
    for (const block of blocks) {
      if (block.type === 'paragraph' && (block.content?.some(({ type }) => type === 'tex') || this.frames.length > 1)) {
        this.attrs = block.attrs ?? {};
        for (const node of block.content ?? []) if (node.type === 'tex') this.read(node.text!); else this.add(node);
        this.endLine();
        this.attrs = {};
      } else { this.endLine(); this.top.out.push(block); }
    }
    while (this.frames.length > 1) this.close(true);
    this.endLine();
    this.unused(this.frames[0]!);
    return this.frames[0]!.out;
  }

  /** The innermost frame that holds paragraphs. */
  private get top() { return this.frames.findLast(({ inline }) => !inline)!; }
  private get marks() { return this.frames.flatMap(({ marks }) => marks); }
  private get align() { return this.frames.findLast(({ align }) => align)?.align; }

  private add(node: DocNode) {
    const { marks } = this;
    this.line.push(node.type === 'text' && marks.length ? { ...node, marks: joinMarks([...marks, ...node.marks ?? []]) } : node);
  }
  private endLine() {
    if (!this.line.length) return;
    const { align } = this;
    this.top.out.push(...paragraphs(this.line, { ...this.attrs, ...(align && !this.attrs.align ? { align } : {}) }));
    this.line = [];
  }
  private block(...nodes: DocNode[]) { this.line.push(...nodes); }

  private open(env: string, source: string, frame: Partial<Frame> = {}) {
    if (!frame.inline) this.endLine();
    this.frames.push({ env, source, inline: false, marks: [], pending: [], out: [], wrap: (blocks) => blocks, ...frame });
  }
  /** `lost`: its end never came. What was in it stays, on its own. */
  private close(lost = false) {
    const frame = this.frames.at(-1)!;
    if (!frame.inline) this.endLine();
    this.unused(frame);
    this.frames.pop();
    if (frame.inline) return;
    this.top.out.push(...(lost && frame.env !== 'item' ? [...(frame.source ? [{ type: 'paragraph', content: [note(frame.source, 'latex')] }] : []), ...frame.out] : frame.wrap(frame.out)));
  }
  private unused({ pending, inline, out }: Frame) {
    const rest = pending.join('\n').trim();
    pending.length = 0;
    if (!/[\p{L}\p{N}]/u.test(rest)) return;
    if (inline) this.line.push(note(rest, 'latex')); else out.push({ type: 'paragraph', content: [note(rest, 'latex')] });
  }

  /** Code for TeX, with the definitions made for it. */
  private raw(source: string) {
    const setup = this.frames.flatMap((frame) => frame.pending.splice(0));
    this.block(codeNode('latex', [...setup, source].join('\n').replace(/\n\s*\n/g, '\n').trim(), this.align ? { align: this.align } : undefined));
  }

  private inner(source: string): DocNode[] {
    return this.depth > 8 ? [note(source, 'latex')] : new Weaver(this.ctx, this.depth + 1).run([{ type: 'paragraph', content: [{ type: 'tex', text: source }] }]);
  }
  private title(source: string) { return plain(this.inner(source)); }

  private read(source: string) {
    const { ctx } = this;
    let at = 0;
    let plainText = '';
    const flush = () => { if (plainText) this.add(text(plainText)); plainText = ''; };
    const group = () => { const found = readArgument(source, at); if (found) at = found.end; return found?.value ?? ''; };
    const bracket = () => {
      const found = /^\s*\[((?:[^[\]{}]|\{(?:[^{}]|\{[^{}]*\})*\}|\[[^\]]*\])*)\]/.exec(source.slice(at));
      if (found) at += found[0].length;
      return found?.[1] ?? null;
    };
    const followedBy = (pattern: RegExp) => pattern.test(source.slice(at));
    const styled = ({ args, optional }: BoxStyle) => {
      const values: string[] = [];
      if (optional !== null) values.push(bracket() ?? optional);
      while (values.length < args) values.push(followedBy(/^\s*\{/) ? group() : '');
      return (template: string) => template.replace(/#(\d)/g, (_, n) => values[+n - 1] ?? '');
    };

    while (at < source.length) {
      const rest = source.slice(at);
      let match: RegExpExecArray | null;
      if ((match = /^(?<!\\)%[^\n]*(\n|$)/.exec(rest))) {
        at += match[0].length;
        if (/[\p{L}\p{N}]/u.test(match[0])) this.frames.at(-1)!.pending.push(match[0].trimEnd());
      } else if ((match = /^\s*\n\s*\n\s*/.exec(rest))) { flush(); this.endLine(); at += match[0].length; }
      else if ((match = /^\s+/.exec(rest))) { plainText += ' '; at += match[0].length; }
      else if ((match = /^\$\$([\s\S]*?)\$\$/.exec(rest) ?? /^\\\[([\s\S]*?)\\\]/.exec(rest))) { flush(); this.block(displayMath(match[0])); at += match[0].length; }
      else if ((match = /^\$((?:\\[\s\S]|[^$\\])+)\$/.exec(rest) ?? /^\\\(([\s\S]*?)\\\)/.exec(rest))) { flush(); this.add({ type: 'mathInline', attrs: { latex: match[1]!.trim() } }); at += match[0].length; }
      else if ((match = /^\\begin\s*\{([^{}]+)\}/.exec(rest))) { flush(); at += match[0].length; at = this.begin(match[1]!, source, at, styled, () => at); }
      else if ((match = /^\\end\s*\{([^{}]+)\}/.exec(rest))) {
        flush();
        at += match[0].length;
        const found = this.frames.findLastIndex(({ env }) => env === match![1]);
        if (found > 0) while (this.frames.length > found) this.close(this.frames.length - 1 > found);
        else this.stray(match[0]);
      } else if (rest[0] === '{') { flush(); this.open('', '', { inline: true }); at++; }
      else if (rest[0] === '}') { flush(); at++; if (this.frames.length > 1 && this.frames.at(-1)!.inline) this.close(); }
      else if ((match = /^\\([A-Za-z@]+)\*?/.exec(rest))) {
        const from = at;
        at += match[0].length;
        const letter = LETTERS[match[1]!];
        if (letter !== undefined) { plainText += letter; if (followedBy(/^\{\}/)) at += 2; else at += /^\s*/.exec(source.slice(at))![0].length; continue; }
        flush();
        at = this.command(match[1]!, match[0].endsWith('*'), source, from, at, { group, bracket, followedBy, move: (to) => { at = to; }, now: () => at });
      } else if ((match = /^\\\\\*?(\s*\[[^\]]*\])?\s*/.exec(rest))) { flush(); this.add({ type: 'hardBreak' }); at += match[0].length; }
      else if ((match = /^\\([`'^"~=.])\s*(?:\{(\\?[A-Za-z]?)\}|(\\?[A-Za-z]))/.exec(rest))) { plainText += ((match[2] ?? match[3])!.replace('\\', '') + ACCENTS[match[1]!]).normalize('NFC'); at += match[0].length; }
      else if ((match = /^\\([\s\S])/.exec(rest))) { plainText += { ',': '\u2009', ' ': ' ', '\n': ' ', ';': '\u2005', ':': '\u2005', '!': '', '-': '\u00ad', '/': '', '@': '' }[match[1]!] ?? match[1]!; at += 2; }
      else if ((match = /^(---|--|``|''|~)/.exec(rest))) { plainText += { '---': '—', '--': '–', '``': '“', "''": '”', '~': '\u00a0' }[match[0]]; at += match[0].length; }
      else { const [letter] = rest; plainText += rest.codePointAt(0)! > 0xffff ? rest.slice(0, 2) : letter; at += rest.codePointAt(0)! > 0xffff ? 2 : 1; }
    }
    flush();
    ctx.macros = parseMacros(ctx.preamble);
  }

  private stray(source: string) {
    this.line.push(note(source, 'latex'));
    this.ctx.report('LaTeX code that means nothing outside LaTeX is kept in notes');
  }

  private begin(env: string, source: string, start: number, styled: (style: BoxStyle) => (template: string) => string, position: () => number): number {
    const { ctx } = this;
    const opening = source.slice(source.lastIndexOf('\\begin', start), start);
    const closing = `\\end{${env}}`;
    /** Up to its own end, minding others of the same name inside. */
    const end = (() => {
      let level = 1;
      for (const match of source.slice(start).matchAll(/(?<!\\)%[^\n]*|\\(begin|end)\s*\{([^{}]+)\}/g)) {
        if (match[2] === env && (level += match[1] === 'begin' ? 1 : -1) === 0) return start + match.index;
      }
      return -1;
    })();
    const after = end + closing.length;
    const body = end < 0 ? '' : source.slice(start, end);
    if (MATH.test(env) && end >= 0) {
      this.block(displayMath(`${opening}${body}${closing}`));
      return after;
    }
    const listing = ctx.listings.get(env);
    if ((listing || LISTINGS.test(env)) && end >= 0) {
      // Its arguments are on the line that begins it.
      const [, given = '', content = ''] = /^((?:[ \t]*(?:\[(?:[^[\]]|\[[^\]]*\])*\]|\{[^{}\n]*\}))*)[ \t]*\n?([\s\S]*?)\s*$/.exec(body)!;
      this.listing(env, given, content, listing);
      return after;
    }
    let at = start;
    const read = (style: BoxStyle) => { const fill = styled(style); at = position(); return fill; };
    const box = ctx.boxes.get(env) ?? (env === 'tcolorbox' ? { args: 1, optional: '', options: '#1' } : null);
    if (box) {
      const style = options(read(box)(box.options));
      const color = (name: string | undefined, usual: string) => (name === undefined ? usual : ctx.colors.hex(name) ?? usual);
      const title = this.title(style.title ?? '');
      this.open(env, source.slice(source.lastIndexOf('\\begin', start), at), { wrap: (blocks) => [{ type: 'box', attrs: {
        title, fill: color(style.colback, '#f2f2f2'), stroke: color(style.colframe, '#404040'), radius: 3, thickness: 1, breakable: true,
      }, content: some(blocks) }] });
      return at;
    }
    const name = env.replace(/\*$/, '');
    const theorem = ctx.theorems.get(env) ?? (end >= 0 || this.known(name) ? ctx.environment(name, '') && { label: '', numbered: !env.endsWith('*') } : null);
    if (theorem) {
      const title = /^\s*\[/.test(source.slice(at)) ? read({ args: 1, optional: '', options: '' })('#1') : '';
      const node = ctx.environment(name, this.title(title), theorem.label, theorem.numbered);
      if (node) { this.open(env, opening, { wrap: (blocks) => [{ ...node, content: some(blocks) }] }); return at; }
    }
    if (/^(itemize|enumerate|description|compactitem|compactenum)$/.test(name)) {
      const given = /^\s*\[/.test(source.slice(at)) ? read({ args: 1, optional: '', options: '' })('#1') : '';
      const numbering = numberingOf(given);
      this.open(env, opening, { wrap: (blocks) => {
        const items = blocks.filter(({ type }) => type === 'listItem');
        const before = blocks.filter(({ type }) => type !== 'listItem');
        return [...before, ...(items.length ? [{ type: /enum/.test(name) ? 'orderedList' : 'bulletList', ...(numbering ? { attrs: { numbering } } : {}), content: items }] : [])];
      } });
      return at;
    }
    const align = { center: 'center', flushright: 'end', flushleft: 'start' }[name];
    if (align) { this.open(env, opening, { align }); return at; }
    if (/^(english|hebrew|LTR|RTL|latin|otherlanguage|spacing|singlespace|onehalfspace|doublespace|small|footnotesize|large|document|samepage|sloppypar)$/.test(name)) {
      if (/^(otherlanguage|spacing)$/.test(name)) at = readArgument(source, at)?.end ?? at;
      this.open(env, opening);
      return at;
    }
    if (/^(quote|quotation|verse|abstract)$/.test(name)) { this.open(env, opening, { wrap: (blocks) => [{ type: 'quote', content: some(blocks) }] }); return at; }
    if (/^(figure|table|wrapfigure)$/.test(name) && end >= 0) {
      const inside = this.inner(body.replace(/^\s*\[[^\]]*\]/, '').replace(/\\caption\s*(?:\[[^\]]*\])?\s*\{/, '\\kerncaption{').replace(/^(\s*\{[^{}]*\}){2}/, (all) => (name === 'wrapfigure' ? '' : all)));
      const caption = inside.find(({ type }) => type === 'caption') ?? { type: 'caption' };
      this.block({ type: 'float', attrs: { kind: name === 'table' ? 'table' : 'image', placement: 'auto', captionTop: inside.indexOf(caption) === 0 }, content: [...some(inside.filter((node) => node !== caption)), caption] });
      return after;
    }
    if (/^tabular[*x]?$/.test(env) && end >= 0) {
      const table = this.table(env, body);
      if (table) { this.block(table); return after; }
    }
    if (end >= 0) { this.raw(source.slice(source.lastIndexOf('\\begin', start), after)); return after; }
    // Its end is elsewhere in the document: what is between is ordinary text, and TeX can do nothing with the rest.
    this.stray(source.slice(source.lastIndexOf('\\begin', start), start));
    return start;
  }

  private known(name: string) { return /^(theorem|lemma|proposition|corollary|definition|example|exercise|solution|remark|proof|claim|property|question|problem|notation)$/.test(name); }

  private listing(env: string, given: string, content: string, style: BoxStyle | undefined) {
    const settings = options([.../\[((?:[^[\]]|\[[^\]]*\])*)\]/.exec(given)?.slice(1, 2) ?? []].join(''));
    const argument = /\{([^{}]*)\}/.exec(given)?.[1] ?? '';
    const preset = options(options(style?.options ?? '')['listing options'] ?? '').language ?? '';
    const named = settings.language ?? (argument || (preset.includes('#') ? '' : preset));
    const { language: name, shown } = language(named);
    const lines = content.split('\n');
    const common = Math.min(...lines.filter((one) => one.trim()).map((one) => /^ */.exec(one)![0].length), 99);
    const source = lines.map((one) => one.slice(common === 99 ? 0 : common)).join('\n');
    const title = [shown, settings.file ?? settings.title ?? settings.caption ?? ''].filter(Boolean).map((part) => this.title(part)).join(' · ');
    if (/^(pseudo|algo)/i.test(env) || /^pseudo/i.test(shown)) {
      this.block(codeNode('algorithm', source, { title: title.replace(/^pseudo( · )?/i, ''), numbered: false }));
    } else this.block(codeNode('codeBlock', source, { language: name, title, numbers: !/numbers\s*=\s*none/.test(style?.options ?? '') }));
  }

  /** A plain table. Null if there is more to it, which TeX then does. */
  private table(env: string, body: string): DocNode | null {
    let at = /^\s*(?:\[[^\]]*\])?/.exec(body)![0].length;
    if (env !== 'tabular') at = readArgument(body, at)?.end ?? at;
    const columns = readArgument(body, at);
    if (!columns || /\\(rowcolor|cellcolor|columncolor|multirow|cline|cmidrule|diagbox|resizebox|begin|includegraphics|rotatebox|hskip|kern|tikz|def)(?![A-Za-z])/.test(body) || /[>@!<]\{/.test(columns.value)) return null;
    const lines = /\|/.test(columns.value) ? 'grid' : /\\(hline|toprule|midrule)/.test(body) ? 'book' : 'none';
    const cells: string[][] = [['']];
    const code = body.slice(columns.end).replace(/(?<!\\)%.*$/gm, '').replace(/\\(hline|toprule|midrule|bottomrule)(?![A-Za-z])/g, '');
    for (let i = 0, depth = 0, math = false; i < code.length; i++) {
      const row = cells.at(-1)!;
      if (code[i] === '\\' && code[i + 1] === '\\' && depth === 0 && !math) { cells.push(['']); i += 1 + (/^\\\\\s*\[[^\]]*\]/.exec(code.slice(i))?.[0].length ?? 2) - 2; } else if (code[i] === '\\') row[row.length - 1] += code[i]! + (code[++i] ?? '');
      else if (code[i] === '&' && depth === 0 && !math) row.push('');
      else { if (code[i] === '{') depth++; if (code[i] === '}') depth--; if (code[i] === '$') math = !math; row[row.length - 1] += code[i]!; }
    }
    if (cells.at(-1)!.join('').trim() === '') cells.pop();
    let count = 0;
    const rows = cells.map((row) => {
      const content = row.map((cell) => {
        const wide = /^\s*\\multicolumn\s*\{(\d+)\}\s*\{[^{}]*\}\s*(\{[\s\S]*\})\s*$/.exec(cell);
        const inner = this.inner(wide ? wide[2]!.slice(1, -1) : cell);
        return { type: 'tableCell', ...(wide ? { attrs: { colspan: +wide[1]! } } : {}), content: some(inner) };
      });
      count = Math.max(count, content.reduce((sum, { attrs }) => sum + (attrs?.colspan ?? 1), 0));
      return content;
    });
    if (!rows.length || JSON.stringify(rows).includes('"type":"latex"')) return null;
    for (const row of rows) for (let width = row.reduce((sum, { attrs }) => sum + (attrs?.colspan ?? 1), 0); width < count; width++) row.push({ type: 'tableCell', content: some([]) });
    const align = /^[|\s]*l/.test(columns.value) ? 'start' : /^[|\s]*r/.test(columns.value) ? 'end' : 'center';
    return { type: 'table', attrs: { lines, fit: true, cellAlign: align }, content: rows.map((content) => ({ type: 'tableRow', content })) };
  }

  private command(name: string, star: boolean, source: string, from: number, start: number, { group, bracket, followedBy, move, now }: {
    group: () => string; bracket: () => string | null; followedBy: (pattern: RegExp) => boolean; move: (to: number) => void; now: () => number;
  }): number {
    const { ctx } = this;
    const whole = () => source.slice(from, now());
    const arguments_ = () => { while (followedBy(/^\s*\[/) ? bracket() !== null : followedBy(/^\s*\{/) && readArgument(source, now())) if (followedBy(/^\s*\{/)) group(); };
    const frame = this.frames.at(-1)!;
    const width = () => { const length = toEm(group()); return length ?? null; };
    if (Object.hasOwn(MARKS, name) || name === 'textcolor' || name === 'colorbox') {
      let marks = MARKS[name] ?? [];
      for (let i = 0; i < (FIRST_ARGUMENTS[name] ?? 0); i++) group();
      if (/box$/.test(name)) while (bracket() !== null);
      if (name === 'textcolor' || name === 'colorbox') {
        const model = bracket();
        const given = group();
        const color = model ? `kern!100` : given;
        if (model) ctx.colors.learn(`\\definecolor{kern}{${model}}{${given}}`);
        const hex = ctx.colors.hex(color);
        marks = hex ? [name === 'textcolor' ? { type: 'textStyle', attrs: { color: hex } } : { type: 'highlight', attrs: { color: hex } }] : [];
      }
      if (followedBy(/^\s*\{/)) {
        move(now() + /^\s*\{/.exec(source.slice(now()))![0].length);
        this.open('', '', { inline: true, marks });
      } else if (now() < source.length) {
        const value = group();
        this.open('', '', { inline: true, marks });
        this.read(value);
        this.close();
      }
      return now();
    }
    if (Object.hasOwn(SWITCHES, name)) { frame.marks = [...frame.marks, SWITCHES[name]!]; move(now() + /^\s*/.exec(source.slice(now()))![0].length); return now(); }
    if (name === 'color') { const hex = ctx.colors.hex(group()); if (hex) frame.marks = [...frame.marks, { type: 'textStyle', attrs: { color: hex } }]; return now(); }
    if (name === 'begingroup' || name === 'bgroup') { this.open('group', '', {}); return now(); }
    if (name === 'endgroup' || name === 'egroup') { const at = this.frames.findLastIndex(({ env }) => env === 'group'); if (at > 0) while (this.frames.length > at) this.close(); return now(); }
    if (DEFINES.test(name)) {
      // \newcommand{\x}[1]{...}, \def\x#1{...}, \let\a\b
      if (name === 'let') { group(); if (followedBy(/^\s*=/)) move(now() + 1); group(); } else {
        if (name === 'def') { group(); move(now() + /^[^{]*/.exec(source.slice(now()))![0].length); } else if (followedBy(/^\s*\\/)) group();
        arguments_();
      }
      // Within a group it is about the picture next to it; otherwise about everything that follows.
      if (this.frames.length > 1 && /^(renewcommand|def|let|lstset|tcbset|tikzset)$/.test(name)) frame.pending.push(whole()); else learn(ctx, whole());
      return now();
    }
    switch (name) {
      case 'item': {
        const list = this.frames.findLastIndex(({ env }) => /^(itemize|enumerate|description|compactitem|compactenum)\*?$/.test(env));
        if (list <= 0) { this.stray(whole()); return now(); }
        while (this.frames.length - 1 > list) this.close();
        const mark = bracket();
        this.open('item', '', { wrap: (blocks) => [{ type: 'listItem', content: blocks[0]?.type === 'paragraph' ? blocks : [{ type: 'paragraph' }, ...blocks] }] });
        if (mark) { this.open('', '', { inline: true, marks: [{ type: 'bold' }] }); this.read(mark); this.close(); this.add(text(' ')); }
        return now();
      }
      case 'par': this.endLine(); return now();
      case 'newpage': case 'clearpage': case 'cleardoublepage': case 'pagebreak': bracket(); this.block({ type: 'pageBreak' }); return now();
      case 'tableofcontents': this.block({ type: 'contents' }); return now();
      case 'smallskip': this.block({ type: 'verticalSpace', attrs: { amount: .3 } }); return now();
      case 'medskip': this.block({ type: 'verticalSpace', attrs: { amount: .6 } }); return now();
      case 'bigskip': this.block({ type: 'verticalSpace', attrs: { amount: 1.2 } }); return now();
      case 'vspace': { const amount = width(); if (amount !== null) this.block({ type: 'verticalSpace', attrs: { amount } }); else this.stray(whole()); return now(); }
      case 'hspace': { const amount = width(); if (amount !== null) this.add({ type: 'horizontalSpace', attrs: { amount } }); else this.stray(whole()); return now(); }
      case 'hfill': case 'hfil': this.add({ type: 'horizontalSpace', attrs: { stretch: true } }); return now();
      case 'hrule': case 'hrulefill': this.block({ type: 'divider' }); return now();
      case 'newline': case 'linebreak': bracket(); this.add({ type: 'hardBreak' }); return now();
      case 'footnote': { bracket(); this.add(footnote(flatten(this.inner(group())))); return now(); }
      case 'kerncaption': { this.block({ type: 'caption', content: flatten(this.inner(group())) }); return now(); }
      case 'url': { const href = group(); this.add(text(href, [{ type: 'link', attrs: { href } }])); return now(); }
      case 'href': { const href = group().replace(/\\([%#&_])/g, '$1'); for (const node of flatten(this.inner(group()))) this.add(node.type === 'text' ? { ...node, marks: joinMarks([...node.marks ?? [], { type: 'link', attrs: { href } }]) } : node); return now(); }
      case 'label': this.line.push(labelNode(group())); return now();
      case 'ref': case 'eqref': case 'pageref': case 'autoref': case 'cref': case 'Cref': case 'vref': case 'nameref': case 'prettyref': for (const node of ctx.reference(group(), name)) this.add(node); return now();
      case 'cite': case 'citet': case 'citep': case 'parencite': case 'textcite': case 'autocite': case 'footcite': case 'citeauthor': case 'citeyear': {
        const [first, second] = [bracket(), bracket()];
        for (const node of ctx.citation(group(), second === null ? '' : first ?? '', second ?? first ?? '', name)) this.add(node);
        return now();
      }
      case 'twemoji': case 'texttwemoji': case 'emoji': {
        bracket();
        const wanted = group();
        const found = emojiNamed(wanted.replace(/-/g, ' ')) ?? emojiNamed(wanted);
        if (found) this.add(text(found)); else this.stray(whole());
        return now();
      }
      case 'LaTeX': case 'TeX': case 'LyX': case 'LaTeXe': if (followedBy(/^\{\}/)) move(now() + 2); this.add({ type: 'logo', attrs: { name: name === 'LaTeXe' ? 'latex' : name.toLowerCase() } }); return now();
      case 'includegraphics': { const given = options(bracket() ?? ''); this.block(ctx.image(group(), given)); return now(); }
      case 'verb': { const [, , body = ''] = /^(.)([\s\S]*?)\1/.exec(source.slice(now())) ?? []; move(now() + body.length + 2); if (body) this.add(text(body, [{ type: 'code' }])); return now(); }
      case 'lstinline': { bracket(); const [, , body = ''] = /^(.)([\s\S]*?)\1/.exec(source.slice(now())) ?? []; if (followedBy(/^\{/)) this.add(text(group(), [{ type: 'code' }])); else { move(now() + body.length + 2); this.add(text(body, [{ type: 'code' }])); } return now(); }
      case 'part': case 'chapter': case 'section': case 'subsection': case 'subsubsection': case 'paragraph': case 'subparagraph':
        bracket(); this.block(ctx.heading(name, flatten(this.inner(group())), !star)); return now();
    }
    if (SILENT.test(name)) {
      if (/^(setlength|addtolength|setcounter|addtocounter|markboth|addcontentsline)$/.test(name)) { group(); group(); } else if (/^(hypersetup|pagestyle|thispagestyle|pagenumbering|enlargethispage|markright|setstretch|selectlanguage|stepcounter)$/.test(name)) group(); else bracket();
      move(now() + /^[ \t]*/.exec(source.slice(now()))![0].length);
      if (now() > start + 1 && /[\p{L}\p{N}]/u.test(source.slice(start, now()))) this.stray(whole());
      return now();
    }
    const macro = ctx.macros.get(name);
    if (macro && this.depth < 8) {
      for (let i = macro.optional === null ? 0 : (bracket(), 1); i < macro.args; i++) group();
      const meaning = expandMacros(whole(), new Map([[name, macro]]));
      if (!/\\[A-Za-z]*@|\\(sbox|raisebox|kern|mathpalette|csname|futurelet)/.test(meaning)) {
        this.block(...this.inner(meaning).flatMap((node) => (node.type === 'paragraph' ? (node.content ?? []).map((one) => (one.type === 'text' ? { ...one, marks: joinMarks([...this.marks, ...one.marks ?? []]) } : one)) : [node])));
        return now();
      }
    }
    arguments_();
    const wholeCommand = whole();
    // Around a picture from a file, sizes are all that is left to say.
    const picture = /^\\(?:resizebox|scalebox|centerline|adjustbox)\*?(?:\s*\{[^{}]*\})*\s*\{\s*\\includegraphics\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}\s*\}$/.exec(wholeCommand);
    if (picture) { this.block(ctx.image(picture[2]!, options(picture[1] ?? ''))); return now(); }
    if (/^(resizebox|scalebox|rotatebox|tikz|chemfig|begin|input)$/.test(name) || /\\begin\s*\{/.test(wholeCommand)) { this.raw(wholeCommand); return now(); }
    // Something of a package. If it was given text, TeX sets it; otherwise it does something only LaTeX can see.
    if (/\{[^{}]*[\p{L}\p{N}]/u.test(wholeCommand) && !/^\\(set|new|renew|declare|add|patch|Declare|At|if)/.test(wholeCommand)) this.add({ type: 'mathInline', attrs: { latex: `\\text{${wholeCommand}}` } });
    else this.stray(wholeCommand);
    return now();
  }
}

/** A footnote: plain text to edit, and what else there is to it. */
export function footnote(content: DocNode[]): DocNode {
  const label = content.find(({ type }) => type === 'label')?.attrs!.name;
  const inline = tidy(content.filter((node) => isInline(node) && !/^(footnote|label)$/.test(node.type)));
  const styled = inline.some((node) => node.marks?.length || !/^(text|mathInline)$/.test(node.type));
  return { type: 'footnote', attrs: { text: plain(inline), ...(styled ? { rich: { of: plain(inline), nodes: inline } } : {}), ...(label ? { label: cleanLabel(label) } : {}) } };
}

/** "(a)" or "label=\roman*." -> one of Kern's numberings. */
export function numberingOf(given: string): string | null {
  const match = /([([]?)(?:\\(arabic|alph|Alph|roman|Roman)\*?|([1aAiI]))\s*([).\]]?)/.exec(given);
  const kind = match?.[3] ?? { arabic: '1', alph: 'a', Alph: 'A', roman: 'i', Roman: 'I' }[match?.[2] ?? ''];
  const [before, after] = [match?.[1], match?.[4]];
  if (!kind) return null;
  if (kind === '1') return after === ')' ? '1)' : '1.';
  return kind === 'a' && before === '(' ? '(a)' : `${kind}.`;
}
