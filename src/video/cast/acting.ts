/**
 * The acting plan: what the doctor and his plush do through a whole video, worked out once from the board's plan
 * (src/video/scenes/board.ts), the narration's word timings and the figures' measures, as immutable tracks that
 * `castAt` (engine.ts) samples at each frame.
 *
 * The rules are the acting director's (cast-v2/acting.md), computed:
 *  - Blocking. The plush sits fixed at 0.18 of the lane; the doctor's home is beside it at 0.43, holding its mitt.
 *    He moves toward what is being explained when it is more than `MOVE_TRIGGER` px away (at most `MOVE_MAX` px a
 *    move, never past the tether), so that every point is a readable diagonal, and goes home when nothing is named.
 *  - Hands. A point winds up, strikes joint by joint and lands on the beat's frame, overshoots 8 %, holds, then
 *    re-aims or drops. Gestures (present, oops, cheer, invite, question, proud, thumbs-up, wave, the hug) land on
 *    the frames their triggers give.
 *  - Gaze. Where he looks, by priority: a message in flight, the newest beat, the viewer when he asks something.
 *  - Face. A baseline by the scene's role, accents by what happens on the board, micro-acting from the words.
 *  - The plush watches and reacts: it perks, shrugs at a failure, claps, cheers, tilts its head at a question.
 *  - One big move at a time, each ending in a pose held at least `HOLD` frames: a priority scheduler places the
 *    actions and downgrades what does not fit (a point becomes a glance).
 *
 * Variation comes only from `hash01` with fixed seeds. Pure: the plan is a function of its inputs.
 */
import type {Beat, BoardPlan, ScenePlan, Target} from '../scenes/board';
import type {Box, Point} from '../kit/geometry';
import {planMouth, type MouthTrack} from './lipsync';
import {clamp, hash01} from './motion';
import {spanAt, stressFrame, wordWeight} from './speech';
import type {CastRig, Expression, HandShape, Side} from './types';

// ------------------------------------------------------------------------------------------------ constants

/** A pose holds at least this long after it settles, before the same character's next big move. */
export const HOLD = 15;
/** Gap between one character's big move and the other's. */
export const GUARD = 4;
/** Least time between two point strikes. */
export const POINT_GAP = 60;
/** He moves when a focus is more than this far from him, in px. */
export const MOVE_TRIGGER = 180;
/** Most he moves for one beat, in px; more only on an empty board. */
export const MOVE_MAX = 140;
/** Least time between the starts of two moves. */
export const MOVE_GAP = 45;
/** How far beside a box's x he stands, in px. */
export const BESIDE = 70;
/** Most ink gap between him and the plush, in px. */
export const TETHER = 200;
/** Frames without a focus before he goes home. */
export const REST_GAP = 90;
/** His eyes reach a beat's target this long before it lands. */
export const LOOK_LEAD = 3;
/** Frames after the last beat before his eyes come back to the viewer while he speaks. */
export const VIEWER_AFTER = 45;
/** Least time between two of the plush's gestures, except at shared moments. */
export const PLUSH_GAP = 120;
/** How tall the doctor stands and the plush sits, in px of the frame. */
export const DOCTOR_HEIGHT = 300;
export const PLUSH_HEIGHT = 305;
/** The seeds every variation is hashed from: one for each character. */
export const SEEDS = {doctor: 'agentchains-doctor', plush: 'agentchains-plush'} as const;

/** A walk's speed in px a frame, and its start and stop in frames. */
const WALK = {speed: 5, hurry: 7.5, start: 6, stop: 8} as const;
/**
 * How far along a walk of `frames` the pelvis is after `t` frames, 0..1: it speeds up over the walk's start, keeps
 * its pace, and slows to a stop over its last frames (a speed that rises and falls in straight lines, so the
 * position and the speed are both continuous).
 */
export function walkProgress(t: number, frames: number): number {
  if (t <= 0) return 0;
  if (t >= frames) return 1;
  const a = Math.min(WALK.start, frames / 2);
  const d = Math.min(WALK.stop, frames / 2);
  const cruise = frames - a / 2 - d / 2;
  if (t <= a) return (t * t) / (2 * a) / cruise;
  if (t <= frames - d) return (a / 2 + (t - a)) / cruise;
  return 1 - ((frames - t) * (frames - t)) / (2 * d) / cruise;
}

