/**
 * Fuzz, the doctor's big, well-loved plush orangutan: bigger than he is, floppy, never carrying its own weight. A
 * slumped, shaggy pear of a body in long rust-orange fur, a big shaggy head, a cream face with a broad, soft muzzle and
 * a stitched mouth, round blue eyes in white rims, small cream ears, very long soft arms and legs ending in pink-tan
 * palms and soles with stitched fingers and toes. It is cloth: its eyes never close, it never grins; its ears and its
 * shag swing on when it moves.
 *
 * Plush units (the reference sheet's, before PL.size), y down, origin at the seat. The colours are the look's
 * (`tones`), read while drawing. Pure markup from numbers, no ids.
 */
import {
  type M,
  type Node,
  type V,
  type SplinePoint,
  add,
  capsulePts,
  clamp,
  clamp01,
  furShape,
  fx,
  gauss,
  glow,
  hull,
  lerp,
  localLight,
  lock,
  mat,
  mixCol,
  mul,
  node,
  rot,
  rnd,
  spline,
  srnd,
  strandD,
  sub,
} from './kit';
import {tones} from './palette';

/** Fuzz's measures in plush units, origin at the seat. PL.size scales the whole toy. */
export const PL = {
  size: 1.16,
  hipX: 84,
  hipY: -46,
  thigh: 142,
  shin: 122,
  foot: 60,
  shoulderX: 118,
  shoulderY: -238,
  upper: 194,
  fore: 184,
  mitt: 70,
  neck: -278,
  headC: 134,
  headR: 150,
} as const;

/** An arm's joints (degrees, each local to its parent) and its two bones as drawn: shorter than they are when the arm comes toward the viewer. */
export type PlArm = {upper: number; fore: number; mitt: number; upperLength: number; foreLength: number};
export type PlPose = {
  /** The seat, in px of the frame, and px per plush unit (before PL.size). */
  x: number;
  y: number;
  s: number;
  /** Whole-body rotation (degrees), slump 0..1, squash (a bounce). */
  rot: number;
  slump: number;
  squash: number;
  head: {rot: number; turn: number; nod: number};
  look: {x: number; y: number};
  mouth: 'smile' | 'o' | 'glad';
  armL: PlArm;
  armR: PlArm;
  legL: [number, number, number];
  legR: [number, number, number];
  /** How far the legs point at the camera (1: foreshortened, sitting). */
  legFore: number;
  /** Fur tips' sway, and the swing of the shag on top of its head (degrees). */
  sway: V;
  tuft: number;
  lod: number;
};

export type PlLocals = {
  q: PlPose;
  sxB: number;
  syB: number;
  /** At the seat, scaled; the legs hang from it. */
  root: Node;
  /** Its upper body, leaning `rot` degrees about the seat: body, head and arms. A soft toy leans and its legs stay put. */
  upper: Node;
  body: Node;
  head: Node;
  armL: {upper: Node; fore: Node; mitt: Node};
  armR: {upper: Node; fore: Node; mitt: Node};
  legL: {thigh: Node; shin: Node; foot: Node; fore: number};
  legR: {thigh: Node; shin: Node; foot: Node; fore: number};
};

/** A shoulder in the root's frame (plush units), for a squash and slump. */
export function plShoulder(q: Pick<PlPose, 'squash' | 'slump'>, side: number): V {
  const sq = clamp(q.squash, -0.5, 0.5);
  const slump = clamp01(q.slump);
  const syB = (1 - sq) * (1 - 0.08 * slump);
  const sxB = (1 / Math.max(0.5, 1 - sq)) * (1 + 0.05 * slump);
  return [side * PL.shoulderX * sxB, PL.shoulderY * syB];
}

