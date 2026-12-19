/**
 * The placeholder design's figures: their measures (`RIG`, what the engine plans with) and where every part of them
 * is for a state (`posePlaceholder`), worked out from the state alone with the design's own bone lengths. The drawing
 * (Cast.tsx) and the reach the tests hold inside the lane (`reachOf`) both read this, so they cannot disagree.
 *
 * Rig units are px at scale 1, offsets from the doctor's pelvis and from the plush's seat, y down.
 *
 * Pure, no Node APIs.
 */
import type {Box, Point} from '../../kit/geometry';
import {angleDelta, chainPoints, clamp, ik2, lerp} from '../motion';
import type {ArmState, CastRig, CastState, HandShape, PlushArmState, Side} from '../types';

export const RIG: CastRig = {
  doctor: {
    height: 300,
    hip: 105,
    width: 136,
    shoulder: {L: {x: -38, y: -80}, R: {x: 38, y: -80}},
    eyes: {x: 0, y: -134},
    // The head and its ears as one circle: a raised hand stays outside it, beside the head, never over the face.
    head: {x: 0, y: -136, r: 63},
    arm: {upper: 42, fore: 38, hand: 16},
    leg: {thigh: 50, shin: 45, ankle: 10},
    stance: 30,
  },
  plush: {
    seated: 305,
    width: 268,
    shoulder: {L: {x: -84, y: -168}, R: {x: 84, y: -168}},
    eyes: {x: 0, y: -216},
    arm: {upper: 78, fore: 72, mitt: 28},
  },
};

/** The shadows on the floor: how far below it they sit, how deep they are (px), how wide each figure's is (rig units). */
export const SHADOW = {drop: 1, depth: 4, doctor: 48, plush: 146} as const;

/** Measures of the drawing, in rig units. */
export const LOOK = {
  head: {y: -136, r: 55},
  /** The top of the tuft on his crown: he stands 300 px from his soles to here. */
  crown: -195,
  hips: 17,
  coat: {top: -84, hem: 52, shoulder: 52, flare: 60},
  plush: {head: {y: -220, r: 74}, body: {w: 268, h: 176, y: -88}, legs: {x: 70, y: -26, rx: 42, ry: 22}},
} as const;

export type ArmPose = {shoulder: Point; elbow: Point; wrist: Point; tip: Point; shape: HandShape; angle: number};
export type LegPose = {hip: Point; knee: Point; ankle: Point; sole: Point; pitch: number};
export type DoctorPose = {
  pelvis: Point;
  scale: number;
  /** The torso's turn in degrees about the pelvis (side bend and lean, as the screen sees them). */
  turn: number;
  neck: Point;
  head: Point;
  arms: Record<Side, ArmPose>;
  legs: Record<Side, LegPose>;
};
export type PlushArmPose = {shoulder: Point; elbow: Point; mitt: Point; mode: PlushArmState['mode']; z: PlushArmState['z']};
export type PlushPose = {seat: Point; scale: number; head: Point; body: Point; arms: Record<Side, PlushArmPose>};

const rotate = (p: Point, degrees: number): Point => {
  const a = (degrees * Math.PI) / 180;
  return {x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a)};
};
const add = (a: Point, b: Point): Point => ({x: a.x + b.x, y: a.y + b.y});
const scaled = (p: Point, k: number): Point => ({x: p.x * k, y: p.y * k});

/** An arm's resting angles (world, from straight down, + toward +x): hanging a little away from the body. */
const REST = {upper: {L: -9, R: 9}, fore: {L: -3, R: 3}} as const;

/** The doctor's arm for its state: each joint turned from rest toward the reach by its own share (`unroll`). */
function armPose(side: Side, shoulder: Point, arm: ArmState, scale: number): ArmPose {
  const upperLength = RIG.doctor.arm.upper * scale;
  const foreLength = (RIG.doctor.arm.fore + RIG.doctor.arm.hand) * scale;
  let upper: number = REST.upper[side];
  let fore: number = REST.fore[side];
  if (arm.target) {
    // Of the two ways the elbow can bend, the one away from the body for a point, the lower one otherwise.
    const a = ik2(shoulder, arm.target, upperLength, foreLength, 1);
    const b = ik2(shoulder, arm.target, upperLength, foreLength, -1);
    const out = side === 'R' ? 1 : -1;
    const pick = arm.elbow === 'out' ? (a.mid.x * out > b.mid.x * out ? a : b) : a.mid.y > b.mid.y ? a : b;
    // A raised arm goes up the long way round only outward: a right arm sweeps up through its right side, never across
    // the body. A hand sent low, by his side, takes the short way.
    let targetUpper = pick.a1;
    if (Math.abs(targetUpper) > 100) {
      if (side === 'R' && targetUpper < 0) targetUpper += 360;
      if (side === 'L' && targetUpper > 0) targetUpper -= 360;
    }
    const targetFore = targetUpper + angleDelta(pick.a1, pick.end);
    upper = REST.upper[side] + arm.unroll.upper * (targetUpper - REST.upper[side]);
    const restBend = REST.fore[side] - REST.upper[side];
    const targetBend = targetFore - targetUpper;
    fore = upper + restBend + arm.unroll.fore * (targetBend - restBend);
  }
  const [s, elbow, tip] = chainPoints(shoulder, [
    [upper, upperLength],
    [fore, foreLength],
  ]) as [Point, Point, Point];
  const wrist = {x: lerp(elbow.x, tip.x, RIG.doctor.arm.fore / (RIG.doctor.arm.fore + RIG.doctor.arm.hand)), y: lerp(elbow.y, tip.y, RIG.doctor.arm.fore / (RIG.doctor.arm.fore + RIG.doctor.arm.hand))};
  return {shoulder: s, elbow, wrist, tip, shape: arm.shape, angle: fore};
}

