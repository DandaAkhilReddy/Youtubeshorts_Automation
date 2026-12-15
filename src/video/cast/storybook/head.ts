/**
 * The doctor's head: a baby Japanese macaque's, in his winter coat. A small 3D model (a sphere for the skull, a patch
 * of bare skin with relief for the face, a shell of fur round it) that a turn and a nod rotate, every feature projected
 * from it. The bare pink face sits low in a round, wispy head, framed by a fringe of dark fur that circles it (darkest
 * at the temples and the hairline), with lighter grey-brown fur beyond; big, close-set, warm brown eyes; a small pink
 * nose with two slits, a pinker muzzle and a long upper lip; small pink ears half hidden in the fur. The eyes, brows,
 * lids and mouth act from the face's numbers; the mouth takes the lip sync's shape and opening.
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
  clipConvex,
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
  perp,
  polyD,
  rings,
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

export const HEAD = {R: 126, HC: 150, FUR: 27, EYE_U: 18.5, EYE_V: 3, EYE_R: 22.5} as const;
/**
 * The cheeks' blush: where it sits on the head (longitude and latitude, degrees), its radii (units) and its opacity
 * at rest and added at a full smile. Low on the cheek apples beside the mouth, its top edge well below the eyes.
 */
export const CHEEK = {u: 30, v: 31, rx: 19, ry: 12, alpha: 0.1, smile: 0.22} as const;
/** The farthest any of the head's ink reaches from the skull's centre, fur and wisps included (pose.ts reads it). */
export const HEAD_REACH = 174;

/**
 * The numbers a face is made of, so that faces blend: brow lift (the soft fur brow lifts about 18 units at 1), knit
 * (the inner ends drawn together and down), worry (the inner ends up), the upper lid's opening (1 round and open, more
 * is wide; always an arch), the lower lid (0 round, rising into a smiling arc; held well short of closing), the mouth's
 * corners, pupil size, ears back, the cheeks' blush, and how much higher one brow is than the other (a curious look).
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

/** Extra depth of the face's relief at (u, v) in degrees: eyes set in under the brow, a short muzzle, a small nose. */
export function relief(u: number, v: number): number {
  const au = Math.abs(u);
  return (
    4 +
    27 * gauss(u / 22, (v - 30) / 13.5) +
    7 * gauss(u / 7, (v - 9) / 9) +
    8 * gauss(u / 8, (v - 20) / 4.5) +
    5 * gauss(u / 16, (v - 28.5) / 4) +
    -4 * gauss(u / 17, (v - 34.5) / 2.2) +
    4 * gauss(u / 12, (v - 38.5) / 3) +
    8 * gauss(u / 12, (v - 47) / 5.5) +
    10 * gauss((au - 18) / 15, (v + 12) / 6.5) +
    -13 * gauss((au - 18.5) / 10, (v - 3) / 10) +
    4 * gauss((au - 33) / 9, (v - 14) / 9)
  );
}

/**
 * Half-width (degrees of longitude) of the bare face at latitude v; 0 outside it. An upside-down pear: broad across the
 * brow and the eyes, narrowing to a small muzzle and chin, the hairline low over a big furry forehead.
 */