export function plLocals(q: PlPose): PlLocals {
  const sq = clamp(q.squash, -0.5, 0.5);
  const slump = clamp01(q.slump);
  const syB = (1 - sq) * (1 - 0.08 * slump);
  const sxB = (1 / Math.max(0.5, 1 - sq)) * (1 + 0.05 * slump);
  const arm = (a: PlArm, side: number): PlLocals['armL'] => ({
    upper: node(side * PL.shoulderX * sxB, PL.shoulderY * syB, a.upper),
    fore: node(0, a.upperLength, a.fore),
    mitt: node(0, a.foreLength, a.mitt),
  });
  // Legs pointing at the camera are drawn shorter, never squashed (a non-uniform scale on nested groups would shear the feet).
  const fore = 1 - 0.7 * clamp01(q.legFore);
  const leg = (l: [number, number, number], side: number): PlLocals['legL'] => ({
    thigh: node(side * PL.hipX * sxB, PL.hipY * syB, l[0]),
    shin: node(0, PL.thigh * fore, l[1]),
    foot: node(0, PL.shin * fore, l[2]),
    fore,
  });
  const k = q.s * PL.size;
  return {
    q,
    sxB,
    syB,
    root: node(q.x, q.y, 0, k, k),
    upper: node(0, 0, q.rot),
    body: node(0, 0, 0, sxB, syB),
    // Its heavy head flops a little after its body, as its shag does: cloth carries on where the body stops.
    head: node(0, (PL.neck + 6 * slump) * syB, q.head.rot + 0.12 * q.sway[0]),
    armL: arm(q.armL, -1),
    armR: arm(q.armR, 1),
    legL: leg(q.legL, -1),
    legR: leg(q.legR, 1),
  };
}

export type PlSkeleton = {
  root: M;
  /** The upper body's frame (the root, leaning), and the head's. */
  lean: M;
  headFrame: M;
  head: V;
  shoulder: {L: V; R: V};
  elbow: {L: V; R: V};
  wrist: {L: V; R: V};
  mitt: {L: V; R: V};
  /** The mitts' frames: origin at the wrist, the mitt along +y. */
  mittFrame: {L: M; R: M};
  knee: {L: V; R: V};
  foot: {L: V; R: V};
  rot: Record<string, number>;
};

/** Where Fuzz's joints land in the frame. */
export function plushSkeleton(T: PlLocals): PlSkeleton {
  const root = T.root.m;
  const lean = mat.mul(root, T.upper.m);
  const arm = (a: PlLocals['armL']): {upper: M; fore: M; mitt: M} => {
    const upper = mat.mul(lean, a.upper.m);
    const fore = mat.mul(upper, a.fore.m);
    const mitt = mat.mul(fore, a.mitt.m);
    return {upper, fore, mitt};
  };
  const leg = (l: PlLocals['legL']): {thigh: M; shin: M; foot: M} => {
    const thigh = mat.mul(root, l.thigh.m);
    const shin = mat.mul(thigh, l.shin.m);
    const foot = mat.mul(shin, l.foot.m);
    return {thigh, shin, foot};
  };
  const aL = arm(T.armL);
  const aR = arm(T.armR);
  const lL = leg(T.legL);
  const lR = leg(T.legR);
  const head = mat.mul(lean, T.head.m);
  return {
    root,
    lean,
    headFrame: head,
    head: mat.apply(head, [0, -PL.headC]),
    shoulder: {L: mat.apply(aL.upper, [0, 0]), R: mat.apply(aR.upper, [0, 0])},
    elbow: {L: mat.apply(aL.fore, [0, 0]), R: mat.apply(aR.fore, [0, 0])},
    wrist: {L: mat.apply(aL.mitt, [0, 0]), R: mat.apply(aR.mitt, [0, 0])},
    mitt: {L: mat.apply(aL.mitt, [0, PL.mitt * 0.55]), R: mat.apply(aR.mitt, [0, PL.mitt * 0.55])},
    mittFrame: {L: aL.mitt, R: aR.mitt},
    knee: {L: mat.apply(lL.shin, [0, 0]), R: mat.apply(lR.shin, [0, 0])},
    foot: {L: mat.apply(lL.foot, [0, 30]), R: mat.apply(lR.foot, [0, 30])},
    rot: {
      root: mat.angle(lean),
      upperL: mat.angle(aL.upper),
      foreL: mat.angle(aL.fore),
      mittL: mat.angle(aL.mitt),
      upperR: mat.angle(aR.upper),
      foreR: mat.angle(aR.fore),
      mittR: mat.angle(aR.mitt),
      thighL: mat.angle(lL.thigh),
      shinL: mat.angle(lL.shin),
      thighR: mat.angle(lR.thigh),
      shinR: mat.angle(lR.shin),
    },
  };
}

