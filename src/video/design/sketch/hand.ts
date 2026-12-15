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
import {pointOn, type Box, type Curve, type Point} from '../../kit/geometry';

/** Frames between two redraws of every hand-drawn line. */
export const BOIL_FRAMES = 8;
/** How many drawings of each line take turns. */
const BOIL_VARIANTS = 3;

/** Which of the drawings of every line is shown at `frame`. Everything boils on the same beat, like redrawn frames. */
export const boilOf = (frame: number): number => (((Math.floor(frame / BOIL_FRAMES) % BOIL_VARIANTS) + BOIL_VARIANTS) % BOIL_VARIANTS);

/**
 * A stroke: its SVG path data and roughly how long it is, for drawing it in with a dash. A stroke kept in a room
 * also has `line`: points along the middle of the stroke as it is drawn, no more than a pixel apart (see
 * `keptCurve`), so that the straight pieces between them stray from it by a few hundredths of a pixel at most.
 */
export type Stroke = {d: string; length: number; line?: Point[]};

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

/** Points along the open curve `smooth` draws through `points`, `perPiece` to each piece between two of them, both ends included. */
export function smoothSamples(points: readonly Point[], perPiece = 8): Point[] {
  const n = points.length;
  if (n < 3) return [...points];
  const at = (i: number): Point => points[Math.min(n - 1, Math.max(0, i))]!;
  const out: Point[] = [];
  for (let i = 0; i < n - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = {x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6};
    const c2 = {x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6};
    for (let k = 0; k < perPiece; k++) {
      const t = k / perPiece;
      const u = 1 - t;
      out.push({x: u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x, y: u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y});
    }
  }
  out.push(points[n - 1]!);
  return out;
}

