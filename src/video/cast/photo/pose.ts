/**
 * The photo design's geometry: where the doctor's bust and the plush are drawn for a state, which picture of the
 * doctor shows, and the boxes their ink reaches. Pure functions of the state, no React and no browser: the drawing
 * (Cast.tsx), the reach the lane lint reads and the tests all come from here.
 *
 * The pictures (public/cast/photo) are photographs: the doctor a bust 597 x 748 px whose five frames (a closed mouth,
 * a half-open one, an open one, an "oo" and a blink) share pixel-identical outlines, its bottom edge fading out; the
 * plush 568 x 700 px. A picture is placed with one affine matrix from its own pixels to the frame's.
 */
import type {Box, Point} from '../../kit/geometry';
import {DOCTOR_HEIGHT} from '../acting';
import type {CastRig, CastState, FaceState} from '../types';

/** A 2D affine matrix as SVG and CSS write it: x' = a x + c y + e, y' = b x + d y + f. */
export type Affine = [a: number, b: number, c: number, d: number, e: number, f: number];

/**
 * The pictures' measures, in their own pixels. `ink` is where the alpha passes 40 (of 255); `outline` is that ink band
 * by band, 40 rows each, as [first row, row after the last, leftmost column, column after the rightmost]: placed, its
 * corners give the box the ink reaches however the picture is turned.
 */
export const PICTURE = {
  doctor: {
    w: 597,
    h: 748,
    ink: {x0: 0, x1: 597, y0: 4, y1: 737},
    outline: [
      [4, 44, 191, 403], [44, 84, 151, 505], [84, 124, 78, 503], [124, 164, 77, 521], [164, 204, 59, 527], [204, 244, 42, 527], [244, 284, 66, 535],
      [284, 324, 62, 495], [324, 364, 62, 490], [364, 404, 80, 518], [404, 444, 76, 536], [444, 484, 48, 538], [484, 524, 26, 572], [524, 564, 6, 586],
      [564, 604, 0, 590], [604, 644, 0, 590], [644, 684, 0, 597], [684, 724, 0, 597], [724, 737, 0, 597],
    ],
    /** The row that stands on the cast's floor: below it only the fade of the bust's bottom edge. */
    floorRow: 728,
    /** The point the bust turns about: the neck, under the chin, in the collar of the coat. */
    pivot: {x: 298.5, y: 560},
    /** The face's middle (between the eyes) and the eyes' line. */
    eyes: {x: 285, y: 300},
  },
  plush: {
    w: 568,
    h: 700,
    ink: {x0: 11, x1: 562, y0: 4, y1: 699},
    outline: [
      [4, 44, 243, 425], [44, 84, 196, 456], [84, 124, 172, 449], [124, 164, 160, 477], [164, 204, 154, 458], [204, 244, 146, 466], [244, 284, 148, 487],
      [284, 324, 134, 497], [324, 364, 100, 508], [364, 404, 100, 515], [404, 444, 105, 514], [444, 484, 117, 519], [484, 524, 40, 520], [524, 564, 11, 551],
      [564, 604, 15, 562], [604, 644, 134, 544], [644, 684, 156, 526], [684, 699, 211, 519],
    ],
  },
} as const;

/** The doctor's frames: which picture shows his mouth or his blink. */
export type DoctorFrame = 'closed' | 'half' | 'open' | 'oo' | 'blink';
export const DOCTOR_FRAMES: readonly DoctorFrame[] = ['closed', 'half', 'open', 'oo', 'blink'];

/**
 * The opening of each frame's mouth, in the picture's pixels: measured as the stretch the frame darkens against the
 * closed one (`half` 10 px high, `oo` 15, `open` 20). The photographs open the mouth less than a drawn face does.
 */
export const MOUTH: Record<DoctorFrame, {w: number; h: number}> = {
  closed: {w: 0, h: 0},
  blink: {w: 0, h: 0},
  half: {w: 70, h: 10},
  oo: {w: 74, h: 15},
  open: {w: 80, h: 20},
};

