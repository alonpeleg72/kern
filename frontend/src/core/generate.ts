// Editor document -> Typst source. The per-node rules live in ../features.
import type { Assets } from '../../../shared/app.ts';
import type { Context, Direction, DocNode, Feature } from './feature.ts';
import { detectLanguage, languageDirection, languageOf } from './languages.ts';
import { parseMacros } from './macros.ts';
import { math } from './math.ts';
import { latexPicture } from './pictures.ts';
import prelude from './prelude.typ?raw';
import { textWidth, type DocumentSettings, type Settings } from './settings.ts';
import { cleanLabel, color, escapeText, joinInline, num, str } from './typst.ts';

export interface Generated {
  source: string;
  assets: Assets;
  warnings: string[];
  /** First source line of every top-level block, to find the block behind an error. */
  blockLines: number[];
}

const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'application/pdf': 'pdf',
};

const CODE = new Set(['codeBlock', 'rawTypst', 'latex']);
/** Does not print, so nothing in it counts. */
const UNPRINTED = new Set(['noteBlock']);

/** The language most of the document is in. */
export function documentLanguage(doc: DocNode, settings: Pick<Settings, 'lang' | 'title'>): string {
  if (settings.lang !== 'auto') return settings.lang;
  const found = [settings.title];
  walk(doc, (node) => {
    if (CODE.has(node.type)) return;
    if (node.type !== 'algorithm') found.push((node.content ?? []).map((child) => child.text ?? '').join(''));
  });
  return detectLanguage(found.join('\n'));
}

export function generate(doc: DocNode, given: Settings, features: readonly Feature[]): Generated {
  const settings: DocumentSettings = { ...given, lang: documentLanguage(doc, given) };
  const nodeRules = Object.assign({}, ...features.map((feature) => feature.nodes));
  const markRules = Object.assign({}, ...features.map((feature) => feature.marks));
  const { labels, references, citations, hasBibliography } = survey(doc);
  const citationKeys = new Set(bibKeys(settings.bibliography));
  const warnings = new Set<string>();
  const header = new Set<string>();
  const assets: Assets = { ...settings.files };
  const assetNames = new Map<string, string>();

  const renderNode = (node: DocNode): string => {
    if (node.type === 'text') {
      return (node.marks ?? []).reduce((body, mark) => markRules[mark.type]?.(body, mark.attrs ?? {}, ctx) ?? body,
        node.marks?.some((mark) => mark.type === 'code') ? node.text! : escapeText(node.text!));
    }
    const rule = nodeRules[node.type];
    if (rule) return rule(node, ctx);
    ctx.warn(`Nothing knows how to typeset "${node.type}"`);
    return '';
  };

  const ctx: Context = {
    settings,
    macros: parseMacros(settings.latexPreamble),
    dir: languageDirection(settings.lang),
    lang: settings.lang,
    inline: (nodes = []) => joinInline(nodes.map(renderNode).filter(Boolean)),
    nested: false,
    blocks(nodes = []) {
      const before = ctx.nested;
      ctx.nested = true;
      try { return nodes.map(renderNode).join('\n\n'); } finally { ctx.nested = before; }
    },
    withDir<T>(dir: Direction, run: () => T) {
      const before = ctx.dir;
      ctx.dir = dir;
      try { return run(); } finally { ctx.dir = before; }
    },
    directed(text, write) {
      const before = ctx.lang;
      // What was turned by hand has no language of its own.
      const lang = languageOf(text, languageDirection(before) === ctx.dir ? before : ctx.dir === 'rtl' ? 'he' : 'en');
      const dir = languageDirection(lang);
      if (lang === before && dir === ctx.dir) return write();
      ctx.lang = lang;
      try { return `#[#set text(dir: ${dir}, lang: "${lang}")\n${ctx.withDir(dir, write)}\n]`; } finally { ctx.lang = before; }
    },
    rich: (text) => joinInline(text.split(/(\$[^$]+\$)/).filter(Boolean).map((part) =>
      (/^\$[^$]+\$$/.test(part) ? `$${math(part.slice(1, -1), ctx)}$` : escapeText(part)))),
    label: (node) => {
      const label = cleanLabel(node.attrs?.label);
      return label && labels.get(label) === node ? ` <${label}>` : '';
    },
    target: (label) => labels.get(cleanLabel(label)),
    isReferenced: (node) => {
      const label = cleanLabel(node.attrs?.label);
      return references.has(label) && labels.get(label) === node;
    },
    hasCitation: (key) => citationKeys.has(key),
    asset(dataUrl) {
      const known = assetNames.get(dataUrl);
      if (known) return known;
      const [, type, base64] = /^data:([\w/+.-]+);base64,([\s\S]+)$/.exec(dataUrl) ?? [];
      const extension = IMAGE_TYPES[type ?? ''];
      if (!extension) return null;
      const name = `picture-${assetNames.size + 1}.${extension}`;
      assetNames.set(dataUrl, name);
      assets[name] = base64!;
      return name;
    },
    svg: (source) => ctx.asset(`data:image/svg+xml;base64,${toBase64(source)}`)!,
    picture(latex) {
      const picture = latexPicture({ preamble: settings.latexPreamble, body: latex, width: textWidth(settings) });
      if (!picture || 'error' in picture) return picture;
      const { type, data, ...size } = picture;
      return { file: ctx.asset(`data:${type === 'pdf' ? 'application/pdf' : 'image/svg+xml'};base64,${data}`)!, ...size };
    },
    need: (line) => void header.add(line),
    warn: (message) => void warnings.add(message),
  };

  for (const label of duplicates(doc)) ctx.warn(`The label "${label}" is used more than once`);

  const blocks = (doc.content ?? []).map(renderNode);
  if (citations && !hasBibliography && citationKeys.size) blocks.push(nodeRules.bibliography({ type: 'bibliography' }, ctx));
  if (citationKeys.size) assets['refs.bib'] = toBase64(settings.bibliography);

  let source = [...header, prelude.trim(), setup(settings, ctx)].join('\n\n') + '\n\n// ---- Document ----\n\n';
  let line = source.split('\n').length - 1;
  const blockLines: number[] = [];
  for (const block of blocks) {
    blockLines.push(line);
    source += `${block}\n\n`;
    line += block.split('\n').length + 1;
  }
  return { source, assets, warnings: [...warnings], blockLines };
}

