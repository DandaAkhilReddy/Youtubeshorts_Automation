/**
 * The doctor's head: a baby Japanese macaque's, in his winter coat. A small 3D model that a turn and a nod rotate,
 * every feature projected from it: a round skull whose lower half is drawn out into the long lower face of a macaque
 * (`stretchY`), a patch of bare skin with relief on its front, a shell of fur round it.
 *
 * The face is laid out in eye spacings, as his is: the eyes close-set and high in the face, a short brow of bare skin
 * above them under a dark fringe of fur that comes down to just above the brows (it acts as his brows), a long narrow
 * bridge running down to the nose, the nostrils well below the eyes, a long pink upper lip, a small mouth, a soft
 * chin. Broad across the eyes, the bare skin narrows below them between near-black sideburns. The head round it is a
 * soft ball of long, wispy grey-brown fur, lighter at the tips, wider than the face, with small pink ears half hidden
 * in it. The eyes, brows, lids and mouth act from the face's numbers; the mouth takes the lip sync's shape and opening.
 *
 * Head-local coordinates: origin at the neck pivot, the skull's centre at (0, -HEAD.HC), y down, rig units. The colours
 * are the look's (`tones`), read while drawing. Pure markup from numbers; no ids, no references, no filters (kit.ts).
 */
import type {MouthShape} from '../types';
import {
  type V,
  type V3,
  RAD,
  DEG,
  P,
  add,
  asFx,
  bandClip,
  bezierPts,
  clamp,
  clamp01,
  ellipsePts,
  furShape,
  fx,
  gauss,
  glow,
  hull,
  insidePoly,
  len,
  lerp,
  lock,
  mixCol,
  mul,
  rnd,
  rot,
  spline,
  smooth,
  srnd,
  strandD,
  sub,
  unit,
} from './kit';
import {tones} from './palette';

export const HEAD = {R: 126, HC: 150, FUR: 28, EYE_U: 16.2, EYE_V: 3.6, EYE_R: 19.5} as const;
/**
 * The cheeks' blush: where it sits on the head (longitude and latitude, degrees), its radii (units) and its opacity
 * at rest and added at a full smile. Low on the cheeks beside the nose, its top edge well below the eyes.
 */
export const CHEEK = {u: 19, v: 27, rx: 13, ry: 9, alpha: 0.08, smile: 0.2} as const;
/** The farthest any of the head's ink reaches above and beside the skull's centre, fur and wisps included (pose.ts reads it). */
export const HEAD_REACH = 174;

// ------------------------------------------------------------------------------------------------ the face's measures

/** How much the lower half of the skull is drawn out downward: a point Y below the centre goes to Y + LOW Y^2 / R. */
const LOW = 0.45;
/** The skull's lower half drawn out into the long lower face and the jowls. */
const stretchY = (Y: number): number => (Y > 0 ? Y + (LOW * Y * Y) / HEAD.R : Y);
const unstretchY = (Yp: number): number => (Yp > 0 ? ((Math.sqrt(1 + (4 * LOW * Yp) / HEAD.R) - 1) * HEAD.R) / (2 * LOW) : Yp);
/** The eye spacing (pupil to pupil, units): the face is measured in it. */
const E = 2 * HEAD.R * Math.sin(HEAD.EYE_U * RAD) * Math.cos(HEAD.EYE_V * RAD);
/** The eyes' height below the skull's centre, seen from the front. */
const EYE_Y = stretchY(HEAD.R * Math.sin(HEAD.EYE_V * RAD));
/** The latitude (degrees) of the point of the face `dy` eye spacings below the eyes, seen from the front. */
const latAt = (dy: number): number => Math.asin(clamp(unstretchY(EYE_Y + dy * E) / HEAD.R, -1, 1)) * DEG;
/** The longitude (degrees) at latitude v of a point `w` eye spacings out from the middle, seen from the front. */
const lonAt = (v: number, w: number): number => Math.asin(clamp((w * E) / (HEAD.R * Math.cos(v * RAD)), 0, 1)) * DEG;

/** Where the face's landmarks lie, in latitude (degrees): his, measured in eye spacings below the eyes. */
const LAT = {
  brow: latAt(-0.36),
  bridge: latAt(0.45),
  pad: latAt(1.02),
  nostril: latAt(1.14),
  lip: latAt(1.4),
  mouth: latAt(1.64),
  chinCrease: latAt(1.97),
  chin: latAt(2.12),
} as const;

/**
 * The bare face's outline, seen from the front: [eye spacings below the eyes, half-width in eye spacings]. Broad
 * across the eyes with bare skin beside them, narrow below them between the sideburns, a little fuller at the mouth,
 * a soft chin. Its top, the forehead, lies under the fringe of fur and only shows when the brows go up.
 */
const FACE_OUTLINE: ReadonlyArray<readonly [number, number]> = [
  [-1.08, 0.05],
  [-1.02, 0.36],
  [-0.9, 0.54],
  [-0.75, 0.65],
  [-0.55, 0.77],
  [-0.38, 0.88],
  [-0.2, 0.98],
  [0, 1.04],
  [0.12, 1.0],
  [0.25, 0.88],
  [0.4, 0.77],
  [0.55, 0.69],
  [0.75, 0.655],
  [1.0, 0.645],
  [1.3, 0.65],
  [1.5, 0.68],
  [1.68, 0.71],
  [1.85, 0.66],
  [2.0, 0.53],
  [2.12, 0.38],
  [2.21, 0.22],
  [2.28, 0.05],
];
/** The outline as [latitude, half-width in degrees]. */
const FACE_TAB: ReadonlyArray<readonly [number, number]> = FACE_OUTLINE.map(([dy, w]) => {
  const v = latAt(dy);
  return [v, lonAt(v, w)] as const;
});
const V_TOP = FACE_TAB[0]![0];
const V_BOTTOM = FACE_TAB[FACE_TAB.length - 1]![0];

/** A smooth reading of a table of [x, y] rows sorted by x (Catmull-Rom between rows, flat past its ends). */
function tableAt(tab: ReadonlyArray<readonly [number, number]>, x: number): number {
  const n = tab.length;
  if (x <= tab[0]![0]) return tab[0]![1];
  if (x >= tab[n - 1]![0]) return tab[n - 1]![1];
  let i = 0;
  while (i < n - 2 && tab[i + 1]![0] < x) i++;
  const [x1, y1] = tab[i]!;
  const [x2, y2] = tab[i + 1]!;
  const y0 = i > 0 ? tab[i - 1]![1] : y1;
  const y3 = i + 2 < n ? tab[i + 2]![1] : y2;
  const t = (x - x1) / Math.max(1e-9, x2 - x1);
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * y1 + (-y0 + y2) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 + (-y0 + 3 * y1 - 3 * y2 + y3) * t3);
}

/** Half-width (degrees of longitude) of the bare face at latitude v; 0 outside it. */
export function faceHalf(v: number): number {
  if (v < V_TOP || v > V_BOTTOM) return 0;
  return Math.max(0, tableAt(FACE_TAB, v));
}
const faceMask = (u: number, v: number): number => smooth(-5, 5, faceHalf(v) - Math.abs(u)) * smooth(V_TOP - 3, V_TOP + 3, v) * (1 - smooth(V_BOTTOM - 3, V_BOTTOM + 3, v));

/**
 * How far the face stands out along the middle (units over the skull), by latitude: the brow, the bridge rising to the
 * nose, the muzzle (the upper lip, the mouth, the chin) standing out below the skull as a macaque's does.
 */
const MUZZLE: ReadonlyArray<readonly [number, number]> = [
  [-40, 0],
  [-16, 2],
  [-8, 4],
  [0, 2],
  [10, 3],
  [18, 7],
  [25, 13],
  [31, 22],
  [36, 30],
  [41, 37],
  [47, 43],
  [52, 49],
  [58, 54],
  [64, 54],
  [70, 48],
  [78, 36],
  [90, 20],
];

/** Extra depth of the face's relief at (u, v) in degrees: the muzzle, the brow ridge, the eyes set in, the bridge, the nose. */
export function relief(u: number, v: number): number {
  const au = Math.abs(u);
  const wide = Math.max(14, faceHalf(clamp(v, V_TOP, V_BOTTOM)) * 1.15 + 6);
  return (
    3 +
    tableAt(MUZZLE, v) * Math.exp(-((u / wide) ** 2)) +
    5 * gauss(u / 26, (v - LAT.brow) / 4.5) +
    -9 * gauss((au - HEAD.EYE_U) / 9.5, (v - HEAD.EYE_V) / 8) +
    4 * gauss(u / 5.5, (v - LAT.bridge) / 12) +
    9 * gauss(u / 8, (v - LAT.pad) / 3.6) +
    3 * gauss(u / 11, (v - LAT.lip) / 3.5) +
    -2.5 * gauss(u / 13, (v - LAT.mouth) / 1.6) +
    3 * gauss(u / 12, (v - LAT.chin) / 4) +
    3 * gauss((au - 23) / 8, (v - 13) / 6)
  );
}

