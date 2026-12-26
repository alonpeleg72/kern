// Colours by name, as LaTeX's xcolor knows them: red, a colour the document defined, or a mixture such as gray!5!white.
import { withoutComments } from './macros.ts';

/** LyX's own shades. */
const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', blue: '#0000ff', brown: '#bf8040', cyan: '#00ffff', darkgray: '#404040', gray: '#808080', green: '#00ff00', lightgray: '#bfbfbf', lime: '#bfff00',
  magenta: '#ff00ff', olive: '#808000', orange: '#ff8000', pink: '#ffbfbf', purple: '#bf0040', red: '#ff0000', teal: '#008080', violet: '#800080', yellow: '#ffff00',
};
type Rgb = [number, number, number];
const toHex = (rgb: number[]) => `#${rgb.map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, '0')).join('')}`;
const toRgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;

function inModel(model: string, value: string): string | null {
  const parts = value.split(',').map((part) => parseFloat(part));
  if (model === 'HTML') return /^[\da-f]{6}$/i.test(value.trim()) ? `#${value.trim().toLowerCase()}` : null;
  if (parts.some((part) => !Number.isFinite(part))) return null;
  if (model === 'RGB' && parts.length === 3) return toHex(parts);
  if (model === 'rgb' && parts.length === 3) return toHex(parts.map((part) => part * 255));
  if (model === 'gray' && parts.length === 1) return toHex([0, 0, 0].map(() => parts[0]! * 255));
  if (model === 'cmyk' && parts.length === 4) return toHex(parts.slice(0, 3).map((part) => 255 * (1 - part) * (1 - parts[3]!)));
  return null;
}

export class Colors {
  private readonly known = new Map(Object.entries(NAMED));

  constructor(own: Record<string, string> = {}) { for (const [name, value] of Object.entries(own)) if (/^#[\da-f]{6}$/i.test(value)) this.known.set(name, value.toLowerCase()); }

  /** Learns the colours that LaTeX code defines. */
  learn(latex: string) {
    for (const [, name, model, value] of withoutComments(latex).matchAll(/\\(?:definecolor|providecolor)\s*\{([^{}]+)\}\s*\{(\w+)\}\s*\{([^{}]+)\}/g)) {
      const color = inModel(model!, value!);
      if (color) this.known.set(name!.trim(), color);
    }
    for (const [, name, value] of withoutComments(latex).matchAll(/\\colorlet\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g)) {
      const color = this.hex(value!);
      if (color) this.known.set(name!.trim(), color);
    }
  }

  /** Null for a colour nobody defined. */
  hex(name: string, model?: string): string | null {
    if (model && model !== 'named') return inModel(model, name);
    const [first, ...rest] = name.trim().split('!');
    let color = this.known.get(first!.trim()) ?? (/^#[\da-f]{6}$/i.test(first!) ? first! : null);
    for (let i = 0; color && i < rest.length; i += 2) {
      const other = this.known.get(rest[i + 1]?.trim() ?? 'white');
      const share = parseFloat(rest[i]!) / 100;
      if (!other || !Number.isFinite(share)) return null;
      const [a, b] = [toRgb(color), toRgb(other)];
      color = toHex(a.map((part, at) => part * share + b[at]! * (1 - share)));
    }
    return color;
  }
}
