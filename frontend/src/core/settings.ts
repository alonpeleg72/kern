// Document-wide settings. The Document dialog is generated from SETTING_FIELDS.
import { LANGUAGES } from './languages.ts';
import type { Assets } from '../../../shared/app.ts';
import type { Field } from './feature.ts';

const NUMBERINGS = [['', 'None'], ['1.1', '1.1'], ['1.', '1.'], ['I.1', 'I.1'], ['A.1', 'A.1'], ['א.1', 'א.1']] as const;
/** How a theorem or proof that was given a name shows it. */
export const NAME_STYLES = [['parens', 'Proof (Name)'], ['dash', 'Proof – Name'], ['only', 'Only the name']] as const;
const LATIN_FONTS = ['New Computer Modern', 'Libertinus Serif', 'Times New Roman', 'Cambria', 'Georgia', 'Arial', 'Calibri', 'Verdana'];
/** Shipped in assets/fonts, with italics, so that they look the same on every computer. */
const HEBREW_FONTS = ['David Libre', 'Frank Ruhl Libre', 'Miriam Libre', 'Heebo'];
export const FONTS = [...new Set([...LATIN_FONTS, ...HEBREW_FONTS, 'Courier New', 'Consolas'])];
const pairs = (names: string[]) => names.map((name) => [name, name] as const);

export const SETTING_FIELDS = {
  Document: [
    { key: 'title', label: 'Title', type: 'text', default: '' },
    { key: 'author', label: 'Author', type: 'text', default: '' },
    { key: 'date', label: 'Date', type: 'text', default: '' },
    { key: 'lang', label: 'Main language', type: 'select', default: 'auto', options: [['auto', 'Automatic, from the text'], ...Object.entries(LANGUAGES).map(([code, { name }]) => [code, name] as const)] },
  ],
  Page: [
    { key: 'paper', label: 'Paper', type: 'select', default: 'a4', options: [['a4', 'A4'], ['a5', 'A5'], ['us-letter', 'US Letter']] },
    { key: 'margin', label: 'Margins (cm)', type: 'number', default: 2.5, min: 0, max: 8, step: 0.25 },
    { key: 'columns', label: 'Columns', type: 'number', default: 1, min: 1, max: 4 },
    { key: 'pageFill', label: 'Page background', type: 'color', default: '' },
  ],
  Text: [
    { key: 'font', label: 'Latin font', type: 'select', default: 'New Computer Modern', options: pairs(LATIN_FONTS) },
    { key: 'hebrewFont', label: 'Hebrew font', type: 'select', default: 'David Libre', options: pairs(HEBREW_FONTS) },
    { key: 'fontSize', label: 'Font size (pt)', type: 'number', default: 12, min: 5, max: 48, step: 0.5 },
    { key: 'justify', label: 'Justify text', type: 'toggle', default: false },
  ],
  Spacing: [
    { key: 'lineSpacing', label: 'Line spacing', type: 'number', default: 1, min: 0.7, max: 4, step: 0.05 },
    { key: 'paragraphSpacing', label: 'Between paragraphs (em)', type: 'number', default: 1.2, min: 0, max: 6, step: 0.1 },
    { key: 'firstLineIndent', label: 'First line indent (em)', type: 'number', default: 0, min: 0, max: 6, step: 0.5 },
  ],
  Numbering: [
    { key: 'headingNumbering', label: 'Sections', type: 'select', default: '1.1', options: NUMBERINGS },
    { key: 'numberEquations', label: 'Number every display equation', type: 'toggle', default: false },
    { key: 'separateEnvCounters', label: 'Count theorems, lemmas… separately', type: 'toggle', default: false },
    { key: 'nameAs', label: 'Theorem, proof… with a name', type: 'select', default: 'parens', options: NAME_STYLES },
    { key: 'pageNumbers', label: 'Page numbers', type: 'select', default: '1', options: [['', 'None'], ['1', '1'], ['1 / 1', '1 / 5'], ['i', 'i']] },
  ],
  'LaTeX preamble': [
    { key: 'latexPreamble', label: 'Of this document', type: 'textarea', default: '' },
  ],
} as const satisfies Record<string, readonly Field[]>;

export interface Settings {
  title: string; author: string; date: string; /** 'auto' or one of LANGUAGES. */ lang: string;
  paper: string; margin: number; columns: number; pageFill: string;
  font: string; hebrewFont: string; fontSize: number; justify: boolean;
  lineSpacing: number; paragraphSpacing: number; firstLineIndent: number;
  headingNumbering: string; numberEquations: boolean; separateEnvCounters: boolean; /** One of NAME_STYLES. */ nameAs: string; pageNumbers: string;
  latexPreamble: string;
  /** BibTeX, edited in its own dialog. */
  bibliography: string; bibliographyStyle: string;
  /** Files that Typst code in the document uses, by path; base64. */
  files: Assets;
}

/** Settings with the language decided. */
export type DocumentSettings = Settings;

export function defaultSettings(): Settings {
  const fields: Field[] = Object.values(SETTING_FIELDS).flat();
  return {
    ...Object.fromEntries(fields.map((field) => [field.key, field.default])),
    bibliography: '', bibliographyStyle: 'ieee', files: {},
  } as unknown as Settings;
}

const PAPER_WIDTH: Record<string, number> = { a4: 595.28, a5: 419.53, 'us-letter': 612 };
const COLUMN_GAP = 0.04;

/** Width of a line of text, in points. */
export function textWidth({ paper, margin, columns }: Pick<Settings, 'paper' | 'margin' | 'columns'>): number {
  const page = (PAPER_WIDTH[paper] ?? 595.28) - 2 * margin * 28.3465;
  const count = Math.max(1, Math.round(columns));
  return Math.max(50, Math.round(page * (1 - COLUMN_GAP * (count - 1)) / count));
}
