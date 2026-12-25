// The model behind the drawing dialog, and its translation to CeTZ. Units are centimetres, y points up.
import { color, num } from './typst.ts';

export type Point = [x: number, y: number];
export interface Shape {
  kind: 'line' | 'arrow' | 'pen' | 'rect' | 'circle' | 'text';
  /** line/arrow/pen: the path. rect: two corners. circle: centre and a point on it. text: position. */
  points: Point[];
  stroke: string;
  fill: string;
  thickness: number;
  dashed: boolean;
  /** Text, or a label inside a rectangle or circle. $...$ is math. */
  text: string;
}

export const radius = ([a, b]: Point[]) => Math.hypot(b![0] - a![0], b![1] - a![1]);

export function centre({ kind, points }: Shape): Point {
  if (kind !== 'rect') return points[0]!;
  return [(points[0]![0] + points[1]![0]) / 2, (points[0]![1] + points[1]![1]) / 2];
}

export function shapesToCetz(shapes: readonly Shape[], rich: (text: string) => string): string {
  const point = ([x, y]: Point) => `(${+num(x).toFixed(2)}, ${+num(y).toFixed(2)})`;
  return shapes.flatMap((shape) => {
    const stroke = `(paint: ${color(shape.stroke) === 'none' ? 'black' : color(shape.stroke)}, thickness: ${num(shape.thickness, 1)}pt${shape.dashed ? ', dash: "dashed"' : ''})`;
    const style = `stroke: ${stroke}, fill: ${color(shape.fill)}`;
    const out: string[] = [];
    if (shape.kind === 'line' || shape.kind === 'pen') out.push(`line(${shape.points.map(point).join(', ')}, stroke: ${stroke})`);
    if (shape.kind === 'arrow') out.push(`line(${shape.points.map(point).join(', ')}, stroke: ${stroke}, mark: (end: ">", fill: ${color(shape.stroke) === 'none' ? 'black' : color(shape.stroke)}))`);
    if (shape.kind === 'rect') out.push(`rect(${shape.points.map(point).join(', ')}, ${style})`);
    if (shape.kind === 'circle') out.push(`circle(${point(shape.points[0]!)}, radius: ${+radius(shape.points).toFixed(2)}, ${style})`);
    if (shape.text) out.push(`content(${point(centre(shape))}, [${rich(shape.text)}])`);
    return out;
  }).join('\n');
}
