// The text of a LyX file -> its blocks, texts and insets, without giving any of them a meaning yet (see import.ts).
// Reads what LyX 1.5 to 2.5 write. Whatever it does not know is reported in `unknown`, never dropped in silence.

/** What differs from the default: { series: 'bold', color: 'red' }. */
export type Font = Record<string, string>;
export interface TextItem { kind: 'text'; text: string; font: Font; /** In tracked changes. */ change?: 'inserted' | 'deleted' }
export interface Inset {
  kind: 'inset'; name: string; /** The rest of its first line: "Note" in "Note Note". */ args: string; font: Font; change?: 'inserted' | 'deleted';
  fields: Record<string, string>; blocks: Block[]; /** The source of a formula. */ source: string; table?: Table;
}
export type Item = TextItem | Inset;
export interface Block { layout: string; params: Record<string, string>; items: Item[]; /** What is nested below it. */ deeper: Block[] }
export interface Cell { attrs: Record<string, string>; blocks: Block[] }
export interface Table { features: Record<string, string>; columns: Record<string, string>[]; rows: { attrs: Record<string, string>; cells: Cell[] }[] }
export interface Branch { selected: boolean }
export interface LyxFile {
  format: number; header: Record<string, string>; preamble: string; localLayout: string; modules: string[]; branches: Record<string, Branch>;
  colors: Record<string, string>; blocks: Block[]; unknown: Map<string, number>;
}

/** LyX 1.5, from 2007. Before it, files were not written in Unicode. */
export const OLDEST = 249;
const FONT = /^\\(family|series|shape|size|emph|numeric|bar|strikeout|xout|uuline|uwave|noun|color|lang|nospellcheck)\s+(.*)$/;
const PARAMETER = /^\\(align|noindent|indent|leftindent|labelwidthstring|start_of_appendix|paragraph_spacing|added_space_top|added_space_bottom)(?:\s+(.*))?$/;
/** Insets that LyX 1.5 wrote as a line of their own. */
const OLD: Record<string, [string, string]> = {
  newline: ['Newline', 'newline'], linebreak: ['Newline', 'linebreak'], newpage: ['Newpage', 'newpage'], clearpage: ['Newpage', 'clearpage'], cleardoublepage: ['Newpage', 'cleardoublepage'], pagebreak: ['Newpage', 'pagebreak'],
  hfill: ['space', '\\hfill{}'], lyxline: ['CommandInset', 'line'],
};

