import { expect, test } from 'vitest';
import { compile } from '../backend/compiler.ts';
import { compilePages, splitPages } from '../backend/pages.ts';

const SOURCE = `#set page(width: 200pt, height: 120pt)
Hello #text(fill: gradient.linear(red, blue))[abc]
#rect(fill: tiling(size: (5pt, 5pt), circle(radius: 2pt)))
#pagebreak()
#set page(height: 90pt)
Quite another one 😀 #box(clip: true, width: 9pt, height: 5pt)[clip]`;
const typeset = (source: string) => compile({ source, assets: {} });
const pagesOf = (source: string) => { const { svg, pages } = typeset(source); return splitPages(svg!, pages); };

test('each page is a whole picture, with all it needs and nothing of the others', () => {
  const pages = pagesOf(SOURCE);
  expect(pages).toHaveLength(2);
  const whole = typeset(SOURCE).svg!; // where Typst itself leaves out the outlines of spaces
  for (const [i, page] of pages.entries()) {
    const svg = page.svg();
    expect(svg).toMatch(i ? /^<svg viewBox="0 0 200 90" / : /^<svg viewBox="0 0 200 120" /);
    const ids = new Set([...svg.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id));
    const wanted = [...svg.matchAll(/(?:href="|url\(['"]?)#([^"')]+)/g)].map(([, id]) => id);
    expect(wanted.length).toBeGreaterThan(4);
    expect(wanted.filter((id) => !ids.has(id) && whole.includes(`id="${id}"`))).toEqual([]);
    expect(svg.match(/class="typst-page"/g)).toHaveLength(1);
    const open: string[] = [];
    for (const [, close, name, single] of svg.matchAll(/<(\/?)([\w:-]+)(?:[^>"]|"[^"]*")*?(\/?)>/g)) if (close) expect(open.pop()).toBe(name); else if (!single) open.push(name!);
    expect(open).toEqual([]);
  }
  expect(pages[0]!.svg()).toContain('linearGradient');
  expect(pages[1]!.svg()).not.toContain('linearGradient');
});

test('a page that did not change is the same text', () => {
  const [before, after] = [pagesOf(SOURCE), pagesOf(SOURCE.replace('another', 'different'))];
  expect(after[0]!.body).toBe(before[0]!.body);
  expect(after[1]!.body).not.toBe(before[1]!.body);
});

test('only what the window does not have is sent', () => {
  const first = compilePages({ source: SOURCE, assets: {} }).pages!;
  expect(first.every(({ svg }) => svg)).toBe(true);
  const again = compilePages({ source: SOURCE.replace('another', 'different'), assets: {}, have: first.map(({ id }) => id) }).pages!;
  expect(again[0]).toEqual({ id: first[0]!.id, width: 200, height: 120 });
  expect(again[1]!.svg).toContain('typst-page');
  expect(first[0]!.svg).not.toContain('foreignObject');
  expect(compilePages({ source: '#nothing', assets: {} }).pages).toBeNull();
});
