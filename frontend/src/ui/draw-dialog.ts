// Drawing by hand. Produces shapes, or CeTZ code when the user prefers to write it.
import { centre, radius, shapesToCetz, type Point, type Shape } from '../core/shapes.ts';
import { escapeText } from '../core/typst.ts';
import { latexToTypst, normalizeLatex } from '../core/latex.ts';
import { TEMPLATES } from './draw-templates.ts';
import { buttons, openDialog } from './dialog.ts';
import { h } from './dom.ts';
import { createControl } from './form.ts';

const WIDTH = 16;
const HEIGHT = 9;
const SNAP = 0.25;
const TOOLS = [['select', '⬚ Select'], ['line', '╱ Line'], ['arrow', '↗ Arrow'], ['pen', '✎ Pen'], ['rect', '▭ Rectangle'], ['circle', '◯ Circle'], ['text', 'T Text']] as const;
type Tool = (typeof TOOLS)[number][0];
export interface DrawingData { code: string; shapes: Shape[] | null }

const rich = (text: string) => text.split(/(\$[^$]+\$)/).map((part, i) => {
  if (i % 2 === 0) return escapeText(part);
  const typst = latexToTypst(normalizeLatex(part.slice(1, -1)));
  return typst === null ? escapeText(part) : `$${typst}$`;
}).join('');

function svg(tag: string, attrs: Record<string, string | number>, text?: string) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  if (text) element.textContent = text;
  return element;
}

function shapeElement(shape: Shape, selected: boolean): SVGElement {
  const points = shape.points.map(([x, y]) => [x, HEIGHT - y] as Point);
  const style = {
    stroke: selected ? '#1c66dc' : shape.stroke || '#000', 'stroke-width': shape.thickness * 0.045 + (selected ? 0.05 : 0),
    fill: shape.fill || 'none', ...(shape.dashed ? { 'stroke-dasharray': '0.2 0.13' } : {}),
  };
  const group = svg('g', {});
  if (shape.kind === 'rect') {
    const [[ax, ay], [bx, by]] = points as [Point, Point];
    group.append(svg('rect', { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(ax - bx), height: Math.abs(ay - by), ...style }));
  } else if (shape.kind === 'circle') {
    group.append(svg('circle', { cx: points[0]![0], cy: points[0]![1], r: radius(shape.points), ...style }));
  } else if (shape.kind !== 'text') {
    const path = points.map((point) => point.join(',')).join(' ');
    group.append(svg('polyline', { points: path, stroke: 'transparent', 'stroke-width': 0.4, fill: 'none' })); // easier to hit
    group.append(svg('polyline', { points: path, ...style, fill: 'none' }));
    if (shape.kind === 'arrow') {
      const [[ax, ay], [bx, by]] = points.slice(-2) as [Point, Point];
      const angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
      group.append(svg('path', { d: 'M0 0L-.35 .14L-.35 -.14Z', fill: style.stroke, transform: `translate(${bx} ${by}) rotate(${angle})` }));
    }
  }
  if (shape.text) {
    const [x, y] = centre(shape);
    group.append(svg('text', { x, y: HEIGHT - y, 'font-size': 0.45, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: selected ? '#1c66dc' : '#000' }, shape.text));
  }
  return group;
}

