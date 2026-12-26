// The user's own LaTeX commands: \newcommand, \def, \DeclareMathOperator.

export interface Macro { args: number; optional: string | null; body: string }
export type Macros = Map<string, Macro>;

/** Reads one argument at `at`: a {group}, a \command or a single character. */
export function readArgument(text: string, at: number): { value: string; end: number } | null {
  while (/\s/.test(text[at] ?? '')) at++;
  if (at >= text.length) return null;
  if (text[at] === '\\') {
    const name = /^\\(?:[A-Za-z]+|[\s\S])/.exec(text.slice(at))?.[0] ?? '\\';
    return { value: name, end: at + name.length };
  }
  if (text[at] !== '{') return { value: text[at]!, end: at + 1 };
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return { value: text.slice(at + 1, i), end: i + 1 };
  }
  return null;
}

export function readOptional(text: string, at: number): { value: string; end: number } | null {
  while (/\s/.test(text[at] ?? '')) at++;
  if (text[at] !== '[') return null;
  let depth = 0;
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '{') depth++;
    else if (text[i] === '}') depth--;
    else if (text[i] === ']' && depth === 0) return { value: text.slice(at + 1, i), end: i + 1 };
  }
  return null;
}

export const withoutComments = (latex: string) => latex.replace(/(?<!\\)%.*$/gm, '');

const parsed = new Map<string, Macros>();
/** Do not change the result: it is remembered, as every formula asks for it. */
export function parseMacros(preamble: string): Macros {
  let macros = parsed.get(preamble);
  if (!macros) {
    if (parsed.size > 20) parsed.clear();
    parsed.set(preamble, macros = readMacros(preamble));
  }
  return macros;
}

function readMacros(preamble: string): Macros {
  const macros: Macros = new Map();
  const text = withoutComments(preamble);
  for (const match of text.matchAll(/\\(newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|def)(\*?)(?![A-Za-z])/g)) {
    let at = match.index + match[0].length;
    const name = readArgument(text, at);
    const key = name && /^\s*\\([A-Za-z]+)\s*$/.exec(name.value)?.[1];
    if (!name || !key) continue;
    at = name.end;
    let args = 0;
    let optional: string | null = null;
    if (match[1] === 'def') {
      const parameters = /^\s*((?:#\d)*)/.exec(text.slice(at))!;
      args = parameters[1]!.length / 2;
      at += parameters[0].length;
    } else if (match[1] !== 'DeclareMathOperator') {
      const count = readOptional(text, at);
      if (count) {
        args = Math.min(9, parseInt(count.value, 10) || 0);
        at = count.end;
        const first = readOptional(text, at);
        if (first) { optional = first.value; at = first.end; }
      }
    }
    const body = readArgument(text, at);
    if (!body) continue;
    macros.set(key, { args, optional, body: match[1] === 'DeclareMathOperator' ? `\\operatorname${match[2]}{${body.value}}` : body.value });
  }
  return macros;
}

/** Replaces the user's commands by their meaning. */
export function expandMacros(latex: string, macros: Macros): string {
  if (!macros.size) return latex;
  let budget = 2000; // a command that contains itself must not run forever
  const expand = (text: string): string => {
    let out = '';
    let at = 0;
    for (const match of text.matchAll(/\\([A-Za-z]+|[\s\S])/g)) {
      if (match.index < at) continue;
      const macro = macros.get(match[1]!);
      if (!macro || budget-- <= 0) continue;
      let end = match.index + match[0].length;
      const values: string[] = [];
      if (macro.optional !== null) {
        const given = readOptional(text, end);
        values.push(given?.value ?? macro.optional);
        end = given?.end ?? end;
      }
      while (values.length < macro.args) {
        const argument = readArgument(text, end);
        values.push(argument?.value ?? '');
        end = argument?.end ?? end;
      }
      out += `${text.slice(at, match.index)}${expand(macro.body.replace(/#(\d)/g, (_, n) => values[+n - 1] ?? ''))}`;
      // Keep \a b from becoming \ab.
      if (/\\[A-Za-z]+$/.test(out) && /^[A-Za-z]/.test(text.slice(end))) out += ' ';
      at = end;
    }
    return out + text.slice(at);
  };
  return expand(latex);
}
