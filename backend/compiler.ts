// Typst source + assets in, SVG/PDF out. Knows nothing about the editor.
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { CompileRequest, CompileResponse, Diagnostic, ExportFormat, PageBox } from '../shared/app.ts';

/** Packages that ship with the app and work offline, with their place in assets/typst. */
export const BUNDLED_PACKAGES: Record<string, string> = {
  '@preview/cetz:0.4.2': '/cetz/src/lib.typ',
  '@preview/oxifmt:1.0.0': '/oxifmt/lib.typ', // used by cetz
};

const ASSETS = process.env.KERN_ASSETS ?? resolve(import.meta.dirname, '../assets');
const FONT_DIRS = [
  join(ASSETS, 'fonts'),
  'C:/Windows/Fonts',
  join(homedir(), 'AppData/Local/Microsoft/Windows/Fonts'),
  '/System/Library/Fonts', '/Library/Fonts', join(homedir(), 'Library/Fonts'),
  '/usr/share/fonts', '/usr/local/share/fonts', join(homedir(), '.local/share/fonts'),
];

// Typst may only read files inside its workspace. This one holds nothing but the bundled
// packages, so a document someone sends you cannot embed files from your disk.
const workspace = join(ASSETS, 'typst').replaceAll('\\', '/');
const MAIN = `${workspace}/main.typ`; // exists only in memory

/** Points imports of bundled packages at the local copies. Exported sources keep the public name. */
export function localImports(source: string): string {
  return Object.entries(BUNDLED_PACKAGES).reduce((text, [spec, path]) => {
    const name = /\/(.+):/.exec(spec)![1]!;
    // A plain import of a package is called after the package; one of a file, after the file.
    return text.replace(new RegExp(`"${spec.replaceAll('.', '\\.')}"(?=([ \\t]*(?::|as\\b))?)`, 'g'), (_, named) => `"${path}"${named ? '' : ` as ${name}`}`);
  }, source);
}

let compiler: NodeCompiler | undefined;
function getCompiler(): NodeCompiler {
  compiler ??= NodeCompiler.create({
    workspace,
    fontArgs: [{ fontPaths: FONT_DIRS.filter((dir) => existsSync(dir)) }],
  });
  return compiler;
}

function run({ source, assets }: CompileRequest) {
  const typst = getCompiler();
  typst.resetShadow();
  typst.mapShadow(MAIN, Buffer.from(localImports(source)));
  for (const [name, base64] of Object.entries(assets)) {
    if (!/^[\w-]+\.\w+$/.test(name)) throw new Error(`Bad asset name: ${name}`);
    typst.mapShadow(`${workspace}/${name}`, Buffer.from(base64, 'base64'));
  }
  const output = typst.compile({ mainFilePath: MAIN });
  const diagnostics: Diagnostic[] = [];
  for (const [severity, found] of [['error', output.takeError()], ['warning', output.takeWarnings()]] as const) {
    if (!found) continue;
    for (const item of typst.fetchDiagnostics(found)) {
      const inMain = String(item.path).endsWith('main.typ');
      diagnostics.push({ severity, message: item.message, line: inMain ? (item.range?.start.line ?? null) : null });
    }
  }
  typst.evictCache(30);
  return { typst, document: output.result, diagnostics };
}

export function compile(request: CompileRequest): CompileResponse {
  const { typst, document, diagnostics } = run(request);
  const svg = document ? typst.svg(document) : null;
  return { svg, pages: svg ? readPages(svg) : [], diagnostics };
}

export function exportDocument(request: CompileRequest, format: Exclude<ExportFormat, 'typ'>): Buffer {
  const { typst, document, diagnostics } = run(request);
  if (!document) throw new Error(diagnostics[0]?.message ?? 'Compilation failed');
  return format === 'pdf' ? typst.pdf(document) : Buffer.from(typst.svg(document));
}

function readPages(svg: string): PageBox[] {
  const pages = svg.matchAll(
    /<g class="typst-page" transform="translate\(0, ([\d.]+)\)"[^>]*data-page-width="([\d.]+)" data-page-height="([\d.]+)"/g,
  );
  return [...pages].map(([, y, width, height]) => ({ y: +y!, width: +width!, height: +height! }));
}
