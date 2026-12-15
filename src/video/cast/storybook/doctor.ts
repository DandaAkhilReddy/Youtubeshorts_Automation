/**
 * The doctor's body in the storybook finish: a chubby baby macaque in a white coat three sizes too big (sleeves
 * rolled twice, hem near his ankles, open on a fluffy tummy), a small teal stethoscope and a necklace of chunky
 * plastic toy links in the channel's colours with a teal enamel heart. Big bare grey-pink hands, long bare feet, a
 * short stub of a tail.
 *
 * The figure is a tree of groups, each with its pivot at its origin, so a parent's turn carries its children: the
 * root at the hip joint, the torso and its chest, the head on the neck, each arm (upper, fore, hand) on its shoulder,
 * each leg (thigh, shin, foot) on its hip. pose.ts turns the engine's state into the angles and lengths here.
 *
 * Rig units, y down; pure markup from numbers, no ids or references (see kit.ts).
 */
import type {HandShape} from '../types';
import {HEAD, drawHead, type HeadPose} from './head';
import {
  type M,
  type Node,
  type V,
  type V3,
  type SplinePoint,
  DEG,
  LIGHT,
  P,
  add,
  capsulePts,
  clamp,
  clamp01,
  furShape,
  fx,
  glow,
  hull,
  lerp,
  localLight,
  lock,
  mat,
  mixCol,
  mul,
  node,
  perp,
  rnd,
  smooth,
  spline,
  srnd,
  sub,
  unit,
} from './kit';
import {ACC, COAT, FUR, LINE, SKIN} from './palette';

/** The torso and coat tables are kept in the first sketches' units and squashed by TY when projected. */
export const TY = 0.88;
/** The doctor's measures in rig units: a chubby six-month baby, his head with its fur about 40 % of his height. */
export const DR = {
  thigh: 68,
  shin: 64,
  ankle: 24,
  hipX: 50,
  shoulderY: -248,
  shoulderIn: -6,
  upperArm: 94,
  foreArm: 86,
  handScale: 1.12,
  neck: 282 * TY,
  hem: 116,
} as const;
/** The hip joint's height when he stands, knees a touch soft. */
export const DR_HIP_UNITS = DR.ankle + (DR.thigh + DR.shin) * 0.96;

// Torso cross-sections from the hip joint up (table units): [y, half-width, half-depth, forward offset of the centre].
const TORSO: V3x4[] = [
  [34, 70, 58, 6],
  [0, 104, 90, 16],
  [-50, 116, 104, 34],
  [-110, 112, 100, 30],
  [-170, 98, 82, 14],
  [-220, 88, 64, 3],
  [-256, 80, 54, -2],
  [-292, 50, 40, -4],
];
// The coat, too big for him: [y, half-width, half-depth, forward offset, half-angle of the open front in degrees].
const COATS: number[][] = [
  [-278, 80, 54, 0, 14],
  [-256, 110, 74, 1, 16],
  [-205, 117, 86, 8, 19],
  [-150, 124, 96, 14, 25],
  [-92, 130, 106, 18, 31],
  [-30, 131, 106, 16, 31],
  [30, 132, 106, 12, 27],
  [80, 136, 108, 8, 24],
  [DR.hem, 140, 110, 6, 23],
];
type V3x4 = [number, number, number, number];
const TORSO_ASC: number[][] = TORSO.slice().reverse();
const COATS_ASC: number[][] = COATS;

/** A row of a table at height y, interpolated. */
function section(table: readonly number[][], y: number): number[] {
  const rows = table[0]![0]! < table[table.length - 1]![0]! ? table : table.slice().reverse();
  if (y <= rows[0]![0]!) return rows[0]!;
  if (y >= rows[rows.length - 1]![0]!) return rows[rows.length - 1]!;
  for (let i = 1; i < rows.length; i++) {
    if (y <= rows[i]![0]!) {
      const a = rows[i - 1]!;
      const b = rows[i]!;
      const t = (y - a[0]!) / (b[0]! - a[0]!);
      return a.map((v, k) => (k === 0 ? y : lerp(v, b[k]!, t)));
    }
  }
  return rows[rows.length - 1]!;
}

type Body = {
  ct: number;
  st: number;
  at: (table: readonly number[][], y: number, phi: number, off?: number) => V3;
  extent: (table: readonly number[][], y: number, off?: number) => V;
  limbPhi: (table: readonly number[][], y: number) => number;
};

/** Projects points on the torso and coat for a body turned by `turn` (a quarter turn each way). */
function bodyProjector(turn: number): Body {
  const th = clamp(turn, -1, 1) * 90 * (Math.PI / 180);
  const ct = Math.cos(th);
  const st = Math.sin(th);
  const at = (table: readonly number[][], y: number, phi: number, off = 0): V3 => {
    const r = section(table, y);
    const ph = (phi * Math.PI) / 180;
    const x = (r[1]! + off) * Math.cos(ph);
    const z = r[3]! + (r[2]! + off) * Math.sin(ph);
    return [x * ct + z * st, y * TY, -x * st + z * ct];
  };
  const extent = (table: readonly number[][], y: number, off = 0): V => {
    const r = section(table, y);
    const A = r[1]! + off;
    const B = r[2]! + off;
    const h = Math.sqrt(A * A * ct * ct + B * B * st * st);
    const c = r[3]! * st;
    return [c - h, c + h];
  };
  const limbPhi = (table: readonly number[][], y: number): number => {
    const r = section(table, y);
    return Math.atan2(r[2]! * st, r[1]! * ct) * DEG;
  };
  return {ct, st, at, extent, limbPhi};
}

function torsoContour(B: Body): V[] {
  const ys = [-292, -270, -240, -200, -150, -100, -50, -10, 20, 34];
  const right: V[] = [];
  const left: V[] = [];
  for (const y of ys) {
    const [l, r] = B.extent(TORSO_ASC, y);
    right.push([r, y * TY]);
    left.push([l, y * TY]);
  }
  const bottom = B.at(TORSO_ASC, 46, 90, 0);
  return right.concat([[bottom[0], 48 * TY]], left.reverse());
}

/** The visible part of one coat panel, row by row: side -1 runs from the left front edge round to the back, +1 the right. */
function coatPanel(B: Body, side: number, swing: number): {pts: V[]; lo: V[]; hi: V[]} | null {
  const ys: number[] = [];
  for (let y = -276; y <= DR.hem; y += 13) ys.push(y);
  if (ys[ys.length - 1] !== DR.hem) ys.push(DR.hem);
  const lo: V[] = [];
  const hi: V[] = [];
  for (const y of ys) {
    const r = section(COATS_ASC, y);
    const psi = r[4]!;
    const a0 = side < 0 ? 90 + psi : -90;
    const a1 = side < 0 ? 270 : 90 - psi;
    const phis: number[] = [];
    for (let k = 0; k <= 20; k++) phis.push(lerp(a0, a1, k / 20));
    const lp = B.limbPhi(COATS_ASC, y);
    for (const c of [lp, lp + 180, lp - 180, lp + 360]) if (c > a0 && c < a1) phis.push(c);
    let mn = Infinity;
    let mx = -Infinity;
    for (const ph of phis) {
      const p = B.at(COATS_ASC, y, ph);
      if (p[2] < -0.5) continue;
      mn = Math.min(mn, p[0]);
      mx = Math.max(mx, p[0]);
    }
    if (mn < mx) {
      const sh = swing * smooth(-40, DR.hem, y);
      lo.push([mn + sh, y * TY]);
      hi.push([mx + sh, y * TY]);
    }
  }
  if (lo.length < 2) return null;
  return {pts: hi.concat(lo.slice().reverse()), lo, hi};
}

