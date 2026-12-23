/**
 * The acting plan: what the doctor and his plush do through a whole video, worked out once from the board's plan
 * (src/video/scenes/board.ts), the narration's word timings and the figures' measures, as immutable tracks that
 * `castAt` (engine.ts) samples at each frame.
 *
 * The rules are the acting director's (cast-v2/acting.md), computed, with what the critics of the first samples asked
 * for on top:
 *  - Blocking. The plush sits fixed at 0.18 of the lane; the doctor's home is beside it at 0.43, holding its mitt.
 *    He works the whole lane: for every new picture he walks to the place from which its boxes read best (a clear
 *    diagonal up to each), and between beats, when nothing is named for a while, he goes home to his plush.
 *  - Hands. Arriving and pointing are one move: a walk to a box ends in its point. A point winds up, strikes joint by
 *    joint and lands on the beat's frame, overshoots, holds half a second to a second and a half, and drops. One arm
 *    points at a time, and never while he walks. The finger aims at the box's centre, and the arm's own line meets
 *    the box, clear of his head.
 *  - Gaze. The eyes lead: a message in flight first, then what he points at, then where he walks, then the viewer
 *    when he asks something or talks with nothing new on the board.
 *  - Face. A baseline by the scene's role, a clear accent on every beat (surprise at the hook's question, worry at a
 *    failure, joy at what lands and at the payoff, thinking at the why, pride in the recap, curiosity at the next),
 *    each blended from the face shown when it starts, never snapped; micro-acting from the words.
 *  - The plush acts with its body, less than he does: it perks and leans toward what is named, shrugs at a failure,
 *    claps and cheers at what lands, tilts its head at a question.
 *  - The diagram first. One big move at a time, each ending in a pose held at least `HOLD` frames; no walk, strike
 *    or drop while a message is in flight unless his eyes follow it, and a strike in a flight only where it lands.
 *
 * Variation comes only from `hash01` with fixed seeds. Pure: the plan is a function of its inputs.
 */
import type {Beat, BoardPlan, ScenePlan, Target} from '../scenes/board';
import type {Box, Point} from '../kit/geometry';
import {subscribeButton} from '../chrome/Subscribe';
import {CAST_BAND_LIFT, CAST_BAND_SHRINK, CAST_SHELF_GAP} from '../theme';
import {mouthAt, mouthFrame, planMouth, type MouthTrack} from './lipsync';
import {clamp, hash01, lidCurve} from './motion';
import {spanAt, stressFrame, wordWeight} from './speech';
import type {CastRig, Expression, HandShape, Side} from './types';

// ------------------------------------------------------------------------------------------------ constants

/** A pose holds at least this long after it settles, before the same character's next big move. */
export const HOLD = 15;
/** Gap between one character's big move and the other's. */
export const GUARD = 4;
/** Least time between two point strikes. */
export const POINT_GAP = 60;
/** Most he moves for one beat inside a picture, in px; a new picture, an empty board or the way home may take more. */
export const MOVE_MAX = 240;
/** Least time between the starts of two moves. */
export const MOVE_GAP = 45;
/** Moves shorter than this are not made, in px. */
export const SIDE_STEP = 24;
/** The ink gap between him and the plush within which he is "with" it, in px (stage.md invariant 8). */
export const TETHER = 200;
/** The longest he stays beyond `TETHER` from the plush at one stretch, in frames: he comes home between beats. */
export const AWAY_MOST = 25 * 30;
/** The longest the plush sits without a move of its own while he is away from it, in frames. */
export const PLUSH_IDLE_MOST = 6 * 30;
/** The plush's moves that read from across the lane: a perk or a nod is too small to. */
export const PLUSH_STIRS: ReadonlySet<string> = new Set(['shrug', 'clap', 'cheer', 'tilt', 'wave', 'glad', 'lean', 'bounce']);
/** Frames without a focus before he goes home. */
export const REST_GAP = 90;
/** His eyes reach a beat's target this long before it lands. */
export const LOOK_LEAD = 3;
/** Frames after the last beat before his eyes come back to the viewer while he speaks. */
export const VIEWER_AFTER = 45;
/** Least time between two of the plush's gestures, except at shared moments. */
export const PLUSH_GAP = 120;
/** How tall the doctor stands and the plush sits, in px of the frame. */
export const DOCTOR_HEIGHT = 284;
export const PLUSH_HEIGHT = 270;
/** The cast's ink keeps this far under the strip's band, in px: a note there never seems to rest on a head or a hand. */
export const CEILING_GAP = 24;
/** The diagonal he likes to point on, in degrees off vertical, and how far from it still reads as well. */
export const IDEAL_ANGLE = 28;
const ANGLE_EASE = 5;
/** How long a point stays up after it lands, in frames: at least half a second, at most a second and a half. */
export const POINT_HOLD = {least: 15, preferred: 24, most: 45} as const;
/** The box of the small subscribe when it stands in the lane as a button (its bell and button, no drawn hand), in px. */
export const LANE_BUTTON = {w: 300, h: 96} as const;
/** The same in style 2: large enough to read on a phone. The plush keeps out of its way, so he stands further in. */
export const LANE_BUTTON_STYLE2 = {w: 480, h: 154} as const;
/** How far above the shelf the lane button's box ends, in px, when a band of captions raises it (`Geometry.shelf`). */
const BUTTON_ON_SHELF = 4;
/** How far past the button's near end his open hand goes after the press, in px: clear of the word it turns into. */
const LANE_BUTTON_CLEAR = 30;
/** The seeds every variation is hashed from: one for each character. */
export const SEEDS = {doctor: 'cast-doctor', plush: 'cast-plush'} as const;
/** How far his face may turn from the viewer while he speaks, and while he is silent (facing plus head turn). */
export const SPEAKING_YAW = 0.3;
export const SILENT_YAW = 0.6;

/** A walk's speed in px a frame, and its start and stop in frames. */
const WALK = {speed: 6, start: 6, stop: 8} as const;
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

/** The frames a walk of `distance` px takes: a start, its pace, a stop. Its top speed stays under `WALK.speed`. */
export const walkFrames = (distance: number): number => WALK.start + Math.ceil(distance / WALK.speed) + WALK.stop;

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

/** The point: wind-up, the held frame, the strike, the overshoot and its settle, the drop. */
const POINT = {windup: 6, held: 1, strike: 6, overshoot: 0.08, settle: 10, drop: 12} as const;
/** The hook's reveal strikes a little quicker than a point does. */
const REVEAL_STRIKE = 5;
/** Frames a hand takes to come down to rest from a gesture. */
const REST_DROP = 10;
/** A walk to a box ends this long before its point lands: as it ends, the wind-up begins. */
export const ARRIVE = 13;

// ------------------------------------------------------------------------------------------------ types

/**
 * Where a hand goes: nowhere (its rest pose), at a fixed point of the frame (the mitt, the plush in the hug, the lane
 * button), aimed at a box it cannot touch (the fingertip goes up on the arm's line to it, from wherever he stands at
 * that frame, and the finger turns to its centre), or at a place relative to his pelvis (a gesture that goes with him).
 */
export type Reach = {kind: 'rest'} | {kind: 'at'; point: Point} | {kind: 'aim'; at: Point; box: Box} | {kind: 'body'; dx: number; dy: number};
export type Pose = {reach: Reach; unroll: number; shape: HandShape; squash?: number};
/** A move of an arm: from `from`, it eases from wherever it was to `pose`, which it reaches at `at` and holds. */
export type ArmKey = {from: number; at: number; pose: Pose; curve: 'sine' | 'strike' | 'out' | 'in'};
export type Stride = {foot: Side; from: number; to: number; x0: number; x1: number};
export type Walk = {s: number; e: number; x0: number; x1: number; strides: Stride[]; why: string};
export type Look = {kind: 'viewer'} | {kind: 'point'; at: Point} | {kind: 'head'; beat: Beat; fallback: Point};
/** A look held over `[from, to]`; where two overlap, the higher priority wins, and of two equal the later one. */
export type GazeSpan = {from: number; to: number; priority: number; look: Look};
export type Face = {weights: Partial<Record<Expression, number>>; tilt: number; nod: number};
/** From `from` the face blends over `frames` from `start` (the face shown at `from`) to its own. */
export type FaceKey = Face & {from: number; frames: number; start: Face; curve: 'sine' | 'out'};
/** A pulse on a channel: up over `rise` frames from `at`, held `hold`, back over `fall`. */
export type Pulse = {at: number; rise: number; hold: number; fall: number; amount: number};
export type BodyPulse = Pulse & {lean?: number; shoulders?: number; rise_px?: number; bend?: number; scale?: number};
export type PlushMove = {kind: 'perk' | 'shrug' | 'clap' | 'cheer' | 'tilt' | 'nod' | 'wave' | 'glad' | 'lean' | 'bounce'; from: number; to: number; dir?: number};
export type PlushArmKey = {from: number; mode: 'free' | 'held' | 'posed' | 'hug'; target: Point | null; frames: number};
/** The small subscribe as a button on the lane's floor, which he walks to and taps. */
export type LaneButton = {
  from: number;
  to: number;
  press: number;
  box: Box;
  tap: Point;
  side: Side;
  /** The end of the button its bell stands at: the end away from him, so that he never stands over it. */
  bell: 'left' | 'right';
  /** The button itself (no bell), in px of the frame: after the press his hand leaves it, so its new word reads whole. */
  button: {x: number; y: number; w: number; h: number};
  /** Style 2: the larger button, pressed by him alone; the plush is not there for it. */
  aside?: true;
};

export type Geometry = {
  lane: {x: number; y: number; width: number; height: number};
  floor: number;
  /**
   * The line the plush sits on and the lane's subscribe button stands on: the floor, or, in a video with burned-in
   * captions, just above their band (`CAST_SHELF`), which the doctor stands behind.
   */
  shelf: number;
  scale: {doctor: number; plush: number};
  width: {doctor: number; plush: number};
  seatX: number;
  homeX: number;
  /** Where he may stand: the whole lane beside the plush, his coat and arms inside it. */
  xMin: number;
  xMax: number;
  /** Past this x the ink gap to the plush is more than `TETHER`. */
  xTether: number;
  /** Where he stands in the outro's hug, snug against the plush. */
  hugX: number;
  /** The standing pelvis' height. */
  pelvisY: number;
  /** The hand-hold: where his near hand and the plush's mitt meet, at home. */
  held: Point;
  /** The length of one step, in px. */
  step: number;
  /** His eyes, standing. */
  eyesY: number;
  /** No ink of the cast above this line: `CEILING_GAP` under the strip's band. */
  ceiling: number;
  /**
   * Whether the lane lies under the strip, as a Short's does. A lane beside the stage (the widescreen lesson's) has no
   * ceiling but its own top, and no room for the small subscribe as a button beside him: the board draws it in its strip.
   */
  underStrip: boolean;
  /** The steepest a hand may rise on each side and still clear his head, in degrees off vertical. */
  clear: Record<Side, number>;
};

export type PointPlaced = {frame: number; arm: Side; aim: Point; box: Box; beat: Beat | null; drop: number; why: string};

export type ActingPlan = {
  geometry: Geometry;
  mouth: MouthTrack;
  walks: Walk[];
  arms: Record<Side, ArmKey[]>;
  gaze: GazeSpan[];
  /** Where he looks at each frame, resolved from `gaze` (x, y in px; `viewer` 1 for the viewer). */
  look: {x: Float32Array; y: Float32Array; viewer: Uint8Array};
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
  /**
   * Both hands up, for a word that asks the viewer to subscribe: they rise over `from`..`up`, are held, and come down
   * over `down`..`to` (`handsUpAt` in engine.ts eases them). The word's sound falls inside `up`..`down`.
   */
  handsUp: Array<{from: number; up: number; down: number; to: number}>;
  plush: {moves: PlushMove[]; arms: Record<Side, PlushArmKey[]>; looks: GazeSpan[]};
  /** The lane buttons he taps. */
  buttons: LaneButton[];
  /** Every big move placed, for the tests: who, what, from and to, and the phrase it is part of (its parts flow into each other). A pose held is not a big move: its `what` ends in "hold". */
  big: Array<{who: 'doctor' | 'plush'; what: string; from: number; to: number; group?: string}>;
  /** Every point placed: the beat it lands on, where it aims, and when it drops. */
  points: PointPlaced[];
  /** The primary foci, as the blocking read them, with the mark each asked for and whether it is a new picture's first. */
  foci: Array<{frame: number; beat: Beat; target: Target; mark: number; first: boolean}>;
  /** The face accents laid on the beats, for the tests: the beat's frame and the expression it shows. */
  accents: Array<{frame: number; name: string; why: string}>;
  frames: number;
};

