// Drives the real app: `npm run build && npm run test:app`, or with the path of a packaged Kern as argument.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { END, answerDialogs, closed, folder, launch, menu, run, status, step, until, windowTitle } from './app.ts';

const saved = join(folder, 'שיעור.krnm');
let [app, page, errors] = await launch();
await run(async () => {
  await step('type text and a formula', async () => {
    await page.locator('.tiptap').click();
    await page.keyboard.type('שלום $x^2$ עולם');
    await page.waitForSelector('math-field');
    assert.equal(await windowTitle(app), '• Untitled – Kern');
  });
  await step('italic Hebrew', async () => {
    await page.keyboard.press('ControlOrMeta+i');
    await page.keyboard.type(' נטוי');
    assert.equal(await page.evaluate(() => document.fonts.load('italic 16px "David Libre"').then((fonts) => fonts.length)), 1);
  });
  await step('a document never saved has a recovery copy', async () => {
    const copies = join(folder, 'documents', 'Kern recovery');
    await until('the copy', () => existsSync(copies) && readdirSync(copies).some((name) => name.endsWith('.recovery.krnm')));
    await page.locator('.toast', { hasText: 'Not saved yet' }).waitFor();
  });
  await step('a drawing, offline', async () => {
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+Shift+D');
    await page.locator('dialog button', { hasText: 'CeTZ code' }).click();
    await page.locator('dialog textarea').fill('circle((0, 0), radius: 1)');
    await page.locator('dialog button.primary').click();
    await page.waitForSelector('.drawing img');
    await status(page, /1 page/);
  });
  await step('LaTeX that Typst lacks, and TikZ, offline', async () => {
    await page.locator('.tiptap').press(END);
    await page.keyboard.press('ControlOrMeta+Shift+T');
    await page.keyboard.type('\\begin{tikzcd}A \\arrow[r] & B\\end{tikzcd}');
    await page.waitForFunction(() => document.querySelector('.source')!.textContent!.includes('layout(size => image('), null, { timeout: 15_000 });
    await status(page, /1 page/);
    assert.equal(await page.locator('.problems li').count(), 0);
  });
  await step('save, and save again', async () => {
    await answerDialogs(app, { save: saved });
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('.document-name', { hasText: /^שיעור$/ }).waitFor();
    assert.equal(JSON.parse(readFileSync(saved, 'utf8')).app, 'Kern');
    assert.deepEqual(readdirSync(join(folder, 'documents', 'Kern recovery')), []);
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('dialog').count(), 0);
  });
  await step('notice a change made elsewhere', async () => {
    writeFileSync(saved, readFileSync(saved, 'utf8') + ' ');
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('dialog button', { hasText: 'Replace' }).click();
    await page.locator('.document-name', { hasText: /^שיעור$/ }).waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.toast.error').count(), 0);
    JSON.parse(readFileSync(saved, 'utf8'));
    assert.ok(!readFileSync(saved, 'utf8').endsWith(' '));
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
    if (process.env.SHOT) {
      await page.screenshot({ path: process.env.SHOT });
    }
  });
  await step('editor, side by side, pages', async () => {
    const visible = async () => [await page.locator('.desk').isVisible(), await page.locator('.preview').isVisible(), await page.locator('.toolbar').isVisible()];
    await page.keyboard.press('F7');
    assert.deepEqual(await visible(), [true, false, true]);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-editor.png') });
    await page.locator('.views button', { hasText: 'Pages' }).click();
    assert.deepEqual(await visible(), [false, true, false]);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-pages.png') });
    await page.keyboard.press('F8');
    assert.deepEqual(await visible(), [true, true, true]);
  });
  await step('the smallest window still shows everything in the top bar', async () => {
    const size = await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]!; const before = window.getSize(); window.setSize(700, 600); return before; });
    await page.waitForFunction(() => innerWidth <= 700);
    const lost = await page.evaluate(() => [...document.querySelectorAll('.top > *')].filter((item) => {
      const { left, right, width } = item.getBoundingClientRect();
      return getComputedStyle(item).display !== 'none' && item.textContent && (width < 10 || left < 0 || right > innerWidth);
    }).map((item) => item.textContent));
    assert.deepEqual(lost, []);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-small.png') });
    await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0]!.setSize(width!, height!), size);
  });
  await step('a preamble and settings for every document', async () => {
    await page.locator('header button', { hasText: 'Document' }).click();
    const boxes = page.locator('dialog textarea');
    await boxes.nth(1).fill('\\newcommand{\\mine}{\\mathbb{Q}}');
    await page.locator('dialog .field', { hasText: 'Font size' }).locator('input').fill('17');
    assert.ok(await page.evaluate(() => { const dialog = document.querySelector('dialog')!; return dialog.scrollWidth <= dialog.clientWidth
      && [...dialog.querySelectorAll('fieldset')].every((frame) => [...frame.querySelectorAll('input, select, textarea, span')].every((inner) => inner.getBoundingClientRect().right <= frame.getBoundingClientRect().right)); }), 'nothing leaves its frame');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-settings.png') });
    await page.locator('dialog button', { hasText: 'Make these my defaults' }).click();
    await page.locator('.toast', { hasText: 'New documents will start' }).waitFor();
    await page.locator('dialog button', { hasText: 'OK' }).click();
    await menu(page, 'File', 'New');
    await page.locator('dialog button', { hasText: 'Discard' }).click();
    assert.equal(await page.locator('.paper').evaluate((element) => (element as HTMLElement).style.getPropertyValue('--size')), '17pt');
    await page.locator('.tiptap').click();
    await page.keyboard.type('$\\mine$ x');
    await page.getByRole('button', { name: 'Typst source', exact: true }).click();
    await page.locator('.source', { hasText: 'QQ' }).waitFor();
    await page.getByRole('button', { name: 'Typst source', exact: true }).click();
    // Back to how it came, for the steps that follow.
    await page.locator('header button', { hasText: 'Document' }).click();
    await page.locator('dialog button', { hasText: 'Original settings' }).click();
    await page.locator('dialog button', { hasText: 'Make these my defaults' }).click();
    await page.locator('dialog button', { hasText: 'OK' }).click();
  });
  await step('dark, and light on request', async () => {
    const colours = () => page.evaluate(() => [getComputedStyle(document.querySelector('.top')!).backgroundColor, ...['.paper', '.page'].map((name) => getComputedStyle(document.querySelector(name)!).filter !== 'none')]);
    const native = () => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource);
    assert.deepEqual(await colours(), ['rgb(24, 26, 32)', true, true]);
    if (process.env.SHOT) {
      await page.waitForTimeout(500);
      await page.screenshot({ path: process.env.SHOT.replace('.png', '-dark.png') });
    }
    await page.locator('button', { hasText: 'Dark pages' }).click();
    assert.deepEqual(await colours(), ['rgb(24, 26, 32)', true, false]);
    await page.locator('button[title="Light theme"]').click();
    assert.deepEqual(await colours(), ['rgb(255, 255, 255)', false, false]);
    assert.equal(await native(), 'light');
    await page.locator('button[title="Dark theme"]').click();
    await page.locator('button', { hasText: 'Dark pages' }).click();
    assert.equal(await native(), 'dark');
  });
  await step('formulas are typed as in LyX, and show where one is', async () => {
    const formula = async (type: () => Promise<void>) => {
      await page.locator('.tiptap').press(END);
      await page.keyboard.press('ControlOrMeta+m');
      await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
      await type();
      await page.waitForTimeout(150);
      const value = await page.evaluate(() => (document.activeElement as unknown as { value: string }).value);
      const marks = await page.locator('.math-marks span').evaluateAll((spans) => spans.map((span) => span.className).join());
      await page.keyboard.press('Enter');
      return [value, marks];
    };
    const keys = page.keyboard;
    const command = async (name: string) => { await keys.type(name); await keys.press('Space'); };
    assert.deepEqual(await formula(async () => { await command('\\sqrt'); await keys.type('x+1'); }), ['\\sqrt{x+1}', 'here']);
    assert.deepEqual(await formula(async () => { await command('\\sqrt'); await keys.type('1/y'); }), ['\\sqrt{\\frac{1}{y}}', 'here,outer']);
    assert.deepEqual(await formula(async () => { await command('\\sqrt'); await command('x'); await keys.type('+1'); }), ['\\sqrt{x}+1', '']);
    assert.deepEqual(await formula(async () => { await command('\\frac'); await keys.type('a'); await keys.press('Tab'); await command('b'); await keys.type('c'); }), ['\\frac{a}{b}c', '']);
    assert.deepEqual(await formula(async () => { await command('x^'); await keys.type('+1'); }), ['x^{\\placeholder{}}+1', '']);
    assert.deepEqual(await formula(async () => { await command('\\in\\mathcal'); await command('F'); await command('\\mathbb'); await command('R'); await keys.type('f()'); }), ['\\in\\mathcal{F}\\mathbb{R}f\\left(\\right)', '']);
    assert.deepEqual(await formula(async () => { await command('\\text'); await keys.type('if so'); await keys.press('Enter'); await keys.type('y'); }), ['\\text{if so}y', '']);
    assert.deepEqual(await formula(async () => { await keys.press('Alt+m'); await keys.press('s'); await keys.press('Alt+m'); await keys.press('g'); await keys.press('a'); }), ['\\sqrt{\\alpha}', 'here']);
  });
  await step('English from the first letter', async () => {
    await answerDialogs(app, { box: 1 });
    await menu(page, 'File', 'New');
    await page.locator('dialog button', { hasText: 'Discard' }).click();
    await page.locator('.tiptap').click();
    // A formula the formula editor does not know is shown as a picture, and edited in the options bar.
    await page.keyboard.type('Hello world. $\\cancelto{0}{x}$ ');
    await page.locator('.math-drawn:visible img').click();
    assert.equal(await page.locator('math-field:visible').count(), 0);
    await page.locator('.options input:visible, .inspector input:visible').first().fill('\\cancelto{1}{y}');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.querySelector('.math-drawn img')?.getAttribute('alt') === '\\cancelto{1}{y}');
    await page.locator('.tiptap').press(END);
    assert.equal(await page.locator('.paper').getAttribute('dir'), 'ltr');
    await page.keyboard.press('Alt+1');
    await page.keyboard.type('Every group has a unit');
    assert.match(await page.locator('.environment').evaluate((e) => getComputedStyle(e, '::before').content), /Theorem/);
    await page.waitForFunction(() => /\[Theorem\]/.test(document.querySelector('.source')!.textContent!));
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-en.png') });
  });
  await step('export a Typst file, and open it again', async () => {
    const typ = join(folder, 'paper.typ');
    await answerDialogs(app, { save: typ, open: typ });
    await menu(page, 'File', 'Export Typst');
    await page.locator('.toast', { hasText: 'paper.typ' }).waitFor();
    await page.keyboard.press('ControlOrMeta+o');
    await page.locator('dialog button', { hasText: 'Discard' }).click();
    await page.locator('.toast', { hasText: 'Opened as a new document' }).waitFor();
    assert.match(await page.locator('.tiptap').innerText(), /Hello world/);
    await status(page, /1 page/);
  });
  await step('a file that is not a document is refused', async () => {
    const wrong = join(folder, 'wrong.krnm');
    writeFileSync(wrong, 'hello');
    await answerDialogs(app, { open: wrong });
    await page.keyboard.press('ControlOrMeta+o');
    await page.locator('.toast.error', { hasText: 'not a Kern document' }).waitFor();
  });
  await step('the page is confined', async () => {
    assert.equal(await page.evaluate(() => typeof (globalThis as any).require), 'undefined');
    const refused = await page.evaluate((path) => (globalThis as any).desktop.save({ path, content: '', expected: null, suggestedName: '' }).then(() => '', (e: Error) => e.message), join(folder, 'x.txt'));
    assert.match(refused, /not opened in the app/);
  });
  await step('close with changes: cancel, then save', async () => {
    await answerDialogs(app, { open: saved });
    await page.keyboard.press('ControlOrMeta+o');
    await page.locator('.document-name', { hasText: /^שיעור$/ }).waitFor();
    await page.locator('.tiptap').press(END);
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
}, () => ({ app, errors }));
process.exit(); // the app's pipes may still be open
