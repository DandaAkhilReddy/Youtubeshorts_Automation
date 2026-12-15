/**
 * The storybook design's drawing kit: small vector maths, smooth paths, fur made of strands, and the soft shading the
 * design is modelled with, all as SVG markup built from numbers.
 *
 * The finish is soft and modelled, but the markup carries no ids and no references (a contact sheet draws many frames
 * in one page): every soft spot of colour is a stack of flat ellipses whose opacities add up to the falloff a radial
 * gradient would give, and every part that must stay inside another (an iris inside the eye's opening, a tongue inside
 * the mouth, the light on the fur inside the head) is cut to it here, in numbers, instead of by a clip path.
 *
 * Pure: every function returns markup or numbers computed only from its arguments. Variation comes from the engine's
 * integer hash with fixed seeds, so a tuft never changes from one frame to the next. No Node APIs.
 */
import {hash01} from '../motion';

export type V = [number, number];
export type V3 = [number, number, number];
/** A point of a spline: x, y and, optionally, its tension (0 is a corner). */
export type SplinePoint = [number, number] | [number, number, number];

export const RAD = Math.PI / 180;
export const DEG = 180 / Math.PI;
export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const clamp01 = (x: number): number => clamp(x, 0, 1);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
export const gauss = (a: number, b: number): number => Math.exp(-(a * a + b * b));

/** A number for markup, to two decimals. */
export const fx = (v: number): string => {
  const r = Math.round(v * 100) / 100;
  return r === 0 ? '0' : String(r);
};
/** To one decimal: the strands, of which there are thousands. */
export const f1 = (v: number): string => {
  const r = Math.round(v * 10) / 10;
  return r === 0 ? '0' : String(r);
};
export const P = (p: V | V3): string => `${fx(p[0])},${fx(p[1])}`;
const P1 = (p: V): string => `${f1(p[0])},${f1(p[1])}`;

export const add = (a: V | V3, b: V | V3): V => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: V | V3, b: V | V3): V => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: V | V3, k: number): V => [a[0] * k, a[1] * k];
export const len = (a: V): number => Math.hypot(a[0], a[1]);
export const unit = (a: V): V => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};
export const perp = (a: V): V => [-a[1], a[0]];
export const rot = (v: V, deg: number): V => {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
};

/** The only source of variation: a hash of an integer and a seed, in [0, 1), and in [-1, 1). */
export const rnd = (n: number, seed: number | string): number => hash01(n, seed);
export const srnd = (n: number, seed: number | string): number => 2 * hash01(n, seed) - 1;

