// A LyX document -> an editor document. Nothing is lost without a word: what prints becomes text, formulas, boxes and so on,
// what only TeX can set stays LaTeX, and what does not print (notes, index entries, settings) becomes a note.
import type { Assets } from '../../../shared/app.ts';
import type { DocNode } from '../core/feature.ts';
import type { Imported } from '../core/import-typst.ts';
import { languageDirection } from '../core/languages.ts';
import { readMacroFile } from '../core/lyx-files.ts';
import { parseMacros } from '../core/macros.ts';
import { FONTS, defaultSettings, type Settings } from '../core/settings.ts';
import { cleanLabel, detectDirection } from '../core/typst.ts';
import { Colors } from '../core/colors.ts';
import { PAR, code, flatten, isInline, joinMarks, labelNode, note, paragraph, paragraphs, plain, some, tex, text, tidy, type Mark } from './nodes.ts';
import { imageSize } from './pictures.ts';
import { readLyx, type Block, type Font, type Inset, type LyxFile, type Table } from './read.ts';
import { displayMath, footnote, language, learn, numberingOf, options, toEm, weave, type TexContext } from './tex.ts';

const LANGUAGES: Record<string, string> = {
  hebrew: 'he', arabic: 'ar', arabic_arabi: 'ar', arabic_arabtex: 'ar', bulgarian: 'bg', 'chinese-simplified': 'zh', 'chinese-traditional': 'zh', croatian: 'hr', czech: 'cs', danish: 'da', dutch: 'nl', finnish: 'fi', french: 'fr', acadian: 'fr', canadien: 'fr',
  german: 'de', ngerman: 'de', austrian: 'de', naustrian: 'de', 'german-ch': 'de', 'german-ch-old': 'de', greek: 'el', polutonikogreek: 'el', magyar: 'hu', bahasa: 'id', bahasai: 'id', indonesian: 'id', italian: 'it', japanese: 'ja', 'japanese-cjk': 'ja', korean: 'ko', norsk: 'nb', nynorsk: 'nb', farsi: 'fa', persian: 'fa',
  polish: 'pl', portuguese: 'pt', brazilian: 'pt', brazil: 'pt', portuges: 'pt', romanian: 'ro', russian: 'ru', slovak: 'sk', spanish: 'es', 'spanish-mexico': 'es', swedish: 'sv', turkish: 'tr', ukrainian: 'uk', vietnamese: 'vi',
  english: 'en', american: 'en', british: 'en', ukenglish: 'en', usenglish: 'en', canadian: 'en', australian: 'en', newzealand: 'en',
};
/** By the size of the document's text: LaTeX's sizes in points. */
const SIZES: Record<number, Record<string, number>> = {
  10: { tiny: 5, scriptsize: 7, footnotesize: 8, small: 9, normal: 10, large: 12, larger: 14.5, largest: 17.5, huge: 20.5, giant: 25 },
  11: { tiny: 6, scriptsize: 8, footnotesize: 9, small: 10, normal: 11, large: 12, larger: 14.5, largest: 17.5, huge: 20.5, giant: 25 },
  12: { tiny: 6, scriptsize: 8, footnotesize: 10, small: 11, normal: 12, large: 14.5, larger: 17.5, largest: 20.5, huge: 25, giant: 25 },
};
/** By the first letter LyX writes, outer and inner: “ ” ‘ ’. */
const QUOTES: Record<string, string> = {
  e: '“”‘’', s: '””’’', g: '„“‚‘', p: '„”‚’', c: '«»‹›', a: '»«›‹', q: '""\'\'', b: '‘’“”', w: '»»’’', f: '«»“”', i: '«»«»', r: '«»„“', j: '「」『』', k: '《》〈〉', h: '„”»«', d: '””’’', x: '“”‘’',
};
const STYLES = ['english', 'swedish', 'german', 'polish', 'swiss', 'danish', 'plain', 'british', 'swedishg', 'french', 'frenchin', 'russian', 'cjk', 'cjkangle', 'hungarian', 'hebrew'];
const CHARACTERS: Record<string, string> = {
  ldots: '…', '\\ldots{}': '…', endofsentence: '.', '\\@.': '.', menuseparator: ' ▸ ', '\\menuseparator': ' ▸ ', softhyphen: '\u00ad', hyphenation: '\u00ad', '\\-': '\u00ad', slash: '/', '\\slash{}': '/', breakableslash: '/', nobreakdash: '\u2011', '\\nobreakdash-': '\u2011',
  ligaturebreak: '\u200c', '\\textcompwordmark{}': '\u200c', allowbreak: '\u200b', '\\twohyphens': '--', '\\threehyphens': '---',
};
const LOGOS: Record<string, string> = { LyX: 'lyx', TeX: 'tex', LaTeX: 'latex', LaTeX2e: 'latex' };
const SPACES: Record<string, string> = {
  '~': '\u00a0', '\\space{}': ' ', '\\ ': ' ', '\\thinspace{}': '\u2009', '\\,': '\u2009', '\\negthinspace{}': '', '\\negmedspace{}': '', '\\negthickspace{}': '', '\\medspace{}': '\u2005', '\\thickspace{}': '\u2005', '\\textvisiblespace{}': '␣',
  '\\enskip{}': '\u2002', '\\enspace{}': '\u2002', '\\quad{}': '\u2003', '\\qquad{}': '\u2003\u2003',
};
const LEVELS = ['Chapter', 'Section', 'Subsection', 'Subsubsection', 'Paragraph', 'Subparagraph'];
const LIST = /^(Itemize|Enumerate|EcvItemize|ItemizeType\d|EnumerateType\d)/;
const THEOREMS: Record<string, string> = Object.fromEntries(['theorem', 'lemma', 'proposition', 'corollary', 'definition', 'example', 'exercise', 'solution', 'remark', 'proof', 'claim', 'property', 'question', 'problem', 'notation'].map((kind) => [kind, kind]));
/** Boxes LyX has and Kern does not, by the nearest one in looks, and what they are called. */
const OTHERS: Record<string, [string, string]> = {
  conjecture: ['theorem', 'השערה'], fact: ['proposition', 'עובדה'], axiom: ['theorem', 'אקסיומה'], assumption: ['definition', 'הנחה'], condition: ['definition', 'תנאי'], criterion: ['theorem', 'קריטריון'], case: ['remark', 'מקרה'], note: ['remark', 'הערה'],
  summary: ['remark', 'סיכום'], conclusion: ['remark', 'סיכום'], acknowledgement: ['remark', 'תודות'], observation: ['remark', 'אבחנה'], algorithm: ['example', 'אלגוריתם'], notes: ['remark', 'הערות'], diagnosis: ['remark', 'אבחנה'],
};
const FRONT: Record<string, 'title' | 'author' | 'date'> = { Title: 'title', Subtitle: 'title', Author: 'author', Date: 'date' };
const HEADINGS_IN_BOLD = /^(Abstract|Keywords|Acknowledge?ments?|Dedication|Address|Right Address|Affiliation|Email|E-Mail|Institute|Publishers|Subject|Thanks)$/i;
/** Nothing more of them than what is in them. */
const PLAIN = /^(Standard|Plain Layout|Plain|--Separator--|Separator|Text|MultiCol|Default)$/;

export function importLyx(source: string, assets: Assets = {}): Imported {
  return new Importer(readLyx(source), source, assets).result();
}