/** How thick the fur grows at (u, v): fuller at the cheeks and the jowls, a little on the crown. */
const furDepth = (u: number, v: number): number => {
  const au = Math.abs(u);
  return 1 + 0.6 * gauss((au - 78) / 26, (v - 22) / 24) + 0.45 * gauss((au - 60) / 40, (v - 62) / 18) + 0.12 * smooth(-35, -75, v);
};

/** The head's projector: (u, v, extra depth, radius) to [x, y, z] in head-local coordinates (z toward the viewer). */
export type Projector = ((u: number, v: number, extra?: number, r?: number) => V3) & {limb: (a: number) => V; th: number; turn: number};

export function headProjector(turn: number, nod: number, jaw = 0): Projector {
  const th = turn * 90 * RAD;
  const ph = nod * RAD;
  const ct = Math.cos(th);
  const st = Math.sin(th);
  const cp = Math.cos(ph);
  const sp = Math.sin(ph);
  const pr = (u: number, v: number, extra = 0, r: number = HEAD.R): V3 => {
    const U = u * RAD;
    const Vv = v * RAD;
    const X = r * Math.cos(Vv) * Math.sin(U);
    let Y = stretchY(r * Math.sin(Vv));
    const Z = r * Math.cos(Vv) * Math.cos(U) + extra;
    // An open mouth: the lower lip, the chin and the jowls under it go down with the jaw.
    if (jaw && v > LAT.mouth - 6) Y += jaw * smooth(LAT.mouth - 3, LAT.mouth + 7, v) * (1 - smooth(60, 95, Math.abs(u)));
    const x1 = X * ct + Z * st;
    const z1 = -X * st + Z * ct;
    const y2 = Y * cp - z1 * sp;
    const z2 = Y * sp + z1 * cp;
    return [x1, y2 - HEAD.HC, z2];
  };
  // (u, v) of the skull point that shows on the silhouette at image angle a (radians, 0 = +x, clockwise).
  const limb = (a: number): V => {
    const cx = Math.cos(a);
    const cy = Math.sin(a);
    const Y = cy * cp;
    const z1 = -cy * sp;
    const X = cx * ct - z1 * st;
    const Z = cx * st + z1 * ct;
    return [Math.atan2(X, Z) * DEG, Math.asin(clamp(Y, -1, 1)) * DEG];
  };
  return Object.assign(pr, {limb, th, turn});
}

/** The visible outline of the bare face: for each latitude, its leftmost and rightmost visible points. */
function faceOutline(pr: Projector): V[] {
  const right: V3[] = [];
  const left: V3[] = [];
  const thd = pr.th * DEG;
  const rows = 60;
  for (let k = 0; k <= rows; k++) {
    const v = lerp(V_TOP, V_BOTTOM, k / rows);
    const hw = Math.max(0.01, faceHalf(v));
    const us: number[] = [];
    for (let i = 0; i <= 16; i++) us.push(-hw + (2 * hw * i) / 16);
    for (const lu of [90 - thd, -90 - thd]) if (lu > -hw && lu < hw) us.push(lu);
    let lo: V3 | null = null;
    let hi: V3 | null = null;
    for (const u of us) {
      const inFace = faceHalf(v) > Math.abs(u);
      const p = pr(u, v, inFace ? relief(u, v) : relief(clamp(u, -faceHalf(v), faceHalf(v)), v) * 0.35);
      if (p[2] < -0.5) continue;
      if (!lo || p[0] < lo[0]) lo = p;
      if (!hi || p[0] > hi[0]) hi = p;
    }
    if (lo && hi) {
      left.push(lo);
      right.push(hi);
    }
  }
  return right.concat(left.reverse()).map((p): V => [p[0], p[1]]);
}

/**
 * The face's outline drawn in by `d` units all round (its own shape, never its hull): for each latitude, the visible
 * span of the bare face, narrowed by d at each side; shortened by about d at the top and the chin.
 */
function faceInset(pr: Projector, d: number): V[] {
  const right: V3[] = [];
  const left: V3[] = [];
  const rows = 48;
  const v0 = V_TOP + (d / HEAD.R) * DEG * 1.4;
  const v1 = V_BOTTOM - (d / HEAD.R) * DEG * 1.6;
  for (let k = 0; k <= rows; k++) {
    const v = lerp(v0, v1, k / rows);
    const hw = faceHalf(v) - ((d / (HEAD.R * Math.max(0.2, Math.cos(v * RAD)))) * DEG);
    if (hw < 0.5) continue;
    let lo: V3 | null = null;
    let hi: V3 | null = null;
    for (let i = 0; i <= 14; i++) {
      const u = -hw + (2 * hw * i) / 14;
      const p = pr(u, v, relief(u, v));
      if (p[2] < 0) continue;
      if (!lo || p[0] < lo[0]) lo = p;
      if (!hi || p[0] > hi[0]) hi = p;
    }
    if (lo && hi && hi[0] - lo[0] > 1) {
      left.push(lo);
      right.push(hi);
    }
  }
  return right.concat(left.reverse()).map((p): V => [p[0], p[1]]);
}

/** The silhouette of the furry head, as a dense contour with its fur depth. */
function headSilhouette(pr: Projector, furScale = 1): Array<{a: number; u: number; v: number; depth: number}> {
  const out: Array<{a: number; u: number; v: number; depth: number}> = [];
  const N = 96;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const [u, v] = pr.limb(a);
    // Not a perfect ball: the coat lies in a few soft clumps round the head (fixed to the head, so they turn with it).
    const clumps = 1 + 0.07 * Math.sin(3 * u * RAD + 0.6) + 0.05 * Math.sin(5 * u * RAD + 2.1 + 2 * v * RAD);
    const depth = HEAD.FUR * furScale * furDepth(u, v) * clumps * (1 - faceMask(u, v));
    out.push({a, u, v, depth});
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ parts

/** An ear: small, pink and thin, set at eye level on the side of the skull, half hidden in the fur. */
function headEar(pr: Projector, side: number, ex: Face): {z: number; svg: string; at: V} {
  const K = tones();
  const u = side * 86;
  const v = HEAD.EYE_V + 1;
  const root = pr(u, v, 0, HEAD.R * 0.97);
  const th = pr.th;
  const faceOn = Math.cos((u - side * 30) * RAD + th);
  const outX = Math.sin(u * RAD + th);
  if (faceOn < -0.05 && root[2] < 0) return {z: root[2], svg: '', at: [root[0], root[1]]};
  const k = 0.55;
  const w = 54 * k * clamp(0.4 + 0.6 * Math.max(Math.abs(outX) * 0.9, faceOn), 0.4, 1.05);
  const cx = root[0] + Math.sign(outX || side) * 9 * Math.abs(outX) - Math.sin(th) * 10;
  const flat = ex.ears;
  const cy = root[1] - 2 + flat * 4;
  const sx = (w / 54) * (side < 0 ? -1 : 1) * (outX < -0.05 && side > 0 ? -1 : 1);
  const r = (side < 0 ? 1 : -1) * flat * 14;
  // The ear, drawn facing +x: a rounded shell with a slight point at the upper back.
  const shell = spline([[-16, -30], [4, -36], [22, -30, 0.7], [27, -14], [25, 6], [16, 26], [2, 33], [-12, 26], [-18, 6]]);
  const inner = spline([[-8, -20], [6, -25], [17, -16], [17, 2], [9, 18], [-2, 22], [-8, 10]]);
  let s = `<g transform="translate(${fx(cx)} ${fx(cy)}) rotate(${fx(r)}) scale(${fx(sx)} ${fx(k)})">`;
  s += `<path d="${shell}" fill="${K.skin.ear}" stroke="${K.skin.crease}" stroke-width="2.2" stroke-linejoin="round"/>`;
  s += glow([5, -12], 20, 22, K.skin.faceLight, 0.7);
  s += `<path d="${inner}" fill="${K.skin.earIn}"/>`;
  s += glow([3, 2], 11, 15, mixCol(K.skin.earIn, K.skin.nostril, 0.35), 0.5);
  s += `<path d="M-6,-14 Q10,-22 14,-6 Q16,8 6,16" fill="none" stroke="${K.skin.crease}" stroke-width="2" stroke-linecap="round" opacity="0.7"/>`;
  s += `<path d="M18,-24 Q26,-12 23,4" fill="none" stroke="${K.skin.faceLight}" stroke-width="2.2" stroke-linecap="round" opacity="0.8"/>`;
  s += `</g>`;
  return {z: root[2], svg: s, at: [cx, cy]};
}

/**
 * The dark fur that frames the face, under the skin: soft masses of near-black along its sides (the sideburns, widest
 * and darkest down the narrow lower face), the dark at the temples beside the eyes, the dark brown fur under the chin,
 * and fine dark hairs growing out from under the skin's edge, out and down with the coat's lie. Soft, never a ring.
 */
function faceFrame(pr: Projector, seed: string, sway: V, outline: readonly V[]): string {
  const K = tones();
  let s = '';
  // A soft mass that would reach past the head's outline (the near side of a turned head) is cut to it.
  const soft = (c: V, rx: number, ry: number, color: string, alpha: number, steps: number): string => {
    const edge: V[] = [[c[0] - rx, c[1]], [c[0] + rx, c[1]], [c[0], c[1] - ry], [c[0], c[1] + ry]];
    return glow(c, rx, ry, color, alpha, 0, edge.every((q) => insidePoly(q, outline)) ? null : outline, steps);
  };
  // [latitude, how far outside the edge the mass sits (degrees), its radii (units), its darkness]: centred on the
  // skin's edge, so the skin laid over it leaves the outer half, darkest against the skin and fading out into the fur.
  const sideburn: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [-18, 0, 30, 24, 0.6],
    [-10, 0, 36, 26, 0.75],
    [-2, 0, 40, 28, 0.85],
    [6, 1, 48, 30, 0.95],
    [14, 1, 56, 32, 1],
    [22, 1, 58, 32, 1],
    [30, 1, 58, 32, 1],
    [38, 1, 56, 32, 1],
    [46, 2, 52, 30, 1],
    [54, 3, 46, 28, 0.92],
    [62, 5, 40, 26, 0.8],
  ];
  const near = (p: V3): number => clamp01(p[2] / (HEAD.R * 0.5));
  for (const side of [-1, 1]) {
    for (const [v, out, rx, ry, a] of sideburn) {
      const hw = faceHalf(v);
      const p = pr(side * (hw + out), v, relief(side * hw, v) * 0.6, HEAD.R + 2);
      if (p[2] < 2) continue;
      const k = near(p);
      s += soft([p[0] + sway[0] * 0.15, p[1]], rx * (0.35 + 0.65 * k), ry, K.fur.fringe, a * (0.5 + 0.5 * k), 8);
      if (v > -12) s += soft([p[0], p[1]], 22 * (0.35 + 0.65 * k), ry * 0.8, K.fur.fringe, a * 0.8 * k, 5);
    }
  }
  // Under the chin and the jaw: dark brown, as the fringe runs on under the face.
  for (const [u, v, rx, ry, a] of [
    [0, 75, 34, 20, 0.7],
    [-16, 72, 24, 18, 0.55],
    [16, 72, 24, 18, 0.55],
  ] as const) {
    const p = pr(u, v, relief(u, Math.min(v, V_BOTTOM)) * 0.6, HEAD.R + 4);
    if (p[2] > 2) s += soft([p[0], p[1]], rx, ry, mixCol(K.fur.fringe, K.fur.deep, 0.45), a, 6);
  }
  s += fringeStrands(pr, `${seed}x`, sway);
  return s;
}