/** A shaggy limb segment: long strands that hang with gravity, lighter tips toward the light, matted a little. */
function shaggyLimb(L: number, r0: number, r1: number, worldRot: number, seed: string, o: {gap?: number; len?: number; lod?: number; sway?: number} = {}): string {
  const K = tones();
  const grav = rot([(o.sway ?? 0) * 0.012, 1], -worldRot);
  const Ll = localLight(worldRot, 1);
  const lit = Ll[0] < 0 ? -1 : 1;
  const inner = (k: number, side: number): string =>
    spline(capsulePts(L, r0 * k, r1 * k).map((p): SplinePoint => [p[0] + side * (1 - k) * 0.85 * lerp(r0, r1, clamp01(p[1] / Math.max(1, L))), p[1]]));
  const shading = `<path d="${inner(0.64, -lit)}" fill="${K.plush.deep}" opacity="0.5"/><path d="${inner(0.5, lit)}" fill="${K.plush.light}" opacity="0.5"/>`;
  let s = furShape(capsulePts(L, r0, r1), {
    seed,
    fill: K.plush.mid,
    deep: K.plush.root,
    tip: K.plush.tip,
    gap: o.gap ?? 6.2,
    len: o.len ?? 30,
    width: 5.4,
    clump: 3,
    spread: 15,
    bend: 0.22,
    vary: 0.38,
    per: 3,
    litAlpha: 0.5,
    curl: 0,
    flow: (_p, n) => mul(grav, 0.9 + 0.4 * Math.max(0, n[0] * grav[0] + n[1] * grav[1])),
    lod: o.lod,
    shading,
  });
  // Matted clumps along it: the pile of a toy that has been hugged and dragged a lot.
  let clumps = '';
  const n = Math.max(2, Math.round(L / 34));
  for (let i = 0; i < n; i++) {
    const y = lerp(10, L - 6, (i + 0.5) / n);
    const x = srnd(i, `${seed}m`) * r0 * 0.45;
    clumps += lock([x, y], add(grav, [srnd(i, `${seed}m1`) * 0.3, 0]), 22 + 10 * rnd(i, `${seed}m2`), 3, 4, `${seed}m${i}`, 16, 0.18);
  }
  s += `<path d="${clumps}" fill="${K.plush.deep}" opacity="0.4"/>`;
  return s;
}

/**
 * A soft hand or foot, pink-tan, with its fingers or toes sewn in: a mitt with four stitched fingers and a thumb (a
 * hand), or a sole with its toes and a big toe (a foot), from the wrist or ankle along +y.
 */
function plushPalm(worldRot: number, kind: 'mitt' | 'foot'): string {
  const K = tones();
  const Ll = localLight(worldRot, 1);
  const lit = Ll[0] < 0 ? -1 : 1;
  const line = mixCol(K.plush.palmDeep, K.plush.stitch, 0.5);
  if (kind === 'foot') {
    const sole = spline([[-36, -6], [-42, 24], [-36, 48], [-24, 60], [-10, 64], [4, 65], [18, 63], [32, 56], [42, 38], [42, 12], [34, -8], [0, -18]]);
    let s = `<path d="${sole}" fill="${K.plush.palm}" stroke="${line}" stroke-width="2.4"/>`;
    s += glow([lit * 16, 12], 20, 24, K.plush.palmLight, 0.6);
    s += glow([-lit * 18, 34], 16, 22, K.plush.palmDeep, 0.45);
    // The toes, stitched in, and the heel's pad.
    s += `<path d="M-22,44 Q-20,54 -18,60 M-6,46 Q-5,56 -3,63 M10,46 Q11,56 12,62 M24,42 Q27,50 30,56" fill="none" stroke="${K.plush.stitch}" stroke-width="1.8" stroke-linecap="round" opacity="0.6"/>`;
    s += `<path d="M-20,8 Q0,0 22,8" fill="none" stroke="${K.plush.stitch}" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.45"/>`;
    return s;
  }
  // A mitt: four fingers' worth of rounded end, the thumb a soft lump on its side.
  const mitt = spline([[-28, -6], [-34, 22], [-32, 50], [-24, 68], [-12, 75], [2, 77], [15, 75], [25, 68], [32, 50], [34, 22], [28, -6], [0, -14]]);
  let s = `<path d="M26,6 Q48,10 46,28 Q42,42 30,40" fill="${K.plush.palm}" stroke="${line}" stroke-width="2.2"/>`;
  s += `<path d="${mitt}" fill="${K.plush.palm}" stroke="${line}" stroke-width="2.4"/>`;
  s += glow([lit * 13, 26], 16, 30, K.plush.palmLight, 0.6);
  s += glow([-lit * 15, 40], 14, 26, K.plush.palmDeep, 0.45);
  s += `<path d="M-14,48 Q-15,62 -16,70 M0,50 Q0,64 0,75 M14,48 Q15,62 16,70" fill="none" stroke="${K.plush.stitch}" stroke-width="1.8" stroke-linecap="round" opacity="0.6"/>`;
  s += `<path d="M-20,12 Q0,6 20,12" fill="none" stroke="${K.plush.stitch}" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.4"/>`;
  return s;
}