// ------------------------------------------------------------------------------------------------ geometry

const toDeg = (radians: number): number => (radians * 180) / Math.PI;
const toRad = (degrees: number): number => (degrees * Math.PI) / 180;

/** The steepest a hand can be raised on a side, in degrees off vertical, and still clear the head (rig units). */
export function clearAngle(rig: CastRig, side: Side): number {
  const shoulder = rig.doctor.shoulder[side];
  const head = rig.doctor.head;
  const length = 0.94 * (rig.doctor.arm.upper + rig.doctor.arm.fore + rig.doctor.arm.hand);
  const out = side === 'R' ? 1 : -1;
  for (let degrees = 0; degrees <= 80; degrees += 0.5) {
    const a = toRad(degrees);
    const tip = {x: shoulder.x + out * length * Math.sin(a), y: shoulder.y - length * Math.cos(a)};
    if (Math.hypot(tip.x - head.x, tip.y - head.y) >= head.r + 9) return degrees;
  }
  return 80;
}

export function geometryOf(plan: BoardPlan, rig: CastRig): Geometry {
  const lane = plan.lane;
  const w = lane.width;
  // Behind a band of captions the doctor is drawn a little smaller and stands as much higher, his head where it is
  // without it, and `CAST_BAND_LIFT` higher still (the engine keeps him under the ceiling): the band covers less of him
  // (`CAST_BAND_SHRINK`). The plush and the lane's button stand on the band.
  const shrink = plan.band ? CAST_BAND_SHRINK : 1;
  const floor = lane.y + lane.height - 10 - (1 - shrink) * DOCTOR_HEIGHT - (plan.band ? CAST_BAND_LIFT : 0);
  const shelf = plan.band ? Math.min(floor, plan.band.y - CAST_SHELF_GAP) : floor;
  const scale = {doctor: (shrink * DOCTOR_HEIGHT) / rig.doctor.height, plush: PLUSH_HEIGHT / rig.plush.seated};
  const width = {doctor: rig.doctor.width * scale.doctor, plush: rig.plush.width * scale.plush};
  const seatX = lane.x + 0.18 * w;
  const homeX = Math.max(lane.x + 0.43 * w, seatX + width.plush / 2 + width.doctor / 2 + 8);
  const xMin = Math.max(lane.x + 0.36 * w, homeX - 40);
  // His head, with its ears, can lean past his coat, and his body coils away from a point on its wind-up: the far end
  // leaves room for both, so a point at a box on his left from there stays in the lane.
  const xMax = Math.max(xMin, Math.min(lane.x + 0.93 * w, lane.x + w - width.doctor / 2 - 36));
  const xTether = seatX + width.plush / 2 + TETHER + width.doctor / 2;
  const pelvisY = floor - rig.doctor.hip * scale.doctor;
  const shoulder = rig.doctor.shoulder.L;
  const arm = (rig.doctor.arm.upper + rig.doctor.arm.fore + rig.doctor.arm.hand) * scale.doctor;
  // The mitt meets his near hand low, between the two, within easy reach of both.
  const held = {x: homeX + shoulder.x * scale.doctor - 0.28 * arm, y: pelvisY + shoulder.y * scale.doctor + 0.82 * arm};
  const step = 0.55 * (rig.doctor.leg.thigh + rig.doctor.leg.shin) * scale.doctor;
  const band = plan.strip.cy + plan.strip.h / 2;
  // The strip is only a ceiling over a lane under it (a Short's). A lane beside the stage and the strip (the
  // widescreen lesson's, theme.ts `LESSON_WIDE_LANE`) has nothing over it but its own top.
  const under = lane.x < plan.strip.cx + plan.strip.w / 2 && lane.x + lane.width > plan.strip.cx - plan.strip.w / 2;
  const ceiling = under ? Math.max(lane.y + 4, band + CEILING_GAP) : lane.y + 4;
  return {
    lane,
    floor,
    shelf,
    scale,
    width,
    seatX,
    homeX,
    xMin,
    xMax,
    xTether,
    hugX: seatX + width.plush / 2 + width.doctor / 2 - 14,
    pelvisY,
    held,
    step,
    eyesY: pelvisY + rig.doctor.eyes.y * scale.doctor,
    ceiling,
    underStrip: under,
    clear: {L: clearAngle(rig, 'L'), R: clearAngle(rig, 'R')},
  };
}

/**
 * How an arm on `side`, its shoulder at `shoulder`, points at `box`: the angle it takes off vertical (outward
 * positive), the angle to the box's centre, and whether the arm's line meets the box while the hand clears his head
 * (`clear`, the steepest clear angle). The arm leans out to `clear` at least, and no further than the box's far side.
 */
export function pointAngle(shoulder: Point, box: Box, side: Side, clear: number): {angle: number; centre: number; feasible: boolean} {
  const out = side === 'R' ? 1 : -1;
  const dy = shoulder.y - box.cy;
  const near = (box.cx - shoulder.x) * out;
  const margin = Math.min(18, box.w / 4);
  const centre = toDeg(Math.atan2(near, dy));
  const lo = toDeg(Math.atan2(near - box.w / 2 + margin, dy));
  const hi = toDeg(Math.atan2(near + box.w / 2 - margin, dy));
  const feasible = dy > 0 && hi >= clear && hi > 0 && centre < 80;
  const angle = feasible ? clamp(centre, Math.max(lo, clear), hi) : Math.max(clear, Math.min(centre, 80));
  return {angle, centre, feasible};
}

/** Where a point aimed from `shoulder` at `aim` puts the fingertip: along the line, as far as the arm reaches. */
export function fingertip(shoulder: Point, aim: Point, reach: number): Point {
  const dx = aim.x - shoulder.x;
  const dy = aim.y - shoulder.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const k = Math.min(0.94 * reach, d - 24) / d;
  return {x: shoulder.x + dx * k, y: shoulder.y + dy * k};
}

// ------------------------------------------------------------------------------------------------ helpers

const centreOf = (box: Box): Point => ({x: box.cx, y: box.cy});
const sorted = <T extends {from: number}>(list: T[]): T[] => list.map((item, index) => ({item, index})).sort((a, b) => a.item.from - b.item.from || a.index - b.index).map((entry) => entry.item);
const contains = (box: Box, p: Point, pad = 0): boolean => Math.abs(p.x - box.cx) <= box.w / 2 + pad && Math.abs(p.y - box.cy) <= box.h / 2 + pad;
const sameBox = (a: Box, b: Box): boolean => Math.abs(a.cx - b.cx) < 2 && Math.abs(a.cy - b.cy) < 2;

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
    case 'drop':
    case 'plug':
    case 'snap':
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

/** The last place a travelling message's head is drawn, at or before its arrival. */
export function lastHead(beat: Beat): Point | null {
  if (!beat.head) return null;
  for (let f = beat.until; f >= beat.frame; f--) {
    const at = beat.head(f);
    if (at) return at;
  }
  return null;
}

/** The first target of a beat a point lands on. */
const pointTarget = (beat: Beat): Target | null => beat.targets.find((target) => POINTABLE.has(target.kind) && target.kind !== 'arc') ?? beat.targets.find((target) => POINTABLE.has(target.kind)) ?? null;

type Busy = {who: 'doctor' | 'plush'; what: string; from: number; to: number; group?: string};

/** The faces of the acting (acting.md 6.1), and a scene's baseline by its role. */
const FACES = {
  neutral: {weights: {}, tilt: 0, nod: 0},
  curious: {weights: {curious: 1}, tilt: 8, nod: -2},
  curiousLight: {weights: {curious: 0.65, happy: 0.2}, tilt: 5, nod: -1},
  surprised: {weights: {surprised: 1}, tilt: 0, nod: -4},
  wonder: {weights: {surprised: 0.75, curious: 0.25}, tilt: 4, nod: -3},
  worried: {weights: {worried: 1}, tilt: 5, nod: 3},
  happy: {weights: {happy: 1}, tilt: -4, nod: -3},
  joyful: {weights: {joy: 0.6, happy: 0.4}, tilt: -4, nod: -4},
  proud: {weights: {proud: 1}, tilt: -5, nod: -8},
  thinking: {weights: {curious: 0.45, cool: 0.35}, tilt: 9, nod: -2},
  excited: {weights: {joy: 0.6, surprised: 0.3}, tilt: -3, nod: -5},
  inviting: {weights: {curious: 0.6, happy: 0.4}, tilt: 4, nod: 2},
} satisfies Record<string, Face>;
type FaceName = keyof typeof FACES;
const ROLE_FACE: Record<string, FaceName> = {hook: 'curiousLight', agenda: 'happy', teach: 'curiousLight', subscribe: 'happy', why: 'thinking', recap: 'happy', next: 'curious', outro: 'happy'};
/** A teaching scene rests on a light, friendly face rather than a blank one. */
const BASELINE: Record<string, Face> = {
  hook: {weights: {curious: 0.55}, tilt: 4, nod: -1},
  agenda: {weights: {happy: 0.4}, tilt: 0, nod: 0},
  teach: {weights: {happy: 0.3, curious: 0.15}, tilt: 0, nod: 0},
  subscribe: {weights: {happy: 0.7}, tilt: -3, nod: -2},
  why: FACES.thinking,
  recap: {weights: {happy: 0.6}, tilt: -3, nod: -2},
  next: {weights: {curious: 0.7}, tilt: 6, nod: -2},
  outro: {weights: {happy: 0.8}, tilt: -3, nod: -2},
};
/** How many frames a face takes to blend into each expression: never a snap, never a drag (6 to 10). */
const BLEND_IN: Partial<Record<FaceName, number>> = {surprised: 6, wonder: 8, happy: 7, worried: 7, excited: 6, joyful: 7, proud: 10, thinking: 10, curious: 8, curiousLight: 8, inviting: 8};
const BLEND_BACK = 10;

/** Words that limit or deny: the inner brows draw together. */
const NEGATIONS = new Set(['not', 'never', 'no', 'nothing', "can't", 'cannot', "won't", 'only', 'but', "doesn't", "don't", "isn't", 'without']);
const QUESTION_WORDS = new Set(['why', 'how', 'what', 'who', 'which', 'where', 'can', 'could']);
const NUMBERS = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|hundred)$/;

// ------------------------------------------------------------------------------------------------ the plan

