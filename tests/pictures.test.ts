import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';
import { PictureCache } from '../backend/picture-cache.ts';
import { latexPicture, withPictures } from '../frontend/src/core/pictures.ts';
import type { LatexPicture } from '../shared/app.ts';

const folder = mkdtempSync(join(tmpdir(), 'kern-pictures-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const picture = (data: string) => ({ type: 'svg', data, width: 1, height: 2, depth: 0 }) as LatexPicture;
const request = (body: string) => ({ preamble: '', body, width: 100 });
const kept = () => readdirSync(folder).filter((name) => name.endsWith('.json'));

test('a picture is made once, also after a restart, and anew by another version or when it is damaged', async () => {
  const make = vi.fn(async () => picture('a'));
  const open = (version = '1') => new PictureCache(folder, version);
  expect(await open().get(request('x'), make)).toEqual(picture('a'));
  await vi.waitFor(() => expect(kept()).toHaveLength(1));
  expect(await open().get(request('x'), make)).toEqual(picture('a'));
  expect(make).toHaveBeenCalledTimes(1);
  await open('2').get(request('x'), make);
  await open().get(request('y'), make);
  expect(make).toHaveBeenCalledTimes(3);
  await vi.waitFor(() => expect(kept()).toHaveLength(3));
  for (const name of kept()) writeFileSync(join(folder, name), '{"da');
  expect(await open().get(request('x'), make)).toEqual(picture('a'));
  expect(make).toHaveBeenCalledTimes(4);
  await expect(open().get(request('bad'), async () => { throw new Error('no'); })).rejects.toThrow('no');
});

test('the oldest pictures go when there are too many, and nothing else', async () => {
  for (const name of kept()) rmSync(join(folder, name));
  for (const [i, letter] of ['a', 'b', 'c'].entries()) { const file = join(folder, `${letter.repeat(64)}.json`); writeFileSync(file, '1234567890'); utimesSync(file, 1000 + i, 1000 + i); }
  writeFileSync(join(folder, 'mine.txt'), 'x');
  await new PictureCache(folder, '1', 25).tidy();
  expect(readdirSync(folder).filter((name) => /^(a+\.|b+\.|c+\.|mine)/.test(name)).sort()).toEqual([`${'b'.repeat(64)}.json`, `${'c'.repeat(64)}.json`, 'mine.txt']);
});

test('the text is there before the pictures', async () => {
  const early: unknown[] = [];
  const produce = () => (latexPicture(request('early')) ? 'with picture' : 'text only');
  expect(await withPictures(produce, async () => { expect(early).toEqual(['text only']); return picture('p'); }, (result) => early.push(result))).toBe('with picture');
  expect(await withPictures(produce, async () => picture('p'), (result) => early.push(result))).toBe('with picture');
  expect(early).toHaveLength(1);
});
