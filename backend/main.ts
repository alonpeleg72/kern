// The desktop app: the window, the dialogs, and the requests listed in Desktop (shared/app.ts).
import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, net, protocol, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  APP_NAME, FILE_EXT, type CompileRequest, type PagesResponse, type Defaults, type DocumentLatex, type ExportFormat, type LatexPicture, type LatexRequest, type OpenedFile, type RecoveryFile, type SaveRequest, type SaveResult,
} from '../shared/app.ts';
import { CompileClient, CompilePool } from './compile-client.ts';
import { PictureCache } from './picture-cache.ts';
import { hasInstalledTex, mayNeedFullTex, renderInstalled } from './latex/installed.ts';
import { collectLyxFiles, readLyxText } from './lyx-documents.ts';
import { collectAssets, exportTypst } from './typst-files.ts';
import { Recovery, isRecoveryFile } from './recovery.ts';
import { RecentFiles, changedOutside, documentName, readDocument, writeSafely } from './files.ts';

const DIST = resolve(import.meta.dirname, '..'); // this file runs from dist/backend
const ASSETS = app.isPackaged ? join(process.resourcesPath, 'assets') : resolve(DIST, '../assets');
const DEV_URL = app.isPackaged ? undefined : process.env.KERN_DEV_URL;
const PAGE = DEV_URL ?? 'app://kern/index.html';
const FILTERS = [{ name: `${APP_NAME} document`, extensions: [FILE_EXT.slice(1)] }];
const OPEN_FILTERS = [{ name: 'Documents', extensions: [FILE_EXT.slice(1), 'lyx', 'typ'] }, ...FILTERS, { name: 'LyX document', extensions: ['lyx'] }, { name: 'Typst source', extensions: ['typ'] }];

let window: BrowserWindow | null = null;
let state: { name: string | null; dirty: boolean } = { name: null, dirty: false };
let pageReady = false;
let pendingFile = fileArgument(process.argv);
/** Files the user chose. The page cannot make us touch any other. */
const allowed = new Set<string>();
const compiler = new CompileClient(join(DIST, 'backend/compile-process.js'), ASSETS);
/** TeX draws one picture at a time, and a document may have many. */
const tex = new CompilePool(join(DIST, 'backend/compile-process.js'), ASSETS, Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3))));
const pictures = new PictureCache(join(app.getPath('userData'), 'pictures'), app.getVersion());
void pictures.tidy().catch(() => {});
const recent = new RecentFiles(join(app.getPath('userData'), 'recent.json'));
const recovery = new Recovery(join(app.getPath('userData'), 'recovery.json'), () => join(app.getPath('documents'), `${APP_NAME} recovery`), (path) => shell.trashItem(path));
/** Recovery files the page was told about. It cannot open or discard others. */
const offered = new Set<string>();
const offer = (files: RecoveryFile[]) => { files.forEach(({ file }) => offered.add(file)); return files; };

/** The document in a command line, as when one is double-clicked. */
function fileArgument(argv: string[]): string | null {
  const path = argv.slice(1).find((argument) => argument.toLowerCase().endsWith(FILE_EXT));
  return path && existsSync(path) ? resolve(path) : null;
}