/** The direction a pointing finger takes: from its tip (the end of the arm, where the engine sends it) toward what it aims at, else along the forearm. */
export function pointFinger(arm: ArmPose, k: number, aim: Point | null): Point {
  const a = (arm.angle * Math.PI) / 180;
  const along = {x: Math.sin(a), y: Math.cos(a)};
  if (!aim) return along;
  const d = Math.hypot(aim.x - arm.tip.x, aim.y - arm.tip.y);
  return d > 1 ? {x: (aim.x - arm.tip.x) / d, y: (aim.y - arm.tip.y) / d} : along;
}

/** A pointing hand: the fingertip where the arm ends, the knuckle and the fist behind it along the finger's line. */
export function pointHand(arm: ArmPose, k: number, aim: Point | null): {tip: Point; knuckle: Point; fist: Point; to: Point} {
  const to = pointFinger(arm, k, aim);
  const knuckle = {x: arm.tip.x - to.x * 15 * k, y: arm.tip.y - to.y * 15 * k};
  return {tip: arm.tip, knuckle, fist: {x: knuckle.x - to.x * 5 * k, y: knuckle.y - to.y * 5 * k}, to};
}

/** A leg from the hip to its sole, the knee bending forward (toward the facing) and a little out. */
function legPose(side: Side, hip: Point, sole: Point, pitch: number, scale: number, facing: number): LegPose {
  const ankle = {x: sole.x, y: sole.y - RIG.doctor.leg.ankle * scale};
  const out = side === 'R' ? 1 : -1;
  const forward = Math.abs(facing) > 0.15 ? Math.sign(facing) : out;
  const a = ik2(hip, ankle, RIG.doctor.leg.thigh * scale, RIG.doctor.leg.shin * scale, forward > 0 ? -1 : 1);
  return {hip, knee: a.mid, ankle, sole, pitch};
}

export function poseDoctor(state: CastState): DoctorPose {
  const d = state.doctor;
  const k = d.scale;
  // The torso turns about the pelvis with its side bend, and pitches toward the side it faces as it leans.
  const turn = clamp(d.bend + d.lean * clamp(d.facing * 1.4, -1, 1) * 0.6, -14, 14);
  const pelvis = d.at;
  const shoulderOf = (side: Side): Point => add(pelvis, add(rotate(scaled(RIG.doctor.shoulder[side], k), turn), {x: 0, y: -d.shoulders}));
  const neck = add(pelvis, add(rotate({x: 0, y: (LOOK.coat.top - 6) * k}, turn), {x: 0, y: -d.shoulders}));
  const head = add(neck, rotate({x: d.head.turn * 4 * k, y: (LOOK.head.y - LOOK.coat.top + 6) * k + d.face.accent.bob}, turn + d.head.tilt * 0.3));
  const hipOf = (side: Side): Point => add(pelvis, rotate({x: (side === 'R' ? LOOK.hips : -LOOK.hips) * k, y: 0}, turn * 0.4));
  return {
    pelvis,
    scale: k,
    turn,
    neck,
    head,
    arms: {L: armPose('L', shoulderOf('L'), d.arms.L, k), R: armPose('R', shoulderOf('R'), d.arms.R, k)},
    legs: {L: legPose('L', hipOf('L'), d.legs.L.sole, d.legs.L.pitch, k, d.facing), R: legPose('R', hipOf('R'), d.legs.R.sole, d.legs.R.pitch, k, d.facing)},
  };
}