const onCoat = (B: Body, y: number, phi: number, off = 0, swing = 0): V3 => {
  const p = B.at(COATS_ASC, y, phi, off);
  p[0] += swing * smooth(-40, DR.hem, y);
  return p;
};

/**
 * Vertical stripes of colour across a shape given row by row (`lo` and `hi`, its left and right x at each row): the
 * coat's light and shade across its width, as a gradient across it would give them. Kept a little inside the shape:
 * its outline is drawn over the edge.
 */
function stripes(lo: readonly V[], hi: readonly V[], x0: number, x1: number, colorAt: (t: number) => string, n = 12, inset = 3): string {
  let s = '';
  for (let j = 0; j < n; j++) {
    const xa = lerp(x0, x1, j / n);
    const xb = lerp(x0, x1, (j + 1) / n) + 0.6;
    const left: V[] = [];
    const right: V[] = [];
    let d = '';
    const flush = (): void => {
      if (left.length >= 2) d += `M${left.map((p) => P(p)).join('L')}L${right.reverse().map((p) => P(p)).join('L')}Z`;
      left.length = 0;
      right.length = 0;
    };
    for (let i = 0; i < lo.length; i++) {
      const y = lo[i]![1];
      const a = Math.max(lo[i]![0] + inset, xa);
      const b = Math.min(hi[i]![0] - inset, xb);
      if (b > a) {
        left.push([a, y]);
        right.push([b, y]);
      } else flush();
    }
    flush();
    if (d) s += `<path d="${d}" fill="${colorAt((j + 0.5) / n)}"/>`;
  }
  return s;
}

/** A colour along a list of stops [offset, colour]. */
function ramp(stops: ReadonlyArray<[number, string]>, t: number): string {
  if (t <= stops[0]![0]) return stops[0]![1];
  for (let i = 1; i < stops.length; i++) {
    const [o1, c1] = stops[i]!;
    const [o0, c0] = stops[i - 1]!;
    if (t <= o1) return mixCol(c0, c1, (t - o0) / Math.max(1e-6, o1 - o0));
  }
  return stops[stops.length - 1]![1];
}

// ------------------------------------------------------------------------------------------------ limbs

/**
 * A furry limb segment from (0, 0) to (0, L): fur strands round a soft capsule, lit on the side that faces the light
 * (a lighter capsule toward it, a deeper one away from it, both inside the first).
 */
export function furLimb(L: number, r0: number, r1: number, worldRot: number, mx: number, seed: string, opts: {gap?: number; len?: number; lod?: number} = {}, colors = {base: FUR.mid, light: FUR.tip, deep: FUR.deep, root: FUR.root}): string {
  const Ll = localLight(worldRot, mx);
  const lit = Ll[0] < 0 ? -1 : 1;
  const grav = [0, 0.35] as V;
  const g = rotLocal(grav, -worldRot);
  const inner = (k: number, side: number): string => {
    const pts = capsulePts(L, r0 * k, r1 * k).map((p): SplinePoint => [p[0] + side * (1 - k) * 0.85 * lerp(r0, r1, clamp01(p[1] / Math.max(1, L))), p[1]]);
    return spline(pts);
  };
  const shading = `<path d="${inner(0.62, -lit)}" fill="${colors.deep}" opacity="0.38"/><path d="${inner(0.5, lit)}" fill="${colors.light}" opacity="0.5"/>`;
  return furShape(capsulePts(L, r0, r1), {
    seed,
    fill: colors.base,
    deep: colors.root,
    tip: colors.light,
    gap: opts.gap ?? 6.2,
    len: opts.len ?? 15,
    width: 4.4,
    clump: 2,
    spread: 10,
    bend: 0.14,
    vary: 0.25,
    per: 3,
    litAlpha: 0.45,
    flow: () => [g[0] * mx, g[1]],
    lod: opts.lod,
    shading,
  });
}
const rotLocal = (v: V, deg: number): V => {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
};

// ------------------------------------------------------------------------------------------------ hands and feet

export type Grip = 'relax' | 'point' | 'fist' | 'open' | 'wave' | 'grip' | 'thumb' | 'hug' | 'pinch';
/**
 * The hands seen from the side, the palm facing +x. Per finger (index, middle, ring, little): the bend at each of its
 * three joints, toward the palm; the thumb's swing and bend; the fingers' fan. The point is a fist with the index
 * finger out straight and the thumb tucked across the curled fingers: never an L, never horns.
 */
const SIDE_HANDS: Record<Exclude<Grip, 'open' | 'wave'>, {f: number[][]; th: [number, number]; spread: number; tuck?: boolean}> = {
  relax: {f: [[8, 14, 12], [10, 16, 14], [12, 18, 16], [14, 20, 16]], th: [24, 16], spread: 3},
  point: {f: [[0, 0, 0], [92, 96, 70], [94, 96, 70], [96, 96, 70]], th: [0, 0], spread: 0, tuck: true},
  fist: {f: [[70, 84, 70], [74, 86, 70], [78, 86, 70], [82, 86, 70]], th: [44, 36], spread: 1},
  grip: {f: [[40, 46, 40], [42, 48, 42], [44, 50, 42], [46, 50, 44]], th: [36, 30], spread: 2},
  thumb: {f: [[70, 84, 70], [74, 86, 70], [78, 86, 70], [82, 86, 70]], th: [-4, -10], spread: 1},
  hug: {f: [[22, 26, 20], [24, 28, 22], [26, 30, 22], [28, 30, 24]], th: [26, 20], spread: 3},
  pinch: {f: [[34, 42, 30], [70, 84, 70], [76, 86, 70], [80, 86, 70]], th: [18, 10], spread: 1},
};
/**
 * The open hands, seen from the palm (the palm to the viewer), the fingers fanned apart: each finger's angle off the
 * hand's line (index, middle, ring, little; + toward the thumb), and the thumb's. With the hand mirrored for its side
 * the thumb is always on +x, the side toward his body when the hand is raised.
 */
const PALMS: Record<'open' | 'wave', {fan: [number, number, number, number]; thumb: number}> = {
  open: {fan: [10, 3, -5, -13], thumb: 50},
  wave: {fan: [18, 5, -8, -21], thumb: 62},
};

/** The engine's hand shapes in this design's hands. */
export const GRIP_OF: Record<HandShape, Grip> = {rest: 'relax', point: 'point', open: 'open', wave: 'wave', thumbsUp: 'thumb', grip: 'grip', fist: 'fist', pinch: 'pinch'};

/** A finger or the thumb: its joints from the base to the tip, and its width, in the hand's units. */
export type Digit = {pts: V[]; w: number};
/**
 * A hand's parts in its own frame (wrist at the origin, fingers toward +y, before mirroring): the palm's outline, the
 * fingers drawn behind the palm and in front of it, and the thumb. The drawing and the reach both read these.
 */
export type HandParts = {view: 'side' | 'palm'; palm: SplinePoint[]; back: Digit[]; front: Digit[]; thumb: Digit};

const chain = (base: V, angles: readonly number[], lengths: readonly number[]): V[] => {
  let p = base;
  const pts: V[] = [p];
  for (let k = 0; k < lengths.length; k++) {
    const a = (angles[k]! * Math.PI) / 180;
    p = add(p, mul([Math.sin(a), Math.cos(a)], lengths[k]!));
    pts.push(p);
  }
  return pts;
};