/** The contents of a footnote with more than text and formulas, until its text is changed. */
export function richFootnote({ attrs }: DocNode): DocNode[] | null {
  return attrs?.rich && attrs.rich.of === attrs.text ? attrs.rich.nodes : null;
}

export function bibKeys(bibtex: string): string[] {
  return [...bibtex.matchAll(/@(?!comment|string|preamble)\w+\s*\{\s*([^\s,{}]+)\s*,/gi)].map((match) => match[1]!);
}

function setup(s: DocumentSettings, ctx: Context): string {
  const lines = [
    `#show: kern.with(
  lang: ${str(s.lang)},
  paper: ${str(s.paper)},
  margin: ${num(s.margin, 2.5)}cm,
  columns: ${Math.max(1, Math.round(num(s.columns, 1)))},
  page-fill: ${color(s.pageFill)},
  font: ${str(s.font)},
  hebrew-font: ${str(s.hebrewFont)},
  size: ${num(s.fontSize, 12)}pt,
  justify: ${!!s.justify},
  line-spacing: ${num(s.lineSpacing, 1)},
  paragraph-spacing: ${num(s.paragraphSpacing, 1.2)}em,
  first-line-indent: ${num(s.firstLineIndent)}em,
  heading-numbering: ${s.headingNumbering ? str(s.headingNumbering) : 'none'},
  equation-numbering: ${s.numberEquations ? '"(1)"' : 'none'},
  page-numbering: ${s.pageNumbers ? str(s.pageNumbers) : 'none'},
)`,
  ];
  if (s.title || s.author || s.date) {
    const parts = [s.title, s.author, s.date].map((part) => `[${ctx.directed(part, () => ctx.rich(part))}]`);
    lines.push(`#title-block(${parts.join(', ')})`);
  }
  return lines.join('\n\n');
}

function walk(node: DocNode, visit: (node: DocNode) => void) {
  if (UNPRINTED.has(node.type)) return;
  visit(node);
  node.content?.forEach((child) => walk(child, visit));
  if (node.type === 'footnote') richFootnote(node)?.forEach((child) => walk(child, visit));
}

function survey(doc: DocNode) {
  const labels = new Map<string, DocNode>();
  const references = new Set<string>();
  let citations = false;
  let hasBibliography = false;
  walk(doc, (node) => {
    if (node.type === 'reference') references.add(cleanLabel(node.attrs?.target));
    else if (node.type === 'citation') citations = true;
    else if (node.type === 'bibliography') hasBibliography = true;
    else {
      const label = cleanLabel(node.attrs?.label);
      if (label && !labels.has(label)) labels.set(label, node);
    }
  });
  return { labels, references, citations, hasBibliography };
}

function duplicates(doc: DocNode): Set<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  walk(doc, (node) => {
    const label = cleanLabel(node.attrs?.label);
    if (label) (seen.has(label) ? twice : seen).add(label);
  });
  return twice;
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