/** How tall the plush is drawn, in px: about 40% of the doctor's height. */
export const PLUSH_PX = 120;
/** Frames the plush takes to hop in, and to hop out. */
export const PLUSH_IN = 9;

/**
 * The measures the engine plans with, in rig units at the engine's scale (DOCTOR_HEIGHT / height), which is the scale
 * the doctor's picture is drawn at: the bust stands about 290 px tall and is `width` (its picture) wide. The bust has
 * no arms and no legs that show: the body the engine plans with under it is the storybook doctor's (his shoulders, arms,
 * legs, head and eyes, the same rig units), so he walks, points and turns as that design does, and this one turns a walk
 * into a glide and a point into a lean. `tapReach` stands him for the subscribe button with a plush's width and a little
 * room between his coat and the button's near end, where the plush presses it. The plush's measures are those it is
 * drawn with (`PLUSH_PX` tall), in units of the engine's plush scale.
 */
const PLUSH_UNIT = 270 / 700;
/** The plush's drawn width, in px. */
export const PLUSH_WIDTH = (PLUSH_PX * (PICTURE.plush.ink.x1 - PICTURE.plush.ink.x0)) / PICTURE.plush.h;
/** The room between the doctor's coat and the plush, and between the plush and the button, in px. */
export const PLUSH_ROOM = 8;
export const RIG: CastRig = {
  doctor: {
    height: PICTURE.doctor.floorRow,
    hip: 150.72,
    width: PICTURE.doctor.w,
    shoulder: {L: {x: -87.8, y: -218.24}, R: {x: 87.8, y: -218.24}},
    eyes: {x: 0, y: -391.16},
    head: {x: 0, y: -398.16, r: 176},
    arm: {upper: 94, fore: 86, hand: 99},
    leg: {thigh: 68, shin: 64, ankle: 24},
    stance: 104,
    tapReach: ((PICTURE.doctor.w / 2) * (DOCTOR_HEIGHT / PICTURE.doctor.floorRow) + PLUSH_WIDTH + 2 * PLUSH_ROOM) / (DOCTOR_HEIGHT / PICTURE.doctor.floorRow),
  },
  plush: {
    seated: 700,
    width: PLUSH_WIDTH / PLUSH_UNIT,
    shoulder: {L: {x: -(0.3 * PLUSH_WIDTH) / PLUSH_UNIT, y: -(0.55 * PLUSH_PX) / PLUSH_UNIT}, R: {x: (0.3 * PLUSH_WIDTH) / PLUSH_UNIT, y: -(0.55 * PLUSH_PX) / PLUSH_UNIT}},
    eyes: {x: 0, y: -(0.8 * PLUSH_PX) / PLUSH_UNIT},
    arm: {upper: 60, fore: 60, mitt: 30},
  },
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);
const smooth = (t: number): number => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};
const DEG = Math.PI / 180;

/** The picture of the doctor a face shows: a blink once the lids are more than half down, else the mouth's frame. */
export function frameOf(face: FaceState): DoctorFrame {
  if (face.blink >= 0.5) return 'blink';
  switch (face.mouth.shape) {
    case 'half':
    case 'ee':
      return 'half';
    case 'open':
      return 'open';
    case 'oo':
      return 'oo';
    default:
      return 'closed';
  }
}

/** m1 after m2: the point goes through m2 first. */
const mul = (m1: Affine, m2: Affine): Affine => [
  m1[0] * m2[0] + m1[2] * m2[1],
  m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3],
  m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
  m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
];
const translate = (x: number, y: number): Affine => [1, 0, 0, 1, x, y];
const scale = (sx: number, sy: number): Affine => [sx, 0, 0, sy, 0, 0];
const rotate = (degrees: number): Affine => [Math.cos(degrees * DEG), Math.sin(degrees * DEG), -Math.sin(degrees * DEG), Math.cos(degrees * DEG), 0, 0];
const skewX = (degrees: number): Affine => [1, 0, Math.tan(degrees * DEG), 1, 0, 0];