/** Fuzz's head: big and shaggy, with its own calm face. Its eyes are always open. */
function plushHead(T: PlLocals): string {
  const K = tones();
  const q = T.q;
  const R = PL.headR;
  const turn = clamp(q.head.turn, -0.6, 0.6);
  const fxo = turn * 46;
  const nod = q.head.nod * 1.2;
  const cy = -PL.headC;
  let s = '';
  // The shaggy head: long strands, fuller at the cheeks, a little shag standing up on top that swings on.
  const pts: V[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const flare = 1 + 0.1 * gauss((Math.sin(a) - 0.25) / 0.45, Math.cos(a) / 1.2);
    pts.push([Math.cos(a) * R * flare * 1.02, cy + Math.sin(a) * R * 0.97]);
  }
  const outline = hull(pts);
  const shading =
    glow([-R * 0.35 + fxo * 0.3, cy - R * 0.45], R * 0.95, R * 0.7, K.plush.light, 0.6, -15, outline, 7) +
    glow([-R * 0.45, cy - R * 0.6], R * 0.5, R * 0.36, K.plush.tip, 0.35, -15, outline) +
    glow([R * 0.55, cy + R * 0.5], R * 0.9, R * 0.62, K.plush.deep, 0.55, -20, outline, 7) +
    glow([fxo, cy + R * 0.2], R * 0.85, R * 0.75, K.plush.deep, 0.3, 0, outline);
  s += furShape(pts, {
    seed: 'pl-hd',
    fill: K.plush.mid,
    strandFill: K.plush.mid,
    deep: K.plush.root,
    tip: K.plush.tip,
    gap: 6,
    len: 34,
    width: 5.6,
    clump: 3,
    spread: 15,
    bend: 0.24,
    vary: 0.38,
    per: 3,
    litAlpha: 0.5,
    curl: 0,
    lod: q.lod,
    flow: (p) => [q.sway[0] * 0.01, 0.55 + (p[1] - cy > 0 ? 0.3 : 0)],
    shading,
  });
  let top = '';
  for (let i = 0; i < 7; i++) {
    const x = lerp(-R * 0.42, R * 0.42, i / 6) + fxo * 0.3;
    const y = cy - R * 0.9 + 8 * Math.abs(i - 3) / 3;
    const a = q.tuft + srnd(i, 'pl-top') * 22 + (i - 3) * 9;
    top += lock([x, y], rot([0, -1], a), 30 + 8 * rnd(i, 'pl-top1'), 3, 4.6, `pl-top${i}`, 18, 0.2);
  }
  s += `<path d="${top}" fill="${K.plush.mid}"/>`;
  // Small cream ears at the sides, floppy: they swing on with its shag.
  for (const side of [-1, 1]) {
    const ex = side * (R * 0.98) + fxo * 0.35 - side * Math.max(0, side * turn) * 34;
    const ey = cy + 4;
    const swing = side * q.sway[0] * 0.3;
    s += `<g transform="translate(${fx(ex)} ${fx(ey)}) rotate(${fx(swing)})"><ellipse rx="27" ry="30" fill="${K.plush.ear}" stroke="${K.plush.creamLine}" stroke-width="2.2"/><ellipse cx="${-side * 4}" cy="2" rx="15" ry="18" fill="${K.plush.earIn}" opacity="0.8"/></g>`;
    let collar = '';
    for (let i = 0; i < 4; i++) collar += lock([ex - side * 22, ey - 18 + i * 12], [side * 0.5, 0.8], 18, 2, 4.4, `pl-ec${side}${i}`, 14, 0.15);
    s += `<path d="${collar}" fill="${K.plush.mid}" opacity="0.95"/>`;
  }
  // The face: a cream mask round the eyes running down into a broad, soft muzzle; seams at its edge.
  const fcx = fxo;
  const fcy = cy + 22 - nod;
  const kx = 1 - Math.abs(turn) * 0.25;
  const F = (x: number, y: number): V => [fcx + x * kx, fcy + y];
  const maskPts: V[] = [
    F(0, -52),
    F(26, -80),
    F(66, -84),
    F(98, -56),
    F(106, -14),
    F(98, 32),
    F(80, 74),
    F(44, 102),
    F(0, 110),
    F(-44, 102),
    F(-80, 74),
    F(-98, 32),
    F(-106, -14),
    F(-98, -56),
    F(-66, -84),
    F(-26, -80),
  ];
  const mask = spline(maskPts);
  s += `<path d="${mask}" fill="${K.plush.cream}" stroke="${K.plush.creamLine}" stroke-width="2.2"/>`;
  const maskHull = hull(maskPts);
  s += glow([fcx - 30 * kx, fcy - 46], 70, 40, K.plush.creamLight, 0.7, 0, maskHull);
  s += glow([fcx + 60 * kx, fcy + 30], 60, 70, K.plush.creamDeep, 0.45, 0, maskHull);
  // Short fur over the mask's edge, so the face sits in the coat.
  let edge = '';
  for (let i = 0; i < 64; i++) {
    const t = (i + 0.6 * rnd(i, 'pfe0')) / 64;
    const a = maskPts[Math.floor(t * maskPts.length) % maskPts.length]!;
    const b = maskPts[(Math.floor(t * maskPts.length) + 1) % maskPts.length]!;
    const p: V = [lerp(a[0], b[0], (t * maskPts.length) % 1), lerp(a[1], b[1], (t * maskPts.length) % 1)];
    const out: V = [p[0] - fcx, p[1] - fcy];
    const l = Math.hypot(out[0], out[1]) || 1;
    const dir: V = [out[0] / l, out[1] / l];
    edge += strandD(sub(p, mul(dir, 3 + 4 * rnd(i, 'pfe1'))), add(p, mul([dir[0], dir[1] + 0.3], 9 + 9 * rnd(i, 'pfe2'))), 3 + 2 * rnd(i, 'pfe3'), srnd(i, 'pfe') * 0.25);
  }
  s += `<path d="${edge}" fill="${K.plush.mid}" opacity="0.8"/>`;
  // The muzzle: broad, soft and lighter, standing out from the face.
  const mz = F(4, 54);
  const mzw = 70 * kx;
  s += `<ellipse cx="${fx(mz[0])}" cy="${fx(mz[1])}" rx="${fx(mzw)}" ry="48" fill="${K.plush.creamLight}" stroke="${K.plush.creamLine}" stroke-width="1.8"/>`;
  s += glow([mz[0] - 14 * kx, mz[1] - 20], mzw * 0.7, 26, mixCol(K.plush.creamLight, K.light.key, 0.7), 0.9);
  s += glow([mz[0] + 12 * kx, mz[1] + 26], mzw * 0.85, 20, K.plush.creamDeep, 0.6);
  // Eyes: round, shiny, blue in white rims, set in the mask; they look a little, and never close.
  for (const side of [-1, 1]) {
    const away = side * turn < 0 ? 1 : 0;
    const ex = fcx + side * 52 * kx * (1 - 0.2 * away * Math.abs(turn) * 2) + fxo * 0.12;
    const ey = fcy - 36;
    const sx = 1 - 0.45 * away * Math.abs(turn) * 1.6;
    const lx = q.look.x * 5;
    const ly = q.look.y * 4;
    s += glow([ex, ey - 22], 30 * sx, 9, K.plush.creamDeep, 0.5);
    s += `<g transform="translate(${fx(ex)} ${fx(ey)}) scale(${fx(sx)} 1)">`;
    s += `<circle r="25" fill="${K.plush.eyeWhite}" stroke="${K.plush.eyeRim}" stroke-width="2"/>`;
    s += `<g transform="translate(${fx(lx)} ${fx(ly)})"><circle r="19" fill="${K.plush.iris}"/>`;
    s += `<path d="M-16.5,4 A17.5,17.5 0 0 0 16.5,4 Q0,14 -16.5,4Z" fill="${K.plush.irisLight}" opacity="0.7"/>`;
    s += `<circle r="19" fill="none" stroke="${K.plush.irisDeep}" stroke-width="2.6"/>`;
    s += `<circle r="8.5" fill="${K.plush.pupil}"/>`;
    s += `<circle cx="-6" cy="-7" r="5.2" fill="${K.light.key}" opacity="0.95"/><circle cx="6" cy="6" r="2.2" fill="${K.light.key}" opacity="0.7"/></g>`;
    s += `</g>`;
  }
  // The nose: two small stitched nostrils. The mouth: a gentle stitched curve, a small round "o", or a glad wide smile.
  s += `<ellipse cx="${fx(mz[0] - 11 * kx)}" cy="${fx(mz[1] - 22)}" rx="5" ry="3.6" fill="${K.plush.mouth}"/><ellipse cx="${fx(mz[0] + 11 * kx)}" cy="${fx(mz[1] - 22)}" rx="5" ry="3.6" fill="${K.plush.mouth}"/>`;
  if (q.mouth === 'o') {
    s += `<ellipse cx="${fx(mz[0])}" cy="${fx(mz[1] + 14)}" rx="9" ry="11" fill="${mixCol(K.plush.mouth, K.plush.mid, 0.25)}" stroke="${K.plush.mouth}" stroke-width="2.6"/>`;
  } else {
    const sm = q.mouth === 'glad' ? 1.4 : 1;
    const w = (q.mouth === 'glad' ? 40 : 32) * kx;
    s += `<path d="M${fx(mz[0] - w)},${fx(mz[1] + 6)} Q${fx(mz[0])},${fx(mz[1] + 6 + 18 * sm)} ${fx(mz[0] + w)},${fx(mz[1] + 6)}" fill="none" stroke="${K.plush.mouth}" stroke-width="3" stroke-linecap="round"/>`;
    s += `<path d="M${fx(mz[0])},${fx(mz[1] - 16)} L${fx(mz[0])},${fx(mz[1] + 6 + 15 * sm)}" stroke="${K.plush.mouth}" stroke-width="2" stroke-linecap="round" opacity="0.5"/>`;
  }
  return s;
}

