// Reading and writing documents, and the list of recent ones.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { FILE_EXT, type OpenedFile } from '../shared/app.ts';

const MAX_RECENT = 10;

export const documentName = (path: string) => basename(path).replace(new RegExp(`\\${FILE_EXT}$`, 'i'), '');

export async function readDocument(path: string): Promise<OpenedFile> {
  return { path, name: documentName(path), content: await readFile(path, 'utf8'), modified: (await stat(path)).mtimeMs };
}

/** Writes next to the target, then swaps, so that a crash cannot leave half a file. */
export async function writeSafely(path: string, content: string | Uint8Array): Promise<number> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content);
    await rename(temporary, path);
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
