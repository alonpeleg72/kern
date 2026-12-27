// Each document is allowed the LaTeX of this computer by itself: `npm run build && node tests/latex.e2e.ts`.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

// Something that looks like a TeX, found before a real one: every computer behaves alike, and nothing is run or fetched.
const programs = mkdtempSync(join(tmpdir(), 'kern-no-tex-'));
for (const name of ['pdflatex', 'xelatex']) writeFileSync(join(programs, process.platform === 'win32' ? `${name}.exe` : name), '');
process.env.PATH = `${programs}${delimiter}${process.env.PATH}`;
const { answerDialogs, folder, launch, menu, run, step } = await import('./app.ts');

// The permission of earlier versions, for all documents at once, counts no more.
mkdirSync(join(folder, 'profile'), { recursive: true });
writeFileSync(join(folder, 'profile', 'installed-tex'), '');
const file = (name: string, latex: string) => {
  const path = join(folder, `${name}.krnm`);
  writeFileSync(path, JSON.stringify({ app: 'Kern', version: 1, settings: {}, content: { type: 'doc', content: [{ type: 'latex', content: [{ type: 'text', text: latex }] }, { type: 'paragraph' }] } }));
  return path;
};
const [app, page, errors] = await launch();
await run(async () => {
  /** Notes the questions, and answers them. */
  const answer = (response: number) => app.evaluate(({ dialog }, given) => {
    const all = globalThis as unknown as { asked?: { message: string; defaultId?: number }[] };
    all.asked ??= [];
    dialog.showMessageBox = (async (_: unknown, { message, defaultId }: { message: string; defaultId?: number }) => { all.asked!.push({ message, defaultId }); return { response: given, checkboxChecked: false }; }) as never;
  }, response);
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked: { message: string; defaultId?: number }[] }).asked);
  const until = async (count: number) => { for (let i = 0; i < 100 && (await asked()).length < count; i++) await page.waitForTimeout(100); await page.waitForTimeout(400); assert.equal((await asked()).length, count); };
  const open = async (path: string) => { await answerDialogs(app, { open: path }); await menu(page, 'File', 'Open'); };
  const missing = String.raw`\usepackage{kern-no-such-package}\begin{document}\foo\end{document}`;
  const [one, two] = [file('one', missing), file('two', missing)];

  await step('a document that needs it asks, once, and the careful answer is the usual one', async () => {
    await answer(1);
    await open(one);
    await until(1);
    assert.match((await asked())[0]!.message, /"one"/);
    assert.equal((await asked())[0]!.defaultId, 1);
    await page.evaluate((latex) => { const { editor } = document.querySelector('.tiptap') as any; editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'latex', content: [{ type: 'text', text: latex }] }); }, missing.replace('foo', 'bar'));
    await until(1);
    await menu(page, 'File', 'Save');
  });
  await step('another one with the same LaTeX asks for itself', async () => {
    await answer(0);
    await open(two);
    await until(2);
    assert.match((await asked())[1]!.message, /"two"/);
  });
  await step('opened again, it asks again, though it was allowed', async () => {
    await open(two);
    await until(3);
  });
  await step('LaTeX that Kern can do itself asks nothing', async () => {
    await open(file('three', String.raw`\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}`));
    await page.locator('.status', { hasText: /1 page · / }).waitFor();
    await until(3);
  });
  assert.deepEqual(errors, []);
}, () => ({ app, errors }));
rmSync(programs, { recursive: true, force: true });
