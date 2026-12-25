import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { writeSafely } from '../backend/files.ts';

test.runIf(process.platform === 'win32')('saving waits for a program that holds the file for a moment', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'kern-save-'));
  const path = join(folder, 'a.krnm');
  await writeFile(path, 'old');
  // Opens the file without letting anyone replace it, as virus scanners do.
  const holder = spawn('powershell', ['-NoProfile', '-Command',
    "$f = [IO.File]::Open($env:HELD, 'Open', 'Read', 'Read'); 'held'; Start-Sleep -Milliseconds 500; $f.Close()"], { env: { ...process.env, HELD: path } });
  await new Promise((resolve) => holder.stdout.once('data', resolve));
  await writeSafely(path, 'new');
  expect(await readFile(path, 'utf8')).toBe('new');
  expect(await readdir(folder)).toEqual(['a.krnm']);
  await rm(folder, { recursive: true, force: true });
}, 15_000);
