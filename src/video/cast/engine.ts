/**
 * The cast at a frame: `castAt(plan, rig, frame)` samples the acting plan (acting.ts) of a board (src/video/scenes/
 * board.ts) for a design's measures and returns the whole `CastState` the design draws.
 *
 * Pure: the same arguments give the same state, in any order, any number of times. The acting plan is built once
 * per board and rig and kept in a `WeakMap` (a cache of a pure function of its keys, as the renderer keeps the board's
 * plan in a `useMemo`); nothing else is kept. Follow-through reads the plan's primary tracks at earlier frames
 * (`lag`, `inertia`), never a state of a frame drawn before.
 *
 * Pure, no Node APIs: bundled into the browser.
 */
import type {BoardPlan} from '../scenes/board';
import type {Point} from '../kit/geometry';
import {DOCTOR_HEIGHT, PLUSH_HEIGHT, SEEDS, SILENT_YAW, SPEAKING_YAW, faceAtKey, fingertip, planActing, pointAngle, walkProgress, type ActingPlan, type ArmKey, type GazeSpan, type Pose, type Pulse, type Reach} from './acting';
import {mouthAt} from './lipsync';
import {angleDelta, breath, clamp, clamp01, ease, idle, inertia, lag, lerp, lidCurve, oscillate, saccade} from './motion';
import {spanAt} from './speech';
import type {ArmState, CastRig, CastState, Expression, FaceState, LegState, PlushArmState, Side} from './types';

const PLANS = new WeakMap<BoardPlan, Map<CastRig, ActingPlan>>();

/** The acting plan of a board for a design's measures, built on first use and kept with the board's plan. */
export function actingFor(plan: BoardPlan, rig: CastRig): ActingPlan {
  let byRig = PLANS.get(plan);
  if (!byRig) {
    byRig = new Map();
    PLANS.set(plan, byRig);
  }
  let acting = byRig.get(rig);
  if (!acting) {
    acting = planActing(plan, rig);
    byRig.set(rig, acting);
  }
  return acting;
}

// ------------------------------------------------------------------------------------------------ lookups

/** The last entry of a list sorted by `from` that starts at or before `frame`, and its index; -1 when none. */
function lastFrom<T extends {from: number}>(list: readonly T[], frame: number): number {
  let lo = 0;
  let hi = list.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.from <= frame) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** A pulse's value at a frame: up, held, down. */
function pulseAt(pulse: Pulse, frame: number): number {
  const t = frame - pulse.at;
  if (t <= 0) return 0;
  if (t < pulse.rise) return pulse.amount * ease.inOutSine(t / pulse.rise);
  if (t < pulse.rise + pulse.hold) return pulse.amount;
  const out = t - pulse.rise - pulse.hold;
  return out >= pulse.fall ? 0 : pulse.amount * (1 - ease.inOutSine(out / pulse.fall));
}

/** The sum of the pulses of a list sorted by `at` that are live at a frame. */
function pulses<T extends Pulse>(list: readonly T[], frame: number, value: (pulse: T) => number = (pulse) => pulse.amount): number {
  let sum = 0;
  for (const pulse of list) {
    if (pulse.at > frame) break;
    if (frame - pulse.at > pulse.rise + pulse.hold + pulse.fall) continue;
    const amount = value(pulse);
    if (amount !== 0) sum += (pulseAt(pulse, frame) / (pulse.amount || 1)) * amount;
  }
  return sum;
}

// ------------------------------------------------------------------------------------------------ the doctor's body

/** His pelvis x at a frame. */
export function xAt(acting: ActingPlan, frame: number): number {
  let x = acting.geometry.homeX;
  for (const walk of acting.walks) {
    if (frame < walk.s) break;
    x = frame >= walk.e ? walk.x1 : walk.x0 + (walk.x1 - walk.x0) * walkProgress(frame - walk.s, walk.e - walk.s);
  }
  return x;
}

/** The walk he is in at a frame, if any. */
export const walkAt = (acting: ActingPlan, frame: number) => acting.walks.find((walk) => frame >= walk.s && frame < walk.e) ?? null;

/** Where his feet are: planted at their last plant, or swinging to the next on a low arc. */
function legsAt(acting: ActingPlan, rig: CastRig, frame: number, x: number): Record<Side, LegState> {
  const g = acting.geometry;
  const half = (rig.doctor.stance * g.scale.doctor) / 2;
  const walk = walkAt(acting, frame);
  const leg = (side: Side): LegState => {
    const rest = (at: number): number => at + (side === 'R' ? half : -half);
    if (!walk) return {sole: {x: rest(x), y: g.floor}, pitch: 0, planted: true};
    let planted = rest(walk.x0);
    for (const stride of walk.strides) {
      if (stride.foot !== side) continue;
      if (frame >= stride.to) {
        planted = stride.x1;
        continue;
      }
      if (frame >= stride.from) {
        const u = (frame - stride.from) / (stride.to - stride.from);
        // The foot lifts early, peaks before the middle and lands flat: toes up on the way, down on the strike.
        const lift = Math.sin(Math.PI * Math.pow(u, 0.8)) * 13;
        return {sole: {x: lerp(stride.x0, stride.x1, ease.inOutSine(u)), y: g.floor - lift}, pitch: 18 * Math.sin(Math.PI * u) - 6 * Math.sin(2 * Math.PI * u), planted: false};
      }
      break;
    }
    return {sole: {x: planted, y: g.floor}, pitch: 0, planted: true};
  };
  return {L: leg('L'), R: leg('R')};
}

