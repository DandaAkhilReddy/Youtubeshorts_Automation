/** Geometry for laying out boxes and routing arrows between them. Pure functions, no React. */

export type Point = {x: number; y: number};

/** A box described by its centre and size. */
export type Box = {cx: number; cy: number; w: number; h: number};

export type Curve = {
  p0: Point;
  c1: Point;
  c2: Point;
  p1: Point;
  /** SVG path data. */
  d: string;
  /** Approximate arc length in pixels. */
  length: number;
};

const cubic = (p0: number, c1: number, c2: number, p1: number, t: number): number => {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * c1 + 3 * u * t * t * c2 + t * t * t * p1;
};

/** Point on a curve at parameter t in [0, 1]. */
export const pointOn = (curve: Curve, t: number): Point => ({
  x: cubic(curve.p0.x, curve.c1.x, curve.c2.x, curve.p1.x, t),
  y: cubic(curve.p0.y, curve.c1.y, curve.c2.y, curve.p1.y, t),
});

/** Direction of travel at parameter t, in degrees (0 = right, 90 = down). */
export const angleOn = (curve: Curve, t: number): number => {
  const a = pointOn(curve, Math.max(0, t - 0.02));
  const b = pointOn(curve, Math.min(1, t + 0.02));
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
};

/** A cubic Bezier from `p0` to `p1` with control points `c1` and `c2`, with its path data and length. */
export const makeCurve = (p0: Point, c1: Point, c2: Point, p1: Point): Curve => {
  const curve: Curve = {
    p0,
    c1,
    c2,
    p1,
    d: `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`,
    length: 0,
  };
  let length = 0;
  let previous = p0;
  for (let i = 1; i <= 24; i++) {
    const point = pointOn(curve, i / 24);
    length += Math.hypot(point.x - previous.x, point.y - previous.y);
    previous = point;
  }
  curve.length = length;
  return curve;
};

/** The same curve travelled in the opposite direction. */
export const reverseCurve = (curve: Curve): Curve => makeCurve(curve.p1, curve.c2, curve.c1, curve.p0);

/** Where the ray from the centre of `box` towards `target` leaves the box (grown by `pad`). */
export const boxExit = (box: Box, target: Point, pad = 0): Point => {
  const dx = target.x - box.cx;
  const dy = target.y - box.cy;
  if (dx === 0 && dy === 0) return {x: box.cx, y: box.cy};
  const halfW = box.w / 2 + pad;
  const halfH = box.h / 2 + pad;
  const scale = Math.min(dx === 0 ? Infinity : halfW / Math.abs(dx), dy === 0 ? Infinity : halfH / Math.abs(dy));
  return {x: box.cx + dx * scale, y: box.cy + dy * scale};
};

export type RouteStyle = 'flow' | 'straight';

/** An arrow starts and ends this far outside the boxes it joins. */
export const ROUTE_PAD = 10;

/**
 * Route an arrow from box `a` to box `b`.
 *
 * "flow" leaves and enters through the facing sides with an S-shaped curve, which
 * reads well for tiers stacked top to bottom. "straight" draws a chord between
 * the two boxes, which reads well when nodes sit on a circle.
 */
export function route(a: Box, b: Box, style: RouteStyle = 'flow', pad = ROUTE_PAD): Curve {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;

  if (style === 'straight') {
    const p0 = boxExit(a, {x: b.cx, y: b.cy}, pad);
    const p1 = boxExit(b, {x: a.cx, y: a.cy}, pad);
    return makeCurve(p0, {x: p0.x + (p1.x - p0.x) / 3, y: p0.y + (p1.y - p0.y) / 3}, {x: p0.x + ((p1.x - p0.x) * 2) / 3, y: p0.y + ((p1.y - p0.y) * 2) / 3}, p1);
  }

  const vertical = Math.abs(dy) >= Math.abs(dx) * 0.45;
  if (vertical) {
    const down = dy >= 0;
    const p0 = {x: a.cx, y: a.cy + (down ? 1 : -1) * (a.h / 2 + pad)};
    const p1 = {x: b.cx, y: b.cy + (down ? -1 : 1) * (b.h / 2 + pad)};
    const bend = (p1.y - p0.y) * 0.5;
    return makeCurve(p0, {x: p0.x, y: p0.y + bend}, {x: p1.x, y: p1.y - bend}, p1);
  }
  const right = dx >= 0;
  const p0 = {x: a.cx + (right ? 1 : -1) * (a.w / 2 + pad), y: a.cy};
  const p1 = {x: b.cx + (right ? -1 : 1) * (b.w / 2 + pad), y: b.cy};
  const bend = (p1.x - p0.x) * 0.5;
  return makeCurve(p0, {x: p0.x + bend, y: p0.y}, {x: p1.x - bend, y: p1.y}, p1);
}

/** Whether a curve leaves its first box through the top or the bottom, as arrows between two rows do. */
export const leavesVertically = (curve: Curve): boolean => Math.abs(curve.c1.x - curve.p0.x) < 0.01 && Math.abs(curve.c1.y - curve.p0.y) > 0.01;

/** Whether a curve leaves its first box through the left or the right side, as arrows between neighbours in a row do. */
export const leavesSideways = (curve: Curve): boolean => Math.abs(curve.c1.y - curve.p0.y) < 0.01 && Math.abs(curve.c1.x - curve.p0.x) > 0.01;

/** The three corners of an arrowhead whose tip is at `tip`, pointing along `angle` degrees: the tip, then the two ends of its back. */
export const arrowHeadCorners = (tip: Point, angle: number, size = 16): [Point, Point, Point] => {
  const rad = (angle * Math.PI) / 180;
  const back = {x: tip.x - Math.cos(rad) * size, y: tip.y - Math.sin(rad) * size};
  const nx = -Math.sin(rad) * size * 0.55;
  const ny = Math.cos(rad) * size * 0.55;
  return [tip, {x: back.x + nx, y: back.y + ny}, {x: back.x - nx, y: back.y - ny}];
};

/** Triangle for an arrowhead whose tip is at `tip`, pointing along `angle` degrees. */
export const arrowHead = (tip: Point, angle: number, size = 16): string => {
  const [point, left, right] = arrowHeadCorners(tip, angle, size);
  return `M ${point.x.toFixed(1)} ${point.y.toFixed(1)} L ${left.x.toFixed(1)} ${left.y.toFixed(1)} L ${right.x.toFixed(1)} ${right.y.toFixed(1)} Z`;
};

/** Shortest distance from a point to the segment from `a` to `b`. */
export const distanceToSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/** Shortest distance between two segments; 0 when they cross. */
export const segmentDistance = (a1: Point, a2: Point, b1: Point, b2: Point): number => {
  const side = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const crossing = side(a1, a2, b1) * side(a1, a2, b2) < 0 && side(b1, b2, a1) * side(b1, b2, a2) < 0;
  return crossing ? 0 : Math.min(distanceToSegment(a1, b1, b2), distanceToSegment(a2, b1, b2), distanceToSegment(b1, a1, a2), distanceToSegment(b2, a1, a2));
};

/** Point on a circle. 0 degrees is the top, angles grow clockwise. */
export const onCircle = (centre: Point, radius: number, degrees: number): Point => {
  const rad = ((degrees - 90) * Math.PI) / 180;
  return {x: centre.x + radius * Math.cos(rad), y: centre.y + radius * Math.sin(rad)};
};
