// Does what a LyX shortcut says: one LyX command after another, in a formula or in the text.
import type { Editor } from '@tiptap/core';
import { fullPreamble } from '../core/defaults.ts';
import type { Action } from '../core/feature.ts';
import { delimiters, foldScripts, insertTemplate, readAligned, splitAtRelation, writeAligned } from '../core/lyx-insert.ts';
import { stepsOf } from '../core/lyx-files.ts';
import { parseMacros } from '../core/macros.ts';
import type { MathField, Place } from '../math/field.ts';
import { state } from '../core/state.ts';
import { ENVIRONMENTS } from '../features/environments.ts';
import { insertFormula } from '../features/math.ts';
import { blockAttr, setBlock } from '../features/text.ts';
import { promptForm, toast } from './dialog.ts';
import { activeField } from './math-bar.ts';
import { isKnown, partsOf, startFont } from './math-keys.ts';
import { lyxZoom } from './zoom.ts';

/** By LyX's numbers. */
const COLOURS = ['', 'black', 'white', 'blue', 'brown', 'cyan', 'darkgray', 'gray', 'green', 'lightgray', 'lime', 'magenta', 'olive', 'orange', 'pink', 'purple', 'red', 'teal', 'violet', 'yellow'];
const HEX: Record<string, string> = {
  black: '#000000', white: '#ffffff', blue: '#0000ff', brown: '#bf8040', cyan: '#00ffff', darkgray: '#404040', gray: '#808080', green: '#00ff00', lightgray: '#bfbfbf', lime: '#bfff00',
  magenta: '#ff00ff', olive: '#808000', orange: '#ff8000', pink: '#ffbfbf', purple: '#bf0040', red: '#ff0000', teal: '#008080', violet: '#800080', yellow: '#ffff00',
};
const HEADINGS: Record<string, number> = { part: 1, chapter: 1, section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 4 };

/** Into the first part of what is at a place. */
function goInto(field: MathField, { cell, index }: Place) {
  const part = cell.atoms.slice(index).find((atom) => atom.cells.length)?.cells[0];
  if (part) field.go(part, 0);
}

