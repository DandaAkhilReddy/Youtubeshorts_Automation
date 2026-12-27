/**
 * Outlines of the whiteboard's symbols, as the points a marker loop is drawn round (`RimPoint`, see hand.ts): a
 * polygon with round corners, an ellipse, the scallops of a cloud. Every outline runs clockwise on screen and carries
 * the way out of it at every point, which is where a pass of the marker bows, wavers and makes way for the text.
 * Pure functions of their arguments.
 */
import type {Point} from '../../../kit/geometry';
import type {RimPoint} from '../hand';

/** A corner of a polygon and the radius it is rounded with (0 for a sharp one). */
export type Corner = {x: number; y: number; r: number};

const norm = (x: number, y: number): Point => {
  const length = Math.hypot(x, y) || 1;
  return {x: x / length, y: y / length};
};

/**
 * Points round a closed polygon whose corners are rounded (clockwise on screen): about `step` px apart along its
 * sides, one every 30 degrees or so round a corner. Each straight side is a side of its own (it bows on its own); a
 * corner bows with neither. A corner that turns the other way (a notch, a step) is rounded inside out.
 */
export function polygonRim(corners: readonly Corner[], step = 30): RimPoint[] {
  const n = corners.length;
  type Turn = {from: Point; to: Point; arc: Array<{p: Point; normal: Point}>};
  const turns: Turn[] = corners.map((c, i) => {
    const a = corners[(i - 1 + n) % n]!;
    const b = corners[(i + 1) % n]!;
    const toA = norm(a.x - c.x, a.y - c.y);
    const toB = norm(b.x - c.x, b.y - c.y);
    const cos = Math.max(-1, Math.min(1, toA.x * toB.x + toA.y * toB.y));
    const angle = Math.acos(cos);
    // Clockwise on screen, a corner that turns right (the way round) is convex.
    const convex = (c.x - a.x) * (b.y - c.y) - (c.y - a.y) * (b.x - c.x) > 0;
    const reach = Math.min(Math.hypot(a.x - c.x, a.y - c.y), Math.hypot(b.x - c.x, b.y - c.y)) * 0.5;
    const tan = Math.tan(angle / 2);
    let t = c.r > 0 && tan > 1e-6 ? c.r / tan : 0;
    t = Math.min(t, reach);
    const r = t * tan;
    const from = {x: c.x + toA.x * t, y: c.y + toA.y * t};
    const to = {x: c.x + toB.x * t, y: c.y + toB.y * t};
    if (r < 0.5) return {from: {x: c.x, y: c.y}, to: {x: c.x, y: c.y}, arc: [{p: {x: c.x, y: c.y}, normal: norm(-(toA.x + toB.x), -(toA.y + toB.y))}]};
    const bisector = norm(toA.x + toB.x, toA.y + toB.y);
    const centre = {x: c.x + (bisector.x * r) / Math.sin(angle / 2), y: c.y + (bisector.y * r) / Math.sin(angle / 2)};
    const a0 = Math.atan2(from.y - centre.y, from.x - centre.x);
    let a1 = Math.atan2(to.y - centre.y, to.x - centre.x);
    // The short way round the centre, from where the corner starts to where it ends.
    while (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
    while (a0 - a1 > Math.PI) a1 += 2 * Math.PI;
    const count = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 6)));
    const arc = Array.from({length: count}, (_, k) => {
      const angleAt = a0 + ((a1 - a0) * k) / count;
      const radial = {x: Math.cos(angleAt), y: Math.sin(angleAt)};
      return {p: {x: centre.x + r * radial.x, y: centre.y + r * radial.y}, normal: convex ? radial : {x: -radial.x, y: -radial.y}};
    });
    return {from, to, arc};
  });
  const points: RimPoint[] = [];
  let side = 0;
  turns.forEach((turn, i) => {
    for (const {p, normal} of turn.arc) points.push({x: p.x, y: p.y, nx: normal.x, ny: normal.y, side: -1, u: 0, index: points.length, corner: true});
    const next = turns[(i + 1) % n]!;
    const [x0, y0, x1, y1] = [turn.to.x, turn.to.y, next.from.x, next.from.y];
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (length < 0.5) return;
    const out = norm(y1 - y0, -(x1 - x0));
    const count = Math.max(1, Math.round(length / step));
    for (let k = 0; k < count; k++) points.push({x: x0 + ((x1 - x0) * k) / count, y: y0 + ((y1 - y0) * k) / count, nx: out.x, ny: out.y, side, u: k / count, index: points.length});
    side++;
  });
  return points;
}

