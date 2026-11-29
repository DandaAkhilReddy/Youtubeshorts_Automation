/**
 * The hand of the whiteboard: how the "sketch" design turns the exact shapes the
 * layout hands it (a box, a curve, a point) into marker strokes.
 *
 * Every stroke is built from points pushed off the exact shape by amounts taken
 * from a seed, so each box and line is drawn a little differently and always the
 * same way. The small part of the push that comes from `boil` is redrawn every
 * few frames: the line "boils" like a hand-drawn animation, while its overall
 * shape (the bow of a side, the radius of a corner, where the stroke starts) stays
 * put. Pure functions of their arguments; nothing here reads the clock.
 */
import {unit} from '../../kit/seed';
import {pointOn, type Curve, type Point} from '../../kit/geometry';

/** Frames between two redraws of every hand-drawn line. */
export const BOIL_FRAMES = 8;
/** How many drawings of each line take turns. */
const BOIL_VARIANTS = 3;

/** Which of the drawings of every line is shown at `frame`. Everything boils on the same beat, like redrawn frames. */
export const boilOf = (frame: number): number => (((Math.floor(frame / BOIL_FRAMES) % BOIL_VARIANTS) + BOIL_VARIANTS) % BOIL_VARIANTS);

/** A stroke: its SVG path data and roughly how long it is, for drawing it in with a dash. */
export type Stroke = {d: string; length: number};

const f = (n: number): string => n.toFixed(1);

/** A signed value in [-1, 1) from a seed and an index. */
const signed = (seed: number, index: number): number => unit(seed, index) * 2 - 1;

/** 0 below `a`, 1 above `b`, smooth in between. */
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const polylineLength = (points: readonly Point[]): number => {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  return length;
};

/** A smooth curve through every point (Catmull-Rom), open or closed. */
export function smooth(points: readonly Point[], closed = false): string {
  const n = points.length;
  if (n < 2) return '';
  const at = (i: number): Point => (closed ? points[((i % n) + n) % n]! : points[Math.min(n - 1, Math.max(0, i))]!);
  let d = `M ${f(points[0]!.x)} ${f(points[0]!.y)}`;
  const segments = closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    d += ` C ${f(p1.x + (p2.x - p0.x) / 6)} ${f(p1.y + (p2.y - p0.y) / 6)}, ${f(p2.x - (p3.x - p1.x) / 6)} ${f(p2.y - (p3.y - p1.y) / 6)}, ${f(p2.x)} ${f(p2.y)}`;
  }
  return closed ? `${d} Z` : d;
}

