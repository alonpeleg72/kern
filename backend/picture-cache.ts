// Pictures TeX has made, kept on this computer: a document full of TikZ would otherwise be drawn anew each time it is opened.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LatexPicture, LatexRequest } from '../shared/app.ts';

const NAME = /^[\da-f]{64}\.json$/;

export class PictureCache {
  private readonly folder: string;
  private readonly version: string;
  private readonly limit: number;
  /** Another version of the app may draw differently. `limit` is in bytes. */
  constructor(folder: string, version: string, limit = 100_000_000) { this.folder = folder; this.version = version; this.limit = limit; }

  async get(request: LatexRequest, make: () => Promise<LatexPicture>): Promise<LatexPicture> {
    const file = join(this.folder, `${createHash('sha256').update(JSON.stringify([this.version, request.preamble, request.body, request.width])).digest('hex')}.json`);
    try {
      const kept = JSON.parse(await readFile(file, 'utf8')) as LatexPicture;
      if (typeof kept.data === 'string' && kept.height >= 0) {
        void utimes(file, new Date(), new Date()).catch(() => {}); // the oldest unused go first
        return kept;
      }
    } catch { /* not there, or damaged */ }
    const made = await make();
    void this.keep(file, made).catch(() => {}); // only slower without it
    return made;
  }

  private async keep(file: string, picture: LatexPicture) {
    await mkdir(this.folder, { recursive: true });
    const draft = `${file}.${process.pid}`;
    await writeFile(draft, JSON.stringify(picture));
    await rename(draft, file);
  }

  /** Removes the oldest once there is too much. */
  async tidy() {
    const files = await Promise.all((await readdir(this.folder).catch(() => [] as string[])).filter((name) => NAME.test(name)).map(async (name) => {
      const { size, mtimeMs } = await stat(join(this.folder, name));
      return { name, size, mtimeMs };
    }));
    let total = 0;
    for (const { name, size } of files.sort((a, b) => b.mtimeMs - a.mtimeMs)) if ((total += size) > this.limit) await unlink(join(this.folder, name)).catch(() => {});
  }
}
