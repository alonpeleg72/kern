// Links, cross-references, footnotes, citations, bibliography and table of contents.
import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import { fieldAttributes, type Context, type DocNode, type Feature, type Field } from '../core/feature.ts';
import { bibKeys } from '../core/generate.ts';
import { state, updateSettings } from '../core/state.ts';
import { cleanLabel, detectDirection, plainText, str } from '../core/typst.ts';
import { chooseFrom, promptForm } from '../ui/dialog.ts';
import { ENVIRONMENTS } from './environments.ts';

const FOOTNOTE_FIELDS: Field[] = [{ key: 'text', label: 'Footnote ($...$ for math)', type: 'textarea', default: '' }];
const CITATION_FIELDS: Field[] = [
  { key: 'key', label: 'Source key', type: 'text', default: '' },
  { key: 'supplement', label: 'Page or section', type: 'text', default: '' },
];
const REFERENCE_FIELDS: Field[] = [{ key: 'target', label: 'Points to label', type: 'text', default: '' }];
const STYLES = [['ieee', 'IEEE'], ['apa', 'APA'], ['chicago-author-date', 'Chicago (author-date)'], ['modern-language-association', 'MLA'], ['harvard-cite-them-right', 'Harvard'], ['association-for-computing-machinery', 'ACM'], ['springer-mathphys', 'Springer Math & Physics']] as const;
const BIBLIOGRAPHY_FIELDS: Field[] = [
  { key: 'bibliography', label: 'Sources, in BibTeX', type: 'textarea', default: '' },
  { key: 'bibliographyStyle', label: 'Style', type: 'select', default: 'ieee', options: STYLES },
];

const inlineMarker = (name: string, className: string, fields: Field[], text: (attrs: Record<string, any>) => string) => Node.create({
  name, group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes: () => fieldAttributes(fields),
  parseHTML: () => [{ tag: `span[data-type="${name}"]` }],
  renderHTML: ({ node, HTMLAttributes }) =>
    ['span', mergeAttributes(HTMLAttributes, { 'data-type': name, class: className, title: text(node.attrs) }), name === 'footnote' ? '' : text(node.attrs)],
});
const blockMarker = (name: string, text: string) => Node.create({
  name, group: 'block', atom: true, selectable: true,
  parseHTML: () => [{ tag: `div[data-type="${name}"]` }],
  renderHTML: () => ['div', { 'data-type': name, class: 'marker' }, text],
});

const LABEL_PREFIX: Record<string, string> = { heading: 'sec', mathBlock: 'eq', environment: 'env', float: 'fig', algorithm: 'alg' };

/** Everything in the document that can be referenced. */
function referenceTargets(editor: Editor) {
  const targets: { pos: number; type: string; label: string; text: string }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (!(node.type.name in LABEL_PREFIX)) return;
    const name = node.type.name === 'environment' ? ENVIRONMENTS[node.attrs.kind]?.en : { heading: 'Section', mathBlock: 'Equation', float: 'Float', algorithm: 'Algorithm' }[node.type.name];
    const summary = node.attrs.title || node.attrs.latex || (node.type.name === 'float' ? node.lastChild?.textContent : node.textContent) || '(empty)';
    targets.push({ pos, type: node.type.name, label: node.attrs.label, text: `${name}: ${summary.slice(0, 70)}` });
  });
  return targets;
}

async function insertReference(editor: Editor) {
  const targets = referenceTargets(editor);
  const index = await chooseFrom('Refer to', targets.map(({ text, label }) => ({ text, hint: label })),
    'There is nothing to refer to yet. Add a heading, formula, theorem or float first.');
  if (index === null) return;
  const target = targets[index]!;
  let label = cleanLabel(target.label);
  if (!label) {
    const used = new Set(targets.map((other) => other.label));
    for (let n = 1; !label || used.has(label); n++) label = `${LABEL_PREFIX[target.type]}:${n}`;
  }
  editor.chain().focus()
    .command(({ tr }) => !!tr.setNodeAttribute(target.pos, 'label', label))
    .insertContent({ type: 'reference', attrs: { target: label } }).run();
}

export async function editBibliography(): Promise<void> {
  const { bibliography, bibliographyStyle } = state.settings;
  const values = await promptForm('Bibliography', BIBLIOGRAPHY_FIELDS, { bibliography, bibliographyStyle });
  if (values) updateSettings(values);
}

async function insertCitation(editor: Editor) {
  if (!bibKeys(state.settings.bibliography).length) await editBibliography();
  const keys = bibKeys(state.settings.bibliography);
  if (!keys.length) return;
  const index = await chooseFrom('Cite', keys.map((key) => ({ text: key })), '');
  if (index !== null) editor.chain().focus().insertContent({ type: 'citation', attrs: { key: keys[index] } }).run();
}

