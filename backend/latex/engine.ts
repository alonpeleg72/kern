// Runs the TeX in assets/latex. Works offline and needs nothing installed.
import * as opentype from 'opentype.js';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { LatexPicture, LatexRequest } from '../../shared/app.ts';
import { buildDocument, readError, readSize, reducedPreamble } from './document.ts';
import { dviToSvg, readMetrics, type TexFont } from './dvi.ts';

const PAGE = 65536;

function readTar(archive: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (let at = 0; at + 512 <= archive.length && archive[at];) {
    const name = archive.toString('utf8', at, at + 100).replace(/\0.*$/s, '').replace(/^\.\//, '');
    const size = parseInt(archive.toString('latin1', at + 124, at + 136), 8) || 0;
    files.set(name, archive.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

function readFont(file: string): opentype.Font {
  const data = readFileSync(file);
  return opentype.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.length) as ArrayBuffer);
}

export class LatexEngine {
  private readonly folder: string;
  private readonly hebrewFont: string;
  private hebrew: opentype.Font | undefined;
  private engine: { memory: Buffer; module: WebAssembly.Module; files: Map<string, Buffer>; runtime: any } | undefined;
  private readonly fonts = new Map<string, TexFont>();
  private queue: Promise<unknown> = Promise.resolve();

  /** `hebrewFont`: a TrueType file. */
  constructor(folder: string, hebrewFont: string) { this.folder = folder; this.hebrewFont = hebrewFont; }

  /** One at a time: the engine keeps its state in global variables. */
  render(request: LatexRequest): Promise<LatexPicture> {
    const result = this.queue.then(async () => {
      if (!request.preamble.trim()) return this.run(request);
      // Preambles are written for whole documents. What is not here may have nothing to do with this picture.
      const { files } = this.load();
      const missing: string[] = [];
      const reduced = { ...request, preamble: reducedPreamble(request.preamble, request.body, (name) => files.has(`${name}.sty`) || !missing.push(name)) };
      if (missing.length) return this.run(reduced).catch((error: Error) => { throw new Error(`${error.message}. File \`${missing[0]}.sty' not found.`); });
      return this.run(request).catch((error: Error) => this.run(reduced).catch(() => { throw error; }));
    });
    this.queue = result.catch(() => {});
    return result;
  }

  private load() {
    const unzip = (file: string) => gunzipSync(readFileSync(join(this.folder, file)));
    this.engine ??= {
      memory: unzip('core.dump.gz'),
      module: new WebAssembly.Module(unzip('tex.wasm.gz') as Uint8Array<ArrayBuffer>),
      files: readTar(unzip('tex_files.tar.gz')),
      runtime: createRequire(join(this.folder, 'runtime.cjs'))('./runtime.cjs'),
    };
    return this.engine;
  }

  private font(name: string): TexFont {
    let font = this.fonts.get(name);
    if (!font) {
      const file = join(this.folder, 'fonts', name);
      if (!/^\w+$/.test(name) || !existsSync(`${file}.ttf`)) throw new Error(`Font ${name} not found`);
      font = { widths: readMetrics(readFileSync(`${file}.tfm`)), outlines: readFont(`${file}.ttf`) };
      this.fonts.set(name, font);
    }
    return font;
  }

  /** A run of Hebrew: its width in em, and its outlines. Letters run from right to left; vowel points stay on theirs. */
  private word(run: string) {
    const font = this.hebrew ??= readFont(this.hebrewFont);
    const visual = [...run.matchAll(/[^\u0591-\u05BD\u05BF-\u05C7][\u0591-\u05BD\u05BF-\u05C7]*/gu)].map(([cluster]) => cluster).reverse().join('');
    const glyphs = [...visual].map((letter) => font.charToGlyph(letter));
    const advance = (glyph: opentype.Glyph) => (glyph.advanceWidth ?? 0) / font.unitsPerEm;
    return {
      width: glyphs.reduce((sum, glyph) => sum + advance(glyph), 0),
      path: (x: number, y: number, size: number) => glyphs.map((glyph) => {
        const drawn = glyph.getPath(x, y, size).toPathData(3);
        x += advance(glyph) * size;
        return drawn;
      }).join(''),
    };
  }

  private async run(request: LatexRequest): Promise<LatexPicture> {
    const { memory: snapshot, module, files, runtime } = this.load();
    const log: string[] = [];
    runtime.onLine = (line: string) => void log.push(line);
    runtime.setMetrics((name: string) => {
      const file = join(this.folder, 'fonts', `${name}.tfm`);
      return existsSync(file) ? readFileSync(file) : [];
    });
    runtime.setShowConsole();
    const words: ReturnType<LatexEngine['word']>[] = [];
    const source = buildDocument(request, 'bundled', (run) => {
      const word = this.word(run);
      words.push(word);
      return `\\hbox{\\special{kern:word ${words.length - 1} \\the\\fontdimen6\\font}\\vrule width0pt height.7em depth.2em\\kern${word.width.toFixed(4)}em}`;
    });
    runtime.writeFileSync('input.tex', Buffer.from(`${source}\n`));
    const memory = new WebAssembly.Memory({ initial: runtime.pages, maximum: runtime.pages });
    new Uint8Array(memory.buffer, 0, runtime.pages * PAGE).set(snapshot);
    runtime.setMemory(memory.buffer);
    runtime.setInput(' input.tex \n\\end\n');
    // When TeX runs out of memory it neither finishes nor says so: it just asks for nothing more.
    let gaveUp = (_: Error) => {};
    const stalled = new Promise<never>((_, reject) => { gaveUp = reject; });
    let watch: ReturnType<typeof setTimeout> | undefined;
    // Counted in turns rather than by the clock: other work in this process, or a busy computer, must not look like that.
    const expectMore = (turns = 20) => {
      clearTimeout(watch);
      watch = setTimeout(() => { if (turns) expectMore(turns - 1); else gaveUp(new Error('TeX capacity exceeded')); }, 50);
    };
    runtime.setFileLoader(async (path: string) => {
      expectMore();
      const file = files.get(path.replace(/^\/tex_files\//, ''));
      if (!file) throw new Error(`${path} not found`);
      return file;
    });
    try {
      const instance = await WebAssembly.instantiate(module, { library: runtime, env: { memory } });
      expectMore();
      await Promise.race([runtime.executeAsync(instance.exports), stalled]);
      const text = log.join('\n');
      const size = readSize(text);
      if (/^! /m.test(text) || !size) throw new Error(readError(text));
      const { width, height, depth } = size;
      const { svg: content, x, baseline } = dviToSvg(Buffer.from(runtime.readFileSync('input.dvi')), (name) => this.font(name), words);
      // Lines are drawn half outside their box, so leave some room around it.
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width + 2}pt" height="${height + depth + 2}pt" viewBox="${x - 1} ${baseline - height - 1} ${width + 2} ${height + depth + 2}">${content}</svg>`;
      return { type: 'svg', data: Buffer.from(svg).toString('base64'), width: width + 2, height: height + 1, depth: depth + 1 };
    } finally {
      clearTimeout(watch);
      runtime.deleteEverything();
    }
  }
}
