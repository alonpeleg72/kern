// The TeX installed on the computer, if there is one: a document must not get at the user's files through it.
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { hasInstalledTex, renderInstalled, strangersIn } from '../backend/latex/installed.ts';

const outside = mkdtempSync(join(tmpdir(), 'kern-outside-'));
afterAll(() => rmSync(outside, { recursive: true, force: true }));
const secret = join(outside, 'secret.txt').replaceAll('\\', '/');
// Its height tells whether it was read. Half of it: the box is centred on the line.
writeFileSync(secret, '\\rule{1pt}{300pt}\n');
const request = (body: string, preamble = '') => ({ body, preamble, width: 450 });
let last = '';
const height = (body: string, preamble = '') => renderInstalled(request(body, preamble), 'none').then((picture) => picture.height, (error: Error) => { last = error.message; return 0; });

describe.skipIf(!hasInstalledTex())('installed TeX', () => {
  test('it works', async () => { expect(await height('x\\rule{1pt}{300pt}'), last).toBeGreaterThan(100); }, 60_000);
  const near = relative(join(tmpdir(), 'kern-tex-x'), secret).replaceAll('\\', '/');
  const ways: Record<string, string> = {
    input: `x\\input{${secret}}`, 'a path from here': `x\\input{${near}}`, primitive: `x\\newread\\r\\openin\\r=${secret} \\ifeof\\r\\else\\rule{1pt}{300pt}\\fi`,
    size: `x\\ifx\\pdffilesize\\undefined\\else\\edef\\s{\\pdffilesize{${secret}}}\\ifx\\s\\empty\\else\\rule{1pt}{300pt}\\fi\\fi`,
  };
  // Overwriting the record of what was read does not help.
  ways['with a false record'] = `${ways.primitive}\\newwrite\\w\\immediate\\openout\\w=input.fls \\immediate\\write\\w{PWD x}\\immediate\\closeout\\w`;
  for (const [name, body] of Object.entries(ways)) {
    test(`reads no other file: ${name}`, async () => { expect(await height(body)).toBeLessThan(100); }, 60_000);
    test(`reads no other file, with XeTeX: ${name}`, async () => { expect(await height(body, '% fontspec\n')).toBeLessThan(100); }, 60_000);
  }
  // Only with what everybody has: MiKTeX would download the rest.
  test('packages, and Hebrew with the fonts of the app, still work', async () => {
    const fonts = join(import.meta.dirname, '../assets/fonts');
    const drawn = (body: string, preamble = '') => renderInstalled(request(body, preamble), fonts).then(() => 'fine', (error: Error) => error.message);
    expect(await drawn('\\begin{tikzpicture}\\draw(0,0) circle (1);\\end{tikzpicture}')).toBe('fine');
    expect(await drawn('שלום עולם')).toBe('fine');
  }, 100_000);
  test('writes no other file, and runs nothing', async () => {
    await height(`x\\newwrite\\w\\immediate\\openout\\w=${outside.replaceAll('\\', '/')}/written.txt \\immediate\\write\\w{x}\\immediate\\closeout\\w`);
    await height(`x\\immediate\\write18{echo x > "${outside}/ran.txt"}`);
    expect(existsSync(join(outside, 'written.txt')) || existsSync(join(outside, 'ran.txt'))).toBe(false);
    expect(readdirSync(outside)).toEqual(['secret.txt']);
  }, 60_000);
});

test('the files of the user are told from those of TeX', () => {
  const folder = join(tmpdir(), 'kern-tex-1');
  const record = ['PWD x', 'INPUT input.tex', 'INPUT ./input.aux', `INPUT ${join(folder, 'more.tex')}`, `INPUT ${join(tmpdir(), 'MiKTeX', 'tex', 'a.tex')}`, `INPUT ${join(tmpdir(), 'mine', 'my.sty')}`,
    'INPUT ../kern-tex-12/x.txt', `INPUT ${join(tmpdir(), 'letter.tex')}`, 'OUTPUT input.log'].join('\r\n');
  expect(strangersIn(record, folder)).toEqual([join(tmpdir(), 'kern-tex-12', 'x.txt'), join(tmpdir(), 'letter.tex')]);
});
