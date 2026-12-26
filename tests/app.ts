// Starts the real app for app.e2e.ts and recovery.e2e.ts, away from the user's own files and from the internet.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import electronPath from 'electron';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const packaged = process.argv[2];
// Below a node_modules folder the app would find there what is missing in itself, and work only here.
for (let dir = packaged && dirname(resolve(packaged)); dir && dir !== dirname(dir); dir = dirname(dir)) {
  if (existsSync(join(dir, 'node_modules'))) throw new Error(`Copy the packaged app out of ${dir} before testing it`);
}
export const folder = mkdtempSync(join(tmpdir(), 'kern-app-'));
const args = [`--user-data-dir=${join(folder, 'profile')}`, '--proxy-server=127.0.0.1:9'];
// A dead proxy for everything, so that anything needing the internet fails.
const env = { ...process.env, KERN_IN_BACKGROUND: '1', HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9' } as Record<string, string>;

/** The key that goes to the end of the document. */
export const END = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End';

/** Of the app itself: app.process() may be a shell around it. */
const pids = new Map<ElectronApplication, number>();

export const launch = async (...more: string[]): Promise<[ElectronApplication, Page, string[]]> => {
  const app = await _electron.launch({ executablePath: packaged ?? electronPath as unknown as string, args: [...(packaged ? [] : ['.']), ...args, ...more], env, timeout: 15_000 });
  // Keep the user's own Documents folder and recycle bin out of this.
  await app.evaluate(({ app: electron, shell }, { documents, bin }) => {
    const { mkdirSync, renameSync } = process.getBuiltinModule('node:fs');
    electron.setPath('documents', documents);
    shell.trashItem = async (path) => { mkdirSync(bin, { recursive: true }); renameSync(path, `${bin}/${Date.now()}-${path.split(/[\\/]/).at(-1)}`); };
  }, { documents: join(folder, 'documents'), bin: join(folder, 'bin') });
  pids.set(app, await app.evaluate(() => process.pid));
  await answerDialogs(app, { box: 1 }); // whether to use the LaTeX of this computer: not now
  const page = await app.firstWindow();
  page.setDefaultTimeout(8_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.waitForSelector('.page');
  return [app, page, errors];
};
export const answerDialogs = (app: ElectronApplication, answers: { save?: string; open?: string; box?: number }) => app.evaluate(({ dialog }, { save, open, box }) => {
  if (save) dialog.showSaveDialog = (async () => ({ canceled: false, filePath: save })) as never;
  if (open) dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [open] })) as never;
  if (box !== undefined) dialog.showMessageBox = (async () => ({ response: box, checkboxChecked: false })) as never;
}, answers);
export const menu = async (page: Page, name: string, item: string) => {
  await page.locator('.menu summary', { hasText: name }).click();
  await page.locator('.menu[open] button', { hasText: item }).first().click();
};
export const status = (page: Page, text: RegExp) => page.locator('.status', { hasText: text }).waitFor();
export const windowTitle = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getTitle());
export const closed = (app: ElectronApplication) => new Promise<void>((resolve) => { app.on('close', () => resolve()); });

export const step = async (name: string, run: () => Promise<void>) => {
  await run().catch((error) => { console.error(`✗ ${name}`); throw error; });
  console.log(`✓ ${name}`);
};

/** Ends the app the way a crash or a power cut does. */
export const kill = async (app: ElectronApplication) => {
  const pid = pids.get(app)!;
  process.kill(pid, 'SIGKILL');
  await until('the end of the app', () => { try { process.kill(pid, 0); return false; } catch { return true; } });
  await new Promise((resolve) => setTimeout(resolve, 1_000)); // its helper processes end a little later
};
export const until = async (what: string, test: () => boolean) => {
  for (const end = Date.now() + 8_000; !test(); await new Promise((resolve) => setTimeout(resolve, 100))) assert.ok(Date.now() < end, `Waited in vain: ${what}`);
};

/** For a whole test. Intel Macs are slow; each step in it has the same time everywhere. */
const LIMIT = process.platform === 'darwin' && process.arch === 'x64' ? 240_000 : 75_000;
/** Runs a test and cleans up, whatever happens. */
export async function run(test: () => Promise<void>, current: () => { app: ElectronApplication; errors: string[] }) {
  // If something hangs, say so instead of waiting for ever.
  const limit = setTimeout(() => { console.error('Took too long'); for (const pid of pids.values()) try { process.kill(pid); } catch { /* ended */ } process.exit(1); }, LIMIT);
  try {
    await test();
    console.log('All good');
  } catch (error) {
    console.error(error, current().errors);
    process.exitCode = 1;
  } finally {
    const { app } = current();
    // With unsaved changes the app asks about them, and would wait for an answer for ever.
    // Playwright's debugger can keep it for some seconds more than it takes a user.
    const ended = answerDialogs(app, { box: 1 }).catch(() => {}).then(() => app.close()).then(() => true, () => true);
    if (!await Promise.race([ended, new Promise<false>((resolve) => setTimeout(() => resolve(false), 20_000))])) {
      console.error('The app did not close');
      process.exitCode = 1;
      try { process.kill(pids.get(app)!, 'SIGKILL'); } catch { /* ended after all */ }
    }
    clearTimeout(limit);
    try { rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held by Windows: a temporary folder */ }
  }
}

mkdirSync(join(folder, 'documents'));
