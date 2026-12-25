// Drives the real app: `npm run build && npm run test:app`, or with the path of a packaged Kern as argument.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electronPath from 'electron';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const packaged = process.argv[2];
const folder = mkdtempSync(join(tmpdir(), 'kern-app-'));
const args = [`--user-data-dir=${join(folder, 'profile')}`, '--proxy-server=127.0.0.1:9'];
// A dead proxy for everything, so that anything needing the internet fails.
const env = { ...process.env, HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9' } as Record<string, string>;

const launch = async (...more: string[]): Promise<[ElectronApplication, Page, string[]]> => {
  const app = await _electron.launch({ executablePath: packaged ?? electronPath as unknown as string, args: [...(packaged ? [] : ['.']), ...args, ...more], env, timeout: 15_000 });
  const page = await app.firstWindow();
  page.setDefaultTimeout(8_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.waitForSelector('.page');
  return [app, page, errors];
};
const answerDialogs = (app: ElectronApplication, answers: { save?: string; open?: string; box?: number }) => app.evaluate(({ dialog }, { save, open, box }) => {
  if (save) dialog.showSaveDialog = (async () => ({ canceled: false, filePath: save })) as never;
  if (open) dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [open] })) as never;
  if (box !== undefined) dialog.showMessageBox = (async () => ({ response: box, checkboxChecked: false })) as never;
}, answers);
const menu = async (page: Page, name: string, item: string) => {
  await page.locator('.menu summary', { hasText: name }).click();
  await page.locator('.menu[open] button', { hasText: item }).first().click();
};
const status = (page: Page, text: RegExp) => page.locator('.status', { hasText: text }).waitFor();
const windowTitle = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getTitle());
const closed = (app: ElectronApplication) => new Promise<void>((resolve) => { app.on('close', () => resolve()); });

const step = async (name: string, run: () => Promise<void>) => {
  await run().catch((error) => { console.error(`✗ ${name}`); throw error; });
  console.log(`✓ ${name}`);
};

const saved = join(folder, 'שיעור.krnm');
let [app, page, errors] = await launch();
try {
  await step('type text and a formula', async () => {
    await page.locator('.tiptap').click();
    await page.keyboard.type('שלום $x^2$ עולם');
    await page.waitForSelector('math-field');
    assert.equal(await windowTitle(app), '• Untitled – Kern');
  });
  await step('italic Hebrew', async () => {
    await page.keyboard.press('Control+i');
    await page.keyboard.type(' נטוי');
    assert.equal(await page.evaluate(() => document.fonts.load('italic 16px "David Libre"').then((fonts) => fonts.length)), 1);
  });
  await step('a drawing, offline', async () => {
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+Shift+D');
    await page.locator('dialog button', { hasText: 'CeTZ code' }).click();
    await page.locator('dialog textarea').fill('circle((0, 0), radius: 1)');
    await page.locator('dialog button.primary').click();
    await page.waitForSelector('.drawing img');
    await status(page, /1 page/);
  });
  await step('save, and save again', async () => {
    await answerDialogs(app, { save: saved });
    await page.keyboard.press('Control+s');
    await page.locator('.document-name', { hasText: /^שיעור$/ }).waitFor();
    assert.equal(JSON.parse(readFileSync(saved, 'utf8')).app, 'Kern');
    await page.keyboard.press('Control+s');
    assert.equal(await page.locator('dialog').count(), 0);
  });
  await step('notice a change made elsewhere', async () => {
    writeFileSync(saved, readFileSync(saved, 'utf8') + ' ');
    await page.keyboard.press('Control+s');
    await page.locator('dialog button', { hasText: 'Replace' }).click();
    await page.locator('.toast', { hasText: 'Saved' }).last().waitFor();
  });
  await step('export PDF', async () => {
    const pdf = join(folder, 'out.pdf');
    await answerDialogs(app, { save: pdf });
    await menu(page, 'File', 'Export PDF');
    await page.locator('.toast', { hasText: 'Exported' }).waitFor();
    assert.equal(readFileSync(pdf).subarray(0, 5).toString(), '%PDF-');
  });
  await step('tour of the features', async () => {
    await menu(page, 'File', 'Tour');
    await status(page, /4 pages/);
    assert.equal(await page.locator('.problems li').count(), 0);
    assert.equal(await windowTitle(app), 'Untitled – Kern'); // nothing to save yet
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  });
  await step('a file that is not a document is refused', async () => {
    const wrong = join(folder, 'wrong.krnm');
    writeFileSync(wrong, 'hello');
    await answerDialogs(app, { open: wrong });
    await page.keyboard.press('Control+o');
    await page.locator('.toast.error', { hasText: 'not a Kern document' }).waitFor();
  });
  await step('the page is confined', async () => {
    assert.equal(await page.evaluate(() => typeof (globalThis as any).require), 'undefined');
    const refused = await page.evaluate((path) => (globalThis as any).desktop.save({ path, content: '', expected: null, suggestedName: '' }).then(() => '', (e: Error) => e.message), join(folder, 'x.txt'));
    assert.match(refused, /not opened in the app/);
  });
  await step('close with changes: cancel, then save', async () => {
    await answerDialogs(app, { open: saved });
    await page.keyboard.press('Control+o');
    await page.locator('.document-name', { hasText: /^שיעור$/ }).waitFor();
    await page.locator('.tiptap').press('Control+End');
    await page.keyboard.type('סוף');
    await answerDialogs(app, { box: 2 });
    const close = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
    await close();
    await page.waitForTimeout(300);
    assert.equal(await windowTitle(app), '• שיעור – Kern');
    await answerDialogs(app, { box: 0 });
    const done = closed(app);
    await close().catch(() => {});
    await done;
    assert.match(readFileSync(saved, 'utf8'), /סוף/);
  });
  assert.deepEqual(errors, []);
  await step('open a document by double-clicking it', async () => {
    [app, page, errors] = await launch(saved);
    await page.locator('.document-name', { hasText: /^שיעור$/ }).waitFor();
    assert.match(await page.locator('.tiptap').innerText(), /סוף/);
    assert.deepEqual(errors, []);
  });
  console.log('All good');
} catch (error) {
  console.error(error, errors);
  process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
  if (existsSync(folder)) rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
