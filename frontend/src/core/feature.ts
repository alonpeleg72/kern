// The plugin contract. Everything the editor can do is a Feature (see ../features).
import type { AnyExtension, Attributes, Editor } from '@tiptap/core';
import type { Macros } from './macros.ts';
import type { DocumentSettings } from './settings.ts';

/** ProseMirror JSON. */
export interface DocNode {
  type: string;
  attrs?: Record<string, any>;
  content?: DocNode[];
  marks?: { type: string; attrs?: Record<string, any> }[];
  text?: string;
}

export type Direction = 'ltr' | 'rtl';

/** What a Typst rule can use while generating. */
export interface Context {
  settings: DocumentSettings;
  /** The user's own LaTeX commands. */
  macros: Macros;
  /** Text direction at this point of the document. */
  dir: Direction;
  /** And its language, such as "en". */
  lang: string;
  /** Inside a box, a quote, a list... rather than on the page itself. */
  nested: boolean;
  inline(nodes?: DocNode[]): string;
  blocks(nodes?: DocNode[]): string;
  withDir<T>(dir: Direction, run: () => T): T;
  /** Writes a block in the direction and language of its own text, if that differs from the surroundings. */
  directed(text: string, write: () => string): string;
  /** Plain text in which $...$ is LaTeX math (titles, footnotes, algorithm lines). */
  rich(text: string): string;
  /** ` <label>` if the node carries a usable label, else an empty string. */
  label(node: DocNode): string;
  /** The node a reference points to. */
  target(label: string): DocNode | undefined;
  isReferenced(node: DocNode): boolean;
  hasCitation(key: string): boolean;
  /** Registers a data: URL and returns the file name to use in Typst. */
  asset(dataUrl: string): string | null;
  /** Registers an SVG and returns its file name. */
  svg(source: string): string;
  /** Typesets LaTeX with TeX. Null while that is being done; sizes in points. */
  picture(latex: string): { file: string; width: number; height: number; depth: number } | { error: string } | null;
  /** Adds a line such as an #import to the top of the file, once. */
  need(line: string): void;
  warn(message: string): void;
}

export type NodeRule = (node: DocNode, ctx: Context) => string;
export type MarkRule = (body: string, attrs: Record<string, any>, ctx: Context) => string;

/** One configurable option. Generates both the node attribute and its form control. */
export interface Field {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'color' | 'select' | 'toggle';
  default: string | number | boolean;
  options?: readonly (readonly [value: string, label: string])[];
  min?: number;
  max?: number;
  step?: number;
}

export interface Action {
  label: string;
  /** Short text or an inline SVG. */
  icon?: string;
  /** In TipTap syntax, e.g. "Mod-Shift-m". Registered automatically. */
  shortcut?: string;
  run(editor: Editor): void;
  isActive?(editor: Editor): boolean;
}

export interface Feature {
  name: string;
  extensions?: AnyExtension[];
  /** How each node type is written in Typst. */
  nodes?: Record<string, NodeRule>;
  /** How each mark is written in Typst. */
  marks?: Record<string, MarkRule>;
  /** Nodes with options: shown in the options bar while the cursor is inside. */
  config?: Record<string, { title: string; fields: readonly Field[]; actions?: Action[] }>;
  /** Buttons on the formatting toolbar. */
  toolbar?: Action[];
  /** Entries of the Insert menu. */
  insert?: Action[];
  /** In no menu: used by shortcut, or found by name with Ctrl+Shift+P. */
  commands?: Action[];
}

/** Node attributes for a list of fields, stored as data-* so copy/paste keeps them. */
export function fieldAttributes(fields: readonly Field[]): Attributes {
  return Object.fromEntries(fields.map(({ key, default: value }) => [key, jsonAttribute(key, value)]));
}

export function jsonAttribute(key: string, value: unknown): Attributes[string] {
  const name = `data-${key.toLowerCase()}`;
  return {
    default: value,
    parseHTML: (element: HTMLElement) => {
      try { return JSON.parse(element.getAttribute(name) ?? 'null') ?? value; } catch { return value; }
    },
    renderHTML: (attrs: Record<string, unknown>) => ({ [name]: JSON.stringify(attrs[key]) }),
  };
}

export const LABEL_FIELD: Field = { key: 'label', label: 'Label', type: 'text', default: '' };
