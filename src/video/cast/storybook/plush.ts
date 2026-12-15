/**
 * Fuzz, the doctor's big, well-loved plush orangutan, in the storybook finish: a slumped, shaggy pear of a body, a big
 * head of long strands, its own calm face (a cocoa-tan stitched panel, small embroidered eyes set wide apart, a broad
 * muzzle and a stitched smile), very long soft arms ending in mitts, long legs, one violet darn, and a teal scrub
 * cap with a stitched heart. It is cloth: its eyes never close, it never grins.
 *
 * Plush units (the reference sheet's, before PL.size), y down, origin at the seat. Pure markup from numbers, no ids.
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
  mul,
  node,
  rings,
  rot,
  rnd,
  spline,
  srnd,
  strandD,
  sub,
} from './kit';
import {PLUSH} from './palette';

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
  /** Fur tips' sway, and the cap's tilt (degrees). */
  sway: V;
  cap: number;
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
    head: node(0, (PL.neck + 6 * slump) * syB, q.head.rot),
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

/** A shaggy limb segment: long strands that hang with gravity, apricot tips toward the light. */
function shaggyLimb(L: number, r0: number, r1: number, worldRot: number, seed: string, o: {gap?: number; len?: number; lod?: number} = {}): string {
  const grav = rot([0, 1], -worldRot);
  const Ll = localLight(worldRot, 1);
  const lit = Ll[0] < 0 ? -1 : 1;
  const inner = (k: number, side: number): string =>
    spline(capsulePts(L, r0 * k, r1 * k).map((p): SplinePoint => [p[0] + side * (1 - k) * 0.85 * lerp(r0, r1, clamp01(p[1] / Math.max(1, L))), p[1]]));
  const shading = `<path d="${inner(0.62, -lit)}" fill="${PLUSH.deep}" opacity="0.4"/><path d="${inner(0.5, lit)}" fill="${PLUSH.tip}" opacity="0.45"/>`;
  return furShape(capsulePts(L, r0, r1), {
    seed,
    fill: PLUSH.mid,
    deep: PLUSH.root,
    tip: PLUSH.tip,
    gap: o.gap ?? 6.5,
    len: o.len ?? 30,
    width: 5.6,
    clump: 3,
    spread: 14,
    bend: 0.2,
    vary: 0.35,
    per: 3,
    litAlpha: 0.55,
    curl: 0,
    flow: (_p, n) => mul(grav, 0.9 + 0.4 * Math.max(0, n[0] * grav[0] + n[1] * grav[1])),
    lod: o.lod,
    shading,
  });
}

/** A soft mitt (the thumb is just a small lump), or a soft foot. */
function plushMitt(worldRot: number, kind: 'mitt' | 'foot'): string {
  const Ll = localLight(worldRot, 1);
  const lit = Ll[0] < 0 ? -1 : 1;
  if (kind === 'foot') {
    let s = `<path d="${spline([[-36, -6], [-42, 26], [-26, 54], [6, 62], [36, 52], [44, 22], [34, -8], [0, -18]])}" fill="${PLUSH.mitt}" stroke="${PLUSH.line}" stroke-width="2.6"/>`;
    s += `<ellipse cx="2" cy="26" rx="24" ry="20" fill="${PLUSH.mittDeep}" opacity="0.35"/>`;
    s += glow([lit * 18, 10], 18, 22, PLUSH.mittLight, 0.6);
    s += `<path d="${spline([[-24, 6], [-10, -2], [8, -2], [22, 6], [8, 14], [-10, 14]])}" fill="none" stroke="${PLUSH.stitch}" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.55"/>`;
    return s;
  }
  let s = `<path d="${spline([[-28, -6], [-36, 24], [-28, 58], [0, 74], [28, 62], [36, 30], [30, -6], [0, -16]])}" fill="${PLUSH.mitt}" stroke="${PLUSH.line}" stroke-width="2.6"/>`;
  s += glow([lit * 14, 24], 18, 30, PLUSH.mittLight, 0.65);
  s += glow([-lit * 16, 36], 16, 28, PLUSH.mittDeep, 0.5);
  s += `<path d="M26,8 Q46,12 42,32 Q36,40 28,34" fill="${PLUSH.mitt}" stroke="${PLUSH.line}" stroke-width="2.4"/>`;
  s += `<path d="M-24,4 Q-30,34 -16,56" fill="none" stroke="${PLUSH.stitch}" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.55"/>`;
  return s;
}

