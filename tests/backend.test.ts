import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { compile, exportDocument } from '../backend/compiler.ts';
import { RecentFiles, changedOutside, readDocument, writeSafely } from '../backend/files.ts';

let folder: string;
beforeAll(async () => { folder = await mkdtemp(join(tmpdir(), 'kern-test-')); });
afterAll(async () => { await rm(folder, { recursive: true, force: true }); });

test('save, read, and notice changes made elsewhere', async () => {
  const path = join(folder, 'שיעור 1.krnm');
  expect(await changedOutside(path, null)).toBe(false);
  const modified = await writeSafely(path, 'one');
  expect(await readDocument(path)).toEqual({ path, name: 'שיעור 1', content: 'one', modified });
  expect(await changedOutside(path, modified)).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 50)); // file times are not infinitely fine
  await writeFile(path, 'by someone else');
  expect(await changedOutside(path, modified)).toBe(true);
  expect(await readdir(folder)).toHaveLength(1); // no temporary files left
});

test('recent files: newest first, no repeats, survives a damaged list', async () => {
  const recent = new RecentFiles(join(folder, 'recent.json'));
  for (const path of ['a', 'b', 'a']) await recent.add(path);
  expect(await recent.list()).toEqual(['a', 'b']);
  await recent.remove('a');
  expect(await recent.list()).toEqual(['b']);
  await writeFile(join(folder, 'recent.json'), '{');
  expect(await recent.list()).toEqual([]);
});

test('compile, locate errors, export', () => {
  expect(compile({ source: 'a #pagebreak() b', assets: {} }).pages).toHaveLength(2);
  expect(compile({ source: 'a\n#nope', assets: {} })).toMatchObject({ svg: null, diagnostics: [{ severity: 'error', line: 1 }] });
  expect(exportDocument({ source: 'x', assets: {} }, 'pdf').subarray(0, 5).toString()).toBe('%PDF-');
});

test('a document cannot read files or plant assets outside its workspace', () => {
  for (const path of ['../../package.json', '/../../package.json', '../../../../../../Windows/win.ini']) {
    expect(compile({ source: `#read("${path}")`, assets: {} }).svg, path).toBeNull();
  }
  expect(() => compile({ source: 'x', assets: { '../x.png': '' } })).toThrow('Bad asset name');
});