/** How low the pelvis rides on a walk: lowest just after each contact. */
function walkBob(acting: ActingPlan, frame: number): number {
  const walk = walkAt(acting, frame);
  if (!walk) return 0;
  for (const stride of walk.strides) {
    if (frame >= stride.from && frame < stride.to) {
      const u = (frame - stride.from) / (stride.to - stride.from);
      return 4 * (1 - Math.sin(Math.PI * u));
    }
  }
  return 0;
}

// ------------------------------------------------------------------------------------------------ gaze

/** Where he looks at a frame, as a point of the frame, or null for the viewer: the plan's resolved looks. */
export function gazeAt(acting: ActingPlan, frame: number): Point | null {
  const look = acting.look;
  const i = clamp(Math.round(frame), 0, look.x.length - 1);
  if (look.x.length === 0 || look.viewer[i]) return null;
  return {x: look.x[i]!, y: look.y[i]!};
}

/** The highest-priority look of a list covering a frame (of two equal, the later), or null. */
function spanLook(spans: readonly GazeSpan[], frame: number): GazeSpan | null {
  let best: GazeSpan | null = null;
  for (const span of spans) {
    if (frame < span.from || frame > span.to) continue;
    if (!best || span.priority > best.priority || (span.priority === best.priority && span.from >= best.from)) best = span;
  }
  return best;
}

/** A point as a look from the eyes: -1..1 each way, (0, 0) the viewer. */
const lookFrom = (eyes: Point, at: Point | null): Point => (at === null ? {x: 0, y: 0} : {x: clamp((at.x - eyes.x) / 220, -1, 1), y: clamp((at.y - eyes.y) / 320, -1, 1)});

// ------------------------------------------------------------------------------------------------ arms

/**
 * A reach as a point at a frame: where a hand aimed at a box goes from where he stands, a place relative to his
 * pelvis, a fixed point. An aimed hand rises on the arm's own line to the box, leaning out from his head no further
 * than it must and no further than the box's far side, so the arm and the finger both say which box.
 */
function resolve(reach: Reach, side: Side, at: {x: number; y: number}, rig: CastRig, scale: number, clear: number): Point | null {
  switch (reach.kind) {
    case 'rest':
      return null;
    case 'at':
      return reach.point;
    case 'body':
      return {x: at.x + reach.dx, y: at.y + reach.dy};
    case 'aim': {
      const shoulder = {x: at.x + rig.doctor.shoulder[side].x * scale, y: at.y + rig.doctor.shoulder[side].y * scale};
      const length = (rig.doctor.arm.upper + rig.doctor.arm.fore + rig.doctor.arm.hand) * scale;
      const a = pointAngle(shoulder, reach.box, side, clear);
      // Straight on the line to the box's centre when that clears his head; else the clear angle nearest it.
      if (Math.abs(a.angle - a.centre) < 0.01) return fingertip(shoulder, reach.at, length);
      const out = side === 'R' ? 1 : -1;
      const radians = (a.angle * Math.PI) / 180;
      return {x: shoulder.x + out * 0.94 * length * Math.sin(radians), y: shoulder.y - 0.94 * length * Math.cos(radians)};
    }
  }
}

const CURVES: Record<ArmKey['curve'], (t: number) => number> = {
  sine: ease.inOutSine,
  // A strike speeds up hard and arrives fast: the overshoot after it takes the rest.
  strike: (t) => ease.inOutQuad(t) * 0.35 + ease.inCubic(t) * 0.15 + ease.inOutSine(t) * 0.5,
  out: ease.outCubic,
  in: ease.inQuad,
};

type ArmAt = {target: Point | null; unroll: number; shape: Pose['shape']; squash: number; aim: Point | null};

