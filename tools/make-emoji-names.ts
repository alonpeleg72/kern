// Makes frontend/src/lyx/emoji.json, the names \twemoji{...} knows and the emoji they mean, from an installed twemojis.sty:
//   node tools/make-emoji-names.ts path/to/twemojis.sty
import { readFileSync, writeFileSync } from 'node:fs';

const pages = new Map<string, string[]>();
for (const [, page, name] of readFileSync(process.argv[2]!, 'utf8').matchAll(/\\defineTwemoji\{(\d+)\}\{([^}]*)\}/g)) pages.set(page!, [...pages.get(page!) ?? [], name!]);
const found: Record<string, string> = {};
for (const names of pages.values()) {
  const code = names.find((name) => /^[\da-f]{2,5}(-[\da-f]{2,5})*$/.test(name));
  if (!code || /1f3f[b-f]/.test(code)) continue; // skin tones are put together from two
  const emoji = String.fromCodePoint(...code.split('-').map((part) => parseInt(part, 16)));
  for (const name of names) if (name !== code) found[name] = emoji;
}
writeFileSync(new URL('../frontend/src/lyx/emoji.json', import.meta.url), `${JSON.stringify(found).replace(/,"/g, ',\n"')}\n`);
console.log(Object.keys(found).length, 'names');
