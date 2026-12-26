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
    const formula = async (type: () => Promise<void>, expected: [value: string, marks: string]) => {
      await page.locator('.tiptap').press(END);
      await page.keyboard.press('ControlOrMeta+m');
      await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
      await type();
      await page.waitForTimeout(150);
      const now = async () => [
        await page.evaluate(() => (document.activeElement as unknown as { value: string }).value),
        await page.locator('.math-marks span').evaluateAll((spans) => spans.map((span) => span.className).join()),
      ];
      // The marks follow the formula's drawing, which can take a slow computer longer.
      let found = await now();
      for (let i = 0; i < 50 && found.join() !== expected.join(); i++) { await page.waitForTimeout(100); found = await now(); }
      assert.deepEqual(found, expected);
      await page.keyboard.press('Enter');
    };
    const keys = page.keyboard;
    const command = async (name: string) => { await keys.type(name); await keys.press('Space'); };
    await formula(async () => { await command('\\sqrt'); await keys.type('x+1'); }, ['\\sqrt{x+1}', 'here']);
    await formula(async () => { await command('\\sqrt'); await keys.type('1/y'); }, ['\\sqrt{\\frac{1}{y}}', 'here,outer']);
    await formula(async () => { await command('\\sqrt'); await command('x'); await keys.type('+1'); }, ['\\sqrt{x}+1', '']);
    await formula(async () => { await command('\\frac'); await keys.type('a'); await keys.press('Tab'); await command('b'); await keys.type('c'); }, ['\\frac{a}{b}c', '']);
    await formula(async () => { await command('x^'); await keys.type('+1'); }, ['x^{\\placeholder{}}+1', '']);
    await formula(async () => { await command('\\in\\mathcal'); await command('F'); await command('\\mathbb'); await command('R'); await keys.type('f()'); }, ['\\in\\mathcal{F}\\mathbb{R}f\\left(\\right)', '']);
    await formula(async () => { await command('\\text'); await keys.type('if so'); await keys.press('Enter'); await keys.type('y'); }, ['\\text{if so}y', '']);
    await formula(async () => { await keys.press('Alt+m'); await keys.press('s'); await keys.press('Alt+m'); await keys.press('g'); await keys.press('a'); }, ['\\sqrt{\\alpha}', 'here']);
  });
  await step('commands without a backslash', async () => {
    const formula = async (typed: string, then: string[] = []) => {
      await page.locator('.tiptap').press(END);
      await page.keyboard.press('ControlOrMeta+m');
      await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
      for (const part of typed.split(/(\t)/)) await (part === '\t' ? page.keyboard.press('Tab') : page.keyboard.type(part));
      for (const key of then) await page.keyboard.press(key);
      await page.waitForTimeout(80);
      const value = await page.evaluate(() => (document.activeElement as unknown as { value: string }).value);
      await page.keyboard.press('Enter');
      return value;
    };
    // \t is Tab, the only key that converts.
    for (const [typed, expected] of Object.entries({
      'x in\t RR\t': 'x\\in\\mathbb{R}', 'alpha\t^2': '\\alpha^2', 'a subset.eq\tb': 'a\\subseteq b', 'sqrt\tx+1 +y': '\\sqrt{x+1}+y',
      'frac\ta\tb +c': '\\frac{a}{b}+c', 'bb\tR x': '\\mathbb{R}x', '(i pi\t)': '\\left(i\\pi\\right)', 'theta\t/2': '\\frac{\\theta}{2}', 'e^pi\t +1': 'e^{\\pi}+1',
      'e^pi +1': 'e^{pi}+1', 'e^alpha +1': 'e^{alpha}+1', 'alpha^2': 'alpha^2', 'sqrt(x)': 'sqrt\\left(x\\right)', 'pi/2': '\\frac{pi}{2}', 'in ': 'in',
      'pin\t': 'pin', 'x->0': 'x\\to0', '\\sqrt x': '\\sqrt{x}',
    })) assert.equal(await formula(typed), expected, typed);
    for (const key of ['Backspace', 'ControlOrMeta+z']) {
      assert.equal(await formula('a+pi\t', [key]), 'a+pi');
      assert.equal(await formula('a+pi\t', [key, 'Tab', '+']), 'a+pi+');
    }
    // Leaving the formula converts nothing either.
    await formula('a+beta');
    assert.equal(await page.locator('.tiptap math-field').last().evaluate((field) => (field as unknown as { value: string }).value), 'a+beta');
    await page.locator('.tiptap').press(END);
    await page.keyboard.press('ControlOrMeta+m');
    await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
    await page.keyboard.type('subset');
    await page.locator('.math-hint:visible math').waitFor();
    await page.keyboard.press('Enter');
    await page.locator('.math-hint:visible').waitFor({ state: 'detached' });
  });
  await step('commands around what is selected, and Ctrl+A by zones', async () => {
    const press = async (keys: string[]) => { for (const key of keys) await (key.startsWith('=') ? page.keyboard.type(key.slice(1)) : page.keyboard.press(key)); await page.waitForTimeout(80); };
    const formula = async (...keys: string[]) => {
      await page.locator('.tiptap').press(END);
      await page.keyboard.press('ControlOrMeta+m');
      await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
      await press(keys);
      return inFormula();
    };
    const inFormula = () => page.evaluate(() => { const field = document.activeElement as any; return [field.value, field.getValue(field.selection)]; });
    const selected = ['=a+b', 'Shift+ArrowLeft', 'Shift+ArrowLeft', 'Shift+ArrowLeft'];
    for (const [keys, expected] of [
      [['=\\overbrace', 'Space'], '\\overbrace{a+b}'], [['=\\overbrace', 'Tab'], '\\overbrace{a+b}'], [['=overbrace', 'Tab'], '\\overbrace{a+b}'],
      [['=\\frac', 'Space', '=c'], '\\frac{a+b}{c}'], [['=\\mathbf', 'Space'], '\\mathbf{a+b}'], [['=\\overbrc', 'Backspace', '=ace', 'Space'], '\\overbrace{a+b}'],
      // Given up or taken back, nothing is lost; what has no part to hold it replaces it.
      [['=\\over', 'Escape'], 'a+b'], [['=\\', 'Backspace'], 'a+b'], [['=overbrace', 'Tab', 'ControlOrMeta+z'], 'a+b'], [['=\\alpha', 'Space'], '\\alpha'], [['=x+sqrt', 'Tab', '=y'], 'x+\\sqrt{y}'],
    ] as const) {
      assert.equal((await formula(...selected, ...keys))[0], expected, keys.join(' '));
      await page.keyboard.press('Enter');
    }
    // A typing mistake in the first command of a formula can be corrected.
    assert.equal((await formula('=\\alpk', 'Backspace', '=ha', 'Space'))[0], '\\alpha');
    await page.keyboard.press('Enter');

    await formula('=1+', '=\\frac', 'Space', '=2+', '=\\sqrt', 'Space', '=x+1');
    for (const zone of ['x+1', '2+\\sqrt{x+1}', '1+\\frac{2+\\sqrt{x+1}}{\\placeholder{}}']) {
      await press(['ControlOrMeta+a']);
      assert.equal((await inFormula())[1], zone);
    }
    await page.keyboard.press('Enter');
    // Out of the formula, through what it is in, to the whole document.
    const before = await page.evaluate(() => {
      const { editor } = document.querySelector('.tiptap') as any;
      const json = editor.getJSON();
      const text = (words: string) => ({ type: 'paragraph', content: [{ type: 'text', text: words }] });
      editor.commands.setContent({ type: 'doc', content: [text('before'), { type: 'box', content: [text('one'), { type: 'paragraph', content: [{ type: 'mathInline', attrs: { latex: 'x' } }, { type: 'text', text: 'two' }] }] },
        { type: 'table', content: [1, 2].map((row) => ({ type: 'tableRow', content: ['a', 'b'].map((column) => ({ type: 'tableCell', content: [text(column + row)] })) })) }, text('after')] });
      return json;
    });
    const inText = () => page.evaluate(() => { const { state } = (document.querySelector('.tiptap') as any).editor; return document.querySelectorAll('.selectedCell').length || state.doc.textBetween(state.selection.from, state.selection.to, '/'); });
    const everything = 'before/one/two/a1/b1/a2/b2/after';
    for (const [place, ...zones] of [['one', 'one/two', everything], ['a2', 'a2', 4, everything], ['after', everything, everything]] as const) {
      await page.locator('.tiptap p', { hasText: place }).click();
      for (const zone of zones) { await press(['ControlOrMeta+a']); assert.equal(await inText(), zone, place); }
    }
    await page.locator('.tiptap .math-inline').click();
    await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
    await press(['ControlOrMeta+a']);
    assert.equal((await inFormula())[1], 'x');
    await press(['ControlOrMeta+a']);
    assert.equal(await inText(), 'one/two');
    await page.evaluate((json) => { (document.querySelector('.tiptap') as any).editor.commands.setContent(json); }, before);
  });
  await step('zoom: keys, wheel and buttons', async () => {
    const shown = () => page.locator('.zoom').innerText().then((text) => /\d+%/.exec(text)![0]);
    const size = () => page.locator('.tiptap p').first().evaluate((element) => (element as HTMLElement & { currentCSSZoom: number }).currentCSSZoom);
    const zoomTo = async (presses: number) => { await page.keyboard.press('ControlOrMeta+0'); for (let i = 0; i < presses; i++) await page.keyboard.press('ControlOrMeta+='); };
    const before = await page.evaluate(() => {
      const { editor } = document.querySelector('.tiptap') as any;
      const json = editor.getJSON();
      const text = (words: string) => ({ type: 'paragraph', content: [{ type: 'text', text: words }] });
      editor.commands.setContent({ type: 'doc', content: [text('Some words to read, in a line long enough to be broken when they are large.'),
        { type: 'table', content: [{ type: 'tableRow', content: ['a', 'b'].map((words) => ({ type: 'tableCell', content: [text(words)] })) }] }, ...Array.from({ length: 30 }, (_, i) => text(`Line ${i}.`))] });
      return json;
    });
    const line = page.locator('.tiptap p', { hasText: 'Line 9.' });
    const scrollLine = (block: 'center' | 'end') => line.evaluate((element, where) => element.scrollIntoView({ block: where }), block);
    await scrollLine('center');
    await line.click();
    const top = async () => (await line.boundingBox())!.y;
    const where = async () => `line ${await top()}, ${await page.evaluate(() => { const desk = document.querySelector('.desk')!; const { top, height } = desk.getBoundingClientRect(); return `desk ${top}+${height}, scrolled ${desk.scrollTop} of ${desk.scrollHeight - desk.clientHeight}, cursor in ${getSelection()?.anchorNode?.textContent}`; })}`;
    const place = await top();
    const before5 = await where();
    await zoomTo(5);
    assert.deepEqual([await shown(), await size()], ['200%', 2]);
    assert.ok(Math.abs(await top() - place) < 20, `the line with the cursor stays where it was: ${before5} → ${await where()}`);
    assert.ok(await page.evaluate(() => { const desk = document.querySelector('.desk')!; return desk.scrollWidth <= desk.clientWidth; }), 'the text is broken to fit');
    const height = await page.evaluate(() => innerHeight);
    // At the edge of a small window it moves as far as it takes to be seen.
    const window = await app.evaluate(({ BrowserWindow }) => { const one = BrowserWindow.getAllWindows()[0]!; const before = one.getSize(); one.setSize(1024, 560); return before; });
    await page.waitForFunction(() => innerHeight <= 560);
    await zoomTo(0);
    await scrollLine('end');
    await line.click();
    await zoomTo(5);
    const [seen, desk] = [(await line.boundingBox())!, (await page.locator('.desk').boundingBox())!];
    assert.ok(seen.y > desk.y - 12 && seen.y + seen.height < desk.y + desk.height + 12, `the line is seen: ${JSON.stringify([seen, desk])}`);
    await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0]!.setSize(width!, height!), window);
    await page.waitForFunction((full) => innerHeight >= full - 1, height);
    await page.keyboard.press('ControlOrMeta+-');
    assert.equal(await shown(), '175%');
    await page.locator('.zoom button', { hasText: '+' }).click();
    assert.equal(await shown(), '200%');
    assert.ok(await page.evaluate(() => document.querySelector('.tiptap')!.contains(document.activeElement)), 'the cursor stays in the text');
    await line.hover();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await page.waitForFunction(() => document.querySelector('.zoom')!.textContent!.includes('250%'));
    // The edge of a column goes as far as the mouse, also after a drag at another size.
    for (const presses of [0, 3, 5]) {
      await zoomTo(presses);
      const cell = page.locator('.tiptap td').first();
      await cell.scrollIntoViewIfNeeded();
      const { x, y, width } = (await cell.boundingBox())!;
      await page.mouse.move(x + width - 30, y + 10);
      await page.mouse.move(x + width - 2, y + 10);
      await page.locator('.tiptap.resize-cursor').waitFor(); // the edge is ready to be dragged
      await page.mouse.down();
      await page.mouse.move(x + width - 32, y + 10, { steps: 3 });
      await page.mouse.up();
      const moved = width - (await cell.boundingBox())!.width;
      assert.ok(Math.abs(moved - 30) < 4, `moved ${moved} of 30 at ${await shown()}`);
    }
    await page.locator('.zoom button', { hasText: '%' }).click();
    assert.equal(await shown(), '100%');
    await page.evaluate((json) => { (document.querySelector('.tiptap') as any).editor.commands.setContent(json); }, before);
  });
  await step('LyX files dropped on the window: shortcuts and macros', async () => {
    const bind = String.raw`Format 5
\bind "C-S-parenleft" "math-delim ( )"
\bind "C-bracketleft" "math-delim [ ]"
\bind "C-S-less" "math-insert \\left\\langle \\right\\rangle"
\bind "M-i r" "math-insert \\ownReal"
\bind "M-i n" "math-insert \\nowhere"
\bind "M-m u" "command-sequence math-insert \\sum; math-superscript; cell-backward; math-subscript;"
\bind "M-d f" "command-sequence word-left-select; math-insert \\frac; cell-forward"
\bind "C-p" "command-sequence math-superscript; math-insert 2; escape"
\bind "M-e l" "layout Lemma"
\bind "C-7" "change-next"
\bind "C-equal" "command-sequence math-insert \\stackrel{}{=}"
\bind "M-equal" "buffer-zoom-in"
\bind "M-e j" "command-sequence math-display; math-insert u=; escape; math-display; math-insert v="
\bind "M-e k" "math-display"
`;
    const macros = '#LyX 2.3 created this file.\n\\begin_document\n\\begin_inset FormulaMacro\n\\newcommand{\\ownReal}{\\mathbb{R}}\n{\\mathbb{R}}\n\\end_inset\n';
    await page.evaluate(([one, two]) => {
      const data = new DataTransfer();
      data.items.add(new File([one!], 'user.bind'));
      data.items.add(new File([two!], 'Macros.lyx'));
      document.querySelector('.tiptap')!.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    }, [bind, macros]);
    await page.locator('.toast', { hasText: '14 shortcuts from "user.bind" and 1 macro from "Macros.lyx"' }).waitFor();
    const typed = async (...pressed: string[]) => {
      await page.locator('.tiptap').press(END);
      await page.keyboard.press('ControlOrMeta+m');
      await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
      await page.keyboard.type('a+b');
      for (const key of pressed) {
        await (key.length > 1 ? page.keyboard.press(key) : page.keyboard.type(key));
        await page.waitForFunction(() => !document.body.dataset.running);
      }
      await page.waitForTimeout(100);
      const value = await page.evaluate(() => (document.activeElement as unknown as { value: string }).value);
      await page.keyboard.press('Enter');
      return value;
    };
    // Another formula never takes the place of the one before it.
    const count = () => page.locator('.tiptap math-field').evaluateAll((all) => all.map((field) => (field as unknown as { value: string }).value));
    const earlier = (await count()).length;
    assert.equal(await typed('Alt+KeyE', 'KeyK', '+', '1'), 'a+b+1');
    assert.equal(await typed('Alt+KeyE', 'KeyJ'), 'v=');
    // The user's own meaning of a key comes before Kern's.
    const zoom = () => page.locator('.zoom').innerText().then((text) => /\d+%/.exec(text)![0]);
    assert.equal(await typed('Alt+Equal', '+', '1'), 'a+b+1');
    assert.equal(await zoom(), '110%');
    await page.keyboard.press('ControlOrMeta+0');
    assert.match(await typed('ControlOrMeta+Equal'), /stackrel/);
    assert.equal(await zoom(), '100%');
    assert.deepEqual((await count()).slice(earlier), ['a+b+1', 'a+b', 'u=', 'v=', 'a+b+1', ...(await count()).slice(-1)]);
    assert.equal(await typed('ControlOrMeta+Shift+Digit9', 'x'), 'a+b\\left(x\\right)');
    assert.equal(await typed('ControlOrMeta+BracketLeft', 'x'), 'a+b\\left[x\\right]');
    assert.equal(await typed('ControlOrMeta+Shift+Comma', 'x'), 'a+b\\left\\langle x\\right\\rangle');
    assert.equal(await typed('Alt+KeyI', 'KeyR'), 'a+b\\ownReal');
    assert.equal(await typed('Alt+KeyM', 'KeyU', 'n'), 'a+b\\sum_{n}^{\\placeholder{}}');
    assert.equal(await typed('Alt+KeyD', 'KeyF', 'c'), 'a+\\frac{b}{c}');
    assert.equal(await typed('ControlOrMeta+KeyP', '+'), 'a+b^2+');
    // What the file says nothing about stays as it was.
    assert.equal(await typed('Alt+KeyM', 'KeyS', 'x'), 'a+b\\sqrt{x}');
    assert.equal(await typed('Alt+KeyI', 'KeyN'), 'a+b');
    await page.locator('.toast', { hasText: '\\nowhere is not defined' }).waitFor();
    // In the text, a shortcut for a formula opens one, and others do what they say.
    await page.locator('.tiptap').press(END);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Alt+KeyE');
    await page.keyboard.press('KeyL');
    await page.waitForFunction(() => !document.body.dataset.running && !!document.querySelector('.environment[data-kind*=lemma]'));
    await page.keyboard.press('Alt+KeyI');
    await page.keyboard.press('KeyR');
    await page.waitForFunction(() => (document.activeElement as unknown as { value?: string }).value === '\\ownReal');
    await page.keyboard.press('Enter');
    await status(page, /page/);
    await menu(page, 'File', 'LyX shortcuts');
    await page.locator('dialog', { hasText: '12 of 14 shortcuts work here' }).waitFor();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-lyx.png') });
    await page.locator('dialog.lyx li', { hasText: 'user.bind' }).locator('button').click();
    await page.waitForFunction(() => document.querySelectorAll('dialog.lyx li').length === 1);
    await page.keyboard.press('Escape');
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
    const heading = () => page.locator('.environment').evaluate((e) => getComputedStyle(e, '::before').content);
    // A name of one's own, shown in three ways.
    await page.getByLabel('Name', { exact: true }).fill('First rule');
    await page.keyboard.press('Tab');
    for (const [style, typst, shown] of [['parens', '[Theorem], title: [First rule], accent', /"First rule|\(First rule\)/], ['dash', 'dash: true', / – First rule/], ['only', '[First rule], numbered: false', /^"?First rule/]] as const) {
      await page.getByLabel('Show name as').selectOption(style);
      await page.waitForFunction((wanted) => document.querySelector('.source')!.textContent!.includes(wanted), typst);
      assert.match(await heading(), style === 'only' ? /attr\(data-name\)|First rule/ : shown);
      if (process.env.SHOT) { await status(page, /page/); await page.waitForTimeout(400); await page.screenshot({ path: process.env.SHOT.replace('.png', `-name-${style}.png`) }); }
    }
    await page.locator('.tiptap').press(END);
    // The same in other languages, by what is written.
    for (const [sentence, name, dir] of [['Tout groupe a un élément neutre, et il est unique dans le groupe', 'Théorème', 'ltr'], ['كل زمرة لها عنصر محايد وحيد', 'مبرهنة', 'rtl'], ['すべての群には単位元がただ一つ存在する', '定理', 'ltr']] as const) {
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
      if (await page.locator('.environment').count() === 0) await page.keyboard.press('Alt+1');
      await page.keyboard.insertText(sentence);
      await page.waitForFunction((wanted) => document.querySelector('.source')!.textContent!.includes(`[${wanted}]`), name);
      assert.ok((await heading()).includes(name));
      assert.equal(await page.locator('.paper').getAttribute('dir'), dir);
      if (process.env.SHOT) { await status(page, /page/); await page.waitForTimeout(400); await page.screenshot({ path: process.env.SHOT.replace('.png', `-${name}.png`) }); }
    }
    // First the theorem, then everything.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Hello world.');
    await page.waitForFunction(() => document.querySelector('.source')!.textContent!.includes('Hello world'));
  });
  await step('export a Typst file, and open it again', async () => {
    const typ = join(folder, 'paper.typ');
    await answerDialogs(app, { save: typ, open: typ });
    // A recovery copy made at that very moment does not take the notice away.
    await menu(page, 'File', 'New');
    await page.locator('dialog button', { hasText: 'Discard' }).click();
    await app.evaluate(({ ipcMain }) => {
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...given: unknown[]) => Promise<unknown>> })._invokeHandlers;
      const [autosave, exportAs] = [handlers.get('autosave')!, handlers.get('export')!];
      let done = () => {};
      const exported = new Promise<void>((resolve) => { done = resolve; });
      handlers.set('autosave', async (...given) => { const answer = await autosave(...given); await exported; return answer; });
      handlers.set('export', async (...given) => { const answer = await exportAs(...given); setTimeout(done); handlers.set('autosave', autosave); handlers.set('export', exportAs); return answer; });
    });
    await page.locator('.tiptap').click();
    await page.keyboard.type('Hello world.');
    await page.waitForTimeout(2_500);
    await menu(page, 'File', 'Export Typst');
    await page.locator('.toast', { hasText: 'paper.typ' }).waitFor();
    await page.waitForTimeout(1_000);
    assert.equal(await page.locator('.toast', { hasText: 'paper.typ' }).count(), 1, 'it can be read');
    await page.locator('.toast', { hasText: 'A recovery copy is kept' }).waitFor();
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