async function editLink(editor: Editor) {
  const values = await promptForm('Link', [{ key: 'href', label: 'Address (empty removes the link)', type: 'text', default: 'https://' }],
    { href: editor.getAttributes('link').href ?? 'https://' });
  if (!values) return;
  const typed = String(values.href).trim();
  const href = /^(https?:|mailto:|tel:)/i.test(typed) || !typed ? typed : typed.includes('@') ? `mailto:${typed}` : `https://${typed}`;
  const chain = editor.chain().focus().extendMarkRange('link');
  if (!href || href === 'https://') chain.unsetLink().run();
  else if (editor.state.selection.empty && !editor.isActive('link')) {
    chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
  } else chain.setLink({ href }).run();
}

/** The language a theorem or algorithm is named in. */
function nameLanguage(target: DocNode, ctx: Context): 'he' | 'en' {
  const dir = detectDirection(plainText(target).replace(/\$[^$]*\$/g, ''));
  return dir ? (dir === 'rtl' ? 'he' : 'en') : ctx.settings.lang;
}

export const references: Feature = {
  name: 'references',
  extensions: [
    Link.configure({ openOnClick: false }),
    inlineMarker('footnote', 'footnote', FOOTNOTE_FIELDS, ({ text }) => text),
    inlineMarker('reference', 'chip', REFERENCE_FIELDS, ({ target }) => `→ ${target || '?'}`),
    inlineMarker('citation', 'chip', CITATION_FIELDS, ({ key, supplement }) => `[${key || '?'}${supplement ? `, ${supplement}` : ''}]`),
    blockMarker('bibliography', 'Bibliography'),
    blockMarker('contents', 'Table of contents'),
  ],
  marks: {
    link: (body, { href }) => (/^(https?:|mailto:|tel:)/i.test(href ?? '') ? `#link(${str(href)})[${body}]` : body),
  },
  nodes: {
    // Footnotes are set at the foot of the page, in the document's direction rather than the paragraph's.
    footnote: (node, ctx) => `#footnote[${ctx.withDir(ctx.settings.lang === 'he' ? 'rtl' : 'ltr',
      () => ctx.directed(node.attrs?.text ?? '', () => ctx.rich(node.attrs?.text ?? '')))}]`,
    reference(node, ctx) {
      const label = cleanLabel(node.attrs?.target);
      const target = ctx.target(label);
      if (!target) {
        ctx.warn(`Nothing is labelled "${label}"`);
        return '#text(fill: red)[??]';
      }
      // Without a number to show, link to the target by name.
      if (target.type === 'heading' && !ctx.settings.headingNumbering) return `#link(<${label}>)[${ctx.rich(plainText(target))}]`;
      const env = target.type === 'environment' ? ENVIRONMENTS[target.attrs?.kind] : undefined;
      const unnumbered = target.attrs?.numbered === false || env?.numbered === false;
      if ((env || target.type === 'algorithm') && unnumbered) {
        const name = target.attrs?.title || env?.[nameLanguage(target, ctx)] || (nameLanguage(target, ctx) === 'he' ? 'אלגוריתם' : 'Algorithm');
        return `#link(<${label}>)[${ctx.rich(name)}]`;
      }
      return `#ref(<${label}>)`;
    },
    citation(node, ctx) {
      const { key = '', supplement } = node.attrs ?? {};
      if (!ctx.hasCitation(key)) {
        ctx.warn(`"${key}" is not in the bibliography`);
        return `#text(fill: red)[${ctx.rich(`[${key || '?'}]`)}]`;
      }
      return `#cite(label(${str(key)})${supplement ? `, supplement: [${ctx.rich(supplement)}]` : ''})`;
    },
    bibliography(_, ctx) {
      if (!bibKeys(ctx.settings.bibliography).length) {
        ctx.warn('The bibliography has no sources yet');
        return '';
      }
      return `#bibliography("refs.bib", style: ${str(ctx.settings.bibliographyStyle)})`;
    },
    contents: () => '#outline()',
  },
  config: {
    footnote: { title: 'Footnote', fields: FOOTNOTE_FIELDS },
    reference: { title: 'Reference', fields: REFERENCE_FIELDS },
    citation: { title: 'Citation', fields: CITATION_FIELDS },
    bibliography: { title: 'Bibliography', fields: [], actions: [{ label: 'Edit sources…', run: () => void editBibliography() }] },
  },
  insert: [
    { label: 'Link…', icon: '🔗', shortcut: 'Mod-k', run: (e) => void editLink(e) },
    { label: 'Footnote', icon: '¹', shortcut: 'Mod-Alt-f', run: async (e) => {
      const values = await promptForm('Footnote', FOOTNOTE_FIELDS, { text: '' });
      if (values?.text) e.chain().focus().insertContent({ type: 'footnote', attrs: values }).run();
    } },
    { label: 'Cross-reference…', icon: '→', shortcut: 'Mod-Shift-x', run: (e) => void insertReference(e) },
    { label: 'Citation…', icon: '[1]', run: (e) => void insertCitation(e) },
    { label: 'Bibliography', icon: '📚', run: async (e) => {
      if (!state.settings.bibliography) await editBibliography();
      e.chain().focus().insertContent({ type: 'bibliography' }).run();
    } },
    { label: 'Table of contents', icon: '☰', run: (e) => void e.chain().focus().insertContent({ type: 'contents' }).run() },
  ],
};