type Where = { editor: Editor; actions: Action[] };
/** What there is for a command in the text, or undefined. */
function inText(step: string, { editor, actions }: Where): (() => unknown) | undefined {
  const [name = '', ...rest] = step.split(/\s+/);
  const given = rest.join(' ');
  const action = (label: string) => { const found = actions.find((one) => one.label === label); return found && (() => { found.run(editor); }); }; // may wait for the user: not waited for
  const select = (extend: boolean, direction: string, unit: string) => () => { getSelection()?.modify(extend ? 'extend' : 'move', direction, unit); };
  const moving = /^(char|word|line)-(left|right|backward|forward|begin|end)(-select)?$/.exec(name);
  if (moving) {
    const [, unit, way, extend] = moving as unknown as [string, string, string, string | undefined];
    return select(!!extend, way === 'begin' ? 'backward' : way === 'end' ? 'forward' : way, unit === 'char' ? 'character' : unit === 'line' ? 'lineboundary' : 'word');
  }
  if (/^(up|down)(-select)?$/.test(name)) return select(name.endsWith('select'), name.startsWith('up') ? 'backward' : 'forward', 'line');
  const chain = () => editor.chain().focus();
  switch (name) {
    case 'layout': case 'layout-toggle': case 'layout-paragraph': {
      const layout = given.replace(/^"|"$/g, '').replace(/\*$|\s*\(.*\)$/, '').toLowerCase();
      if (/^(standard|plain layout)$/.test(layout)) return () => { if (editor.isActive('environment')) chain().lift('environment').run(); else chain().clearNodes().run(); };
      if (layout in HEADINGS) return () => chain().setHeading({ level: HEADINGS[layout] as 1 }).run();
      if (layout === 'enumerate') return () => { if (!editor.isActive('orderedList')) chain().toggleOrderedList().run(); };
      if (layout === 'itemize') return () => { if (!editor.isActive('bulletList')) chain().toggleBulletList().run(); };
      if (/^(quote|quotation)$/.test(layout)) return action('Quote');
      if (/^(lyx-code|verbatim)$/.test(layout)) return action('Code box');
      const kind = layout === 'fact' ? 'proposition' : layout === 'conjecture' ? 'claim' : layout;
      return kind in ENVIRONMENTS ? () => (editor.isActive('environment') ? chain().updateAttributes('environment', { kind }).run() : chain().wrapIn('environment', { kind }).run()) : undefined;
    }
    case 'textstyle-update': case 'textstyle-apply': {
      const color = /(?:^|\s)color\s*(\w+)/.exec(given)?.[1];
      const series = /(?:^|\s)series (\w+)/.exec(given)?.[1];
      const shape = /(?:^|\s)shape (\w+)/.exec(given)?.[1];
      const colour = color && (COLOURS[+color] ?? (color in HEX ? color : ''));
      return color || series || shape ? () => {
        const edit = chain();
        if (color) { if (colour) edit.setColor(HEX[colour]!); else edit.unsetColor(); }
        if (series) { if (/^(1|bold)$/.test(series)) edit.setBold(); else edit.unsetBold(); }
        if (shape) { if (/^(1|italic)$/.test(shape)) edit.setItalic(); else edit.unsetItalic(); }
        edit.run();
      } : undefined;
    }
    case 'font-bold': return action('Bold');
    case 'font-ital': case 'font-emph': return action('Italic');
    case 'font-underline': return action('Underline');
    case 'font-strikeout': return action('Strikethrough');
    case 'font-typewriter': return () => chain().toggleCode().run();
    case 'font-default': return () => chain().unsetAllMarks().run();
    case 'paragraph-break': case 'break-paragraph': return () => editor.commands.keyboardShortcut('Enter');
    case 'newline-insert': return () => chain().setHardBreak().run();
    case 'newpage-insert': return action('Page break');
    case 'depth-increment': return () => { if (!chain().sinkListItem('listItem').run()) action('Increase indent')?.(); };
    case 'depth-decrement': return () => { if (!chain().liftListItem('listItem').run()) action('Decrease indent')?.(); };
    case 'space-insert': case 'self-insert': return () => chain().insertContent({ type: 'text', text: name === 'self-insert' ? given || ' ' : /protected|normal/.test(given) ? '\u00a0' : ' ' }).run();
    case 'char-delete-backward': return () => editor.commands.keyboardShortcut('Backspace');
    case 'char-delete-forward': return () => editor.commands.keyboardShortcut('Delete');
    case 'word-delete-backward': return () => { getSelection()?.modify('extend', 'backward', 'word'); setTimeout(() => editor.commands.deleteSelection()); };
    case 'word-delete-forward': return () => { getSelection()?.modify('extend', 'forward', 'word'); setTimeout(() => editor.commands.deleteSelection()); };
    case 'line-delete-forward': return () => { getSelection()?.modify('extend', 'forward', 'lineboundary'); setTimeout(() => editor.commands.deleteSelection()); };
    case 'cut': case 'copy': case 'paste': return () => document.execCommand(name);
    case 'clipboard-paste': case 'clipboard-paste-simple': return () => document.execCommand('paste');
    case 'undo': case 'redo': return () => chain()[name]().run();
    case 'footnote-insert': return action('Footnote');
    case 'href-insert': return action('Link…');
    case 'listing-insert': return action('Code box');
    case 'box-insert': return action('Text box');
    case 'ert-insert': return action('LaTeX (TikZ, any package)');
    case 'tabular-insert': return action('Table…');
    case 'float-insert': return action(/table/.test(given) ? 'Table float' : /algorithm|listing/.test(given) ? 'Listing float' : 'Figure float');
    case 'dialog-show-new-inset': return action({ ref: 'Cross-reference…', graphics: 'Image…', citation: 'Citation…', href: 'Link…' }[given] ?? '');
    case 'dialog-show': case 'dialog-toggle': return action({ findreplace: 'Find and replace…', findreplaceadv: 'Find and replace…', toc: 'Go to…', statistics: 'Count words' }[given.split(' ')[0]!] ?? '');
    case 'word-find-forward': case 'word-find': return action('Find the next one');
    case 'word-find-backward': return action('Find the one before');
    case 'command-execute': return action('All commands…');
    case 'paragraph-move-up': return action('Move paragraph up');
    case 'paragraph-move-down': return action('Move paragraph down');
    case 'word-upcase': return action('UPPER CASE');
    case 'word-lowcase': return action('lower case');
    case 'word-capitalize': return action('Capitals At The Beginning');
    case 'label-insert': return () => {
      const label = [...document.querySelectorAll('label')].find((one) => one.offsetParent && /^Label/.test(one.textContent ?? ''));
      const input = label?.querySelector('input') ?? (label?.htmlFor ? document.getElementById(label.htmlFor) : null);
      if (input) input.focus(); else toast('Put the cursor in a heading, a theorem, a formula or a figure: these can have a label.');
    };
    case 'paragraph-params': {
      const align = /\\align (\w+)/.exec(given)?.[1];
      return align && { center: 1, left: 1, right: 1, block: 1, default: 1 }[align] ? () => {
        const wanted = align === 'center' ? 'center' : align === 'block' ? 'justify' : align === 'right' ? 'end' : null;
        if (blockAttr(editor, 'align') !== wanted) setBlock(editor, { align: wanted });
      } : undefined;
    }
    case 'tabular-feature': {
      const command = ({ 'append-row': 'addRowAfter', 'delete-row': 'deleteRow', 'append-column': 'addColumnAfter', 'delete-column': 'deleteColumn' } as const)[given];
      return command && (() => chain()[command]().run());
    }
    case 'cell-forward': return () => chain().goToNextCell().run();
    case 'cell-backward': return () => chain().goToPreviousCell().run();
    case 'escape': case 'inset-settings': case 'language': return () => {}; // The options are always shown, and Kern sees by itself what language it is.
    default: return undefined;
  }
}