/** Fuzz in parts: its body and legs, its head, and each arm alone, so the doctor can come between them. */
export function plushParts(T: PlLocals): {body: string; head: string; arm: {L: string; R: string}; mitt: {L: string; R: string}} {
  const K = tones();
  const q = T.q;
  const sk = plushSkeleton(T);
  const lod = q.lod;
  const sway = q.sway[0];
  const armSvg = (side: number): string => {
    const a = side < 0 ? T.armL : T.armR;
    const k = side < 0 ? 'L' : 'R';
    const lengths = side < 0 ? q.armL : q.armR;
    return (
      `<g transform="${T.root.str}"><g transform="${T.upper.str}"><g transform="${a.upper.str}">${shaggyLimb(Math.max(12, lengths.upperLength), 40, 34, sk.rot[`upper${k}`]!, `pl-u${k}`, {lod, sway})}` +
      `<g transform="${a.fore.str}"><g transform="${a.mitt.str}">${plushPalm(sk.rot[`mitt${k}`]!, 'mitt')}</g>${shaggyLimb(Math.max(12, lengths.foreLength - 8), 34, 27, sk.rot[`fore${k}`]!, `pl-f${k}`, {lod, sway})}</g></g></g></g>`
    );
  };
  const mittSvg = (side: number): string => {
    const a = side < 0 ? T.armL : T.armR;
    const k = side < 0 ? 'L' : 'R';
    return `<g transform="${T.root.str}"><g transform="${T.upper.str}"><g transform="${a.upper.str}"><g transform="${a.fore.str}"><g transform="${a.mitt.str}">${plushPalm(sk.rot[`mitt${k}`]!, 'mitt')}</g></g></g></g></g>`;
  };
  const legSvg = (side: number): string => {
    const l = side < 0 ? T.legL : T.legR;
    const k = side < 0 ? 'L' : 'R';
    const lq = side < 0 ? q.legL : q.legR;
    return (
      `<g transform="${l.thigh.str}">${shaggyLimb(PL.thigh * l.fore, 50, 42, sk.rot[`thigh${k}`]!, `pl-t${k}`, {len: 26, lod, sway})}` +
      `<g transform="${l.shin.str}">${shaggyLimb(PL.shin * l.fore, 42, 36, sk.rot[`shin${k}`]!, `pl-s${k}`, {len: 24, lod, sway})}<g transform="${l.foot.str}"><g transform="scale(0.92)">${plushPalm(sk.rot[`shin${k}`]! + lq[2], 'foot')}</g></g></g></g>`
    );
  };
  // The body: a slumped, shaggy pear, a little lighter down its belly, a seam down it.
  const bodyPts: V[] = [
    [0, -300],
    [70, -292],
    [128, -250],
    [150, -170],
    [156, -90],
    [146, -30],
    [104, 4],
    [0, 12],
    [-104, 4],
    [-146, -30],
    [-156, -90],
    [-150, -170],
    [-128, -250],
    [-70, -292],
  ];
  const bodyHull = hull(bodyPts);
  const shading =
    glow([-46, -196], 150, 120, K.plush.light, 0.55, -10, bodyHull, 7) +
    glow([0, -110], 96, 120, K.plush.light, 0.5, 0, bodyHull) +
    glow([-60, -230], 60, 46, K.plush.tip, 0.3, -10, bodyHull) +
    glow([110, -90], 70, 160, K.plush.deep, 0.5, 0, bodyHull) +
    glow([0, 0], 150, 40, K.plush.root, 0.4, 0, bodyHull);
  let body = `<g transform="${T.root.str}">`;
  body += legSvg(-1) + legSvg(1);
  body += `<g transform="${T.upper.str}"><g transform="${T.body.str}">`;
  body += furShape(bodyPts, {seed: 'pl-body', fill: K.plush.mid, strandFill: K.plush.mid, deep: K.plush.root, tip: K.plush.tip, gap: 6.2, len: 34, width: 5.8, clump: 3, spread: 15, bend: 0.22, vary: 0.38, per: 3, litAlpha: 0.5, flow: () => [sway * 0.01, 0.7], lod, shading});
  body += `<path d="M0,-280 Q4,-140 0,-6" fill="none" stroke="${K.plush.stitch}" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.35"/>`;
  // The pile's lie: long shaggy locks hanging down it, lighter and darker, matted here and there.
  let light = '';
  let dark = '';
  for (let i = 0; i < 26; i++) {
    const x = srnd(i, 'psh') * 128;
    const y = lerp(-270, -30, rnd(i, 'psh2'));
    const d = lock([x, y], [x * 0.002 + srnd(i, 'psh3') * 0.15 + sway * 0.004, 1], 40 + 16 * rnd(i, 'psh4'), 3, 5, `psh${i}`, 18, srnd(i, 'psh5') * 0.2);
    if (rnd(i, 'psh6') < 0.5) light += d;
    else dark += d;
  }
  body += `<path d="${dark}" fill="${K.plush.deep}" opacity="0.45"/><path d="${light}" fill="${K.plush.light}" opacity="0.5"/>`;
  body += `</g></g></g>`;
  const head = `<g transform="${T.root.str}"><g transform="${T.upper.str}"><g transform="${T.head.str}">${plushHead(T)}</g></g></g>`;
  return {body, head, arm: {L: armSvg(-1), R: armSvg(1)}, mitt: {L: mittSvg(-1), R: mittSvg(1)}};
}