/** The plush's arm: hanging with its swing when free, reaching for its target otherwise, elbows soft. */
function plushArmPose(side: Side, shoulder: Point, arm: PlushArmState, scale: number, floor: number, lane: {x: number; width: number}): PlushArmPose {
  const upperLength = RIG.plush.arm.upper * scale;
  const foreLength = (RIG.plush.arm.fore + RIG.plush.arm.mitt) * scale;
  const out = side === 'R' ? 1 : -1;
  if (arm.mode === 'free' || !arm.target) {
    // Draped from the shoulder down its side into its lap, the mitt resting on the floor.
    const swing = arm.swing;
    const upper = out * 22 + swing * 0.6;
    const fore = out * -14 + swing;
    const [s, elbow, mitt] = chainPoints(shoulder, [
      [upper, upperLength],
      [fore, foreLength],
    ]) as [Point, Point, Point];
    return {shoulder: s, elbow, mitt: {x: mitt.x, y: Math.min(mitt.y, floor - 16)}, mode: arm.mode, z: arm.z};
  }
  const a = ik2(shoulder, arm.target, upperLength, foreLength, 1);
  const b = ik2(shoulder, arm.target, upperLength, foreLength, -1);
  // The lower elbow, unless it would poke out of the lane: a long soft arm folds toward the body then.
  const inside = (p: Point): boolean => p.x >= lane.x + 24 && p.x <= lane.x + lane.width - 24;
  const lower = a.mid.y > b.mid.y ? a : b;
  const other = lower === a ? b : a;
  const pick = inside(lower.mid) || !inside(other.mid) ? lower : other;
  return {shoulder, elbow: pick.mid, mitt: pick.tip, mode: arm.mode, z: arm.z};
}

export function posePlush(state: CastState): PlushPose {
  const p = state.plush;
  const k = p.scale;
  const seat = p.at;
  const sway = p.rot + p.lean;
  const body = add(seat, rotate({x: 0, y: LOOK.plush.body.y * k}, sway));
  const head = add(seat, rotate({x: p.head.turn * 10 * k, y: LOOK.plush.head.y * k + p.head.nod * 0.6}, sway));
  const shoulderOf = (side: Side): Point => add(seat, rotate(scaled(RIG.plush.shoulder[side], k), sway));
  return {
    seat,
    scale: k,
    head,
    body,
    arms: {L: plushArmPose('L', shoulderOf('L'), p.arms.L, k, state.floor, state.lane), R: plushArmPose('R', shoulderOf('R'), p.arms.R, k, state.floor, state.lane)},
  };
}

/** The box a set of points reaches, each grown by its own margin across and down (the same both ways when one is given). */
function boxOf(parts: ReadonlyArray<[Point, number, number?]>): Box {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const [p, across, down = across] of parts) {
    left = Math.min(left, p.x - across);
    right = Math.max(right, p.x + across);
    top = Math.min(top, p.y - down);
    bottom = Math.max(bottom, p.y + down);
  }
  return {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top};
}

/** Where the ink of each figure reaches, from the same geometry the drawing uses, with the width of its strokes. */
export function reachOf(state: CastState): {doctor: Box; plush: Box} {
  const d = poseDoctor(state);
  const k = d.scale;
  const halfCoat = (LOOK.coat.flare + 4) * k;
  const crown = {x: d.head.x, y: d.head.y + (LOOK.crown - LOOK.head.y) * k};
  const doctor = boxOf([
    [d.head, (LOOK.head.r + 14) * k, (LOOK.head.r + 4) * k],
    [crown, 24 * k, 2 * k],
    [{x: d.pelvis.x, y: d.pelvis.y + LOOK.coat.hem * k}, halfCoat, 4],
    [d.neck, 30 * k],
    ...(['L', 'R'] as const).flatMap((side): Array<[Point, number, number?]> => [
      [d.arms[side].elbow, 10 * k],
      [d.arms[side].tip, 13 * k],
      ...(state.doctor.arms[side].shape === 'point' ? [[pointHand(d.arms[side], k, state.doctor.arms[side].aim).fist, 11 * k] as [Point, number]] : []),
      [d.legs[side].knee, 10 * k],
      [{x: d.legs[side].sole.x, y: d.legs[side].sole.y - 5}, 16 * k, 6],
    ]),
    // The shadow under him on the floor.
    [{x: d.pelvis.x, y: state.floor + SHADOW.drop}, SHADOW.doctor * k, SHADOW.depth],
  ]);
  const p = posePlush(state);
  const q = p.scale;
  const plush = boxOf([
    [p.head, (LOOK.plush.head.r + 12) * q, (LOOK.plush.head.r + 10) * q],
    [p.body, (LOOK.plush.body.w / 2 + 4) * q, (LOOK.plush.body.h / 2 + 2) * q],
    [{x: p.seat.x, y: p.seat.y - 6}, (LOOK.plush.body.w / 2 + 10) * q, 8],
    // Its legs, splayed forward, and the soles on them.
    [{x: p.seat.x, y: p.seat.y + LOOK.plush.legs.y * q}, (LOOK.plush.legs.x + LOOK.plush.legs.rx + 30) * q, (LOOK.plush.legs.ry + 6) * q],
    [{x: p.seat.x, y: state.floor + SHADOW.drop}, SHADOW.plush * q, SHADOW.depth],
    ...(['L', 'R'] as const).flatMap((side): Array<[Point, number, number?]> => [
      [p.arms[side].elbow, 14 * q],
      [p.arms[side].mitt, 16 * q],
    ]),
  ]);
  return {doctor, plush};
}
