// Every feature of the editor. To add one: write a file like these and list it here.
import type { Feature } from '../core/feature.ts';
import { boxes } from './boxes.ts';
import { code } from './code.ts';
import { drawing } from './drawing.ts';
import { editing } from './editing.ts';
import { environments } from './environments.ts';
import { figures } from './figures.ts';
import { layout } from './layout.ts';
import { lists } from './lists.ts';
import { math } from './math.ts';
import { notes } from './notes.ts';
import { references } from './references.ts';
import { symbols } from './symbols.ts';
import { tables } from './tables.ts';
import { text } from './text.ts';

export const features: Feature[] = [
  text, lists, math, code, boxes, environments, references, figures, tables, drawing, symbols, layout, notes, editing,
];