export function openDrawDialog(initial: DrawingData): Promise<DrawingData | null> {
  let shapes: Shape[] = structuredClone(initial.shapes ?? []);
  let byHand = initial.shapes !== null;
  let tool: Tool = shapes.length ? 'select' : 'line';
  let selected = -1;
  const history: Shape[][] = [];
  const style = { stroke: '#000000', fill: '', thickness: 1, dashed: false };

  return openDialog<DrawingData>('Drawing', (close) => {
    const canvas = svg('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'canvas', tabindex: 0 }) as SVGSVGElement;
    const code = h('textarea', { rows: 16, dir: 'ltr', spellcheck: 'false', value: initial.code, placeholder: 'CeTZ code, e.g.  circle((0, 0), radius: 1)' });
    const remember = () => void history.push(structuredClone(shapes));

    const draw = () => {
      const grid = Array.from({ length: WIDTH + HEIGHT + 2 }, (_, i) => (i <= WIDTH
        ? svg('line', { x1: i, x2: i, y1: 0, y2: HEIGHT, class: 'grid-line' }) : svg('line', { y1: i - WIDTH - 1, y2: i - WIDTH - 1, x1: 0, x2: WIDTH, class: 'grid-line' })));
      canvas.replaceChildren(...grid, ...shapes.map((shape, i) => {
        const element = shapeElement(shape, i === selected);
        element.dataset.index = String(i);
        return element;
      }));
      toolButtons.forEach((button, i) => button.classList.toggle('active', TOOLS[i]![0] === tool));
    };

    const at = (event: PointerEvent | MouseEvent, snap = true): Point => {
      const matrix = canvas.getScreenCTM()!.inverse();
      const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
      const round = (value: number) => (snap ? Math.round(value / SNAP) * SNAP : Math.round(value * 100) / 100);
      return [round(x), round(HEIGHT - y)];
    };

    // Not event.target: pointer capture always reports the canvas.
    const shapeAt = (event: MouseEvent) =>
      Number(document.elementFromPoint(event.clientX, event.clientY)?.closest<SVGElement>('[data-index]')?.dataset.index ?? -1);

    canvas.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      canvas.focus();
      canvas.setPointerCapture(event.pointerId);
      const start = at(event);
      if (tool === 'select') {
        select(shapeAt(event));
        draw();
        const shape = shapes[selected];
        if (!shape) return;
        const original = structuredClone(shape.points);
        let moved = false;
        canvas.onpointermove = (move) => {
          const [x, y] = at(move);
          const [dx, dy] = [x - start[0], y - start[1]];
          if (!moved && (dx || dy)) { remember(); moved = true; }
          shape.points = original.map(([px, py]) => [px + dx, py + dy]);
          draw();
        };
        return;
      }
      remember();
      const points: Point[] = tool === 'text' ? [start] : [start, start];
      const shape: Shape = { kind: tool, points, ...style, text: tool === 'text' ? 'Text' : '' };
      shapes.push(shape);
      if (tool === 'text') return;
      canvas.onpointermove = (move) => {
        if (shape.kind === 'pen') shape.points.push(at(move, false));
        else shape.points[1] = at(move);
        draw();
      };
    });
    canvas.addEventListener('pointerup', () => {
      canvas.onpointermove = null;
      // A click without dragging leaves nothing behind.
      const last = shapes.at(-1);
      if (tool !== 'select' && last && last.kind !== 'text' && last.points.every(([x, y]) => x === last.points[0]![0] && y === last.points[0]![1])) {
        shapes.pop();
        history.pop();
      } else if (tool !== 'select') select(shapes.length - 1);
      if (tool === 'text') { tool = 'select'; textControl.input.focus(); (textControl.input as HTMLInputElement).select(); }
      draw();
    });
    const undo = () => { shapes = history.pop() ?? shapes; select(-1); draw(); };
    const remove = () => { if (shapes[selected]) { remember(); shapes.splice(selected, 1); select(-1); draw(); } };
    canvas.addEventListener('keydown', (event) => {
      if (event.key === 'Delete' || event.key === 'Backspace') remove();
      else if (event.code === 'KeyZ' && (event.ctrlKey || event.metaKey)) undo();
      else return;
      event.preventDefault();
    });

    const toolButtons = TOOLS.map(([name, label]) => h('button', { type: 'button', onclick: () => { tool = name; selected = -1; draw(); } }, label));
    /** Changes the selected shape, and the style of the next one. */
    const restyle = (key: keyof typeof style | 'text') => (value: string | number | boolean) => {
      if (key !== 'text') Object.assign(style, { [key]: value });
      if (shapes[selected]) { remember(); Object.assign(shapes[selected]!, { [key]: value }); draw(); }
    };
    const textControl = createControl({ key: 'text', label: 'Text ($...$ for math)', type: 'text', default: '' }, '', restyle('text'));
    const styleControls = [
      createControl({ key: 'stroke', label: 'Line', type: 'color', default: '#000000' }, style.stroke, restyle('stroke')),
      createControl({ key: 'fill', label: 'Fill', type: 'color', default: '' }, style.fill, restyle('fill')),
      createControl({ key: 'thickness', label: 'Width', type: 'number', default: 1, min: 0.25, max: 10, step: 0.25 }, style.thickness, restyle('thickness')),
      createControl({ key: 'dashed', label: 'Dashed', type: 'toggle', default: false }, style.dashed, restyle('dashed')),
    ];
    const select = (index: number) => {
      selected = index;
      const shape = shapes[index];
      textControl.set(shape?.text ?? '');
      if (!shape) return;
      (['stroke', 'fill', 'thickness', 'dashed'] as const).forEach((key, i) => {
        styleControls[i]!.set(shape[key]);
        Object.assign(style, { [key]: shape[key] });
      });
    };

    const visual = h('div', {},
      h('div', { class: 'tools' }, ...toolButtons, h('button', { type: 'button', onclick: undo }, '↶ Undo'), h('button', { type: 'button', onclick: remove }, '🗑 Delete')),
      h('div', { class: 'tools' }, textControl.element, ...styleControls.map(({ element }) => element)), canvas as unknown as HTMLElement,
      h('small', {}, 'The text goes into the selected shape. One square is 1 cm.'));
    const template = h('select', { onchange: () => { if (template.value) code.value = TEMPLATES[template.value]!; template.value = ''; } },
      h('option', { value: '' }, 'Start from a template…'), ...Object.keys(TEMPLATES).map((name) => h('option', { value: name }, name)));
    const written = h('div', {}, h('div', { class: 'tools' }, template, h('a', { href: 'https://cetz-package.github.io/docs/', target: '_blank', rel: 'noreferrer' }, 'CeTZ manual')), code);

    const show = (hand: boolean) => {
      // Moving to code keeps the drawing; code cannot be turned back into shapes.
      shapes = shapes.filter((shape) => shape.kind !== 'text' || shape.text);
      if (!hand && byHand && shapes.length) code.value = shapesToCetz(shapes, rich);
      byHand = hand;
      visual.hidden = !hand;
      written.hidden = hand;
      tabs.forEach((tab, i) => tab.classList.toggle('active', (i === 0) === hand));
    };
    const tabs = [h('button', { type: 'button', onclick: () => show(true) }, 'Draw'), h('button', { type: 'button', onclick: () => show(false) }, 'CeTZ code')];
    const startByHand = byHand;
    byHand = false;
    show(startByHand);
    draw();
    return [h('form', { onsubmit: (event: Event) => { event.preventDefault(); close(byHand ? { shapes, code: '' } : { shapes: null, code: code.value }); } },
      h('div', { class: 'tabs' }, ...tabs), visual, written, buttons(() => close(null), 'Insert'))];
  }, 'wide');
}
