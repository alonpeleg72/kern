// Shared by both sides: the app's identity, and everything they say to each other.
export const APP_NAME = 'Kern';
/** Extension of saved documents (a JSON file: settings + editor content). Also set in electron-builder.yml. */
export const FILE_EXT = '.krnm';
export const FORMAT_VERSION = 1;

/** Files referenced by the Typst source (images, refs.bib), base64 encoded, by their path. */
export type Assets = Record<string, string>;

export interface CompileRequest {
  source: string;
  assets: Assets;
  /** Ids of the pages the window has, which need not be sent again. */
  have?: string[];
}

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

/** A typeset page. The same id means that it looks the same. */
export interface Page { id: string; width: number; height: number; /** Left out if the window has it. */ svg?: string }
export interface PagesResponse { /** Null if compilation failed. */ pages: Page[] | null; diagnostics: Diagnostic[] }

export interface LatexRequest {
  /** \usepackage lines and macros. */
  preamble: string;
  /** A formula, a picture, text, or a whole LaTeX document. */
  body: string;
  /** Width of the page's text in points, for code that is more than one picture. */
  width: number;
}

/** With the document it is in: each one is allowed the TeX of this computer by itself. The id is a new one each time a document is opened. */
export interface DocumentLatex extends LatexRequest { document: { id: string; name: string | null } }

/** Typeset LaTeX. Sizes in points; `depth` is the part below the baseline, `height` the part above. */
export interface LatexPicture { type: 'svg' | 'pdf'; data: string; width: number; height: number; depth: number }

export type ExportFormat = 'pdf' | 'svg' | 'typ';

export interface OpenedFile {
  /** null: a sample, to be saved under a new name. */
  path: string | null;
  name: string;
  /** Present for a Typst or LyX file: the files it uses. */
  assets?: Assets;
  /** Modification time on disk, to notice changes made elsewhere. */
  modified: number | null;
  content: string;
  /** Unsaved work found for this document. */
  recoveries?: RecoveryFile[];
  /** Set if this is unsaved work: the recovery file it was read from. */
  recoveredFrom?: string;
}

/** A copy of a document with changes that were never saved. Times are in milliseconds. */
export interface RecoveryFile { file: string; name: string; modified: number; /** When the document itself was last saved, if ever. */ savedAt: number | null }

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

/** The user's own choices for all documents. */
export interface Defaults {
  /** Tells this user's preamble from other people's, in documents that carry a copy. */
  id: string;
  /** LaTeX used in every document. */
  preamble: string;
  /** Files made for LyX that the user added: shortcuts and macros. Later ones count over earlier ones. */
  files: { name: string; text: string }[];
  /** Settings new documents start with. */
  settings: Record<string, unknown>;
}

/** What the backend offers the editor, as `window.desktop`. */
export interface Desktop {
  compile(request: CompileRequest): Promise<PagesResponse>;
  latex(request: DocumentLatex): Promise<LatexPicture>;
  /** Asks where to save. Resolves with the file name, or null if cancelled. */
  exportDocument(request: CompileRequest, format: ExportFormat, suggestedName: string): Promise<string | null>;
  /** Asks which file, or opens a recent one. */
  open(recentPath?: string): Promise<OpenedFile | null>;
  openTour(): Promise<OpenedFile>;
  recent(): Promise<{ name: string; path: string }[]>;
  save(request: SaveRequest): Promise<SaveResult>;
  /** Keeps a copy of unsaved work next to the document. Resolves with where. */
  autosave(path: string | null, content: string): Promise<string>;
  /** The open document was saved or replaced, so its recovery file is done with. `next`: the recovery file now open. */
  finishRecovery(outcome: 'saved' | 'discarded', next?: string): Promise<void>;
  /** Unsaved work left by a crash. */
  recoveries(): Promise<RecoveryFile[]>;
  openRecovery(file: string): Promise<OpenedFile>;
  /** Moves recovery files to the recycle bin. */
  discardRecoveries(files: string[]): Promise<void>;
  /** Shows the recovery file of the open document in its folder. Resolves with false if there is none. */
  showRecovery(): Promise<boolean>;
  /** The app was started without a document, and there is unsaved work. */
  onOfferRecovery(listener: () => void): void;
  defaults(): Promise<Defaults>;
  setDefaults(defaults: Defaults): Promise<void>;
  /** Colours of the title bar and the system's dialogs. */
  setTheme(theme: 'dark' | 'light'): void;
  /** Keeps the window title, and the question asked on closing, up to date. */
  setState(state: { name: string | null; dirty: boolean }): void;
  /** Ready to receive files opened from outside, such as by double-clicking one. */
  ready(): void;
  onOpenFile(listener: (file: OpenedFile) => void): void;
  /** The window is closing and the user chose to save first. */
  onSaveAndClose(listener: () => void): void;
  close(): void;
}
