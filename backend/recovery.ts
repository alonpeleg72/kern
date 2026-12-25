// Recovery files: while a document has unsaved changes, a copy with them is kept next to it, as
// "Lecture.recovery.krnm" beside "Lecture.krnm". It is an ordinary document. Saving removes it; after a
// crash it is still there, and the app offers it.
import { existsSync } from 'node:fs';
import { readFile, readdir, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { FILE_EXT, type RecoveryFile } from '../shared/app.ts';
import { documentName, writeSafely } from './files.ts';

const PATTERN = /^(.*)\.recovery(?: \d+)?$/;
export const isRecoveryFile = (path: string) => PATTERN.test(documentName(path));

interface Entry { file: string; original: string | null }

export class Recovery {
  /** The recovery file of the document that is open now. The only one this class writes or removes by itself. */
  current: string | null = null;
  private currentOriginal: string | null = null;
  private readonly list: string;
  private readonly folder: () => string;
  private readonly trash: (path: string) => Promise<void>;

  /** `list` remembers where the files are, `folder` is for documents that have no folder of their own yet. */
  constructor(list: string, folder: () => string, trash: (path: string) => Promise<void>) {
    this.list = list;
    this.folder = folder;
    this.trash = trash;
  }

  /** Keeps a copy of the open document. Returns where. */
  async write(original: string | null, content: string): Promise<string> {
    if (!this.current || this.currentOriginal !== original) {
      const previous = this.current;
      const file = await this.create(original, content);
      this.current = file;
      this.currentOriginal = original;
      if (previous) await this.remove(previous);
    } else await writeSafely(this.current, content);
    return this.current!;
  }

  private async create(original: string | null, content: string): Promise<string> {
    const name = original ? documentName(original) : `Untitled ${timestamp()}`;
    const folders = original ? [dirname(original), this.folder()] : [this.folder()];
    for (const folder of folders) {
      // Never over a recovery file of an earlier time.
      let file = join(folder, `${name}.recovery${FILE_EXT}`);
      for (let n = 2; existsSync(file); n++) file = join(folder, `${name}.recovery ${n}${FILE_EXT}`);
      try {
        // On the list first: a crash in between must not leave a file nobody knows of.
        await this.remember({ file, original });
        await writeSafely(file, content);
        return file;
      } catch (error) {
        await this.forget(file).catch(() => {});
        if (folder === folders.at(-1)) throw error; // otherwise a folder that cannot be written to
      }
    }
    throw new Error('unreachable');
  }

  /** The open document was saved, or replaced by another. `next` is the recovery file now open, if any. */
  async finish(outcome: 'saved' | 'discarded', next: string | null = null): Promise<void> {
    const { current } = this;
    this.current = next;
    this.currentOriginal = next ? await this.originalOf(next) : null;
    // It may have been found beside its document only, such as after the folder was moved.
    if (next) await this.remember({ file: next, original: this.currentOriginal });
    if (!current || current === next) return;
    if (outcome === 'saved') await this.remove(current);
    else await this.discard([current]);
  }

  /** What an earlier run left behind, newest first. */
  async left(): Promise<RecoveryFile[]> {
    return this.describe((await this.entries()).filter(({ file }) => file !== this.current));
  }

  /** What was left behind for one document. Copies with nothing new in them are removed. */
  async leftFor(original: string, content: string): Promise<RecoveryFile[]> {
    const beside = (await readdir(dirname(original)).catch(() => [] as string[]))
      .filter((name) => name.toLowerCase().endsWith(FILE_EXT) && PATTERN.exec(documentName(name))?.[1] === documentName(original))
      .map((name) => ({ file: join(dirname(original), name), original }));
    const known = (await this.entries()).filter((entry) => entry.original === original && !beside.some(({ file }) => file === entry.file));
    const useful: Entry[] = [];
    for (const entry of [...beside, ...known]) {
      if (entry.file === this.current) continue;
      if (await readFile(entry.file, 'utf8').catch(() => null) === content) await this.remove(entry.file);
      else useful.push(entry);
    }
    return this.describe(useful);
  }

  /** The document a recovery file belongs to, if it still exists. */
  async originalOf(file: string): Promise<string | null> {
    const known = (await this.entries()).find((entry) => entry.file === file);
    const original = known ? known.original : join(dirname(file), `${PATTERN.exec(documentName(file))?.[1]}${FILE_EXT}`);
    return original && existsSync(original) ? original : null;
  }

  /** Moves files to the recycle bin. One that cannot be moved stays where it is. */
  async discard(files: string[]): Promise<void> {
    for (const file of files) {
      try {
        if (existsSync(file)) await this.trash(file);
        await this.forget(file);
      } catch { /* kept, and offered again */ }
    }
  }

  private async remove(file: string) {
    await rm(file, { force: true, maxRetries: 5, retryDelay: 50 });
    await this.forget(file);
  }

  private async describe(entries: Entry[]): Promise<RecoveryFile[]> {
    const time = (path: string | null) => (path ? stat(path).then((info) => info.mtimeMs, () => null) : null);
    const files = await Promise.all(entries.map(async ({ file, original }) => ({
      file, name: original ? documentName(original) : basename(file, FILE_EXT).replace(PATTERN, '$1'), modified: await time(file), savedAt: await time(original),
    })));
    return files.filter((entry): entry is RecoveryFile => entry.modified !== null).sort((a, b) => b.modified - a.modified);
  }

  private async entries(): Promise<Entry[]> {
    try {
      const entries: unknown = JSON.parse(await readFile(this.list, 'utf8'));
      return Array.isArray(entries) ? entries.filter((entry) => typeof entry?.file === 'string') : [];
    } catch { return []; }
  }

  private async remember(entry: Entry) {
    await writeSafely(this.list, JSON.stringify([entry, ...(await this.entries()).filter(({ file }) => file !== entry.file)]));
  }

  private async forget(file: string) {
    const entries = await this.entries();
    if (entries.some((entry) => entry.file === file)) await writeSafely(this.list, JSON.stringify(entries.filter((entry) => entry.file !== file)));
  }
}

function timestamp(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}`;
}
