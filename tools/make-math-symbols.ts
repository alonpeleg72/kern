// Writes frontend/src/math/symbols.json, the signs of LaTeX the formula editor knows: name, sign and kind (as TeX spaces it).
// It was made once from MathJax's tables; nothing of MathJax runs in the editor. `node tools/make-math-symbols.ts`
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { STATE } from 'mathjax-full/js/core/MathItem.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { ConfigurationHandler } from 'mathjax-full/js/input/tex/Configuration.js';
import { MapHandler } from 'mathjax-full/js/input/tex/MapHandler.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { mathjax } from 'mathjax-full/js/mathjax.js';

const KINDS = ['ord', 'op', 'bin', 'rel', 'open', 'close', 'punct', 'inner'];
RegisterHTMLHandler(liteAdaptor());
const packages = AllPackages.filter((name) => !/^(require|autoload|html|noerrors|noundefined|physics|setoptions|mhchem|bussproofs|upgreek|textcomp)$/.test(name));
const document = mathjax.document('', { InputJax: new TeX({ packages, formatError: (_: unknown, error: Error) => { throw error; } }) });

const names = new Set<string>();
for (const name of packages) for (const map of ConfigurationHandler.get(name)?.handler?.macro ?? []) {
  for (const key of (MapHandler.getMap(map) as any)?.map?.keys() ?? []) if (/^[A-Za-z]+$/.test(key) && !/^(empheq|MT|mathstrut$|notChar$|And$)/.test(key)) names.add(key);
}
const symbols: Record<string, [string, string]> = {};
for (const name of [...names].sort()) {
  try {
    let node = (document.convert(`\\${name}`, { display: true, end: STATE.CONVERT }) as any);
    while (node.childNodes?.length === 1 && !node.isToken) node = node.childNodes[0];
    if (!node.isToken || !/^(mi|mo|mn)$/.test(node.kind)) continue;
    const text = node.getText();
    if ([...text.replace(/\uFE00|\u0338/g, '')].length !== 1 || /[\u2061-\u2064\s]/.test(text)) continue;
    symbols[name] = [text, KINDS[node.texClass] ?? 'ord'];
  } catch { /* needs an argument, or means something else */ }
}
const lines = Object.entries(symbols).map((entry) => `${JSON.stringify(entry[0])}:${JSON.stringify(entry[1])}`);
writeFileSync(join(import.meta.dirname, '../frontend/src/math/symbols.json'), `{\n${lines.join(',\n')}\n}\n`);
console.log(lines.length, 'signs');