/** The acting plan of a board, for a design's measures. Build it once per board (engine.ts memoises it). */
export function planActing(plan: BoardPlan, rig: CastRig, log?: (line: string) => void): ActingPlan {
  const g = geometryOf(plan, rig);
  const mouth = planMouth(plan.words, {levels: plan.levels});
  const frames = plan.frames;
  const last = frames - 1;
  const sceneAt = (frame: number): ScenePlan => plan.scenes.find((scene) => frame >= scene.from && frame < scene.to) ?? plan.scenes[plan.scenes.length - 1]!;
  // The outro starts where the full subscribe card comes; what happens in it is placed after the foci.
  const outro = plan.scenes.find((scene) => scene.role === 'outro');
  const outroStart = outro ? outro.from : frames;
  const D = g.scale.doctor;
  const SIDES: readonly Side[] = ['R', 'L'];
  const shoulderAt = (x: number, side: Side): Point => ({x: x + rig.doctor.shoulder[side].x * D, y: g.pelvisY + rig.doctor.shoulder[side].y * D});
  const armLength = (rig.doctor.arm.upper + rig.doctor.arm.fore + rig.doctor.arm.hand) * D;

  // ---------------------------------------------------------------- the schedule of big moves
  const busy: Busy[] = [];
  /**
   * Whether a big move of `who` over `[from, to]` keeps one big move at a time and every pose held `HOLD` frames.
   * A walk may set off as an arm comes down (`walking`): the drop and the walk are one phrase.
   */
  const fits = (who: Busy['who'], from: number, to: number, group?: string, walking = false): boolean =>
    from >= 0 &&
    busy.every((b) => {
      if (group !== undefined && b.group === group) return true;
      const gap = b.who === who ? HOLD : GUARD;
      if (walking && b.who === who && b.what === 'drop' && b.to + 2 <= from) return true;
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
  const cleanWord = (index: number): string => (words[index]?.text ?? '').toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

  // ---------------------------------------------------------------- tracks being built
  const arms: Record<Side, ArmKey[]> = {L: [], R: []};
  const gaze: GazeSpan[] = [];
  const brow: Pulse[] = [];
  const knit: Pulse[] = [];
  const bob: Pulse[] = [];
  const nods: Pulse[] = [];
  const body: BodyPulse[] = [];
  const hug: Array<[number, number]> = [];
  const waves: ActingPlan['waves'] = [];
  const plushMoves: PlushMove[] = [];
  const plushArms: Record<Side, PlushArmKey[]> = {L: [{from: 0, mode: 'free', target: null, frames: 1}], R: [{from: 0, mode: 'held', target: g.held, frames: 1}]};
  const plushLooks: GazeSpan[] = [];
  const points: PointPlaced[] = [];
  const walks: Walk[] = [];
  const buttons: LaneButton[] = [];
  const blinkAt: number[] = [];
  const avoidBlink: Array<[number, number]> = [[0, 2], [last - 20, last + 1]];
  /** Accents on the face, laid over the scene's baseline: placed by priority when they overlap. */
  const accents: Array<{from: number; to: number; face: FaceName | Face; priority: number; name: string; why: string}> = [];

  // He starts at home, holding the mitt with his near hand.
  const HELD_POSE: Pose = {reach: {kind: 'at', point: g.held}, unroll: 1, shape: 'grip'};
  const REST_POSE: Pose = {reach: {kind: 'rest'}, unroll: 0, shape: 'rest'};
  arms.L.push({from: -1, at: 0, pose: HELD_POSE, curve: 'sine'});
  arms.R.push({from: -1, at: 0, pose: REST_POSE, curve: 'sine'});

  /** A face accent from `at`, held to `until`, by name or as weights. Priority: what the board does over the words. */
  const accent = (face: FaceName | Face, at: number, until: number, why: string, priority = 2): void => {
    if (until <= at) return;
    accents.push({from: at, to: until, face, priority, name: typeof face === 'string' ? face : 'custom', why});
  };

  /** A look over a span. */
  const look = (from: number, to: number, priority: number, what: Look): void => {
    if (to >= from) gaze.push({from, to, priority, look: what});
  };

  // ---------------------------------------------------------------- the board's moments: flights and primaries
  const flights = plan.beats
    .filter((beat) => beat.head !== undefined)
    .map((beat) => {
      // Where the message lands: the box its head ends beside (the chip stops with its edge at the box's), or the
      // step's first box.
      const end = lastHead(beat);
      const landing = (end && beat.targets.find((target) => target.kind === 'box' && contains(target.box, end, 60))) || beat.targets.find((target) => target.kind === 'box') || null;
      return {from: beat.frame, to: beat.until + 4, beat, landing};
    });
  const inFlight = (from: number, to: number): boolean => flights.some((flight) => from < flight.to && to > flight.from);
  /**
   * A walk across a flight follows it with his eyes: a message's look is above a walk's, so his eyes stay on its head
   * the whole way. He does not set off in the flight's first frames, when it leaves its box and has his whole attention.
   */
  const follows = (from: number, _to: number): boolean => flights.every((flight) => from < flight.from || from >= flight.from + 4);
  /** A strike in a flight lands only where and as the message lands: his eyes are on it already. */
  const strikeClear = (F: number, strike: number, box: Box): boolean =>
    flights.every((flight) => {
      if (!(F - strike - 1 < flight.to && F + 2 > flight.from)) return true;
      return flight.landing !== null && sameBox(flight.landing.box, box) && Math.abs(F - flight.beat.until) <= 4;
    });
  const primaries = plan.beats.filter((beat) => beat.frame < outroStart && isPrimary(beat, plan.beats));
  /** No big move starts in the twelve frames after a primary beat lands, but that beat's own. */
  const onBeat = (frame: number, own?: number): boolean => primaries.some((beat) => beat.frame !== own && frame >= beat.frame && frame <= beat.frame + 12);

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
  const atHome = (frame: number): boolean => Math.abs(xAt(frame) - g.homeX) < 12;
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
  const placeWalk = (s: number, x1: number, why: string, group?: string): Walk | null => {
    const x0 = xAt(s);
    const distance = Math.abs(x1 - x0);
    if (distance < SIDE_STEP) return null;
    const e = s + walkFrames(distance);
    if (e >= last - 30) return null;
    // Walks never cross one another, and each is placed after every walk before it in time, so that each sets off
    // from where the one before it ended. The small subscribe's step is planned in its turn: nothing else walks past
    // the time kept for it before it is placed.
    if (walks.some((other) => other.s < e + 2 && other.e + 2 > s) || walks.some((other) => other.s > s)) return null;
    if (group !== 'subscribe' && pendingSubscribe() !== null && e > pendingSubscribe()!) return null;
    const walk: Walk = {s, e, x0, x1, strides: stridesOf(s, e, x0, x1), why};
    walks.push(walk);
    walks.sort((a, b) => a.s - b.s);
    take('doctor', `walk ${why}`, s, e, group);
    // Eyes first, then the head, then the body: he looks where he is going, and blinks on the turn. A message in
    // flight keeps his eyes (its look is above a walk's), so a walk across a flight follows it.
    const dir = Math.sign(x1 - x0);
    look(s - 2, e - 7, 3, {kind: 'point', at: {x: x1 + dir * 160, y: g.eyesY + 20}});
    blinkAt.push(s);
    // The mitt slips from his hand as he leaves home, and he takes it back as he arrives.
    if (Math.abs(x0 - g.homeX) < 12 && Math.abs(x1 - g.homeX) >= 12 && holding(s)) release(s);
    if (Math.abs(x1 - g.homeX) < 12) regrip(e + 2);
    return walk;
  };
  /**
   * The latest walk to `to` that ends by `latestEnd` and starts no sooner than `earliest`: clear of flights if one
   * fits, else following one, and never starting on another primary beat.
   */
  const findWalk = (to: number, latestEnd: number, earliest: number, why: string, group?: string): Walk | null => {
    const x0 = xAt(Math.max(0, earliest));
    const length = walkFrames(Math.abs(to - x0));
    for (const pass of [0, 1]) {
      for (let s = latestEnd - length; s >= Math.max(1, earliest); s--) {
        const e = s + length;
        if (pass === 0 && inFlight(s, e)) continue;
        if (pass === 1 && !follows(s, e)) continue;
        if (onBeat(s) || !fits('doctor', s, e, group, true)) continue;
        if (Math.abs(xAt(s) - x0) > 0.5) continue;
        return placeWalk(s, to, why, group);
      }
    }
    return null;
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
    for (const key of sorted(arms.L)) if (key.from <= frame) held = key.pose.shape === 'grip';
    return held;
  };

  // ---------------------------------------------------------------- arms
  const free: Side = 'R';
  /** A hand at a place relative to his pelvis. */
  const bodyAt = (dx: number, dy: number): Reach => ({kind: 'body', dx, dy});
  /**
   * Bring an arm down to its ready pose: the mitt again at home, relaxed elsewhere. A left arm that let go of the mitt
   * to point takes it back.
   */
  const dropArm = (arm: Side, from: number): void => {
    if (arm === 'L' && atHome(from)) {
      arms.L.push({from, at: from + POINT.drop, pose: HELD_POSE, curve: 'sine'});
      plushArms.R.push({from: from + 2, mode: 'held', target: g.held, frames: 10});
    } else {
      arms[arm].push({from, at: from + POINT.drop, pose: REST_POSE, curve: 'sine'});
    }
  };
  /**
   * Where to drop a point that landed on `F`: after half a second to a second and a half, as near `preferred` as fits,
   * clear of flights and of the next beat if it can be. Null if nothing fits.
   */
  const dropFrame = (F: number, preferred: number, group: string): number | null => {
    const candidates: number[] = [];
    for (let d = F + POINT_HOLD.least; d <= F + POINT_HOLD.most; d++) candidates.push(d);
    candidates.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b);
    for (const pass of [0, 1]) {
      for (const d of candidates) {
        if (pass === 0 && (inFlight(d, d + POINT.drop) || onBeat(d))) continue;
        if (!fits('doctor', d, d + POINT.drop, group)) continue;
        return d;
      }
    }
    return null;
  };
  /**
   * A point: wind-up, held frame, strike landing on `F`, settle, hold, drop. With `defer`, the time is taken now and
   * the arm is chosen once the walks are placed. Returns the drop frame, or null when it does not fit.
   */
  /** Whether a point landing on `F` at `box` would fit now, its drop included: nothing is taken. */
  const pointFits = (F: number, box: Box, group: string | undefined, strike = POINT.strike): boolean => {
    const start = F - strike - POINT.held - POINT.windup;
    if (start < 1 || !fits('doctor', start, F + POINT.settle, group) || !strikeClear(F, strike, box)) return false;
    take('doctor', 'trial', start, F + POINT.settle, group ?? `point ${F}`);
    const drop = dropFrame(F, F + POINT_HOLD.preferred, group ?? `point ${F}`);
    busy.pop();
    return drop !== null;
  };
  const pointAt = (
    F: number,
    box: Box,
    beat: Beat | null,
    options: {group?: string; overshoot?: number; strike?: number; why: string; holdTo?: number; defer?: boolean; next?: number},
  ): {drop: number} | null => {
    const strike = options.strike ?? POINT.strike;
    const start = F - strike - POINT.held - POINT.windup;
    const settle = F + POINT.settle;
    const group = options.group ?? `point ${F}`;
    if (start < 1 || !fits('doctor', start, settle, options.group)) return null;
    if (!strikeClear(F, strike, box)) return null;
    // It holds to `holdTo` if asked, else a little under a second, ending sooner if the next point needs the time.
    const next = options.next ?? Infinity;
    const preferred = clamp(options.holdTo ?? Math.min(F + POINT_HOLD.preferred, next - 13 - HOLD - POINT.drop), F + POINT_HOLD.least, F + POINT_HOLD.most);
    take('doctor', `point ${options.why}`, start, settle, group);
    const drop = dropFrame(F, preferred, group);
    if (drop === null) {
      busy.pop();
      return null;
    }
    take('doctor', 'point hold', settle, drop, group);
    take('doctor', 'drop', drop, drop + POINT.drop, group);
    const aim = centreOf(box);
    look(start - LOOK_LEAD, drop, 6, {kind: 'point', at: aim});
    const materialise = (): void => {
      const x = xAt(F);
      // The arm on the box's side, the one that reads best from where he stands.
      const angles = SIDES.map((side) => ({side, ...pointAngle(shoulderAt(x, side), box, side, g.clear[side])}));
      const feasible = angles.filter((a) => a.feasible).sort((a, b) => Math.abs(a.centre - IDEAL_ANGLE) - Math.abs(b.centre - IDEAL_ANGLE));
      const arm: Side = feasible[0]?.side ?? (box.cx >= x ? 'R' : 'L');
      // If the hand that points holds the mitt, it lets go first and takes it back after.
      if (arm === 'L' && holding(start)) release(start - 4);
      const keys = arms[arm];
      const aimed: Reach = {kind: 'aim', at: aim, box};
      keys.push({from: start, at: start + POINT.windup, pose: {reach: aimed, unroll: -0.14, shape: 'point'}, curve: 'sine'});
      keys.push({from: F - strike, at: F, pose: {reach: aimed, unroll: 1 + (options.overshoot ?? POINT.overshoot), shape: 'point'}, curve: 'strike'});
      keys.push({from: F, at: settle, pose: {reach: aimed, unroll: 1, shape: 'point'}, curve: 'out'});
      dropArm(arm, drop);
      // The body dips and coils away on the wind-up, and leans into the strike.
      body.push({at: start, rise: POINT.windup, hold: 1, fall: strike + 4, amount: 1, rise_px: -3, bend: arm === 'R' ? -3 : 3});
      body.push({at: F - strike, rise: strike, hold: Math.max(0, drop - F - 4), fall: 10, amount: 1, bend: arm === 'R' ? 2.5 : -2.5});
      // A box high above: up onto his toes a little, his head tipped back.
      if (box.cy < g.lane.y - 500) {
        body.push({at: F - strike, rise: strike, hold: Math.max(0, drop - F - 4), fall: 10, amount: 1, rise_px: 3});
        nods.push({at: F - strike, rise: strike, hold: Math.max(0, drop - F - 4), fall: 10, amount: -4});
      }
      points.push({frame: F, arm, aim, box, beat, drop, why: options.why});
    };
    if (options.defer) deferred.push(materialise);
    else materialise();
    return {drop};
  };
  /** The actions placed before the walks reserve their time at once but choose their arm once it is known where he stands. */
  const deferred: Array<() => void> = [];
  /**
   * A hand gesture on an arm: in, held, out, one phrase that fits as a whole. Only the outro's own gestures come near
   * the outro, whose walk must not be crowded.
   */
  const gesture = (arm: Side, from: number, at: number, until: number, out: number, pose: Pose, what: string, group?: string, check = true): boolean => {
    const phrase = group ?? `${what} ${from}`;
    if (check && (!fits('doctor', from, until + out, phrase) || until + out + HOLD > outroStart - 40)) return false;
    take('doctor', what, from, at + 1, phrase);
    // The pose is held to `until`: nothing else moves him meanwhile.
    if (until > at + 1) take('doctor', `${what} hold`, at + 1, until, phrase);
    take('doctor', `${what} out`, until, until + out, phrase);
    const left = arm === 'L';
    if (left && holding(from)) release(from - 4);
    arms[arm].push({from, at, pose, curve: 'sine'});
    if (left && atHome(until)) {
      arms.L.push({from: until, at: until + out, pose: HELD_POSE, curve: 'sine'});
      plushArms.R.push({from: until + 2, mode: 'held', target: g.held, frames: 10});
    } else {
      arms[arm].push({from: until, at: until + out, pose: REST_POSE, curve: 'sine'});
    }
    return true;
  };

  // ================================================================ 1. the hook: question, invite, reveal
  const hookScene = plan.scenes.find((scene) => scene.role === 'hook');
  let revealTarget: Target | null = null;
  let revealFrame = -Infinity;
  /**
   * The invite's open palm, and when the invite ends. The palm is meant to draw back into the reveal's wind-up, which
   * only the right arm can do: when the reveal points with the other arm, or the palm would come after that wind-up, or
   * he has to walk to where the reveal reads while it is up, it is put down or never raised.
   */
  let invitePalm: {key: ArmKey; end: number} | null = null;
  if (hookScene) {
    const said = sentencesOf(hookScene);
    // Frame 0: he and the plush turn to the first box as it draws on.
    const first = plan.beats.find((beat) => beat.scene === hookScene.index && pointTarget(beat) !== null);
    look(0, 1, 9, {kind: 'viewer'});
    if (first) look(2, 40, 2, {kind: 'point', at: centreOf(pointTarget(first)!.box)});
    plushMoves.push({kind: 'perk', from: 0, to: 8});
    if (said.length > 0) {
      const question = said[0]!;
      // Curious brows on its opening word; the question is one nobody would think possible: wonder builds over its
      // second half and peaks on its last word, with a puzzled tilt.
      brow.push({at: question.from, rise: 3, hold: 6, fall: 8, amount: 0.35});
      const half = Math.round((question.from + question.to) / 2);
      accent({weights: {curious: 0.6, surprised: 0.2}, tilt: 7, nod: -1}, half, wordFrame(question.last) - 2, 'the hook question', 3);
      accent('wonder', wordFrame(question.last) - 2, question.to + 10, 'the hook question', 3);
      brow.push({at: wordFrame(question.last) - 4, rise: 4, hold: Math.max(4, question.to - wordFrame(question.last)), fall: 10, amount: 0.4});
      plushMoves.push({kind: 'tilt', from: question.to + 6, to: question.to + 30});
    }
    if (said.length >= 2) {
      const reveal = said[said.length - 1]!;
      const invite = said.length >= 3 && said[said.length - 2]!.end === '?' ? said[said.length - 2]! : null;
      const H0 = reveal.from;
      if (invite) {
        // The invite: to the viewer, leaning in, an open palm; its palm drawing back is the reveal's wind-up.
        const W0 = invite.from;
        look(W0 - 4, invite.to + 2, 8, {kind: 'viewer'});
        accent('inviting', W0 - 2, invite.to + 2, 'the invite', 3);
        body.push({at: W0, rise: 10, hold: Math.max(0, invite.to - W0), fall: 10, amount: 1, lean: 4, scale: 0.02});
        if (fits('doctor', W0 - 4, invite.to + 4, 'hook')) {
          take('doctor', 'invite', W0 - 4, invite.to + 4, 'hook');
          const key: ArmKey = {from: W0 - 4, at: W0 + 10, pose: {reach: bodyAt(40, -60), unroll: 0.8, shape: 'open'}, curve: 'sine'};
          arms.R.push(key);
          invitePalm = {key, end: invite.to + 4};
        }
        plushLooks.push({from: W0 + 4, to: invite.to + 10, priority: 5, look: {kind: 'viewer'}});
      }
      // The reveal lands on H0, on what the board shows then, or on the hook's first box.
      const revealed = (beat: Beat): Target | null => pointTarget(beat) ?? beat.targets.find((t) => t.kind === 'arrow') ?? null;
      const shown = plan.beats.find((beat) => beat.frame >= H0 - 2 && beat.frame <= H0 + 20 && revealed(beat) !== null);
      const subject = plan.beats.find((beat) => beat.scene === hookScene.index && pointTarget(beat) !== null);
      const target = (shown && revealed(shown)) ?? (subject && pointTarget(subject));
      revealTarget = target ?? null;
      revealFrame = H0;
      if (target) {
        pointAt(H0, target.box, shown ?? subject ?? null, {group: 'hook', overshoot: 0.1, strike: REVEAL_STRIKE, why: 'reveal', defer: true, holdTo: Math.min(H0 + POINT_HOLD.most, Math.max(H0 + POINT_HOLD.preferred, reveal.to + 6))});
        accent('excited', H0, Math.max(H0 + 24, reveal.to + 6), 'the reveal', 4);
        plushMoves.push({kind: 'perk', from: H0 + 6, to: H0 + 14});
      }
      avoidBlink.push([H0 - 6, H0 + 6]);
    }
  }

  // ================================================================ 2. failures: oops, on the face first
  const failures = plan.beats.filter((beat) => beat.outcome === 'fail' && beat.frame < outroStart);
  for (const beat of failures) {
    const cross = beat.head ? beat.until : beat.frame;
    // Surprised for a moment, then worried, about forty frames in all.
    accent('surprised', cross, cross + 7, 'a failure', 5);
    accent('worried', cross + 7, cross + 44, 'a failure', 5);
    knit.push({at: cross + 2, rise: 4, hold: 24, fall: 12, amount: 0.35});
    // Shoulders up and a lean back; a hand up palm out when the moment is his.
    body.push({at: cross, rise: 8, hold: 12, fall: 12, amount: 1, shoulders: 6, lean: -3});
    const inHook = hookScene !== undefined && cross < hookScene.to;
    if (!inHook) gesture(free, cross, cross + 8, cross + 20, 12, {reach: bodyAt(80, -86), unroll: 0.85, shape: 'open'}, 'oops');
    plushMoves.push({kind: 'shrug', from: cross + 6, to: cross + 34});
    avoidBlink.push([cross - 2, cross + 10]);
  }

  // ================================================================ 3. where to stand, and the moves and points at the foci
  const recapIndex = plan.scenes.findIndex((scene) => scene.role === 'recap');
  const whyScene = plan.scenes.find(
    (scene) => scene.role === 'why' || (recapIndex > 0 && scene.index === recapIndex - 1 && sentencesOf(scene).length === 1 && sentencesOf(scene)[0]!.end === '?'),
  );
  /** How well a box reads pointed at from `x`, best side: 0 on a clear diagonal, more negative the steeper or flatter. */
  const readsFrom = (x: number, box: Box): number => {
    let best = -40;
    for (const side of SIDES) {
      const a = pointAngle(shoulderAt(x, side), box, side, g.clear[side]);
      if (!a.feasible) continue;
      best = Math.max(best, -Math.max(0, Math.abs(a.centre - IDEAL_ANGLE) - ANGLE_EASE));
    }
    return best;
  };
  /** The best place to stand for these boxes (weighted), from `now`: how they read, less the walk. */
  const markFor = (boxes: Array<{box: Box; weight: number}>, now: number, wantMove: boolean, comeBack = false): number => {
    let best = now;
    let bestScore = -Infinity;
    for (let x = g.xMin; x <= g.xMax + 0.01; x += 4) {
      // Away from the plush too long: back within reach of it.
      if (comeBack && x > g.xTether - 8) continue;
      let score = 0;
      let total = 0;
      for (const {box, weight} of boxes) {
        score += weight * readsFrom(x, box);
        total += weight;
      }
      score = score / Math.max(1e-9, total) - 0.01 * Math.abs(x - now);
      // A new picture asks for a new place: standing still for it costs a little.
      if (wantMove && Math.abs(x - now) < 60) score -= 5;
      if (score > bestScore + 1e-9) {
        bestScore = score;
        best = x;
      }
    }
    return best;
  };

  const foci: ActingPlan['foci'] = [];
  let lastStrike = -Infinity;
  let lastMoveStart = -Infinity;
  let lastNamedEnd = 0;
  const lastWalkEnd = (): number => walks[walks.length - 1]?.e ?? -Infinity;
  const lastBusyEnd = (): number => busy.filter((b) => b.who === 'doctor').reduce((end, b) => Math.max(end, b.to), 0);
  /**
   * Home, when nothing is named for a while: in the first free window after `after`, leaving him at least a second at
   * home before he must set off again for `nextMark` at `nextF`. Not when the next place is where he stands now.
   */
  const restBetween = (after: number, nextF: number, nextMark: number | null): void => {
    const x = xAt(after);
    if (Math.abs(x - g.homeX) <= SIDE_STEP) return;
    if (nextMark !== null && Math.abs(nextMark - x) < 80) return;
    const back = walkFrames(Math.abs(x - g.homeX));
    const away = nextMark === null ? 0 : walkFrames(Math.abs(nextMark - g.homeX));
    const leaveBy = nextF - 15 - away - 30;
    const from = Math.max(after + HOLD, lastWalkEnd() + HOLD, lastMoveStart + MOVE_GAP);
    if (from + back > leaveBy) return;
    for (const pass of [0, 1]) {
      for (let s = from; s + back <= leaveBy; s++) {
        if (pass === 0 && inFlight(s, s + back)) continue;
        if (pass === 1 && !follows(s, s + back)) continue;
        if (onBeat(s) || !fits('doctor', s, s + back, undefined, true)) continue;
        const walk = placeWalk(s, g.homeX, 'home');
        if (walk) lastMoveStart = s;
        return;
      }
    }
  };
  /** How long he has been beyond the tether (with a margin) at a frame, from the walks placed so far. */
  const awayFor = (frame: number): number => {
    if (xAt(frame) <= g.xTether - 8) return 0;
    let from = frame;
    while (from > 0 && xAt(from - 1) > g.xTether - 8) from--;
    return frame - from;
  };
  /** Home, after a long stretch away from the plush: in the first window from `after` that fits, within eight seconds. */
  const comeHome = (after: number): void => {
    const x = xAt(after);
    if (Math.abs(x - g.homeX) <= SIDE_STEP) return;
    const back = walkFrames(Math.abs(x - g.homeX));
    const from = Math.max(after, lastWalkEnd() + HOLD, lastMoveStart + MOVE_GAP);
    for (const pass of [0, 1]) {
      for (let s = from; s <= from + 240; s++) {
        if (pass === 0 && inFlight(s, s + back)) continue;
        if (pass === 1 && !follows(s, s + back)) continue;
        if (onBeat(s) || !fits('doctor', s, s + back, undefined, true)) continue;
        const walk = placeWalk(s, g.homeX, 'home');
        if (walk) lastMoveStart = s;
        return;
      }
    }
  };
  /** Home in a window, if he is away and a walk fits there: on the empty board before the why, for one. */
  const goHomeWithin = (from: number, by: number, why: string): Walk | null => {
    if (Math.abs(xAt(from) - g.homeX) <= SIDE_STEP) return null;
    const frames = walkFrames(Math.abs(xAt(from) - g.homeX));
    for (const pass of [0, 1]) {
      for (let s = Math.max(from, lastWalkEnd() + HOLD); s + frames <= by; s++) {
        if (pass === 0 && inFlight(s, s + frames)) continue;
        if (!fits('doctor', s, s + frames, undefined, true)) continue;
        const walk = placeWalk(s, g.homeX, why);
        if (walk) lastMoveStart = s;
        return walk;
      }
    }
    return null;
  };

  // The lane button of the small subscribe is placed in its turn, with the foci, where he is when it comes.
  const smallSubscribes = plan.subscribe.filter((window) => window.size === 'small');
  let nextSubscribe = 0;
  /** The first frame kept for the next small subscribe not placed yet, or null. */
  function pendingSubscribe(): number | null {
    return nextSubscribe < smallSubscribes.length ? smallSubscribes[nextSubscribe]!.from - 30 : null;
  }
  /**
   * The small subscribe as a button standing in the lane (acting.md 7.5): it rises beside him, on the side with room
   * for it (never over the plush), he steps up to it, presses it with his finger on its press frame, and hops for joy.
   */
  const placeSubscribe = (window: (typeof smallSubscribes)[number]): void => {
    const press = window.press;
    const from = window.from;
    const to = window.from + window.durationInFrames;
    const x0 = xAt(from - 30);
    // The fingertip reaches the button's near end at his waist: a little out from his shoulder, a little down.
    const reachX = rig.doctor.tapReach !== undefined ? rig.doctor.tapReach * D : Math.abs(rig.doctor.shoulder.R.x) * D + 0.62 * armLength;
    // The bell at the button's far end from him: its left when the button is on his left, its right when on his right.
    const bellOf = {L: 'left', R: 'right'} as const;
    const aside = plan.style === 2;
    const size = aside ? LANE_BUTTON_STYLE2 : LANE_BUTTON;
    const localOf = {
      L: subscribeButton({cx: 0, cy: 0, w: size.w, h: size.h}, 'small', false, bellOf.L),
      R: subscribeButton({cx: 0, cy: 0, w: size.w, h: size.h}, 'small', false, bellOf.R),
    };
    // The button's near end, from its box's centre, on each side of him: its right end when it is on his left.
    const nearOf = {
      L: {x: localOf.L.x + localOf.L.w - 0.5 * localOf.L.h, y: localOf.L.y + 0.5 * localOf.L.h},
      R: {x: localOf.R.x + 0.5 * localOf.R.h, y: localOf.R.y + 0.5 * localOf.R.h},
    };
    // At his waist; and with a band of captions, higher if need be, so that the whole button stands on the band.
    const tapY = Math.min(g.floor - 0.45 * DOCTOR_HEIGHT, g.shelf - BUTTON_ON_SHELF - size.h / 2 + Math.min(nearOf.L.y, nearOf.R.y));
    const stepLength = 52;
    // Where he may stand with it on each side: the whole box clear of the plush and inside the lane.
    const plushRight = g.seatX + g.width.plush / 2 + 16;
    // And, on a board drawn scaled, nothing of it past the x drawn at `SAFE.right` (`BoardPlan.reach`): the button column.
    const laneRight = Math.min(g.lane.x + g.lane.width - 8, plan.reach ?? Infinity);
    // The larger button of style 2 may stand where the plush's seat is only in a design whose plush is not sitting
    // there: one that comes on to press the button (it stands him a plush's width from it, `tapReach`) and, for a
    // button he presses alone, stays away. A plush that sits beside him all through keeps its seat, clear of the button.
    const seatFree = aside && rig.doctor.tapReach !== undefined;
    const leftMost = (seatFree ? g.lane.x + 8 : plushRight) + reachX + nearOf.L.x + size.w / 2;
    const rightMost = laneRight - reachX + nearOf.R.x - size.w / 2;
    const options = [
      ...(leftMost <= g.xMax ? [{side: 'L' as Side, stand: clamp(x0 - stepLength, Math.max(leftMost, g.xMin), g.xMax)}] : []),
      ...(rightMost >= g.xMin ? [{side: 'R' as Side, stand: clamp(x0 + stepLength, g.xMin, Math.min(rightMost, g.xMax))}] : []),
    ];
    // A lane beside the stage (the widescreen lesson's, where he is drawn larger in a lane of his own, too narrow for the
    // button beside him) has none: the board draws the small subscribe in its strip instead (`BoardParts` in Short.tsx).
    // A lane under the strip (a Short's) always has one, where he stands when neither side has room, as it always had.
    if (!g.underStrip) return;
    // The one that is a step away, nearest a step's length; the button on his left (its bell away from him) on a tie.
    const chosen = options.sort((a, b) => Math.abs(Math.abs(a.stand - x0) - stepLength) - Math.abs(Math.abs(b.stand - x0) - stepLength))[0] ?? {side: 'R' as Side, stand: x0};
    const side = chosen.side;
    const stand = chosen.stand;
    const out = side === 'R' ? 1 : -1;
    const tap = {x: stand + out * reachX, y: tapY};
    // The box round the bell and the button, placed so the button's near end is under his fingertip.
    const near = nearOf[side];
    const box = {cx: tap.x - near.x, cy: tap.y - near.y, w: size.w, h: size.h};
    const local = localOf[side];
    const button = {x: box.cx + local.x, y: box.cy + local.y, w: local.w, h: local.h};
    buttons.push({from, to, press, box, tap, side, bell: bellOf[side], button, ...(aside ? {aside: true as const} : {})});
    // The step to it, the tap, the hop: one phrase, which nothing else may cut into.
    const group = 'subscribe';
    if (Math.abs(stand - x0) >= SIDE_STEP) {
      // As late as lets him arrive before the tap's wind-up, no sooner than its reserved time.
      const length = walkFrames(Math.abs(stand - x0));
      const walk = placeWalk(Math.max(from - 30, press - 10 - length), stand, 'subscribe step', group);
      if (walk) lastMoveStart = walk.s;
    }
    const hand: Pose = {reach: {kind: 'at', point: tap}, unroll: 1, shape: 'point', squash: 0};
    if (side === 'L' && holding(press - 12)) release(press - 12);
    take('doctor', 'tap', press - 8, press + 12, group);
    arms[side].push({from: press - 8, at: press - 5, pose: {reach: {kind: 'at', point: {x: tap.x, y: tap.y - 15}}, unroll: 0.9, shape: 'point'}, curve: 'sine'});
    arms[side].push({from: press - 4, at: press, pose: hand, curve: 'in'});
    arms[side].push({from: press, at: press + 2, pose: {...hand, squash: 1}, curve: 'out'});
    // Off the button at once, before its word turns: the open hand low at his side of it, clear of "Subscribed".
    const off = {x: tap.x - out * (0.5 * local.h + LANE_BUTTON_CLEAR), y: tap.y + 0.25 * local.h};
    arms[side].push({from: press + 2, at: press + 7, pose: {reach: {kind: 'at', point: off}, unroll: 0.9, shape: 'open'}, curve: 'out'});
    // The hop of joy after it: a crouch, up (no higher than the ceiling allows), and down.
    take('doctor', 'hop', press + 10, press + 30, group);
    body.push({at: press + 8, rise: 4, hold: 0, fall: 4, amount: 1, rise_px: -5});
    body.push({at: press + 13, rise: 6, hold: 0, fall: 8, amount: 1, rise_px: 8});
    arms[side].push({from: press + 22, at: press + 34, pose: REST_POSE, curve: 'sine'});
    take('doctor', 'subscribe out', press + 30, press + 36, group);
    // His eyes go to the button as it comes, unless a message is still flying; at the tap they are on it whatever flies.
    look(from + 1, press - 13, 6, {kind: 'point', at: tap});
    look(press - 12, press + 4, 9, {kind: 'point', at: tap});
    look(press + 5, press + 40, 8, {kind: 'viewer'});
    accent('excited', from + 1, press + 4, 'the subscribe button', 6);
    accent('joyful', press + 4, press + 40, 'the subscribe press', 6);
    plushMoves.push({kind: 'clap', from: press + 4, to: press + 34});
    plushLooks.push({from: from + 3, to: press + 4, priority: 6, look: {kind: 'point', at: tap}});
    avoidBlink.push([press - 6, press + 4]);
    lastStrike = Math.max(lastStrike, press);
    lastNamedEnd = Math.max(lastNamedEnd, press + 36);
    // Away from the plush too long by now: home after the hop.
    if (awayFor(press + 36) > AWAY_MOST - 360) comeHome(press + 38);
  };
  // The subscribe's phrase is reserved before anything else is placed: it is the owner's beat.
  for (const window of smallSubscribes) take('doctor', 'subscribe', window.from - 30, window.press + 36, 'subscribe');

  let homeForWhy: Walk | null = null;
  let whyDone = !whyScene;
  let previousScene = -1;
  let previousFocus = 0;
  for (let i = 0; i < primaries.length; i++) {
    const beat = primaries[i]!;
    const target = pointTarget(beat);
    if (!target) continue;
    const F = beat.frame;
    while (nextSubscribe < smallSubscribes.length && smallSubscribes[nextSubscribe]!.from - 40 <= F) placeSubscribe(smallSubscribes[nextSubscribe++]!);
    // Every primary beat shows on his face, pointed at or not.
    accentForBeat(beat);
    plushMoves.push({kind: 'perk', from: F + 4, to: F + 14, dir: Math.sign(target.box.cx - g.seatX)});
    // The why is thought over at home: he goes home as the board empties before it, and neither walks nor points in it.
    if (whyScene && !whyDone && F >= whyScene.from - 30) {
      whyDone = true;
      homeForWhy = goHomeWithin(Math.max(lastNamedEnd + HOLD, whyScene.from - 70), whyScene.from + 24, 'home for the why');
    }
    if (whyScene && F >= whyScene.from && F < whyScene.to) {
      look(F - LOOK_LEAD, F + 30, 4, {kind: 'point', at: centreOf(target.box)});
      continue;
    }
    // A new picture: the first focus of a scene.
    const first = beat.scene !== previousScene;
    previousScene = beat.scene;
    const scene = plan.scenes[beat.scene]!;
    // Where he should stand: for a new picture, the place its first boxes read best from; else this box's.
    const ahead = primaries
      .slice(i, i + 8)
      .filter((other) => other.scene === beat.scene && other.frame <= F + (first ? 240 : 90))
      .map((other) => pointTarget(other))
      .filter((t): t is Target => t !== null);
    // In the hook, the reveal is coming: he stands where it reads too.
    if (revealTarget && hookScene && beat.scene === hookScene.index) ahead.push(revealTarget);
    const now = xAt(F - 1);
    // How long he has been beyond the tether: past most of AWAY_MOST, this place must bring him back.
    const comeBack = awayFor(F - 1) > AWAY_MOST - 360;
    const mark = markFor(
      ahead.map((t, k) => ({box: t.box, weight: k === 0 ? 1 : 0.5})),
      now,
      first && scene.role !== 'subscribe',
      comeBack,
    );
    foci.push({frame: F, beat, target, mark, first});
    // Home between beats, when the last one was long ago and the next place is elsewhere.
    if (F - lastNamedEnd >= REST_GAP + 30) restBetween(lastNamedEnd, F, mark);
    // The hook's reveal must read: if it would not from where he will stand, he steps to a place it reads from first.
    if (revealTarget && F >= revealFrame - 40 && revealFrame > 0) {
      const H0 = revealFrame;
      const box = revealTarget.box;
      revealFrame = -Infinity;
      const there = xAt(H0 - 13);
      if (readsFrom(there, box) <= -39) {
        let best: number | null = null;
        for (let x = g.xMin; x <= g.xMax + 0.01; x += 4) if (readsFrom(x, box) > -39 && (best === null || Math.abs(x - there) < Math.abs(best - there))) best = x;
        if (best !== null) {
          const walk = findWalk(best, H0 - 15, Math.max(previousFocus + 1, lastMoveStart + MOVE_GAP, 8), 'reveal step', 'hook');
          if (walk) lastMoveStart = walk.s;
          // He never walks with a hand up: a step that comes while the invite's palm would be up keeps it down.
          if (walk && invitePalm && walk.s < invitePalm.end + REST_DROP && walk.e > invitePalm.key.from) {
            arms.R.splice(arms.R.indexOf(invitePalm.key), 1);
            invitePalm = null;
          }
        }
      }
    }
    let moved = false;
    const here = xAt(F - 1);
    const poorly = readsFrom(here, target.box) < -6;
    // He walks to a box only to point at it as he arrives: a walk always ends in its point.
    const willPoint = F - lastStrike >= POINT_GAP && pointFits(F, target.box, `move ${F}`);
    if (willPoint && Math.abs(mark - here) >= SIDE_STEP && (first || poorly || comeBack || Math.abs(mark - here) >= 60) && F - lastMoveStart >= MOVE_GAP) {
      const limit = first || F - scene.enters[0] < 40 ? Infinity : MOVE_MAX;
      const earliest = Math.max(lastMoveStart + MOVE_GAP, first ? scene.from - 60 : scene.from - 20, previousFocus + 1, 8);
      // The whole way if a window allows, else as much of it as fits, and at least a side-step; only to a place the
      // box reads from.
      for (const share of [1, 0.7, 0.45]) {
        const wanted = here + clamp((mark - here) * share, -limit, limit);
        if (Math.abs(wanted - here) < SIDE_STEP) break;
        if (readsFrom(wanted, target.box) <= -39) continue;
        const walk = findWalk(wanted, F - ARRIVE, earliest, `to ${target.id} at ${F}`, `move ${F}`);
        log?.(`focus ${F} ${target.id}: from ${here.toFixed(0)} to ${wanted.toFixed(0)} (mark ${mark.toFixed(0)}, share ${share}) in [${earliest}, ${F - ARRIVE}] needs ${walkFrames(Math.abs(wanted - here))}: ${walk ? `walk ${walk.s}-${walk.e}` : 'no window'}`);
        if (walk) {
          moved = true;
          lastMoveStart = walk.s;
          break;
        }
      }
    } else if (Math.abs(mark - here) >= SIDE_STEP) {
      log?.(`focus ${F} ${target.id}: no move from ${here.toFixed(0)} to mark ${mark.toFixed(0)}: willPoint ${willPoint} first ${first} poorly ${poorly} sinceMove ${F - lastMoveStart}`);
    }
    previousFocus = F;
    // The point: on the beat, no closer than POINT_GAP to the last one, from where he stands.
    const x = xAt(F);
    const reads = readsFrom(x, target.box) > -39;
    const nextPrimary = primaries.slice(i + 1).find((other) => other.frame - F >= POINT_GAP);
    // A coming focus wants him elsewhere (a new picture, or a box that reads only from afar): this point drops in time
    // for that walk, or gives way to it, so that he moves.
    let next = nextPrimary?.frame ?? Infinity;
    if (!moved) {
      for (const other of primaries.slice(i + 1)) {
        if (other.frame - F > 240) break;
        if ((whyScene && other.scene === whyScene.index) || plan.scenes[other.scene]!.role === 'subscribe') break;
        const fresh = other.scene !== beat.scene;
        const boxes = primaries
          .filter((more) => more.scene === other.scene && more.frame >= other.frame && more.frame <= other.frame + (fresh ? 240 : 90))
          .map((more) => pointTarget(more))
          .filter((t): t is Target => t !== null);
        const station = markFor(boxes.map((t, k) => ({box: t.box, weight: k === 0 ? 1 : 0.5})), x, fresh);
        if (Math.abs(station - x) < (fresh ? 60 : 120)) continue;
        const length = walkFrames(Math.abs(station - x));
        const latestDropEnd = other.frame - ARRIVE - length - 2;
        // Giving way helps only if the walk then has room, for most of the way at least: from this beat's wind-up to
        // the other's, clear of the twelve frames after each primary beat it would start on.
        const room = other.frame - ARRIVE - (F - POINT.windup - POINT.held - POINT.strike);
        if (F + POINT_HOLD.least + POINT.drop > latestDropEnd) next = room >= walkFrames(0.7 * Math.abs(station - x)) + 12 ? -Infinity : next;
        else next = Math.min(next, latestDropEnd + 13 + HOLD);
        break;
      }
    }
    const placed = F - lastStrike >= POINT_GAP && reads && next !== -Infinity ? pointAt(F, target.box, beat, {why: target.id, ...(moved ? {group: `move ${F}`} : {}), ...(Number.isFinite(next) ? {next} : {})}) : null;
    if (!placed) log?.(`focus ${F} ${target.id}: no point (gap ${F - lastStrike >= POINT_GAP}, reads ${readsFrom(x, target.box).toFixed(0)}, keeps time ${next !== -Infinity})`);
    if (!placed && comeBack && !moved) comeHome(F + 14);
    if (!placed) {
      // A glance and a chin-point instead.
      look(F - LOOK_LEAD, F + 30, 4, {kind: 'point', at: centreOf(target.box)});
      nods.push({at: F, rise: 4, hold: 2, fall: 8, amount: 4});
      lastNamedEnd = Math.max(lastNamedEnd, F + 20);
      continue;
    }
    lastStrike = F;
    lastNamedEnd = Math.max(lastNamedEnd, placed.drop + POINT.drop);
    if (comeBack && !moved) comeHome(placed.drop + POINT.drop + 2);
    avoidBlink.push([F - 6, F + 10]);
    plushLooks.push({from: F + 6, to: F + 40, priority: 3, look: {kind: 'point', at: centreOf(target.box)}});
  }
  while (nextSubscribe < smallSubscribes.length) placeSubscribe(smallSubscribes[nextSubscribe++]!);

  if (whyScene && !whyDone) homeForWhy = goHomeWithin(Math.max(lastNamedEnd + HOLD, whyScene.from - 70), whyScene.from + 24, 'home for the why');
  // The last stretch before the outro: home if nothing is named for a while.
  if (outroStart - lastNamedEnd >= REST_GAP + 30) restBetween(lastNamedEnd, outroStart, null);

  // ================================================================ 4. the outro: to the plush, the hug, the waves, the name
  if (outro) {
    const said = sentencesOf(outro);
    const firstWord = said[0]?.from ?? outro.speech[0];
    // He goes to the plush's side, snug against it, at the outro's start.
    const hugX = g.hugX;
    let arrived = outro.from;
    if (Math.abs(xAt(outro.from) - hugX) >= 4) {
      const walk = placeWalk(Math.max(outro.from, lastBusyEnd() + HOLD), hugX, 'outro to the plush', 'outro');
      if (walk) arrived = walk.e;
    }
    const hugFrom = Math.max(firstWord + 3, arrived + 4);
    const hugTo = hugFrom + 46;
    const reachIn = 12;
    // His near arm round the plush's near shoulder, clear of its face; its near arm round his back.
    const shoulderTop = {x: g.seatX + rig.plush.shoulder.R.x * g.scale.plush - 4, y: g.shelf + rig.plush.shoulder.R.y * g.scale.plush - 6};
    take('doctor', 'hug', hugFrom, hugTo, 'outro');
    if (holding(hugFrom)) arms.L.push({from: hugFrom - 4, at: hugFrom, pose: REST_POSE, curve: 'sine'});
    arms.L.push({from: hugFrom, at: hugFrom + reachIn, pose: {reach: {kind: 'at', point: shoulderTop}, unroll: 1, shape: 'open'}, curve: 'sine'});
    arms.L.push({from: hugTo - 10, at: hugTo, pose: {reach: {kind: 'at', point: {x: g.held.x - (g.homeX - hugX), y: g.held.y}}, unroll: 1, shape: 'grip'}, curve: 'sine'});
    plushArms.R.push({from: hugFrom - 2, mode: 'posed', target: {x: hugX + g.width.doctor * 0.05, y: g.pelvisY - 40}, frames: 10});
    plushArms.R.push({from: hugFrom + 8, mode: 'hug', target: {x: hugX + g.width.doctor * 0.28, y: g.pelvisY - 50}, frames: 6});
    plushArms.R.push({from: hugTo - 10, mode: 'posed', target: {x: hugX + g.width.doctor * 0.05, y: g.pelvisY - 30}, frames: 6});
    plushArms.R.push({from: hugTo - 4, mode: 'held', target: {x: g.held.x - (g.homeX - hugX), y: g.held.y}, frames: 8});
    hug.push([hugFrom + 10, hugTo - 10]);
    plushMoves.push({kind: 'lean', from: hugFrom, to: hugTo, dir: 1});
    plushMoves.push({kind: 'glad', from: hugFrom + 2, to: hugTo + 10});
    accent('joyful', hugFrom, hugTo + 4, 'the hug', 6);
    body.push({at: hugFrom, rise: 12, hold: 20, fall: 10, amount: 1, lean: 2, bend: -4});
    // The air tap on the full card's press, the thumb to his chest on the channel's name, then both wave to the end.
    const card = plan.subscribe.find((window) => window.size === 'full');
    let waveStart = hugTo + 2;
    if (card && card.press > hugTo + 10 && card.press < last - 40) {
      gesture(free, card.press - 6, card.press, card.press + 4, 8, {reach: bodyAt(90, -150), unroll: 1.05, shape: 'point'}, 'gesture air tap', 'outro', false);
      waveStart = Math.max(waveStart, card.press + 14);
    }
    const nameAt = findName(words, outro);
    if (nameAt) {
      const [from, to] = [wordFrame(nameAt[0]), Math.round(words[nameAt[1]]!.end * 30)];
      if (from > waveStart + 10) {
        gesture(free, from - 8, from, to, 10, {reach: bodyAt(4, -64), unroll: 1, shape: 'thumbsUp'}, 'gesture name', 'outro', false);
        accent('proud', from, to + 2, 'the channel name', 6);
        plushLooks.push({from: from + 4, to: to + 10, priority: 6, look: {kind: 'point', at: {x: hugX, y: g.eyesY}}});
        waveStart = Math.max(waveStart, to + 12);
      }
    }
    const lastSentence = said[said.length - 1];
    const finalWave = Math.max(waveStart, Math.min(lastSentence?.from ?? waveStart, last - 60));
    take('doctor', 'wave', finalWave, finalWave + 11, 'outro');
    arms[free].push({from: finalWave, at: finalWave + 11, pose: {reach: bodyAt(86, -134), unroll: 1, shape: 'wave'}, curve: 'sine'});
    waves.push({arm: free, from: finalWave + 8, to: frames + 30});
    // Its far mitt up and out beside its head, the forearm raised and clear of its face and ear, open.
    plushArms.L.push({from: finalWave + 2, mode: 'posed', target: {x: g.seatX + rig.plush.shoulder.L.x * g.scale.plush - 60, y: g.shelf + rig.plush.shoulder.L.y * g.scale.plush - 84}, frames: 14});
    plushMoves.push({kind: 'wave', from: finalWave + 14, to: frames + 30});
    look(outro.from, last + 1, 2, {kind: 'viewer'});
    plushLooks.push({from: firstWord, to: last + 1, priority: 2, look: {kind: 'viewer'}});
    avoidBlink.push([last - 20, last + 1]);
  }

  // The points placed before the walks choose their arm now that it is known where he stands.
  for (const run of deferred) run();
  // The invite's palm draws back into the reveal's wind-up when the right arm points; otherwise it comes down as the
  // invite ends, and one that would come after the wind-up is never raised.
  if (invitePalm) {
    const reveal = points.find((point) => point.why === 'reveal');
    const windup = reveal ? reveal.frame - REVEAL_STRIKE - POINT.held - POINT.windup : Infinity;
    if (reveal?.arm === 'R') {
      if (invitePalm.key.from >= windup - 1) arms.R.splice(arms.R.indexOf(invitePalm.key), 1);
    } else {
      arms.R.push({from: Math.max(invitePalm.key.at, invitePalm.end), at: Math.max(invitePalm.key.at, invitePalm.end) + REST_DROP, pose: REST_POSE, curve: 'sine'});
    }
  }

  // ================================================================ 5. arrivals: a nod, a small cheer on what lands well
  let lastCheer = -Infinity;
  const payoff = (() => {
    const end = plan.scenes.find((scene) => scene.role === 'why' || scene.role === 'recap')?.from ?? outroStart;
    const oks = plan.beats.filter((beat) => beat.outcome === 'ok' && beat.does !== 'subscribe' && beat.frame < end);
    return oks[oks.length - 1] ?? null;
  })();
  /** A line about a problem: a question, a denial or a failure near it. No cheer there, ever. */
  const problemAt = (frame: number): boolean => {
    const sentence = spanAt(sentences, frame) ?? sentences.find((s) => s.from > frame && s.from - frame < 20) ?? null;
    if (sentence) {
      if (sentence.end === '?') return true;
      for (let w = sentence.first; w <= sentence.last; w++) if (NEGATIONS.has(cleanWord(w))) return true;
    }
    if (sentences.some((s) => s.end === '?' && Math.abs(wordFrame(s.last) - frame) < 30)) return true;
    return failures.some((fail) => Math.abs((fail.head ? fail.until : fail.frame) - frame) < 90);
  };
  for (const beat of plan.beats) {
    if ((beat.does === 'note' || beat.does === 'highlight') && (beat.color === 'cyan' || beat.color === 'green') && beat.frame < outroStart && !(hookScene && beat.frame < hookScene.to) && !problemAt(beat.frame)) {
      plushMoves.push({kind: 'clap', from: beat.frame + 8, to: beat.frame + 38});
    }
    if (beat.outcome !== 'ok' || beat.does === 'subscribe' || beat.frame >= outroStart) continue;
    const arrival = beat.head ? beat.until : beat.frame;
    const inHook = hookScene !== undefined && arrival < hookScene.to;
    nods.push({at: arrival, rise: 5, hold: 0, fall: 7, amount: 7});
    if (beat === payoff) nods.push({at: arrival + 12, rise: 5, hold: 0, fall: 7, amount: 6});
    accent(beat === payoff ? 'joyful' : 'happy', arrival, arrival + (beat === payoff ? 50 : 36), beat === payoff ? 'the payoff' : 'an arrival', beat === payoff ? 5 : 4);
    const problem = inHook || problemAt(arrival);
    if (!problem && (beat === payoff || arrival - lastCheer >= 120) && fits('doctor', arrival + 4, arrival + 14)) {
      const thumbs = beat !== payoff && hash01(beat.listed ?? arrival, SEEDS.doctor) < 0.5;
      const pose: Pose = thumbs ? {reach: bodyAt(82, -90), unroll: 1, shape: 'thumbsUp'} : {reach: bodyAt(76, -110), unroll: 1, shape: 'fist'};
      if (gesture(free, arrival + 4, arrival + 12, arrival + 22, 10, pose, 'cheer')) lastCheer = arrival;
    }
    if (beat === payoff) plushMoves.push({kind: 'cheer', from: arrival + 6, to: arrival + 40});
    else if (!problem) plushMoves.push({kind: 'clap', from: arrival + 6, to: arrival + 36});
    else plushMoves.push({kind: 'nod', from: arrival + 4, to: arrival + 16});
  }

  // ================================================================ 6. the why, questions to the viewer, the recap's pride
  if (whyScene) {
    const said = sentencesOf(whyScene);
    const lastWord = said.length > 0 ? wordFrame(said[said.length - 1]!.last) : whyScene.speech[1];
    const start = Math.max(whyScene.from + 4, (homeForWhy?.e ?? 0) + 6);
    accent('thinking', start, whyScene.speech[1] + 12, 'the why', 6);
    // His eyes go up and away, toward his plush, then come back to the board, and to the viewer on the last word.
    look(start, start + 20, 7, {kind: 'point', at: {x: g.seatX, y: g.lane.y - 260}});
    look(lastWord - 2, whyScene.speech[1] + 12, 7, {kind: 'viewer'});
    brow.push({at: lastWord - 2, rise: 4, hold: 10, fall: 10, amount: 0.4});
    gesture(free, start, start + 12, whyScene.speech[1] + 12, 12, {reach: bodyAt(14, -70), unroll: 1, shape: 'fist'}, 'thinking');
    plushMoves.push({kind: 'tilt', from: start + 6, to: whyScene.speech[1] + 6});
  }
  for (const sentence of sentences) {
    if (sentence.end !== '?' || sentence.from < (hookScene?.to ?? 0) || sentence.from >= outroStart) continue;
    if (whyScene && sentence.from >= whyScene.from && sentence.from < whyScene.to) continue;
    const lastWord = wordFrame(sentence.last);
    look(lastWord - 4, sentence.to + 10, 5, {kind: 'viewer'});
    accent('curious', lastWord - 2, sentence.to + 12, 'a question', 3);
    body.push({at: lastWord - 2, rise: 8, hold: Math.max(0, sentence.to - lastWord + 6), fall: 10, amount: 1, lean: 3, scale: 0.02});
    gesture(free, lastWord - 4, lastWord + 4, sentence.to + 10, 10, {reach: bodyAt(62, -40), unroll: 0.8, shape: 'open'}, 'question');
    plushMoves.push({kind: 'tilt', from: lastWord + 6, to: sentence.to + 24});
    plushLooks.push({from: lastWord + 2, to: sentence.to + 20, priority: 4, look: {kind: 'viewer'}});
    avoidBlink.push([lastWord - 6, lastWord + 6]);
  }
  const recap = plan.scenes.find((scene) => scene.role === 'recap');
  if (recap) {
    const ticks = plan.beats.filter((beat) => beat.scene === recap.index && (beat.does === 'tick' || beat.does === 'takeaway' || beat.outcome === 'ok' || beat.does === 'note'));
    const lastTick = ticks[ticks.length - 1];
    const proudAt = (lastTick ? (lastTick.head ? lastTick.until : lastTick.frame) : recap.from + 60) + 10;
    if (proudAt < recap.to - 20) {
      accent('proud', proudAt, recap.to + 2, 'the recap', 6);
      body.push({at: proudAt, rise: 10, hold: Math.max(0, recap.to - proudAt - 22), fall: 12, amount: 1, scale: 0.04, lean: -2});
      plushMoves.push({kind: 'cheer', from: proudAt + 4, to: proudAt + 40});
    } else accent('proud', recap.from + 10, recap.to + 2, 'the recap', 1);
    for (const beat of ticks) if (beat.does === 'tick') plushMoves.push({kind: 'nod', from: beat.frame + 4, to: beat.frame + 16});
  }
  const nextScene = plan.scenes.find((scene) => scene.role === 'next');
  if (nextScene) accent('curious', nextScene.speech[0], nextScene.to, 'the next episode', 1);

  // ================================================================ 7. the voice: micro-acting from the words
  let lastStress = -Infinity;
  words.forEach((word, index) => {
    const text = cleanWord(index);
    const at = wordFrame(index);
    if (NEGATIONS.has(text)) knit.push({at, rise: 3, hold: Math.max(2, Math.round((word.spokenEnd - word.start) * 30)), fall: 8, amount: 0.35});
    const opens = index === 0 || /[.?!।]$/.test(words[index - 1]!.text);
    if (opens && QUESTION_WORDS.has(text)) brow.push({at, rise: 3, hold: 6, fall: 8, amount: 0.35});
    if (NUMBERS.test(text)) bob.push({at, rise: 3, hold: 0, fall: 6, amount: 2.5});
    const weight = wordWeight(mouth, index);
    if (weight >= 0.55) {
      const peak = stressFrame(mouth, index);
      if (peak - lastStress >= 12) {
        brow.push({at: peak - 3, rise: 3, hold: 1, fall: 8, amount: 0.4 * weight});
        bob.push({at: peak - 4, rise: 4, hold: 0, fall: 6, amount: 4 * weight});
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
    if (inFlight(peak - 2, peak + 30) || walks.some((walk) => peak + 30 > walk.s - HOLD && peak - 2 < walk.e + HOLD)) return;
    if (gesture(free, peak - 2, peak + 4, peak + 8, 10, {reach: bodyAt(58, -62), unroll: 0.7, shape: 'open'}, 'gesture talking beat')) lastBeatGesture = peak;
  });

  // ================================================================ 8. gaze on the board's beats
  for (const beat of plan.beats) {
    if (beat.frame >= outroStart && beat.does !== 'subscribe') continue;
    const first = beat.targets[0];
    if (beat.head) {
      // His eyes ride the message's head while it flies: above everything but the subscribe and the invite.
      const fallback = first ? centreOf(first.box) : {x: g.homeX, y: g.eyesY};
      look(beat.frame, beat.until, 7.5, {kind: 'head', beat, fallback});
      plushLooks.push({from: beat.frame + 8, to: beat.until + 8, priority: 3, look: {kind: 'head', beat, fallback}});
    } else if (first && first.kind === 'strip' && beat.does === 'note') {
      // A note in the strip: a glance up at it, and an open palm toward it with whichever hand is free.
      look(beat.frame - LOOK_LEAD, beat.frame + 30, 4, {kind: 'point', at: {x: centreOf(first.box).x, y: g.ceiling}});
      const x = xAt(beat.frame);
      const toward: Side = centreOf(first.box).x >= x ? 'R' : 'L';
      const dx = toward === 'R' ? 70 : -70;
      gesture(toward, beat.frame - 3, beat.frame + 8, beat.frame + 30, 12, {reach: bodyAt(dx, -150), unroll: 0.9, shape: 'open'}, 'present');
      accentForNote(beat);
    } else if (first && first.kind !== 'strip') {
      look(beat.frame - LOOK_LEAD, beat.frame + 45, 2, {kind: 'point', at: centreOf(first.box)});
    }
  }
  // Back to the viewer while he speaks, when nothing has happened for a while.
  const beatFrames = plan.beats.map((beat) => beat.frame).sort((a, b) => a - b);
  for (let i = 0; i < beatFrames.length; i++) {
    const quiet = Math.max(beatFrames[i]!, plan.beats.find((beat) => beat.frame === beatFrames[i])?.until ?? beatFrames[i]!) + VIEWER_AFTER;
    const next = beatFrames.find((frame) => frame > beatFrames[i]!) ?? frames;
    if (next > quiet + 12) look(quiet, next - 4, 1, {kind: 'viewer'});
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

  // ================================================================ 9. the plush: its gestures, at most one per PLUSH_GAP except shared moments
  const plushPlaced: PlushMove[] = [];
  const SHARED = new Set(['clap', 'cheer', 'wave', 'shrug']);
  const LIMIT: Record<string, number> = {clap: 8, cheer: 3, shrug: 4};
  const counted: Record<string, number> = {};
  let lastPlush = -Infinity;
  let lastClap = -Infinity;
  // The press of the subscribe and the payoff are shared moments: the plush always claps with him there.
  const sharedClaps = new Set<number>(plan.subscribe.filter((window) => window.size === 'small').map((window) => window.press + 4));
  let lastSmall = -Infinity;
  for (const move of sorted(plushMoves)) {
    const gestureKind = move.kind === 'shrug' || move.kind === 'clap' || move.kind === 'cheer' || move.kind === 'wave';
    if (gestureKind) {
      if (move.kind !== 'wave' && (counted[move.kind] ?? 0) >= (LIMIT[move.kind] ?? Infinity)) continue;
      if (move.kind !== 'wave' && move.from - lastPlush < (SHARED.has(move.kind) ? 60 : PLUSH_GAP)) continue;
      // Claps are spread through the video, about one in ten seconds at most, but at the shared moments.
      if (move.kind === 'clap' && !sharedClaps.has(move.from) && move.from - lastClap < 300) continue;
      if (move.kind === 'clap') lastClap = move.from;
      if (!SHARED.has(move.kind) && !fits('plush', move.from, move.to)) continue;
      counted[move.kind] = (counted[move.kind] ?? 0) + 1;
      lastPlush = move.from;
      take('plush', move.kind, move.from, move.to, SHARED.has(move.kind) ? `shared ${move.from}` : undefined);
    } else if (move.kind === 'perk' || move.kind === 'nod') {
      // Small reactions: at most one every 20 frames, and none inside a gesture.
      if (move.from - lastSmall < 20 || plushPlaced.some((other) => (other.kind === 'clap' || other.kind === 'cheer' || other.kind === 'shrug') && move.from < other.to && move.to > other.from)) continue;
      lastSmall = move.from;
    }
    plushPlaced.push(move);
  }
  // Alone while he is away: it never sits still for more than PLUSH_IDLE_MOST (a perk or a nod is too small to count),
  // but turns to look at him and tilts its head, with a little perk his way. In the gaps between its own moves; none
  // in the outro, where it hugs and waves.
  let stillSince = 0;
  for (let f = 0; f < outroStart - 30; f++) {
    const moving = plushPlaced.some((move) => PLUSH_STIRS.has(move.kind) && f >= move.from && f < move.to);
    if (moving || xAt(f) <= g.xTether - 8) {
      stillSince = f + 1;
      continue;
    }
    if (f - stillSince < PLUSH_IDLE_MOST) continue;
    const length = 24;
    if (plushPlaced.some((move) => PLUSH_STIRS.has(move.kind) && move.from < f + length + 20 && move.to > f - 20)) continue;
    plushPlaced.push({kind: 'tilt', from: f, to: f + length});
    if (!plushPlaced.some((move) => (move.kind === 'perk' || move.kind === 'nod') && Math.abs(move.from - f) < 20)) plushPlaced.push({kind: 'perk', from: f, to: f + 10, dir: Math.sign(xAt(f) - g.seatX) || 1});
    plushLooks.push({from: f - 6, to: f + length + 20, priority: 1, look: {kind: 'point', at: {x: xAt(f), y: g.eyesY}}});
    stillSince = f + length;
  }
  plushPlaced.sort((a, b) => a.from - b.from);

  // ================================================================ 10. the face: baselines and accents, blended
  const faces = resolveFaces(plan.scenes, accents, frames);

  // ================================================================ 11. blinks: a natural schedule, never mid-beat
  const blinks = blinkSchedule(frames, mouth, blinkAt, avoidBlink);

  return {
    geometry: g,
    mouth,
    walks,
    arms: {L: sorted(arms.L), R: sorted(arms.R)},
    gaze,
    look: resolveLooks(gaze, frames),
    faces,
    brow: brow.sort((a, b) => a.at - b.at),
    knit: knit.sort((a, b) => a.at - b.at),
    bob: bob.sort((a, b) => a.at - b.at),
    nods: nods.sort((a, b) => a.at - b.at),
    body: body.sort((a, b) => a.at - b.at),
    blinks,
    hug,
    waves,
    handsUp: handsUpOf(mouth),
    plush: {moves: plushPlaced, arms: {L: sorted(plushArms.L), R: sorted(plushArms.R)}, looks: plushLooks},
    buttons,
    big: busy.map(({who, what, from, to, group}) => ({who, what, from, to, ...(group !== undefined ? {group} : {})})).sort((a, b) => a.from - b.from),
    points: points.sort((a, b) => a.frame - b.frame),
    foci,
    accents: accents.map((entry) => ({frame: entry.from, name: entry.name, why: entry.why})).sort((a, b) => a.frame - b.frame),
    frames,
  };

  // ---------------------------------------------------------------- the accents a beat puts on his face
  function accentForBeat(beat: Beat): void {
    const F = beat.frame;
    switch (beat.does) {
      case 'set':
      case 'store':
        accent('curious', F, F + 26, `a ${beat.does}`, 2);
        return;
      case 'show':
      case 'drop':
      case 'plug':
      case 'add':
      case 'append':
        accent('curiousLight', F, F + 24, `a ${beat.does}`, 2);
        return;
      case 'highlight':
      case 'note':
        accentByColour(beat, F);
        return;
      case 'tick':
      case 'commit':
      case 'recover':
        accent('happy', F, F + 30, `a ${beat.does}`, 2);
        return;
      case 'count':
        accent((beat.ticks?.length ?? 0) > 8 ? 'excited' : 'curious', F, Math.max(F + 20, beat.until), 'a count', 2);
        return;
      case 'fail':
      case 'snap':
      case 'remove':
      case 'truncate':
        return;
      default:
        accent('curiousLight', F, F + 22, `a ${beat.does}`, 1);
    }
  }
  function accentByColour(beat: Beat, F: number): void {
    const byColour: FaceName | null = beat.color === 'red' ? 'worried' : beat.color === 'green' ? 'happy' : beat.color === 'cyan' ? 'excited' : beat.color === 'blue' ? 'curious' : null;
    if (byColour) accent(byColour, F, F + 36, `a ${beat.color} ${beat.does}`, 2);
    else {
      accent('curiousLight', F, F + 30, `a ${beat.does}`, 2);
      brow.push({at: F, rise: 6, hold: 20, fall: 12, amount: 0.3});
    }
  }
  function accentForNote(beat: Beat): void {
    accentByColour(beat, beat.frame);
  }
}

/**
 * The face through the video: each scene's baseline, with the accents over it. An accent that starts while another
 * holds takes over (the higher priority wins a tie); when it ends the face goes back to what lies under it. Every
 * change blends from the face shown at that moment, over 6 to 10 frames, so nothing snaps; an expression holds at
 * least `HOLD` frames before the next unless it is a moment of surprise.
 */
function resolveFaces(scenes: readonly ScenePlan[], accents: ReadonlyArray<{from: number; to: number; face: FaceName | Face; priority: number; name: string}>, frames: number): FaceKey[] {
  const faceOf = (face: FaceName | Face): Face => (typeof face === 'string' ? FACES[face] : face);
  const blendOf = (face: FaceName | Face): number => (typeof face === 'string' ? (BLEND_IN[face] ?? 8) : 8);
  // The target face at every frame, by priority: the scene's baseline, then accents over it.
  type Slot = {face: Face; blend: number; key: string; curve: 'sine' | 'out'; priority: number; from: number};
  const slots: Array<Slot | null> = new Array(frames).fill(null);
  for (const scene of scenes) {
    const role = scene.role ?? 'teach';
    const face = BASELINE[role] ?? BASELINE.teach!;
    for (let f = Math.max(0, scene.from); f < Math.min(frames, scene.to); f++) slots[f] = {face, blend: BLEND_BACK, key: `base ${scene.index}`, curve: 'sine', priority: 0, from: scene.from};
  }
  const ordered = accents.map((entry, index) => ({entry, index})).sort((a, b) => a.entry.priority - b.entry.priority || a.entry.from - b.entry.from || a.index - b.index);
  for (const {entry, index} of ordered) {
    const face = faceOf(entry.face);
    const slot: Slot = {face, blend: blendOf(entry.face), key: `accent ${index}`, curve: 'sine', priority: entry.priority, from: entry.from};
    for (let f = Math.max(0, entry.from); f < Math.min(frames, entry.to); f++) {
      const under = slots[f];
      // A later accent of the same or higher priority takes the frame; a lower one only where nothing above it holds.
      if (!under || under.priority <= entry.priority) slots[f] = slot;
    }
  }
  // The changes of target, each held at least HOLD frames (a surprise may be shorter: it always resolves, and a much
  // stronger moment, a failure over a light accent, may cut in).
  const keys: FaceKey[] = [];
  let current: Slot | null = null;
  let since = -Infinity;
  for (let f = 0; f < frames; f++) {
    const slot: Slot | null = slots[f] ?? current;
    if (!slot || (current !== null && slot.key === current.key)) continue;
    if (current !== null) {
      const surprise = (current.face.weights.surprised ?? 0) > 0.99;
      if (f - since < HOLD && !surprise && slot.priority <= current.priority + 2) continue;
    }
    // Blended from what the face shows now, under the key in force.
    const shown: Face = keys.length > 0 ? faceAtKey(keys[keys.length - 1]!, f) : FACES.neutral;
    keys.push({...slot.face, from: f, frames: slot.blend, start: shown, curve: slot.curve});
    current = slot;
    since = f;
  }
  return keys;
}

/** The face a key shows at a frame: blended from its start over its frames. */
export function faceAtKey(key: FaceKey, frame: number): Face {
  const t = clamp((frame - key.from) / Math.max(1, key.frames), 0, 1);
  const k = key.curve === 'out' ? 1 - (1 - t) * (1 - t) * (1 - t) : 0.5 - 0.5 * Math.cos(Math.PI * t);
  const weights: Partial<Record<Expression, number>> = {};
  const names = new Set<Expression>([...(Object.keys(key.start.weights) as Expression[]), ...(Object.keys(key.weights) as Expression[])]);
  for (const name of names) {
    const value = (key.start.weights[name] ?? 0) + ((key.weights[name] ?? 0) - (key.start.weights[name] ?? 0)) * k;
    if (value > 0.001) weights[name] = value;
  }
  return {weights, tilt: key.start.tilt + (key.tilt - key.start.tilt) * k, nod: key.start.nod + (key.nod - key.start.nod) * k};
}

/**
 * Where he looks at each frame: the highest-priority look over it (of two equal, the later); a frame no look covers
 * keeps the last thing he looked at. A message's head is read where it is two frames on, as eyes track a thing moving.
 */
function resolveLooks(spans: readonly GazeSpan[], frames: number): ActingPlan['look'] {
  const x = new Float32Array(frames);
  const y = new Float32Array(frames);
  const viewer = new Uint8Array(frames);
  const owner = new Int32Array(frames).fill(-1);
  const order = spans.map((span, index) => ({span, index})).sort((a, b) => a.span.priority - b.span.priority || a.span.from - b.span.from || a.index - b.index);
  for (const {span, index} of order) {
    const look = span.look;
    for (let f = Math.max(0, Math.floor(span.from)); f <= Math.min(frames - 1, Math.ceil(span.to)); f++) {
      // A message's look holds only while its head is drawn: when it has landed, what lies under it shows.
      if (look.kind === 'head' && (look.beat.head?.(f + 2) == null || look.beat.head?.(f) == null)) continue;
      owner[f] = index;
    }
  }
  let lastX = 0;
  let lastY = 0;
  let lastViewer = 1;
  for (let f = 0; f < frames; f++) {
    const index = owner[f]!;
    if (index >= 0) {
      const what = spans[index]!.look;
      if (what.kind === 'viewer') {
        lastViewer = 1;
      } else {
        const at = what.kind === 'point' ? what.at : (what.beat.head?.(f + 2) ?? what.beat.head?.(f) ?? what.fallback);
        lastX = at.x;
        lastY = at.y;
        lastViewer = 0;
      }
    }
    x[f] = lastX;
    y[f] = lastY;
    viewer[f] = lastViewer;
  }
  return {x, y, viewer};
}

/**
 * The words of the channel's name in the outro: the first and the last, or null. Every outro of the series asks to
 * subscribe to the channel by the name the voice says it by (`brand.spokenName`: "Subscribe to <the name> so you
 * don't miss it."), so the name is the words with a capital letter straight after "subscribe to", to the first word
 * without one or the end of its sentence: whatever the channel is called, and after it is renamed.
 */
function findName(words: MouthTrack['words'], outro: ScenePlan): [number, number] | null {
  const clean = (index: number): string => (words[index]?.text ?? '').toLowerCase().replace(/[^\p{L}]/gu, '');
  const capital = (index: number): boolean => /^\p{Lu}/u.test((words[index]?.text ?? '').replace(/^[^\p{L}]+/u, ''));
  for (let i = 0; i + 2 < words.length; i++) {
    if (words[i]!.start * 30 < outro.from - 3) continue;
    if (clean(i) !== 'subscribe' || clean(i + 1) !== 'to' || !capital(i + 2)) continue;
    let last = i + 2;
    while (!words[last]!.mark && last + 1 < words.length && capital(last + 1)) last++;
    return [i + 2, last];
  }
  return null;
}

/** The mouth's opening that the lids, mostly shut in a blink, never share: shut eyes over an open vowel read as a yawn. */
const BLINK_OPEN = 0.25;

/**
 * Blinks: 4 to 6 frames, every 2 to 6 s, sometimes double, moved to the nearest pause in the words within 12 frames,
 * or else to the nearest frames within 16 where the mouth is nearly shut while the lids are mostly down (a blink over
 * an open vowel reads as a yawn); one that then falls inside a window to avoid, or still over an open mouth, is
 * dropped. Extra blinks ride big turns (`at`), on the same terms.
 */
function blinkSchedule(frames: number, mouth: MouthTrack, at: readonly number[], avoid: ReadonlyArray<[number, number]>): Array<{start: number; frames: number}> {
  const seed = SEEDS.doctor;
  const out: Array<{start: number; frames: number}> = [];
  const shut = (start: number, length: number): boolean => {
    for (let t = 1; t < length; t++) if (lidCurve(t, length) > 0.5 && mouthAt(mouth, start + t).open >= BLINK_OPEN) return false;
    return true;
  };
  const blocked = (start: number, length: number): boolean => avoid.some(([a, b]) => start < b && start + length > a) || !shut(start, length);
  const quiet = (frame: number): boolean => spanAt(mouth.phrases, frame) === null;
  const cell = 4 * 30;
  for (let c = 0; c * cell < frames; c++) {
    let start = Math.floor(c * cell + 30 + hash01(c, seed) * 60);
    const length = 4 + Math.floor(hash01(c, `${seed}:length`) * 3);
    // Toward a pause in the words, when one is near; else toward the nearest moment the mouth stays shut.
    let paused = false;
    for (let d = 0; d <= 12; d++) {
      if (quiet(start + d)) {
        start += d;
        paused = true;
        break;
      }
      if (quiet(start - d)) {
        start -= d;
        paused = true;
        break;
      }
    }
    if (!paused || !shut(start, length)) {
      for (let d = 0; d <= 16; d++) {
        if (shut(start + d, length)) {
          start += d;
          break;
        }
        if (shut(start - d, length)) {
          start -= d;
          break;
        }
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

/** The frames the hands take to go up, and to come down; how long they stay up after the word's sound ends. */
export const HANDS_UP = {rise: 9, fall: 10, after: 20} as const;

/**
 * When both hands go up: for each word the voice says "subscribe" with (subscribe, subscribed, subscribing), up as the
 * word starts (reaching the top as its sound does, a frame or two after it starts) and held a little after it ends.
 * Windows that meet are joined.
 */
export function handsUpOf(track: MouthTrack): ActingPlan['handsUp'] {
  const out: ActingPlan['handsUp'] = [];
  for (const word of track.words) {
    if (!/^subscrib/i.test(word.text.replace(/^[^A-Za-z]+/, ''))) continue;
    const start = mouthFrame(track, word.start);
    const end = mouthFrame(track, word.spokenEnd);
    const window = {from: start - HANDS_UP.rise + 2, up: start + 2, down: end + HANDS_UP.after, to: end + HANDS_UP.after + HANDS_UP.fall};
    const last = out[out.length - 1];
    if (last && window.from <= last.to) {
      last.down = Math.max(last.down, window.down);
      last.to = Math.max(last.to, window.to);
    } else out.push(window);
  }
  return out;
}
