// What LyX's math-insert is given -> a template for the formula editor. #0 is the selection, #? an empty part.
import { parseMacros } from './macros.ts';

/** LyX's own names, and commands that are used differently in LaTeX. */
const TEMPLATES: Record<string, string> = {
  intop: '\\int\\limits', iintop: '\\iint\\limits', iiintop: '\\iiint\\limits', ointop: '\\oint\\limits', oiintop: '\\oiint\\limits', varoiintop: '\\oiint\\limits', varointop: '\\oint\\limits',
  choose: '\\binom{#0}{#?}', root: '\\sqrt[#?]{#0}', stackrel: '\\stackrel{#0}{#?}', underset: '\\underset{#0}{#?}', overset: '\\overset{#0}{#?}', cases: '\\begin{cases}#0 & #?\\\\ #? & #?\\end{cases}', Square: '\\square', mod: '\\bmod', slash: '/', nicefrac: '{}^{#0}\\!/_{#?}', cancelto: '\\cancel{#0}^{#?}',
  xrightarrow: '\\xrightarrow{#0}', xleftarrow: '\\xleftarrow{#0}',
};

const isBlank = (text: string) => !text.replace(/\\hline/g, '').trim();

/** Every cell that has nothing in it can be seen and filled. */
function fillCells(latex: string): string {
  const inner: string[] = [];
  const restore = (text: string): string => text.replace(/\uE000(\d+)\uE001/g, (_, i: string) => restore(inner[+i]!));
  const cells = (_: string, name: string, columns = '', body: string) => {
    const rows = body.split(/\\\\/);
    if (rows.length > 1 && isBlank(rows.at(-1)!)) rows.pop();
    const filled = rows.map((row) => row.split('&').map((cell) => (isBlank(cell) ? `${cell.trim()}#?` : cell.trim())).join(' & '));
    inner.push(`\\begin{${name}}${columns}${filled.join('\\\\ ')}\\end{${name}}`);
    return `\uE000${inner.length - 1}\uE001`;
  };
  for (let before = ''; before !== latex;) {
    before = latex;
    latex = latex.replace(/\\begin\{(\w+\*?)\}(\{[^{}]*\})?((?:(?!\\begin|\\end)[\s\S])*)\\end\{\1\}/, cells);
  }
  return restore(latex);
}