async function openPath(path: string): Promise<OpenedFile> {
  try {
    if (isRecoveryFile(path)) return await openRecovery(path);
    // A LyX or Typst file is turned into a new document; the original is left alone.
    if (/\.lyx$/i.test(path)) {
      const content = await readLyxText(path);
      const toSvg = (pdf: string) => compiler.run<Uint8Array>('svg', { source: '#set page(width: auto, height: auto, margin: 0pt)\n#image("picture.pdf")', assets: { 'picture.pdf': pdf } });
      return { content, path: null, modified: null, name: documentName(path).replace(/\.lyx$/i, ''), assets: await collectLyxFiles(path, content, toSvg) };
    }
    const file = await readDocument(path);
    if (/\.typ$/i.test(path)) return { ...file, path: null, modified: null, name: file.name.replace(/\.typ$/i, ''), assets: await collectAssets(path, file.content) };
    allowed.add(path);
    await recent.add(path);
    return { ...file, recoveries: offer(await recovery.leftFor(path, file.content)) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    await recent.remove(path);
    throw new Error(`${path} no longer exists`);
  }
}

/** Unsaved work, as changes to the document it belongs to. */
async function openRecovery(path: string): Promise<OpenedFile> {
  const original = await recovery.originalOf(path);
  if (original) allowed.add(original);
  offered.add(path);
  return {
    ...original ? { ...await readDocument(original) } : { path: null, name: documentName(path).replace(/\.recovery( \d+)?$/, ''), modified: null },
    content: (await readDocument(path)).content, recoveredFrom: path,
  };
}

/** Shows a file that came from outside the page. */
async function openFromOutside(path: string) {
  if (!window || !pageReady) { pendingFile = path; return; }
  if (window.isMinimized()) window.restore();
  window.focus();
  try {
    window.webContents.send('open-file', await openPath(path));
  } catch (error) {
    dialog.showErrorBox(APP_NAME, (error as Error).message);
  }
}

async function save({ path, suggestedName, content, expected, force }: SaveRequest): Promise<SaveResult> {
  let target = path;
  if (target === null) {
    const answer = await dialog.showSaveDialog(window!, { defaultPath: join(app.getPath('documents'), fileName(suggestedName) + FILE_EXT), filters: FILTERS });
    if (answer.canceled || !answer.filePath) return { status: 'cancelled' };
    target = answer.filePath; // the dialog has asked about replacing an existing file
    allowed.add(target);
  } else {
    if (!allowed.has(target)) throw new Error('This file was not opened in the app');
    if (!force && await changedOutside(target, expected)) return { status: 'conflict' };
  }
  const modified = await writeSafely(target, content);
  await recent.add(target);
  return { status: 'saved', path: target, name: documentName(target), modified };
}

/** Whether a document may use the TeX installed on this computer. Asked for each one, when it first needs it, and again when it is opened again. */
const mayUseTex = new Map<string, Promise<boolean>>();
function mayUseInstalledTex({ id, name }: DocumentLatex['document']): Promise<boolean> {
  if (!hasInstalledTex()) return Promise.resolve(false);
  let answer = mayUseTex.get(id);
  if (!answer) {
    mayUseTex.set(id, answer = dialog.showMessageBox(window!, {
      type: 'question', message: `Let "${(name ?? 'Untitled').slice(0, 80)}" use the LaTeX installed on this computer?`,
      detail: `It has LaTeX that ${APP_NAME}'s built-in version cannot typeset. MiKTeX or TeX Live on this computer may be able to.\n\nLaTeX code is a program: allow this only if you trust where the document comes from. Without it, everything else is still shown. ${APP_NAME} asks again the next time the document is opened.`,
      buttons: ['Use it', 'Not now'], defaultId: 1, cancelId: 1, noLink: true,
    }).then(({ response }) => response === 0, () => false));
  }
  return answer;
}

const latex = ({ document, preamble, body, width }: DocumentLatex): Promise<LatexPicture> => pictures.get({ preamble, body, width }, () => drawLatex({ preamble, body, width }, document));

async function drawLatex(request: LatexRequest, document: DocumentLatex['document']): Promise<LatexPicture> {
  try {
    return await tex.run<LatexPicture>('latex', request);
  } catch (error) {
    const { message } = error as Error;
    if (!mayNeedFullTex(message)) throw error;
    if (await mayUseInstalledTex(document)) return renderInstalled(request, join(ASSETS, 'fonts'));
    if (!hasInstalledTex() && /\.(sty|cls|tex)' not found/.test(message)) throw new Error(`${message} It is not built into ${APP_NAME}; installing MiKTeX or TeX Live makes it available.`);
    throw error;
  }
}

async function exportAs(request: CompileRequest, format: ExportFormat, suggestedName: string): Promise<string | null> {
  const content = format === 'typ' ? null : await compiler.run<Uint8Array>(format, request);
  const answer = await dialog.showSaveDialog(window!, {
    defaultPath: join(app.getPath('documents'), `${fileName(suggestedName)}.${format}`), filters: [{ name: format.toUpperCase(), extensions: [format] }],
  });
  if (answer.canceled || !answer.filePath) return null;
  if (format === 'typ') await exportTypst(answer.filePath, request, join(ASSETS, 'fonts'));
  else await writeSafely(answer.filePath, content!);
  return answer.filePath;
}

const fileName = (name: string) => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim() || 'Untitled';

/** Answers a request of the page, and of nobody else. */
function handle<A extends unknown[], R>(channel: string, run: (...args: A) => R | Promise<R>) {
  ipcMain.handle(channel, (event, ...args) => {
    if (event.senderFrame !== window?.webContents.mainFrame) throw new Error('Unknown sender');
    return run(...(args as A));
  });
}

handle('compile', (request: CompileRequest) => compiler.run<PagesResponse>('compile', request));
handle('latex', latex);
handle('export', exportAs);
handle('save', save);
handle('recent', async () => (await recent.list()).map((path) => ({ name: documentName(path), path })));
handle('open-tour', async (): Promise<OpenedFile> => ({ ...await readDocument(join(ASSETS, `Tour${FILE_EXT}`)), path: null, modified: null }));
handle('open', async (recentPath?: string): Promise<OpenedFile | null> => {
  if (recentPath !== undefined) {
    if (!(await recent.list()).includes(recentPath)) throw new Error('This is not a recent file');
    return openPath(recentPath);
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(window!, { filters: OPEN_FILTERS, properties: ['openFile'] });
  return canceled || !filePaths[0] ? null : openPath(filePaths[0]);
});
handle('autosave', (path: string | null, content: string) => {
  if (path !== null && !allowed.has(path)) throw new Error('This file was not opened in the app');
  return recovery.write(path, content);
});
handle('finish-recovery', (outcome: 'saved' | 'discarded', next?: string) => recovery.finish(outcome, next && offered.has(next) ? next : null));
handle('recoveries', async () => offer(await recovery.left()));
handle('open-recovery', (file: string) => {
  if (!offered.has(file)) throw new Error('This is not a recovery file');
  return openRecovery(file);
});
handle('discard-recoveries', (files: string[]) => recovery.discard(files.filter((file) => offered.has(file))));
const defaultsFile = join(app.getPath('userData'), 'defaults.json');
handle('defaults', async (): Promise<Defaults> => {
  const saved = existsSync(defaultsFile) ? JSON.parse(await readFile(defaultsFile, 'utf8')) as Partial<Defaults> : {};
  return { id: randomUUID(), preamble: '', files: [], settings: {}, ...saved };
});
handle('set-defaults', async ({ id, preamble, files, settings }: Defaults) => void await writeSafely(defaultsFile, JSON.stringify({ id, preamble, files, settings }, null, 1)));
handle('show-recovery', () => {
  if (!recovery.current) return false;
  shell.showItemInFolder(recovery.current);
  return true;
});
ipcMain.on('state', (_, next: typeof state) => {
  state = next;
  window?.setTitle(`${state.dirty ? '• ' : ''}${state.name ?? 'Untitled'} – ${APP_NAME}`);
});
nativeTheme.themeSource = 'dark'; // until the page says otherwise
ipcMain.on('theme', (_, theme: unknown) => { nativeTheme.themeSource = theme === 'light' ? 'light' : 'dark'; });
ipcMain.on('ready', () => {
  pageReady = true;
  const path = pendingFile;
  pendingFile = null;
  if (path) void openFromOutside(path);
  else void recovery.left().then((files) => { if (files.length) window?.webContents.send('offer-recovery'); });
});
ipcMain.on('close', () => window?.close());

function createWindow() {
  window = new BrowserWindow({
    width: 1400, height: 900, minWidth: 700, minHeight: 480, show: false, title: APP_NAME,
    ...app.isPackaged ? {} : { icon: resolve(DIST, '../build/icon.png') }, // the installed app has it built in
    backgroundColor: '#181a20',
    webPreferences: { preload: join(DIST, 'backend/preload.cjs'), sandbox: true, contextIsolation: true },
  });
  pageReady = false;
  state = { name: null, dirty: false };
  window.once('ready-to-show', () => {
    // Tests must not take the keyboard from whoever is at the computer.
    if (process.env.KERN_IN_BACKGROUND) { window?.showInactive(); return; }
    window?.maximize();
    window?.show();
  });
  window.on('page-title-updated', (event) => event.preventDefault());
  window.on('closed', () => { window = null; });
  window.on('close', (event) => {
    if (!state.dirty) return;
    event.preventDefault();
    void askBeforeClosing();
  });
  // Web links open in the browser; the window itself never leaves the editor.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  // If the editor itself crashes, start it again; it then offers the recovery file.
  let lastCrash = 0;
  window.webContents.on('render-process-gone', (_, { reason }) => {
    if (reason === 'clean-exit' || !window) return;
    pageReady = false;
    state = { name: null, dirty: false };
    recovery.current = null;
    if (Date.now() - lastCrash < 10_000) {
      dialog.showErrorBox(APP_NAME, `${APP_NAME} stopped working (${reason}). Unsaved work is in its recovery file, and is offered at the next start.`);
      window.destroy();
      return;
    }
    lastCrash = Date.now();
    window.webContents.reload();
  });
  void window.loadURL(PAGE);
}

async function askBeforeClosing() {
  const { response } = await dialog.showMessageBox(window!, {
    type: 'warning', message: `Save the changes to "${state.name ?? 'Untitled'}"?`, detail: 'If you do not, their recovery copy goes to the recycle bin.',
    buttons: ['Save', "Don't save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
  });
  if (response === 0) window?.webContents.send('save-and-close');
  if (response === 1) {
    await recovery.finish('discarded').catch(() => {});
    window?.destroy();
  }
}

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_, argv) => {
    const path = fileArgument(argv);
    if (path) void openFromOutside(path);
    else if (window) { if (window.isMinimized()) window.restore(); window.focus(); }
  });
  app.on('open-file', (event, path) => { event.preventDefault(); void openFromOutside(path); }); // macOS
  app.on('window-all-closed', () => app.quit());

  // Not a top-level await: Electron only becomes ready once this file has finished loading.
  void app.whenReady().then(start);
}

function start() {
  // The editor has its own menus. macOS needs a system menu for copy and paste to work; the usual one
  // would also take Cmd+M (a formula here) and Cmd+R (which reloads the page).
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null);
  protocol.handle('app', (request) => {
    const root = join(DIST, 'frontend');
    const path = resolve(root, `.${decodeURIComponent(new URL(request.url).pathname)}`);
    return path.startsWith(root + sep) ? net.fetch(pathToFileURL(path).href) : new Response(null, { status: 404 });
  });
  createWindow();
}