export function faceHalf(v: number): number {
  if (v < -25 || v > 58) return 0;
  const top = 41 * Math.sqrt(clamp01((v + 25) / 21));
  let side: number;
  if (v < 10) side = 41;
  else if (v < 42) side = lerp(41, 27, (v - 10) / 32);
  else side = 27 * Math.sqrt(clamp01((58 - v) / 16));
  return Math.min(top, side);
}
/** The face's edge pushed out by `e` degrees all round (the fringe's rings), as a half-width at latitude v. */
function faceHalfOut(v: number, e: number): number {
  if (e <= 0) return faceHalf(v);
  let best = 0;
  for (let k = -8; k <= 8; k++) {
    const dv = (e * k) / 8;
    const hw = faceHalf(v + dv);
    if (hw > 0) best = Math.max(best, hw + Math.sqrt(Math.max(0, e * e - dv * dv)));
  }
  return best;
}
const faceMask = (u: number, v: number): number => smooth(-5, 5, faceHalf(v) - Math.abs(u)) * smooth(-28, -22, v) * (1 - smooth(55, 61, v));
/** How thick the fur grows at (u, v): the cheeks and the jowls fuller, the crown a little. */
const furDepth = (u: number, v: number): number => {
  const au = Math.abs(u);
  return 1 + 0.75 * gauss((au - 72) / 24, (v - 26) / 22) + 0.3 * gauss(u / 50, (v - 74) / 16) + 0.12 * smooth(-35, -75, v);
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
    let Y = r * Math.sin(Vv);
    const Z = r * Math.cos(Vv) * Math.cos(U) + extra;
    if (jaw && v > 28) Y += jaw * smooth(28, 42, v) * (1 - smooth(70, 100, Math.abs(u)));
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

/**
 * The visible outline of the bare face, or of the face pushed out by `e` degrees (the rings of the fringe round it):
 * for each latitude, its leftmost and rightmost visible points. `lift` raises it off the skull (units).
 */
function faceOutline(pr: Projector, e = 0, lift = 0): V[] {
  const right: V3[] = [];
  const left: V3[] = [];
  const thd = pr.th * DEG;
  const rows = 44;
  const v0 = -25 - e;
  const v1 = 58 + e;
  for (let k = 0; k <= rows; k++) {
    const v = lerp(v0, v1, k / rows);
    const hw = Math.max(0.01, faceHalfOut(v, e));
    const us: number[] = [];
    for (let i = 0; i <= 16; i++) us.push(-hw + (2 * hw * i) / 16);
    for (const lu of [90 - thd, -90 - thd]) if (lu > -hw && lu < hw) us.push(lu);
    let lo: V3 | null = null;
    let hi: V3 | null = null;
    for (const u of us) {
      const inFace = faceHalf(v) > Math.abs(u);
      const p = pr(u, v, inFace ? relief(u, v) : relief(clamp(u, -faceHalf(v), faceHalf(v)), v) * 0.35, HEAD.R + lift);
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

/** The silhouette of the furry head, as a dense contour with its fur depth. */
function headSilhouette(pr: Projector, furScale = 1): Array<{a: number; u: number; v: number; depth: number}> {
  const out: Array<{a: number; u: number; v: number; depth: number}> = [];
  const N = 96;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const [u, v] = pr.limb(a);
    const depth = HEAD.FUR * furScale * furDepth(u, v) * (1 - faceMask(u, v));
    out.push({a, u, v, depth});
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ parts

/** An ear: small, pink and thin, set at eye level on the side of the skull, half hidden in the fur. */
function headEar(pr: Projector, side: number, ex: Face): {z: number; svg: string; at: V} {
  const K = tones();
  const u = side * 86;
  const v = 0;
  const root = pr(u, v, 0, HEAD.R * 0.97);
  const th = pr.th;
  const faceOn = Math.cos((u - side * 30) * RAD + th);
  const outX = Math.sin(u * RAD + th);
  if (faceOn < -0.05 && root[2] < 0) return {z: root[2], svg: '', at: [root[0], root[1]]};
  const k = 0.62;
  const w = 54 * k * clamp(0.4 + 0.6 * Math.max(Math.abs(outX) * 0.9, faceOn), 0.4, 1.05);
  const cx = root[0] + Math.sign(outX || side) * 13 * Math.abs(outX) - Math.sin(th) * 10;
  const flat = ex.ears;
  const cy = root[1] - 2 + flat * 4;
  const sx = (w / 54) * (side < 0 ? -1 : 1) * (outX < -0.05 && side > 0 ? -1 : 1);
  const r = (side < 0 ? 1 : -1) * flat * 14;
  // The ear, drawn facing +x: a rounded shell with a slight point at the upper back.
  const shell = spline([[-16, -30], [4, -36], [22, -30, 0.7], [27, -14], [25, 6], [16, 26], [2, 33], [-12, 26], [-18, 6]]);
  const inner = spline([[-8, -20], [6, -25], [17, -16], [17, 2], [9, 18], [-2, 22], [-8, 10]]);
  let s = `<g transform="translate(${fx(cx)} ${fx(cy)}) rotate(${fx(r)}) scale(${fx(sx)} ${fx(k)})">`;
  s += `<path d="${shell}" fill="${K.skin.ear}" stroke="${K.skin.crease}" stroke-width="2.4" stroke-linejoin="round"/>`;
  s += glow([5, -12], 20, 22, K.skin.faceLight, 0.7);
  s += `<path d="${inner}" fill="${K.skin.earIn}"/>`;
  s += glow([3, 2], 11, 15, mixCol(K.skin.earIn, K.skin.nostril, 0.35), 0.5);
  s += `<path d="M-6,-14 Q10,-22 14,-6 Q16,8 6,16" fill="none" stroke="${K.skin.crease}" stroke-width="2" stroke-linecap="round" opacity="0.7"/>`;
  s += `<path d="M18,-24 Q26,-12 23,4" fill="none" stroke="${K.skin.faceLight}" stroke-width="2.2" stroke-linecap="round" opacity="0.8"/>`;
  s += `</g>`;
  return {z: root[2], svg: s, at: [cx, cy]};
}

/**
 * The fringe's fur: dense dark strands growing out from under the edge of the bare face, out and back with the coat's
 * lie, longest at the temples and down the cheeks, shortest along the hairline; and longer, lighter ones over them
 * that carry the fringe into the head's fur. Drawn under the skin, so they start at its edge and never cross it.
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
    const t = pr(u + du * k + sway[0] * 0.05, v + dv * k, 0, HEAD.R + HEAD.FUR * 0.55);
    if (t[2] < 0) return;
    const d = strandD([b[0], b[1]], [t[0], t[1]], w * (0.8 + 0.4 * rnd(i, `${seed}2`)), srnd(i, `${seed}3`) * 0.18);
    if (rnd(i, `${seed}4`) < 0.62) dark += d;
    else deep += d;
  };
  // Down both sides: out from the face and back, and down along the jaw.
  for (let side = -1; side <= 1; side += 2) {
    for (let k = 0; k <= 46; k++) {
      const v = lerp(-20, 56, k / 46) + srnd(k + side * 100, seed) * 0.8;
      const hw = faceHalf(v);
      if (hw < 3) continue;
      const slope = faceHalf(v + 1) - faceHalf(v - 1);
      const n = unit([side * 2, -side * slope]);
      const down = smooth(20, 52, v);
      const du = side * Math.abs(n[0]) * (1 - 0.35 * down);
      const dv = n[1] * 0.4 - 0.25 * (1 - down) + 0.55 * down;
      const L = lerp(15, 9, smooth(30, 56, v)) * (1 + 0.3 * gauss(0, (v - 8) / 14));
      edge(side * hw, v, du, dv, L, 3.4);
    }
  }
  // Along the hairline's arch: up and out from a parting at the middle.
  for (let k = 0; k <= 24; k++) {
    const u = lerp(-38, 38, k / 24) + srnd(k, `${seed}h`) * 1.6;
    let v = -25;
    for (let vv = -25; vv < 10; vv += 0.5) {
      if (faceHalf(vv) >= Math.abs(u)) {
        v = vv;
        break;
      }
    }
    edge(u, v, (u / 41) * 0.6, -1, 5.5 + 4 * smooth(20, 38, Math.abs(u)), 2.6);
  }
  // Under the chin, down and a little out.
  for (let k = 0; k <= 12; k++) {
    const u = lerp(-24, 24, k / 12);
    edge(u, 56 - Math.abs(u) * 0.08, u / 50, 1, 9, 3.4);
  }
  return `<path d="${deep}" fill="${K.fur.deep}" opacity="0.85"/><path d="${dark}" fill="${K.fur.fringe}" opacity="0.92"/>`;
}

/** Locks of fur on the crown, temples and back of the head, following the coat's flow away from the face; kept inside the head's outline. */
function headTexture(pr: Projector, seed: string, sway: V, outline: readonly V[]): string {
  const K = tones();
  let dark = '';
  let light = '';
  let i = 0;
  for (let row = 0; row < 16; row++) {
    const v = lerp(-86, 70, row / 15);
    const count = Math.round(lerp(8, 26, Math.cos(v * RAD)));
    for (let c = 0; c < count; c++) {
      i++;
      const u = lerp(-165, 165, (c + 0.5) / count) + srnd(i, seed) * 10 + (row % 2) * 9;
      const vv = v + srnd(i, `${seed}1`) * 6;
      if (faceHalf(vv) + 16 > Math.abs(u) && vv > -36 && vv < 66) continue;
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
      const d = lock([b[0], b[1]], dir, L, 3, 1.7, `${seed}${i}`, 9, srnd(i, `${seed}5`) * 0.2);
      if (rnd(i, `${seed}6`) < 0.55) dark += d;
      else light += d;
    }
  }
  return `<path d="${dark}" fill="${K.fur.deep}" opacity="0.46"/><path d="${light}" fill="${K.fur.tip}" opacity="0.42"/>`;
}

/**
 * The fur round the face. Outside, the cheeks' fuller fur in the coat's lighter grey-brown, fading into the head's;
 * then the fringe of dark fur that circles the bare face (rings of it, darkest against the skin), which the skin is
 * laid over.
 */
function faceFrame(pr: Projector, seed: string, sway: V, lod: number): string {
  const K = tones();
  let s = '';
  const R = HEAD.R;
  const fc = pr(0, 18, relief(0, 18));
  const centre: V = [fc[0], fc[1]];
  const build = (pts: Array<[number, number, number]>, key: string, color: string, alphas: readonly number[], inner: (t: number) => number): string => {
    const proj = pts.map(([u, v, k]) => pr(u, v, k < 0.05 ? relief(u, v) * 0.5 : 0, R + HEAD.FUR * k));
    const vis = proj.filter((p) => p[2] > 6).length / proj.length;
    if (vis < 0.35) return '';
    const c: V[] = proj.map((p) => [p[0] + sway[0] * 0.3, p[1] + sway[1] * 0.3]);
    let far = 1;
    for (const p of c) far = Math.max(far, len(sub(p, centre)));
    // The fuller fur's body: rings round the face, opaque near it and fading outward.
    let body = '';
    [0.95, 0.86, 0.76, 0.62].forEach((share, n) => {
      const cut = clipConvex(c, ellipsePts(centre[0], centre[1], far * share, far * share, 40));
      if (cut.length >= 3) body += `<path d="${polyD(cut)}" fill="${color}" opacity="${fx(alphas[n]!)}"/>`;
    });
    // Its edge: fine strands, and none where it has turned away.
    const strands = furShape(c, {
      seed: `${seed}${key}`,
      fill: 'none',
      deep: null,
      tip: K.fur.tip,
      gap: 4.8,
      len: 20,
      width: 3.2,
      clump: 2,
      spread: 14,
      bend: 0.16,
      vary: 0.3,
      per: 4,
      litAlpha: 0.3,
      strandFill: color,
      strandAlpha: 0.55,
      lod: Math.min(lod, 1.3),
      lenAt: (t) => {
        const q = proj[Math.floor(t * proj.length) % proj.length]!;
        return q[2] < 4 ? 0 : inner(t);
      },
      flow: () => [0, 0.35],
    });
    return body + strands;
  };
  for (let side = -1; side <= 1; side += 2) {
    const pts: Array<[number, number, number]> = [];
    for (let v = -4; v <= 50; v += 6) pts.push([side * (faceHalf(v) - 1), v, 0.02]);
    pts.push([side * 14, 57, 0.15]);
    pts.push([side * 30, 63, 0.55]);
    for (let v = 50; v >= -4; v -= 6) pts.push([side * (faceHalf(v) + 26 + 6 * Math.sin(v * 0.11)), v + 4, 0.65]);
    if (side < 0) pts.reverse();
    s += build(pts, side < 0 ? 'L' : 'R', K.fur.light, [0.25, 0.3, 0.4, 0.6], (t) => 0.5 + 0.6 * smooth(0.25, 0.5, t));
  }
  // Under the chin: darker fur, as the fringe runs on under the jaw.
  const chin: Array<[number, number, number]> = [];
  for (let u = -26; u <= 26; u += 6.5) chin.push([u, 53 + 4 * (1 - Math.abs(u) / 26), 0.05]);
  for (let u = 30; u >= -30; u -= 7.5) chin.push([u, 65 + 3 * (1 - Math.abs(u) / 30), 0.6]);
  s += build(chin, 'C', K.fur.deep, [0.3, 0.35, 0.45, 0.7], (t) => (t < 0.45 ? 0.35 : 0.9));
  // The fringe: soft rings of dark round the face, fading outward, and its strands over them; the skin is laid over
  // their inside.
  for (const [e, alpha] of [
    [16, 0.14],
    [11, 0.2],
    [7, 0.32],
    [3.5, 0.55],
  ] as const) {
    const ring = faceOutline(pr, e, 2);
    if (ring.length > 5) s += `<path d="${spline(ring)}" fill="${K.fur.fringe}" opacity="${alpha}"/>`;
  }
  s += fringeStrands(pr, `${seed}x`, sway);
  return s;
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
  // The lower lid: round at 0; rising, an upward arc (a smiling squint). The upper lid: always an arch; only a blink
  // lowers it past the middle.
  const b = clamp(ex.bottom, 0, 1.4);
  const sq = Math.pow(clamp01(b / 1.25), 1.3);
  const top = lerp(ex.top - 0.06 * sq, -0.62, blink);
  const bot = (1 - 1.95 * sq) * (1 - 0.1 * blink);
  const cx = c[0];
  const cy = c[1];
  const KK = 0.5523;
  const cornerY = cy + ry * (0.04 - 0.16 * sq);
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
  s += glow([cx, cy - ry * 0.1], rx * 1.55 + 4, ry * 1.45, K.skin.socket, 0.3);
  s += glow([cx, cy - ry * 0.75], rx * 1.35, ry * 0.7, K.skin.socket, 0.18);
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
    if (fibreClip) s += `<path d="${fibres}" fill="none" stroke="${K.eye.amber}" stroke-width="1.3" opacity="0.4"/>`;
    const pd = inside(ellipsePts(ix, iy, pupil * k, pupil, 24));
    if (pd) s += `<path d="${pd}" fill="${K.eye.pupil}"/>`;
    // The upper lid's shadow on the eye, deepest under the lid.
    const box: V[] = [
      [cx - rx - 2, cy - ry - 4],
      [cx + rx + 2, cy - ry - 4],
      [cx + rx + 2, cy + ry + 4],
      [cx - rx - 2, cy + ry + 4],
    ];
    const depth = cy + ry * 0.35 - tY;
    for (const [share, alpha] of [
      [1, 0.12],
      [0.62, 0.18],
      [0.32, 0.32],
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
    // The wet line of the lower lid.
    const wl = (y: number): number => cornerY + 0.86 * (y - cornerY);
    if (bY > tY + ry * 0.4) s += `<path d="M${fx(cx - rx * 0.8)},${fx(wl(cornerY + ry * 0.3 * bot))} Q${fx(cx)},${fx(bY + (bot > 0 ? -1 : 1))} ${fx(cx + rx * 0.8)},${fx(wl(cornerY + ry * 0.3 * bot))}" fill="none" stroke="${K.skin.faceLight}" stroke-width="1.8" opacity="0.45"/>`;
    // The upper lid's edge (an arch, never flat), and its fold above.
    s += `<path d="${upperD}" fill="none" stroke="${K.eye.lid}" stroke-width="3.8" stroke-linecap="round"/>`;
    s += `<path d="M${fx(cx - rx * 0.92)},${fx(tY + ry * 0.12)} Q${fx(cx)},${fx(tY - ry * 0.46)} ${fx(cx + rx * 0.92)},${fx(tY + ry * 0.12)}" fill="none" stroke="${K.eye.fold}" stroke-width="2" stroke-linecap="round" opacity="0.42"/>`;
    // The lower lid's edge; risen in a smile, the cheek bunches up under it in a soft crease.
    s += `<path d="M${fx(cx - rx * 0.86)},${fx(lerp(cornerY, bY, 0.55))} Q${fx(cx)},${fx(bY + 2.5)} ${fx(cx + rx * 0.86)},${fx(lerp(cornerY, bY, 0.55))}" fill="none" stroke="${K.eye.lid}" stroke-width="2" stroke-linecap="round" opacity="${fx(0.3 + 0.25 * sq)}"/>`;
    if (sq > 0.05) s += `<path d="M${fx(cx - rx * 0.95)},${fx(cornerY + ry * 0.42)} Q${fx(cx)},${fx(bY + ry * 0.5)} ${fx(cx + rx * 0.95)},${fx(cornerY + ry * 0.42)}" fill="none" stroke="${K.skin.crease}" stroke-width="2.4" stroke-linecap="round" opacity="${fx(0.5 * Math.min(1, sq * 1.6))}"/>`;
  } else {
    // Shut by a blink: the lid's soft downward curve, its lashes' line, the fold above.
    s += `<path d="M${fx(cx - rx)},${fx(cy + ry * 0.05)} Q${fx(cx)},${fx(cy + ry * 0.42)} ${fx(cx + rx)},${fx(cy + ry * 0.05)}" fill="none" stroke="${K.eye.lid}" stroke-width="4.6" stroke-linecap="round"/>`;
    s += `<path d="M${fx(cx - rx * 0.7)},${fx(cy - ry * 0.45)} Q${fx(cx)},${fx(cy - ry * 0.75)} ${fx(cx + rx * 0.7)},${fx(cy - ry * 0.45)}" fill="none" stroke="${K.eye.fold}" stroke-width="2" stroke-linecap="round" opacity="0.5"/>`;
  }
  // The crease under the eye: faint and neutral, a little way below it.
  s += `<path d="M${fx(cx - rx * 0.7)},${fx(cy + ry * 1.32)} Q${fx(cx)},${fx(cy + ry * 1.52)} ${fx(cx + rx * 0.65)},${fx(cy + ry * 1.3)}" fill="none" stroke="${K.skin.crease}" stroke-width="1.5" stroke-linecap="round" opacity="0.28"/>`;
  return s;
}
const lowerAt = (lower: readonly V[], x: number): number => {
  let best = lower[0]!;
  for (const p of lower) if (Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p;
  return best[1];
};

/**
 * A brow's line on the head, as (longitude, latitude) in degrees from its inner end to its outer end, for a face and a
 * side (-1 his right, on screen left; +1 the other). Fuller and with a wider range than the reference sheet's, so the
 * brows act at phone size. A curious look lifts the brow on the side he turns to and lowers the other a little. Worry
 * lifts the inner ends and drops the outer ones; a knit draws the inner ends in and lowers the whole brow a little,
 * level: a knit never makes a scowl.
 */
export function browLine(ex: Face, side: number, turn: number): V[] {
  const knit = ex.knit;
  const worry = ex.worry;
  const raise = ex.brow + ex.asym * (side * (turn >= 0 ? 1 : -1) > 0 ? 0.45 : -0.2);
  return [
    [side * (7.5 + 4.5 * knit), -12 - raise * 10.5 + knit * 3 - worry * 15],
    [side * 18.5, -16.5 - raise * 11.5 + knit * 2 - worry * 4],
    [side * 31, -11.5 - raise * 9 + knit * 3 + worry * 6.5],
  ];
}

/** The brows: a soft ridge of lit skin, and over it a short, soft fringe of dark fur that does most of the acting. */
function headBrows(pr: Projector, ex: Face): string {
  const K = tones();
  let s = '';
  let strands = '';
  let tips = '';
  for (let side = -1; side <= 1; side += 2) {
    const uv = browLine(ex, side, pr.turn);
    const q = uv.map(([u, v]) => pr(u, v, relief(u, v) + 2));
    if (q[0]![2] < 8 || q[1]![2] < 8) continue;
    const outerSeen = q[2]![2] > 4;
    const ctrl: V = [2 * q[1]![0] - (q[0]![0] + q[2]![0]) / 2, 2 * q[1]![1] - (q[0]![1] + q[2]![1]) / 2];
    const end = outerSeen ? q[2]! : q[1]!;
    const at = (t: number): V => {
      const a = (1 - t) * (1 - t);
      const b2 = 2 * t * (1 - t);
      const c2 = t * t;
      return [a * q[0]![0] + b2 * ctrl[0] + c2 * end[0], a * q[0]![1] + b2 * ctrl[1] + c2 * end[1]];
    };
    const N = 8;
    const top: V[] = [];
    const bot: V[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const p = at(t);
      const d = unit(sub(at(Math.min(1, t + 0.05)), at(Math.max(0, t - 0.05))));
      let n = perp(d);
      if (n[1] > 0) n = mul(n, -1);
      const th = lerp(19, 9, Math.pow(t, 1.1)) * (0.88 + 0.12 * Math.sin(Math.PI * t));
      top.push(add(p, mul(n, th * 0.55)));
      bot.push(add(p, mul(n, -th * 0.45)));
      if (i < N) {
        const dirH = unit(add(mul(d, 0.9), mul(n, 0.8)));
        const r0 = add(p, mul(n, -th * 0.35));
        strands += strandD(r0, add(r0, mul(dirH, 11 + 3 * rnd(i, `brow${side}`))), 3, srnd(i, `browc${side}`) * 0.18);
        if (i % 2 === 0) tips += strandD(add(p, mul(n, th * 0.1)), add(p, add(mul(dirH, 8), mul(n, th * 0.45))), 2, 0.1);
      }
    }
    s += glow([q[1]![0], q[1]![1] + 12], Math.abs(end[0] - q[0]![0]) * 0.75 + 4, 10, K.skin.faceLight, 0.6);
    s += `<path d="${spline(top.concat(bot.reverse()))}" fill="${K.fur.fringe}" opacity="0.5"/>`;
  }
  s += `<path d="${strands}" fill="${K.fur.fringe}" opacity="0.5"/><path d="${tips}" fill="${K.fur.light}" opacity="0.3"/>`;
  return s;
}

/**
 * The open mouths, in head units: each shape's half-width as a share of the lips' span, and its height for an opening
 * `open` (the lip sync's 0.12 to 1), `h0 + h1 * open`. At the size the engine draws him (284 px for 723 units, 0.393 px
 * a unit) every shape shows about 8.5 px at the smallest opening, 17 px at 0.5 and 29 px wide open: big enough to
 * read on a phone. 'oo' is narrow and round, 'ee' wide, 'half' between, 'open' the widest jaw.
 */
const MOUTHS: Record<'half' | 'open' | 'oo' | 'ee', {w: number; h0: number; h1: number}> = {
  open: {w: 0.42, h0: 15.3, h1: 58.6},
  half: {w: 0.36, h0: 15.8, h1: 56},
  oo: {w: 0.25, h0: 16.3, h1: 56},
  ee: {w: 0.48, h0: 15.8, h1: 56},
};

/** Whether a mouth is drawn open, and how tall its opening is in head units (0 when it is drawn closed). */
export function mouthOpening(mouth: {shape: MouthShape; open: number}): {w: number; h: number} {
  const open = clamp01(mouth.open);
  if (mouth.shape === 'closed' || mouth.shape === 'smile' || open < 0.08) return {w: 0, h: 0};
  const m = MOUTHS[mouth.shape];
  return {w: m.w, h: m.h0 + m.h1 * open};
}

/** The lips' half-spans either side of the mouth's middle, as the head turns, in head units. */
function lipSpan(rest: Projector): {c: V3; hwL: number; hwR: number} {
  const c = rest(0, 34.5, relief(0, 34.5));
  const cl = rest(-19, 33, relief(-19, 33));
  const cr = rest(19, 33, relief(19, 33));
  return {c, hwL: cl[2] > 0 ? c[0] - cl[0] : 4, hwR: cr[2] > 0 ? cr[0] - c[0] : 4};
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
const jawOf = (h: number): number => Math.max(0, h - lipRise(h) - 10);
/** How far the upper lip rises for a mouth outline `h` units tall. */
const lipRise = (h: number): number => 0.12 * Math.max(0, h - 18);

/**
 * The mouth, by shape and opening (the lip sync's), the corners set by the face. Never teeth: for a macaque a
 * bared-teeth grin is fear. The lips are placed from the mouth's line where it sits when the jaw is shut (`rest`, the
 * head's projector without the jaw); the face round them is drawn with the jaw dropped (`jawOf`).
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
  const line = mixCol(K.skin.lip, K.skin.mouth, 0.3);
  let s = '';
  // The corners rise in a smile and fall in worry, far enough to read on a phone.
  const up = smile * (smile < 0 ? 17 : 11);
  const lipLine = (y0: number, curve: number): string =>
    `M${fx(cx - hwL)},${fx(y0 - up)} Q${fx(cx - hwL * 0.45)},${fx(y0 + curve)} ${fx(cx)},${fx(y0 + curve * 0.9)} Q${fx(cx + hwR * 0.45)},${fx(y0 + curve)} ${fx(cx + hwR)},${fx(y0 - up)}`;
  // The long upper lip's soft shade (a big gap to the nose).
  s += glow([cx, cy - 10], span * 0.42, 7, K.skin.crease, 0.22);
  const opening = mouthOpening(mouth);
  if (opening.h === 0) {
    s += `<path d="${lipLine(cy, 3 + Math.max(0, smile) * 5.5)}" fill="none" stroke="${line}" stroke-width="4.2" stroke-linecap="round"/>`;
    s += `<path d="M${fx(cx - hwL * 0.5)},${fx(cy + 9)} Q${fx(cx)},${fx(cy + 13)} ${fx(cx + hwR * 0.5)},${fx(cy + 9)}" fill="none" stroke="${K.skin.faceLight}" stroke-width="3" stroke-linecap="round" opacity="0.7"/>`;
    if (smile > 0.3) {
      const a = fx(Math.min(0.75, 0.3 + 0.4 * smile));
      s += `<path d="M${fx(cx - hwL - 4)},${fx(cy - up - 4)} q-3,4 0,8" fill="none" stroke="${K.skin.crease}" stroke-width="2.4" stroke-linecap="round" opacity="${a}"/>`;
      s += `<path d="M${fx(cx + hwR + 4)},${fx(cy - up - 4)} q3,4 0,8" fill="none" stroke="${K.skin.crease}" stroke-width="2.4" stroke-linecap="round" opacity="${a}"/>`;
    }
    return s;
  }
  // An open mouth: dark inside, tongue low, lips round the edge. The lower lip and the chin drop with the jaw. The
  // outline is drawn a lip's width taller than the opening it shows (`MOUTH_LIP`).
  const w = span * opening.w;
  const hD = opening.h + MOUTH_LIP;
  const mx = cx + (hwR - hwL) * 0.25;
  const top = cy - 4 - lipRise(hD) - (shape === 'oo' ? 2 : 0);
  const bot = top + hD;
  const lift = smile * 4;
  // An 'oo' is a round o, its corners halfway down; the others are wider at the top, the jaw hanging below.
  const cornerY = top + hD * (shape === 'oo' ? 0.5 : 0.35) - lift;
  const tl: V = [mx - w, cornerY];
  const tr: V = [mx + w, cornerY];
  const arch = shape === 'oo' ? 0.55 : 0;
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
  const tongue = bandClip(ellipsePts(mx, bot + 1 - hD * 0.1, w * 0.7, hD * 0.32 + 1, 24), upper, lower);
  if (tongue) s += `<path d="${tongue}" fill="${K.skin.tongue}"/>`;
  const wet = bandClip(ellipsePts(mx - w * 0.15, bot - hD * 0.2, w * 0.25, hD * 0.09 + 0.5, 16), upper, lower);
  if (wet) s += `<path d="${wet}" fill="${K.skin.noseLight}" opacity="0.5"/>`;
  const roof = bandClip(ellipsePts(mx, top - 1, w * 1.1, hD * 0.2 + 1, 24), upper, lower);
  if (roof) s += `<path d="${roof}" fill="${K.light.shade}" opacity="0.5"/>`;
  s += `<path d="${d}" fill="none" stroke="${K.skin.lip}" stroke-width="${shape === 'oo' ? 5.2 : 4.2}" stroke-linejoin="round"/>`;
  s += `<path d="M${fx(mx - w * 0.55)},${fx(bot + 5)} Q${fx(mx)},${fx(bot + 8.5)} ${fx(mx + w * 0.55)},${fx(bot + 5)}" fill="none" stroke="${K.skin.faceLight}" stroke-width="2.6" stroke-linecap="round" opacity="0.65"/>`;
  if (smile > 0.45) {
    // Dimples of the cheeks at the corners.
    s += `<path d="M${fx(mx - w - 5)},${fx(cornerY - 5)} q-3,5 1,10 M${fx(mx + w + 5)},${fx(cornerY - 5)} q3,5 -1,10" fill="none" stroke="${K.skin.crease}" stroke-width="2.2" stroke-linecap="round" opacity="${fx(0.6 * smooth(0.45, 0.9, smile))}"/>`;
  }
  return s;
}

/** How much taller an open mouth's outline is drawn than the dark opening it shows: the lips' stroke over its edge. */
const MOUTH_LIP = 2.5;

/**
 * The nose: a narrow pink bridge between the eyes running down to a small, rounded pad, pinker than the face and
 * lit on top, with two narrow, close-set nostrils pointing down and forward.
 */
function headNose(pr: Projector, within: readonly V[]): string {
  const K = tones();
  const c = pr(0, 20, relief(0, 20));
  if (c[2] < 2) return '';
  let s = '';
  // The bridge, from between the eyes down.
  const b0 = pr(0, 2, relief(0, 2));
  const b1 = pr(0, 14, relief(0, 14));
  s += glow([(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2], 7, Math.max(8, (b1[1] - b0[1]) * 0.7), K.skin.noseLight, 0.55, 0, within);
  s += glow([c[0], c[1] - 1], 18, 13, K.skin.nose, 0.95, 0, within, 8);
  s += glow([c[0] - 2, c[1] - 7], 10, 6, K.skin.noseLight, 0.9, 0, within);
  for (let side = -1; side <= 1; side += 2) {
    const a = pr(side * 2.6, 19, relief(side * 2.6, 19));
    const b = pr(side * 5.8, 22.8, relief(side * 5.8, 22.8));
    if (a[2] < 2) continue;
    s += `<path d="M${P(a)} Q${fx((a[0] + b[0]) / 2 + side * 0.5)},${fx((a[1] + b[1]) / 2 - 1)} ${P(b)}" fill="none" stroke="${K.skin.nostril}" stroke-width="3.8" stroke-linecap="round"/>`;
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
  for (let i = 0; i < 26; i++) {
    // Mostly over the crown and the upper sides, where the light catches them.
    const t = 0.52 + 0.96 * ((i + 0.5 * rnd(i, `${seed}a`)) / 26);
    const idx = Math.floor(((t % 1) + 1) % 1 * n) % n;
    const p = contour[idx]!;
    const dir0 = unit(sub(p, centre));
    const stir = 5 * Math.sin((2 * Math.PI * frame) / (40 + 17 * rnd(i, `${seed}p`)) + 6.28 * rnd(i, `${seed}q`));
    const dir = rot(dir0, srnd(i, `${seed}d`) * 26 + stir + sway[0] * 0.4);
    const root = sub(p, mul(dir, 5));
    // A wisp stops short of the head's reach.
    const room = HEAD_REACH - 2 - len(sub(root, centre));
    const L = Math.min(room, 14 + 16 * rnd(i, `${seed}l`));
    if (L < 6) continue;
    const d = strandD(root, add(root, mul(dir, L)), 1.6 + 0.8 * rnd(i, `${seed}w`), srnd(i, `${seed}b`) * 0.25);
    if (rnd(i, `${seed}c`) < 0.7) lit += d;
    else dark += d;
  }
  return `<path d="${dark}" fill="${K.fur.mid}" opacity="0.8"/><path d="${lit}" fill="${K.fur.tip}" opacity="0.75"/>`;
}

// ------------------------------------------------------------------------------------------------ the head

/**
 * The doctor's head, in head-local coordinates, in two layers: the back (the ears, half hidden, the furry head, the
 * crown and its loose wisps) and the front (the fur round the face, the bare face and its features, an ear turned to
 * us). A hand raised beside his head goes between them: over the fur at the side of his head, never over his face.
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

  // The furry head: a coat round the skull (none on the face), strands over its edge, light from the upper left. The
  // crown and the back of the head are darker, the sides toward the cheeks lighter, the shade under the jaw.
  const sil = headSilhouette(pr);
  const contour: V[] = sil.filter((_, i) => i % 2 === 0).map((p): V => [Math.cos(p.a) * (R + p.depth * 0.55), Math.sin(p.a) * (R + p.depth * 0.55) - HEAD.HC]);
  const outline = hull(contour);
  const depthAt = (t: number): number => sil[Math.round(t * sil.length) % sil.length]!.depth;
  const fc = pr(0, 12, 0);
  const crown = pr(0, -62, 0, R);
  const shading =
    glow([crown[0] * 0.8, -HEAD.HC - R * 0.62], R * 1.05, R * 0.62, K.fur.deep, 0.32, 0, outline, 10) +
    glow([fc[0] - R * 0.72, -HEAD.HC + R * 0.28], R * 0.55, R * 0.62, K.fur.light, 0.5, 0, outline, 10) +
    glow([fc[0] + R * 0.72, -HEAD.HC + R * 0.28], R * 0.55, R * 0.62, K.fur.light, 0.42, 0, outline, 10) +
    glow([-R * 0.55, -HEAD.HC - R * 0.55], R * 0.85, R * 0.6, K.fur.tip, 0.3, -25, outline, 10) +
    glow([R * 0.7, -HEAD.HC + R * 0.45], R * 0.95, R * 0.72, K.light.shade, 0.22, -25, outline, 10) +
    glow([fc[0], -HEAD.HC + R * 0.92], R * 0.7, R * 0.3, K.fur.deep, 0.45, 0, outline, 8) +
    headTexture(pr, seed, sway, contour);
  back += furShape(contour, {
    seed: `${seed}c`,
    fill: K.fur.mid,
    strandFill: K.fur.mid,
    deep: K.fur.deep,
    tip: K.fur.tip,
    gap: 6,
    len: HEAD.FUR * 0.82,
    width: 3.2,
    spread: 15,
    bend: 0.22,
    clump: 3,
    vary: 0.24,
    curl: 0,
    lod,
    lenAt: (t) => clamp01(depthAt(t) / HEAD.FUR - 0.05) * (0.85 + 0.3 * clamp01(depthAt(t) / HEAD.FUR - 1)),
    flow: () => [sway[0] * 0.012, 0.42 + sway[1] * 0.012],
    litAlpha: 0.6,
    shading,
  });
  back += drawCrown(pr, h, sway);
  back += headWisps(contour, `${seed}w`, sway, h.frame);

  // The fur round the face: the lighter cheeks, the dark fringe; then the bare face over it, modelled with soft spots
  // of colour, and fine hairs across its edge.
  let s = faceFrame(pr, `${seed}r`, sway, lod);
  const faceOutlinePts = faceOutline(pr);
  const faceD = spline(faceOutlinePts);
  const faceHull = hull(faceOutlinePts);
  const nose = pr(0, 18, relief(0, 18));
  s += `<path d="${faceD}" fill="${K.skin.faceEdge}"/>`;
  s += rings([nose[0], nose[1] - 10], 120, [
    [1, K.skin.faceEdge],
    [0.55, K.skin.face],
    [0, K.skin.faceLight],
  ], faceHull, 8);
  const brow = pr(0, -12, relief(0, -12));
  const muz = pr(0, 31, relief(0, 31));
  s += glow([brow[0] - 14, brow[1] - 10], 66, 24, K.skin.faceLight, 0.7, 0, faceHull);
  // The muzzle: pinker round the nose and the long upper lip.
  s += glow([muz[0] - 4, muz[1] - 4], 40, 28, K.skin.muzzle, 0.6, 0, faceHull);
  s += glow([muz[0] - 8, muz[1] - 10], 22, 12, K.skin.faceLight, 0.45, 0, faceHull);
  // The cheeks: a light blush low on the cheek apples, out beside the mouth and well below the eyes, a little warmer
  // as he smiles. Never a red ring round the eyes.
  for (const sd of [-1, 1]) {
    const ck = pr(sd * CHEEK.u, CHEEK.v, relief(sd * CHEEK.u, CHEEK.v));
    if (ck[2] > 10) s += glow([ck[0], ck[1]], CHEEK.rx * Math.max(0.3, ck[2] / R), CHEEK.ry, K.skin.blush, CHEEK.alpha + CHEEK.smile * ex.blush, 0, faceHull);
  }
  // The skin darkens toward the hairline under the fringe, and away from the light.
  const hl = pr(0, -23, relief(0, -23));
  s += glow([hl[0], hl[1] - 4], 80, 12, K.fur.deep, 0.22, 0, faceHull);
  const shade = pr(36, 30, 0);
  s += glow([shade[0] + 18, shade[1] + 8], 70, 70, K.light.shade, 0.12, 0, faceHull);
  const under = pr(0, 54, relief(0, 54));
  s += glow([under[0], under[1] + 8], 46, 14, K.skin.crease, 0.32, 0, faceHull);
  // The skin's edge darkens a little into the fringe, so the face does not sit on the fur like a cut-out.
  s += `<path d="${faceD}" fill="none" stroke="${K.fur.fringe}" stroke-width="7" stroke-opacity="0.16" stroke-linejoin="round"/>`;
  s += `<path d="${faceD}" fill="none" stroke="${mixCol(K.skin.faceEdge, K.fur.fringe, 0.4)}" stroke-width="3" stroke-opacity="0.45" stroke-linejoin="round"/>`;
  // Widow's peak: the forehead's dark fur dips into the hairline.
  const wp = pr(0, -29, 0, R + 6);
  const wpt = pr(0, -19, relief(0, -19), R + 4);
  if (wp[2] > 10) s += `<path d="${lock([wp[0], wp[1]], sub(wpt, wp), len(sub(wpt, wp)), 5, 3.2, 'wp', 30, 0)}" fill="${K.fur.fringe}" opacity="0.9"/>`;

  // Features.
  s += headBrows(pr, ex);
  s += headEye(pr, -1, ex, h.look, h.lid);
  s += headEye(pr, 1, ex, h.look, h.lid);
  s += headNose(pr, faceHull);
  for (const sd of [-1, 1]) {
    const a = pr(sd * 7, 23, relief(sd * 7, 23));
    const b = pr(sd * 15, 31, relief(sd * 15, 31));
    if (a[2] > 8 && b[2] > 8) s += `<path d="M${P(a)} Q${fx(lerp(a[0], b[0], 0.5) + sd * 3)},${fx(lerp(a[1], b[1], 0.5))} ${P(b)}" fill="none" stroke="${K.skin.crease}" stroke-width="1.5" stroke-linecap="round" opacity="${fx(0.35 + 0.25 * clamp01(ex.smile))}"/>`;
  }
  if (ex.knit > 0.05) {
    const m = pr(0, -16, relief(0, -16));
    s += `<path d="M${fx(m[0] - 6)},${fx(m[1] + 2)} q6,-3 12,0 M${fx(m[0] - 4)},${fx(m[1] - 4)} q4,-2 8,0" fill="none" stroke="${K.skin.crease}" stroke-width="1.6" stroke-linecap="round" opacity="${fx(Math.min(0.7, 0.6 * ex.knit))}"/>`;
  }
  s += headMouth(rest, ex, mouth);
  const chin = pr(0, 45, relief(0, 45));
  if (chin[2] > 6) s += `<path d="M${fx(chin[0] - 9)},${fx(chin[1])} Q${fx(chin[0])},${fx(chin[1] + 4)} ${fx(chin[0] + 9)},${fx(chin[1])}" fill="none" stroke="${K.skin.crease}" stroke-width="1.4" stroke-linecap="round" opacity="0.4"/>`;

  // An ear turned to us, over the side fur, its root and lower half under a collar of fur.
  for (const e of front) {
    s += e.svg;
    const sideX = e.at[0] < pr(0, 0)[0] ? 1 : -1;
    let collar = '';
    for (let i = 0; i < 6; i++) {
      const b: V = [e.at[0] + sideX * (14 + 4 * rnd(i, 'col')), e.at[1] + lerp(-14, 26, i / 5)];
      collar += lock(b, [-sideX * 0.35 + sideX * 0.6, 1], 22, 3, 3, `col${i}`, 26, 0.1);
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
    const d = lock([b[0], b[1]], dir, L, 9, 3.4, `crown${i}`, 46, c);
    if (i % 2) backD += d;
    else foreD += d;
    tipD += lock(add([b[0], b[1]], mul(dir, L * 0.25)), dir, L * 0.72, 4, 2.2, `crownt${i}`, 22, c);
  });
  let s = `<path d="${backD}" fill="${K.fur.deep}"/>`;
  s += `<path d="${foreD}" fill="${K.fur.mid}"/><path d="${tipD}" fill="${K.fur.tip}" opacity="0.6"/>`;
  return s;
}
