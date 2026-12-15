/**
 * The doctor's body: a chubby baby Japanese macaque of six or seven months in his winter coat, standing as a child
 * would. Long, wispy grey-brown fur, darker on the shoulders and the outside of the arms, a lighter grey on the chest,
 * the round belly and the inside of the arms, hanging with its weight and swinging on when he stops; furry limbs; big,
 * bare grey hands with long slender fingers tapering to small nails and a short thumb, the fur stopping at the wrist;
 * long bare feet; a short stub of a tail. His only doctor's thing: a small stethoscope round his neck (costume.ts can
 * leave it off).
 *
 * The figure is a tree of groups, each with its pivot at its origin, so a parent's turn carries its children: the
 * root at the hip joint, the torso and its chest, the head on the neck, each arm (upper, fore, hand) on its shoulder,
 * each leg (thigh, shin, foot) on its hip. pose.ts turns the engine's state into the angles and lengths here.
 *
 * Rig units, y down. The colours are the look's (`tones`), read while drawing. Pure markup from numbers, no ids or
 * references (see kit.ts).
 */
import type {HandShape} from '../types';
import {COSTUME, type Costume} from './costume';
import {FACE_SPAN, drawHead, type HeadPose} from './head';
import {
  type M,
  type Node,
  type V,
  type V3,
  type SplinePoint,
  DEG,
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
import {tones} from './palette';

/** The torso table is kept in the first sketches' units and squashed by TY when projected. */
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
} as const;
/** The hip joint's height when he stands, knees a touch soft. */
export const DR_HIP_UNITS = DR.ankle + (DR.thigh + DR.shin) * 0.96;
/** How far his coat's strands reach past the body they grow on, in units: the margin of his ink round his torso. */
const BODY_FUR = 18;

// Torso cross-sections from the hip joint up (table units): [y, half-width, half-depth, forward offset of the centre].
const TORSO: V3x4[] = [
  [34, 62, 54, 6],
  [0, 92, 84, 14],
  [-50, 102, 96, 30],
  [-110, 100, 92, 26],
  [-170, 92, 78, 12],
  [-220, 88, 64, 3],
  [-256, 80, 54, -2],
  [-292, 50, 40, -4],
];
type V3x4 = [number, number, number, number];
const TORSO_ASC: number[][] = TORSO.slice().reverse();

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
};

/** Projects points on the torso for a body turned by `turn` (a quarter turn each way). */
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
  return {ct, st, at, extent};
}

/** The rows of the torso's outline, from the neck down. */
const TORSO_ROWS = [-292, -270, -240, -200, -150, -100, -50, -10, 20, 34] as const;

function torsoContour(B: Body): V[] {
  const right: V[] = [];
  const left: V[] = [];
  for (const y of TORSO_ROWS) {
    const [l, r] = B.extent(TORSO_ASC, y);
    right.push([r, y * TY]);
    left.push([l, y * TY]);
  }
  const bottom = B.at(TORSO_ASC, 46, 90, 0);
  return right.concat([[bottom[0], 48 * TY]], left.reverse());
}

// ------------------------------------------------------------------------------------------------ limbs

/** The colours of a furry part: its body, the side toward the light, the side away, the strands behind, the lit tips. */
export type FurTones = {base: string; light: string; deep: string; root: string; tip: string};

/** The coat's colours on a limb: the outside of the arms and legs, darker; the inside, lighter. */
const limbTones = (inner: number): FurTones => {
  const K = tones();
  return {
    base: mixCol(mixCol(K.fur.mid, K.fur.deep, 0.3), K.fur.chest, inner),
    light: mixCol(K.fur.light, K.fur.chest, inner),
    deep: K.fur.deep,
    root: mixCol(K.fur.mid, K.fur.deep, 0.55),
    tip: K.fur.tip,
  };
};

/**
 * A furry limb segment from (0, 0) to (0, L): long strands round a soft capsule, hanging with gravity, lit on the side
 * that faces the light (a lighter capsule toward it, a deeper one away from it, both inside the first).
 */