class Importer {
  private readonly file: LyxFile;
  private readonly assets: Assets;
  private readonly settings: Settings;
  private readonly size: number;
  private readonly rtl: boolean;
  private readonly language: string;
  private readonly topLevel: number;
  private readonly notices = new Map<string, number>();
  private readonly front: Record<'title' | 'author' | 'date', string[]> = { title: [], author: [], date: [] };
  private readonly tex: TexContext;
  /** Styles the document defines for itself: what they are based on, and what they are called. */
  private readonly styles = new Map<string, { base: string; label: string }>();
  private readonly sources = new Map<string, string>();
  /** The documents being read, one within the other. */
  private readonly including: string[] = [];
  private hasBibliography = false;

  constructor(file: LyxFile, source: string, assets: Assets) {
    this.file = file;
    this.assets = { ...assets };
    this.including.push(source);
    this.settings = { ...defaultSettings(), files: {} };
    const { header } = file;
    this.size = parseInt(header.paperfontsize ?? '', 10) || 10;
    this.language = LANGUAGES[header.language ?? ''] ?? 'auto';
    this.rtl = languageDirection(this.language) === 'rtl';
    const book = /book|report|thesis|memoir/i.test(header.textclass ?? '') || file.blocks.some(({ layout }) => /^Chapter\*?$/.test(layout));
    this.topLevel = book ? 0 : 1;
    for (const style of file.localLayout.split(/^\s*Style\s+/m).slice(1)) {
      const name = /^"?([^"\n]+?)"?\s*$/m.exec(style)?.[1];
      if (name) this.styles.set(name, { base: /^\s*CopyStyle\s+"?([^"\n]+?)"?\s*$/m.exec(style)?.[1] ?? '', label: (/^\s*LabelString\s+"?([^"\n]*?)"?\s*$/m.exec(style)?.[1] ?? '').replace(/\s*\\?the\w*.*$|[\s.:]+$/g, '') });
    }
    this.tex = {
      colors: new Colors(file.colors), preamble: '', macros: parseMacros(''), boxes: new Map(), listings: new Map(), theorems: new Map(),
      environment: (name, title, label, numbered) => this.environment(name, title, label, numbered),
      image: (path, given) => this.image({ ...given, filename: path }),
      reference: (target, command) => this.reference(target, command),
      citation: (keys, before, after) => this.citation(keys, before, after),
      heading: (level, content, numbered) => this.heading(`${level[0]!.toUpperCase()}${level.slice(1)}`, content, numbered),
      report: (what) => this.report(what),
    };
    learn(this.tex, readMacroFile(source.replace(/\r\n?/g, '\n')));
  }

  private report(what: string) { this.notices.set(what, (this.notices.get(what) ?? 0) + 1); }

  result(): Imported {
    const { settings, file } = this;
    const body = this.convert(file.blocks);
    for (const [name, count] of file.unknown) this.notices.set(`LyX commands Kern does not know: ${name}`, count);
    this.readSettings();
    settings.latexPreamble = this.tex.preamble.trim();
    for (const key of ['title', 'author', 'date'] as const) settings[key] = this.front[key].filter(Boolean).join(', ');
    this.bibliography();
    const content = settle(body, (what) => this.report(what));
    return { content: { type: 'doc', content: some(content) }, settings, raw: 0, notices: [...this.notices].map(([what, count]) => (count > 1 ? `${what} (${count})` : what)) };
  }

  private readSettings() {
    const { file: { header }, settings } = this;
    const cm = (length: string | undefined) => (length ? toEm(length, 28.45) : null);
    settings.lang = this.language;
    settings.paper = ({ a4: 'a4', a4paper: 'a4', a5: 'a5', a5paper: 'a5', letter: 'us-letter', letterpaper: 'us-letter' } as Record<string, string>)[header.papersize ?? ''] ?? 'a4';
    const margins = ['leftmargin', 'rightmargin', 'topmargin', 'bottommargin'].map((key) => cm(header[key])).filter((margin): margin is number => margin !== null);
    settings.margin = header.use_geometry === 'true' && margins.length ? Math.min(8, +(margins.reduce((a, b) => a + b) / margins.length).toFixed(2)) : 3;
    settings.columns = Math.max(1, Math.min(4, parseInt(header.papercolumns ?? '1', 10) || 1));
    settings.fontSize = this.size;
    settings.justify = header.justification !== 'false';
    const spacing = header.spacing ?? 'single';
    settings.lineSpacing = { single: 1, onehalf: 1.25, double: 1.67 }[spacing] ?? (parseFloat(spacing.replace(/^other\s+/, '')) || 1);
    // LaTeX parts paragraphs either by an indent or by a space.
    const indent = header.paragraph_separation === 'indent' || !header.paragraph_separation;
    settings.paragraphSpacing = indent ? .65 : 1.2;
    settings.firstLineIndent = indent ? 1.5 : 0;
    settings.headingNumbering = (parseInt(header.secnumdepth ?? '3', 10) || 0) >= this.topLevel ? '1.1' : '';
    settings.pageNumbers = header.paperpagestyle === 'empty' ? '' : '1';
    // With "TeX fonts", the first name; with the system's fonts, the second.
    const [plainFont = '', systemFont = plainFont] = [...(header.font_roman ?? '').matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]!);
    const font = header.use_non_tex_fonts === 'true' ? systemFont : plainFont;
    const known = FONTS.find((name) => name === font) ?? { times: 'Times New Roman', 'times-roman': 'Times New Roman', libertine: 'Libertinus Serif', 'libertinus-type1': 'Libertinus Serif' }[font];
    if (known && !/Libre|Heebo/.test(known)) settings.font = known;
    if (/frank/i.test(font)) settings.hebrewFont = 'Frank Ruhl Libre';
    if (/miriam/i.test(font)) settings.hebrewFont = 'Miriam Libre';
  }

  // ---- Blocks ----

  /** Paragraphs and what they form together: lists, theorems, quotes, code. */
  private convert(blocks: Block[], marks: Mark[] = []): DocNode[] {
    const out: DocNode[] = [];
    for (let i = 0; i < blocks.length;) {
      const [name, base] = this.nameOf(blocks[i]!);
      /** This one and those after it that belong to the same thing. */
      const run = (goesOn = (block: Block) => this.nameOf(block)[0] === name) => {
        const from = i;
        while (++i < blocks.length && goesOn(blocks[i]!));
        return blocks.slice(from, i);
      };
      const block = blocks[i]!;
      const key = base.replace(/\*$/, '').toLowerCase();
      if (LIST.test(base)) out.push(...this.list(run(), base, marks));
      else if (/^(Description|Labeling|List)$/.test(base)) out.push(...run().flatMap((one) => this.described(one, marks)));
      else if (this.environment(key, '')) out.push(this.theorem(run(), name, key, marks));
      else if (/^(Quote|Quotation|Verse|Abstract)$/.test(base)) {
        const inside = run().flatMap((one) => [...this.paragraph(one, marks), ...this.convert(one.deeper, marks)]);
        if (base === 'Abstract') out.push(paragraph([text(this.said('Abstract', 'תקציר'), [{ type: 'bold' }])], { align: 'center' }));
        out.push({ type: 'quote', content: some(weave(inside, this.tex)) });
      } else if (/^(LyX-Code|Verbatim\*?|Chunk|Scrap)$/.test(base)) out.push(...this.codeLines(run(), marks));
      else if (base === 'Bibliography') out.push(...this.sourcesOf(run()));
      else { out.push(...this.single(block, name, base, marks)); i++; }
    }
    return weave(out, this.tex);
  }

  /** The style of a paragraph, and the one LyX comes with that it is or is based on. */
  private nameOf({ layout }: Block): [string, string] {
    let base = layout;
    for (let i = 0; i < 5; i++) {
      const next = this.styles.get(base)?.base;
      if (!next || Object.hasOwn(THEOREMS, base.replace(/\*$/, '').toLowerCase())) break;
      base = next;
    }
    return [layout, base.replace(/\s*\(.*\)$/, '').replace(/_/g, ' ').replace(/^Enumerate-Resume$/, 'Enumerate')];
  }

  private said(english: string, hebrew: string) { return this.language === 'he' ? hebrew : english; }

  private environment(name: string, title: string, label = '', numbered = !name.endsWith('*')): DocNode | null {
    const key = name.replace(/\*$/, '').toLowerCase();
    const other = OTHERS[key];
    const kind = THEOREMS[key] ?? other?.[0] ?? (label ? 'theorem' : null);
    if (!kind) return null;
    const called = label && label.toLowerCase() !== kind ? label : THEOREMS[key] ? '' : this.said(`${key[0]!.toUpperCase()}${key.slice(1)}`, other?.[1] ?? label);
    return { type: 'environment', attrs: { kind, title, called, numbered } };
  }

  private theorem(run: Block[], name: string, key: string, marks: Mark[]): DocNode {
    let title = '';
    const inside = run.flatMap((block) => {
      const items = block.items.filter((item) => {
        if (item.kind !== 'inset' || !/^(Argument|OptArg)$/.test(item.name) || title) return true;
        title = plain(flatten(weave(this.convertInside(item.blocks), this.tex)));
        return false;
      });
      return [...this.paragraph({ ...block, items }, marks), ...this.convert(block.deeper, marks)];
    });
    const woven = weave(inside, this.tex);
    const style = this.styles.get(name);
    const made = this.environment(key, title, style?.label ?? '', !name.endsWith('*') && !key.endsWith('*'))!;
    return { ...made, content: some(woven) };
  }

  private list(run: Block[], layout: string, marks: Mark[], depth = 0): DocNode[] {
    const numbered = layout.startsWith('Enumerate');
    let numbering = numbered ? (this.language === 'he' ? ['1.', '(א)', 'i.', 'A.'] : ['1.', '(a)', 'i.', 'A.'])[depth % 4]! : '';
    const items = run.map((block) => {
      const given: DocNode[] = [];
      const kept = block.items.filter((item) => {
        if (item.kind !== 'inset' || item.name !== 'Argument') return true;
        const inside = flatten(weave(this.convertInside(item.blocks), this.tex));
        if (item.args.startsWith('item')) given.push(...inside.map((node) => (node.type === 'text' ? { ...node, marks: joinMarks([...node.marks ?? [], { type: 'bold' }]) } : node)), text(' '));
        else if (numbered && numberingOf(plain(inside))) numbering = numberingOf(plain(inside))!;
        else given.unshift(note(plain(inside), 'latex'));
        return false;
      });
      const all = weave([...this.paragraph({ ...block, items: kept }, marks, given), ...this.convertDeeper(block.deeper, marks, depth + 1)], this.tex);
      const content = all[0]?.type === 'paragraph' ? all : [paragraph([]), ...all];
      return { type: 'listItem', content };
    });
    return [{ type: numbered ? 'orderedList' : 'bulletList', ...(numbered ? { attrs: { numbering } } : {}), content: items }];
  }

  private convertDeeper(blocks: Block[], marks: Mark[], depth: number): DocNode[] {
    const [first] = blocks;
    if (first && LIST.test(this.nameOf(first)[1]) && blocks.every((block) => this.nameOf(block)[0] === this.nameOf(first)[0])) return this.list(blocks, this.nameOf(first)[1], marks, depth);
    return this.convert(blocks, marks);
  }

  /** "Word meaning...": the first word is what is described. */
  private described(block: Block, marks: Mark[]): DocNode[] {
    const mixed = tidy(this.items(block.items, marks));
    let done = false;
    const content = mixed.flatMap((node) => {
      if (done) return [node];
      const cut = node.type === 'text' ? node.text!.search(/[ ]/) : isInline(node) ? -1 : 0;
      if (cut < 0) return [node.type === 'text' ? { ...node, marks: joinMarks([...node.marks ?? [], { type: 'bold' }]) } : node];
      done = true;
      return node.type !== 'text' ? [node] : [text(node.text!.slice(0, cut), [...node.marks ?? [], { type: 'bold' }]), { ...node, text: node.text!.slice(cut) }];
    }).filter((node) => node.type !== 'text' || node.text);
    return [...paragraphs(content, this.attributes(block, content)), ...this.convert(block.deeper, marks)];
  }

  private codeLines(run: Block[], marks: Mark[]): DocNode[] {
    const simple = run.every((block) => !block.deeper.length && block.items.every((item) => item.kind === 'text' || /^(space|Quotes|SpecialChar|Newline|ERT)$/.test(item.name) && item.name !== 'ERT'));
    if (!simple) return run.flatMap((block) => [...this.paragraph(block, [...marks, { type: 'code' }]), ...this.convert(block.deeper, marks)]);
    return [code('codeBlock', run.map((block) => this.source(block, true)).join('\n'), { numbers: false })];
  }

  private single(block: Block, name: string, base: string, marks: Mark[]): DocNode[] {
    const deeper = () => this.convert(block.deeper, marks);
    if (Object.hasOwn(FRONT, base)) {
      const nodes = flatten(weave(this.paragraph(block, marks), this.tex));
      this.front[FRONT[base]!].push(plain(nodes.filter(({ type }) => type !== 'footnote')));
      // A title is a line of text: what cannot be in it comes right after it.
      const more = nodes.filter(({ type }) => type === 'footnote' || type === 'note');
      return [...more.map((node) => paragraph([node.type === 'footnote' ? text(node.attrs!.text) : node], { align: 'center' })), ...deeper()];
    }
    const heading = base.replace(/\*$/, '');
    if (heading === 'Part' || LEVELS.includes(heading) || heading === 'Addchap' || heading === 'Addsec') {
      const nodes = this.paragraph(block, marks);
      const content = flatten(weave(nodes, this.tex).filter(({ type }) => type === 'paragraph'));
      return [...this.appendix(block), this.heading(heading.replace('Addchap', 'Chapter').replace('Addsec', 'Section'), content, !base.endsWith('*') && !heading.startsWith('Add')), ...nodes.filter(({ type }) => type !== 'paragraph'), ...deeper()];
    }
    if (/^(Frame|PlainFrame|FragileFrame|FrameTitle|Slide|ShortFoilhead|Foilhead)$/.test(base)) {
      const title = block.items.filter((item): item is Inset => item.kind === 'inset' && item.name === 'Argument' && item.args === '4');
      const nodes = weave(this.paragraph({ ...block, items: block.items.filter((item) => !title.includes(item as Inset)) }, marks), this.tex);
      const named = title.length ? flatten(title.flatMap((item) => weave(this.convertInside(item.blocks), this.tex))) : flatten(nodes.splice(0, 1));
      return [...(named.length ? [this.heading('Subsection', named, false)] : []), ...nodes, ...deeper()];
    }
    if (HEADINGS_IN_BOLD.test(base) || base === 'Caption') {
      const nodes = this.paragraph(block, marks);
      return [...nodes.map((node, i) => (i === 0 && node.type === 'paragraph' && /^(Abstract|Keywords|Acknowledge)/i.test(base) ? paragraph([text(`${this.said(base, base === 'Keywords' ? 'מילות מפתח' : 'תודות')}: `, [{ type: 'bold' }]), ...node.content ?? []], node.attrs) : node)), ...deeper()];
    }
    if (!PLAIN.test(base)) this.report(`Paragraph styles Kern does not have became plain text: ${name}`);
    return [...this.appendix(block), ...this.paragraph(block, marks), ...deeper()];
  }

  private appendix(block: Block): DocNode[] {
    return 'start_of_appendix' in block.params ? [code('rawTypst', '// The appendix begins\n#counter(heading).update(0)\n#set heading(numbering: "A.1")')] : [];
  }

  private heading(layout: string, content: DocNode[], numbered: boolean): DocNode {
    if (layout === 'Part') return { type: 'heading', attrs: { level: 1, number: numbered ? 'part' : 'no' }, content };
    const level = LEVELS.indexOf(layout);
    const depth = parseInt(this.file.header.secnumdepth ?? '3', 10);
    const number = numbered && level <= (Number.isFinite(depth) ? depth : 3) ? 'auto' : 'no';
    return { type: 'heading', attrs: { level: Math.max(1, Math.min(6, level - this.topLevel + 1)), number }, content };
  }

  private attributes({ params, items }: Block, content: DocNode[]): Record<string, unknown> {
    const attrs: Record<string, unknown> = {};
    const { align } = params;
    if (align === 'center') attrs.align = 'center';
    const written = content.map((node) => (node.type === 'text' ? node.text : '')).join('');
    // The direction is that of the first word's language, whichever letters it begins with.
    const first = items.find((item) => item.kind === 'text' && item.text.trim());
    const lang = LANGUAGES[first?.font.lang ?? ''] ?? this.language;
    const direction = lang === 'auto' ? null : languageDirection(lang);
    const found = detectDirection(written);
    const dir = direction && found && found !== direction && !(direction === 'ltr' && !first?.font.lang) ? direction : null;
    if (dir) attrs.dir = dir;
    const actual = dir ?? found ?? (this.rtl ? 'rtl' : 'ltr');
    if (align === 'left' || align === 'right') { if ((align === 'left') === (actual === 'rtl')) attrs.align = 'end'; }
    const spacing = params.paragraph_spacing;
    if (spacing) attrs.spacing = { single: 1, onehalf: 1.25, double: 1.67 }[spacing] ?? (parseFloat(spacing.replace(/^other\s+/, '')) || 1);
    return attrs;
  }

  /** One paragraph; more, if there are blocks in it. */
  private paragraph(block: Block, marks: Mark[] = [], before: DocNode[] = []): DocNode[] {
    const content = [...before, ...this.items(block.items, marks)];
    return paragraphs(content, this.attributes(block, content));
  }

  private convertInside(blocks: Block[], marks: Mark[] = []): DocNode[] {
    return this.convert(blocks.map((block) => (block.layout === 'Plain Layout' ? { ...block, layout: 'Standard' } : block)), marks);
  }

  // ---- What paragraphs consist of ----

  private marksOf(font: Font): Mark[] {
    const marks: Mark[] = [];
    if (font.series === 'bold') marks.push({ type: 'bold' });
    if (font.emph === 'on' || font.shape === 'italic' || font.shape === 'slanted') marks.push({ type: 'italic' });
    if (font.shape === 'smallcaps' || font.noun === 'on') marks.push({ type: 'smallCaps' });
    if (font.bar === 'under' || font.uuline || font.uwave) marks.push({ type: 'underline' });
    if (font.strikeout === 'on' || font.xout) marks.push({ type: 'strike' });
    if (font.family === 'typewriter') marks.push({ type: 'code' });
    const style: Record<string, unknown> = {};
    if (font.family === 'sans') style.fontFamily = 'Heebo';
    const size = (SIZES[this.size] ?? SIZES[10]!)[font.size ?? ''];
    if (size && size !== this.size) style.fontSize = `${SIZES[this.size] ? size : Math.round(size * this.size / 10)}pt`;
    const color = font.color && this.tex.colors.hex(font.color);
    if (color) style.color = color;
    if (Object.keys(style).length) marks.push({ type: 'textStyle', attrs: style });
    return marks;
  }

  private items(items: Block['items'], outer: Mark[] = []): DocNode[] {
    return items.flatMap((item): DocNode[] => {
      const marks = [...outer, ...this.marksOf(item.font)];
      const nodes = item.kind === 'text' ? [text(item.text, marks)] : this.inset(item, marks);
      if (item.change !== 'deleted') return nodes;
      this.report('Text deleted in tracked changes is kept in notes');
      const removed = plain(nodes);
      return removed ? [note(removed, 'deleted')] : [];
    });
  }

  /** What is in an inset as part of the text around it. */
  private inside(inset: Inset, marks: Mark[] = []): DocNode[] {
    const nodes = this.convertInside(inset.blocks, marks);
    return nodes.flatMap((node, i) => (node.type !== 'paragraph' ? [node] : [...(i > 0 && nodes[i - 1]!.type === 'paragraph' ? [PAR] : []), ...node.content ?? []]));
  }

  /** The text as it was typed: LaTeX code, or a program. */
  private source(block: Block, program = false): string {
    return block.items.map((item) => {
      if (item.kind === 'text') return item.text;
      if (item.name === 'Quotes') return '"';
      if (item.name === 'space') return program || item.args === '\\space{}' ? ' ' : item.args;
      if (item.name === 'Newline') return '\n';
      if (item.name === 'SpecialChar') return program ? CHARACTERS[item.args] ?? item.args : ({ ldots: '\\ldots{}', nobreakdash: '-', softhyphen: '\\-', ligaturebreak: '' } as Record<string, string>)[item.args] ?? (item.args.startsWith('\\') ? item.args : LOGOS[item.args] ? `\\${item.args}{}` : CHARACTERS[item.args] ?? '');
      if (item.name === 'Formula') return item.source;
      return item.blocks.map((one) => this.source(one, program)).join('\n');
    }).join('');
  }
  private sourceOf(inset: Inset, program = false) {
    const lines = (blocks: Block[]): string[] => blocks.flatMap((block) => [this.source(block, program), ...lines(block.deeper)]);
    return lines(inset.blocks).join('\n');
  }

  /** As a note that does not print. */
  private remark(inset: Inset, kind: string, title = ''): DocNode[] {
    const nodes = weave(this.convertInside(inset.blocks), this.tex);
    const value = [title, plain(nodes.length > 1 ? nodes.flatMap((node) => [node, text(' ')]) : nodes)].filter(Boolean).join(': ');
    const simple = nodes.length <= 1 && (nodes[0]?.content ?? []).every((node) => !node.marks && /^(text|mathInline)$/.test(node.type)) && (nodes[0]?.type ?? 'paragraph') === 'paragraph';
    if (!nodes.length) return title ? [note(title, kind)] : [];
    return simple ? [note(value, kind)] : [{ type: 'noteBlock', attrs: { kind, title }, content: nodes }];
  }

  private inset(inset: Inset, marks: Mark[]): DocNode[] {
    const { name, args, fields } = inset;
    switch (name) {
      case 'Formula': return this.formula(inset.source);
      case 'FormulaMacro': return []; // in the preamble, see the constructor
      case 'ERT': return [tex(this.sourceOf(inset))];
      case 'Quotes': return [text(this.quote(args), marks)];
      case 'SpecialChar': return LOGOS[args] ? [{ type: 'logo', attrs: { name: LOGOS[args] } }] : [text(CHARACTERS[args] ?? args, marks)];
      case 'space': case 'InsetSpace': return this.space(args, fields, marks);
      case 'Newline': return [{ type: 'hardBreak' }];
      case 'Newpage': return [{ type: 'pageBreak' }];
      case 'VSpace': return this.verticalSpace(args);
      case 'Separator': case 'Preview': case 'IPA': case 'IPADeco': case 'Text': return this.inside(inset, marks);
      case 'Foot': return [this.footnote(inset)];
      case 'Marginal': this.report('Margin notes became footnotes'); return [this.footnote(inset)];
      case 'Note':
        if (args === 'Greyedout') return this.inside(inset, [...marks, { type: 'textStyle', attrs: { color: '#808080' } }]);
        return this.remark(inset, args === 'Comment' ? 'comment' : 'note');
      case 'Branch': {
        const branch = this.file.branches[args];
        const shown = !!branch?.selected !== (fields.inverted === '1');
        if (shown) return this.inside(inset, marks);
        this.report('Branches that are switched off are kept in notes');
        return this.remark(inset, 'branch', args);
      }
      case 'Index': case 'IndexMacro': case 'Nomenclature':
        this.report('Index entries are kept in notes: Kern makes no index');
        return this.remark(inset, 'index');
      case 'Argument': case 'OptArg': return this.remark(inset, 'latex');
      case 'script': return this.inside(inset, [...marks, { type: args === 'subscript' ? 'subscript' : 'superscript' }]);
      case 'Phantom': return [{ type: 'mathInline', attrs: { latex: `\\${args === 'HPhantom' ? 'hphantom' : args === 'VPhantom' ? 'vphantom' : 'phantom'}{\\text{${plain(this.inside(inset))}}}` } }];
      case 'Tabular': return [this.table(inset.table!)];
      case 'Graphics': return [this.image(fields)];
      case 'External': return [this.image(fields)];
      case 'Float': case 'Wrap': return [this.float(inset)];
      case 'Caption': return [{ type: 'caption', content: this.caption(inset) }];
      case 'Box': return this.box(inset, marks);
      case 'listings': return this.listing(inset);
      case 'Info': return [text(this.info(fields), marks)];
      case 'Include': return this.include(/\{([^{}]*)\}/.exec(args)?.[1] ?? '', /^\\(\w+)/.exec(args)?.[1] ?? 'input');
      case 'CommandInset': case 'LatexCommand': return this.commandInset(inset, marks);
      case 'FloatList': return [code('rawTypst', `#outline(title: none, target: figure.where(kind: ${args === 'table' ? 'table' : 'image'}))`)];
      case 'TOC': return [{ type: 'contents' }];
      case 'Flex': case 'CharStyle': case 'Custom': return this.flex(inset, marks);
      default:
        this.report(`Parts Kern does not have became plain text: ${name}`);
        return inset.blocks.length ? this.inside(inset, marks) : [note([name, args, ...Object.entries(fields).map(([key, value]) => `${key} ${value}`)].filter(Boolean).join(' '), 'latex')];
    }
  }

  private formula(source: string): DocNode[] {
    const inline = /^\$([\s\S]*)\$$/.exec(source);
    if (inline && !source.startsWith('$$')) return [{ type: 'mathInline', attrs: { latex: inline[1]!.trim() } }];
    if (!source) return [];
    return [displayMath(source)];
  }

  private quote(args: string): string {
    let [style = 'e', side = 'l', level = 'd'] = args;
    if (style === 'x') { const own = STYLES.indexOf(this.file.header.quotes_style ?? ''); style = 'esgpcaqbwfirjkhd'[own] ?? 'e'; }
    return (QUOTES[style] ?? QUOTES.e!)[(level === 's' ? 2 : 0) + (side === 'r' ? 1 : 0)]!;
  }

  private space(args: string, fields: Record<string, string>, marks: Mark[]): DocNode[] {
    const known = SPACES[args];
    if (known !== undefined) return known ? [text(known, marks)] : [];
    if (/fill/.test(args)) return [{ type: 'horizontalSpace', attrs: { stretch: true } }];
    const amount = toEm(fields['\\length'] ?? '', this.size);
    if (amount !== null) return [{ type: 'horizontalSpace', attrs: { amount } }];
    return [note(`${args} ${fields['\\length'] ?? ''}`.trim(), 'latex')];
  }

  private verticalSpace(args: string): DocNode[] {
    const name = args.replace(/\*$/, '');
    if (name === 'vfill') return [{ type: 'verticalSpace', attrs: { stretch: true } }];
    const amount = { defskip: .6, smallskip: .3, medskip: .6, bigskip: 1.2, halfline: .6, fullline: 1.2 }[name] ?? toEm(name, this.size);
    return amount === null ? [note(`\\vspace{${name}}`, 'latex')] : [{ type: 'verticalSpace', attrs: { amount } }];
  }

  private footnote(inset: Inset): DocNode {
    return footnote(flatten(weave(this.convertInside(inset.blocks), this.tex)));
  }

  private caption(inset: Inset): DocNode[] {
    return flatten(weave(this.convertInside(inset.blocks), this.tex));
  }

  private float(inset: Inset): DocNode {
    const nodes = weave(this.convertInside(inset.blocks), this.tex);
    const captions = nodes.filter(({ type }) => type === 'caption');
    const parts = nodes.filter(({ type }) => type !== 'caption');
    const kind = /table/.test(inset.args) ? 'table' : /algorithm|listing/.test(inset.args) ? 'raw' : 'image';
    const placement = inset.fields.placement ?? '';
    const pictures = parts.filter(({ type }) => type === 'image' || type === 'float');
    // Pictures in one line stand side by side.
    const together = pictures.length > 1 && inset.blocks.some((block) => block.items.filter((item) => item.kind === 'inset' && /^(Graphics|Float)$/.test(item.name)).length > 1);
    const loose = parts.filter((part) => together && !pictures.includes(part));
    const content = [...(together ? pictures : parts), ...loose].map((part) => (part.type === 'paragraph' && part.attrs?.align === 'center' ? paragraph(part.content ?? []) : part));
    return { type: 'float', attrs: {
      kind, placement: /H/.test(placement) || inset.name === 'Wrap' ? 'none' : /^[!]*t/.test(placement) ? 'top' : /^[!]*b/.test(placement) ? 'bottom' : 'auto',
      columns: together ? Math.min(4, pictures.length) : 1, captionTop: !!captions.length && nodes[0] === captions[0],
    }, content: [...some(content), captions.length ? { type: 'caption', content: flatten(captions.flatMap((one, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...one.content ?? []])) } : { type: 'caption' }] };
  }

  private box(inset: Inset, marks: Mark[]): DocNode[] {
    const { args, fields } = inset;
    const inside = this.convertInside(inset.blocks, marks);
    const share = /^([\d.]+)\s*(?:col|text|line|page)%/.exec(fields.width ?? '')?.[1];
    const width = fields.has_inner_box === '0' ? 'auto' : !share || +share > 85 ? '100%' : +share > 62 ? '75%' : '50%';
    const frame = !/^Frameless$/.test(args);
    if (!frame && width === '100%') return [PAR, ...inside, PAR];
    const color = (name: string | undefined, usual: string) => (!name || name === 'default' || name === 'none' ? usual : this.tex.colors.hex(name) ?? usual);
    return [{ type: 'box', attrs: {
      width, stroke: frame ? color(fields.framecolor, args === 'Shaded' ? '' : '#000000') : '', fill: color(fields.backgroundcolor, args === 'Shaded' ? '#f0f0f0' : ''),
      thickness: frame && args !== 'Shaded' ? Math.min(10, Math.max(.5, Math.round(2 * (parseFloat(fields.thickness ?? '') || .5) * (args === 'Doublebox' ? 2 : 1)) / 2)) : 0,
      radius: /ovalbox/i.test(args) ? 8 : 0, inset: frame ? .6 : 0,
    }, content: some(inside) }];
  }

  private listing(inset: Inset): DocNode[] {
    const { fields } = inset;
    const captions = inset.blocks.flatMap((block) => block.items).filter((item): item is Inset => item.kind === 'inset' && item.name === 'Caption');
    const lines = inset.blocks.map((block) => ({ ...block, items: block.items.filter((item) => !captions.includes(item as Inset)) })).filter((block, i) => block.items.length || !inset.blocks[i]!.items.length);
    const source = this.sourceOf({ ...inset, blocks: lines }, true);
    if (fields.inline === 'true') return [text(source, [{ type: 'code' }])];
    const given = options(fields.lstparams ?? '');
    const { language: name, shown } = language(given.language ?? '');
    const said = captions.flatMap((one) => this.caption(one));
    const caption = said.some(({ type }) => type !== 'label') ? '' : given.caption || '';
    const label = given.label ? [labelNode(given.label)] : [];
    const extra = Object.keys(given).filter((key) => !/^(language|caption|numbers|firstnumber|label|frame)$/.test(key));
    const node = code('codeBlock', source, { language: name, title: [shown, caption].filter(Boolean).join(' · '), numbers: !!given.numbers && given.numbers !== 'none', start: parseInt(given.firstnumber ?? '1', 10) || 1 });
    const listing = said.length || label.length || fields.float ? { type: 'float', attrs: { kind: 'raw', captionTop: true, placement: 'none' }, content: [node, { type: 'caption', content: [...said, ...label] }] } : node;
    return [...(extra.length ? [note(fields.lstparams!, 'latex')] : []), listing];
  }

  private info(fields: Record<string, string>): string {
    const { type = '', arg = '' } = fields;
    if (/date|time/.test(type)) return this.file.header.date ?? new Date().toLocaleDateString(this.language === 'auto' ? undefined : this.language, { day: 'numeric', month: 'long', year: 'numeric' });
    return arg;
  }

  private flex(inset: Inset, marks: Mark[]): DocNode[] {
    const name = inset.args.replace(/^.*:/, '');
    const known: Record<string, Mark[]> = { Emph: [{ type: 'italic' }], Emphasize: [{ type: 'italic' }], Strong: [{ type: 'bold' }], Noun: [{ type: 'smallCaps' }], Code: [{ type: 'code' }], Alert: [{ type: 'textStyle', attrs: { color: '#ff0000' } }], Structure: [{ type: 'bold' }], Bold: [{ type: 'bold' }] };
    if (name === 'URL') { const href = this.sourceOf(inset, true).trim(); return href ? [text(href, [...marks, { type: 'link', attrs: { href } }])] : []; }
    if (/^(Subequations|MenuItem|CommandItem|Minipage)$/.test(name)) return this.inside(inset, marks);
    if (/^(Chunk|Sweave Input File)$/.test(name)) return [code('codeBlock', this.sourceOf(inset, true), { numbers: false })];
    if (!known[name]) this.report(`Parts Kern does not have became plain text: ${name}`);
    return this.inside(inset, [...marks, ...known[name] ?? []]);
  }

  // ---- References, sources, other files ----

  private commandInset(inset: Inset, marks: Mark[]): DocNode[] {
    // LyX 1.5: \begin_inset LatexCommand label, and before it \begin_inset LatexCommand \label{x}
    const old = inset.name === 'LatexCommand' ? /^\\(\w+)(?:\[([^\]]*)\])?(?:\{([^{}]*)\})?/.exec(inset.args) : null;
    const { fields } = inset;
    const command = old?.[1] ?? fields.LatexCommand ?? inset.args;
    const kind = inset.name === 'LatexCommand' || !inset.args ? command : inset.args;
    if (command === 'label') return [labelNode(old?.[3] ?? fields.name ?? '')];
    if (/^(ref|eqref|pageref|vpageref|vref|prettyref|formatted|nameref|labelonly|Ref|cref|Cref|autoref|cpageref)$/.test(command) || kind === 'ref') return this.reference(old?.[3] ?? fields.reference ?? '', command);
    if (kind === 'citation' || /cite/.test(command)) return this.citation(old?.[3] ?? fields.key ?? '', fields.before ?? '', old?.[2] ?? fields.after ?? '');
    if (/^(href|url|htmlurl)$/.test(command)) {
      const target = old?.[3] ?? fields.target ?? '';
      const href = /^(https?|mailto|tel|file|ftp):/i.test(target) ? target : `${fields.type || (target.includes('@') ? 'mailto:' : 'https://')}${target}`;
      return [text(fields.name || target, /^(https?|mailto|tel):/i.test(href) ? [...marks, { type: 'link', attrs: { href } }] : marks), ...(/^(https?|mailto|tel):/i.test(href) ? [] : [note(href, 'latex')])];
    }
    if (kind === 'toc' || /^(tableofcontents|listof)/.test(command)) return [{ type: 'contents' }];
    if (kind === 'line') return [{ type: 'divider' }];
    if (kind === 'include') return this.include(fields.filename ?? '', command, fields.lstparams);
    if (kind === 'bibtex') {
      this.settings.bibliographyStyle = /apa|authoryear|natbib|abbrvnat|plainnat/i.test(fields.options ?? '') ? 'apa' : 'ieee';
      for (const name of (old?.[3] ?? fields.bibfiles ?? '').split(',').map((one) => one.trim()).filter(Boolean)) {
        const found = this.asset(/\.bib$/i.test(name) ? name : `${name}.bib`);
        if (found) this.sources.set(name, fromBase64(found)); else this.missing(`${name}.bib`);
      }
      return this.sourcesHere();
    }
    if (kind === 'bibitem') return [];
    if (kind === 'index_print' || kind === 'nomencl_print') { this.report('Index entries are kept in notes: Kern makes no index'); return []; }
    return [note([command, ...Object.entries(fields).filter(([key]) => key !== 'LatexCommand').map(([key, value]) => `${key}: ${value}`)].join(' · '), kind === 'nomenclature' ? 'index' : 'latex')];
  }

  private reference(target: string, command: string): DocNode[] {
    return target.split(',').flatMap((one, i): DocNode[] => {
      const node = (show: string): DocNode => ({ type: 'reference', attrs: { target: cleanLabel(one), show } });
      const found = [node(/page/.test(command) ? 'page' : command === 'nameref' ? 'name' : /^(prettyref|formatted|vref|autoref|cref|Cref)$/.test(command) ? '' : 'number')];
      return i ? [text(', '), ...found] : found;
    });
  }

  private citation(keys: string, before: string, after: string): DocNode[] {
    const all = keys.split(',').map((key) => key.trim()).filter(Boolean);
    return [...(before ? [text(`${before} `)] : []), ...all.map((key, i) => ({ type: 'citation', attrs: { key: sourceKey(key), supplement: i === all.length - 1 ? after : '' } }))];
  }

  /** Sources that are written out in the document. */
  private sourcesOf(run: Block[]): DocNode[] {
    const entries = run.map((block, i) => {
      const item = block.items.find((one): one is Inset => one.kind === 'inset' && /^(CommandInset|LatexCommand)$/.test(one.name));
      const key = item?.fields.key ?? /\{([^{}]*)\}/.exec(item?.args ?? '')?.[1] ?? `source-${i + 1}`;
      const content = flatten(weave(this.paragraph({ ...block, items: block.items.filter((one) => one !== item) }), this.tex));
      return `@misc{${sourceKey(key)},\n  title = {{${plain(content).replace(/[{}\\]/g, '').replace(/([%#&])/g, '\\$1')}}}\n}`;
    });
    this.sources.set(`written ${this.sources.size}`, entries.join('\n\n'));
    return this.sourcesHere();
  }

  /** Typst makes one list of sources. */
  private sourcesHere(): DocNode[] {
    if (this.hasBibliography) { this.report('Several lists of sources became one'); return [paragraph([note('Bibliography', 'latex')])]; }
    this.hasBibliography = true;
    return [{ type: 'bibliography' }];
  }

  private bibliography() { this.settings.bibliography = readBibliography([...this.sources.values()].join('\n\n')); }

  private asset(name: string): string | undefined { return this.assets[name.replaceAll('\\', '/').replace(/^\.\//, '')]; }
  private missing(name: string) { this.report(`Files that were not found: ${name}`); }

  private include(name: string, command: string, parameters = ''): DocNode[] {
    const found = this.asset(name);
    if (!found) { this.missing(name); return [note(`${command}: ${name}`, 'latex')]; }
    const content = fromBase64(found);
    if (/^(verbatiminput|lstinputlisting|inputminted)/.test(command)) {
      const given = options(parameters);
      const [first, last] = [parseInt(given.firstline ?? '', 10) || 1, parseInt(given.lastline ?? '', 10) || Infinity];
      const node = code('codeBlock', content.replace(/\r\n?/g, '\n').trimEnd().split('\n').slice(first - 1, last).join('\n'), {
        language: language(given.language ?? '').language, title: given.caption ? '' : name, numbers: !!given.numbers && given.numbers !== 'none', start: parseInt(given.firstnumber ?? '', 10) || 1,
      });
      if (!given.caption && !given.label) return [node];
      return [{ type: 'float', attrs: { kind: 'raw', captionTop: true, placement: 'none' }, content: [node, { type: 'caption', content: [text(given.caption ?? name), ...(given.label ? [labelNode(given.label)] : [])] }] }];
    }
    if (!/\.lyx$/i.test(name)) return [tex(content.replace(/\r\n?/g, '\n'))];
    if (this.including.includes(content) || this.including.length > 10) return [note(`${command}: ${name}`, 'latex')];
    this.including.push(content);
    try {
      const file = readLyx(content);
      learn(this.tex, readMacroFile(content.replace(/\r\n?/g, '\n')));
      Object.assign(this.file.branches, { ...file.branches, ...this.file.branches });
      const folder = name.includes('/') ? name.replace(/[^/]*$/, '') : '';
      // Its files are named from where it is.
      if (folder) for (const [path, data] of Object.entries(this.assets)) if (path.startsWith(folder)) this.assets[path.slice(folder.length)] ??= data;
      return [PAR, ...this.convert(file.blocks), PAR];
    } catch (error) {
      this.report(`${name}: ${(error as Error).message}`);
      return [note(`${command}: ${name}`, 'latex')];
    } finally { this.including.pop(); }
  }

  private image(fields: Record<string, string>): DocNode {
    const name = fields.filename ?? '';
    const found = this.asset(name) ?? ['.png', '.jpg', '.jpeg', '.pdf', '.svg'].map((end) => this.asset(name + end)).find(Boolean);
    const picture = found ? imageSize(name, found) : null;
    if (!found || !picture) {
      if (found) this.report(`Pictures in a format Kern cannot show: ${name}`); else this.missing(name);
      return paragraph([note(name, 'picture')]);
    }
    const share = (length: string | undefined) => {
      const percent = /^([\d.]+)\s*(?:col|text|line|page|theight|pheight)?%/.exec(length ?? '')?.[1] ?? (/^([\d.]*)\s*\\(?:text|line|column)width/.exec(length ?? '')?.[1]);
      if (percent !== undefined) return /%/.test(length!) ? +percent : (percent === '' ? 1 : +percent) * 100;
      const points = toEm(length ?? '', 1) === null ? null : toPoints(length!);
      return points === null ? null : points / LINE * 100;
    };
    const height = toPoints(fields.height ?? '');
    const width = share(fields.width) ?? (height && picture.height ? height * picture.width / picture.height / LINE * 100 : picture.width / LINE * (parseFloat(fields.scale ?? '100') || 100));
    const angle = parseFloat(fields.rotateAngle ?? fields.angle ?? '0') || 0;
    return { type: 'image', attrs: { src: `data:${picture.type};base64,${found}`, width: Math.max(5, Math.min(100, Math.round(width))), align: 'center', alt: '', ...(angle ? { rotate: -angle } : {}) } };
  }

  // ---- Tables ----

  private table(table: Table): DocNode {
    const side = (align: string | undefined) => (align === 'center' || !align ? 'center' : align === 'decimal' || align === 'block' || align === 'justified' ? 'start' : (align === 'left') === !this.rtl ? 'start' : 'end');
    const cells = table.rows.map((row) => row.cells.map((cell, column) => ({ ...cell, align: side(cell.attrs.alignment ?? table.columns[column]?.alignment) })));
    const all = cells.flat();
    const counts = ['center', 'start', 'end'].map((one) => [one, all.filter(({ align }) => align === one).length] as const);
    const usual = counts.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    const has = (attrs: Record<string, string>, line: string) => attrs[line] === 'true';
    const booktabs = table.features.booktabs === 'true' || table.features.style === 'formal';
    const [vertical, horizontal] = [all.some(({ attrs }) => has(attrs, 'leftline') || has(attrs, 'rightline')), all.some(({ attrs }) => has(attrs, 'topline') || has(attrs, 'bottomline'))];
    const top = (row: number, column: number) => has(cells[row]?.[column]?.attrs ?? {}, 'topline') || has(cells[row - 1]?.[column]?.attrs ?? {}, 'bottomline');
    const start = (row: number, column: number) => has(cells[row]?.[column]?.attrs ?? {}, 'leftline') || has(cells[row]?.[column - 1]?.attrs ?? {}, 'rightline');
    const everywhere = cells.every((row, r) => row.every((cell, c) => cell.attrs.multicolumn === '2' || cell.attrs.multirow === '4' || (top(r, c) && (booktabs || !vertical || start(r, c)))));
    const lines = !vertical && !horizontal ? 'none' : everywhere ? (vertical && !booktabs ? 'grid' : 'book') : 'own';
    const widths = table.columns.map(({ width }) => toPoints(width ?? '') ?? (/^([\d.]+)\w*%/.test(width ?? '') ? parseFloat(width!) * LINE / 100 : null));
    const known = widths.some((width) => width);
    const rows = cells.map((row, r) => ({ type: 'tableRow', content: row.flatMap((cell, c) => {
      if (cell.attrs.multicolumn === '2' || cell.attrs.multirow === '4') return [];
      let colspan = 1;
      while (cell.attrs.multicolumn === '1' && row[c + colspan]?.attrs.multicolumn === '2') colspan++;
      let rowspan = 1;
      while (cell.attrs.multirow === '3' && cells[r + rowspan]?.[c]?.attrs.multirow === '4') rowspan++;
      const content = weave(this.convertInside(cell.blocks), this.tex).map((node) => (node.type === 'paragraph' && cell.align !== usual && !node.attrs?.align ? { ...node, attrs: { ...node.attrs, align: cell.align } } : node));
      const edges = [top(r, c) && 't', top(r + rowspan, c) || (r + rowspan === cells.length && has(cell.attrs, 'bottomline')) ? 'b' : '', start(r, c) && 's', start(r, c + colspan) || has(cell.attrs, 'rightline') ? 'e' : ''].filter(Boolean).join('');
      return [{ type: 'tableCell', attrs: {
        ...(colspan > 1 ? { colspan } : {}), ...(rowspan > 1 ? { rowspan } : {}), ...(lines === 'own' ? { edges } : {}),
        ...(known ? { colwidth: Array.from({ length: colspan }, (_, i) => Math.round((widths[c + i] ?? 60) * 1.33)) } : {}),
      }, content: some(content) }];
    }) })).filter(({ content }) => content.length);
    return { type: 'table', attrs: { lines, cellAlign: usual, fit: !known }, content: rows };
  }
}

/** Typst is strict about what a key is made of. */
const sourceKey = (key: string) => key.trim().replace(/[\s,{}()"#%\\~=[\]@]+/g, '-');
const MONTHS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)$/i;

/** BibTeX that Typst accepts: one bad or repeated entry would otherwise keep the whole document from printing. */
export function readBibliography(bibtex: string): string {
  const entries: string[] = [];
  const seen = new Set<string>();
  const strings = new Set<string>();
  for (const match of bibtex.matchAll(/@\s*(\w+)\s*([{(])/g)) {
    const start = match.index + match[0].length;
    let end = start;
    for (let depth = 1; end < bibtex.length; end++) {
      if (bibtex[end] === '\\') { end++; continue; }
      if (/[{(]/.test(bibtex[end]!) && (match[2] === '{' ? bibtex[end] === '{' : true)) depth++;
      if ((match[2] === '{' ? bibtex[end] === '}' : bibtex[end] === ')' || bibtex[end] === '}') && --depth === 0) break;
    }
    const kind = match[1]!.toLowerCase();
    const body = bibtex.slice(start, end);
    if (kind === 'comment' || kind === 'preamble') continue;
    if (kind === 'string') { strings.add(/^\s*([^\s=]+)/.exec(body)?.[1]?.toLowerCase() ?? ''); entries.push(`@string{${body.trim()}}`); continue; }
    const [, key = '', fields = ''] = /^\s*([^,]*),([\s\S]*)$/.exec(body) ?? [];
    const clean = sourceKey(key);
    if (!clean || !fields.includes('=') || seen.has(clean)) continue;
    seen.add(clean);
    // An abbreviation nobody explained stands for itself.
    const written = fields.replace(/(=\s*)([A-Za-z][\w.:-]*)(?=\s*(,|$))/g, (all, before, word) => (MONTHS.test(word) || strings.has(word.toLowerCase()) ? all : `${before}{${word}}`));
    entries.push(`@${kind}{${clean},${written.trimEnd().replace(/,$/, '')}\n}`);
  }
  return entries.join('\n\n');
}

/** The width of a line in points, for sizes given as a share of it. */
const LINE = 430;
const toPoints = (length: string): number | null => {
  const [, value, unit] = /^\s*([\d.]+)\s*(pt|bp|cm|mm|in|pc|em|ex)\b/.exec(length) ?? [];
  return unit ? +value! * { pt: 1, bp: 1.004, cm: 28.45, mm: 2.845, in: 72.27, pc: 12, em: 10, ex: 4.3 }[unit]! : null;
};

function fromBase64(data: string): string {
  const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Gives every label to what it is in: a heading, a formula, a theorem or a float. LaTeX refers to the nearest numbered
 * thing before a label, which may have more than one; and an item of a list, which in Kern has no label, is named by its number.
 */
function settle(blocks: DocNode[], report: (what: string) => void): DocNode[] {
  const others = new Map<string, string>();
  const numbers = new Map<string, string>();
  let last: DocNode | null = null;
  const attach = (name: string, owner: DocNode | null, item: string) => {
    const label = cleanLabel(name);
    if (!label) return;
    if (item) { numbers.set(label, item); return; }
    const target = owner ?? last;
    if (!target) { report(`Labels with nothing to belong to: ${name}`); return; }
    target.attrs ??= {};
    if (!target.attrs.label) target.attrs.label = label;
    else if (target.attrs.label !== label) others.set(label, target.attrs.label);
  };
  const visit = (node: DocNode, owner: DocNode | null, item: string): DocNode => {
    if (/^(heading|environment|float|algorithm)$/.test(node.type)) { owner = node; item = ''; }
    if (node.type === 'heading') last = node;
    if (node.type === 'mathBlock' && node.attrs?.labels) {
      const { labels, ...attrs } = node.attrs;
      node.attrs = attrs;
      attrs.label = cleanLabel(labels[0]);
      for (const other of labels.slice(1)) others.set(cleanLabel(other), attrs.label);
    } else if (node.type === 'mathBlock' && node.attrs) node.attrs.label = cleanLabel(node.attrs.label);
    if (!node.content) return node;
    const content: DocNode[] = [];
    let hadLabel = false;
    node.content.forEach((child, i) => {
      if (child.type === 'label') { hadLabel = true; attach(child.attrs!.name, owner, item); return; }
      const place = node.type === 'orderedList' ? numbered(i + 1, node.attrs?.numbering ?? '1.') : item;
      const settled = visit(child, owner, place);
      if (!(settled.type === 'paragraph' && settled.attrs?.emptied)) content.push(settled);
    });
    // A paragraph that held nothing but a label.
    if (hadLabel && node.type === 'paragraph') {
      node.content = tidy(content);
      if (!node.content.length) node.attrs = { ...node.attrs, emptied: true };
      return node;
    }
    node.content = content.length || /^(paragraph|heading|caption|codeBlock|latex|algorithm|rawTypst)$/.test(node.type) ? content : [paragraph([])];
    return node;
  };
  const root = visit({ type: 'doc', content: blocks }, null, '');
  const finish = (nodes: DocNode[]): DocNode[] => nodes.flatMap((node): DocNode[] => {
    if (node.type === 'caption' && !node.content?.length) return [{ type: 'caption' }];
    if (node.type === 'reference') {
      const target = node.attrs!.target;
      if (numbers.has(target)) return [text(numbers.get(target)!)];
      if (others.has(target)) return [{ ...node, attrs: { ...node.attrs, target: others.get(target) } }];
    }
    if (node.type === 'footnote' && node.attrs?.rich) return [{ ...node, attrs: { ...node.attrs, rich: { ...node.attrs.rich, nodes: finish(node.attrs.rich.nodes) } } }];
    return [node.content ? { ...node, content: finish(node.content) } : node];
  });
  return captionsOutside(finish(root.content!));
}

/** A caption belongs into a float. One that stands elsewhere, as in long tables, is a line of text. */
function captionsOutside(nodes: DocNode[], parent = 'doc'): DocNode[] {
  return nodes.map((node) => {
    if (node.type === 'caption' && parent !== 'float') return paragraph(node.content ?? [], { align: 'center' });
    return node.content && !isInline(node) ? { ...node, content: captionsOutside(node.content, node.type) } : node;
  });
}

/** 2 and "(a)" -> "b", as LaTeX refers to it. */
function numbered(n: number, numbering: string): string {
  const kind = numbering.replace(/[().]/g, '');
  const roman = () => { let [out, left] = ['', n]; for (const [value, sign] of [[100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) while (left >= value) { out += sign; left -= value; } return out; };
  return kind === 'a' || kind === 'A' ? String.fromCharCode(kind.charCodeAt(0) + (n - 1) % 26) : kind === 'i' ? roman() : kind === 'I' ? roman().toUpperCase() : kind === 'א' ? 'אבגדהוזחטי'[n - 1] ?? String(n) : String(n);
}