/**
 * Fine dark hairs growing out from under the edge of the bare face, out and back with the coat's lie: longest down the
 * sideburns, out and down along the jaw, down under the chin. Drawn under the skin, so they start at its edge.
 */
function fringeStrands(pr: Projector, seed: string, sway: V): string {
  const K = tones();
  let dark = '';
  let deep = '';
  let i = 0;
  const edge = (u: number, v: number, du: number, dv: number, L: number, w: number): void => {
    i++;
    const b = pr(u - du * 0.08, v - dv * 0.08, relief(clamp(u, -faceHalf(v), faceHalf(v)), v) * 0.4, HEAD.R + 2);
    if (b[2] < 10) return;
    const k = L * (0.7 + 0.55 * rnd(i, `${seed}1`));
    const t = pr(u + du * k + sway[0] * 0.05, v + dv * k, relief(clamp(u, -faceHalf(v), faceHalf(v)), v) * 0.25, HEAD.R + HEAD.FUR * 0.55);
    if (t[2] < 0) return;
    const d = strandD([b[0], b[1]], [t[0], t[1]], w * (0.8 + 0.4 * rnd(i, `${seed}2`)), srnd(i, `${seed}3`) * 0.2);
    if (rnd(i, `${seed}4`) < 0.6) dark += d;
    else deep += d;
  };
  for (let side = -1; side <= 1; side += 2) {
    for (let k = 0; k <= 40; k++) {
      const v = lerp(-10, V_BOTTOM - 4, k / 40) + srnd(k + side * 100, seed) * 0.8;
      const hw = faceHalf(v);
      if (hw < 3) continue;
      const slope = faceHalf(v + 1) - faceHalf(v - 1);
      const n = unit([side * 2, -side * slope]);
      const down = smooth(20, 60, v);
      const du = side * Math.abs(n[0]) * (1 - 0.3 * down);
      const dv = n[1] * 0.4 + 0.15 + 0.5 * down;
      const L = lerp(11, 16, smooth(4, 30, v)) * (1 - 0.3 * smooth(55, 70, v));
      edge(side * hw, v, du, dv, L, 2.4);
    }
  }
  for (let k = 0; k <= 10; k++) {
    const u = lerp(-faceHalf(V_BOTTOM - 6) * 0.8, faceHalf(V_BOTTOM - 6) * 0.8, k / 10);
    edge(u, V_BOTTOM - 3 - Math.abs(u) * 0.05, u / 60, 1, 8, 2.4);
  }
  return `<path d="${deep}" fill="${K.fur.deep}" opacity="0.6"/><path d="${dark}" fill="${K.fur.fringe}" opacity="0.7"/>`;
}

/** Locks of fur on the crown, temples and cheeks, following the coat's flow away from the face; kept inside the head's outline. */
function headTexture(pr: Projector, seed: string, sway: V, outline: readonly V[]): string {
  const K = tones();
  let dark = '';
  let light = '';
  let i = 0;
  for (let row = 0; row < 16; row++) {
    const v = lerp(-86, 76, row / 15);
    const count = Math.round(lerp(8, 26, Math.cos(v * RAD)));
    for (let c = 0; c < count; c++) {
      i++;
      const u = lerp(-165, 165, (c + 0.5) / count) + srnd(i, seed) * 10 + (row % 2) * 9;
      const vv = v + srnd(i, `${seed}1`) * 6;
      if (faceHalf(clamp(vv, V_TOP, V_BOTTOM)) + 20 > Math.abs(u) && vv > V_TOP - 14 && vv < V_BOTTOM + 8) continue;
      const depth = furDepth(u, vv);
      const b = pr(u, vv, 0, HEAD.R + HEAD.FUR * 0.3 * depth);
      if (b[2] < 26) continue;
      const fu = Math.sign(u) * (7 + 4 * rnd(i, `${seed}2`));
      const fv = vv < -28 ? -7 - 3 * rnd(i, `${seed}3`) : 5 + 4 * rnd(i, `${seed}3`);
      const t = pr(u + fu, vv + fv, 0, HEAD.R + HEAD.FUR * 0.75 * depth);
      const dir = add(sub(t, b), mul(sway, 0.15));
      const L = len(sub(t, b)) * (2.2 + 0.7 * rnd(i, `${seed}4`));
      // The texture lies on the head: a lock that would reach past its outline is left out.
      if (!insidePoly(add([b[0], b[1]], mul(unit(dir), L * 1.15)), outline)) continue;
      const d = lock([b[0], b[1]], dir, L, 3, 1.5, `${seed}${i}`, 9, srnd(i, `${seed}5`) * 0.2);
      if (rnd(i, `${seed}6`) < 0.5) dark += d;
      else light += d;
    }
  }
  return `<path d="${dark}" fill="${K.fur.deep}" opacity="0.42"/><path d="${light}" fill="${K.fur.tip}" opacity="0.45"/>`;
}