/** Points along an ellipse from angle `from` to angle `to` (radians, clockwise on screen from the right), `count` of them, the last left out, with the way out of it at each. */
export function ellipseArc(cx: number, cy: number, rx: number, ry: number, from: number, to: number, count: number): Array<Point & {nx: number; ny: number}> {
  return Array.from({length: count}, (_, k) => {
    const a = from + ((to - from) * k) / count;
    const p = {x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a)};
    const out = norm((p.x - cx) / (rx * rx), (p.y - cy) / (ry * ry));
    return {...p, nx: out.x, ny: out.y};
  });
}

/** Numbers the points of an outline made of pieces, in order, as `RimPoint`s: a piece flagged `corner` does not bow, every other one is a side of its own. */
export function joinRim(pieces: ReadonlyArray<{points: ReadonlyArray<Point & {nx: number; ny: number}>; corner?: boolean}>): RimPoint[] {
  const out: RimPoint[] = [];
  let side = 0;
  for (const piece of pieces) {
    const count = piece.points.length;
    piece.points.forEach((p, k) => out.push({x: p.x, y: p.y, nx: p.nx, ny: p.ny, side: piece.corner ? -1 : side, u: piece.corner ? 0 : k / Math.max(1, count), index: out.length, ...(piece.corner ? {corner: true} : {})}));
    if (!piece.corner) side++;
  }
  return out;
}

/** Points along a straight line from `a` to `b`, about `step` px apart, the last left out, with `out` as the way out at each. */
export function straight(a: Point, b: Point, out: Point, step = 30): Array<Point & {nx: number; ny: number}> {
  const count = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
  return Array.from({length: count}, (_, k) => ({x: a.x + ((b.x - a.x) * k) / count, y: a.y + ((b.y - a.y) * k) / count, nx: out.x, ny: out.y}));
}

/**
 * A cylinder standing in the box from `top` to `bottom` and from `left` to `right`, its lid and its base ellipses
 * `ry` tall at their widest: the back of the lid over the top, a side down, the front of the base under the bottom,
 * the other side up.
 */
export function cylinderRim(left: number, top: number, right: number, bottom: number, ry: number): RimPoint[] {
  const cx = (left + right) / 2;
  const rx = (right - left) / 2;
  const lid = top + ry;
  const base = bottom - ry;
  return joinRim([
    {points: ellipseArc(cx, lid, rx, ry, Math.PI, 2 * Math.PI, 12), corner: true},
    {points: straight({x: right, y: lid}, {x: right, y: base}, {x: 1, y: 0})},
    {points: ellipseArc(cx, base, rx, ry, 0, Math.PI, 12), corner: true},
    {points: straight({x: left, y: base}, {x: left, y: lid}, {x: -1, y: 0})},
  ]);
}

/**
 * A cloud in the box from `left`,`top` to `right`,`bottom`: scallops bulging out to the edge of the box along its top
 * and its sides, `depth` px deep, over a flatter bottom. `bumps` share out the way from the bottom left corner, up the
 * left side, along the top and down the right side, one scallop each (larger numbers are larger scallops).
 */