export function handParts(grip: Grip): HandParts {
  if (grip === 'open' || grip === 'wave') {
    const H = PALMS[grip];
    // Index by the thumb (+x), little finger on the far side; the middle finger longest.
    const bases: V[] = [[10, 36], [3, 39], [-4, 38], [-11, 34]];
    const lengths = [[19, 14, 11], [21, 15, 12], [20, 14, 11], [16, 11, 9]];
    const widths = [10, 10.4, 10, 8.6];
    const front = bases.map((base, i): Digit => {
      const a = H.fan[i]!;
      return {pts: chain(base, [a, a + 2 * Math.sign(a), a + 3 * Math.sign(a)], lengths[i]!), w: widths[i]!};
    });
    return {
      view: 'palm',
      palm: [[-14, -4], [-17, 14], [-16, 30], [-10, 40, 0.8], [2, 42], [13, 39], [17, 28], [16, 12], [12, -4]],
      back: [],
      front,
      thumb: {pts: chain([14, 12], [H.thumb, H.thumb - 14], [15, 12]), w: 10.4},
    };
  }
  const H = SIDE_HANDS[grip];
  const finger = (i: number): Digit => {
    const bends = H.f[i]!;
    const base: V = [-11 + i * 3.2, 40 - i * 2.2];
    const lens = [21 - i * 1.3, 15 - i * 0.9, 12 - i * 0.7];
    const fan = (i - 1.5) * H.spread * -1;
    const angles = [fan + bends[0]!, fan + bends[0]! + bends[1]!, fan + bends[0]! + bends[1]! + bends[2]!];
    return {pts: chain(base, angles, lens), w: 10 - i * 0.7};
  };
  const [t0, t1] = H.th;
  return {
    view: 'side',
    palm: [[-13, -4], [-15, 16], [-14, 34], [-6, 44, 0.8], [8, 43], [15, 32], [16, 14], [12, -4]],
    back: [finger(3), finger(2)],
    front: [finger(1), finger(0)],
    // A tucked thumb lies across the front of the curled fingers, square to the pointing finger, so the fist reads
    // as one round shape with a single finger out of it.
    thumb: H.tuck ? {pts: chain([14, 21], [-64, -92], [12, 8]), w: 9.2} : {pts: chain([11, 16], [t0, t0 + t1], [15, 12]), w: 10.4},
  };
}

/** The outline added round a finger's width. */
const DIGIT_LINE = 4.4;

/**
 * A big, bare macaque hand (grey-pink skin, long slender fingers, a short thumb, flat nails), with the wrist at the
 * origin and the fingers toward +y; mx = -1 mirrors it. Seen from the side (the palm facing +x) for most shapes; an
 * open hand and a wave face the viewer with the palm, the fingers apart.
 */
function drawHand(grip: Grip, mx: number, worldRot: number): string {
  const H = handParts(grip);
  const Ll = localLight(worldRot, mx);
  const lit = Ll[0] * mx < 0;
  const skin = SKIN.palm;
  const digit = (f: Digit, nail: boolean): string => {
    const path = `M${f.pts.map((p) => P(p)).join('L')}`;
    let d = `<path d="${path}" fill="none" stroke="${SKIN.line}" stroke-width="${fx(f.w + DIGIT_LINE)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    d += `<path d="${path}" fill="none" stroke="${skin}" stroke-width="${fx(f.w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    if (nail) {
      const n = f.pts.length;
      const td = unit(sub(f.pts[n - 1]!, f.pts[n - 2]!));
      const nailC = add(f.pts[n - 1]!, add(mul(td, -2.6), mul(perp(td), 2.4)));
      d += `<ellipse cx="${fx(nailC[0])}" cy="${fx(nailC[1])}" rx="2" ry="3.4" transform="rotate(${fx(-Math.atan2(td[0], td[1]) * DEG)} ${fx(nailC[0])} ${fx(nailC[1])})" fill="${SKIN.nail}" opacity="0.9"/>`;
    }
    return d;
  };
  let s = `<g transform="scale(${mx} 1)">`;
  if (H.view === 'palm') {
    // The palm to the viewer: the fingers and the thumb from under the palm's edge, the palm over their roots, its
    // soft middle and its creases; a finger's pad shows, not its nail.
    for (const f of H.front) s += digit(f, false);
    s += digit(H.thumb, false);
    s += `<path d="${spline(H.palm)}" fill="${skin}" stroke="${SKIN.line}" stroke-width="3.6"/>`;
    s += `<ellipse cx="0" cy="20" rx="10" ry="12" fill="${SKIN.palmLight}" opacity="0.55"/>`;
    s += `<path d="M-12,26 Q-2,20 10,24 M-11,33 Q0,30 12,31" fill="none" stroke="${SKIN.palmDeep}" stroke-width="1.5" stroke-linecap="round" opacity="0.6"/>`;
    for (const f of H.front) {
      const tip = f.pts[f.pts.length - 1]!;
      const before = f.pts[f.pts.length - 2]!;
      const pad = add(tip, mul(unit(sub(before, tip)), 3));
      s += `<circle cx="${fx(pad[0])}" cy="${fx(pad[1])}" r="${fx(f.w * 0.3)}" fill="${SKIN.palmLight}" opacity="0.5"/>`;
    }
    return s + `</g>`;
  }
  for (const f of H.back) s += digit(f, true);
  s += `<path d="${spline(H.palm)}" fill="${skin}" stroke="${SKIN.line}" stroke-width="3.6"/>`;
  // The palm's light toward the light and its shade away from it.
  s += `<path d="M${lit ? -9 : 10},4 Q${lit ? -11 : 12},20 ${lit ? -8 : 9},34" fill="none" stroke="${lit ? SKIN.palmLight : SKIN.palmDeep}" stroke-width="5" stroke-linecap="round" opacity="0.55"/>`;
  s += `<path d="M-9,31 Q-1,37 9,31" fill="none" stroke="${SKIN.palmDeep}" stroke-width="1.3" opacity="0.5"/>`;
  for (const f of H.front) s += digit(f, true);
  // The thumb: short, set low on the palm side; its nail faces out.
  const tp = `M${H.thumb.pts.map((p) => P(p)).join('L')}`;
  s += `<path d="${tp}" fill="none" stroke="${SKIN.line}" stroke-width="${fx(H.thumb.w + DIGIT_LINE)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  s += `<path d="${tp}" fill="none" stroke="${skin}" stroke-width="${fx(H.thumb.w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const [, p1, p2] = H.thumb.pts as [V, V, V];
  const tn = unit(sub(p2, p1));
  const tnc = add(p2, add(mul(tn, -2.6), mul(perp(tn), -2.4)));
  s += `<ellipse cx="${fx(tnc[0])}" cy="${fx(tnc[1])}" rx="2.2" ry="3.4" transform="rotate(${fx(-Math.atan2(tn[0], tn[1]) * DEG)} ${fx(tnc[0])} ${fx(tnc[1])})" fill="${SKIN.nail}" opacity="0.9"/>`;
  s += `</g>`;
  return s;
}

/**
 * The hand's ink as discs in its own frame (before mirroring, in units with `DR.handScale` applied): every joint of
 * every finger and the thumb, as wide as it is drawn with its outline, and the palm's outline. The reach reads these.
 */