/** Fuzz's head: shaggy and big, with its own calm face. Its eyes are always open. */
function plushHead(T: PlLocals): string {
  const q = T.q;
  const R = PL.headR;
  const turn = clamp(q.head.turn, -0.6, 0.6);
  const fxo = turn * 46;
  const nod = q.head.nod * 1.2;
  const cy = -PL.headC;
  let s = '';
  // Small round ears set low, mostly in the fur.
  for (const side of [-1, 1]) {
    const ex = side * (R * 1.02) + fxo * 0.35 - side * Math.max(0, side * turn) * 30;
    s += `<g transform="translate(${fx(ex)} ${fx(cy + 30)})"><circle r="32" fill="${PLUSH.face}" stroke="${PLUSH.line}" stroke-width="2.4"/><circle cx="${-side * 3}" r="19" fill="${PLUSH.faceDeep}" opacity="0.65"/></g>`;
  }
  // The shaggy head: long strands, fuller and flared at the cheeks like an orangutan's.
  const pts: V[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const flare = 1 + 0.1 * gauss((Math.sin(a) - 0.25) / 0.45, Math.cos(a) / 1.2);
    pts.push([Math.cos(a) * R * flare * 1.02, cy + Math.sin(a) * R * 0.94]);
  }
  const outline = hull(pts);
  const shading =
    rings([-R * 0.35 + fxo * 0.3, cy - R * 0.4], R * 1.5, [
      [1, PLUSH.deep],
      [0.7, PLUSH.mid],
      [0.35, PLUSH.light],
      [0, PLUSH.tip],
    ], outline, 10);
  s += furShape(pts, {
    seed: 'pl-hd',
    fill: PLUSH.deep,
    strandFill: PLUSH.mid,
    deep: PLUSH.root,
    tip: PLUSH.tip,
    gap: 6.4,
    len: 36,
    width: 6.2,
    clump: 3,
    spread: 14,
    bend: 0.22,
    vary: 0.35,
    per: 3,
    litAlpha: 0.55,
    curl: 0,
    lod: q.lod,
    flow: (p) => [q.sway[0] * 0.01, 0.55 + (p[1] - cy > 0 ? 0.3 : 0)],
    shading,
  });
  // The face panel: cocoa-tan fabric with a stitched edge and a seam down the middle.
  const fcx = fxo;
  const fcy = cy + 22 - nod;
  const fw = 118 * (1 - Math.abs(turn) * 0.25);
  const facePts: V[] = [
    [fcx, fcy - 92],
    [fcx + fw * 0.82, fcy - 70],
    [fcx + fw, fcy - 6],
    [fcx + fw * 0.86, fcy + 64],
    [fcx + fw * 0.4, fcy + 100],
    [fcx, fcy + 106],
    [fcx - fw * 0.4, fcy + 100],
    [fcx - fw * 0.86, fcy + 64],
    [fcx - fw, fcy - 6],
    [fcx - fw * 0.82, fcy - 70],
  ];
  const face = spline(facePts);
  const faceHull = hull(facePts);
  s += `<path d="${face}" fill="${PLUSH.faceDeep}" stroke="${PLUSH.line}" stroke-width="2.4"/>`;
  s += rings([fcx - 30, fcy - 30], 170, [
    [1, PLUSH.faceDeep],
    [0.6, PLUSH.face],
    [0, PLUSH.faceLight],
  ], faceHull, 7);
  s += `<path d="${face}" fill="none" stroke="${PLUSH.stitch}" stroke-width="1.8" stroke-dasharray="5 4" opacity="0.55" transform="translate(${fx(fcx)} ${fx(fcy)}) scale(0.93) translate(${fx(-fcx)} ${fx(-fcy)})"/>`;
  // Short fur round the face's edge, so the panel sits in the coat.
  let edge = '';
  for (let i = 0; i < 26; i++) {
    const a = Math.PI * (1.05 + (i / 25) * 0.9);
    const b: V = [fcx + Math.cos(a) * fw, fcy - 6 + Math.sin(a) * 96];
    edge += strandD(sub(b, mul([Math.cos(a), Math.sin(a)], 4)), add(b, mul([Math.cos(a), Math.sin(a) - 0.2], 16)), 5, srnd(i, 'pfe') * 0.2);
  }
  s += `<path d="${edge}" fill="${PLUSH.light}" opacity="0.9"/>`;
  // The muzzle: lighter, broad and soft.
  const mz: V = [fcx * 1.12, fcy + 52];
  const mzw = 86 * (1 - Math.abs(turn) * 0.2);
  s += `<ellipse cx="${fx(mz[0])}" cy="${fx(mz[1])}" rx="${fx(mzw)}" ry="52" fill="${PLUSH.muzzle}" stroke="${PLUSH.line}" stroke-width="2"/>`;
  s += glow([mz[0] - 12, mz[1] - 18], mzw * 0.75, 34, '#F0D4B4', 0.75);
  s += glow([mz[0] + 10, mz[1] + 24], mzw * 0.8, 24, PLUSH.muzzleDeep, 0.45);
  s += `<path d="M${fx(fcx)},${fx(fcy - 90)} L${fx(fcx + fxo * 0.04)},${fx(mz[1] - 50)}" stroke="${PLUSH.stitch}" stroke-width="1.6" opacity="0.4"/>`;
  // Eyes: small, calm, embroidered, set wide apart, a white thread for the light. Never closed.
  for (const side of [-1, 1]) {
    const ex = fcx + side * 58 * (1 - (side * turn > 0 ? 0.35 : 0.05) * Math.abs(turn) * 2) + fxo * 0.25;
    const ey = fcy - 22;
    const lx = q.look.x * 3;
    const ly = q.look.y * 2;
    s += `<ellipse cx="${fx(ex + lx)}" cy="${fx(ey + ly)}" rx="13" ry="15" fill="${PLUSH.eye}"/>`;
    s += `<path d="M${fx(ex + lx - 9)},${fx(ey + ly - 3)} Q${fx(ex + lx)},${fx(ey + ly - 12)} ${fx(ex + lx + 9)},${fx(ey + ly - 4)}" fill="none" stroke="#4A3226" stroke-width="1.4" opacity="0.8"/>`;
    s += `<path d="M${fx(ex + lx - 5)},${fx(ey + ly - 6)} l4,-3" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round"/>`;
    s += `<path d="M${fx(ex - 16)},${fx(ey - 26 - (q.mouth === 'o' ? 5 : 0))} Q${fx(ex)},${fx(ey - 32 - (q.mouth === 'o' ? 7 : 0))} ${fx(ex + 16)},${fx(ey - 26 - (q.mouth === 'o' ? 5 : 0))}" fill="none" stroke="${PLUSH.stitch}" stroke-width="2" stroke-linecap="round" opacity="0.5"/>`;
  }
  // The nose: two small stitched nostrils. The mouth: a gentle stitched curve, a small round "o", or a glad wide smile.
  s += `<ellipse cx="${fx(mz[0] - 9)}" cy="${fx(mz[1] - 22)}" rx="4.4" ry="3.4" fill="${PLUSH.stitch}"/><ellipse cx="${fx(mz[0] + 9)}" cy="${fx(mz[1] - 22)}" rx="4.4" ry="3.4" fill="${PLUSH.stitch}"/>`;
  if (q.mouth === 'o') {
    s += `<ellipse cx="${fx(mz[0])}" cy="${fx(mz[1] + 12)}" rx="11" ry="13" fill="#8A4A2E" stroke="${PLUSH.stitch}" stroke-width="3.2"/>`;
    s += `<path d="M${fx(mz[0] - 6)},${fx(mz[1] + 4)} q6,-3 12,0" fill="none" stroke="#C88A64" stroke-width="2" stroke-linecap="round" opacity="0.8"/>`;
  } else {
    const sm = q.mouth === 'glad' ? 1.4 : 1;
    const w = q.mouth === 'glad' ? 42 : 34;
    s += `<path d="M${fx(mz[0] - w)},${fx(mz[1] + 4)} Q${fx(mz[0])},${fx(mz[1] + 4 + 20 * sm)} ${fx(mz[0] + w)},${fx(mz[1] + 4)}" fill="none" stroke="${PLUSH.stitch}" stroke-width="3.2" stroke-linecap="round"/>`;
    s += `<path d="M${fx(mz[0] - w)},${fx(mz[1] + 4)} l-3,-5 M${fx(mz[0] + w)},${fx(mz[1] + 4)} l3,-5" stroke="${PLUSH.stitch}" stroke-width="2.4" stroke-linecap="round"/>`;
  }
  // The teal scrub cap, with a little stitched heart and a tie, tilting a little as the head moves.
  const capY = cy - R * 0.44;
  const ccx = fcx * 0.4;
  let cap = '';
  cap += `<path d="${spline([[ccx - R * 0.98, capY + 30, 0.7], [ccx - R * 0.82, capY - 62], [ccx, capY - 112], [ccx + R * 0.82, capY - 62], [ccx + R * 0.98, capY + 30, 0.7], [ccx, capY + 14]])}" fill="${PLUSH.cap}" stroke="${PLUSH.capDeep}" stroke-width="2.6"/>`;
  cap += glow([ccx - R * 0.35, capY - 62], R * 0.5, 40, PLUSH.capLight, 0.6, -18);
  cap += glow([ccx + R * 0.55, capY - 10], R * 0.45, 34, PLUSH.capDeep, 0.45, 20);
  cap += `<path d="M${fx(ccx - R * 0.95)},${fx(capY + 16)} Q${fx(ccx)},${fx(capY - 4)} ${fx(ccx + R * 0.95)},${fx(capY + 16)}" fill="none" stroke="${PLUSH.capDeep}" stroke-width="2.4" stroke-dasharray="6 4" opacity="0.8"/>`;
  cap += `<path d="M${fx(ccx - R * 0.6)},${fx(capY - 70)} Q${fx(ccx - R * 0.2)},${fx(capY - 96)} ${fx(ccx + R * 0.1)},${fx(capY - 100)}" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" opacity="0.35"/>`;
  const hx = fcx * 0.5 + 40;
  const hy = capY - 52;
  cap += `<path d="M${fx(hx)},${fx(hy + 10)} C${fx(hx - 18)},${fx(hy - 2)} ${fx(hx - 10)},${fx(hy - 16)} ${fx(hx)},${fx(hy - 7)} C${fx(hx + 10)},${fx(hy - 16)} ${fx(hx + 18)},${fx(hy - 2)} ${fx(hx)},${fx(hy + 10)}Z" fill="${PLUSH.heart}" stroke="#B87B70" stroke-width="1.6"/>`;
  cap += `<path d="M${fx(R * 0.9 + fcx * 0.3)},${fx(capY + 10)} q22,6 30,26 M${fx(R * 0.9 + fcx * 0.3)},${fx(capY + 10)} q26,-4 38,8" fill="none" stroke="${PLUSH.cap}" stroke-width="7" stroke-linecap="round"/>`;
  s += `<g transform="rotate(${fx(q.cap)} ${fx(ccx)} ${fx(capY + 20)})">${cap}</g>`;
  // A few strands over the cap's edge so it sits in the shag.
  let over = '';
  for (let i = 0; i < 12; i++) {
    const x0 = lerp(-R * 0.9, R * 0.9, (i + 0.5) / 12) + fcx * 0.35;
    over += strandD([x0, capY + 8], [x0 + srnd(i, 'cpo') * 8, capY + 26 + 6 * rnd(i, 'cpo2')], 6, srnd(i, 'cpo3') * 0.2);
  }
  s += `<path d="${over}" fill="${PLUSH.mid}" opacity="0.9"/>`;
  return s;
}

