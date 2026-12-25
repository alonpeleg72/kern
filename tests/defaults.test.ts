import { beforeEach, expect, test } from 'vitest';
import { defaults, fullPreamble, joinPreambles, loadDefaults, newSettings, settingsFromFile, settingsToSave } from '../frontend/src/core/defaults.ts';
import { parseMacros } from '../frontend/src/core/macros.ts';
import { defaultSettings } from '../frontend/src/core/settings.ts';
import { buildDocument } from '../backend/latex/document.ts';

const RR = '\\newcommand{\\RR}{\\mathbb{R}}';
beforeEach(() => loadDefaults({ id: 'me', preamble: RR, settings: { fontSize: 15, title: 'no', columns: 'bad' } }));

test('new documents start with the defaults, without one document\'s own things or nonsense', () => {
  expect(newSettings()).toEqual({ ...defaultSettings(), fontSize: 15 });
});
test('my preamble is in every document, as it is now', () => {
  const file = JSON.parse(JSON.stringify(settingsToSave(defaultSettings())));
  defaults.preamble = '\\newcommand{\\RR}{\\mathbf{R}}';
  const opened = settingsFromFile(file);
  expect(opened).toEqual(defaultSettings());
  expect(parseMacros(fullPreamble(opened)).get('RR')!.body).toBe('\\mathbf{R}');
});
test("someone else's preamble comes with the document, counts there, and is added once", () => {
  const file = settingsToSave({ ...defaultSettings(), latexPreamble: '\\newcommand{\\own}{x}' });
  loadDefaults({ id: 'you', preamble: '\\newcommand{\\RR}{R}', settings: {} });
  const opened = settingsFromFile(file);
  const macros = parseMacros(fullPreamble(opened));
  expect([macros.get('RR')!.body, macros.get('own')!.body]).toEqual(['\\mathbb{R}', 'x']);
  loadDefaults({ id: 'third', preamble: '', settings: {} });
  expect(settingsFromFile({ ...opened, sharedPreamble: { id: 'me', text: RR } })).toEqual(opened);
});
test('a file without any of this', () => expect(settingsFromFile({ fontSize: 9 })).toEqual({ ...defaultSettings(), fontSize: 9 }));
test('LaTeX is not asked to define a command twice', () => {
  expect(joinPreambles(RR, '\\newcommand{\\RR}{R}')).toContain('\\let\\RR\\undefined');
  expect(joinPreambles(RR, '\\renewcommand{\\RR}{R}')).not.toContain('\\let');
  expect(buildDocument({ preamble: joinPreambles(RR, ''), body: 'x', width: 1 }, 'bundled')).toContain(RR);
});
