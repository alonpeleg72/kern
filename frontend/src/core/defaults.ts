// What is the user's own, not one document's: the preamble used in every document, and the settings new documents start with.
import type { Defaults } from '../../../shared/app.ts';
import { readMacroFile } from './lyx-files.ts';
import { parseMacros, withoutComments } from './macros.ts';
import { SETTING_FIELDS, defaultSettings, type Settings } from './settings.ts';
import type { Field } from './feature.ts';

/** These say something about one document only. */
const PERSONAL = ['title', 'date', 'latexPreamble'];
const FIELDS = (Object.values(SETTING_FIELDS).flat() as Field[]).filter(({ key }) => !PERSONAL.includes(key));

export const defaults: Defaults = { id: '', preamble: '', files: [], settings: {} };

export const isShortcutFile = (name: string) => /\.bind$/i.test(name);

let known = { files: defaults.files, typed: '', whole: '' };
/** All the LaTeX used in every document: the macro files, then what is typed in the settings. */
export function myPreamble(): string {
  if (known.files !== defaults.files || known.typed !== defaults.preamble) {
    const parts = [...defaults.files.filter(({ name }) => !isShortcutFile(name)).map(({ text }) => readMacroFile(text)), defaults.preamble];
    known = { files: defaults.files, typed: defaults.preamble, whole: parts.reduce(joinPreambles, '') };
  }
  return known.whole;
}

export function loadDefaults({ id, preamble, files, settings }: Partial<Defaults>) {
  Object.assign(defaults, { id, preamble: String(preamble ?? ''), files: files ?? [], settings: pickDefaults(settings ?? {}) });
}

/** The settings that can be a default, as far as they make sense. */
export const pickDefaults = (settings: Record<string, any>): Record<string, any> => Object.fromEntries(FIELDS
  .filter((field) => typeof settings[field.key] === typeof field.default).map(({ key }) => [key, settings[key]]));

export const newSettings = (): Settings => ({ ...defaultSettings(), ...defaults.settings });

/** One preamble after another. What the second defines anew counts, where LaTeX would refuse a second \newcommand. */
export function joinPreambles(first: string, second: string): string {
  if (!first.trim() || !second.trim()) return first.trim() ? first : second;
  const later = parseMacros(second);
  const again = [...parseMacros(first).keys()].filter((name) => later.has(name)
    && !new RegExp(`\\\\renewcommand\\*?\\s*\\{?\\s*\\\\${name}(?![A-Za-z])`).test(withoutComments(second)));
  return [first, again.map((name) => `\\let\\${name}\\undefined`).join(''), second].filter(Boolean).join('\n');
}

/** The user's preamble, then the document's. */
export const fullPreamble = ({ latexPreamble }: Pick<Settings, 'latexPreamble'>) => joinPreambles(myPreamble(), latexPreamble);

/** Settings as they are saved: with a copy of the user's preamble, so that the document also works on other computers. */
export const settingsToSave = (settings: Settings) =>
  ({ ...settings, ...(myPreamble().trim() ? { sharedPreamble: { id: defaults.id, text: myPreamble() } } : {}) });

/** Settings as read from a file. The preamble of another person becomes the document's own; the user's own is used as it is now. */
export function settingsFromFile(saved: Record<string, any> = {}): Settings {
  const { sharedPreamble: shared, ...settings } = saved;
  const result: Settings = { ...defaultSettings(), ...settings };
  if (typeof shared?.text !== 'string' || shared.id === defaults.id || shared.text === myPreamble()) return result;
  if (!result.latexPreamble.includes(shared.text)) result.latexPreamble = joinPreambles(shared.text, result.latexPreamble);
  return result;
}
