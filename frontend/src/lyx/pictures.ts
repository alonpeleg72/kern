// What a picture file is, and how large it prints, in points.

export interface Picture { type: string; width: number; height: number }

/** Null for a format that neither the editor nor Typst can show. */
export function imageSize(name: string, base64: string): Picture | null {
  const bytes = Uint8Array.from(atob(base64.slice(0, 400_000 - 400_000 % 4)), (letter) => letter.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const start = String.fromCharCode(...bytes.slice(0, 12));
  /** Pixels, 96 of them to an inch unless the file says otherwise. */
  const pixels = (type: string, width: number, height: number, perInch = 96): Picture => ({ type, width: width * 72 / perInch, height: height * 72 / perInch });
  if (start.startsWith('\x89PNG')) {
    const text = String.fromCharCode(...bytes.slice(0, 2000));
    const density = text.indexOf('pHYs');
    const perMetre = density > 0 && bytes[density + 12] === 1 ? view.getUint32(density + 4) : 0;
    return pixels('image/png', view.getUint32(16), view.getUint32(20), perMetre ? perMetre * .0254 : 96);
  }
  if (start.startsWith('\xff\xd8')) {
    let perInch = 96;
    for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
      const marker = bytes[at + 1]!;
      if (marker === 0xe0 && bytes[at + 11] === 1) perInch = view.getUint16(at + 12) || 96;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return pixels('image/jpeg', view.getUint16(at + 7), view.getUint16(at + 5), perInch);
      at += 2 + view.getUint16(at + 2);
    }
    return pixels('image/jpeg', 400, 300);
  }
  if (start.startsWith('GIF8')) return pixels('image/gif', view.getUint16(6, true), view.getUint16(8, true));
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return pixels('image/webp', 400, 300);
  const text = new TextDecoder().decode(bytes);
  if (start.startsWith('%PDF')) {
    const [, x = 0, y = 0, right = 400, top = 300] = /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/.exec(text) ?? [];
    return { type: 'application/pdf', width: +right - +x, height: +top - +y };
  }
  if (/<svg[\s>]/.test(text) && !/\.(eps|ps|ai)$/i.test(name)) {
    const tag = /<svg[^>]*>/.exec(text)![0];
    const [, , boxWidth, boxHeight] = (/viewBox="([^"]*)"/.exec(tag)?.[1] ?? '').trim().split(/[\s,]+/).map(Number);
    const own = (key: string) => { const [, value, unit = 'px'] = new RegExp(`\\s${key}="([\\d.]+)(px|pt|mm|cm|in)?"`).exec(tag) ?? []; return value ? +value * ({ px: .75, pt: 1, mm: 2.835, cm: 28.35, in: 72 } as Record<string, number>)[unit]! : undefined; };
    return { type: 'image/svg+xml', width: own('width') ?? (boxWidth || 400) * .75, height: own('height') ?? (boxHeight || 300) * .75 };
  }
  return null;
}