/** An arm at a frame, from its keys: the pose of the key in force, eased from the one before it. */
function armAt(keys: readonly ArmKey[], frame: number, side: Side, at: {x: number; y: number}, rig: CastRig, scale: number, clear: number): ArmAt {
  const index = lastFrom(keys, frame);
  if (index < 0) return {target: null, unroll: 0, shape: 'rest', squash: 0, aim: null};
  const key = keys[index]!;
  const aimOf = (pose: Pose): Point | null => (pose.reach.kind === 'aim' && pose.shape === 'point' ? pose.reach.at : null);
  const end = {target: resolve(key.pose.reach, side, at, rig, scale, clear), unroll: key.pose.unroll, shape: key.pose.shape, squash: key.pose.squash ?? 0, aim: aimOf(key.pose)};
  if (frame >= key.at || index === 0) return end;
  // Where the key before it had the arm when this one took over.
  const before = keys[index - 1]!;
  const priorPose = index >= 2 ? keys[index - 2]!.pose : before.pose;
  const k0 = before.at <= key.from ? 1 : CURVES[before.curve](clamp01((key.from - before.from) / Math.max(1, before.at - before.from)));
  const startUnroll = lerp(priorPose.unroll, before.pose.unroll, k0);
  const startTarget = resolve(before.pose.reach, side, at, rig, scale, clear) ?? resolve(priorPose.reach, side, at, rig, scale, clear);
  const k = CURVES[key.curve](clamp01((frame - key.from) / Math.max(1, key.at - key.from)));
  const shape = k < 0.5 ? before.pose.shape : key.pose.shape;
  const squash = lerp(before.pose.squash ?? 0, key.pose.squash ?? 0, k);
  const aim = shape === 'point' ? (aimOf(key.pose) ?? aimOf(before.pose)) : null;
  if (startTarget === null || Math.abs(startUnroll) < 0.02) return {target: end.target, unroll: lerp(startUnroll, end.unroll, k), shape, squash, aim};
  if (end.target === null) return {target: startTarget, unroll: lerp(startUnroll, 0, k), shape, squash, aim};
  // From one place to another the hand travels on an arc that bows out, away from his body and face; a hand going
  // back to the plush's mitt bows down, under its face.
  const distance = Math.hypot(end.target.x - startTarget.x, end.target.y - startTarget.y);
  const toMitt = key.pose.shape === 'grip';
  const bow = 0.3 * distance * Math.sin(Math.PI * k);
  const bx = toMitt ? 0 : (side === 'R' ? 1 : -1) * bow;
  const by = toMitt ? bow : 0;
  return {target: {x: lerp(startTarget.x, end.target.x, k) + bx, y: lerp(startTarget.y, end.target.y, k) + by}, unroll: lerp(startUnroll, end.unroll, k), shape, squash, aim};
}

// ------------------------------------------------------------------------------------------------ the face

const EXPRESSIONS: readonly Expression[] = ['happy', 'joy', 'proud', 'surprised', 'curious', 'worried', 'content', 'cool'];

/** The face's weights at a frame, blended from the face shown when its key began, held to the caps that keep the eyes open. */
function faceAt(acting: ActingPlan, frame: number): {weights: Partial<Record<Expression, number>>; tilt: number; nod: number} {
  const keys = acting.faces;
  const index = lastFrom(keys, frame);
  if (index < 0) return {weights: {}, tilt: 0, nod: 0};
  const face = faceAtKey(keys[index]!, frame);
  const weights: Partial<Record<Expression, number>> = {};
  let total = 0;
  for (const name of EXPRESSIONS) {
    const value = face.weights[name] ?? 0;
    if (value > 0.001) {
      weights[name] = value;
      total += value;
    }
  }
  if (total > 1) for (const name of EXPRESSIONS) if (weights[name] !== undefined) weights[name] = weights[name]! / total;
  // Joy and content close the eyes from below near full weight: they are held well short of it.
  if ((weights.joy ?? 0) > 0.6) weights.joy = 0.6;
  if ((weights.content ?? 0) > 0.4) weights.content = 0.4;
  const both = (weights.joy ?? 0) + (weights.content ?? 0);
  if (both > 0.6) {
    weights.joy = ((weights.joy ?? 0) * 0.6) / both;
    weights.content = ((weights.content ?? 0) * 0.6) / both;
  }
  return {weights, tilt: face.tilt, nod: face.nod};
}

/** How shut the lids are at a frame: only a blink closes them. */
function blinkAt(acting: ActingPlan, frame: number): number {
  let lid = 0;
  for (const blink of acting.blinks) {
    if (blink.start > frame) break;
    if (frame - blink.start < blink.frames) lid = Math.max(lid, lidCurve(frame - blink.start, blink.frames));
  }
  return lid;
}

// ------------------------------------------------------------------------------------------------ castAt

