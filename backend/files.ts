// Reading and writing documents, and the list of recent ones.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { FILE_EXT, type OpenedFile } from '../shared/app.ts';

const MAX_RECENT = 10;

export const documentName = (path: string) => basename(path).replace(new RegExp(`\\${FILE_EXT}$`, 'i'), '');

/** A relative path that stays inside its folder. */
export const isAssetName = (name: string) => name.split('/').every((part) =>
  /^[\p{L}\p{N}_-][\p{L}\p{N}_ .()-]*$/u.test(part) && !/[ .]$/.test(part));

export async function readDocument(path: string): Promise<OpenedFile> {
  return { path, name: documentName(path), content: await readFile(path, 'utf8'), modified: (await stat(path)).mtimeMs };
}

/** On Windows a virus scanner, search or a sync program may hold a file for a moment; the swap then works a little later. */
async function swap(from: string, to: string): Promise<void> {
  for (let wait = 20; ; wait *= 2) {
    try { return await rename(from, to); } catch (error) {
      if (wait > 1500 || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

/** Writes next to the target, then swaps, so that a crash cannot leave half a file. */
export async function writeSafely(path: string, content: string | Uint8Array): Promise<number> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { flush: true }); // on the disk itself, in case the power fails
    await swap(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return (await stat(path)).mtimeMs;
}

/** Whether the file was changed by someone else since the editor saw it at `expected`. */
export async function changedOutside(path: string, expected: number | null): Promise<boolean> {
  const current = await stat(path).then((info) => info.mtimeMs, () => null);
  return current !== null && current !== expected;
}

export class RecentFiles {
  private readonly file: string;
  constructor(file: string) { this.file = file; }

  async list(): Promise<string[]> {
    try {
      const paths: unknown = JSON.parse(await readFile(this.file, 'utf8'));
      return Array.isArray(paths) ? paths.filter((path) => typeof path === 'string') : [];
    } catch { return []; }
  }

  async add(path: string): Promise<void> {
    const others = (await this.list()).filter((other) => other !== path);
    await writeSafely(this.file, JSON.stringify([path, ...others].slice(0, MAX_RECENT)));
  }

  async remove(path: string): Promise<void> {
    await writeSafely(this.file, JSON.stringify((await this.list()).filter((other) => other !== path)));
  }
}