export function furLimb(L: number, r0: number, r1: number, worldRot: number, mx: number, seed: string, opts: {gap?: number; len?: number; lod?: number; sway?: number} = {}, colors: FurTones = limbTones(0)): string {
  const Ll = localLight(worldRot, mx);
  const lit = Ll[0] < 0 ? -1 : 1;
  const grav = [(opts.sway ?? 0) * 0.01, 0.42] as V;
  const g = rotLocal(grav, -worldRot);
  const inner = (k: number, side: number): string => {
    const pts = capsulePts(L, r0 * k, r1 * k).map((p): SplinePoint => [p[0] + side * (1 - k) * 0.85 * lerp(r0, r1, clamp01(p[1] / Math.max(1, L))), p[1]]);
    return spline(pts);
  };
  // The fur lying along the limb, lighter and darker locks, so it reads as hair and not as cloth.
  let darkLocks = '';
  let lightLocks = '';
  const n = Math.max(2, Math.round(L / 12));
  for (let i = 0; i < n; i++) {
    const y = lerp(-r0 * 0.2, L - r1 * 0.2, (i + 0.5 * rnd(i, `${seed}y`)) / n);
    const x = srnd(i, `${seed}x`) * lerp(r0, r1, clamp01(y / Math.max(1, L))) * 0.6;
    const d = lock([x, y], [g[0] * mx * 2 + srnd(i, `${seed}d`) * 0.15, 1], lerp(r0, r1, 0.5) * 1.2, 3, 1.6, `${seed}k${i}`, 12, srnd(i, `${seed}b`) * 0.15);
    if (rnd(i, `${seed}c`) < 0.5) darkLocks += d;
    else lightLocks += d;
  }
  const shading =
    `<path d="${inner(0.66, -lit)}" fill="${colors.deep}" opacity="0.42"/><path d="${inner(0.5, lit)}" fill="${colors.light}" opacity="0.55"/>` +
    `<path d="${darkLocks}" fill="${colors.deep}" opacity="0.4"/><path d="${lightLocks}" fill="${colors.tip}" opacity="0.32"/>`;
  return furShape(capsulePts(L, r0, r1), {
    seed,
    fill: colors.base,
    deep: colors.root,
    tip: colors.tip,
    gap: opts.gap ?? 5.4,
    len: opts.len ?? 17,
    width: 2.5,
    clump: 2,
    spread: 17,
    bend: 0.22,
    vary: 0.45,
    per: 3,
    litAlpha: 0.62,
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

/** The fingers of a macaque: long and slender, the thumb short. Their widths, in the hand's units. */
const FINGER_W = 8.6;
const THUMB_W = 9;

export function handParts(grip: Grip): HandParts {
  if (grip === 'open' || grip === 'wave') {
    const H = PALMS[grip];
    // Index by the thumb (+x), little finger on the far side; the middle finger longest.
    const bases: V[] = [[10, 36], [3, 39], [-4, 38], [-11, 34]];
    const lengths = [[19, 14, 11], [21, 15, 12], [20, 14, 11], [16, 11, 9]];
    const widths = [FINGER_W, FINGER_W + 0.4, FINGER_W, FINGER_W - 1.2];
    const front = bases.map((base, i): Digit => {
      const a = H.fan[i]!;
      return {pts: chain(base, [a, a + 2 * Math.sign(a), a + 3 * Math.sign(a)], lengths[i]!), w: widths[i]!};
    });
    return {
      view: 'palm',
      palm: [[-14, -4], [-17, 14], [-16, 30], [-10, 40, 0.8], [2, 42], [13, 39], [17, 28], [16, 12], [12, -4]],
      back: [],
      front,
      thumb: {pts: chain([14, 12], [H.thumb, H.thumb - 14], [15, 12]), w: THUMB_W},
    };
  }
  const H = SIDE_HANDS[grip];
  const finger = (i: number): Digit => {
    const bends = H.f[i]!;
    const base: V = [-11 + i * 3.2, 40 - i * 2.2];
    const lens = [21 - i * 1.3, 15 - i * 0.9, 12 - i * 0.7];
    const fan = (i - 1.5) * H.spread * -1;
    const angles = [fan + bends[0]!, fan + bends[0]! + bends[1]!, fan + bends[0]! + bends[1]! + bends[2]!];
    return {pts: chain(base, angles, lens), w: FINGER_W - i * 0.55};
  };
  const [t0, t1] = H.th;
  return {
    view: 'side',
    palm: [[-13, -4], [-15, 16], [-14, 34], [-6, 44, 0.8], [8, 43], [15, 32], [16, 14], [12, -4]],
    back: [finger(3), finger(2)],
    front: [finger(1), finger(0)],
    // A tucked thumb lies across the front of the curled fingers, square to the pointing finger, so the fist reads
    // as one round shape with a single finger out of it.
    thumb: H.tuck ? {pts: chain([14, 21], [-64, -92], [12, 8]), w: THUMB_W - 0.8} : {pts: chain([11, 16], [t0, t0 + t1], [15, 12]), w: THUMB_W},
  };
}

/** The outline added round a finger's width, as the reach counts it (the drawing's own outline is thinner). */
const DIGIT_LINE = 3.4;
/** How much a finger narrows to its tip. */
const TAPER = 0.64;

/**
 * A finger or thumb as a filled shape: tapering from its base to a rounded tip, the joints between its bones smooth.
 * Points in the hand's frame.
 */
function digitOutline(f: Digit): V[] {
  const pts = f.pts;
  const n = pts.length;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = Math.max(1e-6, cum[n - 1]!);
  const left: V[] = [];
  const right: V[] = [];
  const halfAt = (i: number): number => (f.w / 2) * lerp(1, TAPER, cum[i]! / total);
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(n - 1, i + 1)]!;
    const nrm = unit(perp(sub(b, a)));
    const h = halfAt(i);
    left.push(add(pts[i]!, mul(nrm, h)));
    right.push(add(pts[i]!, mul(nrm, -h)));
  }
  const tipDir = unit(sub(pts[n - 1]!, pts[n - 2]!));
  const tipN = perp(tipDir);
  const h1 = halfAt(n - 1);
  const cap: V[] = [];
  for (let k = 1; k < 6; k++) {
    const a = (k / 6) * Math.PI;
    cap.push(add(pts[n - 1]!, add(mul(tipN, Math.cos(a) * h1), mul(tipDir, Math.sin(a) * h1 * 1.1))));
  }
  const baseDir = unit(sub(pts[0]!, pts[1]!));
  const h0 = halfAt(0);
  const base: V[] = [];
  for (let k = 1; k < 4; k++) {
    const a = (k / 4) * Math.PI;
    base.push(add(pts[0]!, add(mul(tipN, -Math.cos(a) * h0), mul(baseDir, Math.sin(a) * h0 * 0.6))));
  }
  return left.concat(cap, right.reverse(), base);
}

/**
 * A big, bare macaque hand (grey skin a shade darker than his face is pink, long slender fingers tapering to small
 * flat nails, a short thumb, soft creases at the knuckles), with the wrist at the origin and the fingers toward +y;
 * mx = -1 mirrors it. Seen from the side (the palm facing +x) for most shapes; an open hand and a wave face the viewer
 * with the palm, the fingers apart. A pointing finger is lit along its length, so it reads as a finger, never a rod.
 */
function drawHand(grip: Grip, mx: number, worldRot: number): string {
  const K = tones();
  const H = handParts(grip);
  const Ll = localLight(worldRot, mx);
  const lit = Ll[0] * mx < 0;
  const skin = H.view === 'palm' ? K.hand.palm : K.hand.base;
  const line = K.hand.line;
  const digit = (f: Digit, nail: boolean, light = 0.5): string => {
    const shape = spline(digitOutline(f));
    let d = `<path d="${shape}" fill="${skin}" stroke="${line}" stroke-width="1.7" stroke-opacity="0.8" stroke-linejoin="round"/>`;
    // The light along the finger, on its side toward the light, fading toward the tip.
    const off = (lit ? -1 : 1) * f.w * 0.2;
    const along = f.pts.map((p, i) => {
      const q = f.pts[Math.min(f.pts.length - 1, i + 1)]!;
      const o = f.pts[Math.max(0, i - 1)]!;
      const n = unit(perp(sub(q, o)));
      return add(p, mul(n, off));
    });
    d += `<path d="M${along.map((p) => P(p)).join('L')}" fill="none" stroke="${K.hand.light}" stroke-width="${fx(f.w * 0.34)}" stroke-linecap="round" stroke-linejoin="round" opacity="${fx(light)}"/>`;
    // The creases at the joints between its bones.
    for (let i = 1; i < f.pts.length - 1; i++) {
      const p = f.pts[i]!;
      const n = unit(perp(sub(f.pts[i + 1]!, f.pts[i - 1]!)));
      const w = (f.w / 2) * 0.7;
      d += `<path d="M${P(add(p, mul(n, w)))}L${P(add(p, mul(n, -w)))}" stroke="${K.hand.deep}" stroke-width="1.1" stroke-linecap="round" opacity="0.55"/>`;
    }
    if (nail) {
      const n = f.pts.length;
      const td = unit(sub(f.pts[n - 1]!, f.pts[n - 2]!));
      const nailC = add(f.pts[n - 1]!, add(mul(td, -1.6), mul(perp(td), (f.w / 2) * TAPER * 0.45)));
      d += `<ellipse cx="${fx(nailC[0])}" cy="${fx(nailC[1])}" rx="${fx(f.w * 0.17)}" ry="${fx(f.w * 0.3)}" transform="rotate(${fx(-Math.atan2(td[0], td[1]) * DEG)} ${fx(nailC[0])} ${fx(nailC[1])})" fill="${K.hand.nail}" opacity="0.9"/>`;
    }
    return d;
  };
  let s = `<g transform="scale(${mx} 1)">`;
  if (H.view === 'palm') {
    // The palm to the viewer: the fingers and the thumb from under the palm's edge, the palm over their roots, its
    // soft pads and its creases; a finger's pad shows, not its nail.
    for (const f of H.front) s += digit(f, false);
    s += digit(H.thumb, false);
    s += `<path d="${spline(H.palm)}" fill="${skin}" stroke="${line}" stroke-width="1.8" stroke-opacity="0.8"/>`;
    s += `<ellipse cx="0" cy="20" rx="10" ry="12" fill="${K.hand.light}" opacity="0.4"/>`;
    s += `<path d="M-12,26 Q-2,20 10,24 M-11,33 Q0,30 12,31" fill="none" stroke="${K.hand.deep}" stroke-width="1.3" stroke-linecap="round" opacity="0.6"/>`;
    for (const f of H.front) {
      const tip = f.pts[f.pts.length - 1]!;
      const before = f.pts[f.pts.length - 2]!;
      const pad = add(tip, mul(unit(sub(before, tip)), 2.5));
      s += `<circle cx="${fx(pad[0])}" cy="${fx(pad[1])}" r="${fx(f.w * 0.24)}" fill="${K.hand.light}" opacity="0.5"/>`;
    }
    return s + `</g>`;
  }
  // From the side: the far fingers, the palm, then the near fingers and the thumb. A curled finger is a little darker
  // than a straight one, so a point's finger stands out of the fist.
  for (const f of H.back) s += digit(f, true, 0.3);
  s += `<path d="${spline(H.palm)}" fill="${skin}" stroke="${line}" stroke-width="1.8" stroke-opacity="0.8"/>`;
  // The back of the hand's light toward the light and its shade away from it, and its knuckles.
  s += `<path d="M${lit ? -9 : 10},4 Q${lit ? -11 : 12},20 ${lit ? -8 : 9},34" fill="none" stroke="${lit ? K.hand.light : K.hand.deep}" stroke-width="5" stroke-linecap="round" opacity="0.5"/>`;
  s += `<path d="M-9,31 Q-1,37 9,31" fill="none" stroke="${K.hand.deep}" stroke-width="1.2" opacity="0.5"/>`;
  for (const f of H.front) {
    const straight = Math.abs(f.pts[0]![0] - f.pts[f.pts.length - 1]![0]) < 1 && grip === 'point';
    s += digit(f, true, straight ? 0.75 : 0.35);
  }
  // The thumb: short, set low on the palm side; its nail faces out.
  s += digit(H.thumb, true, 0.4);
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
 * A bare macaque foot seen from the side (sole down, toes toward +x), origin at the ankle, sole `ankle` below it: dark
 * grey, long, with long toes and the big toe set apart like a thumb. `k` foreshortens it (1 in profile, about 0.5 seen
 * from the front) and turns it (negative: toes toward -x).
 */
function drawFoot(k: number): string {
  const K = tones();
  let s = `<g transform="scale(${fx(Math.abs(k) < 0.08 ? 0.08 * Math.sign(k || 1) : k)} 1)">`;
  const A = DR.ankle;
  const skin = K.hand.base;
  // The big toe, set apart on the inside, peeks from behind.
  s += `<path d="M44,${A - 6} Q62,${A - 2} 70,${A + 2} Q74,${A + 6} 66,${A + 6} Q52,${A + 6} 40,${A + 2} Z" fill="${K.hand.deep}" stroke="${K.hand.line}" stroke-width="3"/>`;
  const sole = spline([[-18, -10], [-28, 6], [-24, A - 1], [0, A + 1], [36, A + 1], [58, A - 1], [72, A - 5], [74, A - 13], [62, A - 20], [40, A - 24], [18, -16], [2, -20]]);
  s += `<path d="${sole}" fill="${skin}" stroke="${K.hand.line}" stroke-width="3"/>`;
  s += `<path d="M-6,-8 Q14,-14 34,${A - 20}" fill="none" stroke="${K.hand.light}" stroke-width="4" stroke-linecap="round" opacity="0.55"/>`;
  for (let i = 0; i < 3; i++) {
    const x0 = 50 + i * 4;
    const y0 = A - 15 + i * 5;
    s += `<path d="M${x0},${y0} Q${x0 + 14},${y0 - 3} ${x0 + 22 - i * 3},${y0 + 4}" fill="none" stroke="${K.hand.line}" stroke-width="${fx(11.6 - i)}" stroke-linecap="round"/>`;
    s += `<path d="M${x0},${y0} Q${x0 + 14},${y0 - 3} ${x0 + 22 - i * 3},${y0 + 4}" fill="none" stroke="${skin}" stroke-width="${fx(8.4 - i)}" stroke-linecap="round"/>`;
    s += `<ellipse cx="${x0 + 20 - i * 3}" cy="${y0 + 1.5}" rx="3" ry="2" fill="${K.hand.nail}" opacity="0.85"/>`;
  }
  s += `<path d="M6,${A - 3} Q26,${A + 1} 44,${A - 3}" fill="none" stroke="${K.hand.deep}" stroke-width="1.4" opacity="0.6"/>`;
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
  /** The coat's follow-through: how far its long fur swings at the belly (units) and how much it lifts (0..1); the tail's swing (degrees). */
  swing: number;
  lift: number;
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
  // A baby's breath shows in the round of his belly: it fills a little, the chest lifting with it.
  const breathY = 1 + 0.014 * p.chest;
  const breathX = 1 + 0.009 * p.chest;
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
    head: node(neckX, -DR.neck * (1 + 0.012 * p.chest) - 1.2 * p.shoulders + p.bob, p.tilt),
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
 * One arm: the furry upper arm (darker, like the shoulders), the forearm (lighter on its inside) whose fur stops at
 * the wrist, the big bare hand. `part` draws the arm alone, or the hand alone (in the same place), for an arm raised
 * behind his head with its hand in front.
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
  let s = `<g transform="${a.upper.str}">`;
  s += furLimb(U + 6, 25, 21, wU, mx, `dr-u${side}`, {len: 19, gap: 5.2, lod: T.p.lod, sway: T.p.swing}, limbTones(0));
  // The shoulder's fur falls over the top of the arm, so the arm grows out of the coat rather than out of a seam.
  s += shoulderTuft(wU, mx, `dr-st${side}`);
  s += `<g transform="${a.fore.str}">`;
  if (part === 'all') s += hand;
  s += furLimb(F - 12, 21, 15, wF, mx, `dr-f${side}`, {len: 16, gap: 5.2, lod: T.p.lod, sway: T.p.swing}, limbTones(0.35));
  s += `</g></g>`;
  return s;
}

/** Long locks of the shoulder's darker fur hanging over the root of an arm, in the arm's own frame. */
function shoulderTuft(worldRot: number, mx: number, seed: string): string {
  const K = tones();
  const down = rotLocal([0, 1], -worldRot);
  let d = '';
  for (let i = 0; i < 7; i++) {
    const x = lerp(-22, 22, i / 6) + srnd(i, seed) * 3;
    d += lock([x, -18 + 6 * rnd(i, `${seed}y`)], [down[0] * mx + srnd(i, `${seed}d`) * 0.2, down[1]], 30 + 10 * rnd(i, `${seed}l`), 3, 2.6, `${seed}${i}`, 14, 0.15);
  }
  return `<path d="${d}" fill="${mixCol(K.fur.mid, K.fur.deep, 0.45)}" opacity="0.9"/>`;
}

/** One leg: a chunky furry thigh, the shin, the bare foot. */
function drawLeg(T: DrLocals, side: number): string {
  const l = side < 0 ? T.legL : T.legR;
  const lp = side < 0 ? T.p.legL : T.p.legR;
  const wT = lp.thigh;
  const wS = wT + lp.shin;
  let s = `<g transform="${l.thigh.str}">`;
  s += furLimb(Math.max(8, lp.thighLength), 40, 33, wT, 1, `dr-t${side}`, {len: 19, lod: T.p.lod, sway: T.p.swing}, limbTones(0.12));
  s += `<g transform="${l.shin.str}">`;
  s += `<g transform="${l.foot.str}">${drawFoot(lp.footK)}</g>`;
  s += furLimb(Math.max(8, lp.shinLength - 6), 33, 24, wS, 1, `dr-s${side}`, {len: 16, lod: T.p.lod, sway: T.p.swing * 0.5}, limbTones(0.05));
  s += `</g></g>`;
  return s;
}

/**
 * The body: a round, furry barrel of a baby, its long coat hanging with its weight. The lighter grey of the chest and
 * the belly toward us, the shoulders and flanks darker, the side away from the light in shade, long locks lying down
 * the coat and swinging on with it.
 */
function drawBody(T: DrLocals): string {
  const K = tones();
  const B = T.B;
  const p = T.p;
  const contour = torsoContour(B);
  const within = hull(contour);
  const chest = B.at(TORSO_ASC, -130, 90, 0);
  const belly = B.at(TORSO_ASC, -40, 90, 0);
  const [l, r] = B.extent(TORSO_ASC, -232);
  const [, rb] = B.extent(TORSO_ASC, -90);
  const lift = p.lift;
  const shading =
    glow([chest[0] - 4, chest[1] + 18], 100, 150, K.fur.chest, 0.9, 0, within, 12) +
    glow([belly[0] - 4, belly[1] - 4 * lift], 80, 60, K.fur.chest, 0.5, 0, within, 9) +
    glow([chest[0] - 22, chest[1] - 36], 54, 58, K.fur.tip, 0.3, 0, within, 9) +
    glow([l + 34, -238 * TY], 64, 48, K.fur.deep, 0.62, 0, within, 9) +
    glow([r - 34, -238 * TY], 64, 48, K.fur.deep, 0.7, 0, within, 9) +
    glow([rb - 18, -90 * TY], 58, 150, K.light.shade, 0.16, 0, within, 9);
  let s = furShape(contour, {
    seed: 'dr-torso',
    fill: K.fur.mid,
    strandFill: mixCol(K.fur.mid, K.fur.chest, 0.25),
    deep: mixCol(K.fur.mid, K.fur.deep, 0.5),
    tip: K.fur.tip,
    gap: 4.6,
    len: 26,
    width: 2.5,
    clump: 3,
    spread: 18,
    bend: 0.22,
    vary: 0.45,
    per: 4,
    flow: () => [p.swing * 0.012, 0.75 - 0.25 * lift],
    litAlpha: 0.62,
    lod: p.lod,
    shading,
  });
  // The coat's lie: long locks down the chest and belly in the lighter grey, darker ones on the flanks, swinging on.
  let light = '';
  let dark = '';
  for (let i = 0; i < 64; i++) {
    const phi = 90 + srnd(i, 'tum') * 70;
    const y = lerp(-240, 20, rnd(i, 'tum2'));
    const a = B.at(TORSO_ASC, y, phi, 0);
    if (a[2] < 12) continue;
    const b = B.at(TORSO_ASC, y + 34, phi + (phi - 90) * 0.3, 2);
    const d = lock([a[0], a[1]], [b[0] - a[0] + p.swing * 0.25, b[1] - a[1]], 28 + 14 * rnd(i, 'tum3'), 3, 1.7, `tum${i}`, 12, 0.16);
    if (Math.abs(phi - 90) < 34) light += d;
    else dark += d;
  }
  s += `<path d="${dark}" fill="${K.fur.deep}" opacity="0.38"/><path d="${light}" fill="${K.fur.tip}" opacity="0.36"/>`;
  return s;
}

/**
 * The body's ink as discs in the frame: its outline row by row from the neck to under the belly, as the body is
 * turned, each edge grown by its strands as they swing. The reach reads these.
 */
export function bodyInk(T: DrLocals): Array<[x: number, y: number, r: number]> {
  const torso = mat.mul(mat.mul(T.root.m, T.torso.m), T.chest.m);
  const out: Array<[number, number, number]> = [];
  const reach = (BODY_FUR + 4 + Math.abs(T.p.swing) * 0.3) * T.p.s;
  for (const y of TORSO_ROWS) {
    const [l, r] = T.B.extent(TORSO_ASC, y);
    for (const x of [l, r]) {
      const p = mat.apply(torso, [x, y * TY]);
      out.push([p[0], p[1], reach]);
    }
  }
  const bottom = mat.apply(torso, [T.B.at(TORSO_ASC, 46, 90, 0)[0], 48 * TY]);
  out.push([bottom[0], bottom[1], reach]);
  return out;
}

/**
 * The stethoscope, small enough for a baby: the teal tube round the back of his neck, sunk in the fur of his
 * shoulders and under his chin, its two ends hanging down his chest below it (the chest piece on one side, the ear
 * tubes on the other), swinging a little with his coat.
 */
function drawScope(T: DrLocals): string {
  const K = tones();
  const B = T.B;
  const swing = T.p.swing;
  let s = '';
  // A tube is drawn only where it lies on the front of him, facing us: it ends where it goes round his side (cut
  // there, so it never pokes out past his outline as he turns), and a part he has turned away from is not drawn.
  // Each point carries, as its third number, how squarely the coat there faces the viewer (the normal's depth).
  const SEEN = 0.42;
  const facing = (y: number, phi: number, off: number): number => {
    const a = B.at(TORSO_ASC, y, phi, off);
    const b = B.at(TORSO_ASC, y, phi, off + 10);
    return (b[2] - a[2]) / Math.max(1e-6, Math.hypot(b[0] - a[0], b[2] - a[2]));
  };
  const tube = (pts: ReadonlyArray<readonly [number, number, number]>): V3[] => {
    const all = pts.map(([y, phi, off]): V3 => {
      const q = B.at(TORSO_ASC, y, phi, off);
      return [q[0] + swing * 0.4 * smooth(-270, -150, y), q[1], facing(y, phi, off)];
    });
    const cut = (a: V3, b: V3): V3 => {
      const t = (a[2] - SEEN) / (a[2] - b[2]);
      return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), SEEN];
    };
    const out: V3[] = [];
    for (let i = 0; i < all.length; i++) {
      const q = all[i]!;
      const prev = all[i - 1];
      if (q[2] >= SEEN) {
        if (prev && prev[2] < SEEN && out.length === 0) out.push(cut(prev, q));
        out.push(q);
      } else if (prev && prev[2] >= SEEN) {
        out.push(cut(prev, q));
        break;
      }
    }
    return out;
  };
  const endSeen = (pts: ReadonlyArray<readonly [number, number, number]>): number => {
    const [y, phi, off] = pts[pts.length - 1]!;
    return smooth(SEEN, SEEN + 0.2, facing(y, phi, off));
  };
  const LEFT = [
    [-286, 126, 12],
    [-264, 131, 14],
    [-232, 128, 16],
    [-198, 122, 17],
    [-166, 117, 17],
    [-150, 116, 17],
  ] as const;
  const RIGHT = [
    [-286, 54, 12],
    [-264, 51, 14],
    [-234, 55, 16],
    [-206, 60, 16],
    [-190, 62, 16],
  ] as const;
  const left = tube(LEFT);
  const right = tube(RIGHT);
  // The chest piece and the ear tubes hang from the tube's ends: drawn only where the tube itself reaches them.
  const reaches = (run: V3[], pts: ReadonlyArray<readonly [number, number, number]>): boolean => {
    const [y, phi, off] = pts[pts.length - 1]!;
    return run.length > 1 && run[run.length - 1]![1] === B.at(TORSO_ASC, y, phi, off)[1];
  };
  const bellSeen = reaches(left, LEFT) ? endSeen(LEFT) : 0;
  const tipsSeen = reaches(right, RIGHT) ? endSeen(RIGHT) : 0;
  const stroke = (pts: V3[]): string => {
    if (pts.length < 2) return '';
    const d = spline(pts.map((q): SplinePoint => [q[0], q[1]]), false);
    return (
      `<path d="${d}" fill="none" stroke="${K.scope.tubeDeep}" stroke-width="10" stroke-linecap="round"/>` +
      `<path d="${d}" fill="none" stroke="${K.scope.tube}" stroke-width="7" stroke-linecap="round"/>` +
      `<path d="${d}" fill="none" stroke="${K.scope.tubeLight}" stroke-width="2.2" stroke-linecap="round" opacity="0.8" transform="translate(-1.4 -1.4)"/>`
    );
  };
  s += stroke(left) + stroke(right);
  if (bellSeen > 0.01 && left.length > 1) {
    // The chest piece, hanging from its stem: a small steel bell, fading as he turns it away round his side.
    const e = left[left.length - 1]!;
    s += `<g transform="translate(${fx(e[0])} ${fx(e[1] + 12)}) rotate(${fx(-swing * 0.6)})" opacity="${fx(bellSeen)}"><rect x="-2.8" y="-18" width="5.6" height="8" rx="2" fill="${K.scope.steelDeep}"/><circle r="14.5" fill="${K.scope.steelDeep}"/><circle r="11.8" fill="${K.scope.steel}"/><circle r="7.2" fill="${K.scope.steelLight}"/><circle cx="-3.4" cy="-3.4" r="2.8" fill="${K.light.key}" opacity="0.9"/></g>`;
  }
  if (tipsSeen > 0.01 && right.length > 1) {
    // The ear tubes: two short steel tubes, each with a soft tip.
    const e = right[right.length - 1]!;
    s += `<g opacity="${fx(tipsSeen)}"><path d="M${fx(e[0])},${fx(e[1])} l-8,22 M${fx(e[0])},${fx(e[1])} l8,22" stroke="${K.scope.steelDeep}" stroke-width="3.6" stroke-linecap="round"/>`;
    s += `<circle cx="${fx(e[0] - 8)}" cy="${fx(e[1] + 24)}" r="5" fill="${K.scope.tubeDeep}"/><circle cx="${fx(e[0] + 8)}" cy="${fx(e[1] + 24)}" r="5" fill="${K.scope.tubeDeep}"/></g>`;
  }
  // Fur over the tube where it goes round his neck, so it sits in the coat.
  let collar = '';
  for (let i = 0; i < 12; i++) {
    const phi = lerp(30, 150, (i + 0.5) / 12) + srnd(i, 'scc') * 4;
    const a = B.at(TORSO_ASC, -292 + 8 * rnd(i, 'scc1'), phi, 6);
    if (a[2] < 6) continue;
    collar += lock([a[0], a[1]], [srnd(i, 'scc2') * 0.2, 1], 26 + 8 * rnd(i, 'scc3'), 3, 2.6, `scc${i}`, 16, 0.12);
  }
  s += `<path d="${collar}" fill="${mixCol(K.fur.mid, K.fur.deep, 0.3)}" opacity="0.9"/>`;
  return s;
}

