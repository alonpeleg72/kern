// Does what a LyX shortcut says: one LyX command after another, in a formula or in the text.
import type { Editor } from '@tiptap/core';
import type { MathfieldElement } from 'mathlive';
import { fullPreamble } from '../core/defaults.ts';
import type { Action } from '../core/feature.ts';
import { delimiters, foldScripts, insertTemplate, readAligned, splitAtRelation, writeAligned } from '../core/lyx-insert.ts';
import { stepsOf } from '../core/lyx-files.ts';
import { parseMacros } from '../core/macros.ts';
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

interface Atom { type: string; parent?: Atom; parentBranch?: unknown }
interface Model { position: number; atoms: Atom[] }
const modelOf = (field: MathfieldElement) => (field as unknown as { _mathfield: { model: Model } })._mathfield.model;
const atTop = (field: MathfieldElement) => { const model = modelOf(field); const atom = model.atoms[model.position]; return !atom?.parent || atom.parent.type === 'root'; };

/** Where the parts of the thing around a place begin, and which of them the place is in. */
function cellsAround(field: MathfieldElement, position = field.position): { starts: number[]; at: number } {
  const { atoms } = modelOf(field);
  const here = atoms[position];
  const parent = here?.parent;
  if (!parent || parent.type === 'root') return { starts: [], at: -1 };
  const starts = atoms.flatMap((atom, at) => (atom.type === 'first' && atom.parent === parent ? [at] : []));
  return { starts, at: starts.findIndex((start) => String(atoms[start]!.parentBranch) === String(here.parentBranch)) };
}
function toCell(field: MathfieldElement, by: number): boolean {
  const { starts, at } = cellsAround(field);
  const next = at < 0 ? undefined : starts[at + by];
  if (next !== undefined) field.position = next;
  return next !== undefined;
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
  let inserted: number | null = null;
  /** The last insertion was one of the user's commands, written out: its first empty part is already chosen. */
  let writtenOut = false;

  const openFormula = async (type: 'mathInline' | 'mathBlock', latex?: string) => {
    const before = activeField();
    insertFormula(editor, type, latex);
    if (!await until(() => !!activeField() && activeField() !== before)) throw new Error('The formula could not be opened');
    await nextFrame();
  };
  const insert = async (field: MathfieldElement, template: string) => {
    if (field.mode === 'text') field.executeCommand(['switchMode', 'math']);
    const { ranges } = field.selection;
    const start = Math.min(...ranges.flat());
    const selected = !field.selectionIsCollapsed;
    const structured = /[{^_]|\\left/.test(template);
    field.insert(template, { format: 'latex', focus: true, selectionMode: 'placeholder' });
    await nextFrame();
    const waiting = !field.selectionIsCollapsed || (template.includes('#?') || (!selected && template.includes('#0')));
    inserted = structured && !waiting ? start : null;
    return { selected, start, structured };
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
    const run = (action: string) => field!.executeCommand(action as 'moveUp');
    /** Before moving about: into the first part of what was just inserted, where LyX has its cursor. */
    const enter = () => { if (inserted !== null) field!.position = inserted + 1; inserted = null; };
    const top = () => atTop(field!);

    if (name === 'kern-remember') { kept = field.value; continue; }
    if (name === 'kern-recall') { field.insert(kept, { format: 'latex', selectionMode: 'after' }); continue; }
    if (name === 'kern-repeat') {
      const rows = readAligned(field.value) ?? readAligned(`\\begin{aligned}${splitAtRelation(field.value)}\\end{aligned}`);
      const last = rows?.at(-1);
      if (!rows || !last) continue;
      rows.push(given === 'whole' ? [...last] : last.map((cell, at) => (at === last.length - 1 ? cell : '{}')));
      field.value = writeAligned(rows);
      field.dispatchEvent(new Event('input'));
      await nextFrame();
      field.position = field.lastOffset - 1;
      continue;
    }
    if (name === 'math-template') { await insert(field, given); continue; }
    if (name === 'math-insert' && given === '^') { run('moveToSuperscript'); continue; }
    if (name === 'math-insert' || name === 'math-delim') {
      const preamble = fullPreamble(state.settings);
      const font = /^\\(math[a-z]+|boldsymbol|bm)(\{\s*\})?$/.exec(given)?.[1];
      if (name === 'math-insert' && font && field.selectionIsCollapsed && startFont(field, font)) continue;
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
      if (after && !selected) run('moveToNextPlaceholder');
      // LyX is in the first part of the new thing; here the first empty one is chosen, which matters only if the cursor moves on.
      if (!writtenOut && /^(cell|char|line|up|down)/.test(steps[i + 1] ?? '') && /[{&]/.test(template)) {
        inserted = null;
        // For LyX, what carries a script is a part of its own.
        const script = steps[i + 1] === 'cell-forward' && /^(\\[A-Za-z]+|[A-Za-z])[_^]/.test(template);
        const inScript = modelOf(field).atoms.findIndex((atom, at) => at > start && atom.type === 'first' && /^su(b|per)script$/.test(String(atom.parentBranch)));
        field.position = script && inScript > 0 ? inScript : start + 1;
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
        const before = field.position;
        run(extend ? (back ? 'extendToGroupStart' : 'extendToGroupEnd') : back ? 'moveToGroupStart' : 'moveToGroupEnd');
        if (!extend && field.position === before && !top()) run(back ? 'moveBeforeParent' : 'moveAfterParent');
      } else if (unit === 'word') run(extend ? (back ? 'extendToPreviousWord' : 'extendToNextWord') : back ? 'moveToPreviousWord' : 'moveToNextWord');
      else run(extend ? (back ? 'extendSelectionBackward' : 'extendSelectionForward') : back ? 'moveToPreviousChar' : 'moveToNextChar');
      await nextFrame();
      continue;
    }
    if (name === 'cell-forward' || name === 'cell-backward') {
      enter();
      if (!toCell(field, name === 'cell-forward' ? 1 : -1) && !top()) run(name === 'cell-forward' ? 'moveAfterParent' : 'moveBeforeParent');
      await nextFrame();
      continue;
    }
    switch (name) {
      case 'escape':
        if (inserted !== null) { inserted = null; if (!field.selectionIsCollapsed) field.position = field.selection.ranges.at(-1)![1]; }
        else if (!field.selectionIsCollapsed && top() && steps[i - 1]?.startsWith('textstyle')) { field.position = Math.max(...field.selection.ranges.flat()); startFont(field, ''); }
        else if (top()) { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })); await until(() => activeField() !== field); }
        else run('moveAfterParent');
        break;
      case 'math-superscript': inserted = null; run('moveToSuperscript'); break;
      case 'math-subscript': inserted = null; run('moveToSubscript'); break;
      case 'kern-scripts': inserted = null; await insert(field, '_{#?}^{#?}'); break;
      case 'math-matrix': {
        const [rows = 2, columns = 2] = given.split(/\s+/).map(Number);
        await insert(field, `\\begin{pmatrix}${Array(columns || 2).fill(Array(rows || 2).fill('#?').join(' & ')).join('\\\\ ')}\\end{pmatrix}`);
        break;
      }
      case 'math-space': case 'space-insert': field.insert('\\ ', { format: 'latex' }); break;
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
          activeField()!.position = activeField()!.lastOffset;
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
          field.value = `\\begin{${kind}}${kind === 'aligned' ? splitAtRelation(field.value) : field.value || '\\placeholder{}'}\\end{${kind}}`;
          field.dispatchEvent(new Event('input'));
          await nextFrame();
          // LyX stays in the first column when it makes columns; to go on in a new row it does not matter.
          const second = cellsAround(field, 1).starts[1];
          field.position = second ? second - 1 : field.lastOffset - 1;
        }
        if (name === 'newline-insert') run('addRowAfter');
        else if (given === 'append-column' && steps.length > 1) {
          // LyX stays where it is.
          const { starts, at } = cellsAround(field);
          const rows = readAligned(field.value);
          const columns = rows?.[0]?.length ?? Math.max(1, Math.round(starts.length / field.value.split('\\\\').length));
          // The formula editor itself stops at two columns here.
          if (rows) {
            field.value = writeAligned(rows.map((row) => [...row.slice(0, at % columns + 1), '', ...row.slice(at % columns + 1)]));
            field.dispatchEvent(new Event('input'));
          } else run('addColumnAfter');
          await nextFrame();
          field.position = cellsAround(field).starts[at + Math.floor(at / columns)] ?? field.position;
        } else if (name === 'tabular-feature') run({ 'append-row': 'addRowAfter', 'append-column': 'addColumnAfter', 'delete-row': 'removeRow', 'delete-column': 'removeColumn' }[given] ?? 'moveToNextPlaceholder');
        break;
      }
      case 'up': case 'down': {
        const before = field.position;
        run(name === 'up' ? 'moveUp' : 'moveDown');
        // Between two parts that are not one above the other for the formula editor.
        if (field.position === before && !top()) toCell(field, name === 'up' ? -1 : 1);
        break;
      }
      case 'copy': case 'cut': {
        clip = field.getValue(field.selection, 'latex');
        if (steps.length === 1) document.execCommand(name);
        else if (name === 'cut' && !field.selectionIsCollapsed) run('deleteBackward');
        break;
      }
      case 'paste': if (steps.length === 1) document.execCommand('paste'); else field.insert(clip, { format: 'latex', selectionMode: 'after' }); break;
      // All of what is there, also if it has parts.
      case 'char-delete-backward': if (steps.length > 1 && field.selectionIsCollapsed) run('extendSelectionBackward'); run('deleteBackward'); break;
      case 'char-delete-forward': run('deleteForward'); break;
      case 'word-delete-backward': run('deletePreviousWord'); break;
      case 'word-delete-forward': run('deleteNextWord'); break;
      case 'line-delete-forward': run('deleteToGroupEnd'); break;
      case 'self-insert': field.insert(given, { format: 'latex' }); break;
      case 'undo': case 'redo': run(name); break;
      case 'textstyle-update': case 'textstyle-apply': {
        const color = /(?:^|\s)color\s*(\w+)/.exec(given)?.[1];
        const bold = /(?:^|\s)series (1|bold)/.test(given);
        const colour = color && (COLOURS[+color] ?? color);
        const styles = { ...(color ? { color: colour ? HEX[colour]! : 'none' } : {}), ...(bold ? { variantStyle: 'bold' as const } : {}) };
        field.applyStyle(styles, { operation: 'set' });
        break;
      }
      case 'font-bold': field.applyStyle({ variantStyle: 'bold' }); break;
      case 'font-ital': field.applyStyle({ variantStyle: 'italic' }); break;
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