export function handInk(grip: Grip): Array<[x: number, y: number, r: number]> {
  const H = handParts(grip);
  const k = DR.handScale;
  const out: Array<[number, number, number]> = [];
  for (const f of [...H.back, ...H.front, H.thumb]) {
    for (let i = 0; i < f.pts.length; i++) {
      const p = f.pts[i]!;
      out.push([p[0] * k, p[1] * k, ((f.w + DIGIT_LINE) / 2) * k]);
      // Halfway along each bone too, so a disc's gap never hides a knuckle's ink.
      const q = f.pts[i + 1];
      if (q) out.push([((p[0] + q[0]) / 2) * k, ((p[1] + q[1]) / 2) * k, ((f.w + DIGIT_LINE) / 2) * k]);
    }
  }
  for (const p of H.palm) out.push([p[0] * k, p[1] * k, 2 * k]);
  return out;
}

/** Where a hand's working point is in its own frame (before mirroring), in units: a pointing fingertip, or the palm. */
export function handPoint(grip: Grip): V {
  const k = DR.handScale;
  if (grip === 'point') return mul(POINT_TIP, k);
  if (grip === 'pinch') return [-6 * k, 62 * k];
  return [0, 26 * k];
}
/** The pointing index finger: its knuckle and its tip, in the hand's units; it lies straight along +y. */
export const POINT_KNUCKLE: V = [-11, 40];
export const POINT_TIP: V = [-11, 88];

/**
 * A bare macaque foot seen from the side (sole down, toes toward +x), origin at the ankle, sole `ankle` below it. `k`
 * foreshortens it (1 in profile, about 0.5 seen from the front) and turns it (negative: toes toward -x).
 */
function drawFoot(k: number): string {
  let s = `<g transform="scale(${fx(Math.abs(k) < 0.08 ? 0.08 * Math.sign(k || 1) : k)} 1)">`;
  const A = DR.ankle;
  const skin = SKIN.palm;
  // The big toe, set apart on the inside, peeks from behind.
  s += `<path d="M44,${A - 6} Q62,${A - 2} 70,${A + 2} Q74,${A + 6} 66,${A + 6} Q52,${A + 6} 40,${A + 2} Z" fill="${SKIN.palmDeep}" stroke="${SKIN.line}" stroke-width="3.4"/>`;
  const sole = spline([[-18, -10], [-28, 6], [-24, A - 1], [0, A + 1], [36, A + 1], [58, A - 1], [72, A - 5], [74, A - 13], [62, A - 20], [40, A - 24], [18, -16], [2, -20]]);
  s += `<path d="${sole}" fill="${skin}" stroke="${SKIN.line}" stroke-width="3.6"/>`;
  s += `<path d="M-6,-8 Q14,-14 34,${A - 20}" fill="none" stroke="${SKIN.palmLight}" stroke-width="4" stroke-linecap="round" opacity="0.5"/>`;
  for (let i = 0; i < 3; i++) {
    const x0 = 50 + i * 4;
    const y0 = A - 15 + i * 5;
    s += `<path d="M${x0},${y0} Q${x0 + 14},${y0 - 3} ${x0 + 22 - i * 3},${y0 + 4}" fill="none" stroke="${SKIN.line}" stroke-width="${fx(13.4 - i)}" stroke-linecap="round"/>`;
    s += `<path d="M${x0},${y0} Q${x0 + 14},${y0 - 3} ${x0 + 22 - i * 3},${y0 + 4}" fill="none" stroke="${skin}" stroke-width="${fx(9.6 - i)}" stroke-linecap="round"/>`;
    s += `<ellipse cx="${x0 + 20 - i * 3}" cy="${y0 + 1.5}" rx="3.4" ry="2.2" fill="${SKIN.nail}" opacity="0.85"/>`;
  }
  s += `<path d="M6,${A - 3} Q26,${A + 1} 44,${A - 3}" fill="none" stroke="${SKIN.palmDeep}" stroke-width="1.4" opacity="0.5"/>`;
  s += `</g>`;
  return s;
}

// ------------------------------------------------------------------------------------------------ the pose

export type DrArm = {upper: number; fore: number; hand: number; grip: Grip; squash: number; z: 'front' | 'back'};
/** A leg: its joints' angles, its thigh and shin as drawn (shorter than their bones when the knee comes toward the viewer), and its foot's foreshortening and direction. */
export type DrLeg = {thigh: number; shin: number; foot: number; thighLength: number; shinLength: number; footK: number};

export type DrPose = {
  /** The hip joint, in px of the frame, and px per rig unit. */
  x: number;
  y: number;
  s: number;
  /** The body's turn, -1..1 (a quarter turn each way, + faces screen-right). */
  turn: number;
  /** The torso's rotation about the hip joint, degrees. */
  torso: number;
  /** The chest's rise, 0..1; the shoulders' lift, units. */
  chest: number;
  shoulders: number;
  head: HeadPose;
  /** The head's tilt about the neck, degrees, and its bob down the neck, units. */
  tilt: number;
  bob: number;
  armL: DrArm;
  armR: DrArm;
  legL: DrLeg;
  legR: DrLeg;
  /** The coat's swing at the hem (units), how much it lifts (0..1), the toy links' swing (units), the tail's swing (degrees). */
  coat: number;
  coatLift: number;
  chain: number;
  tail: number;
  lod: number;
};

export type DrLocals = {
  p: DrPose;
  B: Body;
  root: Node;
  torso: Node;
  chest: Node;
  head: Node;
  armL: {upper: Node; fore: Node; hand: Node};
  armR: {upper: Node; fore: Node; hand: Node};
  legL: {thigh: Node; shin: Node; foot: Node};
  legR: {thigh: Node; shin: Node; foot: Node};
};

/** A shoulder joint in the torso's frame. */
export function shoulderOf(turn: number, side: number, shoulders: number): V {
  const B = bodyProjector(turn);
  const r = section(TORSO_ASC, DR.shoulderY);
  const x = side * (r[1]! - DR.shoulderIn);
  const z = r[3]!;
  return [x * B.ct + z * B.st, DR.shoulderY * TY - 2.2 * shoulders];
}
/** A hip joint in the root's frame. */
export function hipOf(turn: number, side: number): V {
  const B = bodyProjector(turn);
  return [side * DR.hipX * B.ct + 6 * B.st, 4];
}

/** The local transform of every group, from the pose: the drawing and the skeleton both read these. */
export function drLocals(p: DrPose): DrLocals {
  const B = bodyProjector(p.turn);
  const breathY = 1 + 0.012 * p.chest;
  const breathX = 1 + 0.006 * p.chest;
  const arm = (a: DrArm, side: number): DrLocals['armL'] => {
    const [x, y] = shoulderOf(p.turn, side, p.shoulders);
    const sq = clamp(a.squash, -0.6, 0.6);
    return {upper: node(x, y, a.upper), fore: node(0, DR.upperArm, a.fore), hand: node(0, DR.foreArm, a.hand, 1 / (1 - sq), 1 - sq)};
  };
  const leg = (l: DrLeg, side: number): DrLocals['legL'] => {
    const [x, y] = hipOf(p.turn, side);
    return {thigh: node(x, y, l.thigh), shin: node(0, l.thighLength, l.shin), foot: node(0, l.shinLength, l.foot)};
  };
  const neckX = section(TORSO_ASC, -292)[3]! * B.st;
  return {
    p,
    B,
    root: node(p.x, p.y, 0, p.s, p.s),
    torso: node(0, 0, p.torso),
    chest: node(0, 0, 0, breathX, breathY),
    head: node(neckX, -DR.neck * breathY - 1.2 * p.shoulders + p.bob, p.tilt),
    armL: arm(p.armL, -1),
    armR: arm(p.armR, 1),
    legL: leg(p.legL, -1),
    legR: leg(p.legR, 1),
  };
}

