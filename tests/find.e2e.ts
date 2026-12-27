// Finding, replacing, going to places, and commands by name, in the real app: `npm run build && node tests/find.e2e.ts`.
import assert from 'node:assert/strict';
import { launch, menu, run, step } from './app.ts';

const [app, page, errors] = await launch();
await run(async () => {
  const keys = page.keyboard;
  const words = (text: string) => ({ type: 'text', text });
  const inline = (latex: string) => ({ type: 'mathInline', attrs: { latex } });
  const p = (...inner: unknown[]) => ({ type: 'paragraph', content: inner });
  const content = async (...blocks: unknown[]) => {
    await page.evaluate((json) => { const { editor } = document.querySelector('.tiptap') as any; editor.commands.setContent({ type: 'doc', content: json }); editor.view.focus(); editor.commands.setTextSelection(1); }, blocks);
  };
  const all = () => page.evaluate(() => { const { doc } = (document.querySelector('.tiptap') as any).editor.state; return doc.textBetween(0, doc.content.size, '/', (node: any) => (/^math/.test(node.type.name) ? `$${node.attrs.latex}$` : node.type.name === 'footnote' ? `[${node.attrs.text}]` : '')) as string; });
  const count = () => page.locator('.find-bar .count').innerText();
  const selected = () => page.evaluate(() => { const { state } = (document.querySelector('.tiptap') as any).editor; return state.doc.textBetween(state.selection.from, state.selection.to) as string; });
  const shot = async (name: string) => { if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', `-${name}.png`) }); };
  const find = page.locator('.find-bar input').first();
  const other = page.locator('.find-bar input').nth(1);
  // Cmd+H hides the app on a Mac: there it is in the menu only.
  const replacing = () => (process.platform === 'darwin' || process.env.KERN_MENU ? menu(page, 'Edit', 'Find and replace') : keys.press('ControlOrMeta+h'));
  const inText = () => page.waitForFunction(() => document.activeElement?.classList.contains('tiptap'));
  const filler = Array.from({ length: 60 }, (_, i) => p(words(`Line ${i} of the text.`)));

  await step('find: typed, next, before, and closed with the cursor there', async () => {
    await content(p(words('A group is a set.')), ...filler, p(words('The Group '), inline('G=\\alpha^{2}'), words(' acts.'), { type: 'footnote', attrs: { text: 'Any group.' } }));
    await keys.press('ControlOrMeta+f');
    await keys.type('group');
    assert.equal(await count(), '1 of 3');
    assert.equal(await page.locator('.tiptap .found').count(), 3);
    await keys.press('Enter');
    assert.equal(await count(), '2 of 3');
    assert.ok(await page.locator('.tiptap .found.here').evaluate((e) => { const box = e.getBoundingClientRect(); return box.top > 100 && box.bottom < innerHeight; }), 'it is on screen');
    await shot('find');
    await keys.press('F3');
    assert.equal(await count(), '3 of 3');
    await keys.press('Enter');
    assert.equal(await count(), '1 of 3');
    await keys.press('Shift+Enter');
    await keys.press('Shift+Enter');
    assert.equal(await count(), '2 of 3');
    await keys.press('Escape');
    await inText();
    assert.equal(await selected(), 'Group');
    assert.equal(await page.locator('.tiptap .found').count(), 0);
    await keys.type('Ring');
    assert.match(await all(), /The Ring \$G/);
  });
  await step('find in formulas, and go on writing there', async () => {
    await keys.press('ControlOrMeta+f');
    await find.fill('\\alpha^2');
    assert.equal(await count(), '1 of 1');
    assert.equal(await page.locator('.math-inline.found.here').count(), 1);
    assert.ok(await find.evaluate((e) => e === document.activeElement), 'the keyboard stays in the bar');
    await page.locator('.find-bar button', { hasText: '𝑥' }).click();
    assert.equal(await count(), 'Not found');
    await page.locator('.find-bar button', { hasText: '𝑥' }).click();
    await keys.press('Escape');
    await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
    await keys.press('ControlOrMeta+a');
    await keys.press('ControlOrMeta+f'); // also from a formula, with what is selected in it
    assert.equal(await find.inputValue(), 'G=\\alpha^2');
    assert.equal(await count(), '1 of 1');
    await keys.press('Escape');
  });
  await step('replace one, all, and take it back at once', async () => {
    await content(p(words('cat, Cat and concat '), inline('c+bcat')), p({ type: 'footnote', attrs: { text: 'a cat' } }));
    await replacing();
    await find.fill('cat');
    assert.equal(await count(), '1 of 5');
    await other.fill('cat dog');
    await other.press('Enter');
    assert.match(await all(), /^cat dog, Cat and concat/);
    assert.equal(await count(), '2 of 5');
    await page.locator('.find-bar button', { hasText: '|ab|' }).click();
    await other.fill('dog');
    await page.locator('.find-bar button', { hasText: 'All' }).click();
    assert.equal(await all(), 'dog dog, dog and concat $c+bcat$/[a dog]');
    await keys.press('Escape');
    await inText();
    await keys.press('ControlOrMeta+z');
    assert.equal(await all(), 'cat dog, Cat and concat $c+bcat$/[a cat]');
    await page.locator('.find-bar').waitFor({ state: 'hidden' });
  });
  await step('found marks follow what is typed', async () => {
    await content(p(words('one two one')));
    await keys.press('ControlOrMeta+f');
    await page.locator('.find-bar button', { hasText: '|ab|' }).click();
    await find.fill('one');
    assert.equal(await count(), '1 of 2');
    await page.evaluate(() => { const { editor } = document.querySelector('.tiptap') as any; editor.view.focus(); editor.commands.setTextSelection(12); });
    await keys.type(' one');
    assert.equal(await page.locator('.tiptap .found').count(), 3);
    await find.press('Escape');
  });
  await step('Hebrew, also with the keyboard set to Hebrew', async () => {
    await content(p(words('כל חבורה היא קבוצה')), p(words('חֲבוּרָה')));
    await page.locator('.tiptap').evaluate((e) => e.dispatchEvent(new KeyboardEvent('keydown', { key: 'כ', code: 'KeyF', ctrlKey: true, metaKey: /Mac/.test(navigator.platform), bubbles: true, cancelable: true })));
    if (process.platform === 'darwin') await keys.press('Meta+f');
    await find.fill('חבורה');
    assert.equal(await count(), '1 of 2');
    await shot('hebrew');
    await keys.press('Escape');
  });
  await step('in boxes of math, algorithms, code, LaTeX and Typst', async () => {
    const inside = (type: string, text: string, attrs = {}) => ({ type, attrs, content: [words(text)] });
    await content(p(words('needle')), inside('codeBlock', 'def f(x):\n    needle = 1\n    return needle', { language: 'python' }), inside('algorithm', 'for each $needle$ do\n  return needle', { title: 'A needle' }),
      { type: 'box', attrs: { title: 'needle' }, content: [p(words('a needle')), { type: 'mathBlock', attrs: { latex: '\\begin{pmatrix}needle&1\\\\2&3\\end{pmatrix}' } }] },
      inside('latex', '\\node {needle};'), inside('rawTypst', '#let needle = 1'), p(words('end')));
    await keys.press('ControlOrMeta+f');
    await find.fill('needle');
    // The paragraph, two in the code, the title of the algorithm and two in it, the title of the box, its text and its formula, LaTeX, Typst.
    assert.equal(await count(), '1 of 11');
    const places: string[] = [];
    for (let i = 0; i < 11; i++) {
      const here = page.locator('.tiptap :is(.found, .found-name).here').first();
      places.push(await here.evaluate((e) => {
        const box = e.getBoundingClientRect();
        if (box.top < 60 || box.bottom > innerHeight) return 'off screen';
        const marked = e.classList.contains('found-name') ? getComputedStyle(e, '::before') : getComputedStyle(e.matches('.math-block') ? e.firstElementChild! : e);
        const seen = marked.backgroundColor === 'rgb(255, 176, 58)' && (!e.classList.contains('found-name') || getComputedStyle(e).backgroundColor !== marked.backgroundColor);
        const block = e.closest('[data-type], pre');
        return `${seen ? '' : 'not marked: '}${block?.getAttribute('data-type') ?? (block ? 'code' : 'text')}`;
      }));
      if (i === 1) await shot('code');
      if (i === 8) await shot('math');
      await keys.press('Enter');
    }
    assert.deepEqual(places, ['text', 'code', 'code', 'algorithm', 'algorithm', 'algorithm', 'box', 'box', places[8], 'latex', 'rawTypst']);
    assert.doesNotMatch(places[8]!, /not marked|off screen/);
    await keys.press('Escape');
    await inText();
    // From inside each of them, with what is selected there.
    for (const box of ['pre.code', 'pre.algorithm', 'pre.latex', 'pre.raw-typst']) {
      await page.locator(`.tiptap ${box}`).click();
      await keys.press('ControlOrMeta+f');
      assert.ok(await find.evaluate((e) => e === document.activeElement), `opens from ${box}`);
      await find.fill('needle');
      assert.match(await count(), /of 11$/);
      await keys.press('Escape');
      await inText();
    }
    await page.locator('.tiptap math-field').click();
    await keys.press('ControlOrMeta+f');
    await find.fill('needle');
    assert.match(await count(), /of 11$/);
    await replacing();
    await other.fill('pin');
    await page.locator('.find-bar button', { hasText: 'All' }).click();
    assert.equal(await count(), 'Not found');
    await keys.press('Escape');
    const now = await page.evaluate(() => JSON.stringify((document.querySelector('.tiptap') as any).editor.getJSON()));
    assert.equal(now.match(/pin/g)!.length, 11);
    assert.match(now, /    pin = 1\\n    return pin/);
    assert.match(now, /begin\{pmatrix\}pin ?&/);
  });
  await step('go to a theorem', async () => {
    await content({ type: 'heading', attrs: { level: 1 }, content: [words('Groups')] }, ...filler, { type: 'heading', attrs: { level: 2 }, content: [words('Actions of '), inline('S_n')] },
      { type: 'environment', attrs: { kind: 'theorem', title: 'Cayley' }, content: [p(words('Every group.'))] }, ...filler);
    await keys.press('ControlOrMeta+g');
    assert.deepEqual(await page.locator('.search-list li button > span[dir]').allInnerTexts(), ['Groups', 'Actions of S_n', 'Cayley']);
    await shot('goto');
    await keys.type('theorem');
    await keys.press('Enter');
    await inText();
    await keys.type('X');
    assert.match(await all(), /XEvery group/);
    assert.ok(await page.locator('.environment').evaluate((e) => { const box = e.getBoundingClientRect(); return box.top > 60 && box.bottom < innerHeight; }), 'it is on screen');
  });
  await step('commands by name: in the text, in a table, in a formula', async () => {
    const command = async (typed: string) => { await keys.press('ControlOrMeta+Shift+p'); await page.locator('dialog.search-list').waitFor(); await keys.type(typed); await keys.press('Enter'); await page.locator('dialog.search-list').waitFor({ state: 'detached' }); };
    await content(p(words('one')), p(words('two')));
    await command('move down');
    assert.equal(await all(), 'two/one');
    await keys.press('ControlOrMeta+Shift+p');
    await keys.type('para');
    await shot('commands');
    await keys.press('Escape');
    await inText();
    await command('upper');
    assert.equal(await all(), 'two/ONE');
    // Whatever is typed once the formula has the cursor goes into the fraction.
    await page.evaluate(() => { const look = () => { if (document.activeElement?.tagName === 'MATH-FIELD') { document.removeEventListener('focusin', look); setTimeout(() => { (window as any).first = (document.activeElement as any).value; }); } }; document.addEventListener('focusin', look); });
    await command('formula fraction');
    await page.waitForFunction(() => (window as any).first !== undefined);
    assert.match(await page.evaluate(() => (window as any).first), /frac/);
    await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
    await keys.type('1');
    await keys.press('Tab');
    await keys.type('2');
    assert.match(await all(), /\$\\frac\{1\}\{2\}\$/);
    // Behind the formula, not instead of it.
    await command('page break');
    assert.match(await all(), /\$\\frac\{1\}\{2\}\$/);
    assert.equal(await page.evaluate(() => { let found = 0; (document.querySelector('.tiptap') as any).editor.state.doc.descendants((node: any) => { if (node.type.name === 'pageBreak') found++; }); return found; }), 1);
    await content({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(words('a'))] }] }] });
    await page.locator('.tiptap td p').click();
    await command('add row');
    assert.equal(await page.locator('.tiptap tr').count(), 2);
  });
  await step('the keys of the paragraph commands', async () => {
    await content(p(words('one')), p(words('two')), p(words('three')));
    await keys.press('Alt+ArrowDown');
    assert.equal(await all(), 'two/one/three');
    await keys.press('Alt+ArrowUp');
    await keys.press('Shift+Alt+ArrowDown');
    assert.equal(await all(), 'one/one/two/three');
    await keys.press('ControlOrMeta+Shift+k');
    assert.equal(await all(), 'one/two/three');
    await keys.press('ControlOrMeta+Shift+u');
    assert.equal(await all(), 'one/TWO/three');
    await keys.press('ControlOrMeta+Shift+g');
    await page.locator('.toast', { hasText: 'Whole document: 3 words, 11 characters' }).waitFor();
    await content(p(words('a '), inline('x')), p(words('b '), inline('y')));
    const formula = () => page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD').then(() => page.evaluate(() => (document.activeElement as any).value));
    await keys.press('F6');
    assert.equal(await formula(), 'x');
    await keys.press('F6');
    await page.waitForFunction(() => (document.activeElement as any)?.value === 'y');
    await keys.press('Shift+F6');
    await page.waitForFunction(() => (document.activeElement as any)?.value === 'x');
  });
  assert.deepEqual(errors, []);
}, () => ({ app, errors }));
