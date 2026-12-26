// Chemical formulas as the LaTeX package mhchem writes them, \ce{2H2 + O2 -> 2H2O}, to Typst math.

const ARROWS: [string, string][] = [
  ['<=>>', 'harpoons.rtlb'], ['<<=>', 'harpoons.ltrb'], ['<=>', 'harpoons.rtlb'], ['<-->', 'arrows.lr'], ['<->', 'arrow.l.r'], ['->', 'arrow.r'], ['<-', 'arrow.l'],
];
const BONDS: Record<string, string> = { '-': 'dash.en', '=': '=', '#': 'equiv', '1': 'dash.en', '2': '=', '3': 'equiv', '~': 'tilde.op', '...': 'dots.h.c', '....': 'dots.h.c', '->': 'arrow.r', '<-': 'arrow.l' };
const upright = (text: string) => `upright(${JSON.stringify(text)})`;

/** `math` translates a LaTeX formula, or throws. */
export function chemistry(source: string, math: (latex: string) => string): string {
  let at = 0;
  /** What ends with `close`, from the bracket at `at`. */
  const inside = (open: string, close: string): string => {
    let depth = 0;
    const from = at + 1;
    for (; at < source.length; at++) {
      if (source[at] === open) depth++;
      else if (source[at] === close && --depth === 0) return source.slice(from, at++);
    }
    throw new Error(`\\ce: a ${close} is missing`);
  };
  /** A charge or a number of atoms: numbers upright, letters as variables. */
  const script = (text: string): string => {
    const own = /^\$([\s\S]*)\$$/.exec(text.trim());
    if (own) return `#$${math(own[1]!)}$`;
    if (/\\/.test(text)) return `#$${math(text)}$`;
    return `#$${text.trim().split(/([A-Za-z]+)/).filter(Boolean).map((part) => (/^[a-z]$/.test(part) ? part : /^[A-Za-z]/.test(part) ? upright(part) : part.replace(/-/g, 'minus ').replace(/\+/g, 'plus ').replace(/\*/g, 'ast.op ').replace(/\./g, 'dot.op ').replace(/([,;()[\]#"_^/])/g, '\\$1'))).join(' ')}$`;
  };
  const scriptHere = (): string => {
    if (source[at] === '{') return script(inside('{', '}'));
    if (source[at] === '$') { const end = source.indexOf('$', at + 1); const text = source.slice(at, end + 1); at = end + 1; return script(text); }
    const [text] = /^(?:\d*[+-]|\d+|[+-]?\w|[*.])/.exec(source.slice(at)) ?? [''];
    at += text.length;
    return script(text);
  };

  const out: string[] = [];
  let fresh = true; // at the start of a substance
  while (at < source.length) {
    const rest = source.slice(at);
    const space = /^\s+/.exec(rest)?.[0];
    if (space) { at += space.length; fresh = true; continue; }
    if (fresh) {
      const arrow = ARROWS.find(([sign]) => rest.startsWith(sign));
      if (arrow) {
        at += arrow[0].length;
        const labels: string[] = [];
        while (source[at] === '[' && labels.length < 2) labels.push(inside('[', ']'));
        const [above, below] = labels.map((label) => (label.trim() ? `#$${chemistry(label, math)}$` : ''));
        out.push(`attach(stretch(${arrow[1]}, size: #(100% + 1.6em))${above ? `, t: ${above}` : ''}${below ? `, b: ${below}` : ''})`);
        continue;
      }
      const lone = /^([+=-]|<|>|v|\^|\(v\)|\(\^\))(?=\s|$)/.exec(rest);
      if (lone) {
        at += lone[0].length;
        out.push({ '+': '+', '-': '-', '=': '=', '<': '<', '>': '>', v: 'arrow.b', '(v)': 'arrow.b' }[lone[1]!] ?? 'arrow.t');
        continue;
      }
      const amount = /^(\d+\/\d+|\d+(?:\.\d+)?|[a-z](?=\s+[A-Z([])|n(?=[A-Z(]))\s*(?=[A-Za-z([{$\\])/.exec(rest);
      if (amount && !/^\d+[a-z]/.test(rest)) {
        at += amount[0].length;
        const [above, below] = amount[1]!.split('/');
        out.push(`${below ? `inline(frac(${above}, ${below}))` : above}#h(.17em);`);
        continue;
      }
    }
    fresh = false;
    if (rest[0] === '\\') {
      const bond = /^\\bond\s*\{([^{}]*)\}/.exec(rest);
      if (bond && BONDS[bond[1]!]) { at += bond[0].length; out.push(`class("normal", ${BONDS[bond[1]!]})`); continue; }
      const [command] = /^\\(?:[A-Za-z]+\s*|[\s\S])(?:\{(?:[^{}]|\{[^{}]*\})*\})*/.exec(rest)!;
      at += command.length;
      out.push(math(command));
      continue;
    }
    if (rest[0] === '$') { const end = source.indexOf('$', at + 1); if (end < 0) throw new Error('\\ce: a $ is missing'); out.push(math(source.slice(at + 1, end))); at = end + 1; continue; }
    if (rest[0] === '{') { out.push(upright(inside('{', '}'))); continue; }

    // Something with scripts: letters, a closed group, or nothing (as before the symbol of an isotope).
    const state = /^\((?:aq|s|l|g|cr|am|sln)\)/.exec(rest)?.[0];
    const letters = state ?? /^[A-Z][a-z]?|^[a-z]+|^[()[\]]|^[_^]|^[-=#]|^\d+|^[*.]|^[\s\S]/.exec(rest)![0];
    if (!/[_^]/.test(letters)) at += letters.length;
    if (state) { out.push(upright(state)); continue; }
    if (letters === '*' || letters === '.') { out.push('dot.op'); fresh = true; continue; }
    if (BONDS[letters] && !(letters === '-' && /^-(?:\s|$)/.test(rest))) { out.push(`class("normal", ${BONDS[letters]})`); continue; }
    if (letters === '(' || letters === '[') { out.push(`\\${letters}`); continue; }
    const base = /[_^]/.test(letters) ? '' : letters === ')' || letters === ']' ? `\\${letters}` : letters === '+' ? '+' : letters === '-' ? '-' : upright(letters);
    let [above, below] = ['', ''];
    const countHere = () => {
      const count = /^\d+(?:\.\d+)?/.exec(source.slice(at))?.[0];
      if (count) { below = script(count); at += count.length; }
      // A charge without ^.
      const charge = /^[+-](?=\s|$|[)\]])/.exec(source.slice(at))?.[0];
      if (charge) { above = script(charge); at++; }
    };
    const scriptsHere = () => {
      while (source[at] === '^' || source[at] === '_') {
        const over = source[at++] === '^';
        const value = scriptHere();
        if (over) above = value; else below = value;
      }
    };
    if (/^[A-Za-z)\]]/.test(letters)) countHere();
    scriptsHere();
    if (base && !above && !below) out.push(base);
    else if (base) out.push(`attach(${base}${above ? `, tr: ${above}` : ''}${below ? `, br: ${below}` : ''})`);
    else {
      // The mass and the number of what follows.
      const next = /^[A-Z][a-z]?/.exec(source.slice(at))?.[0] ?? '';
      at += next.length;
      const before = `${above ? `, tl: ${above}` : ''}${below ? `, bl: ${below}` : ''}`;
      [above, below] = ['', ''];
      if (next) { countHere(); scriptsHere(); }
      out.push(`attach(${next ? upright(next) : '""'}${before}${above ? `, tr: ${above}` : ''}${below ? `, br: ${below}` : ''})`);
    }
  }
  // Typst shows spaces beside words.
  return out.reduce((all, part) => all + (/[\w.]$/.test(all) && /^[\w.]/.test(part) ? ' ' : '') + part, '');
}