/** Where everything lands in the frame (forward kinematics), from the same transforms as the drawing. */
export type DrSkeleton = {
  root: M;
  torso: M;
  head: M;
  hip: V;
  neck: V;
  headCentre: V;
  shoulder: {L: V; R: V};
  elbow: {L: V; R: V};
  wrist: {L: V; R: V};
  hand: {L: M; R: M};
  knee: {L: V; R: V};
  ankle: {L: V; R: V};
  hipJoint: {L: V; R: V};
};
export function doctorSkeleton(T: DrLocals): DrSkeleton {
  const root = T.root.m;
  const torso = mat.mul(root, T.torso.m);
  const head = mat.mul(torso, T.head.m);
  const arm = (a: DrLocals['armL']): {upper: M; fore: M; hand: M} => {
    const upper = mat.mul(torso, a.upper.m);
    const fore = mat.mul(upper, a.fore.m);
    const hand = mat.mul(fore, a.hand.m);
    return {upper, fore, hand};
  };
  const leg = (l: DrLocals['legL']): {thigh: M; shin: M; foot: M} => {
    const thigh = mat.mul(root, l.thigh.m);
    const shin = mat.mul(thigh, l.shin.m);
    const foot = mat.mul(shin, l.foot.m);
    return {thigh, shin, foot};
  };
  const aL = arm(T.armL);
  const aR = arm(T.armR);
  const lL = leg(T.legL);
  const lR = leg(T.legR);
  return {
    root,
    torso,
    head,
    hip: mat.apply(root, [0, 0]),
    neck: mat.apply(torso, [0, -DR.neck]),
    headCentre: mat.apply(head, [0, -150]),
    shoulder: {L: mat.apply(aL.upper, [0, 0]), R: mat.apply(aR.upper, [0, 0])},
    elbow: {L: mat.apply(aL.fore, [0, 0]), R: mat.apply(aR.fore, [0, 0])},
    wrist: {L: mat.apply(aL.hand, [0, 0]), R: mat.apply(aR.hand, [0, 0])},
    hand: {L: aL.hand, R: aR.hand},
    knee: {L: mat.apply(lL.shin, [0, 0]), R: mat.apply(lR.shin, [0, 0])},
    ankle: {L: mat.apply(lL.foot, [0, 0]), R: mat.apply(lR.foot, [0, 0])},
    hipJoint: {L: mat.apply(lL.thigh, [0, 0]), R: mat.apply(lR.thigh, [0, 0])},
  };
}

// ------------------------------------------------------------------------------------------------ drawing the doctor

/**
 * One arm: a too-big sleeve rolled twice at the cuff, the furry wrist, the big bare hand. `part` draws the sleeve and
 * wrist alone, or the hand alone (in the same place), for an arm raised behind his head with its hand in front.
 */
function drawArm(T: DrLocals, side: number, part: 'all' | 'sleeve' | 'hand' = 'all'): string {
  const a = side < 0 ? T.armL : T.armR;
  const ap = side < 0 ? T.p.armL : T.p.armR;
  const mx = side;
  const wU = T.p.torso + ap.upper;
  const wF = wU + ap.fore;
  const wH = wF + ap.hand;
  const hand = `<g transform="${a.hand.str}"><g transform="scale(${DR.handScale})">${drawHand(ap.grip, mx, wH)}</g></g>`;
  if (part === 'hand') return `<g transform="${a.upper.str}"><g transform="${a.fore.str}">${hand}</g></g>`;
  const U = DR.upperArm;
  const F = DR.foreArm;
  const cuff = F * 0.5;
  const upperD = spline([[-31, -10], [-33, 20], [-32, U * 0.6], [-29, U + 8], [0, U + 16], [29, U + 8], [32, U * 0.6], [32, 18], [27, -13], [0, -28]]);
  const foreD = spline([[-29, -12], [-30, cuff * 0.5], [-31, cuff + 6], [0, cuff + 10], [31, cuff + 6], [30, cuff * 0.5], [29, -12], [0, -22]]);
  const furWrist = furLimb(F - cuff - 4, 21, 18, wF, mx, `dr-w${side}`, {len: 12, gap: 6, lod: T.p.lod});
  // The outline's shadow side, and the sleeve's shade, away from the light.
  const Ll = localLight(wU, mx);
  const shU = mul(unit([-Ll[0] * mx, -Ll[1]]), LINE.shadow);
  const Lf = localLight(wF, mx);
  const shF = mul(unit([-Lf[0] * mx, -Lf[1]]), LINE.shadow);
  const darkU = -Ll[0] * mx < 0 ? -1 : 1;
  const darkF = -Lf[0] * mx < 0 ? -1 : 1;
  const outlined = (d: string, sh: V): string =>
    `<path d="${d}" fill="${LINE.coatShadow}" stroke="${LINE.coatShadow}" stroke-width="${LINE.w}" stroke-linejoin="round" transform="translate(${fx(sh[0])} ${fx(sh[1])})"/>` +
    `<path d="${d}" fill="${COAT.light}" stroke="${LINE.coat}" stroke-width="${LINE.w}" stroke-linejoin="round"/>`;
  const roll = (y: number, w: number, h: number): string =>
    `<rect x="${fx(-w / 2)}" y="${fx(y)}" width="${fx(w)}" height="${fx(h)}" rx="${fx(h / 2)}" fill="${COAT.light}" stroke="${LINE.coat}" stroke-width="4"/>` +
    `<path d="M${fx(-w / 2 + 7)},${fx(y + h * 0.35)} H${fx(w / 2 - 7)}" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" opacity="0.8"/>` +
    `<path d="M${fx(darkF * (w / 2 - 9))},${fx(y + 3)} V${fx(y + h - 3)}" stroke="${COAT.deep}" stroke-width="5" stroke-linecap="round" opacity="0.6"/>`;
  let s = `<g transform="${a.upper.str}">`;
  s += outlined(upperD, shU);
  s += `<path d="M${fx(darkU * 21)},-6 Q${fx(darkU * 25)},${fx(U * 0.5)} ${fx(darkU * 19)},${fx(U + 4)}" fill="none" stroke="${COAT.shade}" stroke-width="13" stroke-linecap="round" opacity="0.9"/>`;
  s += `<path d="M${fx(-darkU * 18)},0 Q${fx(-darkU * 22)},${fx(U * 0.45)} ${fx(-darkU * 17)},${fx(U * 0.85)}" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" opacity="0.9"/>`;
  s += `<path d="M-13,${fx(U * 0.35)} Q-4,${fx(U * 0.6)} -9,${fx(U * 0.85)}" fill="none" stroke="${COAT.fold}" stroke-width="2.4" stroke-linecap="round" opacity="0.7"/>`;
  s += `<g transform="${a.fore.str}">`;
  s += `<g transform="translate(0 ${fx(cuff + 2)})">${furWrist}</g>`;
  if (part === 'all') s += hand;
  s += outlined(foreD, shF);
  s += `<path d="M${fx(darkF * 19)},-8 Q${fx(darkF * 22)},${fx(cuff * 0.5)} ${fx(darkF * 19)},${fx(cuff + 2)}" fill="none" stroke="${COAT.shade}" stroke-width="12" stroke-linecap="round" opacity="0.9"/>`;
  s += roll(cuff - 4, 68, 14) + roll(cuff + 7, 66, 13);
  s += `<path d="M11,-6 Q2,${fx(cuff * 0.4)} 9,${fx(cuff * 0.8)}" fill="none" stroke="${COAT.fold}" stroke-width="2.2" stroke-linecap="round" opacity="0.6"/>`;
  s += `</g></g>`;
  return s;
}