export function cloudRim(left: number, top: number, right: number, bottom: number, depth: number, bumps: readonly number[]): RimPoint[] {
  // The scallops stand on an inner rounded rectangle `depth` in from the box; their chords join along it.
  const inner = {left: left + depth, top: top + depth, right: right - depth, bottom: bottom - depth * 0.35};
  const r = Math.min(depth * 1.6, (inner.bottom - inner.top) / 2);
  // The path the chords' ends lie on: up the left side, round the top left, along the top, round, down the right side.
  const path: Point[] = [];
  const push = (p: Point): void => void path.push(p);
  push({x: inner.left, y: inner.bottom});
  push({x: inner.left, y: inner.top + r});
  for (let k = 1; k <= 6; k++) push({x: inner.left + r - r * Math.cos((k * Math.PI) / 12), y: inner.top + r - r * Math.sin((k * Math.PI) / 12)});
  push({x: inner.right - r, y: inner.top});
  for (let k = 1; k <= 6; k++) push({x: inner.right - r + r * Math.sin((k * Math.PI) / 12), y: inner.top + r - r * Math.cos((k * Math.PI) / 12)});
  push({x: inner.right, y: inner.bottom});
  const along = [0];
  for (let k = 1; k < path.length; k++) along.push(along[k - 1]! + Math.hypot(path[k]!.x - path[k - 1]!.x, path[k]!.y - path[k - 1]!.y));
  const total = along[along.length - 1]!;
  const pointAt = (s: number): Point => {
    let k = 1;
    while (k < path.length - 1 && along[k]! < s) k++;
    const t = (s - along[k - 1]!) / Math.max(1e-6, along[k]! - along[k - 1]!);
    return {x: path[k - 1]!.x + (path[k]!.x - path[k - 1]!.x) * t, y: path[k - 1]!.y + (path[k]!.y - path[k - 1]!.y) * t};
  };
  const sum = bumps.reduce((a, b) => a + b, 0);
  const pieces: Array<{points: Array<Point & {nx: number; ny: number}>; corner?: boolean}> = [];
  let s = 0;
  bumps.forEach((weight, k) => {
    const a = pointAt(s);
    s += (total * weight) / sum;
    const b = pointAt(Math.min(total, s));
    // The scallop: an arc over the chord from a to b, bulging out (to the left of a to b, going clockwise) by its sagitta.
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    const out = norm(b.y - a.y, -(b.x - a.x));
    // A small scallop bulges less, so that every scallop stays round.
    const sagitta = Math.min(depth * (k === 0 || k === bumps.length - 1 ? 0.75 : 1), chord * 0.55);
    const radius = (chord * chord) / 4 / (2 * sagitta) + sagitta / 2;
    const mid = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
    const centre = {x: mid.x - out.x * (radius - sagitta), y: mid.y - out.y * (radius - sagitta)};
    const a0 = Math.atan2(a.y - centre.y, a.x - centre.x);
    let a1 = Math.atan2(b.y - centre.y, b.x - centre.x);
    while (a1 < a0) a1 += 2 * Math.PI;
    const count = Math.max(4, Math.round((a1 - a0) / (Math.PI / 9)));
    pieces.push({
      corner: true,
      // The way out of a scallop is the way out of the cloud there, not along its own radius: at a cusp that is nearly
      // along the outline, and a stroke that makes way for text would slide along it instead of out.
      points: Array.from({length: count}, (_, j) => {
        const angle = a0 + ((a1 - a0) * j) / count;
        const way = norm(Math.cos(angle) + 2 * out.x, Math.sin(angle) + 2 * out.y);
        return {x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle), nx: way.x, ny: way.y};
      }),
    });
  });
  // The flat bottom, from the end of the last scallop back to the start of the first, its ends rounded off.
  const last = pointAt(total);
  const first = path[0]!;
  const end = Math.min(depth * 0.9, (last.x - first.x) / 4);
  pieces.push({corner: true, points: ellipseArc(last.x - end, last.y, end, bottom - last.y, 0, Math.PI / 2, 3)});
  pieces.push({points: straight({x: last.x - end, y: bottom}, {x: first.x + end, y: bottom}, {x: 0, y: 1})});
  pieces.push({corner: true, points: ellipseArc(first.x + end, first.y, end, bottom - first.y, Math.PI / 2, Math.PI, 3)});
  return joinRim(pieces);
}

/** A circle of `count` points round `c`, clockwise on screen from the left. */
export function circleRim(c: Point, rx: number, ry: number, count = 16): RimPoint[] {
  return joinRim([{points: ellipseArc(c.x, c.y, rx, ry, Math.PI, 3 * Math.PI, count), corner: true}]);
}