export const isLyx = (text: string) => /^\s*(#.*\n\s*)*\\lyxformat\s/.test(text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').slice(0, 2000));

const attributes = (tag: string) => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key!, value!.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')]));
const unquoted = (value: string) => (/^".*"$/s.test(value) ? value.slice(1, -1).replace(/\\(["\\])/g, '$1') : value);

export function readLyx(source: string): LyxFile {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!isLyx(text)) throw new Error('This is not a LyX document');
  const format = parseInt(/^\\lyxformat\s+(\d+)/m.exec(text)![1] ?? '', 10) || 0;
  if (format < OLDEST) throw new Error('This document was made with a LyX from before 2007 (version 1.4 or older). Open and save it in a newer LyX, then open it here.');
  const lines = text.split('\n');
  const body = lines.indexOf('\\begin_body');
  if (body < 0) throw new Error('This LyX document has no text in it: the file is damaged');
  return new Reader(lines, body, format).file;
}

class Reader {
  private at: number;
  private readonly lines: string[];
  readonly file: LyxFile;

  constructor(lines: string[], body: number, format: number) {
    this.lines = lines;
    this.file = { format, header: {}, preamble: '', localLayout: '', modules: [], branches: {}, colors: {}, blocks: [], unknown: new Map() };
    this.header(body);
    this.at = body + 1;
    this.file.blocks = this.blocks(/^\\end_(body|document)/);
  }

  private get line() { return this.lines[this.at]; }
  private unknown(what: string) { this.file.unknown.set(what, (this.file.unknown.get(what) ?? 0) + 1); }

  private header(end: number) {
    const { file } = this;
    /** The lines up to `last`. */
    const until = (last: string) => {
      const found: string[] = [];
      while (this.at < end && this.line !== last) found.push(this.lines[this.at++]!);
      return found;
    };
    for (this.at = 0; this.at < end; this.at++) {
      const [, key, value = ''] = /^\\(\S+)(?:\s+(.*))?$/.exec(this.line!) ?? [];
      if (!key) continue;
      const block = () => { this.at++; return until(`\\${key.replace('begin', 'end')}`); };
      if (key === 'begin_preamble') file.preamble = block().join('\n');
      else if (/^begin_(local_layout|forced_local_layout)$/.test(key)) file.localLayout += `${block().join('\n')}\n`;
      else if (key === 'begin_modules') file.modules = block().map((line) => line.trim()).filter(Boolean);
      else if (key === 'branch') { this.at++; file.branches[value] = { selected: until('\\end_branch').includes('\\selected 1') }; }
      else if (key === 'index') { this.at++; until('\\end_index'); }
      else if (key === 'customcolor') { const [name, color] = value.split(/\s+/); if (color) file.colors[name!] = color.startsWith('#') ? color : `#${color}`; }
      else file.header[key] = value.trim();
    }
  }

  private blocks(end: RegExp): Block[] {
    const blocks: Block[] = [];
    for (; this.line !== undefined && !end.test(this.line); this.at++) {
      const line = this.line;
      if (line.startsWith('\\begin_layout')) { this.at++; blocks.push(this.block(line.slice(14).trim())); }
      else if (line === '\\begin_deeper') {
        this.at++;
        const deeper = this.blocks(/^\\end_deeper/);
        const last = blocks.at(-1);
        if (last) last.deeper.push(...deeper); else blocks.push(...deeper);
      } else if (line.trim()) {
        // Outside of any paragraph, where nothing belongs. A damaged file; its text is still text.
        this.unknown(line.startsWith('\\') ? line.split(' ')[0]! : 'text outside a paragraph');
        if (!line.startsWith('\\')) blocks.push({ layout: 'Standard', params: {}, items: [{ kind: 'text', text: line, font: {} }], deeper: [] });
      }
    }
    return blocks;
  }

  private block(layout: string): Block {
    const block: Block = { layout, params: {}, items: [], deeper: [] };
    let font: Font = {};
    let change: TextItem['change'];
    const marked = () => (change ? { change } : {});
    const add = (text: string) => {
      const last = block.items.at(-1);
      if (last?.kind === 'text' && last.font === font && last.change === change) last.text += text;
      else if (text) block.items.push({ kind: 'text', text, font, ...marked() });
    };
    const inset = (name: string, args: string, fields: Record<string, string> = {}): Inset => ({ kind: 'inset', name, args, font, fields, blocks: [], source: '', ...marked() });
    for (; this.line !== undefined && !this.line.startsWith('\\end_layout'); this.at++) {
      const line = this.line;
      // The end of what is around: this paragraph was never closed.
      if (/^\\end_(inset|body|document|deeper)/.test(line)) { this.unknown('a paragraph without an end'); this.at--; break; }
      let match: RegExpExecArray | null;
      if (line === '\\backslash') add('\\');
      else if ((match = FONT.exec(line))) {
        const [, key, value] = match as unknown as [string, string, string];
        const { [key]: _, ...others } = font;
        font = /^(default|off|none|inherit|no_bar)$/.test(value) ? others : { ...others, [key]: value };
      } else if (line.startsWith('\\begin_inset')) block.items.push(this.inset(line.slice(13).trim(), font, change));
      else if ((match = PARAMETER.exec(line))) block.params[match[1]!] = match[2] ?? '';
      else if ((match = /^\\change_(inserted|deleted|unchanged)/.exec(line))) change = match[1] === 'unchanged' ? undefined : match[1] as TextItem['change'];
      else if ((match = /^\\InsetSpace\s+(.*)$/.exec(line))) block.items.push(inset('space', match[1]!));
      else if ((match = /^\\(\w+)\s*$/.exec(line)) && Object.hasOwn(OLD, match[1]!)) block.items.push(inset(...OLD[match[1]!]!, match[1] === 'lyxline' ? { LatexCommand: 'rule' } : {}));
      else if (line.startsWith('\\SpecialChar') || line.includes('\\SpecialChar ')) {
        line.split(/\\SpecialChar\s(\S+)/).forEach((part, i) => { if (i % 2) block.items.push(inset('SpecialChar', part)); else add(part); });
      } else if (/^\\[a-z_]+(\s|$)/.test(line)) this.unknown(line.split(' ')[0]!);
      else add(line);
    }
    return block;
  }

  private inset(first: string, font: Font, change: TextItem['change']): Inset {
    const [, name = '', args = ''] = /^(\S*)\s*(.*)$/s.exec(first)!;
    const inset: Inset = { kind: 'inset', name, args, font, fields: {}, blocks: [], source: '', ...(change ? { change } : {}) };
    this.at++;
    if (name === 'Formula' || name === 'FormulaMacro') {
      const lines = [args];
      while (this.line !== undefined && !this.line.startsWith('\\end_inset')) lines.push(this.lines[this.at++]!);
      inset.source = lines.join('\n').trim();
      inset.args = '';
      return inset;
    }
    if (name === 'Tabular') { inset.table = this.table(); return inset; }
    for (; this.line !== undefined && !this.line.startsWith('\\end_inset'); this.at++) {
      const line = this.line;
      if (line.startsWith('\\begin_layout')) { inset.blocks = this.blocks(/^\\end_inset/); break; }
      const [, key, value = ''] = /^\s*(\S+)(?:\s+([\s\S]*?))?\s*$/.exec(line) ?? [];
      if (key) inset.fields[key] = unquoted(value);
    }
    return inset;
  }

  private table(): Table {
    const table: Table = { features: {}, columns: [], rows: [] };
    for (; this.line !== undefined && !this.line.startsWith('\\end_inset'); this.at++) {
      const line = this.line.trim();
      if (line.startsWith('<features')) table.features = attributes(line);
      else if (line.startsWith('<column')) table.columns.push(attributes(line));
      else if (line.startsWith('<row')) table.rows.push({ attrs: attributes(line), cells: [] });
      else if (line.startsWith('<cell')) table.rows.at(-1)?.cells.push({ attrs: attributes(line), blocks: [] });
      else if (line.startsWith('\\begin_inset')) {
        const { blocks } = this.inset(line.slice(13).trim(), {}, undefined);
        table.rows.at(-1)?.cells.at(-1)?.blocks.push(...blocks);
      } else if (line && !/^<\/?(lyxtabular|row|cell|column|features)\b/.test(line)) this.unknown(line.split(/[\s>]/)[0]!);
    }
    return table;
  }
}
