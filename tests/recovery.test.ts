import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { Recovery, isRecoveryFile } from '../backend/recovery.ts';

let folder: string;
let original: string;
let trashed: string[];
const start = () => new Recovery(join(folder, 'app/recovery.json'), () => join(folder, 'Kern recovery'), async (path) => { trashed.push(path); await rm(path); });
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'kern-recovery-'));
  trashed = [];
  await mkdir(join(folder, 'docs'));
  original = join(folder, 'docs/שיעור 1.krnm');
  await writeFile(original, 'saved');
});
afterEach(async () => { await rm(folder, { recursive: true, force: true }); });
const beside = (name = 'שיעור 1.recovery.krnm') => join(folder, 'docs', name);

test('next to the document while there are changes, gone once saved', async () => {
  const recovery = start();
  expect(await recovery.write(original, 'one')).toBe(beside());
  await recovery.write(original, 'two');
  expect(await readFile(beside(), 'utf8')).toBe('two');
  expect(await readFile(original, 'utf8')).toBe('saved');
  expect(await recovery.left()).toEqual([]); // it belongs to the open document
  await recovery.finish('saved');
  expect(await readdir(join(folder, 'docs'))).toEqual(['שיעור 1.krnm']);
  expect(trashed).toEqual([]);
});

test('after a crash it is found, for that document and at the start', async () => {
  await start().write(original, 'changes');
  const next = start();
  expect(await next.left()).toMatchObject([{ file: beside(), name: 'שיעור 1' }]);
  expect(await next.leftFor(original, 'saved')).toMatchObject([{ file: beside() }]);
  expect(await next.originalOf(beside())).toBe(original);
  // Going on with the recovered work uses the same file.
  await next.finish('discarded', beside());
  expect(await next.write(original, 'more')).toBe(beside());
  expect(trashed).toEqual([]);
});

test('a copy found only beside its document is also known at the next start', async () => {
  await writeFile(beside(), 'changes');
  await start().finish('discarded', beside());
  expect(await start().left()).toMatchObject([{ file: beside(), name: 'שיעור 1' }]);
});

test('unsaved work of an earlier crash is never overwritten', async () => {
  await start().write(original, 'first');
  const next = start();
  expect(await next.write(original, 'second')).toBe(beside('שיעור 1.recovery 2.krnm'));
  expect(await readFile(beside(), 'utf8')).toBe('first');
  expect(await start().leftFor(original, 'saved')).toHaveLength(2);
});

test('found beside the document even if the app has no record of it; a copy with nothing new is not offered', async () => {
  await writeFile(beside(), 'changes');
  await writeFile(join(folder, 'docs/other.recovery.krnm'), 'x');
  expect(await start().leftFor(original, 'saved')).toHaveLength(1);
  await writeFile(beside(), 'saved');
  expect(await start().leftFor(original, 'saved')).toEqual([]);
});

test('a document that was never saved has its copy in a folder of its own, until it is saved somewhere', async () => {
  const recovery = start();
  const file = await recovery.write(null, 'a');
  expect(file).toMatch(/Kern recovery[\\/]Untitled \d{4}-\d\d-\d\d \d\d\.\d\d\.recovery\.krnm$/);
  expect(await start().left()).toMatchObject([{ savedAt: null }]);
  expect(await start().originalOf(file)).toBeNull();
  await recovery.write(original, 'b'); // saved under a name, then changed
  expect(await readdir(join(folder, 'Kern recovery'))).toEqual([]);
});

test('discarded work goes to the recycle bin; if that fails it stays', async () => {
  const recovery = start();
  await recovery.write(original, 'x');
  await recovery.finish('discarded');
  expect(trashed).toEqual([beside()]);
  const broken = new Recovery(join(folder, 'app/recovery.json'), () => folder, async () => { throw new Error('no bin here'); });
  await broken.write(original, 'y');
  await broken.finish('discarded');
  expect(await start().left()).toHaveLength(1);
});

test('names', () => {
  expect(['a.recovery.krnm', 'a.recovery 2.krnm'].every(isRecoveryFile)).toBe(true);
  expect(['a.krnm', 'recovery.krnm', 'a.recovery.typ', 'my.recovery.plan.krnm'].some(isRecoveryFile)).toBe(false);
});