/** The frame of a walk at which the pelvis has gone a share of the way, by bisection on `walkProgress`. */
const walkFrameAt = (share: number, frames: number): number => {
  let lo = 0;
  let hi = frames;
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2;
    if (walkProgress(mid, frames) < share) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

/** The point: wind-up, the held frame, the strike, the overshoot and its settle. */
const POINT = {windup: 6, held: 1, strike: 6, overshoot: 0.08, settle: 10, least: 25, most: 60, reaim: 10, drop: 12} as const;

// ------------------------------------------------------------------------------------------------ types

/**
 * Where a hand goes: nowhere (its rest pose), at a fixed point of the frame (the mitt, the plush in the hug), aimed at
 * a point it cannot touch (a box on the stage: the fingertip goes as far toward it as the arm reaches, from wherever
 * he stands at that frame), or at a place relative to his pelvis (a gesture that goes with him).
 */
export type Reach = {kind: 'rest'} | {kind: 'at'; point: Point} | {kind: 'aim'; at: Point} | {kind: 'body'; dx: number; dy: number};
export type Pose = {reach: Reach; unroll: number; shape: HandShape; squash?: number};
/** A move of an arm: from `from`, it eases from wherever it was to `pose`, which it reaches at `at` and holds. */
export type ArmKey = {from: number; at: number; pose: Pose; curve: 'sine' | 'strike' | 'out' | 'in'};
export type Stride = {foot: Side; from: number; to: number; x0: number; x1: number};
export type Walk = {s: number; e: number; x0: number; x1: number; strides: Stride[]; why: string};
export type GazeKey = {from: number; look: {kind: 'viewer'} | {kind: 'point'; at: Point} | {kind: 'head'; beat: Beat; fallback: Point}};
export type FaceKey = {from: number; weights: Partial<Record<Expression, number>>; tilt: number; nod: number; frames: number};
/** A pulse on a channel: up over `rise` frames from `at`, held `hold`, back over `fall`. */
export type Pulse = {at: number; rise: number; hold: number; fall: number; amount: number};
export type BodyPulse = Pulse & {lean?: number; shoulders?: number; rise_px?: number; bend?: number; scale?: number};
export type PlushMove = {kind: 'perk' | 'shrug' | 'clap' | 'cheer' | 'tilt' | 'nod' | 'wave' | 'glad' | 'lean'; from: number; to: number};
export type PlushArmKey = {from: number; mode: 'free' | 'held' | 'posed' | 'hug'; target: Point | null; frames: number};

export type Geometry = {
  lane: {x: number; y: number; width: number; height: number};
  floor: number;
  scale: {doctor: number; plush: number};
  width: {doctor: number; plush: number};
  seatX: number;
  homeX: number;
  xMin: number;
  xTether: number;
  /** The standing pelvis' height. */
  pelvisY: number;
  /** The hand-hold: where his near hand and the plush's mitt meet, at home. */
  held: Point;
  /** The length of one step, in px, and the frames it takes at a walk. */
  step: number;
  /** His eyes, standing at home. */
  eyesY: number;
};

export type ActingPlan = {
  geometry: Geometry;
  mouth: MouthTrack;
  walks: Walk[];
  arms: Record<Side, ArmKey[]>;
  gaze: GazeKey[];
  faces: FaceKey[];
  brow: Pulse[];
  knit: Pulse[];
  bob: Pulse[];
  nods: Pulse[];
  body: BodyPulse[];
  blinks: Array<{start: number; frames: number}>;
  /** Frames at which he hugs the plush (`order: 'hug'`). */
  hug: Array<[number, number]>;
  /** Waves: the forearm oscillates. */
  waves: Array<{arm: Side; from: number; to: number}>;
  plush: {moves: PlushMove[]; arms: Record<Side, PlushArmKey[]>; looks: GazeKey[]};
  /** Every big move placed, for the tests: who, what, from and to, and the phrase it is part of (its parts flow into each other). A pose held is not a big move: its `what` ends in "hold". */
  big: Array<{who: 'doctor' | 'plush'; what: string; from: number; to: number; group?: string}>;
  /** Every point placed: the beat it lands on and where it aims. */
  points: Array<{frame: number; arm: Side; aim: Point; beat: Beat | null}>;
  /** The primary foci, as the blocking read them, with the mark each asked for. */
  foci: Array<{frame: number; beat: Beat; target: Target; mark: number}>;
  frames: number;
};

// ------------------------------------------------------------------------------------------------ geometry

export function geometryOf(plan: BoardPlan, rig: CastRig): Geometry {
  const lane = plan.lane;
  const w = lane.width;
  const floor = lane.y + lane.height - 10;
  const scale = {doctor: DOCTOR_HEIGHT / rig.doctor.height, plush: PLUSH_HEIGHT / rig.plush.seated};
  const width = {doctor: rig.doctor.width * scale.doctor, plush: rig.plush.width * scale.plush};
  const seatX = lane.x + 0.18 * w;
  const homeX = Math.max(lane.x + 0.43 * w, seatX + width.plush / 2 + width.doctor / 2 + 8);
  const xMin = Math.max(lane.x + 0.36 * w, homeX - 40);
  const xTether = Math.min(lane.x + 0.93 * w, seatX + width.plush / 2 + TETHER + width.doctor / 2);
  const pelvisY = floor - rig.doctor.hip * scale.doctor;
  const shoulder = rig.doctor.shoulder.L;
  const arm = (rig.doctor.arm.upper + rig.doctor.arm.fore + rig.doctor.arm.hand) * scale.doctor;
  // The mitt meets his near hand low, between the two, within easy reach of both.
  const held = {x: homeX + shoulder.x * scale.doctor - 0.28 * arm, y: pelvisY + shoulder.y * scale.doctor + 0.82 * arm};
  const step = 0.55 * (rig.doctor.leg.thigh + rig.doctor.leg.shin) * scale.doctor;
  return {lane, floor, scale, width, seatX, homeX, xMin, xTether, pelvisY, held, step, eyesY: pelvisY + rig.doctor.eyes.y * scale.doctor};
}

// ------------------------------------------------------------------------------------------------ helpers

const centreOf = (box: Box): Point => ({x: box.cx, y: box.cy});
const sorted = <T extends {from: number}>(list: T[]): T[] => list.map((item, index) => ({item, index})).sort((a, b) => a.item.from - b.item.from || a.index - b.index).map((entry) => entry.item);

/** Where a point aimed from `shoulder` at `aim` puts the fingertip: along the line, as far as the arm reaches. */
export function fingertip(shoulder: Point, aim: Point, reach: number): Point {
  const dx = aim.x - shoulder.x;
  const dy = aim.y - shoulder.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const k = Math.min(0.94 * reach, d - 24) / d;
  return {x: shoulder.x + dx * k, y: shoulder.y + dy * k};
}

/** Kinds of target a point can land on: a thing drawn on the board, not the strip's own pieces. */
const POINTABLE = new Set<Target['kind']>(['box', 'group', 'badge', 'row', 'note', 'actor', 'node', 'key', 'lane', 'cell', 'commit', 'pointer', 'card', 'tick', 'line', 'band', 'arc', 'pill']);

/** The beats a point and a move may serve (acting.md section 3). Pulses and badges only when nothing else is near. */
function isPrimary(beat: Beat, all: readonly Beat[]): boolean {
  if (!beat.targets.some((target) => POINTABLE.has(target.kind))) return false;
  switch (beat.does) {
    case 'show':
    case 'highlight':
      return beat.namesBox === true;
    case 'set':
    case 'store':
    case 'fail':
    case 'recover':
    case 'count':
    case 'mark':
    case 'card':
    case 'tick':
    case 'add':
    case 'remove':
    case 'append':
    case 'commit':
    case 'truncate':
      return true;
    case 'note':
      return beat.namesBox === true;
    case 'pulse':
    case 'badge':
      return beat.namesBox === true && !all.some((other) => other !== beat && other.does !== 'pulse' && other.does !== 'badge' && Math.abs(other.frame - beat.frame) <= 45 && isPrimary(other, []));
    default:
      return false;
  }
}

/** The first target of a beat a point lands on. */
const pointTarget = (beat: Beat): Target | null => beat.targets.find((target) => POINTABLE.has(target.kind) && target.kind !== 'arc') ?? beat.targets.find((target) => POINTABLE.has(target.kind)) ?? null;

type Busy = {who: 'doctor' | 'plush'; what: string; from: number; to: number; group?: string};

// ------------------------------------------------------------------------------------------------ the plan

/** The acting plan of a board, for a design's measures. Build it once per board (engine.ts memoises it). */
export function planActing(plan: BoardPlan, rig: CastRig): ActingPlan {
  const g = geometryOf(plan, rig);
  const mouth = planMouth(plan.words, {levels: plan.levels});
  const frames = plan.frames;
  const last = frames - 1;
  const sceneAt = (frame: number): ScenePlan => plan.scenes.find((scene) => frame >= scene.from && frame < scene.to) ?? plan.scenes[plan.scenes.length - 1]!;
  const roleAt = (frame: number): string | undefined => sceneAt(frame).role;
  // The outro starts where the full subscribe card comes; what happens in it is placed after the foci (section 5b).
  const outro = plan.scenes.find((scene) => scene.role === 'outro');
  const outroStart = outro ? outro.from : Infinity;
  const D = g.scale.doctor;
  const shoulderOf = (x: number, side: Side, rise = 0): Point => ({x: x + rig.doctor.shoulder[side].x * D, y: g.pelvisY - rise + rig.doctor.shoulder[side].y * D});
  const armReach = (rig.doctor.arm.upper + rig.doctor.arm.fore + rig.doctor.arm.hand) * D;

  // ---------------------------------------------------------------- the schedule of big moves
  const busy: Busy[] = [];
  const fits = (who: Busy['who'], from: number, to: number, group?: string): boolean =>
    from >= 0 &&
    busy.every((b) => {
      if (group !== undefined && b.group === group) return true;
      const gap = b.who === who ? HOLD : GUARD;
      return to + gap <= b.from || b.to + gap <= from;
    });
  const take = (who: Busy['who'], what: string, from: number, to: number, group?: string): void => {
    busy.push({who, what, from, to, ...(group !== undefined ? {group} : {})});
  };

  // ---------------------------------------------------------------- the words
  const words = mouth.words;
  const sentences = mouth.sentences;
  /** The sentences of a scene, in frames, from the words said in it. */
  const sentencesOf = (scene: ScenePlan) => sentences.filter((sentence) => sentence.from >= scene.speech[0] - 3 && sentence.from < scene.to);
  const wordFrame = (index: number): number => Math.max(0, Math.round(words[index]!.start * 30));

  // ---------------------------------------------------------------- tracks being built
  const arms: Record<Side, ArmKey[]> = {L: [], R: []};
  const gaze: GazeKey[] = [];
  const faces: FaceKey[] = [];
  const brow: Pulse[] = [];
  const knit: Pulse[] = [];
  const bob: Pulse[] = [];
  const nods: Pulse[] = [];
  const body: BodyPulse[] = [];
  const hug: Array<[number, number]> = [];
  const waves: ActingPlan['waves'] = [];
  const plushMoves: PlushMove[] = [];
  const plushArms: Record<Side, PlushArmKey[]> = {L: [{from: 0, mode: 'free', target: null, frames: 1}], R: [{from: 0, mode: 'held', target: g.held, frames: 1}]};
  const plushLooks: GazeKey[] = [];
  const points: ActingPlan['points'] = [];
  const walks: Walk[] = [];
  const blinkAt: number[] = [];
  const avoidBlink: Array<[number, number]> = [[0, 2], [last - 20, last + 1]];

  // He starts at home, holding the mitt with his near hand.
  const HELD_POSE: Pose = {reach: {kind: 'at', point: g.held}, unroll: 1, shape: 'grip'};
  const REST_POSE: Pose = {reach: {kind: 'rest'}, unroll: 0, shape: 'rest'};
  arms.L.push({from: -1, at: 0, pose: HELD_POSE, curve: 'sine'});
  arms.R.push({from: -1, at: 0, pose: REST_POSE, curve: 'sine'});

  // ---------------------------------------------------------------- where he is: walks
  /** His x at a frame from the walks placed so far. */
  const xAt = (frame: number): number => {
    let x = g.homeX;
    for (const walk of walks) {
      if (frame < walk.s) break;
      x = frame >= walk.e ? walk.x1 : walk.x0 + (walk.x1 - walk.x0) * walkProgress(frame - walk.s, walk.e - walk.s);
    }
    return x;
  };
  const flights = plan.beats.filter((beat) => beat.head !== undefined).map((beat) => [beat.frame, beat.until + 4] as const);
  const inFlight = (from: number, to: number): boolean => flights.some(([a, b]) => from < b && to > a);
  /** The frames a walk of `distance` px takes at `speed`. */
  const walkFrames = (distance: number, speed: number = WALK.speed): number => (distance < 60 ? 14 : WALK.start + Math.ceil(distance / speed) + WALK.stop);
  /** The strides of a walk: the feet in turn, each from its plant to the next, so a planted sole never moves. */
  const stridesOf = (s: number, e: number, x0: number, x1: number): Stride[] => {
    const distance = Math.abs(x1 - x0);
    const dir = Math.sign(x1 - x0) || 1;
    const count = Math.max(2, Math.round(distance / g.step));
    const lead: Side = dir > 0 ? 'R' : 'L';
    const trail: Side = lead === 'R' ? 'L' : 'R';
    const half = (rig.doctor.stance * D) / 2;
    const restOf = (foot: Side, x: number): number => x + (foot === 'R' ? half : -half);
    const each = {lead: Math.ceil(count / 2), trail: Math.floor(count / 2)};
    const strides: Stride[] = [];
    const at = {L: restOf('L', x0), R: restOf('R', x0)};
    const done = {L: 0, R: 0};
    // Each step swings while the pelvis covers its share of the way, so a foot lands as the body comes over it.
    for (let i = 0; i < count; i++) {
      const foot = i % 2 === 0 ? lead : trail;
      const total = foot === lead ? each.lead : each.trail;
      done[foot]++;
      const target = restOf(foot, x0) + ((restOf(foot, x1) - restOf(foot, x0)) * done[foot]) / Math.max(1, total);
      const from = s + walkFrameAt(i / count, e - s);
      const to = s + walkFrameAt(Math.min(1, (i + 1) / count), e - s);
      strides.push({foot, from, to: Math.max(from + 3, to), x0: at[foot], x1: target});
      at[foot] = target;
    }
    return strides;
  };
  const placeWalk = (s: number, x1: number, why: string, group?: string, speed: number = WALK.speed): Walk | null => {
    const x0 = xAt(s);
    const distance = Math.abs(x1 - x0);
    if (distance < 24) return null;
    const e = s + walkFrames(distance, speed);
    if (e >= last - 30) return null;
    const walk: Walk = {s, e, x0, x1, strides: stridesOf(s, e, x0, x1), why};
    // Walks never cross one another: one placed later in time than an earlier one moves from where that one ends.
    if (walks.some((other) => other.s < e && other.e > s)) return null;
    walks.push(walk);
    walks.sort((a, b) => a.s - b.s);
    take('doctor', `walk ${why}`, s, e, group);
    // Eyes first, then the head, then the body: he looks where he is going, and blinks on the turn.
    gaze.push({from: s - 2, look: {kind: 'point', at: {x: x1 + Math.sign(x1 - x0) * 160, y: g.eyesY + 20}}});
    blinkAt.push(s);
    // The mitt slips from his hand as he leaves home, and he takes it back as he arrives.
    if (Math.abs(x0 - g.homeX) < 12 && Math.abs(x1 - g.homeX) >= 12) release(s);
    if (Math.abs(x1 - g.homeX) < 12) regrip(e + 2);
    return walk;
  };

  // ---------------------------------------------------------------- the hand-hold
  function release(at: number): void {
    arms.L.push({from: at, at: at + 6, pose: REST_POSE, curve: 'sine'});
    plushArms.R.push({from: at, mode: 'free', target: null, frames: 14});
  }
  function regrip(at: number): void {
    arms.L.push({from: at, at: at + 8, pose: HELD_POSE, curve: 'sine'});
    plushArms.R.push({from: at + 2, mode: 'held', target: g.held, frames: 10});
    plushMoves.push({kind: 'glad', from: at + 2, to: at + 22});
  }
  /** Whether his near hand holds the mitt at a frame, from the keys placed so far. */
  const holding = (frame: number): boolean => {
    let held = true;
    for (const key of arms.L) if (key.from <= frame) held = key.pose.shape === 'grip';
    return held;
  };

  // ---------------------------------------------------------------- faces
  const ROLE_FACE: Record<string, {weights: Partial<Record<Expression, number>>; tilt: number; nod: number}> = {
    hook: {weights: {curious: 0.7}, tilt: 6, nod: -1},
    agenda: {weights: {happy: 0.25}, tilt: 0, nod: 0},
    teach: {weights: {happy: 0.15}, tilt: 0, nod: 0},
    subscribe: {weights: {happy: 0.8}, tilt: -3, nod: -2},
    why: {weights: {curious: 0.45, cool: 0.35}, tilt: 9, nod: -2},
    recap: {weights: {happy: 0.7}, tilt: -3, nod: -2},
    next: {weights: {curious: 0.8}, tilt: 7, nod: -2},
    outro: {weights: {happy: 0.85}, tilt: -3, nod: -2},
  };
  const FACES: Record<string, {weights: Partial<Record<Expression, number>>; tilt: number; nod: number}> = {
    curious: {weights: {curious: 1}, tilt: 8, nod: -2},
    curiousLight: {weights: {curious: 0.4}, tilt: 4, nod: -1},
    surprised: {weights: {surprised: 1}, tilt: 0, nod: -4},
    worried: {weights: {worried: 1}, tilt: 5, nod: 3},
    happy: {weights: {happy: 1}, tilt: -4, nod: -3},
    proud: {weights: {proud: 1}, tilt: -7, nod: -9},
    thinking: {weights: {curious: 0.45, cool: 0.35}, tilt: 9, nod: -2},
    excited: {weights: {joy: 0.6, surprised: 0.3}, tilt: -3, nod: -5},
  };
  for (const scene of plan.scenes) {
    const base = ROLE_FACE[scene.role ?? 'teach'] ?? ROLE_FACE.teach!;
    faces.push({from: scene.from, ...base, frames: 12});
  }
  /** An accent laid over the scene's face: in over `rise` frames, held, then back to the scene's face. */
  const accent = (name: keyof typeof FACES, at: number, rise: number, hold: number, fall = 12): void => {
    const face = FACES[name]!;
    faces.push({from: at, ...face, frames: rise});
    const back = ROLE_FACE[sceneAt(at + rise + hold).role ?? 'teach'] ?? ROLE_FACE.teach!;
    faces.push({from: at + rise + hold, ...back, frames: fall});
  };

  // ---------------------------------------------------------------- arms
  const free: Side = 'R';
  /** The arm that points at `aim` from `x`: the one on its side, the far one when the near one would cross the face. */
  const armFor = (x: number, aim: Point): Side => (aim.x >= x - 10 ? 'R' : 'L');
  /**
   * The actions placed before the walks (the hook's reveal, the subscribe) reserve their time at once but choose
   * their arm only once it is known where he stands then: these run after the walks are placed.
   */
  const deferred: Array<() => void> = [];
  /**
   * Place a point: wind-up, held frame, strike landing on `frame`, settle. Returns its end, or null when it does not
   * fit. `then` is handed the arm it points with, once it is chosen: at once, or after the walks when `defer` is set.
   */
  const pointAt = (
    frame: number,
    aim: Point,
    beat: Beat | null,
    options: {group?: string; overshoot?: number; strike?: number; hold?: number; why: string; check?: boolean; defer?: boolean; then?: (arm: Side) => void},
  ): {end: number} | null => {
    const strike = options.strike ?? POINT.strike;
    const start = frame - strike - POINT.held - POINT.windup;
    const settle = frame + POINT.settle;
    if (options.check !== false && !fits('doctor', start, settle, options.group)) return null;
    take('doctor', `point ${options.why}`, start, settle, options.group);
    const materialise = (): void => {
      const x = xAt(frame);
      const arm = armFor(x, aim);
      const dir = {x: aim.x - x, y: aim.y - g.pelvisY};
      const reachUp = Math.abs(Math.atan2(dir.x, -dir.y)) < (12 * Math.PI) / 180;
      // If the hand that points holds the mitt, it lets go first and takes it back after.
      if (arm === 'L' && holding(start)) release(start - 4);
      const keys = arms[arm];
      const aimed: Reach = {kind: 'aim', at: aim};
      keys.push({from: start, at: start + POINT.windup, pose: {reach: aimed, unroll: -0.14, shape: 'point'}, curve: 'sine'});
      keys.push({from: frame - strike, at: frame, pose: {reach: aimed, unroll: 1 + (options.overshoot ?? POINT.overshoot), shape: 'point'}, curve: 'strike'});
      keys.push({from: frame, at: settle, pose: {reach: aimed, unroll: 1, shape: 'point'}, curve: 'out'});
      // The body dips and coils away on the wind-up, and rises onto the toes for a box straight up.
      body.push({at: start, rise: POINT.windup, hold: 1, fall: strike + 4, amount: 1, rise_px: -3, bend: arm === 'R' ? -3 : 3});
      // Up there: onto his toes, his head tipped back.
      if (reachUp) {
        body.push({at: frame - strike, rise: strike, hold: (options.hold ?? 30) - 4, fall: 10, amount: 1, rise_px: 4});
        nods.push({at: frame - strike, rise: strike, hold: (options.hold ?? 30) - 4, fall: 10, amount: -6});
      }
      points.push({frame, arm, aim, beat});
      options.then?.(arm);
    };
    gaze.push({from: start - LOOK_LEAD, look: {kind: 'point', at: aim}});
    if (options.defer) deferred.push(materialise);
    else materialise();
    return {end: settle};
  };
  /** Bring an arm down to its ready pose: the mitt again at home, relaxed elsewhere. */
  const dropArm = (arm: Side, from: number): void => {
    const home = Math.abs(xAt(from) - g.homeX) < 12;
    if (arm === 'L' && home) {
      arms.L.push({from, at: from + POINT.drop, pose: HELD_POSE, curve: 'sine'});
      plushArms.R.push({from: from + 2, mode: 'held', target: g.held, frames: 10});
    } else {
      arms[arm].push({from, at: from + POINT.drop, pose: REST_POSE, curve: 'sine'});
    }
  };
  /**
   * A hand gesture on the free arm: in, held, out, one phrase that fits as a whole. Only the outro's own gestures
   * come near the outro, whose walk home must not be crowded.
   */
  const gesture = (arm: Side, from: number, at: number, until: number, out: number, pose: Pose, what: string, group?: string, check = true): boolean => {
    const phrase = group ?? `${what} ${from}`;
    if (check && (!fits('doctor', from, until + out, phrase) || until + out + HOLD > outroStart - 40)) return false;
    take('doctor', what, from, at + 1, phrase);
    // The pose is held to `until`: nothing else moves him meanwhile.
    if (until > at + 1) take('doctor', `${what} hold`, at + 1, until, phrase);
    arms[arm].push({from, at, pose, curve: 'sine'});
    take('doctor', `${what} out`, until, until + out, phrase);
    if (arm === 'L' && Math.abs(xAt(until) - g.homeX) < 12) {
      arms.L.push({from: until, at: until + out, pose: HELD_POSE, curve: 'sine'});
    } else {
      arms[arm].push({from: until, at: until + out, pose: REST_POSE, curve: 'sine'});
    }
    return true;
  };
  /** A hand at a place relative to his pelvis. */
  const body_ = (dx: number, dy: number): Reach => ({kind: 'body', dx, dy});

  // ================================================================ 1. the hook: question, reveal
  const hookScene = plan.scenes.find((scene) => scene.role === 'hook');
  if (hookScene) {
    const said = sentencesOf(hookScene);
    if (said.length > 0) {
      const question = said[0]!;
      // Curious brows on its opening word, puzzled over its second half.
      brow.push({at: question.from, rise: 3, hold: 6, fall: 8, amount: 0.3});
      const half = Math.round((question.from + question.to) / 2);
      faces.push({from: half, weights: {curious: 0.75, worried: 0.25}, tilt: 9, nod: -1, frames: Math.max(8, question.to - half)});
      plushMoves.push({kind: 'tilt', from: question.to + 6, to: question.to + 30});
    }
    if (said.length >= 2) {
      const reveal = said[said.length - 1]!;
      const invite = said.length >= 3 && said[said.length - 2]!.end === '?' ? said[said.length - 2]! : null;
      const H0 = reveal.from;
      if (invite) {
        // The invite: to the viewer, leaning in, an open palm; its palm drawing back is the reveal's wind-up.
        const W0 = invite.from;
        gaze.push({from: W0 - 4, look: {kind: 'viewer'}});
        faces.push({from: W0 - 2, weights: {curious: 0.6, happy: 0.4}, tilt: 4, nod: 2, frames: 6});
        body.push({at: W0, rise: 10, hold: Math.max(0, invite.to - W0), fall: 10, amount: 1, lean: 4, scale: 0.02});
        if (fits('doctor', W0 - 4, invite.to + 4, 'hook')) {
          take('doctor', 'invite', W0 - 4, invite.to + 4, 'hook');
          arms.R.push({from: W0 - 4, at: W0 + 10, pose: {reach: body_(40, -60), unroll: 0.8, shape: 'open'}, curve: 'sine'});
        }
        plushLooks.push({from: W0 + 4, look: {kind: 'viewer'}});
      }
      // The reveal lands on H0, on what the board shows then (a link it lights up too), or on the hook's first box.
      const revealed = (beat: Beat): Target | null => pointTarget(beat) ?? beat.targets.find((t) => t.kind === 'arrow') ?? null;
      const shown = plan.beats.find((beat) => beat.frame >= H0 - 2 && beat.frame <= H0 + 20 && revealed(beat) !== null);
      const subject = plan.beats.find((beat) => beat.scene === hookScene.index && pointTarget(beat) !== null);
      const target = (shown && revealed(shown)) ?? (subject && pointTarget(subject));
      if (target) {
        const end = Math.max(H0 + 30, reveal.to + 15);
        const placed = pointAt(H0, centreOf(target.box), shown ?? subject ?? null, {group: 'hook', overshoot: 0.1, strike: 5, why: 'reveal', check: true, defer: true, then: (arm) => dropArm(arm, end)});
        if (placed) {
          accent('excited', H0, 5, Math.max(10, reveal.to - H0), 12);
          take('doctor', 'reveal hold', H0 + POINT.settle, end, 'hook');
          take('doctor', 'reveal drop', end, end + POINT.drop);
          blinkAt.push(end + 3);
        }
        plushMoves.push({kind: 'perk', from: H0 + 6, to: H0 + 14});
      }
      avoidBlink.push([H0 - 6, H0 + 6]);
    }
    // Frame 0: he and the plush turn to the first box as it draws on.
    const first = plan.beats.find((beat) => beat.scene === hookScene.index && pointTarget(beat) !== null);
    gaze.push({from: 0, look: {kind: 'viewer'}});
    if (first) gaze.push({from: 2, look: {kind: 'point', at: centreOf(pointTarget(first)!.box)}});
    plushMoves.push({kind: 'perk', from: 0, to: 8});
  }

  // ================================================================ 2. the small subscribe: point up at the button, thumbs-up on the press
  for (const window of plan.subscribe) {
    if (window.size !== 'small') continue;
    const button = {x: window.box.cx, y: window.box.cy};
    const landing = window.from + 8;
    accent('excited', window.from + 1, 5, 6, 8);
    faces.push({from: window.from + 20, ...FACES.happy!, frames: 6});
    const end = Math.min(window.from + window.durationInFrames - 2, window.press + 34);
    const placed = pointAt(landing, button, null, {
      group: 'subscribe',
      why: 'subscribe',
      check: true,
      defer: true,
      then: (arm) => {
        // At the press the pointing hand turns into a thumbs-up, with a little pump.
        arms[arm].push({from: window.press - 4, at: window.press, pose: {reach: body_(arm === 'R' ? 84 : -84, -96), unroll: 1, shape: 'thumbsUp'}, curve: 'out'});
        dropArm(arm, end);
      },
    });
    if (placed) {
      take('doctor', 'thumbs-up', window.press - 4, window.press + 2, 'subscribe');
      body.push({at: window.press, rise: 4, hold: 4, fall: 10, amount: 1, rise_px: 5});
      take('doctor', 'subscribe hold', window.press + 2, end, 'subscribe');
      take('doctor', 'subscribe drop', end, end + POINT.drop);
    }
    gaze.push({from: window.from + 1, look: {kind: 'point', at: button}});
    gaze.push({from: window.press + 4, look: {kind: 'viewer'}});
    plushMoves.push({kind: 'clap', from: window.press + 4, to: window.press + 34});
    plushLooks.push({from: window.from + 3, look: {kind: 'point', at: button}});
    avoidBlink.push([window.press - 6, window.press + 4]);
  }

  // ================================================================ 4. the beats: oops on a failure
  const primaries = plan.beats.filter((beat) => beat.frame < outroStart && isPrimary(beat, plan.beats));
  const failures = plan.beats.filter((beat) => beat.outcome === 'fail' && beat.frame < outroStart);
  let lastShrug = -Infinity;
  for (const beat of failures) {
    const cross = beat.head ? beat.until : beat.frame;
    // Surprised for three frames, then worried: about forty frames in all.
    accent('surprised', cross, 3, 0, 6);
    faces.push({from: cross + 3, ...FACES.worried!, frames: 6});
    faces.push({from: cross + 40, ...(ROLE_FACE[sceneAt(cross + 40).role ?? 'teach'] ?? ROLE_FACE.teach!), frames: 12});
    knit.push({at: cross + 2, rise: 4, hold: 24, fall: 12, amount: 0.35});
    // Shoulders up, a lean back; a hand up palm out if it is free and the moment is.
    body.push({at: cross, rise: 8, hold: 12, fall: 12, amount: 1, shoulders: 6, lean: -3});
    if (fits('doctor', cross, cross + 9)) gesture(free, cross, cross + 8, cross + 20, 12, {reach: body_(80, -86), unroll: 0.85, shape: 'open'}, 'oops');
    if (cross - lastShrug >= PLUSH_GAP) {
      plushMoves.push({kind: 'shrug', from: cross + 6, to: cross + 34});
      lastShrug = cross;
    }
    avoidBlink.push([cross - 2, cross + 10]);
  }

  // The why: a scene of that role, or the one question asked just before the recap. He thinks it over, a hand at his chin.
  const recapIndex = plan.scenes.findIndex((scene) => scene.role === 'recap');
  const whyScene = plan.scenes.find(
    (scene) => (scene.role as string | undefined) === 'why' || (recapIndex > 0 && scene.index === recapIndex - 1 && sentencesOf(scene).length === 1 && sentencesOf(scene)[0]!.end === '?'),
  );
  // ================================================================ 5. moves and points at the primary foci
  const foci: ActingPlan['foci'] = [];
  let lastStrike = -Infinity;
  let lastMoveStart = -Infinity;
  let lastNamed = 0;
  const lastWalkEnd = (): number => walks[walks.length - 1]?.e ?? -Infinity;
  /** Home, when nothing is named for a while: in the first free window after `after`, ending by `before`. */
  const restBetween = (after: number, before: number): void => {
    if (before - after < REST_GAP + 30) return;
    const from = Math.max(after + 40, lastWalkEnd() + HOLD);
    if (Math.abs(xAt(from) - g.homeX) <= 24) return;
    const frames = walkFrames(Math.abs(xAt(from) - g.homeX));
    for (let s = from; s + frames < before; s += 2) {
      if (inFlight(s, s + frames) || !fits('doctor', s, s + frames)) continue;
      placeWalk(s, g.homeX, 'home');
      return;
    }
  };
  /** Home in a window, if he is away and a walk fits there: on the empty board before the why, for one. */
  const goHomeWithin = (from: number, by: number, why: string): Walk | null => {
    if (Math.abs(xAt(from) - g.homeX) <= 24) return null;
    const frames = walkFrames(Math.abs(xAt(from) - g.homeX));
    for (let s = Math.max(from, lastWalkEnd() + HOLD); s + frames <= by; s++) {
      if (inFlight(s, s + frames) || !fits('doctor', s, s + frames)) continue;
      return placeWalk(s, g.homeX, why);
    }
    return null;
  };
  let homeForWhy: Walk | null = null;
  let whyDone = !whyScene;
  for (let i = 0; i < primaries.length; i++) {
    const beat = primaries[i]!;
    const target = pointTarget(beat);
    if (!target) continue;
    const F = beat.frame;
    // The why is thought over at home: he goes home as the board empties before it, and neither walks nor points in it.
    if (whyScene && !whyDone && F >= whyScene.from - 30) {
      whyDone = true;
      homeForWhy = goHomeWithin(Math.max(lastNamed + 20, whyScene.from - 60), whyScene.from + 24, 'home for the why');
    }
    if (whyScene && F >= whyScene.from && F < whyScene.to) {
      gaze.push({from: F - LOOK_LEAD, look: {kind: 'point', at: centreOf(target.box)}});
      continue;
    }
    restBetween(lastNamed, F - 45);
    lastNamed = F;
    const aim = centreOf(target.box);
    const x = xAt(F - 1);
    // Where he would stand: beside the box on his own side of it, or on a stacked column's open side.
    const ahead = primaries.slice(i, i + 6).filter((other) => other.frame <= F + 150).map(pointTarget).filter((t): t is Target => t !== null);
    const column = ahead.filter((other) => Math.abs(other.box.cx - target.box.cx) < target.box.w / 2 && other.kind === 'box');
    const markOf = (t: Target): number => clamp(t.box.cx - Math.sign(t.box.cx - x || 1) * BESIDE, g.xMin, g.xTether);
    let mark = column.length >= 2 ? clamp(target.box.cx + 0.3 * g.lane.width, g.xMin, g.xTether) : markOf(target);
    // One move for what comes soon on the same side.
    const soon = primaries.slice(i, i + 5).filter((other) => other.frame <= F + 120).map(pointTarget).filter((t): t is Target => t !== null).map(markOf).filter((m) => Math.sign(m - x) === Math.sign(mark - x));
    if (soon.length > 1) mark = soon.sort((a, b) => a - b)[Math.floor(soon.length / 2)]!;
    foci.push({frame: F, beat, target, mark});
    const far = Math.abs(aim.x - x) > MOVE_TRIGGER || column.length >= 2;
    const scene = plan.scenes[beat.scene]!;
    // On an empty board before the scene's picture comes in he may go the whole way; otherwise MOVE_MAX.
    const emptyBoard = F - scene.enters[0] < 40;
    const wanted = emptyBoard ? mark : x + clamp(mark - x, -MOVE_MAX, MOVE_MAX);
    let moved = false;
    if (far && Math.abs(wanted - x) >= 24 && F - lastMoveStart >= MOVE_GAP) {
      // The latest walk that ends by F - 15, clear of flights and of the other big moves.
      const frames = walkFrames(Math.abs(wanted - x));
      const earliest = Math.max(lastMoveStart + MOVE_GAP, scene.from - 30, lastWalkEnd() + HOLD, 1);
      for (let s = F - 15 - frames; s >= earliest; s--) {
        const e = s + frames;
        if (inFlight(s, e) || !fits('doctor', s, e)) continue;
        if (placeWalk(s, wanted, `to ${target.id} at ${F}`)) {
          moved = true;
          lastMoveStart = s;
        }
        break;
      }
    }
    // The point: on the beat, no closer than POINT_GAP to the last one.
    if (F - lastStrike < POINT_GAP) {
      gaze.push({from: F - LOOK_LEAD, look: {kind: 'point', at: aim}});
      nods.push({at: F, rise: 4, hold: 2, fall: 8, amount: 4});
      continue;
    }
    const nextPrimary = primaries[i + 1];
    const holdTo = Math.max(F + POINT.least, Math.min(F + POINT.most, (nextPrimary?.frame ?? Infinity) - 10));
    let pointed: Side = 'R';
    const placed = pointAt(F, aim, beat, {why: target.id, ...(moved ? {group: `move ${F}`} : {}), hold: holdTo - F, then: (arm) => (pointed = arm)});
    if (!placed) {
      // A glance and a chin-point instead.
      gaze.push({from: F - LOOK_LEAD, look: {kind: 'point', at: aim}});
      nods.push({at: F, rise: 4, hold: 2, fall: 8, amount: 4});
      continue;
    }
    lastStrike = F;
    // What the doctor does next with his hands, if it is already placed (the hook's reveal, the subscribe): a point
    // followed soon by another arm move keeps the arm up and flows into it, as one followed soon by a point re-aims.
    const nextArm = busy
      .filter((b) => b.who === 'doctor' && b.from >= holdTo && /^(point|invite|thumbs|gesture|oops|cheer|question)/.test(b.what))
      .sort((a, b) => a.from - b.from)[0];
    const flowsInto = nextArm !== undefined && nextArm.from - holdTo <= 30;
    const reaim = flowsInto || (nextPrimary !== undefined && nextPrimary.frame - holdTo <= 30 && nextPrimary.frame - F >= POINT_GAP);
    take('doctor', 'point hold', F + POINT.settle, flowsInto ? nextArm.from : holdTo, `point ${F}`);
    if (!reaim) {
      // It drops at the end of its hold, or at the first moment after it when nothing else is moving.
      for (let t = holdTo; t <= holdTo + 90; t++) {
        if (!fits('doctor', t, t + POINT.drop, `point ${F}`)) continue;
        dropArm(pointed, t);
        take('doctor', 'drop', t, t + POINT.drop, `point ${F}`);
        break;
      }
    }
    // The face: curious at a box shown, by the colour of a highlight, happy at a tick.
    if (beat.does === 'set') accent('curious', F, 3, 10, 10);
    else if (beat.does === 'show') accent('curiousLight', F, 3, 10, 10);
    else if (beat.does === 'highlight' || beat.does === 'note') {
      const byColour = beat.color === 'red' ? 'worried' : beat.color === 'green' ? 'happy' : beat.color === 'cyan' ? 'excited' : beat.color === 'blue' ? 'curious' : null;
      if (byColour) accent(byColour, F, 6, 30, 12);
      else brow.push({at: F, rise: 6, hold: 20, fall: 12, amount: 0.3});
    } else if (beat.does === 'tick') accent('happy', F, 6, 24, 12);
    avoidBlink.push([F - 6, F + 10]);
    plushLooks.push({from: F + 6, look: {kind: 'point', at: aim}});
  }

  if (whyScene && !whyDone) homeForWhy = goHomeWithin(Math.max(lastNamed + 20, whyScene.from - 60), whyScene.from + 24, 'home for the why');
  // The last stretch before the outro: home if nothing is named for a while.
  restBetween(lastNamed, Math.min(outroStart, last - 30) - 15);

  // ================================================================ 5b. the outro: home, the hug, the wave, the name
  if (outro) {
    const said = sentencesOf(outro);
    const firstWord = said[0]?.from ?? outro.speech[0];
    // He goes home if he is away, at the outro's start.
    if (Math.abs(xAt(outro.from) - g.homeX) > 12) placeWalk(outro.from, g.homeX, 'outro home', 'outro');
    const hugFrom = Math.max(firstWord + 3, (walks.find((walk) => walk.why === 'outro home')?.e ?? 0) + 4);
    const hugTo = hugFrom + 42;
    hug.push([hugFrom, hugTo]);
    take('doctor', 'hug', hugFrom, hugTo, 'outro');
    arms.L.push({from: hugFrom, at: hugFrom + 12, pose: {reach: {kind: 'at', point: {x: g.seatX + g.width.plush * 0.18, y: g.pelvisY - 70}}, unroll: 1, shape: 'open'}, curve: 'sine'});
    arms.L.push({from: hugTo - 10, at: hugTo, pose: HELD_POSE, curve: 'sine'});
    plushArms.R.push({from: hugFrom + 2, mode: 'hug', target: {x: g.homeX + g.width.doctor * 0.3, y: g.pelvisY - 70}, frames: 12});
    plushArms.R.push({from: hugTo - 10, mode: 'held', target: g.held, frames: 10});
    plushMoves.push({kind: 'lean', from: hugFrom, to: hugTo});
    plushMoves.push({kind: 'glad', from: hugFrom + 2, to: hugTo + 10});
    faces.push({from: hugFrom, weights: {happy: 0.55, joy: 0.35}, tilt: -6, nod: -2, frames: 8});
    body.push({at: hugFrom, rise: 12, hold: 20, fall: 10, amount: 1, lean: 3, bend: -4});
    // The air tap on the full card's press, the thumb to his chest on the channel's name, then both wave to the end.
    const card = plan.subscribe.find((window) => window.size === 'full');
    const waveFrom = hugTo + 2;
    let waveStart = waveFrom;
    if (card && card.press > hugTo + 10 && card.press < last - 40) {
      gesture(free, card.press - 6, card.press, card.press + 4, 8, {reach: body_(90, -150), unroll: 1.05, shape: 'point'}, 'gesture air tap', 'outro', false);
      waveStart = Math.max(waveStart, card.press + 14);
    }
    const nameAt = findName(words, outro);
    if (nameAt) {
      const [from, to] = [wordFrame(nameAt[0]), Math.round(words[nameAt[1]]!.end * 30)];
      if (from > waveStart + 10) {
        gesture(free, from - 8, from, to, 10, {reach: body_(4, -64), unroll: 1, shape: 'thumbsUp'}, 'gesture name', 'outro', false);
        faces.push({from, ...FACES.proud!, frames: 10});
        faces.push({from: to + 2, ...FACES.happy!, frames: 10});
        plushLooks.push({from: from + 4, look: {kind: 'point', at: {x: g.homeX, y: g.eyesY}}});
        waveStart = Math.max(waveStart, to + 12);
      }
    }
    const lastSentence = said[said.length - 1];
    const finalWave = Math.max(waveStart, Math.min(lastSentence?.from ?? waveStart, last - 60));
    take('doctor', 'wave', finalWave, finalWave + 11, 'outro');
    arms[free].push({from: finalWave, at: finalWave + 11, pose: {reach: body_(86, -138), unroll: 1, shape: 'wave'}, curve: 'sine'});
    waves.push({arm: free, from: finalWave + 8, to: frames + 30});
    // Its far mitt up beside its head, the forearm raised, the elbow kept in by its side.
    plushArms.L.push({from: finalWave + 6, mode: 'posed', target: {x: g.seatX + rig.plush.shoulder.L.x * g.scale.plush + 12, y: g.floor + rig.plush.shoulder.L.y * g.scale.plush - 90}, frames: 8});
    plushMoves.push({kind: 'wave', from: finalWave + 14, to: frames + 30});
    gaze.push({from: outro.from, look: {kind: 'viewer'}});
    plushLooks.push({from: firstWord, look: {kind: 'viewer'}});
    avoidBlink.push([last - 20, last + 1]);
  }

  // The points placed before the walks choose their arm now that it is known where he stands.
  for (const run of deferred) run();

  // ================================================================ 6. arrivals: a nod and a small cheer on what lands well
  let lastCheer = -Infinity;
  const payoff = (() => {
    const end = plan.scenes.find((scene) => scene.role === 'recap')?.from ?? outroStart;
    const oks = plan.beats.filter((beat) => beat.outcome === 'ok' && beat.does !== 'subscribe' && beat.frame < end);
    return oks[oks.length - 1] ?? null;
  })();
  for (const beat of plan.beats) {
    if (beat.outcome !== 'ok' || beat.does === 'subscribe' || beat.frame >= outroStart) continue;
    const arrival = beat.head ? beat.until : beat.frame;
    nods.push({at: arrival, rise: 5, hold: 0, fall: 7, amount: 7});
    if (beat === payoff) nods.push({at: arrival + 12, rise: 5, hold: 0, fall: 7, amount: 6});
    accent('happy', arrival, 6, 30, 12);
    if (arrival - lastCheer >= 90 && fits('doctor', arrival + 4, arrival + 14)) {
      const thumbs = hash01(beat.listed ?? arrival, SEEDS.doctor) < 0.5;
      const pose: Pose = thumbs ? {reach: body_(82, -90), unroll: 1, shape: 'thumbsUp'} : {reach: body_(76, -110), unroll: 1, shape: 'fist'};
      if (gesture(free, arrival + 4, arrival + 12, arrival + 22, 10, pose, 'cheer')) lastCheer = arrival;
    }
    plushMoves.push({kind: beat === payoff ? 'cheer' : 'nod', from: arrival + 4, to: arrival + (beat === payoff ? 40 : 16)});
  }

  // ================================================================ 7. questions to the viewer, the why, the recap's pride
  if (whyScene) {
    const said = sentencesOf(whyScene);
    const lastWord = said.length > 0 ? wordFrame(said[said.length - 1]!.last) : whyScene.speech[1];
    const start = Math.max(whyScene.from + 4, (homeForWhy?.e ?? 0) + 6);
    faces.push({from: start, ...FACES.thinking!, frames: 12});
    faces.push({from: whyScene.speech[1] + 12, ...(ROLE_FACE[sceneAt(whyScene.speech[1] + 12).role ?? 'teach'] ?? ROLE_FACE.teach!), frames: 12});
    // His eyes go up and away, toward his plush, then come back to the board, and to the viewer on the last word.
    gaze.push({from: start, look: {kind: 'point', at: {x: g.seatX, y: g.lane.y - 260}}});
    gaze.push({from: start + 20, look: {kind: 'viewer'}});
    gaze.push({from: lastWord - 2, look: {kind: 'viewer'}});
    brow.push({at: lastWord - 2, rise: 4, hold: 10, fall: 10, amount: 0.4});
    gesture(free, start, start + 12, whyScene.speech[1] + 12, 12, {reach: body_(14, -70), unroll: 1, shape: 'fist'}, 'thinking');
    plushMoves.push({kind: 'tilt', from: start + 6, to: whyScene.speech[1] + 6});
  }
  for (const sentence of sentences) {
    if (sentence.end !== '?' || sentence.from < (hookScene?.to ?? 0) || sentence.from >= outroStart) continue;
    if (whyScene && sentence.from >= whyScene.from && sentence.from < whyScene.to) continue;
    const lastWord = wordFrame(sentence.last);
    gaze.push({from: lastWord - 4, look: {kind: 'viewer'}});
    faces.push({from: lastWord - 2, ...FACES.curious!, frames: 6});
    faces.push({from: sentence.to + 10, ...(ROLE_FACE[sceneAt(sentence.to + 10).role ?? 'teach'] ?? ROLE_FACE.teach!), frames: 12});
    body.push({at: lastWord - 2, rise: 8, hold: Math.max(0, sentence.to - lastWord + 6), fall: 10, amount: 1, lean: 3, scale: 0.02});
    if (fits('doctor', lastWord - 4, lastWord + 8)) gesture(free, lastWord - 4, lastWord + 4, sentence.to + 10, 10, {reach: body_(62, -40), unroll: 0.8, shape: 'open'}, 'question');
    plushMoves.push({kind: 'tilt', from: lastWord + 6, to: sentence.to + 24});
    plushLooks.push({from: lastWord + 2, look: {kind: 'viewer'}});
    avoidBlink.push([lastWord - 6, lastWord + 6]);
  }
  const recap = plan.scenes.find((scene) => scene.role === 'recap');
  if (recap) {
    const ticks = plan.beats.filter((beat) => beat.scene === recap.index && (beat.does === 'tick' || beat.does === 'takeaway'));
    const proudAt = (ticks[ticks.length - 1]?.frame ?? recap.from + 60) + 10;
    if (proudAt < recap.to - 20) {
      faces.push({from: proudAt, ...FACES.proud!, frames: 10});
      body.push({at: proudAt, rise: 10, hold: Math.max(0, recap.to - proudAt - 22), fall: 12, amount: 1, scale: 0.04, lean: -2});
      plushMoves.push({kind: 'cheer', from: proudAt + 4, to: proudAt + 40});
    }
    for (const beat of ticks) if (beat.does === 'tick') plushMoves.push({kind: 'nod', from: beat.frame + 4, to: beat.frame + 16});
  }

  // ================================================================ 9. the voice: micro-acting from the words
  let lastStress = -Infinity;
  const NEGATIONS = new Set(['not', 'never', 'no', 'nothing', "can't", 'cannot', "won't", 'only', 'but', "doesn't", "don't", "isn't"]);
  const QUESTION_WORDS = new Set(['why', 'how', 'what', 'who', 'which', 'where', 'can', 'could']);
  const NUMBERS = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|hundred)$/;
  words.forEach((word, index) => {
    const text = word.text.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
    const at = wordFrame(index);
    if (NEGATIONS.has(text)) knit.push({at, rise: 3, hold: Math.max(2, Math.round((word.spokenEnd - word.start) * 30)), fall: 8, amount: 0.3});
    const opens = index === 0 || /[.?!।]$/.test(words[index - 1]!.text);
    if (opens && QUESTION_WORDS.has(text)) brow.push({at, rise: 3, hold: 6, fall: 8, amount: 0.3});
    if (NUMBERS.test(text)) bob.push({at, rise: 3, hold: 0, fall: 6, amount: 2});
    const weight = wordWeight(mouth, index);
    if (weight >= 0.6) {
      const peak = stressFrame(mouth, index);
      if (peak - lastStress >= 12) {
        brow.push({at: peak - 3, rise: 3, hold: 0, fall: 8, amount: 0.25 * weight});
        bob.push({at: peak - 4, rise: 4, hold: 0, fall: 6, amount: 2.5 * weight});
        lastStress = peak;
      }
    }
  });
  // A breath before speaking after a silence.
  for (let p = 0; p < mouth.phrases.length; p++) {
    const phrase = mouth.phrases[p]!;
    const before = p === 0 ? -Infinity : mouth.phrases[p - 1]!.to;
    if (phrase.from - before >= 12) {
      body.push({at: phrase.from - 8, rise: 6, hold: 0, fall: 14, amount: 1, scale: 0.006});
      brow.push({at: phrase.from - 6, rise: 6, hold: 0, fall: 8, amount: 0.1});
    }
  }
  // Talking beats: an open palm on a stressed word, in long stretches with nothing else.
  let lastBeatGesture = -Infinity;
  words.forEach((word, index) => {
    if (wordWeight(mouth, index) < 0.8) return;
    const peak = stressFrame(mouth, index);
    if (peak - lastBeatGesture < 90 || peak >= outroStart) return;
    if (plan.beats.some((beat) => Math.abs(beat.frame - peak) < 30)) return;
    if (!fits('doctor', peak - 2, peak + 30)) return;
    if (gesture(free, peak - 2, peak + 4, peak + 8, 10, {reach: body_(58, -62), unroll: 0.7, shape: 'open'}, 'gesture talking beat')) lastBeatGesture = peak;
  });

  // ================================================================ 10. gaze on the board's beats
  for (const beat of plan.beats) {
    if (beat.frame >= outroStart && beat.does !== 'subscribe') continue;
    const first = beat.targets[0];
    if (beat.head) {
      gaze.push({from: beat.frame, look: {kind: 'head', beat, fallback: first ? centreOf(first.box) : {x: g.homeX, y: g.eyesY}}});
      gaze.push({from: beat.until + 1, look: {kind: 'point', at: first ? centreOf(first.box) : {x: g.homeX, y: g.eyesY}}});
      plushLooks.push({from: beat.frame + 8, look: {kind: 'head', beat, fallback: first ? centreOf(first.box) : {x: g.homeX, y: g.eyesY}}});
    } else if (first && first.kind === 'strip' && beat.does === 'note') {
      // A note in the strip: a glance up at it, and an open palm toward it, up beside his head and inside the lane.
      gaze.push({from: beat.frame - LOOK_LEAD, look: {kind: 'point', at: centreOf(first.box)}});
      const toward = centreOf(first.box).x >= xAt(beat.frame) ? 1 : -1;
      if (toward > 0) gesture(free, beat.frame - 3, beat.frame + 8, beat.frame + 30, 12, {reach: body_(76, -150), unroll: 0.9, shape: 'open'}, 'present');
    } else if (first && (beat.does === 'show' || beat.does === 'pulse' || beat.does === 'badge' || beat.does === 'card' || beat.does === 'cards' || beat.does === 'sweep' || beat.does === 'tag' || beat.does === 'takeaway' || beat.does === 'message' || beat.does === 'store')) {
      gaze.push({from: beat.frame - LOOK_LEAD, look: {kind: 'point', at: centreOf(first.box)}});
    }
    // Back to the viewer while he speaks, when nothing has happened for a while.
    const nextBeat = plan.beats.find((other) => other.frame > beat.frame);
    const quiet = beat.until + VIEWER_AFTER;
    if (!nextBeat || nextBeat.frame > quiet + 12) gaze.push({from: quiet, look: {kind: 'viewer'}});
  }
  // The count: a nod on each tick.
  for (const beat of plan.beats) {
    if (!beat.ticks) continue;
    let lastTick = -Infinity;
    for (const tick of beat.ticks) {
      if (tick - lastTick < 8) continue;
      nods.push({at: tick, rise: 3, hold: 0, fall: 5, amount: 5});
      lastTick = tick;
    }
  }

  // ================================================================ 11. the plush: its gestures, at most one per PLUSH_GAP except shared moments
  const plushPlaced: PlushMove[] = [];
  const SHARED = new Set(['clap', 'cheer', 'wave']);
  let lastPlush = -Infinity;
  for (const move of sorted(plushMoves)) {
    const gestureKind = move.kind === 'shrug' || move.kind === 'clap' || move.kind === 'cheer' || move.kind === 'wave';
    if (gestureKind && !SHARED.has(move.kind) && move.from - lastPlush < PLUSH_GAP) continue;
    if (gestureKind && !SHARED.has(move.kind) && !fits('plush', move.from, move.to)) continue;
    plushPlaced.push(move);
    if (gestureKind) {
      lastPlush = move.from;
      take('plush', move.kind, move.from, move.to, SHARED.has(move.kind) ? `shared ${move.from}` : undefined);
    }
  }

  // ================================================================ 12. blinks: a natural schedule, never mid-beat
  const blinks = blinkSchedule(frames, mouth, blinkAt, avoidBlink);

  return {
    geometry: g,
    mouth,
    walks,
    arms: {L: sorted(arms.L), R: sorted(arms.R)},
    gaze: sorted(gaze),
    faces: sorted(faces),
    brow: brow.sort((a, b) => a.at - b.at),
    knit: knit.sort((a, b) => a.at - b.at),
    bob: bob.sort((a, b) => a.at - b.at),
    nods: nods.sort((a, b) => a.at - b.at),
    body: body.sort((a, b) => a.at - b.at),
    blinks,
    hug,
    waves,
    plush: {moves: plushPlaced, arms: {L: sorted(plushArms.L), R: sorted(plushArms.R)}, looks: sorted(plushLooks)},
    big: busy.map(({who, what, from, to, group}) => ({who, what, from, to, ...(group !== undefined ? {group} : {})})).sort((a, b) => a.from - b.from),
    points,
    foci,
    frames,
  };
}

