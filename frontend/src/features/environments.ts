// Theorem-like environments. To add one, add a line to ENVIRONMENTS.
import { Node, mergeAttributes } from '@tiptap/core';
import { LABEL_FIELD, fieldAttributes, type Feature, type Field } from '../core/feature.ts';
import { nameOf } from '../core/languages.ts';
import { args, color, plainText, str } from '../core/typst.ts';

interface Environment { en: string; he: string; accent?: string; italic?: boolean; numbered?: boolean; qed?: boolean }

export const ENVIRONMENTS: Record<string, Environment> = {
  theorem: { en: 'Theorem', he: 'משפט', accent: '#1c7ed6', italic: true },
  lemma: { en: 'Lemma', he: 'למה', accent: '#1098ad', italic: true },
  proposition: { en: 'Proposition', he: 'טענה', accent: '#0ca678', italic: true },
  corollary: { en: 'Corollary', he: 'מסקנה', accent: '#37b24d', italic: true },
  definition: { en: 'Definition', he: 'הגדרה', accent: '#c2255c' },
  example: { en: 'Example', he: 'דוגמה', accent: '#f08c00' },
  exercise: { en: 'Exercise', he: 'תרגיל', accent: '#e8590c' },
  solution: { en: 'Solution', he: 'פתרון', numbered: false },
  remark: { en: 'Remark', he: 'הערה', numbered: false },
  proof: { en: 'Proof', he: 'הוכחה', numbered: false, qed: true },
  claim: { en: 'Claim', he: 'טענה', accent: '#0ca678', italic: true },
  property: { en: 'Property', he: 'תכונה', accent: '#1098ad', italic: true },
  question: { en: 'Question', he: 'שאלה', accent: '#e8590c' },
  problem: { en: 'Problem', he: 'בעיה', accent: '#f08c00' },
  notation: { en: 'Notation', he: 'סימון', numbered: false },
};
const fallback = ENVIRONMENTS.theorem!;

const FIELDS: Field[] = [
  { key: 'kind', label: 'Kind', type: 'select', default: 'theorem', options: Object.entries(ENVIRONMENTS).map(([key, { en, he }]) => [key, `${en} · ${he}`]) },
  { key: 'title', label: 'Name', type: 'text', default: '' },
  { key: 'numbered', label: 'Numbered', type: 'toggle', default: true },
  { key: 'accent', label: 'Colour (empty: default)', type: 'color', default: '' },
  { key: 'plain', label: 'Plain, no frame', type: 'toggle', default: false },
  LABEL_FIELD,
];

const EnvironmentNode = Node.create({
  name: 'environment', group: 'block', content: 'block+', defining: true,
  addAttributes: () => fieldAttributes(FIELDS),
  parseHTML: () => [{ tag: 'div[data-type="environment"]' }],
  renderHTML({ node, HTMLAttributes }) {
    const { kind, title, numbered, accent, plain } = node.attrs;
    const env = ENVIRONMENTS[kind] ?? fallback;
    return ['div', mergeAttributes(HTMLAttributes, {
      'data-type': 'environment', 'data-name': env.en, // in its language: see text.ts
      'data-suffix': title ? ` (${title})` : '',
      class: `environment${numbered && env.numbered !== false ? ' numbered' : ''}${env.italic ? ' italic' : ''}${plain || !(accent || env.accent) ? ' plain' : ''}`,
      style: `--accent:${accent || env.accent || 'transparent'}`,
    }), 0];
  },
});

export const environments: Feature = {
  name: 'environments',
  extensions: [EnvironmentNode],
  nodes: {
    environment(node, ctx) {
      const { kind, title, numbered, accent, plain } = node.attrs ?? {};
      const env = ENVIRONMENTS[kind] ?? fallback;
      // An English theorem is a "Theorem" also in a Hebrew document, and the other way round.
      return ctx.directed(plainText(node), () => `#environment(${[
        str(ctx.settings.separateEnvCounters ? `env-${kind}` : 'env'),
        `[${nameOf(kind in ENVIRONMENTS ? kind : 'theorem', ctx.lang)}]`,
        args({
          title: title ? `[${ctx.rich(title)}]` : undefined,
          numbered: numbered && env.numbered !== false ? undefined : 'false',
          accent: plain || !(accent || env.accent) ? undefined : color(accent || env.accent),
          italic: env.italic ? 'true' : undefined,
          qed: env.qed ? 'true' : undefined,
        }),
      ].filter(Boolean).join(', ')})[\n${ctx.blocks(node.content)}\n]${ctx.label(node)}`);
    },
  },
  config: { environment: { title: 'Environment', fields: FIELDS } },
  insert: Object.entries(ENVIRONMENTS).map(([kind, env], i) => ({
    label: `${env.en} · ${env.he}`, icon: env.qed ? '∎' : '§',
    // Alt+1 ... Alt+0, in the order above.
    shortcut: i < 10 ? `Alt-${(i + 1) % 10}` : undefined,
    run: (editor) => void editor.chain().focus().wrapIn('environment', { kind }).run(),
  })),
};