/** One leg: a chunky furry thigh (mostly under the coat), the shin, the bare foot. */
function drawLeg(T: DrLocals, side: number): string {
  const l = side < 0 ? T.legL : T.legR;
  const lp = side < 0 ? T.p.legL : T.p.legR;
  const wT = lp.thigh;
  const wS = wT + lp.shin;
  let s = `<g transform="${l.thigh.str}">`;
  s += furLimb(Math.max(8, lp.thighLength), 48, 41, wT, 1, `dr-t${side}`, {len: 16, lod: T.p.lod});
  s += `<g transform="${l.shin.str}">`;
  s += `<g transform="${l.foot.str}">${drawFoot(lp.footK)}</g>`;
  s += furLimb(Math.max(8, lp.shinLength - 6), 41, 31, wS, 1, `dr-s${side}`, {len: 15, lod: T.p.lod});
  s += `</g></g>`;
  return s;
}

/** The torso: the coat's lining behind, the fluffy tummy, the open coat with lapels, pockets and buttons. */
function drawTorso(T: DrLocals, part: 'lining' | 'body'): string {
  const B = T.B;
  const swing = T.p.coat;
  let s = '';
  if (part === 'lining') {
    const left: V[] = [];
    const right: V[] = [];
    for (let y = -250; y <= DR.hem; y += 20) {
      const [l, r] = B.extent(COATS_ASC, y);
      const sh = swing * smooth(-40, DR.hem, y);
      left.push([l + 8 + sh, y * TY]);
      right.push([r - 8 + sh, y * TY]);
    }
    return `<path d="${spline(right.concat(left.reverse()))}" fill="#BCC5CF"/>`;
  }
  // The furry torso: a pale, fluffy tummy where the coat is open.
  const tc = B.at(TORSO_ASC, -100, 90, 0);
  const contour = torsoContour(B);
  const within = hull(contour);
  const tummy =
    glow([tc[0] - 8, -100], 150, 150, FUR.cream, 0.85, 0, within) +
    glow([tc[0] - 18, -120 * TY], 70, 80, '#F6EBDD', 0.55, 0, within) +
    glow([tc[0] + 30, -10 * TY], 80, 46, '#9A7B62', 0.28, 0, within);
  s += furShape(contour, {seed: 'dr-torso', fill: FUR.tip, strandFill: FUR.mid, deep: FUR.root, tip: FUR.cream, gap: 6, len: 18, width: 4.6, clump: 2, spread: 10, bend: 0.14, per: 4, flow: () => [0, 0.45], litAlpha: 0.5, lod: T.p.lod, shading: tummy});
  let locks = '';
  for (let i = 0; i < 22; i++) {
    const phi = 90 + srnd(i, 'tum') * 34;
    const y = lerp(-200, 10, rnd(i, 'tum2'));
    const p = B.at(TORSO_ASC, y, phi, 0);
    if (p[2] < 20) continue;
    const q = B.at(TORSO_ASC, y + 30, phi + (phi - 90) * 0.4, 2);
    locks += lock([p[0], p[1]], sub([q[0], q[1]], [p[0], p[1]]), 36, 3, 2.4, `tum${i}`, 12, 0.18);
  }
  s += `<path d="${locks}" fill="#F3EADC" opacity="0.38"/>`;
  // The coat: two panels round the open front, shaded as a cylinder lit from the upper left, outlined in cool grey
  // (the coat is white on a white board), the outline heavier on the side away from the light.
  const [cl, cr] = B.extent(COATS_ASC, -100);
  const coatStops: Array<[number, string]> = [
    [0, '#E3E9EF'],
    [0.14, '#FFFFFF'],
    [0.5, '#F4F6F9'],
    [0.82, '#D6DEE6'],
    [1, '#BFC9D4'],
  ];
  const panels = [-1, 1].map((side) => coatPanel(B, side, swing));
  const shD = mul(unit([-LIGHT[0], -LIGHT[1]]), LINE.shadow);
  for (const pnl of panels) {
    if (!pnl) continue;
    s += `<path d="${spline(pnl.pts.map((q): SplinePoint => [q[0], q[1], 1]))}" fill="${LINE.coatShadow}" stroke="${LINE.coatShadow}" stroke-width="${LINE.w}" stroke-linejoin="round" transform="translate(${fx(shD[0])} ${fx(shD[1])})"/>`;
  }
  const lift = T.p.coatLift;
  for (const pnl of panels) {
    if (!pnl) continue;
    const d = spline(pnl.pts.map((q): SplinePoint => [q[0], q[1], 1]));
    s += `<path d="${d}" fill="#F4F6F9"/>`;
    s += stripes(pnl.lo, pnl.hi, cl, cr, (t) => ramp(coatStops, t));
    s += `<path d="${d}" fill="none" stroke="${LINE.coat}" stroke-width="${LINE.w}" stroke-linejoin="round"/>`;
    const side = pnl === panels[0] ? -1 : 1;
    const edge = side < 0 ? pnl.hi : pnl.lo;
    const inward = side < 0 ? -1 : 1;
    if (edge.length > 2) s += `<path d="${spline(edge.map((q): SplinePoint => [q[0] + inward * 5, q[1]]), false)}" fill="none" stroke="${COAT.shade}" stroke-width="7" stroke-linecap="round" opacity="0.8"/>`;
  }
  // Folds on the skirt of the coat; it flares a little as he walks.
  for (const [phi, y0] of [
    [150, -10],
    [128, 30],
    [40, 20],
    [62, -20],
    [200, 10],
    [-20, 0],
  ] as const) {
    const a = onCoat(B, y0, phi, 0, swing);
    const b = onCoat(B, DR.hem - 6, phi + 3, 0, swing);
    if (a[2] < 8 || b[2] < 8) continue;
    s += `<path d="M${P(a)} Q${fx((a[0] + b[0]) / 2 + 4 + lift * 6)},${fx((a[1] + b[1]) / 2)} ${P(b)}" fill="none" stroke="${COAT.fold}" stroke-width="2.8" stroke-linecap="round" opacity="0.6"/>`;
  }
  // Lapels: the collar folds back at the top of each front edge.
  for (const side of [-1, 1]) {
    const r0 = section(COATS_ASC, -268);
    const r1 = section(COATS_ASC, -168);
    const e0 = 90 - side * r0[4]!;
    const e1 = 90 - side * r1[4]!;
    const top = onCoat(B, -270, e0 - side * 4, 2);
    const tip = onCoat(B, -168, e1, 2);
    const notch = onCoat(B, -236, e0 - side * 34, 3);
    const out = onCoat(B, -214, e1 - side * 30, 3);
    if (Math.min(top[2], tip[2], notch[2]) < 0) continue;
    const lap = spline([
      [top[0], top[1], 0.4],
      [notch[0], notch[1], 0.2],
      [out[0], out[1], 0.6],
      [tip[0], tip[1], 0.1],
    ]);
    s += `<path d="${lap}" fill="#EEF2F6" stroke="${LINE.coat}" stroke-width="4.4" stroke-linejoin="round"/>`;
    s += `<path d="M${P(notch)} L${fx(notch[0] + side * 7)},${fx(notch[1] - 5)}" stroke="${LINE.coat}" stroke-width="3.6" stroke-linecap="round"/>`;
  }
  // Pockets low on both panels, a breast pocket with a pen on the wearer's left (screen right).
  const pocket = (y0: number, y1: number, phiC: number, w: number, pen: boolean): string => {
    const c = (
      [
        [phiC - w, y0],
        [phiC + w, y0],
        [phiC + w * 0.94, y1],
        [phiC - w * 0.94, y1],
      ] as const
    ).map(([ph, y]) => onCoat(B, y, ph, 1, swing));
    if (c.some((q) => q[2] < 18)) return '';
    const [c0, c1, c2, c3] = c as [V3, V3, V3, V3];
    let t = `<path d="M${P(c0)} L${P(c3)} Q${fx((c3[0] + c2[0]) / 2)},${fx(c3[1] + 4)} ${P(c2)} L${P(c1)}" fill="#F3F6F9" stroke="${LINE.coat}" stroke-width="3.6" stroke-linejoin="round"/>`;
    t += `<path d="M${P(c0)} L${P(c1)}" stroke="${LINE.coat}" stroke-width="4" stroke-linecap="round"/>`;
    t += `<path d="M${fx(c0[0] + 3)},${fx(c0[1] + 6)} L${fx(c1[0] - 3)},${fx(c1[1] + 6)}" stroke="${COAT.fold}" stroke-width="1.6" stroke-dasharray="4 4" opacity="0.8"/>`;
    if (pen) {
      const px = lerp(c0[0], c1[0], 0.35);
      t = `<rect x="${fx(px - 4)}" y="${fx(c0[1] - 26)}" width="8" height="34" rx="3" fill="${ACC.teal}"/><rect x="${fx(px - 4)}" y="${fx(c0[1] - 26)}" width="8" height="8" rx="3" fill="${ACC.tealDeep}"/><rect x="${fx(px + 2)}" y="${fx(c0[1] - 20)}" width="2.4" height="20" rx="1" fill="${ACC.steel}"/>` + t;
    }
    return t;
  };
  const ry = section(COATS_ASC, 50);
  s += pocket(30, 84, 90 + ry[4]! + 40, 17, false);
  s += pocket(30, 84, 90 - ry[4]! - 40, 17, false);
  const rb = section(COATS_ASC, -190);
  s += pocket(-196, -164, 90 - rb[4]! - 30, 13, true);
  for (const y of [-150, -92, -34]) {
    const r = section(COATS_ASC, y);
    const b = onCoat(B, y, 90 + r[4]! + 9, 1, swing);
    if (b[2] < 10) continue;
    s += `<circle cx="${fx(b[0])}" cy="${fx(b[1])}" r="7" fill="#FFFFFF" stroke="${LINE.coat}" stroke-width="3.2"/><circle cx="${fx(b[0] - 1.5)}" cy="${fx(b[1] - 1.5)}" r="1.6" fill="${COAT.fold}"/>`;
  }
  return s;
}

