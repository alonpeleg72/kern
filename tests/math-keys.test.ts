import { expect, test } from 'vitest';
import { partsOf } from '../frontend/src/ui/math-keys.ts';
import { inlineMath, p, typeset } from './helpers.ts';

test.each([['\\sqrt', 1], ['\\frac', 2], ['\\hat', 1], ['\\binom', 2], ['\\alpha', 0], ['\\sum', 0], ['\\le', 0], ['\\nonsense', 0]] as const)('%s has %d parts to fill', (command, parts) => {
  expect(partsOf(command)).toBe(parts);
});
test('own commands too', () => expect(partsOf('\\norm', '\\newcommand{\\norm}[1]{\\|#1\\|}')).toBe(1));
test.each(['\\sqrt{}', 'x^{}+1', '\\frac{}{b}', '\\sqrt{\\placeholder{}}', '\\frac{\\placeholder{}}{\\placeholder{}}', '\\sum_{}^{}', '\\left(\\right)'])('unfinished %s does not break the pages', (latex) => {
  expect(typeset([p(inlineMath(latex))]).errors).toEqual([]);
});