/** `parts`: how many parts a command has that is not one of the user's. */
export function insertTemplate(latex: string, preamble: string, parts: (command: string) => number): string {
  let text = latex.trim();
  const name = /^\\([A-Za-z]+)$/.exec(text)?.[1];
  const macro = name && parseMacros(preamble).get(name);
  if (macro) {
    // The parts of the user's own commands can only be edited where they are written out.
    const { args, optional, body } = macro;
    if (!args) return text;
    return body.replace(/#(\d)/g, (_, digit: string) => (optional !== null && digit === '1' ? optional : +digit === (optional === null ? 1 : 2) ? '#0' : '#?'));
  }
  if (name && Object.hasOwn(TEMPLATES, name)) return TEMPLATES[name]!;
  if (name) return text + Array.from({ length: parts(text) }, (_, i) => (i ? '{#?}' : '{#0}')).join('');
  // LyX forgives what was not closed.
  const open: string[] = [];
  for (const [, what, env] of text.matchAll(/\\(begin|end)\{(\w+\*?)\}/g)) { if (what === 'begin') open.push(env!); else open.pop(); }
  text += open.reverse().map((env) => `\\end{${env}}`).join('');
  text += '}'.repeat(Math.max(0, (text.match(/(?<!\\)\{/g)?.length ?? 0) - (text.match(/(?<!\\)\}/g)?.length ?? 0)));
  let first = true;
  const part = () => { const slot = first ? '#0' : '#?'; first = false; return slot; };
  return fillCells(text.replace(/\{\s*\}/g, () => `{${part()}}`).replace(/(\\left\s*(?:\\[A-Za-z]+|\\?.))\s*(?=\\right)/g, (_, left: string) => `${left} ${part()}`));
}

const NAMED = new Set(['langle', 'rangle', 'lfloor', 'rfloor', 'lceil', 'rceil', 'Vert', 'vert', 'lvert', 'rvert', 'lVert', 'rVert', 'uparrow', 'downarrow', 'backslash', 'lbrace', 'rbrace', '|', '{', '}']);
/** "langle rangle" -> \left\langle #0\right\rangle */
export function delimiters(given: string): string {
  const [left = '(', right = ')'] = given.trim().split(/\s+/).map((name) => {
    const plain = name.replace(/^\\/, '');
    return (name.startsWith('\\') && NAMED.has(plain)) || (plain.length > 1 && NAMED.has(plain)) || /^[{}]$/.test(plain) ? `\\${plain}` : plain;
  });
  return `\\left${left} #0\\right${right}`;
}

/** Steps with scripts put into the insertion before them: \sum, up, back, down -> \sum_{#?}^{#?}. Then no cursor has to move. */
export function foldScripts(steps: string[]): string[] {
  // A brace with words: LyX users build it out of an \underset, LaTeX has it.
  const brace = steps.findIndex((step) => /^math-insert \\(under|over)brace$/.test(step));
  if (brace >= 0 && steps.slice(brace).some((step) => /^math-insert \\(under|over)set$/.test(step))) {
    return [...steps.slice(0, brace), steps[brace]!.includes('under') ? 'math-template \\underbrace{#0}_{#?}' : 'math-template \\overbrace{#0}^{#?}'];
  }
  // One more line that begins as the last one.
  const words = steps.join(' ');
  if (/^math-mutate align\b.*newline-insert.*copy.*paste$/.test(words)) return [/line-begin-select.*line-begin-select/.test(words) ? 'kern-repeat whole' : 'kern-repeat last'];
  // A note behind the line, and the line without it once more below.
  const note = words.startsWith('textstyle-update') && /math-display paste( char-delete-backward confirm)+$/.test(words);
  if (note) return ['kern-remember', ...steps.slice(0, steps.lastIndexOf('paste')), 'kern-recall'];
  const result: string[] = [];
  for (let i = 0; i < steps.length; i++) {
    const three = steps.slice(i, i + 3).join();
    if (three === 'math-superscript,cell-backward,math-subscript' || three === 'math-subscript,cell-backward,math-superscript') { result.push('kern-scripts'); i += 2; } else result.push(steps[i]!);
  }
  return result;
}

/** One line of an equation as two columns, split at its first relation, as LyX does it. */
export function splitAtRelation(latex: string): string {
  let depth = 0;
  for (const { 0: token, index } of latex.matchAll(/\\left(?![a-z])|\\right(?![a-z])|\\[A-Za-z]+|\\.|[{}]|[^\\{}]/g)) {
    if (token === '{' || token === '\\left') depth++;
    else if (token === '}' || token === '\\right') depth--;
    else if (!depth && /^([=<>]|\\(leq?|geq?|neq?|equiv|sim|simeq|cong|approx|in|ni|subset|supset|subseteq|supseteq|to|rightarrow|leftarrow|Rightarrow|Leftarrow|iff|implies|propto))$/.test(token)) {
      return `${latex.slice(0, index).trim() || '{}'} & ${latex.slice(index)}`;
    }
  }
  return `${latex || '\\placeholder{}'} & \\placeholder{}`;
}

/** The rows and columns of a formula that is one \\begin{aligned}…; null for any other. */
export function readAligned(latex: string): string[][] | null {
  const body = /^\s*\\begin\{aligned\}([\s\S]*)\\end\{aligned\}\s*$/.exec(latex)?.[1];
  if (body === undefined) return null;
  const rows = [['']];
  let depth = 0;
  for (const [token] of body.matchAll(/\\begin\b|\\end\b|\\[A-Za-z]+|\\[\s\S]|[\s\S]/g)) {
    if (token === '{' || token === '\\begin') depth++;
    else if (token === '}' || token === '\\end') depth--;
    if (depth < 0) return null;
    if (!depth && token === '&') rows.at(-1)!.push('');
    else if (!depth && token === '\\\\') rows.push(['']);
    else rows.at(-1)![rows.at(-1)!.length - 1] += token;
  }
  return rows.map((row) => row.map((cell) => cell.trim()));
}
export const writeAligned = (rows: string[][]) => `\\begin{aligned}${rows.map((row) => row.map((cell) => cell || '\\placeholder{}').join(' & ')).join('\\\\ ')}\\end{aligned}`;