/** The words of the channel's name in the outro ("Doctor Agent Chains"): the first and the last, or null. */
function findName(words: MouthTrack['words'], outro: ScenePlan): [number, number] | null {
  const clean = (index: number): string => (words[index]?.text ?? '').toLowerCase().replace(/[^\p{L}]/gu, '');
  for (let i = 0; i + 2 < words.length; i++) {
    if (words[i]!.start * 30 < outro.from - 3) continue;
    if (clean(i) === 'doctor' && clean(i + 1) === 'agent' && clean(i + 2).startsWith('chains')) return [i, i + 2];
  }
  return null;
}

/**
 * Blinks: 4 to 6 frames, every 2 to 6 s, sometimes double, moved to the nearest pause in the words within 12 frames;
 * one that then falls inside a window to avoid is dropped. Extra blinks ride big turns (`at`).
 */
function blinkSchedule(frames: number, mouth: MouthTrack, at: readonly number[], avoid: ReadonlyArray<[number, number]>): Array<{start: number; frames: number}> {
  const seed = SEEDS.doctor;
  const out: Array<{start: number; frames: number}> = [];
  const blocked = (start: number, length: number): boolean => avoid.some(([a, b]) => start < b && start + length > a);
  const quiet = (frame: number): boolean => spanAt(mouth.phrases, frame) === null;
  const cell = 4 * 30;
  for (let c = 0; c * cell < frames; c++) {
    let start = Math.floor(c * cell + 30 + hash01(c, seed) * 60);
    const length = 4 + Math.floor(hash01(c, `${seed}:length`) * 3);
    // Toward a pause in the words, when one is near.
    for (let d = 0; d <= 12; d++) {
      if (quiet(start + d)) {
        start += d;
        break;
      }
      if (quiet(start - d)) {
        start -= d;
        break;
      }
    }
    if (start < 3 || start + length >= frames - 20 || blocked(start, length)) continue;
    out.push({start, frames: length});
    if (hash01(c, `${seed}:double`) < 0.15 && !blocked(start + length + 2, 4)) out.push({start: start + length + 2, frames: 4});
  }
  for (const start of at) {
    if (start < 3 || start + 5 >= frames - 20 || blocked(start, 5)) continue;
    if (out.some((blink) => Math.abs(blink.start - start) < 12)) continue;
    out.push({start, frames: 5});
  }
  return out.sort((a, b) => a.start - b.start);
}