/** The short furry stub of a tail, under the back of his coat (only seen from the side). */
function drawTail(T: DrLocals): string {
  const tail = tailOf(T);
  if (!tail) return '';
  return `<g transform="translate(${fx(tail.x)} ${fx(46 * TY)}) rotate(${fx(-tail.ang)})">${furLimb(30, 16, 13, -tail.ang, 1, 'dr-tail', {len: 14, gap: 5, lod: T.p.lod})}</g>`;
}
/** Where the tail grows from (x in the root's frame) and its angle, or null when he faces the viewer and it is hidden. */
function tailOf(T: DrLocals): {x: number; ang: number} | null {
  const turn = T.p.turn;
  if (Math.abs(turn) < 0.25) return null;
  const back = -Math.sign(turn);
  return {x: back * (section(TORSO_ASC, 30)[2]! * Math.abs(Math.sin(turn * 90 * (Math.PI / 180))) + 4), ang: back * (62 + T.p.tail)};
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
 * One of his arms as drawn, and where it goes in the drawing order: behind his body; behind his head ('sleeveBack',
 * an arm raised high that the engine marks z 'back'); beside his head under his face ('raised'); its hand over his
 * head but under his face ('handUnder') or over everything ('handOver'); or in front of him.
 */
export type ArmLayer = {side: 'L' | 'R'; svg: string; layer: 'behind' | 'sleeveBack' | 'raised' | 'handUnder' | 'handOver' | 'front'};

/** The middle of his face in the head's frame, and how far round it his face reaches (brows to chin, and the fur beside it), in units. */
export const FACE_MIDDLE: V = [0, FACE_SPAN.y];
export const FACE_REACH = FACE_SPAN.r + 14;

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
 * his body; his body (tail, legs, torso, the stethoscope when he wears it); the arms raised behind his head; the back
 * of his head; an arm raised beside his head in front of it (over the fur at its side, under his face); his face; the
 * hands of the arms raised behind his head, clear of his face; and the arms in front of him, in order.
 */
export function doctorLayers(T: DrLocals, costume: Costume = COSTUME): {body: string; headBack: string; face: string; arms: ArmLayer[]} {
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
  body += drawLeg(T, far);
  body += drawLeg(T, near);
  body += `<g transform="${T.torso.str}"><g transform="${T.chest.str}">${drawBody(T)}${costume.stethoscope ? drawScope(T) : ''}</g></g>`;
  body += `</g>`;
  const headBack = `<g transform="${T.root.str}"><g transform="${T.torso.str}"><g transform="${T.head.str}">${head.back}</g></g></g>`;
  const face = `<g transform="${T.root.str}"><g transform="${T.torso.str}"><g transform="${T.head.str}">${head.front}</g></g></g>`;
  return {body, headBack, face, arms};
}