const IN_FORMULA = /^(math-insert|math-delim|math-display|math-mode|math-superscript|math-subscript|math-matrix|math-mutate|math-space|math-template|kern-.*)$/;
/** Whether Kern has something for every step of a shortcut. */
export const isSupported = (command: string, where: Where): boolean => {
  if (lyxZoom(command)) return true;
  const steps = stepsOf(command);
  // Breaking a line inside a bracket: too far from how formulas are edited here.
  if (/newline-insert[\s\S]*char-forward-select/.test(command)) return false;
  return steps.length > 0 && steps.every((step) => {
    const [name = '', ...rest] = step.split(/\s+/);
    if (name === 'math-mutate') return /^(align|gather|eqnarray|multline|alignat|flalign)/.test(rest.join(' '));
    return IN_FORMULA.test(name) || !!inText(step, where);
  });
};

/** Commands of formulas in a shortcut that neither the user's files nor LaTeX define. */
export function missingCommands(command: string): string[] {
  const preamble = fullPreamble(state.settings);
  const macros = parseMacros(preamble);
  const used = stepsOf(command).filter((step) => step.startsWith('math-insert ')).flatMap((step) => step.match(/\\(?:[A-Za-z]+|.)/g) ?? []).filter((name) => /[A-Za-z]$/.test(name));
  return [...new Set(used)].filter((name) => !/^\\(left|right|begin|end|limits|hline|color|text)$/.test(name) && !macros.has(name.slice(1))
    && insertTemplate(name, preamble, () => 0) === name && !isKnown(name, preamble));
}

const nextFrame = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const until = async (test: () => boolean) => { for (let i = 0; i < 60 && !test(); i++) await new Promise((resolve) => { setTimeout(resolve, 10); }); return test(); };