/**
 * The coat's ink as discs in the frame: its outline row by row from the collar to the hem, as the body is turned and
 * as the hem swings, each edge grown by the outline and its shadow. The reach reads these.
 */
export function coatInk(T: DrLocals): Array<[x: number, y: number, r: number]> {
  const torso = mat.mul(mat.mul(T.root.m, T.torso.m), T.chest.m);
  const out: Array<[number, number, number]> = [];
  for (const y of [-278, -256, -205, -150, -92, -30, 30, 80, DR.hem]) {
    const [l, r] = T.B.extent(COATS_ASC, y);
    const sh = T.p.coat * smooth(-40, DR.hem, y);
    for (const x of [l + sh, r + sh]) {
      const p = mat.apply(torso, [x, y * TY]);
      // The outline, its shadow, and the spline rounding a little past its rows at the hem's corners.
      out.push([p[0], p[1], (LINE.w / 2 + LINE.shadow + 5) * T.p.s]);
    }
  }
  return out;
}

/** The stethoscope (teal, sized for a baby) round the neck, and the toy-link necklace with its heart, swinging as he moves. */
function drawNeck(T: DrLocals): string {
  const B = T.B;
  let s = '';
  const tube = (pts: ReadonlyArray<readonly [number, number, number]>): V3[] => pts.map(([y, phi, off]) => onCoat(B, y, phi, off)).filter((q) => q[2] > -10);
  const left = tube([
    [-282, 128, 2],
    [-262, 142, 4],
    [-228, 146, 6],
    [-190, 140, 7],
    [-150, 134, 7],
  ]);
  const right = tube([
    [-282, 52, 2],
    [-262, 38, 4],
    [-226, 34, 6],
    [-196, 38, 7],
  ]);
  const stroke = (pts: V3[]): string => {
    if (pts.length < 2) return '';
    const d = spline(pts.map((q): SplinePoint => [q[0], q[1]]), false);
    return `<path d="${d}" fill="none" stroke="${ACC.tealDeep}" stroke-width="11" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${ACC.teal}" stroke-width="8" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${ACC.tealLight}" stroke-width="2.6" stroke-linecap="round" opacity="0.8" transform="translate(-1.5 -1.5)"/>`;
  };
  s += stroke(left) + stroke(right);
  if (left.length > 3) {
    const e = left[left.length - 1]!;
    s += `<g transform="translate(${fx(e[0])} ${fx(e[1] + 12)})"><circle r="15" fill="${ACC.steelDeep}"/><circle r="12.5" fill="${ACC.steel}"/><circle r="8" fill="${ACC.steelLight}"/><circle cx="-3.5" cy="-3.5" r="3" fill="#FFFFFF" opacity="0.9"/><rect x="-3" y="-20" width="6" height="9" rx="2" fill="${ACC.steelDeep}"/></g>`;
  }
  if (right.length > 2) {
    const e = right[right.length - 1]!;
    s += `<path d="M${fx(e[0])},${fx(e[1])} l-9,26 M${fx(e[0])},${fx(e[1])} l9,26" stroke="${ACC.steelDeep}" stroke-width="4.2" stroke-linecap="round"/><circle cx="${fx(e[0] - 9)}" cy="${fx(e[1] + 28)}" r="5" fill="${ACC.tealDeep}"/><circle cx="${fx(e[0] + 9)}" cy="${fx(e[1] + 28)}" r="5" fill="${ACC.tealDeep}"/>`;
  }
  // The necklace: chunky plastic toy links in the channel's colours, a chain of nodes. Its low middle swings on.
  const cols = [ACC.cyan, ACC.violet, ACC.amber, ACC.green];
  const N = 13;
  const swing = T.p.chain;
  const pts: V3[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const phi = 90 + 46 * (1 - 2 * t);
    const y = -276 + 66 * Math.sin(Math.PI * t);
    const p = B.at(TORSO_ASC, y, phi, 10 + 8 * Math.sin(Math.PI * t));
    p[0] += swing * Math.sin(Math.PI * t);
    pts.push(p);
  }
  let links = '';
  for (let i = 0; i < N; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (a[2] < 5 || b[2] < 5) continue;
    const c: V = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * DEG;
    const col = cols[i % 4]!;
    const lt = mixCol(col, '#FFFFFF', 0.45);
    if (i % 2 === 0) {
      links += `<g transform="translate(${fx(c[0])} ${fx(c[1])}) rotate(${fx(ang)})"><rect x="-11" y="-8.5" width="22" height="17" rx="8.5" fill="none" stroke="${mixCol(col, '#000000', 0.3)}" stroke-width="7.4"/><rect x="-11" y="-8.5" width="22" height="17" rx="8.5" fill="none" stroke="${col}" stroke-width="5.4"/><path d="M-6,-6.5 H5" stroke="${lt}" stroke-width="2" stroke-linecap="round"/></g>`;
    } else {
      links += `<g transform="translate(${fx(c[0])} ${fx(c[1])}) rotate(${fx(ang)})"><rect x="-12" y="-3.6" width="24" height="7.2" rx="3.6" fill="${col}" stroke="${mixCol(col, '#000000', 0.3)}" stroke-width="1.6"/><path d="M-8,-1.6 H6" stroke="${lt}" stroke-width="1.6" stroke-linecap="round"/></g>`;
    }
  }
  s += links;
  const mid = pts[Math.round(N / 2)]!;
  if (mid[2] > 5) {
    // The pendant: a small teal enamel heart on a plastic loop, a toy's badge (no metal, no coin, no emblem).
    const m: V = [mid[0] + swing * 0.35, mid[1] + 20];
    s += `<path d="M${fx(mid[0])},${fx(mid[1] + 2)} L${fx(m[0])},${fx(m[1] - 11)}" stroke="${ACC.tealDeep}" stroke-width="3.4" stroke-linecap="round"/>`;
    const heart = 'M0,11 C-15,2 -14,-11 -6.5,-11 C-2.5,-11 -0.5,-8 0,-6 C0.5,-8 2.5,-11 6.5,-11 C14,-11 15,2 0,11Z';
    s += `<g transform="translate(${fx(m[0])} ${fx(m[1])}) rotate(${fx(-swing * 0.8)})"><path d="${heart}" fill="${ACC.tealDeep}" stroke="${ACC.tealDeep}" stroke-width="5" stroke-linejoin="round"/>`;
    s += `<path d="${heart}" fill="${ACC.teal}"/><path d="M-8,-6 Q-9,-1 -5,3" fill="none" stroke="#9ED7DB" stroke-width="2.6" stroke-linecap="round" opacity="0.9"/>`;
    s += `<circle cx="5" cy="-5" r="1.8" fill="#FFFFFF" opacity="0.85"/></g>`;
  }
  return s;
}