/** Fuzz in parts: its body and legs, its head, and each arm alone, so the doctor can come between them. */
export function plushParts(T: PlLocals): {body: string; head: string; arm: {L: string; R: string}; mitt: {L: string; R: string}} {
  const q = T.q;
  const sk = plushSkeleton(T);
  const lod = q.lod;
  const armSvg = (side: number): string => {
    const a = side < 0 ? T.armL : T.armR;
    const k = side < 0 ? 'L' : 'R';
    const lengths = side < 0 ? q.armL : q.armR;
    return (
      `<g transform="${T.root.str}"><g transform="${T.upper.str}"><g transform="${a.upper.str}">${shaggyLimb(Math.max(12, lengths.upperLength), 40, 34, sk.rot[`upper${k}`]!, `pl-u${k}`, {lod})}` +
      `<g transform="${a.fore.str}">${shaggyLimb(Math.max(12, lengths.foreLength), 34, 28, sk.rot[`fore${k}`]!, `pl-f${k}`, {lod})}` +
      `<g transform="${a.mitt.str}">${plushMitt(sk.rot[`mitt${k}`]!, 'mitt')}</g></g></g></g></g>`
    );
  };
  const mittSvg = (side: number): string => {
    const a = side < 0 ? T.armL : T.armR;
    const k = side < 0 ? 'L' : 'R';
    return `<g transform="${T.root.str}"><g transform="${T.upper.str}"><g transform="${a.upper.str}"><g transform="${a.fore.str}"><g transform="${a.mitt.str}">${plushMitt(sk.rot[`mitt${k}`]!, 'mitt')}</g></g></g></g></g>`;
  };
  const legSvg = (side: number): string => {
    const l = side < 0 ? T.legL : T.legR;
    const k = side < 0 ? 'L' : 'R';
    const lq = side < 0 ? q.legL : q.legR;
    return (
      `<g transform="${l.thigh.str}">${shaggyLimb(PL.thigh * l.fore, 50, 42, sk.rot[`thigh${k}`]!, `pl-t${k}`, {len: 26, lod})}` +
      `<g transform="${l.shin.str}">${shaggyLimb(PL.shin * l.fore, 42, 36, sk.rot[`shin${k}`]!, `pl-s${k}`, {len: 24, lod})}` +
      `<g transform="${l.foot.str}"><g transform="scale(0.9)">${plushMitt(sk.rot[`shin${k}`]! + lq[2], 'foot')}</g></g></g></g>`
    );
  };
  // The body: a slumped, shaggy pear with a lighter belly, a seam down it and one darned patch.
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
    rings([-50, -200], 280, [
      [1, PLUSH.deep],
      [0.65, PLUSH.mid],
      [0.3, PLUSH.light],
      [0, PLUSH.tip],
    ], bodyHull, 9) + glow([0, -120], 100, 118, PLUSH.belly, 0.85, 0, bodyHull);
  let body = `<g transform="${T.root.str}">`;
  body += legSvg(-1) + legSvg(1);
  body += `<g transform="${T.upper.str}"><g transform="${T.body.str}">`;
  body += furShape(bodyPts, {seed: 'pl-body', fill: PLUSH.deep, strandFill: PLUSH.mid, deep: PLUSH.root, tip: PLUSH.tip, gap: 6.6, len: 34, width: 6.2, clump: 3, spread: 14, bend: 0.2, vary: 0.35, per: 3, litAlpha: 0.5, flow: () => [q.sway[0] * 0.01, 0.7], lod, shading});
  body += `<path d="M0,-280 Q4,-140 0,-6" fill="none" stroke="${PLUSH.stitch}" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.45"/>`;
  body += `<path d="M-112,-246 Q-96,-206 -110,-170 M112,-246 Q96,-206 110,-170" fill="none" stroke="${PLUSH.stitch}" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.4"/>`;
  // The darn: an uneven scrap of faded violet cloth, sewn on with big cream running stitches (a mend, not a plaster).
  const patch = 'M-30,-18 L-6,-27 L24,-21 L31,4 L20,25 L-12,28 L-29,12Z';
  body += `<g transform="translate(-62 -172) rotate(-11)"><path d="${patch}" fill="${PLUSH.patch}" stroke="${PLUSH.patchDeep}" stroke-width="2.6" stroke-linejoin="round"/>`;
  body += `<path d="M-22,-10 L18,-14 M-24,0 L22,-4 M-22,10 L20,8 M-16,20 L14,18" stroke="${PLUSH.patchLight}" stroke-width="2.2" opacity="0.55"/>`;
  body += `<path d="${patch}" fill="none" stroke="${PLUSH.patchThread}" stroke-width="3" stroke-dasharray="6 5" stroke-linecap="round" transform="scale(0.82)"/>`;
  body += `<path d="M-30,-18 l-5,-4 M24,-21 l4,-5 M31,4 l6,1 M-12,28 l-1,6" stroke="${PLUSH.patchThread}" stroke-width="2.4" stroke-linecap="round" opacity="0.9"/></g>`;
  let shag = '';
  for (let i = 0; i < 16; i++) {
    const x = srnd(i, 'psh') * 120;
    const y = lerp(-260, -40, rnd(i, 'psh2'));
    shag += lock([x, y], [x * 0.002 + srnd(i, 'psh3') * 0.15, 1], 40 + 14 * rnd(i, 'psh4'), 3, 5, `psh${i}`, 18, srnd(i, 'psh5') * 0.2);
  }
  body += `<path d="${shag}" fill="${PLUSH.light}" opacity="0.5"/>`;
  body += `</g></g></g>`;
  const head = `<g transform="${T.root.str}"><g transform="${T.upper.str}"><g transform="${T.head.str}">${plushHead(T)}</g></g></g>`;
  return {body, head, arm: {L: armSvg(-1), R: armSvg(1)}, mitt: {L: mittSvg(-1), R: mittSvg(1)}};
}
