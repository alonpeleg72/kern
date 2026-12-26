// Files made for LyX: shortcuts (.bind) and macros (.lyx, or anything with \newcommand in it).
import { parseMacros, readArgument, withoutComments } from './macros.ts';

/** One key with what is held down, such as "CS-Digit9", by its place on the keyboard: so it works in every layout. */
export type Stroke = string;
export interface Binding { strokes: Stroke[]; keys: string; command: string }

export const strokeId = (ctrl: boolean, alt: boolean, shift: boolean, code: string): Stroke => `${ctrl ? 'C' : ''}${alt ? 'M' : ''}${shift ? 'S' : ''}-${code}`;

/** LyX's names of keys: their place, and whether they need Shift. */
const KEYS: Record<string, string> = {
  grave: 'Backquote', minus: 'Minus', equal: 'Equal', bracketleft: 'BracketLeft', bracketright: 'BracketRight', backslash: 'Backslash',
  semicolon: 'Semicolon', apostrophe: 'Quote', comma: 'Comma', period: 'Period', slash: 'Slash', space: 'Space', Return: 'Enter', KP_Enter: 'NumpadEnter',
  Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown', Prior: 'PageUp', Next: 'PageDown', BackSpace: 'Backspace',
};
const SHIFTED: Record<string, string> = {
  asciitilde: 'Backquote', underscore: 'Minus', plus: 'Equal', braceleft: 'BracketLeft', braceright: 'BracketRight', bar: 'Backslash',
  colon: 'Semicolon', quotedbl: 'Quote', less: 'Comma', greater: 'Period', question: 'Slash',
  exclam: 'Digit1', at: 'Digit2', numbersign: 'Digit3', dollar: 'Digit4', percent: 'Digit5', asciicircum: 'Digit6', ampersand: 'Digit7',
  asterisk: 'Digit8', parenleft: 'Digit9', parenright: 'Digit0',
};
const HEBREW = 'שKeyA נKeyB בKeyC גKeyD קKeyE כKeyF עKeyG יKeyH ןKeyI חKeyJ לKeyK ךKeyL צKeyM מKeyN םKeyO פKeyP /KeyQ רKeyR דKeyS אKeyT וKeyU הKeyV \'KeyW סKeyX טKeyY זKeyZ';
const hebrewKeys = new Map(HEBREW.split(' ').map((entry) => [entry[0]!, entry.slice(1)]));

function readStroke(text: string): Stroke | null {
  const parts = /^((?:~?[CMSA]-)*)(.+)$/.exec(text);
  if (!parts) return null;
  const held = parts[1]!.split('-').filter(Boolean);
  const name = parts[2]!;
  const code = /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : /^\d$/.test(name) ? `Digit${name}`
    : KEYS[name] ?? SHIFTED[name] ?? hebrewKeys.get(name) ?? (/^(F\d+|Tab|Escape|Home|End|Insert|Delete)$/.test(name) ? name : null);
  return code && strokeId(held.includes('C'), held.includes('M') || held.includes('A'), held.includes('S') || name in SHIFTED, code);
}

/** What the file binds in the end: later lines replace earlier ones, \unbind removes. */
export function readBindings(text: string): Binding[] {
  const found = new Map<string, Binding>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*\\(bind|unbind)\s+"((?:[^"\\]|\\.)+)"\s+"((?:[^"\\]|\\.)*)"/.exec(line);
    if (!match) continue;
    const strokes = match[2]!.trim().split(/\s+/).map(readStroke);
    if (strokes.some((stroke) => !stroke)) continue;
    const id = strokes.join(' ');
    if (match[1] === 'unbind') { found.delete(id); continue; }
    // A key cannot both do something and begin a longer shortcut: the later line counts, as in LyX.
    for (const other of found.keys()) if (other.startsWith(`${id} `) || id.startsWith(`${other} `)) found.delete(other);
    found.set(id, { strokes: strokes as Stroke[], keys: describe(match[2]!), command: match[3]!.replace(/\\(["\\])/g, '$1').trim() });
  }
  return [...found.values()];
}

/** "C-S-parenleft" -> "Ctrl+Shift+(" */
const SIGNS: Record<string, string> = {
  grave: '`', minus: '-', equal: '=', bracketleft: '[', bracketright: ']', backslash: '\\', semicolon: ';', apostrophe: "'", comma: ',', period: '.', slash: '/',
  asciitilde: '~', underscore: '_', plus: '+', braceleft: '{', braceright: '}', bar: '|', colon: ':', quotedbl: '"', less: '<', greater: '>', question: '?',
  exclam: '!', at: '@', numbersign: '#', dollar: '$', percent: '%', asciicircum: '^', ampersand: '&', asterisk: '*', parenleft: '(', parenright: ')',
  space: 'Space', Return: 'Enter', Left: '←', Right: '→', Up: '↑', Down: '↓',
};
const describe = (keys: string) => keys.trim().split(/\s+/).map((key) => key.replace(/^((?:~?[CMSA]-)*)(.+)$/, (_, held: string, name: string) =>
  held.replace(/~\w-/g, '').replace('C-', 'Ctrl+').replace(/[MA]-/, 'Alt+').replace('S-', 'Shift+') + (SIGNS[name] ?? (name.length === 1 ? name.toUpperCase() : name)))).join('  ');

/** The single commands of a shortcut. */
export const stepsOf = (command: string): string[] => (/^command-sequence\s/.test(command) ? command.replace(/^command-sequence\s+/, '').split(';')
  : /^command-alternatives\s/.test(command) ? [command.replace(/^command-alternatives\s+/, '').split(';')[0]!] : [command]).map((step) => step.trim()).filter(Boolean);

/** The macros in a file, as a LaTeX preamble. A LyX document keeps them in formulas; its own preamble counts too. */
export function readMacroFile(text: string): string {
  if (!/^\\begin_document/m.test(text)) {
    const inModule = [...text.matchAll(/^\s*AddToPreamble\s*$([\s\S]*?)^\s*EndPreamble\s*$/gm)].map((match) => match[1]!.trim());
    return inModule.length ? inModule.join('\n') : text.trim();
  }
  const preamble = withoutComments(/^\\begin_preamble\s*$([\s\S]*?)^\\end_preamble/m.exec(text)?.[1] ?? '').replace(/\n\s*\n/g, '\n').trim();
  const helpers = [...parseMacros(preamble).keys()];
  const macros: string[] = [];
  for (const [, , inset] of text.matchAll(/\\begin_inset FormulaMacro(\r?\n)([\s\S]*?)\\end_inset/g)) {
    const start = /^\s*\\(?:re)?newcommand\s*/.exec(inset!);
    const name = start && readArgument(inset!, start[0].length);
    if (!name || !/^\\[A-Za-z]+$/.test(name.value.trim())) continue;
    const options = /^(?:\s*\[[^\]]*\])*/.exec(inset!.slice(name.end))![0];
    const body = readArgument(inset!, name.end + options.length);
    if (!body) continue;
    // After it may come what LyX shows instead: simpler, where the real one is built with tricks of the preamble.
    const shown = readArgument(inset!, body.end)?.value.trim();
    const tricky = helpers.some((helper) => new RegExp(`\\\\${helper}(?![A-Za-z])`).test(body.value));
    macros.push(`\\newcommand{${name.value.trim()}}${options.trim()}{${(tricky && shown ? shown : body.value).replace(/\s*\n\s*/g, ' ').trim()}}`);
  }
  return [preamble, ...macros].filter(Boolean).join('\n');
}