export function castAt(plan: BoardPlan, rig: CastRig, frame: number): CastState {
  const acting = actingFor(plan, rig);
  const g = acting.geometry;
  /** A hand's target kept inside the lane, `margin` px from its edges and above the floor, and under the ceiling. */
  const inLane = (p: Point | null, margin: number): Point | null =>
    p === null ? null : {x: clamp(p.x, g.lane.x + margin, g.lane.x + g.lane.width - margin), y: clamp(p.y, Math.max(g.lane.y + margin, g.ceiling + 16), g.floor - 6)};
  const f = Math.round(frame);
  const D = g.scale.doctor;
  const P = g.scale.plush;

  // ---------------------------------------------------------------- body
  const x = xAt(acting, f);
  const xOf = (t: number): number => xAt(acting, t);
  const walk = walkAt(acting, f);
  const breathing = breath(f, {seed: SEEDS.doctor, rate: 26});
  // Nothing of him rises past the ceiling: a hop or a reach up stops short of it.
  const crown = (rig.doctor.height - rig.doctor.hip) * D;
  const room = g.pelvisY - crown - g.ceiling - 4;
  const lift = Math.min(pulses(acting.body, f, (pulse) => pulse.rise_px ?? 0), room);
  const pelvis = {x, y: g.pelvisY + walkBob(acting, f) - lift - 0.6 * breathing};
  const legs = legsAt(acting, rig, f, x);

  // ---------------------------------------------------------------- gaze: the eyes lead, the head follows, the body last
  const eyesAt = (t: number): Point => ({x: xOf(t) + rig.doctor.eyes.x * D, y: g.pelvisY + rig.doctor.eyes.y * D});
  const lookAt = (t: number): Point => lookFrom(eyesAt(t), gazeAt(acting, t));
  const eyesLook = {x: lag((t) => lookAt(t).x, f, {frequency: 6, damping: 0.9}), y: lag((t) => lookAt(t).y, f, {frequency: 6, damping: 0.9})};
  const headLookY = lag((t) => lookAt(t).y, f, {frequency: 1.6, damping: 0.75, delay: 3});
  const mouth = mouthAt(acting.mouth, f);
  const speaking = mouth.talking;
  /** He speaks now or in a moment: his face is turned to the viewer before the word comes (the turn takes a few frames). */
  const speakingSoon = (t: number): boolean => mouthAt(acting.mouth, t).talking || mouthAt(acting.mouth, t + 5).talking || mouthAt(acting.mouth, t + 10).talking;
  // The face's turn from the viewer (the body's facing plus the head's turn): toward what he looks at, but while he
  // speaks never far from the viewer, so the mouth is seen. The eyes take the rest of the look.
  const yawTarget = (t: number): number => {
    const limit = speakingSoon(t) ? SPEAKING_YAW : SILENT_YAW;
    return clamp(0.85 * lookAt(t).x, -limit, limit);
  };
  const yaw = clamp(lag(yawTarget, f, {frequency: 1.6, damping: 0.75, delay: 3}), -SILENT_YAW, SILENT_YAW);
  // The body turns last: toward where he walks, a three-quarter view at most toward what he looks at, less as he speaks.
  const facingTarget = (t: number): number => {
    const w = walkAt(acting, t);
    if (w) {
      const dir = Math.sign(w.x1 - w.x0);
      const into = clamp01((t - w.s) / 6) * clamp01((w.e - t) / 8 + 0.15);
      return dir * 0.7 * into;
    }
    const at = gazeAt(acting, t);
    const limit = speakingSoon(t) ? 0.35 : 0.6;
    return at === null ? 0 : clamp((at.x - xOf(t)) / 300, -limit, limit);
  };
  const facing = clamp(lag(facingTarget, f, {frequency: 1.1, damping: 0.85, delay: 5}), -0.7, 0.7);
  // The head turn is the head's own, relative to the body: the face's turn less the body's.
  const headTurn = clamp(yaw - facing, -1, 1);
  const face = faceAt(acting, f);
  const sway = idle(f, {seed: SEEDS.doctor, amount: walk ? 0.3 : 1});
  const bob = pulses(acting.bob, f);
  const nod = clamp(7 * headLookY + face.nod + pulses(acting.nods, f) + 0.6 * bob, -9, 8);
  const tilt = clamp(face.tilt + sway.headTilt, -10, 10);

  // ---------------------------------------------------------------- weight: the torso carries on when the hips stop
  const carry = inertia(xOf, f, {frequency: 1.5, damping: 0.45});
  const walking = walk ? Math.sign(walk.x1 - walk.x0) * 3 * clamp01((f - walk.s) / 6) * clamp01((walk.e - f) / 8) : 0;
  const lean = clamp(walking * Math.sign(facing || 1) + 1.15 * carry * Math.sign(facing || 1) + pulses(acting.body, f, (pulse) => pulse.lean ?? 0), -11.5, 11.5);
  const bend = clamp(sway.sway + pulses(acting.body, f, (pulse) => pulse.bend ?? 0), -6, 6);
  // His shoulders lift his head with them: together with a hop they stay under the ceiling.
  const shoulders = Math.min(pulses(acting.body, f, (pulse) => pulse.shoulders ?? 0) + 1.5 * breathing, Math.max(0, room - lift));

  // ---------------------------------------------------------------- arms: each joint a frame behind the one before
  const armOf = (side: Side): ArmState => {
    const at = {x, y: pelvis.y};
    const clear = g.clear[side];
    const now = armAt(acting.arms[side], f, side, at, rig, D, clear);
    const fore = armAt(acting.arms[side], f - 1, side, at, rig, D, clear);
    const hand = armAt(acting.arms[side], f - 2, side, at, rig, D, clear);
    let target = now.target;
    // A wave swings the raised hand from side to side, twice a second.
    for (const wave of acting.waves) {
      if (wave.arm !== side || f < wave.from || f > wave.to) continue;
      const swing = oscillate(f, {start: wave.from, end: wave.to, frequency: 2, amplitude: 1, fadeIn: 6, fadeOut: 2});
      if (target) target = {x: target.x + 16 * swing, y: target.y + 3 * Math.abs(swing)};
    }
    // A hand at rest swings as he walks, forward with the far foot: his arms are part of the walk.
    if (!target && walk && Math.abs(now.unroll) < 0.05) {
      const dir = Math.sign(walk.x1 - walk.x0);
      const into = clamp01((f - walk.s) / 6) * clamp01((walk.e - f) / 8);
      const stride = walk.strides.find((entry) => f >= entry.from && f < entry.to);
      const phase = stride ? (stride.foot === side ? -1 : 1) * Math.sin(Math.PI * ((f - stride.from) / (stride.to - stride.from))) : 0;
      const shoulder = {x: x + rig.doctor.shoulder[side].x * D, y: pelvis.y + rig.doctor.shoulder[side].y * D};
      const length = (rig.doctor.arm.upper + rig.doctor.arm.fore + rig.doctor.arm.hand) * D;
      target = {x: shoulder.x + (side === 'R' ? 10 : -10) + dir * 16 * phase * into, y: shoulder.y + 0.9 * length - 6 * Math.abs(phase) * into};
      return {target: inLane(target, 26), unroll: {upper: into, fore: into, hand: into}, shape: 'rest', elbow: 'down', z: 'front', squash: 0, aim: null};
    }
    const placed = inLane(target, 26);
    // An arm raised high beside his head passes behind it, as a raised arm does, so it never crosses his face: only
    // the hand shows, clear of the head.
    const shoulder = {x: x + rig.doctor.shoulder[side].x * D, y: pelvis.y + rig.doctor.shoulder[side].y * D};
    const head = {x: x + rig.doctor.head.x * D, y: pelvis.y + rig.doctor.head.y * D};
    const length = (rig.doctor.arm.upper + rig.doctor.arm.fore + rig.doctor.arm.hand) * D;
    const raised = placed !== null && now.unroll > 0.3 && shoulder.y - placed.y > 0.45 * length && Math.abs(placed.x - head.x) < 1.7 * rig.doctor.head.r * D;
    return {
      target: placed,
      unroll: {upper: now.unroll, fore: fore.unroll, hand: hand.unroll},
      shape: now.shape,
      elbow: now.shape === 'point' && now.aim ? 'out' : 'down',
      z: raised ? 'back' : 'front',
      squash: now.shape === 'grip' ? 0.15 : now.squash,
      aim: now.aim,
    };
  };
  const arms = {L: armOf('L'), R: armOf('R')};
  // A point as a design that lifts a whole arm draws it: the pointing arm's unroll, smoothed over eleven frames so it
  // eases in and out (the engine's strike is a quick snap of the forearm), and what it points at. None while a lane
  // button stands: the plush presses it, his hands stay for the ask.
  // Faded out over the ten frames before a button comes and back in over the ten after it goes.
  const gate = Math.min(1, ...acting.buttons.map((entry) => clamp01((f < entry.from ? entry.from - f : f >= entry.to ? f - entry.to + 1 : 0) / 10)));
  const lifted = liftedPoints(acting);
  const liftOf = (side: Side): {amount: number; aim: Point | null} => {
    if (gate <= 0) return {amount: 0, aim: null};
    const at = {x, y: pelvis.y};
    let sum = 0;
    let weights = 0;
    let aim: Point | null = null;
    let nearest = Infinity;
    for (let k = -5; k <= 5; k++) {
      const w = 6 - Math.abs(k);
      const a = armAt(acting.arms[side], f + k, side, at, rig, D, g.clear[side]);
      const pointing = a.shape === 'point' && a.aim !== null && lifted.some((p) => f + k >= p.frame - LIFT_SPAN && f + k <= p.drop + LIFT_SPAN);
      sum += w * (pointing ? clamp(a.unroll, 0, 1.1) : 0);
      weights += w;
      if (pointing && Math.abs(k) < nearest) {
        nearest = Math.abs(k);
        aim = a.aim;
      }
    }
    const amount = (gate * sum) / weights;
    return {amount: amount < 0.002 ? 0 : amount, aim: amount < 0.002 ? null : aim};
  };
  const armLift = {L: liftOf('L'), R: liftOf('R')};

  // ---------------------------------------------------------------- the face
  const happyNow = (face.weights.happy ?? 0) + (face.weights.proud ?? 0) + (face.weights.joy ?? 0);
  const silentSmile = !speaking && mouth.shape === 'closed' && mouth.viseme === 'rest' && happyNow >= 0.45;
  const saccadeHeld = saccade(f, {seed: SEEDS.doctor, range: 0.1});
  const faceState: FaceState = {
    expression: face.weights,
    eyes: {
      x: clamp(eyesLook.x - 0.7 * yaw + saccadeHeld.x, -1, 1),
      y: clamp(0.9 * eyesLook.y + saccadeHeld.y * 0.6, -1, 1),
    },
    blink: f === 0 ? 0 : blinkAt(acting, f),
    mouth: silentSmile ? {shape: 'smile', open: 0, viseme: 'rest'} : {shape: mouth.shape, open: mouth.open, viseme: mouth.viseme},
    accent: {
      brow: clamp((speaking ? 0.15 : 0) + pulses(acting.brow, f), 0, 1),
      bob,
      knit: clamp(pulses(acting.knit, f), 0, 1),
    },
  };

  // ---------------------------------------------------------------- secondary motion
  const coatSwing = clamp(1.6 * inertia(xOf, f, {frequency: 1.4, damping: 0.4}), -12, 12);
  const speed = Math.abs(xOf(f) - xOf(f - 1));

  // ---------------------------------------------------------------- the plush
  const seat = {x: g.seatX, y: g.shelf};
  const plushEyes = {x: seat.x + rig.plush.eyes.x * P, y: seat.y + rig.plush.eyes.y * P};
  const plushLookAt = (t: number): Point => {
    const own = spanLook(acting.plush.looks, t);
    // It watches him while he walks; otherwise its own look, or what he looks at.
    if (walkAt(acting, t) && (!own || own.priority < 5)) return lookFrom(plushEyes, {x: xOf(t), y: g.eyesY});
    if (own) {
      const what = own.look;
      const at = what.kind === 'viewer' ? null : what.kind === 'point' ? what.at : (what.beat.head?.(t) ?? what.fallback);
      return lookFrom(plushEyes, at);
    }
    return lookFrom(plushEyes, gazeAt(acting, t));
  };
  const plushLook = {x: lag((t) => plushLookAt(t).x, f, {frequency: 1.0, damping: 0.7, delay: 8}), y: lag((t) => plushLookAt(t).y, f, {frequency: 1.0, damping: 0.7, delay: 8})};
  const moves = acting.plush.moves.filter((move) => f >= move.from - 3 && f <= move.to + 12);
  const live = (kind: string): {k: number; t: number; dir: number} | null => {
    const move = moves.find((entry) => entry.kind === kind && f >= entry.from && f <= entry.to + 10);
    if (!move) return null;
    // In over ten frames and out over ten: its mitts travel far, so they never jump.
    const into = clamp01((f - move.from) / 10);
    const out = 1 - clamp01((f - move.to) / 10);
    return {k: ease.inOutSine(Math.min(into, out)), t: f - move.from, dir: move.dir ?? 0};
  };
  const perk = live('perk');
  const tiltMove = live('tilt');
  const shrug = live('shrug');
  const clap = live('clap');
  const cheer = live('cheer');
  const nodMove = live('nod');
  const wave = live('wave');
  const glad = live('glad');
  const leanIn = live('lean');
  const plushHead = {
    turn: clamp(0.6 * plushLook.x + (tiltMove ? 0.2 * tiltMove.k : 0), -0.35, 0.35),
    nod: clamp(8 * 0.6 * plushLook.y - (perk ? 5 * perk.k : 0) + (nodMove ? 5 * Math.sin(Math.min(1, nodMove.t / 12) * Math.PI) : 0), -8, 8),
    tilt: clamp((tiltMove ? 10 * tiltMove.k : 0) + (shrug ? 8 * shrug.k : 0) + 1.5 * Math.sin(f / 47), -14, 14),
  };
  // Its arms: the near one in his hand at home, free in its lap when he is away; posed for a clap, a shrug, a cheer.
  const shoulderOf = (side: Side): Point => ({x: seat.x + rig.plush.shoulder[side].x * P, y: seat.y + rig.plush.shoulder[side].y * P});
  const plushArmLength = (rig.plush.arm.upper + rig.plush.arm.fore + rig.plush.arm.mitt) * P;
  const hanging = (side: Side): Point => ({x: shoulderOf(side).x + (side === 'R' ? 0.32 : -0.32) * plushArmLength, y: g.shelf - 22});
  const plushArmAt = (side: Side, t: number): {point: Point; mode: PlushArmState['mode']} => {
    const keys = acting.plush.arms[side];
    const index = lastFrom(keys, t);
    const key = keys[Math.max(0, index)]!;
    const targetOf = (entry: (typeof keys)[number]): Point => (entry.mode === 'free' ? hanging(side) : (entry.target ?? hanging(side)));
    /** Where the arm is at `when` under key `i`: eased from where it was when that key took over, so a change never jumps. */
    const positionAt = (i: number, when: number): Point => {
      const entry = keys[i]!;
      const end = targetOf(entry);
      if (i <= 0 || when >= entry.from + entry.frames) return end;
      const start = positionAt(i - 1, entry.from);
      const k = ease.inOutSine(clamp01((when - entry.from) / entry.frames));
      return {x: lerp(start.x, end.x, k), y: lerp(start.y, end.y, k)};
    };
    if (index <= 0 || t >= key.from + key.frames) return {point: targetOf(key), mode: key.mode};
    return {point: positionAt(index, t), mode: key.mode === 'hug' ? 'hug' : 'posed'};
  };
  const chest = {x: seat.x + 0.05 * g.width.plush, y: seat.y - PLUSH_HEIGHT * 0.52};
  const plushArm = (side: Side): PlushArmState => {
    const base = plushArmAt(side, f);
    let point = base.point;
    let mode = base.mode;
    const out = side === 'R' ? 1 : -1;
    const busyHand = side === 'R' && (mode === 'held' || mode === 'hug');
    // A mitt just let go by him joins a gesture already under way over ten frames, and one he takes leaves it as he
    // takes it: never at once.
    const freed = (() => {
      const keys = acting.plush.arms[side];
      const index = lastFrom(keys, f);
      if (index < 0) return 1;
      const key = keys[index]!;
      const taken = (mode: PlushArmState['mode']): boolean => mode === 'held' || mode === 'hug';
      if (taken(key.mode)) return 1 - clamp01((f - key.from) / Math.max(1, key.frames));
      if (index > 0 && taken(keys[index - 1]!.mode)) return clamp01((f - key.from) / 10);
      return 1;
    })();
    const scaled = <T extends {k: number} | null>(move: T): T => (move ? {...move, k: move.k * freed} : move);
    const clapNow = scaled(clap);
    const cheerNow = scaled(cheer);
    const shrugNow = scaled(shrug);
    if (clapNow && !busyHand) {
      // Three claps: the mitts meet in front of its chest.
      const beat = Math.abs(Math.sin((Math.PI * clapNow.t) / 10));
      point = {x: lerp(point.x, chest.x + out * (6 + 26 * beat), clapNow.k), y: lerp(point.y, chest.y + 10, clapNow.k)};
      mode = 'posed';
    } else if (cheerNow && !busyHand) {
      const bounce = 0.5 + 0.5 * Math.sin((2 * Math.PI * 2 * cheerNow.t) / 30);
      point = {x: lerp(point.x, shoulderOf(side).x + out * 0.34 * plushArmLength, cheerNow.k), y: lerp(point.y, shoulderOf(side).y - 0.4 * plushArmLength - 6 * bounce, cheerNow.k)};
      mode = 'posed';
    } else if (shrugNow && !busyHand) {
      // A shrug: the mitts out to its sides and a little up, palms to the sky, close to its body.
      point = {x: lerp(point.x, shoulderOf(side).x + out * 0.42 * plushArmLength, shrugNow.k), y: lerp(point.y, shoulderOf(side).y + 0.08 * plushArmLength, shrugNow.k)};
      mode = 'posed';
    } else if (wave && side === 'L') {
      const swing = oscillate(f, {start: wave.t <= 0 ? f : f - wave.t, end: f + 1000, frequency: 2, amplitude: 1, fadeIn: 8, fadeOut: 1});
      point = {x: point.x + 10 * swing, y: point.y + 2 * Math.abs(swing)};
      mode = 'posed';
    }
    point = inLane(point, 44)!;
    // A free arm swings when the body moves under it.
    const swing = mode === 'free' ? clamp(2.2 * inertia((t) => plushArmAt(side, t).point.x, f, {frequency: 1.3, damping: 0.27}), -25, 25) : 0;
    return {mode, target: mode === 'free' ? null : point, swing, z: mode === 'hug' ? 'hidden' : side === 'R' ? 'front' : 'back'};
  };
  const hugging = acting.hug.some(([from, to]) => f >= from && f < to);
  const plushMouth: CastState['plush']['face']['mouth'] = glad || (clap && clap.k > 0.3) || (cheer && cheer.k > 0.3) ? 'glad' : perk || tiltMove || shrug ? 'o' : 'smile';
  // Its body acts with it, less than he does: a lean toward what it perks at, a bounce on each clap and cheer.
  const clapBounce = clap ? 0.04 * clap.k * Math.abs(Math.sin((Math.PI * clap.t) / 10)) : 0;
  const cheerBounce = cheer ? 0.06 * cheer.k * Math.abs(Math.sin((2 * Math.PI * 2 * cheer.t) / 30)) : 0;
  const perkBounce = perk ? 0.025 * Math.sin(Math.PI * clamp01(perk.t / 10)) : 0;
  const plushRot = clamp(0.8 * Math.sin(f / 61) + (perk ? 1.6 * perk.dir * perk.k : 0) + (leanIn ? 2 * leanIn.k : 0) + (shrug ? -1.2 * shrug.k : 0), -3, 3);

  // ---------------------------------------------------------------- the lane button of the small subscribe
  const button = acting.buttons.find((entry) => f >= entry.from && f < entry.to) ?? null;
  // The scene of the frame: the last one begun by it (scenes meet; a frame past the last is the last's).
  const scene = plan.scenes.reduce<(typeof plan.scenes)[number] | null>((found, entry) => (entry.from <= f ? entry : found), null);

  const state: CastState = {
    frame: f,
    lane: g.lane,
    floor: g.floor,
    shelf: g.shelf,
    ceiling: g.ceiling,
    order: hugging ? 'hug' : 'plush-behind',
    doctor: {
      at: pelvis,
      scale: D,
      facing,
      head: {turn: headTurn, nod, tilt},
      lean,
      bend,
      breath: clamp01(breathing / 1.2),
      shoulders,
      arms,
      legs,
      follow: {
        coatSwing,
        coatLift: clamp01(speed / 6) * 0.6,
        tufts: clamp(0.08 * inertia(xOf, f, {frequency: 2.2, damping: 0.3}), -1, 1),
        fur: clamp(0.05 * carry, -1, 1),
        ears: clamp01(Math.abs(yaw - clamp(lag(yawTarget, f - 2, {frequency: 1.6, damping: 0.75, delay: 3}), -SILENT_YAW, SILENT_YAW)) * 4),
        tail: clamp(-2 * carry, -20, 20),
      },
      shades: 0,
      handsUp: handsUpAt(acting, f),
      lift: armLift,
      face: faceState,
    },
    plush: {
      at: seat,
      scale: P,
      rot: plushRot,
      lean: leanIn ? 4 * leanIn.k : 0,
      squash: clamp(clapBounce + cheerBounce + perkBounce, 0, 0.08),
      facing: 0.3,
      head: plushHead,
      arms: {L: plushArm('L'), R: plushArm('R')},
      legs: {L: {swing: cheer ? 6 * cheer.k * Math.sin((2 * Math.PI * 2 * cheer.t) / 30) : 0}, R: {swing: cheer ? -6 * cheer.k * Math.sin((2 * Math.PI * 2 * cheer.t) / 30) : 0}},
      face: {look: {x: clamp(plushLook.x - plushHead.turn, -1, 1) * 0.6, y: clamp(plushLook.y, -1, 1) * 0.6}, eyes: 'open', mouth: plushMouth},
      follow: {fur: clamp(plushHead.turn * 0.5, -1, 1), cap: plushHead.tilt * 0.4},
    },
    prop: button ? {kind: 'subscribe', box: button.box, frame: f - button.from, durationInFrames: button.to - button.from, bell: button.bell, tap: button.tap, press: button.press - button.from, ...(button.aside ? {aside: true as const} : {})} : null,
    scene: scene ? {role: scene.role ?? null, frame: f - scene.from, durationInFrames: scene.to - scene.from} : null,
  };
  return state;
}