/** Mixes two #RRGGBB colours. */
export function mixCol(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(lerp(v, pb[i]!, clamp01(t))).toString(16).padStart(2, '0')).join('')}`;
}

// ------------------------------------------------------------------------------------------------ transforms

/** A 2D affine matrix [a, b, c, d, e, f], as in SVG. */
export type M = [number, number, number, number, number, number];
export const mat = {
  id: (): M => [1, 0, 0, 1, 0, 0],
  mul: (A: M, B: M): M => [
    A[0] * B[0] + A[2] * B[1],
    A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3],
    A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4],
    A[1] * B[4] + A[3] * B[5] + A[5],
  ],
  apply: (A: M, p: V | V3): V => [A[0] * p[0] + A[2] * p[1] + A[4], A[1] * p[0] + A[3] * p[1] + A[5]],
  /** World rotation of a matrix in SVG degrees (clockwise +). */
  angle: (A: M): number => Math.atan2(A[1], A[0]) * DEG,
};

/** A local transform: translate, rotate (SVG degrees), scale; the attribute text and the matrix, from the same numbers. */
export type Node = {str: string; m: M};
export function node(tx = 0, ty = 0, r = 0, sx = 1, sy = 1): Node {
  const c = Math.cos(r * RAD);
  const s = Math.sin(r * RAD);
  const m: M = [c * sx, s * sx, -s * sy, c * sy, tx, ty];
  let str = `translate(${fx(tx)} ${fx(ty)})`;
  if (r) str += ` rotate(${fx(r)})`;
  if (sx !== 1 || sy !== 1) str += ` scale(${fx(sx)} ${fx(sy)})`;
  return {str, m};
}

// ------------------------------------------------------------------------------------------------ paths

/** Catmull-Rom point between p1 and p2 at t. */
function crPoint(p0: SplinePoint, p1: SplinePoint, p2: SplinePoint, p3: SplinePoint, t: number): V {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

/** A smooth path through points (Catmull-Rom as cubic Beziers). A point's third number is its tension (0 = corner). */
export function spline(pts: readonly SplinePoint[], closed = true): string {
  const n = pts.length;
  if (n < 2) return '';
  const at = (i: number): SplinePoint => pts[closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  let d = `M${P(pts[0] as V)}`;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const k1 = (p1[2] === undefined ? 1 : p1[2]) / 6;
    const k2 = (p2[2] === undefined ? 1 : p2[2]) / 6;
    d += `C${fx(p1[0] + (p2[0] - p0[0]) * k1)},${fx(p1[1] + (p2[1] - p0[1]) * k1)} ${fx(p2[0] - (p3[0] - p1[0]) * k2)},${fx(p2[1] - (p3[1] - p1[1]) * k2)} ${P(p2 as V)}`;
  }
  return closed ? `${d}Z` : d;
}

/** A dense polyline along a closed (or open) Catmull-Rom curve through `pts`. */
export function sampleSpline(pts: readonly SplinePoint[], closed = true, per = 8): V[] {
  const n = pts.length;
  const at = (i: number): SplinePoint => pts[closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  const out: V[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) for (let k = 0; k < per; k++) out.push(crPoint(at(i - 1), at(i), at(i + 1), at(i + 2), k / per));
  if (!closed) out.push([at(n - 1)[0], at(n - 1)[1]]);
  return out;
}

/** Points on an ellipse (closed, clockwise on screen), turned `angle` degrees about its centre. */
export function ellipsePts(cx: number, cy: number, rx: number, ry: number, n = 24, angle = 0): V[] {
  const out: V[] = [];
  const c = Math.cos(angle * RAD);
  const s = Math.sin(angle * RAD);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = rx * Math.cos(a);
    const y = ry * Math.sin(a);
    out.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return out;
}

/** A closed polygon as path data. */
export const polyD = (pts: readonly V[]): string => (pts.length < 3 ? '' : `M${pts.map((p) => P(p)).join('L')}Z`);

/** Arc-length table of a polyline: walks it by distance, with its tangent and outward normal. */
export type Walker = {total: number; point: (s: number) => V; tangent: (s: number) => V; normal: (s: number) => V; cw: boolean};
export function walker(pts: readonly V[], closed = true): Walker {
  const n = pts.length;
  const cum = [0];
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) cum.push(cum[i]! + len(sub(pts[(i + 1) % n]!, pts[i]!)));
  const total = cum[m]!;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  const cw = area > 0;
  const seek = (s0: number): V => {
    const s = closed ? ((s0 % total) + total) % total : clamp(s0, 0, total);
    let lo = 0;
    let hi = m - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cum[mid]! <= s) lo = mid;
      else hi = mid - 1;
    }
    const a = pts[lo]!;
    const b = pts[(lo + 1) % n]!;
    const t = (s - cum[lo]!) / Math.max(1e-9, cum[lo + 1]! - cum[lo]!);
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  };
  const tangent = (s: number): V => unit(sub(seek(s + 1.5), seek(s - 1.5)));
  const normal = (s: number): V => {
    const t = tangent(s);
    return cw ? [t[1], -t[0]] : [-t[1], t[0]];
  };
  return {total, point: seek, tangent, normal, cw};
}

// ------------------------------------------------------------------------------------------------ fur made of strands

/** One tapered strand as path data: root r (w wide), tip t, bent sideways by `bend` lengths at its middle. */
export function strandD(r: V, t: V, w: number, bend = 0): string {
  const v = sub(t, r);
  const l = len(v) || 1;
  const d = mul(v, 1 / l);
  const p = perp(d);
  const m = add(add(r, mul(v, 0.5)), mul(p, bend * l));
  return `M${P1(add(r, mul(p, -w / 2)))}Q${P1(add(m, mul(p, -w * 0.3)))} ${P1(t)}Q${P1(add(m, mul(p, w * 0.3)))} ${P1(add(r, mul(p, w / 2)))}Z`;
}

export type StrandOptions = {
  seed: string;
  gap?: number;
  len?: number;
  /** A length factor along the contour (0 = no strand there). */
  lenAt?: (t: number, p: V, n: V) => number;
  inside?: number;
  width?: number;
  spread?: number;
  bend?: number;
  curl?: number;
  clump?: number;
  vary?: number;
  flow?: (p: V, n: V, t: number) => V;
};

/**
 * Strands across a contour: every `gap` units a small clump grows from inside it to past it, along the outward normal
 * turned by `flow` (gravity, the coat's lie) and a hashed spread. All strands go into one path, which keeps a frame cheap.
 */
export function edgeStrands(W: Walker, o: StrandOptions): string {
  const seed = o.seed;
  const n = Math.max(3, Math.round(W.total / (o.gap ?? 7)));
  const inside = o.inside ?? 0.4;
  const clump = o.clump ?? 1;
  const vary = o.vary ?? 0.35;
  const w0 = o.width ?? 4;
  let d = '';
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5 + 0.4 * srnd(i, seed)) / n;
    const s = t * W.total;
    const p = W.point(s);
    const nr = W.normal(s);
    const k = o.lenAt ? o.lenAt(((t % 1) + 1) % 1, p, nr) : 1;
    if (!(k > 0.06)) continue;
    const L = (o.len ?? 14) * k * (1 - vary + 2 * vary * rnd(i, `${seed}1`)) * (rnd(i, `${seed}5`) < 0.12 ? 1.25 : 1);
    let dir = o.flow ? unit(add(nr, o.flow(p, nr, t))) : nr;
    dir = rot(dir, srnd(i, `${seed}2`) * (o.spread ?? 10));
    const curl = (o.curl === undefined || o.curl === 0 ? Math.sign(srnd(i, `${seed}4`)) : o.curl) * (o.bend ?? 0.12);
    const tng = perp(dir);
    for (let j = 0; j < clump; j++) {
      const f = clump === 1 ? 0 : j / (clump - 1) - 0.5;
      const dj = rot(dir, f * 16 + srnd(i * 7 + j, `${seed}6`) * 4);
      const lj = L * (1 - 0.28 * Math.abs(f) * 2 + 0.12 * srnd(i * 7 + j, `${seed}7`));
      const base = add(p, mul(tng, f * w0 * 1.1));
      const root = sub(base, mul(dj, lj * inside));
      const tip = add(base, mul(dj, lj * (1 - inside)));
      d += strandD(root, tip, w0 * (0.8 + 0.4 * rnd(i * 7 + j, `${seed}3`)), curl * (1 + 0.3 * f));
    }
  }
  return d;
}

/** A lock of fur: `k` strands fanning from about `root` toward `dir`, about `L` long, as path data. */
export function lock(root: V, dir: V, L: number, k: number, w: number, seed: string, spread = 22, bend = 0.12): string {
  const d0 = unit(dir);
  const p = perp(d0);
  let d = '';
  for (let j = 0; j < k; j++) {
    const f = k === 1 ? 0 : j / (k - 1) - 0.5;
    const r = add(root, mul(p, f * w * 1.6 + srnd(j, seed) * w * 0.3));
    const dj = rot(d0, f * spread + srnd(j, `${seed}1`) * 6);
    const lj = L * (0.7 + 0.45 * rnd(j, `${seed}2`)) * (1 - 0.35 * Math.abs(f));
    d += strandD(r, add(r, mul(dj, lj)), w * (0.8 + 0.4 * rnd(j, `${seed}3`)), bend + srnd(j, `${seed}4`) * 0.05);
  }
  return d;
}

/** The light comes from the upper left: how much a surface with outward normal n faces it (0..1). */
export const LIGHT: V = unit([-0.62, -0.78]);
export const litBy = (n: V): number => clamp01((n[0] * LIGHT[0] + n[1] * LIGHT[1]) * 1.25 - 0.1);

export type FurOptions = StrandOptions & {
  /** The coat's own colour, and the strands over its edge (the coat's colour unless given). */
  fill: string;
  strandFill?: string;
  /** The deep layer of strands behind, and the lit tips toward the light. */
  deep: string | null;
  deepAlpha?: number;
  tip: string;
  litAlpha?: number;
  strandAlpha?: number;
  /** Samples per spline segment of the contour. */
  per?: number;
  /** Level of detail: above 1, fewer and slightly wider strands (a figure drawn small). */
  lod?: number;
  /** Markup laid over the coat's body, under the strands over its edge: its light and shade. */
  shading?: string;
};

/**
 * A furry shape: a deep layer of strands behind, the body of the coat, its shading, strands over its edge in the same
 * fill and lit tips toward the light. `contour` is a closed list of points (smoothed by a spline).
 */
export function furShape(contour: readonly SplinePoint[], o: FurOptions): string {
  const dense = sampleSpline(contour, true, o.per ?? 5);
  const W = walker(dense, true);
  const body = spline(contour);
  const lod = o.lod ?? 1;
  const gap = (o.gap ?? 7) * lod;
  const wid = (o.width ?? 4) * Math.sqrt(lod);
  const back = o.deep ? edgeStrands(W, {...o, seed: `${o.seed}b`, len: (o.len ?? 14) * 1.1, inside: 0.3, gap: gap * 1.15, width: wid * 1.15}) : '';
  const front = edgeStrands(W, {...o, seed: `${o.seed}f`, inside: 0.5, gap, width: wid});
  const lit = edgeStrands(W, {
    ...o,
    seed: `${o.seed}l`,
    inside: 0.62,
    len: (o.len ?? 14) * 0.75,
    gap: gap * 1.4,
    width: wid * 0.75,
    clump: 2,
    lenAt: (t, p, n) => (o.lenAt ? o.lenAt(t, p, n) : 1) * litBy(n),
  });
  let s = back ? `<path d="${back}" fill="${o.deep}"${o.deepAlpha ? ` opacity="${fx(o.deepAlpha)}"` : ''}/>` : '';
  s += `<path d="${body}" fill="${o.fill}"/>`;
  if (o.shading) s += o.shading;
  s += `<path d="${front}" fill="${o.strandFill ?? o.fill}"${o.strandAlpha ? ` opacity="${fx(o.strandAlpha)}"` : ''}/>`;
  if (lit) s += `<path d="${lit}" fill="${o.tip}" opacity="${fx(o.litAlpha ?? 0.7)}"/>`;
  return s;
}

// ------------------------------------------------------------------------------------------------ cutting one shape to another

/** The convex hull of points (Andrew's monotone chain), clockwise on screen. */
export function hull(points: readonly V[]): V[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: V, a: V, b: V): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: V[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: V[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** A polygon cut to a convex one (Sutherland-Hodgman). `clip` must be convex; either winding works. */
export function clipConvex(subject: readonly V[], clip: readonly V[]): V[] {
  if (clip.length < 3) return [];
  let area = 0;
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i]!;
    const b = clip[(i + 1) % clip.length]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  const sign = area > 0 ? 1 : -1;
  let out: V[] = [...subject];
  for (let i = 0; i < clip.length && out.length > 0; i++) {
    const a = clip[i]!;
    const b = clip[(i + 1) % clip.length]!;
    const inside = (p: V): boolean => sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) >= 0;
    const cut = (p: V, q: V): V => {
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) return q;
      const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den;
      return [p[0] + dx * t, p[1] + dy * t];
    };
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j]!;
      const q = input[(j + 1) % input.length]!;
      const pi = inside(p);
      const qi = inside(q);
      if (pi && qi) out.push(q);
      else if (pi && !qi) out.push(cut(p, q));
      else if (!pi && qi) {
        out.push(cut(p, q));
        out.push(q);
      }
    }
  }
  return out;
}

/** A curve that is a function of x: points sorted by x, read by linear interpolation (flat past its ends). */
export type Fx = readonly V[];
export function fxAt(curve: Fx, x: number): number {
  const n = curve.length;
  if (x <= curve[0]![0]) return curve[0]![1];
  if (x >= curve[n - 1]![0]) return curve[n - 1]![1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (curve[mid]![0] <= x) lo = mid;
    else hi = mid;
  }
  const a = curve[lo]!;
  const b = curve[hi]!;
  return lerp(a[1], b[1], (x - a[0]) / Math.max(1e-9, b[0] - a[0]));
}

/** The span a convex polygon covers on the vertical line at x, or null. */
function spanAtX(poly: readonly V[], x: number): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    if ((a[0] - x) * (b[0] - x) > 0) continue;
    if (a[0] === b[0]) {
      lo = Math.min(lo, a[1], b[1]);
      hi = Math.max(hi, a[1], b[1]);
      continue;
    }
    const y = lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0]));
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return lo <= hi ? [lo, hi] : null;
}

/**
 * The part of a convex polygon that lies between two curves (a band: below `top`, above `bottom`), as path data: an
 * iris inside the eye's opening between its lids, a tongue inside the mouth. Exact for any shape of the two curves,
 * as long as each is a function of x; the band may close in places, which splits the part in pieces.
 */
export function bandClip(poly: readonly V[], top: Fx, bottom: Fx, steps = 22): string {
  if (poly.length < 3) return '';
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const p of poly) {
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
  }
  x0 = Math.max(x0, top[0]![0], bottom[0]![0]);
  x1 = Math.min(x1, top[top.length - 1]![0], bottom[bottom.length - 1]![0]);
  if (!(x1 > x0)) return '';
  const pad = (x1 - x0) * 1e-4;
  let d = '';
  let upper: V[] = [];
  let lower: V[] = [];
  const flush = (): void => {
    if (upper.length >= 2) d += `M${upper.map((p) => P(p)).join('L')}L${lower.reverse().map((p) => P(p)).join('L')}Z`;
    upper = [];
    lower = [];
  };
  for (let i = 0; i <= steps; i++) {
    const x = lerp(x0 + pad, x1 - pad, i / steps);
    const span = spanAtX(poly, x);
    const a = span ? Math.max(span[0], fxAt(top, x)) : 0;
    const b = span ? Math.min(span[1], fxAt(bottom, x)) : 0;
    if (span && b > a) {
      upper.push([x, a]);
      lower.push([x, b]);
    } else flush();
  }
  flush();
  return d;
}

// ------------------------------------------------------------------------------------------------ soft colour without gradients

/**
 * A soft spot of colour fading to nothing: `alpha` at its centre, 45 % of it at 55 % of the radius, none at the edge,
 * as nested flat ellipses whose opacities add up to that falloff. Cut to the convex polygon `inside`, when given.
 */
export function glow(c: V, rx: number, ry: number, color: string, alpha: number, angle = 0, inside: readonly V[] | null = null, steps = 6): string {
  if (!(rx > 0.2 && ry > 0.2) || alpha <= 0.005) return '';
  const profile = (r: number): number => (r <= 0.55 ? lerp(alpha, alpha * 0.45, r / 0.55) : lerp(alpha * 0.45, 0, (r - 0.55) / 0.45));
  let s = '';
  let shown = 0;
  for (let k = 0; k < steps; k++) {
    const outer = 1 - k / steps;
    const inner = 1 - (k + 1) / steps;
    const want = profile((outer + inner) / 2);
    const a = 1 - (1 - want) / (1 - shown);
    shown = want;
    if (a <= 0.004) continue;
    if (inside) {
      const cut = clipConvex(ellipsePts(c[0], c[1], rx * outer, ry * outer, 28, angle), inside);
      if (cut.length >= 3) s += `<path d="${polyD(cut)}" fill="${color}" opacity="${fx(a)}"/>`;
    } else {
      const tr = angle ? ` transform="rotate(${fx(angle)} ${fx(c[0])} ${fx(c[1])})"` : '';
      s += `<ellipse cx="${fx(c[0])}" cy="${fx(c[1])}" rx="${fx(rx * outer)}" ry="${fx(ry * outer)}" fill="${color}" opacity="${fx(a)}"${tr}/>`;
    }
  }
  return s;
}

/**
 * Concentric rings of colour from the edge inward, the steps of a radial ramp: `stops` are [radius share, colour],
 * from the outside (1) in. Each ring is cut to `inside`. What a radial gradient fill did, without one.
 */
export function rings(c: V, r: number, stops: ReadonlyArray<[number, string]>, inside: readonly V[], steps = 9, ry = r): string {
  let s = '';
  for (let k = 0; k < steps; k++) {
    const share = 1 - k / steps;
    let color = stops[0]![1];
    for (let i = 1; i < stops.length; i++) {
      const [s0, c0] = stops[i - 1]!;
      const [s1, c1] = stops[i]!;
      if (share <= s0 && share >= s1) color = mixCol(c0, c1, (s0 - share) / Math.max(1e-6, s0 - s1));
      else if (share < s1) color = c1;
    }
    const cut = clipConvex(ellipsePts(c[0], c[1], r * share, ry * share, 36), inside);
    if (cut.length >= 3) s += `<path d="${polyD(cut)}" fill="${color}"/>`;
  }
  return s;
}

/** Whether a point is inside a polygon (even-odd). */
export function insidePoly(p: V, poly: readonly V[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Points of a cubic Bezier. */
export function bezierPts(p0: V, p1: V, p2: V, p3: V, n = 10): V[] {
  const out: V[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

/** A sampled curve sorted by x, as `fxAt` reads it. */
export const asFx = (pts: readonly V[]): V[] => [...pts].sort((a, b) => a[0] - b[0]);

/** A capsule's outline from (0, 0) down to (0, L), r0 and r1 its radii at the ends. */
export function capsulePts(L: number, r0: number, r1: number, n = 5): SplinePoint[] {
  const pts: SplinePoint[] = [];
  for (let i = 0; i <= n; i++) pts.push([lerp(r0, r1, i / n), (L * i) / n]);
  for (let i = 1; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    pts.push([r1 * Math.cos(a), L + r1 * Math.sin(a)]);
  }
  for (let i = n; i >= 0; i--) pts.push([-lerp(r0, r1, i / n), (L * i) / n]);
  for (let i = 1; i < 6; i++) {
    const a = Math.PI + (i / 6) * Math.PI;
    pts.push([r0 * Math.cos(a), r0 * Math.sin(a)]);
  }
  return pts;
}

/** The light's direction in a part's own frame, for a part turned `worldRot` degrees (and mirrored if mx < 0). */
export const localLight = (worldRot: number, mx = 1): V => {
  const l = rot(LIGHT, -worldRot);
  return [l[0] * mx, l[1]];
};