/** The short furry stub of a tail, under the back of the coat (only seen from the side). */
function drawTail(T: DrLocals): string {
  const tail = tailOf(T);
  if (!tail) return '';
  return `<g transform="translate(${fx(tail.x)} ${fx(46 * TY)}) rotate(${fx(-tail.ang)})">${furLimb(30, 16, 13, -tail.ang, 1, 'dr-tail', {len: 12, gap: 5, lod: T.p.lod})}</g>`;
}
/** Where the tail grows from (x in the root's frame) and its angle, or null when he faces the viewer and it is hidden. */
function tailOf(T: DrLocals): {x: number; ang: number} | null {
  const turn = T.p.turn;
  if (Math.abs(turn) < 0.25) return null;
  const back = -Math.sign(turn);
  return {x: back * (section(COATS_ASC, 40)[2]! * Math.abs(Math.sin(turn * 90 * (Math.PI / 180))) + 4), ang: back * (62 + T.p.tail)};
}
/** The tail's ink as discs in the frame: its root and its tip, with its fur. The reach reads these. */
export function tailInk(T: DrLocals): Array<[x: number, y: number, r: number]> {
  const tail = tailOf(T);
  if (!tail) return [];
  const a = (-tail.ang * Math.PI) / 180;
  const at = (d: number): V => mat.apply(T.root.m, [tail.x - Math.sin(a) * d, 46 * TY + Math.cos(a) * d]);
  const r = (16 + 12 + 2) * T.p.s;
  return [at(0), at(15), at(30)].map((p): [number, number, number] => [p[0], p[1], r]);
}

/**
 * One of his arms as drawn, and where it goes in the drawing order: behind his body; its sleeve behind his head
 * ('sleeveBack', an arm raised high that the engine marks z 'back'); beside his head under his face ('raised'); its
 * hand over his head but under his face ('handUnder') or over everything ('handOver'); or in front of him.
 */
export type ArmLayer = {side: 'L' | 'R'; svg: string; layer: 'behind' | 'sleeveBack' | 'raised' | 'handUnder' | 'handOver' | 'front'};

/** The middle of his face in the head's frame, and how far round it his face reaches (bare skin and cheek ruffs), in units. */
export const FACE_MIDDLE: V = [0, -HEAD.HC + 30];
export const FACE_REACH = 122;

/** Whether a hand's ink comes within his face's reach: such a hand is drawn under his face, never over it. */
export function handOverFace(T: DrLocals, key: 'L' | 'R'): boolean {
  const sk = doctorSkeleton(T);
  const grip = (key === 'L' ? T.p.armL : T.p.armR).grip;
  const mx = key === 'R' ? 1 : -1;
  const face = mat.apply(sk.head, [Math.sin((clamp(T.p.head.turn, -1, 1) * Math.PI) / 2) * 118, FACE_MIDDLE[1]]);
  const reach = FACE_REACH * T.p.s;
  return handInk(grip).some(([x, y, r]) => {
    const at = mat.apply(sk.hand[key], [x * mx, y]);
    return Math.hypot(at[0] - face[0], at[1] - face[1]) < reach + r * T.p.s;
  });
}

/**
 * The doctor in layers, so his plush's arm can sit between them and his face is never covered: the arms drawn behind
 * his body; his body (tail, lining, legs, torso, necklace); the sleeves of arms raised behind his head; the back of his
 * head; an arm raised beside his head in front of it (over the fur at its side, under his face); his face; the hands
 * of the arms raised behind his head, clear of his face; and the arms in front of him, in order.
 */
export function doctorLayers(T: DrLocals): {body: string; headBack: string; face: string; arms: ArmLayer[]} {
  const p = T.p;
  const near = p.turn >= 0 ? -1 : 1;
  const far = -near;
  const farInFront = Math.abs(p.turn) < 0.42;
  const sk = doctorSkeleton(T);
  const wrap = (inner: string): string => `<g transform="${T.root.str}"><g transform="${T.torso.str}">${inner}</g></g>`;
  const armOf = (side: number): DrArm => (side < 0 ? p.armL : p.armR);
  const arms: ArmLayer[] = [];
  for (const side of [far, near]) {
    const key = side < 0 ? 'L' : 'R';
    const inFront = side === near || farInFront;
    if (armOf(side).z === 'back') {
      // Raised high beside his head: the arm passes behind it (behind his body too when it is the far arm of a turned
      // body), and only the hand shows, in front, clear of his face.
      arms.push({side: key, svg: wrap(drawArm(T, side, 'sleeve')), layer: inFront ? 'sleeveBack' : 'behind'});
      arms.push({side: key, svg: wrap(drawArm(T, side, 'hand')), layer: handOverFace(T, key) ? 'handUnder' : 'handOver'});
      continue;
    }
    if (!inFront) {
      arms.push({side: key, svg: wrap(drawArm(T, side)), layer: 'behind'});
      continue;
    }
    const raised = sk.wrist[key][1] < sk.neck[1] - 6 * p.s;
    arms.push({side: key, svg: wrap(drawArm(T, side)), layer: raised ? 'raised' : 'front'});
  }
  const head = drawHead(p.head);
  let body = `<g transform="${T.root.str}">`;
  body += drawTail(T);
  body += `<g transform="${T.torso.str}"><g transform="${T.chest.str}">${drawTorso(T, 'lining')}</g></g>`;
  body += drawLeg(T, far);
  body += drawLeg(T, near);
  body += `<g transform="${T.torso.str}"><g transform="${T.chest.str}">${drawTorso(T, 'body')}${drawNeck(T)}</g></g>`;
  body += `</g>`;
  const headBack = `<g transform="${T.root.str}"><g transform="${T.torso.str}"><g transform="${T.head.str}">${head.back}</g></g></g>`;
  const face = `<g transform="${T.root.str}"><g transform="${T.torso.str}"><g transform="${T.head.str}">${head.front}</g></g></g>`;
  return {body, headBack, face, arms};
}
