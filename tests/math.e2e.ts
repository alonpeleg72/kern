// Writes formulas in the real app, with keys and the mouse: `npm run build && node tests/math.e2e.ts`.
import assert from 'node:assert/strict';
import { launch, run, step } from './app.ts';

const [app, page, errors] = await launch();
await run(async () => {
  const keys = page.keyboard;
  /** `=x` types x, anything else is a key. */
  const press = async (...all: string[]) => { for (const key of all) await (key.startsWith('=') ? keys.type(key.slice(1)) : keys.press(key)); };
  const content = async (...blocks: unknown[]) => {
    await page.evaluate((json) => { const { editor } = document.querySelector('.tiptap') as any; editor.commands.setContent({ type: 'doc', content: json }); editor.commands.focus('start'); }, blocks);
    await inText();
    // The editor takes the focus a frame later, however long that takes; it would take it from a formula.
    await page.evaluate(() => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); }));
  };
  const words = (text: string) => ({ type: 'text', text });
  const inline = (latex: string) => ({ type: 'mathInline', attrs: { latex } });
  const block = (latex: string) => ({ type: 'mathBlock', attrs: { latex } });
  const p = (...inner: unknown[]) => ({ type: 'paragraph', content: inner });
  /** The document as text, formulas between dollars. */
  const all = () => page.evaluate(() => (document.querySelector('.tiptap') as any).editor.state.doc.textBetween(0, (document.querySelector('.tiptap') as any).editor.state.doc.content.size, '/', (node: any) => (/^math/.test(node.type.name) ? `$${node.attrs.latex}$` : '')));
  const inFormula = () => page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
  const inText = () => page.waitForFunction(() => document.activeElement?.classList.contains('tiptap'));
  const value = () => page.evaluate(() => (document.activeElement as any).value as string);
  /** Types in a new formula. */
  const formula = async (...typed: string[]) => { await content(p()); await press('ControlOrMeta+m'); await inFormula(); await press(...typed); return value(); };
  const check = async (cases: [string[], string][]) => { for (const [typed, expected] of cases) assert.equal(await formula(...typed), expected, typed.join(' ')); };

  await step('the arrow keys go from the text through a formula and out again', async () => {
    await content(p(words('ab'), inline('\\frac{x}{y}'), words('cd')));
    await press('ArrowRight', 'ArrowRight', 'ArrowRight');
    await inFormula();
    await press('=1', 'ArrowRight', '=2', 'ArrowRight', 'ArrowRight', '=3', 'ArrowRight', 'ArrowRight', '=4');
    assert.equal(await value(), '1\\frac{2x}{3y}4');
    await press('ArrowRight');
    await inText();
    await press('=6');
    assert.equal(await all(), 'ab$1\\frac{2x}{3y}4$6cd');
    await press('ArrowLeft', 'ArrowLeft');
    await inFormula();
    await press('=7');
    assert.equal(await value(), '1\\frac{2x}{3y}47');
  });
  await step('in Hebrew the arrows go where they point', async () => {
    await content(p(words('אב'), inline('x+y'), words('גד')));
    await press('ArrowLeft', 'ArrowLeft', 'ArrowLeft');
    await inFormula();
    await press('=1');
    assert.equal(await value(), 'x+y1');
    await press('Home', '=0', 'ArrowLeft', 'ArrowLeft');
    await inText();
    await press('=ה');
    assert.equal(await all(), 'אב$0x+y1$הגד');
  });
  await step('up and down', async () => {
    await check([
      [['=\\frac ', '=ab', 'ArrowDown', '=c', 'ArrowUp', '=d'], '\\frac{adb}{c}'],
      [['=x^2', 'ArrowDown', '=+1'], 'x^2+1'],
      [['=x^2 ', 'ArrowUp', '=3'], 'x^{23}'],
      [['=\\sum_n ^m', 'ArrowDown', '=k'], '\\sum_{nk}^{m}'],
    ]);
    await content(p(words('one')), block('\\frac{a}{b}'), p(words('two')));
    await press('ArrowDown');
    await inFormula();
    await press('ArrowDown', 'ArrowDown');
    await inText();
    await press('=X');
    assert.match(await all(), /^one\/.*t?w?o?X/);
    await press('ArrowUp');
    await inFormula();
    await press('=9');
    assert.equal(await value(), '9\\frac{a}{b}');
  });
  await step('Backspace and Delete undo a structure step by step', async () => {
    await check([
      [['=\\frac ', '=a', 'Tab', '=b', 'Home', 'Backspace', 'Home', 'Backspace'], 'ab'],
      [['=\\sqrt ', '=x+1', 'Home', 'Backspace'], 'x+1'],
      [['=x^2', 'ArrowRight', 'Backspace'], 'x^{\\placeholder{}}'],
      [['=x^2', 'ArrowRight', 'Backspace', 'Backspace'], 'x'],
      [['=x^2', 'Home', 'Backspace'], 'x2'],
      [['=\\sqrt ', '=x ', 'Backspace'], '\\sqrt{x}'],
      [['=\\sqrt ', '=x ', 'Backspace', 'Backspace', '=y'], 'y'],
      [['=\\sqrt ', '=x ', 'Home', 'Delete', 'Delete'], ''],
      [['=\\sqrt ', 'Backspace', '=z'], 'z'], [['=a(', 'Backspace'], 'a'], [['=\\foo ', 'Backspace', '=rall '], '\\forall'],
      [['=\\mathbb ', '=R ', 'Backspace'], ''],
    ]);
  });
  await step('LaTeX typed as it is written', async () => {
    await check([
      [['=\\frac{a}{b}+x^{10}+y'], '\\frac{a}{b}+x^{10}+y'], [['=\\sqrt{x+1}y'], '\\sqrt{x+1}y'], [['=\\left(x\\right)y'], '\\left(x\\right)y'], [['=\\{1,2\\}'], '\\{1,2\\}'], [['=a\\,b\\alpha+1'], 'a\\,b\\alpha+1'],
    ]);
  });
  await step('brackets, fractions, signs', async () => {
    await check([
      [['=[0,1)+x'], '\\left[0,1\\right)+x'], [['=(x^2)y'], '\\left(x^2\\right)y'], [['=(1/2)y'], '\\left(\\frac{1}{2}\\right)y'], [['=(a+b)/c'], '\\frac{a+b}{c}'], [['=1+2x/3'], '1+\\frac{2x}{3}'], [['=f(x)/2'], '\\frac{f\\left(x\\right)}{2}'],
      [['=a<=b>=c!=d'], 'a\\le b\\ge c\\ne d'], [['=x->', 'Backspace'], 'x->'], [["=f'(x)"], "f'\\left(x\\right)"], [['=x<-1'], 'x<-1'], [['=ab', 'Shift+ArrowLeft', 'Shift+ArrowLeft', '=('], '\\left(ab\\right)'],
    ]);
  });
  await step('Hebrew in a formula is words', async () => {
    await check([[['=נפח=5'], '\\text{נפח}=5'], [['=x=1', '=\\text ', '=אם y', 'Enter', '=+2'], 'x=1\\text{אם y}+2']]);
  });
  await step('matrices: Enter, Tab, rows and columns', async () => {
    const bar = (name: string) => page.locator('.math-bar button', { hasText: name }).click();
    await formula('=mat', 'Tab', '=1', 'Tab', '=2', 'Tab', '=3', 'Tab', '=4');
    assert.equal(await value(), '\\begin{pmatrix}1 & 2\\\\ 3 & 4\\end{pmatrix}');
    await press('Enter', '=5');
    assert.equal(await value(), '\\begin{pmatrix}1 & 2\\\\ 3 & 4\\\\ 5 & \\placeholder{}\\end{pmatrix}');
    await bar('−row');
    await bar('+col');
    await press('=6');
    await bar('−col');
    assert.equal(await value(), '\\begin{pmatrix}1 & 2\\\\ 3 & 4\\end{pmatrix}');
    await press('ArrowUp', '=0');
    assert.equal(await value(), '\\begin{pmatrix}1 & 02\\\\ 3 & 4\\end{pmatrix}');
  });
  await step('the toolbar', async () => {
    const bar = (title: string) => page.locator(`.math-bar button[title^="${title}"]`).click();
    await formula('=ab');
    await bar('Power'); await press('=2 '); await bar('Fraction'); await press('=c '); await bar('Sum'); await press('=n'); await bar('Words'); await press('=hi');
    assert.equal(await value(), '\\frac{ab^2}{c}\\sum_{n\\text{hi}}^{\\placeholder{}}');
  });
  await step('one history for text and formulas', async () => {
    await content(p(words('ab')));
    await page.waitForTimeout(600);
    await press('End', '=c');
    await page.waitForTimeout(600);
    await press('ControlOrMeta+m');
    await inFormula();
    await press('=x+');
    await press('=\\sqrt ', '=y');
    await page.waitForTimeout(600);
    await press('=z');
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) { await press('ControlOrMeta+z'); await page.waitForTimeout(40); seen.push(await all()); }
    assert.deepEqual(seen.slice(0, 5), ['abc$x+\\sqrt{y}$', 'abc$x+\\sqrt{\\placeholder{}}$', 'abc$x+$', 'abc$$', 'abc']);
    assert.equal(seen[5], 'ab');
    for (let i = 0; i < 6; i++) { await press('ControlOrMeta+Shift+z'); await page.waitForTimeout(40); }
    assert.equal(await all(), 'abc$x+\\sqrt{yz}$');
    await inFormula();
    await press('ControlOrMeta+a', 'ArrowRight', 'ArrowLeft', 'ControlOrMeta+z', 'ControlOrMeta+z', 'ControlOrMeta+Shift+z', 'ControlOrMeta+Shift+z');
    // The cursor is where it was, inside the root.
    await inFormula();
    await press('=!');
    assert.equal(await value(), 'x+\\sqrt{yz!}');
  });
  await step('Backspace behind a formula selects it first', async () => {
    await content(p(words('a'), inline('x+1'), words('b')));
    await press('ArrowRight', 'ArrowRight', 'End', 'ArrowRight', 'Backspace');
    await inFormula();
    assert.equal(await all(), 'a$x+1$b');
    await press('Backspace', 'Backspace');
    await inText();
    assert.equal(await all(), 'ab');
  });
  await step('the mouse puts the cursor where it points, and selects', async () => {
    await content(p(words('see '), inline('ab+\\frac{cd}{efg}+h')));
    const at = async (name: string, side: number) => page.evaluate(([glyph, part]) => {
      const root = document.querySelector('math-field')!.shadowRoot!;
      const box = [...root.querySelectorAll('mi')].find((one) => one.textContent === glyph)!.getBoundingClientRect();
      return [box.left + box.width * (part as number), box.top + box.height / 2] as const;
    }, [name, side] as const);
    const [x, y] = await at('𝑓', .1);
    await page.mouse.click(x, y);
    await inFormula();
    await press('=1');
    assert.equal(await value(), 'ab+\\frac{cd}{e1fg}+h');
    const from = await at('𝑎', .05);
    const to = await at('𝑏', .95);
    await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 4 }); await page.mouse.up();
    assert.equal(await page.evaluate(() => { const field = document.activeElement as any; return field.getValue(field.selection); }), 'ab');
    await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...await at('𝑐', .9), { steps: 4 }); await page.mouse.up();
    assert.equal(await page.evaluate(() => { const field = document.activeElement as any; return field.getValue(field.selection); }), 'ab+\\frac{cd}{e1fg}');
    await press('=k');
    assert.equal(await value(), 'k+h');
  });
  await step('copy, cut and paste, as LaTeX', async () => {
    await formula('=a+\\sqrt ', '=x ', 'Shift+ArrowLeft', 'ControlOrMeta+x');
    assert.equal(await value(), 'a+');
    await press('ControlOrMeta+v', '=+', 'ControlOrMeta+v');
    assert.equal(await value(), 'a+\\sqrt{x}+\\sqrt{x}');
    await app.evaluate(({ clipboard }) => clipboard.writeText('$\\frac12$'));
    await press('=+', 'ControlOrMeta+v');
    assert.equal(await value(), 'a+\\sqrt{x}+\\sqrt{x}+\\frac{1}{2}');
  });
  await step('the parts of own commands can be edited in place', async () => {
    await page.locator('.top button', { hasText: 'Document' }).click();
    await page.locator('dialog textarea').first().fill('\\newcommand{\\norm}[1]{\\|#1\\|}');
    await page.locator('dialog button.primary').click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    await content(p(words('a'), inline('\\norm{x}')));
    await press('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight');
    await inFormula();
    await press('=+1');
    assert.equal(await value(), '\\norm{x+1}');
  });
  await step('unknown commands are kept', async () => {
    await formula('=\\nosuch ', '=+1');
    assert.equal(await value(), '\\nosuch+1');
    await press('Enter');
    assert.equal(await all(), '$\\nosuch+1$');
  });
  await step('commands are offered while typing \\', async () => {
    await formula('=\\subsete');
    await page.locator('.math-hint:visible .first code', { hasText: '\\subseteq' }).waitFor();
    await press('Tab');
    assert.equal(await value(), '\\subseteq');
  });
  assert.deepEqual(errors, []);
}, () => ({ app, errors }));
