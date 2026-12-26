// Turns the output of TeX (a DVI file) into SVG. Letters become outlines, so no fonts are needed later.
import * as opentype from 'opentype.js';

export interface TexFont { widths: Map<number, number>; outlines: opentype.Font }
export type FontLoader = (name: string) => TexFont;

/** Character widths from a TFM file, as fractions of the font size. */
export function readMetrics(tfm: Buffer): Map<number, number> {
  const [, headerLength, first, last] = [0, 2, 4, 6].map((at) => tfm.readUInt16BE(at)) as [number, number, number, number];
  const characters = 24 + headerLength * 4;
  const widths = characters + (last - first + 1) * 4;
  const result = new Map<number, number>();
  for (let code = first; code <= last; code++) {
    const index = tfm[characters + (code - first) * 4]!;
    if (index) result.set(code, tfm.readInt32BE(widths + index * 4) / 2 ** 20);
  }
  return result;
}

/** Where the BaKoMa fonts keep a character of a TeX font. */
function unicode(code: number): number {
  if (code <= 9) return 161 + code;
  if (code === 10) return 172;
  if (code <= 19) return 163 + code;
  if (code === 20) return 8729;
  if (code <= 32) return 163 + code;
  return code === 127 ? 196 : code;
}

function cssColor(special: string): string {
  const [model, ...rest] = special.trim().split(/\s+/);
  const values = rest.map(Number);
  const rgb = (channels: number[]) => `rgb(${channels.map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255)).join(',')})`;
  if (model === 'gray') return rgb([values[0]!, values[0]!, values[0]!]);
  if (model === 'rgb') return rgb(values);
  if (model === 'cmyk') return rgb(values.slice(0, 3).map((value) => 1 - Math.min(1, value + values[3]!)));
  return /^[A-Za-z]+$/.test(model ?? '') ? model!.toLowerCase() : '#000';
}

export interface Drawn { svg: string; x: number; baseline: number }

/**
 * The page holding \\special{kern:here}, as SVG elements measured in TeX points, and where that mark is.
 * \\special{kern:word n size} draws the n-th of `words`, for scripts TeX's own fonts lack.
 */