/** The engine's measures, for the tests: how tall each figure is drawn. */
export const CAST_SIZES = {doctor: DOCTOR_HEIGHT, plush: PLUSH_HEIGHT} as const;

/** Where the plush's speaking pause is, for the tests: whether the narration is between phrases at a frame. */
export const silentAt = (acting: ActingPlan, frame: number): boolean => spanAt(acting.mouth.phrases, frame) === null;

/** The face's turn from the viewer, for the tests: the body's facing plus the head's own turn. */
export const yawOf = (state: CastState): number => state.doctor.facing + state.doctor.head.turn;

/** For the tests: the angle between two directions, in degrees. */
export const degreesBetween = (a: Point, b: Point): number => Math.abs(angleDelta((Math.atan2(a.x, a.y) * 180) / Math.PI, (Math.atan2(b.x, b.y) * 180) / Math.PI));

/** Frames around a point's strike and drop that belong to it, for a design that lifts a whole arm. */
const LIFT_SPAN = 14;
/** The fewest frames between the strikes of two points a whole arm lifts for, and how far from both hands going up. */
const LIFT_EVERY = 240;
const LIFT_CLEAR = 75;

/**
 * The points a design that lifts a whole arm lifts it for: no more than one every eight seconds, and none near the
 * moments both hands go up, so a lifted arm stays an accent and both hands up for "subscribe" stays the big gesture.
 * The others are drawn by the bust's lean alone. Pure: the same points at every frame.
 */
