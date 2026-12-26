// Typst draws a document as one SVG. Here it is taken apart into pages, so that only those that changed have to go to the
// window, and only those on screen have to be read by the browser.
import { createHash } from 'node:crypto';
import type { CompileRequest, PageBox, PagesResponse } from '../shared/app.ts';
import { compile } from './compiler.ts';

export interface PageDrawing {
  /** What is on the page. The same text means that the page looks the same. */
  body: string;
  /** The page as a picture of its own. */
  svg(): string;
}

const PAGE = '<g class="typst-page"';
/** Unseen text for selecting, over every piece of text. A picture of a page has no use for it, and it is most of the elements. */
const TEXT_LAYER = /<foreignObject\b[\s\S]*?<\/foreignObject>/g;

/** The elements directly inside `source` that have an id. */
function* elements(source: string): Generator<[id: string, element: string]> {
  const tags = /<(\/?)([\w:-]+)(?:[^>"]|"[^"]*")*?(\/?)>/g;
  let depth = 0;
  let from = 0;
  for (let tag; (tag = tags.exec(source));) {
    if (tag[1]) depth--;
    else {
      if (!depth) from = tag.index;
      if (!tag[3]) depth++;
    }
    if (depth) continue;
    const element = source.slice(from, tags.lastIndex);
    const id = /^<[^>]*?\sid="([^"]+)"/.exec(element)?.[1];
    if (id) yield [id, element];
  }
}

export function splitPages(svg: string, boxes: PageBox[]): PageDrawing[] {
  const starts: number[] = [];
  for (let at = svg.indexOf(PAGE); at >= 0; at = svg.indexOf(PAGE, at + 1)) starts.push(at);
  if (!starts.length) return [];
  const head = svg.slice(0, starts[0]);
  const root = /<svg [^>]*>/.exec(head)![0];
  const styles = [...head.matchAll(/<style[\s\S]*?<\/style>/g)].map(([style]) => style).join('');
  let shared: Map<string, string> | undefined;
  const definitions = () => (shared ??= new Map([...head.matchAll(/<defs[^>]*>([\s\S]*?)<\/defs>/g)].flatMap(([, inside]) => [...elements(inside!)])));

  return starts.map((start, i) => {
    let end = starts[i + 1] ?? svg.lastIndexOf('</svg>');
    if (i === starts.length - 1) end = svg.lastIndexOf('</g>', end) + 4; // a script may follow
    const body = svg.slice(start, end).replace(/translate\(0, [\d.]+\)/, 'translate(0, 0)').replace(TEXT_LAYER, '');
    const { width, height } = boxes[i]!;
    return {
      body,
      svg() {
        const used = new Map<string, string>();
        const find = (text: string) => {
          for (const [, id] of text.matchAll(/(?:href="|url\(['"]?)#([^"')]+)/g)) {
            const element = used.has(id!) ? undefined : definitions().get(id!);
            if (element) { used.set(id!, element); find(element); }
          }
        };
        find(body);
        const own = root.replace(/ (viewBox|width|height|data-width|data-height)="[^"]*"/g, '').replace('<svg ', `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" `);
        return `${own}${styles}<defs>${[...used.values()].join('')}</defs>${body}</svg>`;
      },
    };
  });
}

/** Typesets a document. Pages the window has already are only named. */
export function compilePages({ have = [], ...request }: CompileRequest): PagesResponse {
  const { svg, pages: boxes, diagnostics } = compile(request);
  if (!svg) return { pages: null, diagnostics };
  const known = new Set(have);
  return {
    pages: splitPages(svg, boxes).map((page, i) => {
      const { width, height } = boxes[i]!;
      const id = createHash('sha1').update(`${width} ${height} ${page.body}`).digest('base64');
      return { id, width, height, ...(known.has(id) ? {} : { svg: page.svg() }) };
    }),
    diagnostics,
  };
}
