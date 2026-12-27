/*
 * Reads what a piece of the whiteboard inks out of its static markup, for the tests of its symbols: every path,
 * circle, ellipse and rectangle that is drawn (not one that only clips), as points along it in the box's coordinates,
 * with the transforms over it applied and the width of its stroke. Not a test file of its own.
 */
import type {Point} from '../../src/video/kit/geometry';

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const multiply = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m: Matrix, p: Point): Point => ({x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5]});

/** An SVG transform list as a matrix: translate, rotate (about a point) and scale, in the order written. */
export function parseTransform(text: string): Matrix {
  let m = IDENTITY;
  for (const [, name, args] of text.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = args!.split(/[ ,]+/).filter(Boolean).map(Number);
    if (name === 'translate') m = multiply(m, [1, 0, 0, 1, v[0]!, v[1] ?? 0]);
    else if (name === 'scale') m = multiply(m, [v[0]!, 0, 0, v[1] ?? v[0]!, 0, 0]);
    else if (name === 'rotate') {
      const a = (v[0]! * Math.PI) / 180;
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      m = multiply(multiply(multiply(m, [1, 0, 0, 1, cx, cy]), [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]), [1, 0, 0, 1, -cx, -cy]);
    }
  }
  return m;
}

/** Points along SVG path data of absolute M, L, Q, C and Z commands, a few tenths of a pixel apart at most. */
export function samplePath(d: string): Point[] {
  const tokens = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
  const points: Point[] = [];
  let i = 0;
  let cur: Point = {x: 0, y: 0};
  let start = cur;
  let cmd = '';
  const num = (): number => Number(tokens[i++]);
  const steps = (...hull: Point[]): number => Math.max(2, Math.ceil(hull.slice(1).reduce((sum, p, k) => sum + Math.hypot(p.x - hull[k]!.x, p.y - hull[k]!.y), 0) / 0.4));
  while (i < tokens.length) {
    if (/^[MLQCZ]$/i.test(tokens[i]!)) cmd = tokens[i++]!.toUpperCase();
    if (cmd === 'M') {
      cur = {x: num(), y: num()};
      start = cur;
      points.push(cur);
      cmd = 'L';
    } else if (cmd === 'L') {
      const p = {x: num(), y: num()};
      const n = steps(cur, p);
      for (let k = 1; k <= n; k++) points.push({x: cur.x + ((p.x - cur.x) * k) / n, y: cur.y + ((p.y - cur.y) * k) / n});
      cur = p;
    } else if (cmd === 'Q') {
      const c = {x: num(), y: num()};
      const p = {x: num(), y: num()};
      const n = steps(cur, c, p);
      for (let k = 1; k <= n; k++) {
        const [t, u] = [k / n, 1 - k / n];
        points.push({x: u * u * cur.x + 2 * u * t * c.x + t * t * p.x, y: u * u * cur.y + 2 * u * t * c.y + t * t * p.y});
      }
      cur = p;
    } else if (cmd === 'C') {
      const a = {x: num(), y: num()};
      const b = {x: num(), y: num()};
      const p = {x: num(), y: num()};
      const n = steps(cur, a, b, p);
      for (let k = 1; k <= n; k++) {
        const [t, u] = [k / n, 1 - k / n];
        points.push({x: u * u * u * cur.x + 3 * u * u * t * a.x + 3 * u * t * t * b.x + t * t * t * p.x, y: u * u * u * cur.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * p.y});
      }
      cur = p;
    } else if (cmd === 'Z') {
      points.push(start);
      cur = start;
      cmd = '';
    } else i++;
  }
  return points;
}

/** What a shape of the markup inks: its points in the box's coordinates, how wide its stroke is, and whether it is stroked. */
export type Inked = {what: string; points: Point[]; half: number; stroked: boolean; stroke: string | undefined};

/** Every path, circle, ellipse and rectangle of some SVG markup that is drawn (not one that only clips), with the transforms over it applied. */
export function inkedIn(html: string): Inked[] {
  const out: Inked[] = [];
  const stack: Array<{matrix: Matrix; tag: string}> = [{matrix: IDENTITY, tag: 'root'}];
  let clipping = 0;
  for (const match of html.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
    const [, closing, tag, attrs, selfClosing] = match as unknown as [string, string, string, string, string];
    const top = stack[stack.length - 1]!;
    if (closing) {
      if (tag === 'clipPath') clipping--;
      if (stack.length > 1 && stack[stack.length - 1]!.tag === tag) stack.pop();
      continue;
    }
    const attr = (name: string): string | undefined => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];
    if (tag === 'clipPath' && !selfClosing) clipping++;
    const matrix = attr('transform') ? multiply(top.matrix, parseTransform(attr('transform')!)) : top.matrix;
    const shape = tag === 'path' || tag === 'circle' || tag === 'ellipse' || tag === 'rect';
    if (!selfClosing && !shape) {
      stack.push({matrix, tag});
      continue;
    }
    if (clipping > 0 || !shape) continue;
    const stroke = attr('stroke');
    const stroked = stroke !== undefined && stroke !== 'none';
    const width = stroked ? Number(attr('stroke-width') ?? 1) : 0;
    let points: Point[];
    if (tag === 'path') points = samplePath(attr('d')!);
    else if (tag === 'rect') {
      // Its outline as a sharp rectangle: rounded corners only take it further in.
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((name) => Number(attr(name) ?? 0)) as [number, number, number, number];
      points = samplePath(`M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`);
    } else {
      const [cx, cy] = [Number(attr('cx')), Number(attr('cy'))];
      const [rx, ry] = tag === 'circle' ? [Number(attr('r')), Number(attr('r'))] : [Number(attr('rx')), Number(attr('ry'))];
      points = Array.from({length: 48}, (_, k) => ({x: cx + rx * Math.cos((k / 48) * 2 * Math.PI), y: cy + ry * Math.sin((k / 48) * 2 * Math.PI)}));
    }
    out.push({what: `${tag} ${(attr('d') ?? '').slice(0, 40)}`, points: points.map((p) => apply(matrix, p)), half: width / 2, stroked, stroke});
  }
  return out;
}