/** Straight pieces through every point, for a scribble that turns sharply. */
export const jagged = (points: readonly Point[]): string => points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${f(p.x)} ${f(p.y)}`).join(' ');

/** A point on the outline of a rounded rectangle, the direction straight out of it there, and which side it is on. */
type RimPoint = Point & {nx: number; ny: number; side: number; u: number; index: number};

/**
 * Points around a rounded rectangle, clockwise from the end of its top left corner: about `step` px apart on
 * the straight sides, three to a corner. `radii` are the corners' radii, top left first, clockwise.
 */
function rim(x0: number, y0: number, w: number, h: number, radii: readonly number[], step: number): RimPoint[] {
  const [tl, tr, br, bl] = radii as [number, number, number, number];
  const points: RimPoint[] = [];
  const side = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number, index: number): void => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let i = 0; i < n; i++) points.push({x: ax + ((bx - ax) * i) / n, y: ay + ((by - ay) * i) / n, nx, ny, side: index, u: i / n, index: points.length});
  };
  const corner = (cx: number, cy: number, r: number, from: number, index: number): void => {
    for (let i = 0; i < 3; i++) {
      const a = ((from + 30 * i) * Math.PI) / 180;
      points.push({x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a), side: index, u: i / 3, index: points.length});
    }
  };
  side(x0 + tl, y0, x0 + w - tr, y0, 0, -1, 0);
  corner(x0 + w - tr, y0 + tr, tr, -90, 4);
  side(x0 + w, y0 + tr, x0 + w, y0 + h - br, 1, 0, 1);
  corner(x0 + w - br, y0 + h - br, br, 0, 5);
  side(x0 + w - br, y0 + h, x0 + bl, y0 + h, 0, 1, 2);
  corner(x0 + bl, y0 + h - bl, bl, 90, 6);
  side(x0, y0 + h - bl, x0, y0 + tl, -1, 0, 3);
  corner(x0 + tl, y0 + tl, tl, 180, 7);
  return points;
}

export type LoopOptions = {
  /** How far inside the box the stroke runs; negative runs outside it. */
  inset: number;
  /** Corner radius before each corner gets its own. */
  radius: number;
  seed: number;
  boil: number;
  /** Where around the box the stroke starts, as a share of the way round from the top left corner. */
  start: number;
  /** How far past its start the stroke runs on, in px: the overshoot of a hand closing a loop. */
  overshoot: number;
  /** How far outward the end of the stroke has drifted by the time it passes its start, in px. */
  drift: number;
  /** How far outward the stroke starts, in px. By default a touch inside the line: a third of `drift` inward. */
  lead?: number;
  /** Largest bow of a side, in px. */
  bow: number;
  /** Bow every side outwards, as a hand circling something does, instead of either way; with a negative `bow`, inwards. */
  outward?: boolean;
  /** Largest push of one point that is redrawn on every boil, in px. */
  jitter: number;
};

/**
 * One pass of a marker around a w x h box: a rounded rectangle whose sides bow a little, whose corners are
 * each rounded their own way, which starts somewhere near a corner and runs on past where it started.
 */
export function handLoop(w: number, h: number, o: LoopOptions): Stroke {
  const room = Math.max(2, Math.min(w, h) / 2 - Math.max(0, o.inset) - 1);
  const radii = [0, 1, 2, 3].map((c) => Math.min(room, Math.max(4, o.radius * (0.7 + 0.6 * unit(o.seed, 10 + c)))));
  const base = rim(o.inset, o.inset, w - 2 * o.inset, h - 2 * o.inset, radii, 44);
  const n = base.length;
  // Distance of every point from the first one, round the loop.
  const along: number[] = [0];
  for (let i = 1; i <= n; i++) along.push(along[i - 1]! + Math.hypot(base[i % n]!.x - base[i - 1]!.x, base[i % n]!.y - base[i - 1]!.y));
  const perimeter = along[n]!;
  const startAt = (((o.start % 1) + 1) % 1) * perimeter;
  const overshoot = o.overshoot * (0.85 + 0.3 * unit(o.seed + 31 * o.boil, 3));
  const endAt = startAt + perimeter + overshoot;
  const bows = [0, 1, 2, 3].map((s) => (o.outward ? 0.4 + 0.6 * unit(o.seed, 20 + s) : signed(o.seed, 20 + s)) * o.bow);

  const place = (p: RimPoint, s: number): Point => {
    const tau = (s - startAt) / perimeter;
    const bow = p.side < 4 ? (bows[p.side] ?? 0) * Math.sin(Math.PI * p.u) : 0;
    const jitter = signed(o.seed + 977 * (o.boil + 1), p.index) * o.jitter;
    // The stroke starts a touch inside the line and leaves it outwards as it closes.
    const drift = o.drift * smoothstep(0.86, 1 + overshoot / perimeter, tau) + (o.lead ?? -0.35 * o.drift) * (1 - smoothstep(0, 0.08, tau));
    const out = bow + jitter + drift;
    return {x: p.x + p.nx * out, y: p.y + p.ny * out};
  };
  /** The point at distance `s` from the first one, between the two rim points around it. */
  const between = (s: number): Point => {
    const lap = Math.floor(s / perimeter);
    const local = s - lap * perimeter;
    let i = 0;
    while (i < n - 1 && along[i + 1]! <= local) i++;
    const a = base[i]!;
    const b = base[(i + 1) % n]!;
    const t = (local - along[i]!) / Math.max(0.001, along[i + 1]! - along[i]!);
    const pa = place(a, s);
    const pb = place(b, s);
    return {x: pa.x + (pb.x - pa.x) * t, y: pa.y + (pb.y - pa.y) * t};
  };

  const points: Point[] = [between(startAt)];
  for (let lap = 0; lap < 3; lap++) {
    for (let i = 0; i < n; i++) {
      const s = along[i]! + lap * perimeter;
      if (s > startAt + 0.5 && s < endAt - 0.5) points.push(place(base[i]!, s));
    }
  }
  points.push(between(endAt));
  return {d: smooth(points), length: polylineLength(points)};
}

/** A closed, filled patch inside a w x h box: the wash of a highlighter, a little off the outline. */
export function handPatch(w: number, h: number, o: {inset: number; radius: number; seed: number; boil: number; shift: Point; jitter: number}): string {
  const room = Math.max(2, Math.min(w, h) / 2 - o.inset - 1);
  const radii = [0, 1, 2, 3].map((c) => Math.min(room, Math.max(4, o.radius * (0.6 + 0.7 * unit(o.seed, 40 + c)))));
  const points = rim(o.inset, o.inset, w - 2 * o.inset, h - 2 * o.inset, radii, 52).map((p) => {
    const out = signed(o.seed + 577 * (o.boil + 1), p.index) * o.jitter;
    return {x: p.x + o.shift.x + p.nx * out, y: p.y + o.shift.y + p.ny * out};
  });
  return smooth(points, true);
}

/**
 * One pull of a highlighter across a w x h band, from left to right. The tip is a chisel held at a slant, so both
 * ends are cut on the same slant, `slant` px across; the long edges bow a little with the hand and drift up or
 * down from one end to the other. Those stay put; only the wavering of the edges, `jitter` px, is redrawn on
 * every boil. A closed, filled outline, smooth except where the tip turns.
 */
export function handHighlight(w: number, h: number, o: {seed: number; boil: number; slant: number; bow: number; jitter: number}): string {
  const count = Math.max(2, Math.round(w / 46));
  const bow = signed(o.seed, 50) * o.bow;
  const drift = signed(o.seed, 51) * o.bow * 0.8;
  const wobble = (index: number): number => signed(o.seed + 613 * (o.boil + 1), index) * o.jitter;
  const lean = Math.min(o.slant, w / 3);
  const edge = (from: number, to: number, y: number, offset: number): Point[] =>
    Array.from({length: count + 1}, (_, i) => {
      const t = i / count;
      const x = from + (to - from) * t;
      const along = x / Math.max(1, w);
      return {x, y: y + bow * Math.sin(Math.PI * along) + drift * (along - 0.5) + wobble(offset + i)};
    });
  // Clockwise from the top of the left end: along the top, down the right end, back along the bottom.
  const points = [...edge(lean, w, 0, 0), ...edge(w - lean, 0, h, 100)];
  return smooth(points, true);
}

/**
 * A marker line along a curve. Its two ends stay exactly where the layout put them (an arrow ends at the edge of
 * its box); in between it bows and wavers a little.
 */
export function handCurve(curve: Curve, o: {seed: number; boil: number; bow: number; jitter: number}): Stroke & {points: Point[]} {
  const count = Math.max(4, Math.round(curve.length / 34));
  const bow = signed(o.seed, 5) * Math.min(o.bow, curve.length * 0.02);
  const points: Point[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p = pointOn(curve, t);
    const q = pointOn(curve, Math.min(1, t + 0.01));
    const r = pointOn(curve, Math.max(0, t - 0.01));
    const dx = q.x - r.x;
    const dy = q.y - r.y;
    const norm = Math.hypot(dx, dy) || 1;
    const envelope = Math.sin(Math.PI * t);
    const out = envelope * (bow * Math.sin(Math.PI * t) + signed(o.seed + 389 * (o.boil + 1), i) * o.jitter);
    points.push({x: p.x - (dy / norm) * out, y: p.y + (dx / norm) * out});
  }
  return {d: smooth(points), length: polylineLength(points), points};
}

/** A short stroke from `a` to `b` that bends a little to one side, as a quick flick of a marker does. */
export function handDash(a: Point, b: Point, bend: number): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = -(b.y - a.y) / length;
  const ny = (b.x - a.x) / length;
  return `M ${f(a.x)} ${f(a.y)} Q ${f(mx + nx * bend)} ${f(my + ny * bend)} ${f(b.x)} ${f(b.y)}`;
}

/** A loop drawn round a point a little more than once, opening out as it goes: a ring scribbled round something. */
export function handRing(c: Point, radius: number, o: {seed: number; boil: number; turns: number; open: number; squash?: number}): Stroke {
  const steps = Math.max(10, Math.round(12 * o.turns));
  const start = unit(o.seed, 1) * 360 + o.boil * 47;
  const squash = o.squash ?? 1;
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = ((start + 360 * o.turns * t) * Math.PI) / 180;
    const r = radius * (1 + o.open * (t - 0.3)) + signed(o.seed + 211 * (o.boil + 1), i) * radius * 0.035;
    points.push({x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) * squash});
  }
  return {d: smooth(points), length: polylineLength(points)};
}

/** A filled blob a little out of round, like a dot pressed with a marker. */
export function handBlob(c: Point, radius: number, seed: number, boil: number): string {
  const points: Point[] = [];
  for (let i = 0; i < 7; i++) {
    const a = ((i / 7) * 360 + unit(seed, 2) * 50) * (Math.PI / 180);
    const r = radius * (0.92 + 0.14 * unit(seed + 97 * (boil + 1), i));
    points.push({x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a)});
  }
  return smooth(points, true);
}

/**
 * A scribble that crosses out a w x h box: one stroke zig-zagging corner to corner on the diagonal, its turns a
 * little uneven. Ends `margin` px inside the box.
 */
export function hatch(w: number, h: number, o: {seed: number; boil: number; spacing: number; margin: number}): Stroke {
  const m = o.margin;
  const step = o.spacing * Math.SQRT2;
  const points: Point[] = [];
  const wobble = (index: number): number => signed(o.seed + 53 * (o.boil + 1), index);
  // The diagonal x + y = c cut to the box, from its lower left end to its upper right one; each end of each
  // stroke lands a little off the diagonal and a little short of the edge, as a fast hand's strokes do.
  const end = (c: number, low: boolean, index: number): Point => {
    const cc = c + wobble(index) * 7;
    const x = low ? Math.max(m, cc - (h - m)) : Math.min(w - m, cc - m);
    const short = (0.2 + 0.8 * unit(o.seed, 300 + index)) * 9 * (low ? 1 : -1);
    return {x: x + short * 0.7, y: cc - x - short * 0.7};
  };
  let k = 0;
  for (let c = 2 * m + step * 0.35; c < w + h - 2 * m - step * 0.25; c += step * (0.8 + 0.4 * unit(o.seed, 200 + k)), k++) {
    const a = end(c, true, 2 * k);
    const b = end(c, false, 2 * k + 1);
    if (Math.hypot(b.x - a.x, b.y - a.y) < 8) continue;
    if (k % 2 === 0) points.push(a, b);
    else points.push(b, a);
  }
  return {d: jagged(points), length: polylineLength(points)};
}

/**
 * Dash pattern that shows the first `drawn` px of a stroke `total` px long, in dashes of `dash` and gaps of `gap`
 * px; null for a solid stroke. SVG has one dash pattern per stroke, so a dashed line being drawn in needs its
 * dashes written out.
 */
export function revealPattern(drawn: number, total: number, dash: number | null, gap: number): string {
  const rest = total + 40;
  if (dash === null) return `${Math.max(0, drawn).toFixed(1)} ${rest.toFixed(1)}`;
  const parts: number[] = [];
  let used = 0;
  while (used + dash < drawn) {
    parts.push(dash, gap);
    used += dash + gap;
  }
  if (used < drawn) parts.push(drawn - used, rest);
  else if (parts.length > 0) parts[parts.length - 1] = rest;
  else parts.push(0, rest);
  return parts.map((x) => x.toFixed(1)).join(' ');
}

/** The dash attributes that draw the first `share` of a stroke: nothing at 0, all of it (and no pattern) at 1. */
export const drawn = (stroke: Stroke, share: number): {strokeDasharray?: string} =>
  share >= 0.999 ? {} : {strokeDasharray: revealPattern(stroke.length * Math.max(0, share), stroke.length, null, 0)};