export function liftedPoints(acting: Pick<ActingPlan, 'points' | 'handsUp'>): ActingPlan['points'] {
  const out: ActingPlan['points'] = [];
  for (const point of acting.points) {
    const last = out[out.length - 1];
    if (last && point.frame - last.frame < LIFT_EVERY) continue;
    if (acting.handsUp.some((w) => point.drop + LIFT_SPAN > w.from - LIFT_CLEAR && point.frame - LIFT_SPAN < w.to + LIFT_CLEAR)) continue;
    out.push(point);
  }
  return out;
}

/**
 * How far both hands are up at a frame (`ActingPlan.handsUp`): 0 down, 1 up, a little over 1 just after they arrive
 * (they overshoot and settle). Eased in and out: never a snap.
 */
export function handsUpAt(acting: Pick<ActingPlan, 'handsUp'>, frame: number): number {
  for (const w of acting.handsUp) {
    if (frame <= w.from || frame >= w.to) continue;
    if (frame < w.up) return ease.inOutQuad((frame - w.from) / (w.up - w.from));
    // The overshoot: up past the top and back over the six frames after it arrives.
    if (frame < w.down) return 1 + 0.07 * Math.sin(Math.PI * clamp01((frame - w.up) / 6));
    return 1 - ease.inOutQuad((frame - w.down) / (w.to - w.down));
  }
  return 0;
}