/** One eye: the socket's soft shade, the opening, an iris with depth, the lid's shadow, catchlights, lid lines. */
function headEye(pr: Projector, side: number, ex: Face, look: {x: number; y: number}, lid: number): string {
  const K = tones();
  const u = side * HEAD.EYE_U;
  const v = HEAD.EYE_V;
  const c = pr(u, v, relief(u, v));
  const th = pr.th;
  let k = Math.cos(u * 0.62 * RAD + th);
  const near = side * pr.turn <= 0;
  if (near) k = Math.max(k, 0.44 * smooth(-0.2, 0.25, c[2] / HEAD.R));
  if (k < 0.06 || c[2] < 4) return '';
  const R = HEAD.EYE_R;
  const rx = R * k;
  const ry = R * 1.02;
  const blink = clamp01(lid);
  // The lower lid: round at 0; rising, a gentle upward arc as the cheek pushes up in a smile (never more than a third
  // of the eye). The upper lid: always a round arch; only a blink lowers it.
  const b = clamp(ex.bottom, 0, 1.4);
  const sq = Math.pow(clamp01(b / 1.25), 1.3);
  const top = lerp(ex.top, -0.62, blink);
  const bot = (1 - 1.05 * sq) * (1 - 0.1 * blink);
  const cx = c[0];
  const cy = c[1];
  const KK = 0.5523;
  const cornerY = cy + ry * (0.04 - 0.08 * sq);
  const L: V = [cx - rx, cornerY];
  const Rr: V = [cx + rx, cornerY];
  const tY = cy - ry * top;
  const bY = cy + ry * bot;
  const upperD =
    `M${P(L)}C${fx(L[0])},${fx(cornerY + KK * (tY - cornerY))} ${fx(cx - KK * rx)},${fx(tY)} ${fx(cx)},${fx(tY)}` +
    `C${fx(cx + KK * rx)},${fx(tY)} ${fx(Rr[0])},${fx(cornerY + KK * (tY - cornerY))} ${P(Rr)}`;
  const openD =
    upperD +
    `C${fx(Rr[0])},${fx(cornerY + KK * (bY - cornerY))} ${fx(cx + KK * rx)},${fx(bY)} ${fx(cx)},${fx(bY)}` +
    `C${fx(cx - KK * rx)},${fx(bY)} ${fx(L[0])},${fx(cornerY + KK * (bY - cornerY))} ${P(L)}Z`;
  // The two lids as functions of x: the opening is what lies between them.
  const lidCurve = (y: number): V[] =>
    bezierPts(L, [L[0], cornerY + KK * (y - cornerY)], [cx - KK * rx, y], [cx, y], 12).concat(bezierPts([cx, y], [cx + KK * rx, y], [Rr[0], cornerY + KK * (y - cornerY)], Rr, 12).slice(1));
  const upper = asFx(lidCurve(tY));
  const lower = asFx(lidCurve(bY));
  let s = '';
  // The socket: the greyer, finer skin round a macaque's eye, a soft shade all round it, deepest under the brow.
  s += glow([cx, cy - ry * 0.05], rx * 1.5 + 4, ry * 1.42, K.skin.socket, 0.3);
  s += glow([cx, cy - ry * 0.72], rx * 1.3, ry * 0.62, K.skin.socket, 0.2);
  const closed = top <= -0.35 || bY <= tY + ry * 0.1;
  if (!closed) {
    const ix = cx + clamp(look.x, -1, 1) * rx * 0.36;
    const iy = cy + clamp(look.y, -1, 1) * ry * 0.26;
    const ri = ry * 0.95;
    const rix = ri * k;
    const pupil = ri * 0.4 * ex.pupil;
    const inside = (poly: V[]): string => bandClip(poly, upper, lower);
    s += `<path d="${openD}" fill="${K.eye.ball}"/>`;
    // The iris: rings from a dark rim through amber and the warm brown to the pupil, lit from below and to the right.
    const focus: V = [ix + rix * 0.2, iy + ri * 0.44];
    let iris = '';
    for (const [share, color] of [
      [1, K.eye.rim],
      [0.92, mixCol(K.eye.rim, K.eye.iris, 0.55)],
      [0.84, K.eye.amber],
      [0.74, mixCol(K.eye.amber, K.eye.iris, 0.5)],
      [0.64, K.eye.iris],
      [0.54, mixCol(K.eye.iris, K.eye.rim, 0.35)],
      [0.46, mixCol(K.eye.iris, K.eye.rim, 0.7)],
    ] as const) {
      const at = [lerp(focus[0], ix, share), lerp(focus[1], iy, share)] as V;
      const d = inside(ellipsePts(at[0], at[1], rix * share, ri * share, 28));
      if (d) iris += `<path d="${d}" fill="${color}"/>`;
    }
    s += iris;
    // Fine radial fibres in the iris, a little lighter, so it reads as an eye and not a disc.
    let fibres = '';
    for (let n = 0; n < 14; n++) {
      const a = (n / 14) * Math.PI * 2 + 0.2;
      const p0: V = [ix + Math.cos(a) * rix * 0.5, iy + Math.sin(a) * ri * 0.5];
      const p1: V = [ix + Math.cos(a) * rix * 0.86, iy + Math.sin(a) * ri * 0.86];
      fibres += `M${P(p0)}L${P(p1)}`;
    }
    const fibreClip = inside(ellipsePts(ix, iy, rix * 0.9, ri * 0.9, 24));
    if (fibreClip) s += `<path d="${fibres}" fill="none" stroke="${K.eye.amber}" stroke-width="1.2" opacity="0.4"/>`;
    const pd = inside(ellipsePts(ix, iy, pupil * k, pupil, 24));
    if (pd) s += `<path d="${pd}" fill="${K.eye.pupil}"/>`;
    // The upper lid's shadow on the eye, light: the lids are thin and pale.
    const box: V[] = [
      [cx - rx - 2, cy - ry - 4],
      [cx + rx + 2, cy - ry - 4],
      [cx + rx + 2, cy + ry + 4],
      [cx - rx - 2, cy + ry + 4],
    ];
    const depth = cy + ry * 0.3 - tY;
    for (const [share, alpha] of [
      [1, 0.08],
      [0.55, 0.12],
      [0.25, 0.2],
    ] as const) {
      const shadowBottom = upper.map((p): V => [p[0], p[1] + depth * share]);
      const d = bandClip(box, upper, asFx(shadowBottom.map((p): V => [p[0], Math.min(p[1], lowerAt(lower, p[0]))])));
      if (d) s += `<path d="${d}" fill="${K.light.shade}" opacity="${alpha}"/>`;
    }
    // Catchlights: a soft window up and to the light, a small spark, a bounce below.
    const shine = inside(ellipsePts(ix - rix * 0.34, iy - ri * 0.38, ri * 0.26 * k + 0.6, ri * 0.21, 18, -20));
    if (shine) s += `<path d="${shine}" fill="${K.light.key}" opacity="0.95"/>`;
    const spark = inside(ellipsePts(ix - rix * 0.06, iy - ri * 0.52, ri * 0.07, ri * 0.07, 10));
    if (spark) s += `<path d="${spark}" fill="${K.light.key}" opacity="0.8"/>`;
    const bounce = inside(ellipsePts(ix + rix * 0.36, iy + ri * 0.36, ri * 0.1 * k + 0.4, ri * 0.08, 10));
    if (bounce) s += `<path d="${bounce}" fill="${K.eye.amber}" opacity="0.7"/>`;
    // The upper lid's edge (an arch, never flat) and its pale fold above.
    s += `<path d="${upperD}" fill="none" stroke="${K.eye.lid}" stroke-width="2.6" stroke-linecap="round"/>`;
    s += `<path d="M${fx(cx - rx * 0.92)},${fx(tY + ry * 0.1)} Q${fx(cx)},${fx(tY - ry * 0.42)} ${fx(cx + rx * 0.92)},${fx(tY + ry * 0.1)}" fill="none" stroke="${K.eye.fold}" stroke-width="1.6" stroke-linecap="round" opacity="0.32"/>`;
    // The lower lid's edge, fine; risen in a smile, the cheek bunches up under it, lit, with a soft crease below.
    s += `<path d="M${fx(cx - rx * 0.86)},${fx(lerp(cornerY, bY, 0.55))} Q${fx(cx)},${fx(bY + 2)} ${fx(cx + rx * 0.86)},${fx(lerp(cornerY, bY, 0.55))}" fill="none" stroke="${K.eye.lid}" stroke-width="1.5" stroke-linecap="round" opacity="${fx(0.28 + 0.12 * sq)}"/>`;
    if (sq > 0.05) {
      s += glow([cx, bY + ry * 0.36], rx * 0.9, ry * 0.26, K.skin.faceLight, 0.55 * Math.min(1, sq * 2));
      s += `<path d="M${fx(cx - rx * 0.9)},${fx(cornerY + ry * 0.55)} Q${fx(cx)},${fx(bY + ry * 0.66)} ${fx(cx + rx * 0.9)},${fx(cornerY + ry * 0.55)}" fill="none" stroke="${K.skin.crease}" stroke-width="1.6" stroke-linecap="round" opacity="${fx(0.35 * Math.min(1, sq * 1.6))}"/>`;
    }
  } else {
    // Shut by a blink: the upper lid down over the eye, pale skin, the lashes' line low on it.
    const lidShape = ellipsePts(cx, cy + ry * 0.02, rx * 1.0, ry * 0.92, 28);
    s += `<path d="M${lidShape.map((p) => P(p)).join('L')}Z" fill="${mixCol(K.skin.face, K.skin.socket, 0.35)}"/>`;
    s += glow([cx - rx * 0.2, cy - ry * 0.3], rx * 0.7, ry * 0.45, K.skin.faceLight, 0.5);
    s += `<path d="M${fx(cx - rx * 0.98)},${fx(cy + ry * 0.12)} Q${fx(cx)},${fx(cy + ry * 0.5)} ${fx(cx + rx * 0.98)},${fx(cy + ry * 0.12)}" fill="none" stroke="${K.eye.lid}" stroke-width="2.8" stroke-linecap="round"/>`;
    s += `<path d="M${fx(cx - rx * 0.75)},${fx(cy - ry * 0.5)} Q${fx(cx)},${fx(cy - ry * 0.78)} ${fx(cx + rx * 0.75)},${fx(cy - ry * 0.5)}" fill="none" stroke="${K.eye.fold}" stroke-width="1.6" stroke-linecap="round" opacity="0.4"/>`;
  }
  // The crease under the eye: faint and neutral, a little way below it.
  s += `<path d="M${fx(cx - rx * 0.7)},${fx(cy + ry * 1.3)} Q${fx(cx)},${fx(cy + ry * 1.5)} ${fx(cx + rx * 0.65)},${fx(cy + ry * 1.28)}" fill="none" stroke="${K.skin.crease}" stroke-width="1.4" stroke-linecap="round" opacity="0.24"/>`;
  return s;
}
const lowerAt = (lower: readonly V[], x: number): number => {
  let best = lower[0]!;
  for (const p of lower) if (Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p;
  return best[1];
};

/**
 * A brow's line on the head, as (longitude, latitude) in degrees from its inner end to its outer end, for a face and a
 * side (-1 his right, on screen left; +1 the other): the lower edge of the dark fringe that comes down to just above
 * his brows and acts as them, arched over the eye. A curious look lifts the brow on the side he turns to and lowers
 * the other a little. Worry lifts the inner ends and drops the outer ones; a knit draws the inner ends in and lowers
 * the whole brow a little, level: a knit never makes a scowl.
 */
export function browLine(ex: Face, side: number, turn: number): V[] {
  const knit = ex.knit;
  const worry = ex.worry;
  const raise = ex.brow + ex.asym * (side * (turn >= 0 ? 1 : -1) > 0 ? 0.45 : -0.2);
  const b = LAT.brow;
  return [
    [side * (4.5 + 4 * knit), b - 5 - raise * 7.5 + knit * 2.5 - worry * 13],
    [side * HEAD.EYE_U, b - 7.5 - raise * 8.5 + knit * 1.6 - worry * 3],
    [side * 29, b - raise * 6.5 + knit * 2.5 + worry * 5.5],
  ];
}

/**
 * The fringe over the brows: the dark fur that comes down the forehead to just above the brow ridge, its lower edge
 * the brows' line (they act), near-black there and growing out up and back into the grey-brown of the crown, laid
 * over the forehead's bare skin. Between the brows it is lighter. Under its edge, the lit brow ridge.
 */
function browFringe(pr: Projector, ex: Face, sway: V): string {
  const K = tones();
  const on = (u: number, v: number, lift = 1.5): V3 => pr(u, v, relief(u, v) + lift);
  // Each side's brow line, inner to outer, sampled along a curve through its three points.
  const brow = (side: number): Array<[number, number]> => {
    const [a, m, c] = browLine(ex, side, pr.turn) as [V, V, V];
    const ctrl: V = [2 * m[0] - (a[0] + c[0]) / 2, 2 * m[1] - (a[1] + c[1]) / 2];
    const out: Array<[number, number]> = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      out.push([(1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * ctrl[0] + t * t * c[0], (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * ctrl[1] + t * t * c[1]]);
    }
    return out;
  };
  const left = brow(-1);
  const right = brow(1);
  // The lower edge across the forehead: the left brow from its outer end in, a bridge between the inner ends, the
  // right brow out; it runs on down the temples to beside the eyes.
  const bridgeV = (left[0]![1] + right[0]![1]) / 2 + 0.5;
  const edge: Array<[number, number]> = [
    [-36, LAT.brow + 9],
    [-33, LAT.brow + 4],
    ...left.slice().reverse(),
    [0, bridgeV],
    ...right,
    [33, LAT.brow + 4],
    [36, LAT.brow + 9],
  ];
  const top: Array<[number, number]> = [
    [40, LAT.brow - 10],
    [36, LAT.brow - 30],
    [22, LAT.brow - 40],
    [0, LAT.brow - 44],
    [-22, LAT.brow - 40],
    [-36, LAT.brow - 30],
    [-40, LAT.brow - 10],
  ];
  const proj = (pts: ReadonlyArray<readonly [number, number]>, lift = 1.5): V[] => pts.map(([u, v]): V => {
    const p = on(u, v, lift);
    return [p[0], p[1]];
  });
  const visible = (u: number, v: number): boolean => on(u, v)[2] > 4;
  let s = '';
  // The fringe's body, opaque over the forehead's skin, the crown's grey-brown, deepening toward its lower edge.
  const lower = edge.filter(([u, v]) => visible(u, v));
  if (lower.length < 4) return '';
  const lowerPts = proj(lower);
  const body = lowerPts.concat(proj(top.filter(([u, v]) => on(u, v)[2] > -20)));
  // Its upper edge is fur that runs on into the crown's: strands there, none along the brows.
  let lowLen = 0;
  for (let i = 1; i < lowerPts.length; i++) lowLen += len(sub(lowerPts[i]!, lowerPts[i - 1]!));
  let all = lowLen;
  for (let i = lowerPts.length; i <= body.length; i++) all += len(sub(body[i % body.length]!, body[i - 1]!));
  const split = lowLen / Math.max(1, all);
  s += furShape(body, {
    seed: 'dr-fringe',
    fill: K.fur.mid,
    strandFill: K.fur.mid,
    deep: null,
    tip: K.fur.tip,
    gap: 5,
    len: 18,
    width: 2.4,
    spread: 16,
    bend: 0.2,
    clump: 2,
    vary: 0.4,
    per: 4,
    litAlpha: 0,
    lenAt: (t) => smooth(split + 0.02, split + 0.08, t) * (1 - smooth(0.96, 0.995, t)),
    flow: () => [0, -0.2],
  });
  // Darker toward the brows: bands that follow the brows' line, each shallower and darker; lighter between the brows.
  for (const side of [-1, 1]) {
    const line = (side < 0 ? left : right).filter(([u, v]) => visible(u, v));
    if (line.length < 3) continue;
    const outer: [number, number] = [side * 34, LAT.brow + 5];
    const ends = [[side * 0.01, bridgeV] as [number, number], ...line, outer].filter(([u, v]) => visible(u, v));
    for (const [rise, color, alpha] of [
      [30, K.fur.deep, 0.16],
      [25, K.fur.deep, 0.22],
      [20, K.fur.deep, 0.28],
      [15, K.fur.fringe, 0.32],
      [11, K.fur.fringe, 0.38],
      [7, K.fur.fringe, 0.45],
      [3.5, K.fur.fringe, 0.55],
    ] as const) {
      const band = proj(ends).concat(proj(ends.slice().reverse().map(([u, v]): [number, number] => [u * (1 + rise / 120), v - rise])));
      s += `<path d="${spline(band)}" fill="${color}" opacity="${alpha}"/>`;
    }
  }
  // Its hair: fine dark strands along the lower edge, growing up and out (the coat's lie on the forehead), and longer
  // lighter ones higher up that carry it into the crown.
  let dark = '';
  let light = '';
  let n = 0;
  for (let i = 0; i < lower.length - 1; i++) {
    const [u0, v0] = lower[i]!;
    const [u1, v1] = lower[i + 1]!;
    for (let k = 0; k < 3; k++) {
      n++;
      const t = (k + rnd(n, 'bf0')) / 3;
      const u = lerp(u0, u1, t);
      const v = lerp(v0, v1, t) - 0.6;
      const out = Math.sign(u) * (0.35 + 0.4 * smooth(4, 30, Math.abs(u)));
      const a = on(u, v);
      const b = on(u + out * 10 + sway[0] * 0.03, v - 7 - 3 * rnd(n, 'bf1'));
      if (a[2] < 4) continue;
      dark += strandD([a[0], a[1]], [b[0], b[1]], 2.4, srnd(n, 'bf2') * 0.2);
      const c0 = on(u * 1.05, v - 9 - 4 * rnd(n, 'bf3'), 2);
      const c1 = on(u * 1.12 + out * 12, v - 22 - 6 * rnd(n, 'bf4'), 3);
      if (rnd(n, 'bf5') < 0.5) light += strandD([c0[0], c0[1]], [c1[0], c1[1]], 2.6, srnd(n, 'bf6') * 0.2);
    }
  }
  s += `<path d="${light}" fill="${K.fur.light}" opacity="0.18"/><path d="${dark}" fill="${K.fur.fringe}" opacity="0.75"/>`;
  // Its edge is soft on the skin: a faint shade along it.
  s += `<path d="${spline(lowerPts, false)}" fill="none" stroke="${K.fur.fringe}" stroke-width="5" stroke-linecap="round" opacity="0.25"/>`;
  return s;
}

/**
 * The open mouths, in head units: each shape's half-width as a share of the lips' span, and its height for an opening
 * `open` (the lip sync's 0.12 to 1): `h0 + h1 * open` up to 0.5, rising only gently past it (`h2`), so a wide-open
 * vowel never gapes. At the size the engine draws him (0.393 px a unit) every shape shows about 8.3 px at the smallest
 * opening, 16.4 px at 0.5 and 19.5 px wide open: big enough to read on a phone, small enough to stay a baby talking.
 * 'oo' is narrow and round, 'ee' wide, 'half' between, 'open' the deepest.
 */
const MOUTHS: Record<'half' | 'open' | 'oo' | 'ee', {w: number; h0: number; h1: number; h2: number}> = {
  open: {w: 0.56, h0: 14.6, h1: 54.4, h2: 16},
  half: {w: 0.52, h0: 14.8, h1: 54, h2: 14},
  oo: {w: 0.36, h0: 15, h1: 54, h2: 14},
  ee: {w: 0.62, h0: 14.8, h1: 54, h2: 14},
};

/** Whether a mouth is drawn open, and how tall its opening is in head units (0 when it is drawn closed). */
export function mouthOpening(mouth: {shape: MouthShape; open: number}): {w: number; h: number} {
  const open = clamp01(mouth.open);
  if (mouth.shape === 'closed' || mouth.shape === 'smile' || open < 0.08) return {w: 0, h: 0};
  const m = MOUTHS[mouth.shape];
  return {w: m.w, h: m.h0 + m.h1 * Math.min(open, 0.5) + m.h2 * Math.max(0, open - 0.5)};
}

/** The lips' half-spans either side of the mouth's middle, as the head turns, in head units. */
function lipSpan(rest: Projector): {c: V3; hwL: number; hwR: number} {
  const c = rest(0, LAT.mouth, relief(0, LAT.mouth));
  const v = LAT.mouth - 1.2;
  const cu = lonAt(v, 0.31);
  const cl = rest(-cu, v, relief(-cu, v));
  const cr = rest(cu, v, relief(cu, v));
  return {c, hwL: cl[2] > 0 ? Math.max(4, c[0] - cl[0]) : 4, hwR: cr[2] > 0 ? Math.max(4, cr[0] - c[0]) : 4};
}

/**
 * The open mouth as drawn for a head's turn and nod, in head units: its width and the height of the dark opening
 * between the lips (both 0 when it is drawn closed). The design's `mouthOf` is this times the doctor's scale.
 */
export function mouthSize(turn: number, nod: number, mouth: {shape: MouthShape; open: number}): {w: number; h: number} {
  const opening = mouthOpening(mouth);
  if (opening.h === 0) return {w: 0, h: 0};
  const {hwL, hwR} = lipSpan(headProjector(clamp(turn, -1, 1), nod, 0));
  return {w: 2 * (hwL + hwR) * opening.w, h: opening.h};
}

/**
 * How far the jaw drops for a mouth outline `h` units tall: the lower lip goes down with the opening and the chin
 * with the lower lip, keeping its distance below it, while the upper lip rises a little toward the nose (`lipRise`).
 * The projector carries the chin, the lower cheeks and the fur under the chin down by this much (`headProjector`'s `jaw`).
 */
const jawOf = (h: number): number => Math.max(0, 0.85 * (h - lipRise(h)) - 10);
/** How far the upper lip rises for a mouth outline `h` units tall. */
const lipRise = (h: number): number => 0.12 * Math.max(0, h - 18);

/**
 * The mouth, by shape and opening (the lip sync's), the corners set by the face. Small and thin-lipped, low on the
 * muzzle. Never teeth: for a macaque a bared-teeth grin is fear. The lips are placed from the mouth's line where it
 * sits when the jaw is shut (`rest`, the head's projector without the jaw); the face round them is drawn with the jaw
 * dropped (`jawOf`).
 */
function headMouth(rest: Projector, ex: Face, mouth: {shape: MouthShape; open: number}): string {
  const K = tones();
  const {c, hwL, hwR} = lipSpan(rest);
  if (c[2] < 4) return '';
  const shape = mouth.shape;
  const smile = ex.smile;
  const cx = c[0];
  const cy = c[1];
  const span = hwL + hwR;
  const line = mixCol(K.skin.lip, K.skin.mouth, 0.35);
  let s = '';
  // The corners rise in a smile and fall in worry, far enough to read on a phone.
  const up = smile * (smile < 0 ? 12 : 8);
  const lipLine = (y0: number, curve: number): string =>
    `M${fx(cx - hwL)},${fx(y0 - up)} Q${fx(cx - hwL * 0.45)},${fx(y0 + curve)} ${fx(cx)},${fx(y0 + curve * 0.9)} Q${fx(cx + hwR * 0.45)},${fx(y0 + curve)} ${fx(cx + hwR)},${fx(y0 - up)}`;
  const opening = mouthOpening(mouth);
  if (opening.h === 0) {
    s += `<path d="${lipLine(cy, 2 + Math.max(0, smile) * 4)}" fill="none" stroke="${line}" stroke-width="3.4" stroke-linecap="round"/>`;
    // The lower lip's soft light under the line.
    s += `<path d="M${fx(cx - hwL * 0.55)},${fx(cy + 7)} Q${fx(cx)},${fx(cy + 10.5)} ${fx(cx + hwR * 0.55)},${fx(cy + 7)}" fill="none" stroke="${K.skin.faceLight}" stroke-width="2.6" stroke-linecap="round" opacity="0.6"/>`;
    if (smile > 0.3) {
      const a = fx(Math.min(0.6, 0.25 + 0.35 * smile));
      s += `<path d="M${fx(cx - hwL - 3)},${fx(cy - up - 3)} q-2.5,3.5 0,7" fill="none" stroke="${K.skin.crease}" stroke-width="2" stroke-linecap="round" opacity="${a}"/>`;
      s += `<path d="M${fx(cx + hwR + 3)},${fx(cy - up - 3)} q2.5,3.5 0,7" fill="none" stroke="${K.skin.crease}" stroke-width="2" stroke-linecap="round" opacity="${a}"/>`;
    }
    return s;
  }
  // An open mouth: dark inside, the tongue low, thin lips round the edge. The lower lip and the chin drop with the
  // jaw. The outline is drawn a lip's width taller than the opening it shows (`MOUTH_LIP`).
  const w = span * opening.w;
  const hD = opening.h + MOUTH_LIP;
  const mx = cx + (hwR - hwL) * 0.25;
  const top = cy - 3 - lipRise(hD) - (shape === 'oo' ? 2 : 0);
  const bot = top + hD;
  const lift = smile * 3;
  // An 'oo' is a round o, its corners halfway down; the others are wider at the top, the jaw hanging below.
  const cornerY = top + hD * (shape === 'oo' ? 0.5 : 0.34) - lift;
  const tl: V = [mx - w, cornerY];
  const tr: V = [mx + w, cornerY];
  const arch = shape === 'oo' ? 0.55 : 0.15;
  const c1: V = [mx - w * 0.8, lerp(top - 1, cornerY, 0.1) - arch * (cornerY - top) * 0.6];
  const c2: V = [mx - w * 0.4, top - 1.5];
  const c3: V = [mx + w * 0.4, top - 1.5];
  const c4: V = [mx + w * 0.8, lerp(top - 1, cornerY, 0.1) - arch * (cornerY - top) * 0.6];
  const d =
    `M${P(tl)}` +
    `C${P([tl[0], c1[1]])} ${P(c2)} ${fx(mx)},${fx(top)}` +
    `C${P(c3)} ${P([tr[0], c4[1]])} ${P(tr)}` +
    `C${fx(mx + w)},${fx(bot)} ${fx(mx + w * 0.45)},${fx(bot + 1)} ${fx(mx)},${fx(bot + 1)}` +
    `C${fx(mx - w * 0.45)},${fx(bot + 1)} ${fx(mx - w)},${fx(bot)} ${P(tl)}Z`;
  const upper = asFx(bezierPts(tl, [tl[0], c1[1]], c2, [mx, top], 10).concat(bezierPts([mx, top], c3, [tr[0], c4[1]], tr, 10).slice(1)));
  const lower = asFx(bezierPts(tr, [mx + w, bot], [mx + w * 0.45, bot + 1], [mx, bot + 1], 10).concat(bezierPts([mx, bot + 1], [mx - w * 0.45, bot + 1], [mx - w, bot], tl, 10).slice(1)));
  s += `<path d="${d}" fill="${K.skin.mouth}"/>`;
  const tongue = bandClip(ellipsePts(mx, bot + 1 - hD * 0.1, w * 0.62, hD * 0.27 + 1, 24), upper, lower);
  if (tongue) s += `<path d="${tongue}" fill="${K.skin.tongue}" opacity="0.9"/>`;
  const roof = bandClip(ellipsePts(mx, top - 1, w * 1.1, hD * 0.2 + 1, 24), upper, lower);
  if (roof) s += `<path d="${roof}" fill="${K.light.shade}" opacity="0.4"/>`;
  s += `<path d="${d}" fill="none" stroke="${K.skin.lip}" stroke-width="${shape === 'oo' ? 4.2 : 3.4}" stroke-linejoin="round"/>`;
  s += `<path d="M${fx(mx - w * 0.5)},${fx(bot + 4.5)} Q${fx(mx)},${fx(bot + 7.5)} ${fx(mx + w * 0.5)},${fx(bot + 4.5)}" fill="none" stroke="${K.skin.faceLight}" stroke-width="2.4" stroke-linecap="round" opacity="0.6"/>`;
  return s;
}

/** How much taller an open mouth's outline is drawn than the dark opening it shows: the lips' stroke over its edge. */
const MOUTH_LIP = 2.5;

/**
 * The nose: a long, narrow bridge from between the eyes, the brightest skin of the face, widening into a small rounded
 * pad, pinker, well below the eyes, with two narrow nostrils close together under it, slanting in toward each other.
 */
function headNose(pr: Projector, within: readonly V[]): string {
  const K = tones();
  const c = pr(0, LAT.pad, relief(0, LAT.pad));
  if (c[2] < 2) return '';
  let s = '';
  // The bridge, from between the eyes down to the pad: lit along its ridge.
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const v = lerp(HEAD.EYE_V + 3, LAT.pad - 3, i / steps);
    const p = pr(0, v, relief(0, v));
    const w = lerp(6.5, 10, i / steps);
    s += glow([p[0] - 1.5, p[1]], w, 11, K.skin.noseLight, 0.32, 0, within);
  }
  // The pad: pinker, lit on top, its sides shaded.
  s += glow([c[0], c[1] + 1], 19, 12, K.skin.nose, 0.9, 0, within, 8);
  s += glow([c[0] - 2, c[1] - 5], 10, 6, K.skin.noseLight, 0.85, 0, within);
  for (let side = -1; side <= 1; side += 2) {
    const a = pr(side * 5.4, LAT.nostril - 1.5, relief(side * 5.4, LAT.nostril - 1.5));
    const b = pr(side * 2.7, LAT.nostril + 0.9, relief(side * 2.7, LAT.nostril + 0.9));
    if (a[2] < 2 || b[2] < 2) continue;
    s += `<path d="M${P(a)} Q${fx((a[0] + b[0]) / 2 + side * 0.8)},${fx((a[1] + b[1]) / 2 + 0.6)} ${P(b)}" fill="none" stroke="${K.skin.nostril}" stroke-width="3.6" stroke-linecap="round"/>`;
  }
  return s;
}

/** Loose wisps of baby fur standing out of the head's outline, lit, stirring a little with the frame and the sway. */
function headWisps(contour: readonly V[], seed: string, sway: V, frame: number): string {
  const K = tones();
  const n = contour.length;
  let lit = '';
  let dark = '';
  const centre: V = [0, -HEAD.HC];
  for (let i = 0; i < 34; i++) {
    // Mostly over the crown and the upper sides, where the light catches them, and down the cheeks.
    const t = 0.42 + 1.16 * ((i + 0.5 * rnd(i, `${seed}a`)) / 34);
    const idx = Math.floor((((t % 1) + 1) % 1) * n) % n;
    const p = contour[idx]!;
    const dir0 = unit(sub(p, centre));
    const stir = 5 * Math.sin((2 * Math.PI * frame) / (40 + 17 * rnd(i, `${seed}p`)) + 6.28 * rnd(i, `${seed}q`));
    const dir = rot(dir0, srnd(i, `${seed}d`) * 26 + stir + sway[0] * 0.4);
    const root = sub(p, mul(dir, 6));
    // A wisp stops short of the head's reach.
    const room = HEAD_REACH - 2 - len(sub(root, centre));
    const L = Math.min(room, 16 + 18 * rnd(i, `${seed}l`));
    if (L < 6) continue;
    const d = strandD(root, add(root, mul(dir, L)), 1.4 + 0.7 * rnd(i, `${seed}w`), srnd(i, `${seed}b`) * 0.28);
    if (rnd(i, `${seed}c`) < 0.72) lit += d;
    else dark += d;
  }
  return `<path d="${dark}" fill="${K.fur.mid}" opacity="0.7"/><path d="${lit}" fill="${K.fur.tip}" opacity="0.75"/>`;
}

// ------------------------------------------------------------------------------------------------ the head

/**
 * The doctor's head, in head-local coordinates, in two layers: the back (the ears, half hidden, the furry head, the
 * crown and its loose wisps) and the front (the dark fur round the face, the bare face and its features, the fringe
 * over the brows, an ear turned to us). A hand raised beside his head goes between them: over the fur at the side of
 * his head, never over his face.
 */
export function drawHead(h: HeadPose): {back: string; front: string} {
  const K = tones();
  const ex = h.face;
  const mouth = h.mouth;
  const opening = mouthOpening(mouth);
  const jaw = opening.h > 0 ? jawOf(opening.h + MOUTH_LIP) : 0;
  const pr = headProjector(clamp(h.turn, -1, 1), h.nod, jaw);
  const rest = jaw > 0 ? headProjector(clamp(h.turn, -1, 1), h.nod, 0) : pr;
  const sway = h.sway;
  const seed = 'dr-head';
  const R = HEAD.R;
  const lod = h.lod;
  let back = '';

  // Ears: half hidden in the fur. One that stands out at the side goes behind the fur; one turned to us goes over it.
  const earL = headEar(pr, -1, ex);
  const earR = headEar(pr, 1, ex);
  const front = [earL, earR].filter((e) => e.svg && e.z > 0.32 * R);
  const behind = [earL, earR].filter((e) => e.svg && e.z <= 0.32 * R);
  for (const e of behind) back += e.svg;

  // The furry head: a soft ball of long fur round the skull (none on the face), drawn out below into the jowls, its
  // fine strands lighter at the tips where the light catches them. The crown and the back of the head a little
  // darker, the cheeks lighter, the shade under the jaw.
  const sil = headSilhouette(pr);
  const contour: V[] = sil
    .filter((_, i) => i % 2 === 0)
    .map((p): V => {
      const q = pr(p.u, p.v, 0, R + p.depth * 0.55);
      return [q[0], q[1]];
    });
  const outline = hull(contour);
  const depthAt = (t: number): number => sil[Math.round(t * sil.length) % sil.length]!.depth;
  const fc = pr(0, 20, 0);
  const crown = pr(0, -62, 0, R);
  const jowl = stretchY(R * 0.82);
  const shading =
    glow([crown[0] * 0.8, -HEAD.HC - R * 0.6], R * 1.05, R * 0.6, K.fur.deep, 0.26, 0, outline, 10) +
    glow([fc[0] - R * 0.7, -HEAD.HC + R * 0.42], R * 0.52, R * 0.72, K.fur.light, 0.42, 0, outline, 10) +
    glow([fc[0] + R * 0.7, -HEAD.HC + R * 0.42], R * 0.52, R * 0.72, K.fur.light, 0.36, 0, outline, 10) +
    glow([-R * 0.55, -HEAD.HC - R * 0.55], R * 0.85, R * 0.6, K.fur.tip, 0.26, -25, outline, 10) +
    glow([R * 0.7, -HEAD.HC + R * 0.5], R * 0.95, R * 0.8, K.light.shade, 0.18, -25, outline, 10) +
    glow([fc[0], -HEAD.HC + jowl], R * 0.75, R * 0.32, K.fur.deep, 0.4, 0, outline, 8) +
    headTexture(pr, seed, sway, contour);
  back += furShape(contour, {
    seed: `${seed}c`,
    fill: K.fur.mid,
    strandFill: mixCol(K.fur.mid, K.fur.light, 0.3),
    deep: mixCol(K.fur.mid, K.fur.deep, 0.35),
    tip: K.fur.tip,
    gap: 5.2,
    len: HEAD.FUR * 0.9,
    width: 2.5,
    spread: 18,
    bend: 0.26,
    clump: 3,
    vary: 0.45,
    curl: 0,
    lod,
    lenAt: (t) => clamp01(depthAt(t) / HEAD.FUR - 0.05) * (0.85 + 0.3 * clamp01(depthAt(t) / HEAD.FUR - 1)),
    flow: () => [sway[0] * 0.012, 0.42 + sway[1] * 0.012],
    litAlpha: 0.72,
    shading,
  });
  back += drawCrown(pr, h, sway);
  back += headWisps(contour, `${seed}w`, sway, h.frame);

  // The dark fur round the face; then the bare face over it, modelled from its edge in (each step the face's own
  // outline drawn in a little, so the modelling never leaves the skin) and with soft spots of colour inside it.
  let s = faceFrame(pr, `${seed}r`, sway, outline);
  const faceOutlinePts = faceOutline(pr);
  const faceD = spline(faceOutlinePts);
  const faceHull = hull(faceOutlinePts);
  s += `<path d="${faceD}" fill="${K.skin.faceEdge}"/>`;
  for (const [d, color, alpha] of [
    [3.5, mixCol(K.skin.faceEdge, K.skin.face, 0.5), 1],
    [7.5, K.skin.face, 1],
    [13, mixCol(K.skin.face, K.skin.faceLight, 0.35), 0.8],
  ] as const) {
    const inset = faceInset(pr, d);
    if (inset.length > 5) s += `<path d="${spline(inset)}" fill="${color}" opacity="${alpha}"/>`;
  }
  const at = (u: number, v: number): V => {
    const p = pr(u, v, relief(u, v));
    return [p[0], p[1]];
  };
  // A soft spot on the skin that would reach past the face's outline (a face turned far) is cut to it.
  const onSkin = (c: V, rx: number, ry: number, color: string, alpha: number): string => {
    const edge: V[] = [[c[0] - rx, c[1]], [c[0] + rx, c[1]], [c[0], c[1] - ry], [c[0], c[1] + ry]];
    return glow(c, rx, ry, color, alpha, 0, edge.every((q) => insidePoly(q, faceOutlinePts)) ? null : faceHull);
  };
  // The light: down the bridge to the nose, across the brow ridge, on the upper cheeks under the eyes (more on the
  // side toward the light); the muzzle pinker round the nose, the long upper lip and the mouth; the chin.
  s += onSkin(at(0, lerp(HEAD.EYE_V, LAT.pad, 0.45)), 12, 46, K.skin.faceLight, 0.55);
  for (const sd of [-1, 1]) {
    const ck = pr(sd * 15, LAT.bridge - 2, relief(sd * 15, LAT.bridge - 2));
    if (ck[2] > 12) s += onSkin([ck[0], ck[1]], 16 * Math.max(0.4, ck[2] / R), 11, K.skin.faceLight, sd < 0 ? 0.55 : 0.32);
  }
  s += onSkin(at(0, LAT.lip - 1), 24, 26, K.skin.muzzle, 0.6);
  s += onSkin(at(-4, LAT.lip - 3), 12, 8, K.skin.faceLight, 0.35);
  s += onSkin(at(0, LAT.chin), 18, 12, K.skin.muzzle, 0.3);
  // The cheeks: a light blush low on the cheeks beside the nose, well below the eyes, a little warmer as he smiles.
  for (const sd of [-1, 1]) {
    const ck = pr(sd * CHEEK.u, CHEEK.v, relief(sd * CHEEK.u, CHEEK.v));
    if (ck[2] > 10) s += onSkin([ck[0], ck[1]], CHEEK.rx * Math.max(0.3, ck[2] / R), CHEEK.ry, K.skin.blush, CHEEK.alpha + CHEEK.smile * ex.blush);
  }
  // Under the chin, a soft shade.
  s += onSkin(at(0, V_BOTTOM - 3), 20, 7, K.skin.crease, 0.3);
  // The skin's very edge, a fine darker line where it meets the fur.
  s += `<path d="${faceD}" fill="none" stroke="${mixCol(K.skin.faceEdge, K.fur.fringe, 0.5)}" stroke-width="2" stroke-opacity="0.45" stroke-linejoin="round"/>`;

  // Features.
  s += headEye(pr, -1, ex, h.look, h.lid);
  s += headEye(pr, 1, ex, h.look, h.lid);
  s += headNose(pr, faceHull);
  // The soft folds from beside the nose down toward the mouth's corners.
  for (const sd of [-1, 1]) {
    const a = pr(sd * 9, LAT.pad + 1, relief(sd * 9, LAT.pad + 1));
    const b = pr(sd * lonAt(LAT.mouth, 0.4), LAT.mouth + 1, relief(sd * lonAt(LAT.mouth, 0.4), LAT.mouth + 1));
    if (a[2] > 8 && b[2] > 8) s += `<path d="M${P(a)} Q${fx(lerp(a[0], b[0], 0.5) + sd * 3)},${fx(lerp(a[1], b[1], 0.5))} ${P(b)}" fill="none" stroke="${K.skin.crease}" stroke-width="1.4" stroke-linecap="round" opacity="${fx(0.22 + 0.25 * clamp01(ex.smile))}"/>`;
  }
  s += headMouth(rest, ex, mouth);
  const chin = pr(0, LAT.chinCrease, relief(0, LAT.chinCrease));
  if (chin[2] > 6) s += `<path d="M${fx(chin[0] - 8)},${fx(chin[1])} Q${fx(chin[0])},${fx(chin[1] + 3.5)} ${fx(chin[0] + 8)},${fx(chin[1])}" fill="none" stroke="${K.skin.crease}" stroke-width="1.3" stroke-linecap="round" opacity="0.35"/>`;
  // The fringe over the brows, and a knit's small creases between them.
  s += browFringe(pr, ex, sway);
  const ridge = pr(0, LAT.brow + 3, relief(0, LAT.brow + 3));
  s += onSkin([ridge[0] - 4, ridge[1]], 30, 6, K.skin.faceLight, 0.35);
  if (ex.knit > 0.05) {
    const m = pr(0, LAT.brow, relief(0, LAT.brow));
    s += `<path d="M${fx(m[0] - 3)},${fx(m[1] - 5)} q1.5,5 0,10 M${fx(m[0] + 3)},${fx(m[1] - 5)} q-1.5,5 0,10" fill="none" stroke="${K.skin.crease}" stroke-width="1.5" stroke-linecap="round" opacity="${fx(Math.min(0.6, 0.55 * ex.knit))}"/>`;
  }

  // An ear turned to us, over the side fur, its root and lower half under a collar of fur.
  for (const e of front) {
    s += e.svg;
    const sideX = e.at[0] < pr(0, 0)[0] ? 1 : -1;
    let collar = '';
    for (let i = 0; i < 6; i++) {
      const b: V = [e.at[0] + sideX * (12 + 4 * rnd(i, 'col')), e.at[1] + lerp(-12, 22, i / 5)];
      collar += lock(b, [-sideX * 0.35 + sideX * 0.6, 1], 20, 3, 2.6, `col${i}`, 26, 0.1);
    }
    s += `<path d="${collar}" fill="${K.fur.mid}" opacity="0.95"/>`;
  }
  return {back, front: s};
}

/** The crown: soft, unruly baby fur standing up a little (never a crest), its tips lit. */
function drawCrown(pr: Projector, h: HeadPose, sway: V): string {
  const K = tones();
  const R = HEAD.R;
  const t = h.tufts;
  // [u, v, length, angle, curl]
  const specs: Array<[number, number, number, number, number]> = [
    [-20, -62, 26, -34, 0.2],
    [-6, -72, 30, -12, 0.16],
    [8, -70, 28, 14, -0.18],
    [21, -60, 24, 36, -0.2],
    [-32, -50, 20, -52, 0.16],
    [32, -48, 20, 52, -0.16],
  ];
  let backD = '';
  let foreD = '';
  let tipD = '';
  const centre: V = [0, -HEAD.HC];
  specs.forEach(([u, v, l, a, c], i) => {
    const b = pr(u, v, 0, R + HEAD.FUR * 0.45);
    if (b[2] < -50) return;
    const ang = a + (t[i % t.length] ?? 0);
    const dir: V = unit([Math.sin(ang * RAD) + sway[0] * 0.01, -Math.cos(ang * RAD) + sway[1] * 0.006]);
    // Kept inside the head's reach.
    const room = HEAD_REACH - 4 - len(sub([b[0], b[1]], centre));
    const L = Math.max(4, Math.min(l, room / 1.15));
    const d = lock([b[0], b[1]], dir, L, 9, 2.8, `crown${i}`, 46, c);
    if (i % 2) backD += d;
    else foreD += d;
    tipD += lock(add([b[0], b[1]], mul(dir, L * 0.25)), dir, L * 0.72, 4, 1.9, `crownt${i}`, 22, c);
  });
  let s = `<path d="${backD}" fill="${mixCol(K.fur.mid, K.fur.deep, 0.5)}"/>`;
  s += `<path d="${foreD}" fill="${K.fur.mid}"/><path d="${tipD}" fill="${K.fur.tip}" opacity="0.6"/>`;
  return s;
}

/**
 * The numbers a face is made of, so that faces blend: brow lift (the fringe's edge lifts about 8 degrees at 1), knit
 * (the inner ends drawn together and down), worry (the inner ends up), the upper lid's opening (1 round and open, more
 * is wide; always an arch), the lower lid (0 round, rising into a gentle smiling arc; held well short of closing), the
 * mouth's corners, pupil size, ears back, the cheeks' blush, and how much higher one brow is than the other (a curious
 * look).
 */
export type Face = {brow: number; knit: number; worry: number; top: number; bottom: number; smile: number; pupil: number; ears: number; blush: number; asym: number};

export type HeadPose = {
  /** -1..1, a quarter turn each way (+ faces screen-right). */
  turn: number;
  /** Degrees, + looks up (the model's own sense). */
  nod: number;
  look: {x: number; y: number};
  /** A blink: 0 open, 1 shut. */
  lid: number;
  face: Face;
  mouth: {shape: MouthShape; open: number};
  /** The crown's locks, their swing in degrees; the fur tips' sway. */
  tufts: number[];
  sway: V;
  /** The video frame: the loose wisps of baby fur stir with it, a pure function of it. */
  frame: number;
  lod: number;
};

/** The face's middle (its height in head-local units) and how far round it the face reaches, brows to chin: doctor.ts keeps a raised hand off it. */
export const FACE_SPAN = {y: -HEAD.HC + EYE_Y + 0.85 * E, r: 1.55 * E} as const;