export function dviToSvg(dvi: Buffer, loadFont: FontLoader, words: { path(x: number, y: number, size: number): string }[] = []): Drawn {
  let at = 0;
  const unsigned = (bytes: number) => { const value = dvi.readUIntBE(at, bytes); at += bytes; return value; };
  const signed = (bytes: number) => { const value = dvi.readIntBE(at, bytes); at += bytes; return value; };
  const text = (length: number) => { const value = dvi.toString('latin1', at, at + length); at += length; return value; };

  const fonts = new Map<number, TexFont & { size: number }>();
  const colors = ['#000'];
  const stack: number[][] = [];
  let [h, v, w, x, y, z] = [0, 0, 0, 0, 0, 0];
  let font: (TexFont & { size: number }) | undefined;
  let point = 1; // TeX points per DVI unit
  let out = '';
  let mark: { x: number; baseline: number } | null = null;
  const pt = (value: number) => +(value * point).toFixed(4);

  const character = (code: number, move: boolean) => {
    if (!font) throw new Error('DVI: no font chosen');
    out += `<path fill="${colors.at(-1)}" stroke="none" d="${font.outlines.charToGlyph(String.fromCodePoint(unicode(code))).getPath(pt(h), pt(v), pt(font.size)).toPathData(3)}"/>`;
    if (move) h += Math.round((font.widths.get(code) ?? 0) * font.size);
  };
  const rule = (move: boolean) => {
    const height = signed(4);
    const width = signed(4);
    if (height > 0 && width > 0) out += `<rect fill="${colors.at(-1)}" stroke="none" x="${pt(h)}" y="${pt(v - height)}" width="${pt(width)}" height="${pt(height)}"/>`;
    if (move) h += width;
  };
  const special = (command: string) => {
    if (command === 'kern:here') mark = { x: pt(h), baseline: pt(v) };
    const [, index, size] = /^kern:word (\d+) ([\d.]+)pt$/.exec(command) ?? [];
    if (index) out += `<path fill="${colors.at(-1)}" stroke="none" d="${words[+index]?.path(pt(h), pt(v), +size!) ?? ''}"/>`;
    const [, transform, amounts] = /^kern:(scale|rotate) ([-\d. ]+)$/.exec(command) ?? [];
    if (transform) {
      const [a = 1, b = a] = amounts!.trim().split(/\s+/).map(Number);
      out += `<g transform="translate(${pt(h)} ${pt(v)}) ${transform === 'scale' ? `scale(${a} ${b})` : `rotate(${-a})`} translate(${pt(-h)} ${pt(-v)})">`;
    } else if (command === 'kern:end') out += '</g>';
    const [, action, value] = /^color (push|pop)(.*)$/s.exec(command) ?? [];
    if (action === 'push') colors.push(cssColor(value!));
    else if (action === 'pop') { if (colors.length > 1) colors.pop(); } else if (command.startsWith('dvisvgm:raw ')) {
      out += command.slice(12).replaceAll('{?x}', String(pt(h))).replaceAll('{?y}', String(pt(v))).replaceAll('{?nl}', '\n')
        
        // Letters say so themselves, and pictures inside a node, such as the cells of a matrix, need their lines.
        .replace(/<g stroke="none"/g, '<g').replaceAll('<svg beginpicture>', '<g>').replaceAll('</svg endpicture>', '</g>');
    }
  };

  while (at < dvi.length) {
    const op = unsigned(1);
    if (op <= 127) character(op, true);
    else if (op <= 131) character(unsigned(op - 127), true);
    else if (op === 132) rule(true);
    else if (op <= 136) character(unsigned(op - 132), false);
    else if (op === 137) rule(false);
    else if (op === 139) { at += 44; out = ''; [h, v, w, x, y, z] = [0, 0, 0, 0, 0, 0]; } // page begins
    else if (op === 140) { if (mark) return { svg: out, ...(mark as { x: number; baseline: number }) }; } // page ends
    else if (op === 141) stack.push([h, v, w, x, y, z]);
    else if (op === 142) [h, v, w, x, y, z] = stack.pop() as [number, number, number, number, number, number];
    else if (op >= 143 && op <= 146) h += signed(op - 142);
    else if (op >= 147 && op <= 151) { if (op > 147) w = signed(op - 147); h += w; }
    else if (op >= 152 && op <= 156) { if (op > 152) x = signed(op - 152); h += x; }
    else if (op >= 157 && op <= 160) v += signed(op - 156);
    else if (op >= 161 && op <= 165) { if (op > 161) y = signed(op - 161); v += y; }
    else if (op >= 166 && op <= 170) { if (op > 166) z = signed(op - 166); v += z; }
    else if (op >= 171 && op <= 238) font = fonts.get(op <= 234 ? op - 171 : unsigned(op - 234));
    else if (op >= 239 && op <= 242) special(text(unsigned(op - 238)));
    else if (op >= 243 && op <= 246) {
      const id = unsigned(op - 242);
      at += 4; // checksum
      const size = unsigned(4);
      at += 4; // design size
      const [directory, name] = [unsigned(1), unsigned(1)];
      fonts.set(id, { ...loadFont(text(directory + name)), size });
    } else if (op === 247) {
      at += 1;
      const [numerator, denominator, magnification] = [unsigned(4), unsigned(4), unsigned(4)];
      point = (numerator / denominator) * (magnification / 1000) * (72.27 / 254000);
      const comment = unsigned(1);
      at += comment;
    } else if (op !== 138) throw new Error(`DVI: unexpected code ${op}`);
  }
  throw new Error('LaTeX produced no output');
}
