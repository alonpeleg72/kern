// The desktop app: the window, the dialogs, and the requests listed in Desktop (shared/app.ts).
import { BrowserWindow, Menu, app, dialog, ipcMain, net, protocol, shell } from 'electron';
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  APP_NAME, FILE_EXT, type CompileRequest, type CompileResponse, type ExportFormat, type OpenedFile, type SaveRequest, type SaveResult,
} from '../shared/app.ts';
import { CompileClient } from './compile-client.ts';
import { RecentFiles, changedOutside, documentName, readDocument, writeSafely } from './files.ts';

const DIST = resolve(import.meta.dirname, '..'); // this file runs from dist/backend
const ASSETS = app.isPackaged ? join(process.resourcesPath, 'assets') : resolve(DIST, '../assets');
const DEV_URL = app.isPackaged ? undefined : process.env.KERN_DEV_URL;
const PAGE = DEV_URL ?? 'app://kern/index.html';
const FILTERS = [{ name: `${APP_NAME} document`, extensions: [FILE_EXT.slice(1)] }];

let window: BrowserWindow | null = null;
let state: { name: string | null; dirty: boolean } = { name: null, dirty: false };
let pageReady = false;
let pendingFile = fileArgument(process.argv);
/** Files the user chose. The page cannot make us touch any other. */
const allowed = new Set<string>();
const compiler = new CompileClient(join(DIST, 'backend/compile-process.js'), ASSETS);
const recent = new RecentFiles(join(app.getPath('userData'), 'recent.json'));

/** The document in a command line, as when one is double-clicked. */
function fileArgument(argv: string[]): string | null {
  const path = argv.slice(1).find((argument) => argument.toLowerCase().endsWith(FILE_EXT));
  return path && existsSync(path) ? resolve(path) : null;
}

async function openPath(path: string): Promise<OpenedFile> {
  try {
    const file = await readDocument(path);
    allowed.add(path);
    await recent.add(path);
    return file;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    await recent.remove(path);
    throw new Error(`${path} no longer exists`);
  }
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

async function exportAs(request: CompileRequest, format: ExportFormat, suggestedName: string): Promise<string | null> {
  const content = format === 'typ' ? request.source : await compiler.run<Uint8Array>(format, request);
  const answer = await dialog.showSaveDialog(window!, {
    defaultPath: join(app.getPath('documents'), `${fileName(suggestedName)}.${format}`), filters: [{ name: format.toUpperCase(), extensions: [format] }],
  });
  if (answer.canceled || !answer.filePath) return null;
  await writeSafely(answer.filePath, content);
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

handle('compile', (request: CompileRequest) => compiler.run<CompileResponse>('compile', request));
handle('export', exportAs);
handle('save', save);
handle('recent', async () => (await recent.list()).map((path) => ({ name: documentName(path), path })));
handle('open-tour', async (): Promise<OpenedFile> => ({ ...await readDocument(join(ASSETS, `Tour${FILE_EXT}`)), path: null, modified: null }));
handle('open', async (recentPath?: string): Promise<OpenedFile | null> => {
  if (recentPath !== undefined) {
    if (!(await recent.list()).includes(recentPath)) throw new Error('This is not a recent file');
    return openPath(recentPath);
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(window!, { filters: FILTERS, properties: ['openFile'] });
  return canceled || !filePaths[0] ? null : openPath(filePaths[0]);
});
ipcMain.on('state', (_, next: typeof state) => {
  state = next;
  window?.setTitle(`${state.dirty ? '• ' : ''}${state.name ?? 'Untitled'} – ${APP_NAME}`);
});
ipcMain.on('ready', () => {
  pageReady = true;
  const path = pendingFile;
  pendingFile = null;
  if (path) void openFromOutside(path);
});
ipcMain.on('close', () => window?.close());

function createWindow() {
  window = new BrowserWindow({
    width: 1400, height: 900, minWidth: 700, minHeight: 480, show: false, title: APP_NAME, backgroundColor: '#f5f5f9',
    webPreferences: { preload: join(DIST, 'backend/preload.cjs'), sandbox: true, contextIsolation: true },
  });
  pageReady = false;
  state = { name: null, dirty: false };
  window.once('ready-to-show', () => { window?.maximize(); window?.show(); });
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
  void window.loadURL(PAGE);
}

async function askBeforeClosing() {
  const { response } = await dialog.showMessageBox(window!, {
    type: 'warning', message: `Save the changes to "${state.name ?? 'Untitled'}"?`, detail: 'Otherwise they will be lost.',
    buttons: ['Save', "Don't save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
  });
  if (response === 0) window?.webContents.send('save-and-close');
  if (response === 1) window?.destroy();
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
  // The editor has its own menus. macOS needs a system menu for copy and paste to work.
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  protocol.handle('app', (request) => {
    const root = join(DIST, 'frontend');
    const path = resolve(root, `.${decodeURIComponent(new URL(request.url).pathname)}`);
    return path.startsWith(root + sep) ? net.fetch(pathToFileURL(path).href) : new Response(null, { status: 404 });
  });
  createWindow();
}