export async function runLyx(command: string, where: Where): Promise<void> {
  const zoom = lyxZoom(command);
  if (zoom) { zoom(); return; } // the cursor stays where it is
  const { editor } = where;
  const missing = missingCommands(command);
  if (missing.length) { toast(`${missing.join(', ')} is not defined. Add the LyX file with your macros, or define it in Document › LaTeX preamble.`, 'error'); return; }
  let clip = '';
  let kept = '';
  /** Where the last insertion began, while the cursor is behind it. In LyX it is still inside. */
  let inserted: Place | null = null;
  /** The last insertion was one of the user's commands, written out: its first empty part is already chosen. */
  let writtenOut = false;

  const openFormula = async (type: 'mathInline' | 'mathBlock', latex?: string) => {
    const before = activeField();
    // At once when it takes the cursor: the next key may already be on its way.
    const opened = new Promise<boolean>((resolve) => {
      const done = (well: boolean) => { document.removeEventListener('focusin', look); clearTimeout(late); resolve(well); };
      const look = () => { if (activeField() && activeField() !== before) done(true); };
      const late = setTimeout(() => done(false), 1000);
      document.addEventListener('focusin', look);
    });
    insertFormula(editor, type, latex);
    if (!await opened) throw new Error('The formula could not be opened');
  };
  const insert = async (field: MathField, template: string) => {
    if (field.pending !== null) field.finish();
    if (field.mode === 'text') field.out();
    const { selected } = field;
    const { cell, from } = field.range();
    const start = { cell, index: from };
    const structured = /[{^_]|\\left/.test(template);
    field.insert(template);
    await nextFrame();
    const waiting = template.includes('#?') || (!selected && template.includes('#0'));
    inserted = structured && !waiting ? start : null;
    return { selected, start };
  };

  const steps = foldScripts(stepsOf(command));
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    const [name = ''] = step.split(/\s+/);
    const given = step.slice(name.length).trim();
    let field = activeField();
    if (!field) {
      if (name === 'math-display') { await openFormula('mathBlock'); continue; }
      if (!IN_FORMULA.test(name)) { await inText(step, where)?.(); await nextFrame(); await nextFrame(); continue; }
      await openFormula('mathInline');
      field = activeField()!;
      if (name === 'math-mode') continue;
    }
    /** Before moving about: into the first part of what was just inserted, where LyX has its cursor. */
    const enter = () => { if (inserted) goInto(field!, inserted); inserted = null; };
    const top = () => field!.atTop;

    if (name === 'kern-remember') { kept = field.value; continue; }
    if (name === 'kern-recall') { field.insert(kept, true); continue; }
    if (name === 'kern-repeat') {
      const rows = readAligned(field.value) ?? readAligned(`\\begin{aligned}${splitAtRelation(field.value)}\\end{aligned}`);
      const last = rows?.at(-1);
      if (!rows || !last) continue;
      rows.push(given === 'whole' ? [...last] : last.map((cell, at) => (at === last.length - 1 ? cell : '{}')));
      field.replace(writeAligned(rows));
      const end = field.root.atoms[0]!.cells.at(-1)!;
      field.go(end, end.atoms.length);
      continue;
    }
    if (name === 'math-template') { await insert(field, given); continue; }
    if (name === 'math-insert' && given === '^') { field.toScript(true); continue; }
    if (name === 'math-insert' || name === 'math-delim') {
      const preamble = fullPreamble(state.settings);
      const font = /^\\(math[a-z]+|boldsymbol|bm)(\{\s*\})?$/.exec(given)?.[1];
      if (name === 'math-insert' && font && startFont(field, font)) continue;
      const macro = /^\\[A-Za-z]+$/.test(given) ? parseMacros(preamble).get(given.slice(1)) : undefined;
      writtenOut = !!macro?.args || /^\\(nicefrac|cancelto)$/.test(given);
      let template = name === 'math-delim' ? delimiters(given) : insertTemplate(given, preamble, (own) => partsOf(own, preamble));
      const repeated = macro ? Array.from({ length: macro.args }, (_, at) => macro.body.split(`#${at + 1}`).length > 2) : [];
      if (macro && repeated.some(Boolean)) {
        // A part used in several places is asked for once.
        const own = field;
        const values = await promptForm(given, repeated.map((_, at) => ({ key: String(at), label: `Part ${at + 1}, as in a formula`, type: 'text' as const, default: '' })), {}, 'Insert');
        own.focus();
        if (!values) return;
        template = macro.body.replace(/#(\d)/g, (_, digit: string) => `{${String(values[+digit - 1] ?? '').trim()}}`).replace(/\{([A-Za-z0-9]?)\}(?![\^_])/g, '$1 ');
      }
      // Scripts belong to what was inserted.
      let after = false;
      if (name === 'math-delim' && steps[i + 1] === 'escape' && steps[i + 2] === 'kern-scripts') { template += '_{#?}^{#?}'; i += 2; after = true; }
      else if (name === 'math-insert' && steps[i + 1] === 'kern-scripts') { template += '_{#?}^{#?}'; i++; }
      else if (name === 'math-insert' && steps[i + 1] === 'math-subscript' && !template.includes('#')) { template += '_{#?}'; i++; }
      const { selected, start } = await insert(field, template);
      if (after && !selected) field.nextEmpty();
      // LyX is in the first part of the new thing; here the first empty one is chosen, which matters only if the cursor moves on.
      if (!writtenOut && /^(cell|char|line|up|down)/.test(steps[i + 1] ?? '') && /[{&]/.test(template)) {
        inserted = null;
        // For LyX, what carries a script is a part of its own.
        const script = steps[i + 1] === 'cell-forward' && /^(\\[A-Za-z]+|[A-Za-z])[_^]/.test(template);
        goInto(field, start);
        if (script) i++;
      }
      continue;
    }
    // The parts of a written-out command are walked with Tab, not by LyX's way through its boxes.
    if (writtenOut && /^(cell|char)-(back|for)ward$/.test(name)) continue;
    const moving = /^(char|word|line)-(left|right|backward|forward|begin|end)(-select)?$/.exec(name);
    if (moving) {
      const [, unit, way, extend] = moving as unknown as [string, string, string, string | undefined];
      const back = /left|backward|begin/.test(way);
      if (!extend || unit === 'char') enter(); else inserted = null;
      if (unit === 'line') {
        const edge = back ? 0 : field.cell.atoms.length;
        if (!extend && field.index === edge && !top()) field.out(back); else field.go(field.cell, edge, !!extend);
      } else if (unit === 'word') field.word(back, !!extend);
      else field.step(back, !!extend);
      await nextFrame();
      continue;
    }
    if (name === 'cell-forward' || name === 'cell-backward') {
      enter();
      if (!field.toPart(name === 'cell-forward' ? 1 : -1, false)) field.out(name === 'cell-backward');
      await nextFrame();
      continue;
    }
    switch (name) {
      case 'escape':
        if (inserted) { inserted = null; if (field.selected) field.go(field.range().cell, field.range().to); }
        else if (field.selected && top() && steps[i - 1]?.startsWith('textstyle')) field.go(field.range().cell, field.range().to);
        else if (top()) { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })); await until(() => activeField() !== field); }
        else field.out();
        break;
      case 'math-superscript': inserted = null; field.toScript(true); break;
      case 'math-subscript': inserted = null; field.toScript(false); break;
      case 'kern-scripts': inserted = null; await insert(field, '_{#?}^{#?}'); break;
      case 'math-matrix': {
        const [rows = 2, columns = 2] = given.split(/\s+/).map(Number);
        await insert(field, `\\begin{pmatrix}${Array(columns || 2).fill(Array(rows || 2).fill('#?').join(' & ')).join('\\\\ ')}\\end{pmatrix}`);
        break;
      }
      case 'math-space': case 'space-insert': field.insert('\\ '); break;
      case 'math-mode': break;
      case 'math-display': {
        // By itself it displays this formula; as a step of something longer, it begins another.
        const inline = steps.length === 1 ? field.closest('.math-inline') : null;
        let place = -1;
        if (inline) editor.state.doc.descendants((node, pos) => { if (node.type.name === 'mathInline' && editor.view.nodeDOM(pos) === inline) place = pos; });
        if (place >= 0) {
          const latex = field.value;
          editor.commands.deleteRange({ from: place, to: place + 1 });
          await openFormula('mathBlock', latex);
          const now = activeField()!;
          now.go(now.root, now.root.atoms.length);
        } else {
          field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
          await until(() => activeField() !== field);
          await openFormula('mathBlock');
        }
        break;
      }
      case 'newline-insert': case 'math-mutate': case 'tabular-feature': {
        if (!/\\begin\{/.test(field.value)) {
          if (name === 'tabular-feature' && given.startsWith('delete')) break;
          const kind = given.startsWith('gather') ? 'gathered' : 'aligned';
          field.replace(`\\begin{${kind}}${kind === 'aligned' ? splitAtRelation(field.value) : field.value || '\\placeholder{}'}\\end{${kind}}`);
          // LyX stays in the first column when it makes columns; to go on in a new row it does not matter.
          const first = field.root.atoms[0]!.cells[0]!;
          field.go(first, first.atoms.length);
        }
        if (name === 'newline-insert') field.addRow();
        else if (given === 'append-column' && steps.length > 1) {
          // LyX stays where it is.
          const { at, atom } = field.arrayHere() ?? {};
          const columns = atom?.columns ?? 1;
          field.addColumn();
          if (atom) field.go(atom.cells[at! + Math.floor(at! / columns)]!, 0);
        } else if (name === 'tabular-feature') { if (given === 'append-row') field.addRow(); else if (given === 'append-column') field.addColumn(); else if (given === 'delete-row') field.removeRow(); else if (given === 'delete-column') field.removeColumn(); }
        break;
      }
      case 'up': case 'down': {
        field.vertical(name === 'up');
        break;
      }
      case 'copy': case 'cut': {
        clip = field.getValue(field.selection);
        if (steps.length === 1) document.execCommand(name);
        else if (name === 'cut' && field.selected) field.backspace();
        break;
      }
      case 'paste': if (steps.length === 1) document.execCommand('paste'); else field.insert(clip, true); break;
      // All of what is there, also if it has parts.
      case 'char-delete-backward': if (steps.length > 1 && !field.selected) field.step(true, true); field.backspace(); break;
      case 'char-delete-forward': field.delete(); break;
      case 'word-delete-backward': field.deleteTo(() => field.word(true, true)); break;
      case 'word-delete-forward': field.deleteTo(() => field.word(false, true)); break;
      case 'line-delete-forward': field.deleteTo(() => field.go(field.cell, field.cell.atoms.length, true)); break;
      case 'self-insert': field.insert(given); break;
      case 'undo': case 'redo': field.history(name); break;
      case 'textstyle-update': case 'textstyle-apply': {
        const color = /(?:^|\s)color\s*(\w+)/.exec(given)?.[1];
        const bold = /(?:^|\s)series (1|bold)/.test(given);
        const colour = color && (COLOURS[+color] ?? color);
        if (color) field.dress(colour && HEX[colour] ? `\\textcolor{${HEX[colour]}}{#0}` : '');
        if (bold) field.dress('\\boldsymbol{#0}');
        break;
      }
      case 'font-bold': field.dress('\\boldsymbol{#0}'); break;
      case 'font-ital': field.dress('\\mathit{#0}'); break;
      default:
        // Something of the text: behind the formula.
        if (!/^(inset-settings|language|depth-.*|layout|paragraph-params|label-insert)$/.test(name)) {
          field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
          await until(() => activeField() !== field);
        }
        await inText(step, where)?.();
    }
    inserted = null;
    await nextFrame();
  }
}