export const apply = (m: Affine, p: Point): Point => ({x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5]});

type Outline = ReadonlyArray<readonly [number, number, number, number]>;

/** The box a picture's ink covers once placed: the corners of its outline's bands, placed. */
function boxOfRect(m: Affine, outline: Outline): Box {
  const corners = outline.flatMap(([y0, y1, x0, x1]) => [apply(m, {x: x0, y: y0}), apply(m, {x: x1, y: y0}), apply(m, {x: x0, y: y1}), apply(m, {x: x1, y: y1})]);
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  return {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top};
}

/** Moves a placement so that its ink box sits inside the lane, `margin` px from its edges, and under the ceiling. */
function keepIn(m: Affine, ink: Outline, lane: CastState['lane'], ceiling: number, margin: number): Affine {
  const box = boxOfRect(m, ink);
  const left = box.cx - box.w / 2;
  const right = box.cx + box.w / 2;
  const top = box.cy - box.h / 2;
  const bottom = box.cy + box.h / 2;
  let dx = 0;
  let dy = 0;
  if (left < lane.x + margin) dx = lane.x + margin - left;
  else if (right > lane.x + lane.width - margin) dx = lane.x + lane.width - margin - right;
  if (bottom > lane.y + lane.height - margin) dy = lane.y + lane.height - margin - bottom;
  else if (top < Math.max(lane.y + margin, ceiling + 0.5)) dy = Math.max(lane.y + margin, ceiling + 0.5) - top;
  return dx === 0 && dy === 0 ? m : mul(translate(dx, dy), m);
}

/** How far a figure keeps inside its lane, in px: the engine's own margin. */
const MARGIN = 4.5;

export type DoctorPlacement = {frame: DoctorFrame; m: Affine; ink: Box};

/**
 * The doctor's bust for a state. He glides with his pelvis (`at.x`, with the walk's small bob in `at.y`); the head's
 * tilt and his lean turn the whole bust about his neck (at most 6 degrees for the tilt, 8 in all); a nod shifts and
 * squashes it by up to 2%; the face's turn from the viewer narrows it (to 0.92 at least, never mirrored) and shears it
 * a little; a breath swells it under 1%; surprise grows it 3%; gladness bounces it up a little. A pointing arm, which
 * this design does not draw, becomes a lean toward what it points at.
 */
export function placeDoctor(state: CastState): DoctorPlacement {
  const d = state.doctor;
  const k = d.scale;
  const P = PICTURE.doctor;
  const face = d.face;
  const yaw = clamp(d.facing + d.head.turn, -1, 1);
  // A point, a tap, any raised arm: the bust leans and tilts toward where the hand would go.
  let toward = 0;
  for (const side of ['L', 'R'] as const) {
    const arm = d.arms[side];
    if (!arm.target || arm.shape === 'rest' || arm.shape === 'grip') continue;
    const u = clamp01(arm.unroll.upper);
    toward += clamp((arm.target.x - d.at.x) / 260, -1, 1) * u;
  }
  toward = clamp(toward, -1, 1);
  const tilt = clamp(d.head.tilt, -6, 6);
  const rot = clamp(tilt + 0.3 * d.lean + 3 * toward, -8, 8);
  const nod = clamp(d.head.nod / 8, -1, 1);
  const surprised = clamp01(face.expression.surprised ?? 0);
  const glad = clamp01((face.expression.happy ?? 0) + (face.expression.joy ?? 0) + (face.expression.proud ?? 0));
  const grow = (1 + 0.008 * clamp01(d.breath)) * (1 + 0.03 * surprised);
  const sx = grow * (1 - 0.08 * Math.abs(yaw));
  const sy = grow * (1 - 0.02 * nod);
  const bounce = glad * (1.5 + 2.5 * Math.abs(Math.sin((Math.PI * state.frame) / 15)));
  // The walk's bob and a hop's lift, from where the engine puts his pelvis; the accents' small bob.
  const ride = clamp(d.at.y - (state.floor - RIG.doctor.hip * k), -14, 6);
  const dy = ride + 2.5 * nod + clamp(face.accent.bob, -4, 4) - bounce;
  const dx = 8 * yaw + 6 * toward;
  // The neck's place in the frame, with the bust's floor row on the floor.
  const neck = {x: d.at.x + dx, y: state.floor + dy - (P.floorRow - P.pivot.y) * k};
  const place = (turn: number): Affine => {
    let m = translate(neck.x, neck.y);
    m = mul(m, rotate(turn));
    m = mul(m, skewX(-3 * yaw));
    m = mul(m, scale(sx * k, sy * k));
    return mul(m, translate(-P.pivot.x, -P.pivot.y));
  };
  // A turned bust stands taller (its coat's bottom corners swing up and down): it turns no further than the room
  // between the ceiling and the lane's floor allows, found by halving.
  const room = state.lane.y + state.lane.height - MARGIN - Math.max(state.lane.y + MARGIN, state.ceiling + 0.5) - 0.5;
  let turn = rot;
  if (boxOfRect(place(turn), P.outline).h > room) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (boxOfRect(place(rot * mid), P.outline).h > room) hi = mid;
      else lo = mid;
    }
    turn = rot * lo;
  }
  const m = keepIn(place(turn), P.outline, state.lane, state.ceiling, MARGIN);
  return {frame: frameOf(face), m, ink: boxOfRect(m, P.outline)};
}

