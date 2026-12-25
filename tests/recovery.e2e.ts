// Crashes the real app in the middle of work, and expects the work back. Runs like app.e2e.ts.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { END, answerDialogs, closed, folder, kill, launch, run, step, until } from './app.ts';

const saved = join(folder, 'שיעור.krnm');
const recovery = join(folder, 'שיעור.recovery.krnm');
let [app, page, errors] = await launch();
await run(async () => {
  await page.locator('.tiptap').click();
  await page.keyboard.type('שלום');
  await answerDialogs(app, { save: saved });
  await page.keyboard.press('ControlOrMeta+s');
  await page.locator('.document-name', { hasText: /^שיעור$/ }).waitFor();
  await step('killed while working: the recovery file is beside the document, and offered on opening it', async () => {
    await page.locator('.tiptap').press(END);
    await page.keyboard.type(' אבוד');
    await until('the recovery file', () => existsSync(recovery));
    assert.match(readFileSync(recovery, 'utf8'), /אבוד/);
    assert.doesNotMatch(readFileSync(saved, 'utf8'), /אבוד/);
    await kill(app);
    [app, page, errors] = await launch(saved);
    if (process.env.SHOT) { await page.locator('dialog .choices').waitFor(); await page.screenshot({ path: process.env.SHOT.replace('.png', '-recover.png') }); }
    await page.locator('dialog button', { hasText: 'Restore the unsaved work' }).click();
    await page.locator('.document-name', { hasText: /^שיעור •$/ }).waitFor();
    assert.match(await page.locator('.tiptap').innerText(), /אבוד/);
  });
  await step('killed again: offered when the app starts on its own; saving ends it', async () => {
    await kill(app);
    [app, page, errors] = await launch();
    await page.locator('dialog button', { hasText: 'שיעור' }).click();
    await page.locator('.document-name', { hasText: /^שיעור •$/ }).waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('.document-name', { hasText: /^שיעור$/ }).waitFor();
    assert.match(readFileSync(saved, 'utf8'), /אבוד/);
    assert.equal(existsSync(recovery), false);
  });
  await step('the editor page crashes: it starts again and offers the work', async () => {
    await page.locator('.tiptap').press(END);
    await page.keyboard.type(' שוב');
    await until('the recovery file', () => existsSync(recovery));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer());
    const inPage = (code: string) => app.evaluate(({ BrowserWindow }, js) => BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(js), code);
    let offered = false;
    for (let i = 0; i < 80 && !offered; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      offered = await Promise.race([inPage("!!document.querySelector('dialog .choices button')"), new Promise((resolve) => setTimeout(resolve, 500, false))]).catch(() => false) as boolean;
    }
    assert.ok(offered);
    await inPage("document.querySelector('dialog .choices button').click()");
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.match(await inPage("document.querySelector('.tiptap').innerText") as string, /שוב/);
  });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript("document.querySelector('button[title=\"Light theme\"]').click()"));
  await step("closing with Don't save: to the recycle bin, not erased", async () => {
    await answerDialogs(app, { box: 1 });
    const done = closed(app);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close()).catch(() => {});
    await done;
    assert.equal(existsSync(recovery), false);
    assert.ok(readdirSync(join(folder, 'bin')).some((name) => name.endsWith('שיעור.recovery.krnm')));
  });
  await step('the chosen theme is remembered', async () => {
    [app, page, errors] = await launch();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  });
}, () => ({ app, errors }));
process.exit(); // the app's pipes may still be open
