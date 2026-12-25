// Shared by both sides: the app's identity, and everything they say to each other.
export const APP_NAME = 'Kern';
/** Extension of saved documents (a JSON file: settings + editor content). Also set in electron-builder.yml. */
export const FILE_EXT = '.krnm';
export const FORMAT_VERSION = 1;

/** Files referenced by the Typst source (images, refs.bib), base64 encoded. */
export type Assets = Record<string, string>;

export interface CompileRequest { source: string; assets: Assets }

export interface Diagnostic {
  message: string;
  severity: 'error' | 'warning';
  /** 0-based line in the generated source, when Typst knows it. */
  line: number | null;
}

export interface PageBox { y: number; width: number; height: number }

export interface CompileResponse {
  /** One SVG holding all pages stacked vertically, or null if compilation failed. */
  svg: string | null;
  pages: PageBox[];
  diagnostics: Diagnostic[];
}

export type ExportFormat = 'pdf' | 'svg' | 'typ';

export interface OpenedFile {
  /** null: a sample, to be saved under a new name. */
  path: string | null;
  name: string;
  /** Modification time on disk, to notice changes made elsewhere. */
  modified: number | null;
  content: string;
}

export interface SaveRequest {
  /** null: ask the user where. */
  path: string | null;
  suggestedName: string;
  content: string;
  /** The modification time the editor last saw. */
  expected: number | null;
  /** Overwrite even if the file changed on disk. */
  force?: boolean;
}

export type SaveResult =
  | { status: 'saved'; path: string; name: string; modified: number }
  | { status: 'cancelled' }
  | { status: 'conflict' };

/** What the backend offers the editor, as `window.desktop`. */
export interface Desktop {
  compile(request: CompileRequest): Promise<CompileResponse>;
  /** Asks where to save. Resolves with the file name, or null if cancelled. */
  exportDocument(request: CompileRequest, format: ExportFormat, suggestedName: string): Promise<string | null>;
  /** Asks which file, or opens a recent one. */
  open(recentPath?: string): Promise<OpenedFile | null>;
  openTour(): Promise<OpenedFile>;
  recent(): Promise<{ name: string; path: string }[]>;
  save(request: SaveRequest): Promise<SaveResult>;
  /** Keeps the window title, and the question asked on closing, up to date. */
  setState(state: { name: string | null; dirty: boolean }): void;
  /** Ready to receive files opened from outside, such as by double-clicking one. */
  ready(): void;
  onOpenFile(listener: (file: OpenedFile) => void): void;
  /** The window is closing and the user chose to save first. */
  onSaveAndClose(listener: () => void): void;
  close(): void;
}