/** The plush's head in its picture: its columns and the row through its middle (the face). */
const HEAD = {x0: 243, x1: 425, mid: 130} as const;
/** The press: how far it leans into the button, in degrees; how far its head goes past the button's near end, in px. */
const PRESS_LEAN = 14;
const PRESS_INTO = 12;
/** The press's frames: the hop up to the button, the push held from the press frame on, the drop back. */
const PRESS_MOVE = 7;
const PRESS_HOLD = 5;
/** How far into the press the plush is, 0..1, `d` frames from the press frame. */
const pressOf = (d: number): number => (d < 0 ? smooth((d + PRESS_MOVE) / PRESS_MOVE) : d <= PRESS_HOLD ? 1 : 1 - smooth((d - PRESS_HOLD) / PRESS_MOVE));

export type PlushPlacement = {m: Affine; opacity: number; ink: Box; why: 'subscribe' | 'recap' | 'outro'};

/**
 * The plush, at its moments only: the subscribe window (it hops in beside the button, hops up and pushes the
 * button's near end with its head on the press, holding the push a few frames, and hops out), the recap (it sits beside him), and the outro (it sits beside him and waves
 * by rocking). Null at every other frame: it is not drawn.
 */
export function placePlush(state: CastState, doctor: DoctorPlacement = placeDoctor(state)): PlushPlacement | null {
  const P = PICTURE.plush;
  const k = PLUSH_PX / P.h;
  const half = ((P.ink.x1 - P.ink.x0) * k) / 2;
  const lane = state.lane;
  const prop = state.prop;
  const f = state.frame;
  const sit = (cx: number, lift: number, rot: number, s: number, squash: number): Affine => {
    let m = translate(cx, state.floor - lift);
    m = mul(m, rotate(rot));
    m = mul(m, scale(k * s * (1 + 0.5 * squash), k * s * (1 - squash)));
    // The seat: the middle of its ink, its bottom row.
    m = mul(m, translate(-(P.ink.x0 + P.ink.x1) / 2, -P.ink.y1));
    return keepIn(m, P.outline, lane, state.ceiling, MARGIN);
  };
  const result = (m: Affine, opacity: number, why: PlushPlacement['why']): PlushPlacement => ({m, opacity, ink: boxOfRect(m, P.outline), why});
  // Beside him: on its seat, or nearer the lane's edge if he stands over it (in the hug he is snug against it).
  const doctorLeft = doctor.ink.cx - doctor.ink.w / 2;
  const besideX = clamp(Math.min(state.plush.at.x, doctorLeft + 10 - half), lane.x + MARGIN + half, lane.x + lane.width - MARGIN - half);

  if (prop && prop.kind === 'subscribe') {
    const t = prop.frame;
    const n = prop.durationInFrames;
    const vis = Math.min(smooth(t / PLUSH_IN), smooth((n - 1 - t) / PLUSH_IN));
    // The button's side of him: it stands between him and the button's near end, a little clear of it.
    const out = prop.bell === 'left' ? -1 : 1;
    const rest = prop.tap.x - out * (half + PLUSH_ROOM);
    // The hop in and the hop out: a small arc as it comes and goes.
    const arc = 16 * Math.sin(Math.PI * clamp01(1 - vis));
    // The press: it hops up toward the button, leans into it and pushes the button's near end with its head and
    // shoulder, holds the push a few frames so the eye sees it land, drops back and squashes as it lands. The pushed
    // pose is solved on the picture: the near side of its head goes PRESS_INTO px past the button's near end, its top
    // a little above the button's middle.
    const hop = pressOf(t - prop.press);
    const lean = out * PRESS_LEAN;
    const pushed = sit(rest, 0, lean, 1, 0);
    const near = apply(pushed, {x: out < 0 ? HEAD.x0 : HEAD.x1, y: HEAD.mid});
    const crown = apply(pushed, {x: (HEAD.x0 + HEAD.x1) / 2, y: P.ink.y0});
    const dx = prop.tap.x + out * PRESS_INTO - near.x;
    const lift = Math.max(0, crown.y - (prop.tap.y - 8));
    const land = t >= prop.press + PRESS_HOLD + PRESS_MOVE && t < prop.press + PRESS_HOLD + PRESS_MOVE + 6 ? 0.06 * Math.sin((Math.PI * (t - prop.press - PRESS_HOLD - PRESS_MOVE)) / 6) : 0;
    const m = sit(rest + dx * hop, arc + lift * hop, lean * hop, 0.85 + 0.15 * vis, land);
    return vis > 0.001 ? result(m, vis, 'subscribe') : null;
  }
  const scene = state.scene;
  if (!scene || (scene.role !== 'recap' && scene.role !== 'outro')) return null;
  const t = scene.frame;
  const n = scene.durationInFrames;
  const vis = scene.role === 'recap' ? Math.min(smooth(t / PLUSH_IN), smooth((n - 1 - t) / PLUSH_IN)) : smooth(t / PLUSH_IN);
  if (vis <= 0.001) return null;
  const arc = 16 * Math.sin(Math.PI * clamp01(1 - vis));
  // It leans in toward him in the hug, and in the outro waves by rocking from side to side after it has settled.
  const hug = state.order === 'hug' ? 4 : 0;
  const wave = scene.role === 'outro' ? 5 * Math.sin((2 * Math.PI * f) / 18) * smooth((t - 24) / 10) : 0;
  const m = sit(besideX, arc, clamp(state.plush.rot, -3, 3) + hug + wave, 0.85 + 0.15 * vis, clamp(state.plush.squash, 0, 0.08));
  return result(m, vis, scene.role);
}

/** A box of no size at a point: what a figure that is not drawn reaches. */
const nowhere = (p: Point): Box => ({cx: p.x, cy: p.y, w: 0, h: 0});

/** The box the doctor's ink reaches, and the plush's (nothing, at its seat, when it is not drawn). */
export function reachOf(state: CastState): {doctor: Box; plush: Box} {
  const doctor = placeDoctor(state);
  const plush = placePlush(state, doctor);
  return {doctor: doctor.ink, plush: plush ? plush.ink : nowhere({x: state.plush.at.x, y: state.floor - 1})};
}

/** The doctor's mouth as drawn for a state, in px of the frame: the opening of the frame that shows. */
export function mouthOf(state: CastState): {w: number; h: number} {
  const placed = placeDoctor(state);
  const opening = MOUTH[placed.frame];
  const [a, b, c, d] = placed.m;
  return {w: opening.w * Math.hypot(a, b), h: opening.h * Math.hypot(c, d)};
}
