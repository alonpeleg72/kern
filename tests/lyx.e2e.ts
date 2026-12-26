// Opens LyX documents in the real app. KERN_LYX="a.lyx;b.lyx" opens those as well, from copies.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { answerDialogs, folder, launch, menu, run, status, step, windowTitle } from './app.ts';

const [app, page, errors] = await launch();
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const source = `#LyX 2.4 created this file. For more info see https://www.lyx.org/
\\lyxformat 620
\\begin_document
\\begin_header
\\textclass article
\\language hebrew
\\end_header

\\begin_body

\\begin_layout Section
קבוצות
\\end_layout

\\begin_layout Standard
נוסחה 
\\begin_inset Formula $x^{2}$
\\end_inset

 ותמונה 
\\begin_inset Graphics
	filename pictures/dot.png
	width 2cm

\\end_inset


\\begin_inset Note Note
status open

\\begin_layout Plain Layout
לא להדפיס
\\end_layout

\\end_inset


\\end_layout

\\end_body
\\end_document
`;

const shot = async (name: string) => { if (process.env.SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: process.env.SHOT.replace('.png', `-${name}.png`) }); } };
const open = async (path: string) => {
  await answerDialogs(app, { open: path });
  await page.evaluate(() => { document.querySelectorAll('.toast').forEach((old) => old.remove()); document.querySelector('.status')!.textContent = ''; }); // of the document before
  await menu(page, 'File', 'Open');
  const discard = page.locator('dialog button', { hasText: 'Discard' });
  const ready = page.locator('dialog button.primary', { hasText: 'OK' });
  const toast = page.locator('.toast', { hasText: 'Opened as a new document' });
  await discard.or(ready).or(toast).first().waitFor({ timeout: 60_000 });
  if (await discard.isVisible()) { await discard.click(); await ready.or(toast).first().waitFor({ timeout: 60_000 }); }
  if (await ready.isVisible()) { await shot(`${basename(path, '.lyx')}-notices`); await ready.click(); }
};

await run(async () => {
  await step('a compressed LyX document, with its picture', async () => {
    const path = join(folder, 'groups.lyx');
    mkdirSync(join(folder, 'pictures'));
    writeFileSync(join(folder, 'pictures/dot.png'), Buffer.from(PIXEL, 'base64'));
    writeFileSync(path, gzipSync(source));
    const before = readFileSync(path);
    await open(path);
    await page.locator('.tiptap h1', { hasText: 'קבוצות' }).waitFor();
    assert.equal(await page.locator('.tiptap math-field, .tiptap .math-field').count() > 0, true);
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.tiptap img')].some((image) => image.naturalWidth > 0));
    await page.locator('.tiptap .note').waitFor();
    await status(page, /1 page/);
    assert.equal(await page.locator('.problems li').count(), 0);
    // A new document: saving it asks where, and never writes over the LyX file.
    assert.match(await windowTitle(app), /Kern$/);
    assert.ok(!(await windowTitle(app)).includes('.lyx'));
    assert.deepEqual(readFileSync(path), before);
    await shot('groups');
  });
  for (const original of (process.env.KERN_LYX ?? '').split(';').filter(Boolean)) {
    await step(basename(original), async () => {
      const copy = join(folder, 'copies', basename(dirname(original)));
      cpSync(dirname(original), copy, { recursive: true, filter: (file) => statSync(file).isDirectory() || /\.(lyx|png|jpe?g|svg|pdf|bib|tex)$/i.test(file) });
      const from = Date.now();
      await open(join(copy, basename(original)));
      await page.locator('.status', { hasText: /\d+ pages? · |Drawing pictures/ }).waitFor({ timeout: 60_000 });
      const text = Date.now() - from;
      await page.locator('.status', { hasText: /\d+ pages? · / }).waitFor({ timeout: 60_000 });
      console.log(`  ${await page.locator('.status').innerText()} – text after ${text} ms, all after ${Date.now() - from} ms, ${await page.locator('.problems li').count()} problems`);
      for (const problem of await page.locator('.problems li').allInnerTexts()) console.log(`  ! ${problem}`);
      await shot(basename(original, '.lyx'));
    });
  }
  assert.deepEqual(errors, []);
}, () => ({ app, errors }));