/** Straight pieces through every point, for a scribble that turns sharply. */
export const jagged = (points: readonly Point[]): string => points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${f(p.x)} ${f(p.y)}`).join(' ');

/**
 * A point on an outline a loop is drawn round: the direction straight out of it there, the side it is on and how far
 * along that side (`u`, 0 to 1: a side bows most in its middle), and its place round the outline (what its wavering
 * is drawn from). A point of a corner (`corner`) does not bow.
 */
export type RimPoint = Point & {nx: number; ny: number; side: number; u: number; index: number; corner?: boolean};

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
      points.push({x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a), side: index, u: i / 3, index: points.length, corner: true});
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
  /** Largest bow outwards, when sides bow either way and that is to be less than `bow`. */
  bowOut?: number;
  /** Bow every side outwards, as a hand circling something does, instead of either way; with a negative `bow`, inwards. */
  outward?: boolean;
  /** Largest push of one point that is redrawn on every boil, in px. */
  jitter: number;
  /**
   * Corner radii to use instead of drawing each from `radius` (top left first, clockwise): for a stroke that has to
   * keep its corners where another one has them.
   */
  radii?: readonly number[];
  /** Where the stroke has to stay: see `Room`. Without it the stroke goes wherever its hand takes it. */
  room?: Room;
};

/** The radius each corner of a loop drawn with these options gets: top left first, clockwise. */
export function loopRadii(w: number, h: number, o: Pick<LoopOptions, 'inset' | 'radius' | 'seed' | 'radii'>): number[] {
  const room = Math.max(2, Math.min(w, h) / 2 - Math.max(0, o.inset) - 1);
  return [0, 1, 2, 3].map((c) => Math.min(room, Math.max(4, o.radii?.[c] ?? o.radius * (0.7 + 0.6 * unit(o.seed, 10 + c)))));
}

/**
 * One pass of a marker around a w x h box: a rounded rectangle whose sides bow a little, whose corners are
 * each rounded their own way, which starts somewhere near a corner and runs on past where it started.
 */
export function handLoop(w: number, h: number, o: LoopOptions): Stroke {
  const radii = loopRadii(w, h, o);
  return handRim(rim(o.inset, o.inset, w - 2 * o.inset, h - 2 * o.inset, radii, 44), o);
}

/** How a loop is drawn round an outline it is handed (`handRim`): everything `LoopOptions` says but where the outline is. */
export type RimOptions = Omit<LoopOptions, 'inset' | 'radius' | 'radii'>;

/**
 * One pass of a marker round any closed outline, as `handLoop` draws one round a rounded rectangle: started at
 * `start` of the way round from its first point, run on past where it started, each side bowing its own way, every
 * point wavering on every boil, and kept in `room` when it has one. The outline is handed as points with the way out
 * of it at each (`RimPoint`), clockwise on screen: the outline of a symbol of the whiteboard (symbols/rim.ts).
 */
export function handRim(base: readonly RimPoint[], o: RimOptions): Stroke {
  const n = base.length;
  // Distance of every point from the first one, round the loop.
  const along: number[] = [0];
  for (let i = 1; i <= n; i++) along.push(along[i - 1]! + Math.hypot(base[i % n]!.x - base[i - 1]!.x, base[i % n]!.y - base[i - 1]!.y));
  const perimeter = along[n]!;
  const startAt = (((o.start % 1) + 1) % 1) * perimeter;
  const overshoot = o.overshoot * (0.85 + 0.3 * unit(o.seed + 31 * o.boil, 3));
  const endAt = startAt + perimeter + overshoot;
  // Each side bows its own way, as much as its seed says; the four sides of a rounded rectangle are sides 0 to 3.
  const bows = new Map<number, number>();
  const bowOf = (s: number): number => {
    const known = bows.get(s);
    if (known !== undefined) return known;
    let bow: number;
    if (o.outward) bow = (0.4 + 0.6 * unit(o.seed, 20 + s)) * o.bow;
    else {
      const way = signed(o.seed, 20 + s);
      bow = way * (way > 0 ? (o.bowOut ?? o.bow) : o.bow);
    }
    bows.set(s, bow);
    return bow;
  };

  /** Where the stroke passes a rim point on this boil, and the way out of the box there. */
  const place = (p: RimPoint, s: number): {out: Point; normal: Point} => {
    const tau = (s - startAt) / perimeter;
    const bow = p.corner ? 0 : bowOf(p.side) * Math.sin(Math.PI * p.u);
    const jitter = signed(o.seed + 977 * (o.boil + 1), p.index) * o.jitter;
    // The stroke starts a touch inside the line and leaves it outwards as it closes.
    const drift = o.drift * smoothstep(0.86, 1 + overshoot / perimeter, tau) + (o.lead ?? -0.35 * o.drift) * (1 - smoothstep(0, 0.08, tau));
    const out = bow + jitter + drift;
    return {out: {x: p.x + p.nx * out, y: p.y + p.ny * out}, normal: {x: p.nx, y: p.ny}};
  };
  /** The point at distance `s` from the first one, between the two rim points around it. */
  const between = (s: number): {out: Point; normal: Point} => {
    const lap = Math.floor(s / perimeter);
    const local = s - lap * perimeter;
    let i = 0;
    while (i < n - 1 && along[i + 1]! <= local) i++;
    const a = base[i]!;
    const b = base[(i + 1) % n]!;
    const t = (local - along[i]!) / Math.max(0.001, along[i + 1]! - along[i]!);
    const pa = place(a, s);
    const pb = place(b, s);
    const mix = (u: Point, v: Point): Point => ({x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t});
    return {out: mix(pa.out, pb.out), normal: mix(pa.normal, pb.normal)};
  };

  const marks = [between(startAt)];
  for (let lap = 0; lap < 3; lap++) {
    for (let i = 0; i < n; i++) {
      const s = along[i]! + lap * perimeter;
      if (s > startAt + 0.5 && s < endAt - 0.5) marks.push(place(base[i]!, s));
    }
  }
  marks.push(between(endAt));
  const points = marks.map((m) => m.out);
  if (o.room) return keptCurve(points, marks.map((m) => m.normal), o.room);
  return {d: smooth(points), length: polylineLength(points)};
}

/**
 * Where a stroke drawn inside a box has to stay: inside the box (0..w x 0..h), and `clear` px away from each box in
 * `keep` (the icon and the lines of text written in it), all of its ink, its width and its wavering included.
 */
export type Room = {
  w: number;
  h: number;
  keep: readonly Box[];
  clear: number;
  /** Half the width of the stroke: the widest it is drawn at, if that changes. */
  half: number;
};

/**
 * How far a smooth curve through points that are each pushed up to 1 px can stray from the curve through the
 * points as they were (see `smooth`): the weights with which it mixes its four nearest points add up to 1.25 at
 * most. A loop wavers this many times its `jitter` off where its hand meant it to run.
 */
export const WAVER_REACH = 1.25;
/** Room left for the curve between the points it is checked at, and for writing its numbers to a tenth of a pixel. */
export const ROOM_SLACK = 0.3;

/** The control points of the piece of the smooth curve through `points` (see `smooth`) from point `i` to point `i + 1`. */
function piece(points: readonly Point[], i: number): [Point, Point, Point, Point] {
  const n = points.length;
  const at = (k: number): Point => points[Math.min(n - 1, Math.max(0, k))]!;
  const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  return [p1, {x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6}, {x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6}, p2];
}

const bezierAt = ([a, b, c, d]: readonly [Point, Point, Point, Point], t: number): Point => {
  const u = 1 - t;
  return {x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y};
};

/** How far `p` is from the box `b`: 0 on it or inside it. */
const distanceToBox = (p: Point, b: Box): number =>
  Math.hypot(Math.max(b.cx - b.w / 2 - p.x, 0, p.x - b.cx - b.w / 2), Math.max(b.cy - b.h / 2 - p.y, 0, p.y - b.cy - b.h / 2));

/**
 * How far a point where a stroke passes has to move out along `out` (the way out of the box from there) for the
 * stroke's ink, `slack` included, to stay `room.clear` px away from every box it keeps clear of: 0 when it already is.
 */
export function pushNeeded(p: Point, out: Point, room: Room, slack = ROOM_SLACK): number {
  const reach = room.half + room.clear + slack;
  const at = (s: number): Point => ({x: p.x + out.x * s, y: p.y + out.y * s});
  let push = 0;
  for (const box of room.keep) {
    if (distanceToBox(at(push), box) >= reach) continue;
    // Out along `out` the distance only grows once it starts to: halve the step to the first point far enough.
    let low = push;
    let high = push + reach + box.w + box.h;
    for (let i = 0; i < 30; i++) {
      const mid = (low + high) / 2;
      if (distanceToBox(at(mid), box) >= reach) high = mid;
      else low = mid;
    }
    push = high;
  }
  return push;
}

/** A point moved `push` px out along `out`, and back inside its own box if that took it too far. */
export function movedInRoom(p: Point, out: Point, push: number, room: Room, slack = ROOM_SLACK): Point {
  const edge = room.half + slack;
  return {x: Math.min(room.w - edge, Math.max(edge, p.x + out.x * push)), y: Math.min(room.h - edge, Math.max(edge, p.y + out.y * push))};
}

/** How fast a stroke that has to make way eases out and back at most, in px out per px along it. */
export const EASE = 0.35;
/**
 * How sharply the way a stroke is moved may bend, at most, per px along it: where it starts to ease out, where it
 * stops, and over what it keeps clear of, the move bends no more sharply than a circle of 1 / EASE_BEND px (20 px),
 * about as round as the corners of the box.
 */
export const EASE_BEND = 0.05;

/**
 * How far each point of a stroke moves out, given how far it has to (`need`, at `along` px along the stroke, in
 * order): the least smooth curve over the needs that rises and falls by no more than `EASE` px per px and bends no
 * more sharply than `EASE_BEND`, so that a stroke that has to make way swings round what it keeps clear of without a
 * corner anywhere, as a careful hand's would. It is built in two steps. Every need is spread into a hill with a round
 * top (an arc of that bend) and straight sides falling at `EASE`, and at every point the highest hill is taken: that
 * has no sharp top, but a fold where two hills meet, or a hill meets the board. Then every fold is filled with an arc
 * of the same bend: at every point, the least height an upward arc of that bend can pass through while it stays over
 * the hills everywhere (a closing, in the terms of image processing). Both steps only ever raise the curve, so every
 * point moves at least its need. Both are worked out at the points given, a pixel or so apart, not between them,
 * so the slopes and bends between those points can come out a little over those bounds: by a twentieth and a tenth
 * at most, over thousands of made-up stretches of a stroke.
 */
export function easedPush(along: readonly number[], need: readonly number[]): number[] {
  const n = along.length;
  // Where a hill's round top turns into its straight sides, either side of its middle, and how far down it is there.
  const round = EASE / EASE_BEND;
  const drop = (x: number): number => (Math.abs(x) <= round ? (EASE_BEND * x * x) / 2 : EASE * Math.abs(x) - (EASE * round) / 2);
  const hills = new Array<number>(n).fill(0);
  for (let j = 0; j < n; j++) {
    const height = need[j]!;
    if (!(height > 0)) continue;
    // Beyond this the hill is below the board.
    const reach = height / EASE + round / 2;
    for (let i = j; i < n && along[i]! - along[j]! < reach; i++) hills[i] = Math.max(hills[i]!, height - drop(along[i]! - along[j]!));
    for (let i = j - 1; i >= 0 && along[j]! - along[i]! < reach; i--) hills[i] = Math.max(hills[i]!, height - drop(along[j]! - along[i]!));
  }
  const top = Math.max(0, ...hills);
  if (top <= 0) return hills;
  // An arc of this bend rises `top` px over this many px: no point further away can change what a point gets, and a
  // point further than that from every hill stays on the board.
  const span = Math.sqrt((2 * top) / EASE_BEND);
  const first = hills.findIndex((height) => height > 0);
  const last = n - 1 - [...hills].reverse().findIndex((height) => height > 0);
  let from = first;
  while (from > 0 && along[first]! - along[from - 1]! <= span) from--;
  let to = last;
  while (to < n - 1 && along[to + 1]! - along[last]! <= span) to++;
  /** `pick` of each point's value and its neighbours' within `span` (only those from `from` to `to`), each raised by `arc` of the distance. */
  const sweep = (values: readonly number[], pick: (a: number, b: number) => number, arc: (distance: number) => number): number[] =>
    values.map((value, i) => {
      if (i < from || i > to) return value;
      let best = value;
      for (let j = i + 1; j <= to && along[j]! - along[i]! <= span; j++) best = pick(best, values[j]! + arc(along[j]! - along[i]!));
      for (let j = i - 1; j >= from && along[i]! - along[j]! <= span; j--) best = pick(best, values[j]! + arc(along[i]! - along[j]!));
      return best;
    });
  // The highest a downward arc over each point reaches from the hills (outside the stretch, from the board, which is
  // lower than the point's own height)...
  const reached = sweep(hills, Math.max, (distance) => (-EASE_BEND * distance * distance) / 2);
  // ...then the lowest an upward arc through it can be while it stays over that, the board outside the stretch
  // included: an arc through the nearest point of the board outside it, at its least.
  const outside = (i: number): number => Math.min(from > 0 ? along[i]! - along[from - 1]! : Infinity, to < n - 1 ? along[to + 1]! - along[i]! : Infinity);
  return sweep(reached, Math.min, (distance) => (EASE_BEND * distance * distance) / 2).map((value, i) => (i < from || i > to ? value : Math.min(value, (EASE_BEND * outside(i) ** 2) / 2)));
}

/**
 * The smooth curve through `points` (as `smooth` draws it), kept in `room`. It is checked every pixel or so: where the
 * stroke's ink would come within `room.clear` of a box it keeps clear of, it has to move out along `normals` (the way
 * out of the box at each point) by `pushNeeded`, and the move eases in and out along the stroke (`easedPush`), so
 * the stroke swings round what it keeps clear of without a corner; then nothing is let out of its own box. It loses
 * its waver there, as a careful hand's line would. Pieces of the curve where nothing moves are drawn exactly as
 * `smooth` draws them; a piece where something moves is drawn through its checked points.
 */
function keptCurve(points: readonly Point[], normals: readonly Point[], room: Room): Stroke {
  const reach = room.half + room.clear + ROOM_SLACK;
  const edge = room.half + ROOM_SLACK;
  if (points.length < 2) return {d: '', length: 0};
  type Sample = {piece: number; t: number; p: Point; out: Point; need: number; along: number};
  const curves = points.slice(0, -1).map((_, i) => piece(points, i));
  const outAt = (i: number, t: number): Point => {
    const n = {x: normals[i]!.x * (1 - t) + normals[i + 1]!.x * t, y: normals[i]!.y * (1 - t) + normals[i + 1]!.y * t};
    const norm = Math.hypot(n.x, n.y) || 1;
    return {x: n.x / norm, y: n.y / norm};
  };
  // A piece of curve stays inside the box its four control points span: when that box is clear of everything and
  // inside the room, nothing on the piece needs to move.
  const free = curves.map((curve) => {
    const xs = curve.map((p) => p.x);
    const ys = curve.map((p) => p.y);
    const hull = {cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys)};
    return (
      hull.cx - hull.w / 2 >= edge &&
      hull.cx + hull.w / 2 <= room.w - edge &&
      hull.cy - hull.h / 2 >= edge &&
      hull.cy + hull.h / 2 <= room.h - edge &&
      room.keep.every((box) => Math.hypot(Math.max(0, Math.abs(box.cx - hull.cx) - (box.w + hull.w) / 2), Math.max(0, Math.abs(box.cy - hull.cy) - (box.h + hull.h) / 2)) >= reach)
    );
  });
  const sampleAt = (i: number, t: number, along: number): Sample => {
    const p = bezierAt(curves[i]!, t);
    const out = outAt(i, t);
    return {piece: i, t, p, out, need: free[i] ? 0 : pushNeeded(p, out, room), along};
  };
  const samples: Sample[] = [];
  curves.forEach((curve, i) => {
    // Every pixel where it may have to move; every few where it need not, but may ease out for its neighbours.
    const count = Math.max(4, Math.ceil(Math.hypot(curve[3].x - curve[0].x, curve[3].y - curve[0].y) / (free[i] ? 3 : 1)));
    for (let k = i === 0 ? 0 : 1; k <= count; k++) {
      const t = k / count;
      const before = samples[samples.length - 1];
      const p = bezierAt(curve, t);
      samples.push(sampleAt(i, t, before ? before.along + Math.hypot(p.x - before.p.x, p.y - before.p.y) : 0));
    }
  });
  // The push every sample takes: its own need at least, eased in and out smoothly along the stroke.
  const push = samples.some((sample) => sample.need > 0) ? easedPush(samples.map((sample) => sample.along), samples.map((sample) => sample.need)) : samples.map(() => 0);
  const placed = samples.map((sample, k) => movedInRoom(sample.p, sample.out, push[k]!, room));
  const movedAt = placed.map((q, k) => Math.abs(q.x - samples[k]!.p.x) > 1e-9 || Math.abs(q.y - samples[k]!.p.y) > 1e-9);

  const pieces: string[] = [];
  const line: Point[] = [placed[0]!];
  let length = 0;
  let k = 0;
  curves.forEach((curve, i) => {
    // The samples of this piece: from the one it shares with the piece before to the one it shares with the next.
    const from = k;
    while (k + 1 < samples.length && samples[k + 1]!.piece === i) k++;
    // The one it shares with the piece before is that piece's end and this one's start.
    const own = samples.slice(from, k + 1).map((sample, j) => (j === 0 && sample.piece !== i ? {...sample, piece: i, t: 0} : sample));
    const ownPlaced = placed.slice(from, k + 1);
    const moved = movedAt.slice(from, k + 1).some(Boolean);
    if (!moved) {
      const [, c1, c2, end] = curve;
      pieces.push(`C ${f(c1.x)} ${f(c1.y)}, ${f(c2.x)} ${f(c2.y)}, ${f(end.x)} ${f(end.y)}`);
      // Its line: points of the curve no more than a pixel apart (the curve is no longer than its control polygon).
      const count = Math.max(1, Math.ceil(polylineLength(curve)));
      const along = Array.from({length: count}, (_, j) => bezierAt(curve, (j + 1) / count));
      line.push(...along);
      length += polylineLength([curve[0], ...along]);
      return;
    }
    // Where moving them spread two neighbours more than a pixel apart, the points between are placed too.
    const ink: Point[] = [ownPlaced[0]!];
    const between = (a: Sample, pa: number, qa: Point, b: Sample, pb: number, qb: Point, depth: number): void => {
      if (depth < 8 && Math.hypot(qb.x - qa.x, qb.y - qa.y) > 1) {
        const mid = sampleAt(i, (a.t + b.t) / 2, (a.along + b.along) / 2);
        const pm = Math.max(mid.need, (pa + pb) / 2);
        const qm = movedInRoom(mid.p, mid.out, pm, room);
        between(a, pa, qa, mid, pm, qm, depth + 1);
        between(mid, pm, qm, b, pb, qb, depth + 1);
      } else ink.push(qb);
    };
    for (let j = 1; j < own.length; j++) between(own[j - 1]!, push[from + j - 1]!, ownPlaced[j - 1]!, own[j]!, push[from + j]!, ownPlaced[j]!, 0);
    pieces.push(ink.slice(1).map((p) => `L ${f(p.x)} ${f(p.y)}`).join(' '));
    line.push(...ink.slice(1));
    length += polylineLength(ink);
  });
  return {d: `M ${f(placed[0]!.x)} ${f(placed[0]!.y)} ${pieces.join(' ')}`, length, line};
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
 * A closed, filled patch over any outline (as `RimPoint`s, clockwise): the wash of a symbol, laid `shift` off its
 * outline, its edge wavering by `jitter` on every boil. The outline is handed at the inset the wash keeps.
 */
export function handPatchRim(base: readonly RimPoint[], o: {seed: number; boil: number; shift: Point; jitter: number}): string {
  const points = base.map((p) => {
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
