// Finding and replacing: in the text, in formulas, and in what nodes carry with them, such as footnotes and names of theorems.
import type { Node } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

export interface FindOptions { matchCase?: boolean; wholeWords?: boolean; formulas?: boolean }
/** `from` and `to` are places in the document. With `attr`, it is within that attribute of the node at `from`. */
export interface Hit { from: number; to: number; attr?: string; start?: number; end?: number }

/** What is searched besides text. */
const ATTRIBUTES: Record<string, string> = {
  mathInline: 'latex', mathBlock: 'latex', footnote: 'text', note: 'text', noteBlock: 'title', environment: 'title', box: 'title', codeBlock: 'title', algorithm: 'title', quote: 'attribution', citation: 'supplement',
};
const isFormula = (node: Node) => /^math/.test(node.type.name);
/** Stands for anything that is not text. */
const THING = '\uFFFC';
const SAME: Record<string, string> = { '\u00A0': ' ', '\u202F': ' ', '’': "'", '‘': "'", '׳': "'", '“': '"', '”': '"', '״': '"', '־': '-', '–': '-' };
const MARKS = /[\u0591-\u05BD\u05BF-\u05C7\u200E\u200F\u00AD]/;

/** The text as it is compared, and for each letter of it where it was. Hebrew vowels and the kind of quotes do not matter. */
function fold(text: string, matchCase: boolean, drop?: RegExp): { text: string; places: number[] } {
  let folded = '';
  const places: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const letter = text[i]!;
    if (MARKS.test(letter) || drop?.test(letter)) continue;
    const same = SAME[letter] ?? letter;
    const lower = matchCase ? same : same.toLowerCase();
    folded += lower.length === 1 ? lower : same; // one for one, so that places stay right
    places.push(i);
  }
  places.push(text.length);
  return { text: folded, places };
}

const LETTER = /[\p{L}\p{N}_]/u;
/** Where commands and the names of environments are: `alpha` is one sign there, not five letters. */
const NAMES = /\\(?:begin|end)\s*\{[^{}]*\}|\\[A-Za-z]+/g;

function search(text: string, query: string, options: FindOptions, latex: boolean): [number, number][] {
  // x^2 also finds x^{2}, and spaces mean nothing in formulas.
  const drop = latex ? /[\s{}]/ : undefined;
  const wanted = fold(query, !!options.matchCase, drop).text;
  if (!wanted) return [];
  const { text: folded, places } = fold(text, !!options.matchCase, drop);
  const names = latex ? [...text.matchAll(NAMES)].map((match) => [match.index, match.index + match[0].length] as const) : [];
  const found: [number, number][] = [];
  for (let at = folded.indexOf(wanted); at >= 0;) {
    const after = at + wanted.length;
    const start = places[at]!;
    const end = places[after - 1]! + 1;
    const alone = !options.wholeWords || (!(LETTER.test(wanted[0]!) && LETTER.test(folded[at - 1] ?? '')) && !(LETTER.test(wanted.at(-1)!) && LETTER.test(folded[after] ?? '')));
    // A part of a command's name is not in the formula. Of an environment, the braces were left out.
    const whole = names.every(([from, to]) => end <= from || start >= to || (start <= from && end >= to - (text[to - 1] === '}' ? 1 : 0)));
    if (alone && whole) { found.push([start, end]); at = folded.indexOf(wanted, after); } else at = folded.indexOf(wanted, at + 1);
  }
  return found;
}

/** Finds the same thing again and again in a document that changes a little each time: blocks that stayed are not searched again. */
export class Finder {
  readonly query: string;
  readonly options: FindOptions;
  private readonly known = new WeakMap<Node, Hit[]>();
  constructor(query: string, options: FindOptions = {}) { this.query = query; this.options = options; }

  /** In the order they are read. */
  find(doc: Node): Hit[] {
    if (!this.query) return [];
    const hits: Hit[] = [];
    doc.forEach((block, offset) => {
      let own = this.known.get(block);
      if (!own) this.known.set(block, own = this.inside(block));
      for (const hit of own) hits.push({ ...hit, from: hit.from + offset, to: hit.to + offset });
    });
    return hits;
  }

  /** Places count from just before the node. */
  private inside(node: Node): Hit[] {
    const attr = ATTRIBUTES[node.type.name];
    const formula = isFormula(node);
    const hits: Hit[] = [];
    if (attr && node.attrs[attr] && (!formula || this.options.formulas !== false)) {
      for (const [start, end] of search(String(node.attrs[attr]), this.query, this.options, formula)) hits.push({ from: 0, to: node.nodeSize, attr, start, end });
    }
    if (node.isTextblock) {
      let text = '';
      node.forEach((child) => { text += child.isText ? child.text : THING.repeat(child.nodeSize); });
      const inner: Hit[] = search(text, this.query, this.options, false).map(([start, end]) => ({ from: start + 1, to: end + 1 }));
      node.forEach((child, offset) => { if (!child.isText) inner.push(...this.inside(child).map((hit) => ({ ...hit, from: hit.from + offset + 1, to: hit.to + offset + 1 }))); });
      hits.push(...inner.sort((a, b) => a.from - b.from));
    } else node.forEach((child, offset) => { for (const hit of this.inside(child)) hits.push({ ...hit, from: hit.from + offset + 1, to: hit.to + offset + 1 }); });
    return hits;
  }
}

function isBalanced(latex: string): boolean {
  let depth = 0;
  for (const [one] of latex.matchAll(/\\[\s\S]|[{}]/g)) if (one === '{') depth++; else if (one === '}' && --depth < 0) return false;
  return !depth;
}

/** Puts other text in place of what was found, from the last to the first. Answers how many: a formula that would fall apart is left as it is. */
export function replaceHits(tr: Transaction, hits: readonly Hit[], replacement: string): number {
  let count = 0;
  for (const { from, to, attr, start = 0, end = 0 } of [...hits].reverse()) {
    if (!attr) {
      if (replacement) tr.insertText(replacement, from, to); else tr.delete(from, to);
      count++;
      continue;
    }
    const node = tr.doc.nodeAt(from)!;
    const before = String(node.attrs[attr]);
    // x^2 finds x^{2}: the brace that closes it belongs to it.
    let last = end;
    if (isFormula(node)) while (before[last] === '}' && !isBalanced(before.slice(start, last))) last++;
    const after = before.slice(0, start) + replacement + before.slice(last);
    if (isFormula(node) && (!isBalanced(before.slice(start, last)) || !isBalanced(after))) continue;
    // A command must not grow into the letter behind it.
    const glued = isFormula(node) && /\\[A-Za-z]+$/.test(replacement) && /^[A-Za-z]/.test(before.slice(last));
    tr.setNodeAttribute(from, attr, glued ? `${before.slice(0, start)}${replacement} ${before.slice(last)}` : after);
    count++;
  }
  return count;
}
