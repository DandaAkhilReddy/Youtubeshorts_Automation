/**
 * The photo design's geometry: where the doctor's bust and the plush are drawn for a state, which picture of the
 * doctor shows, and the boxes their ink reaches. Pure functions of the state, no React and no browser: the drawing
 * (Cast.tsx), the reach the lane lint reads and the tests all come from here.
 *
 * The pictures (public/cast/photo) are photographs: the doctor a bust 597 x 748 px (doctor.webp), its bottom edge
 * fading out softly over its last 140 rows and its edges cleaned for photo backgrounds (tools/cast/photo_clean.py, then
 * tools/cast/photo_tufts.py for the ragged tufts of fur at his ear and jaw), with patches drawn over it in its own pixels: a mouth (mouth-<shape>-<level>.webp, made by
 * tools/cast/mouths.py: four shapes at six openings each, lips pressed, the lower lip drawn in for f and v) and the blink
 * (eyes-blink.webp); his arms (arm-upper/fore/point-L.webp and -R.webp, tools/cast/photo_arms.py), a white lab-coat sleeve
 * and a macaque's forearm and hand cut from generated photographs of him, drawn behind the bust and turned at shoulder and elbow. The plush is 568 x 700 px: its body (plush-body.webp) and its two arms
 * (plush-arm-L.webp, plush-arm-R.webp, tools/cast/plush_arms.py) at the same size, the arms turned at its shoulders.
 * His shoulders move with his arms: the bust is drawn as a body (doctor-body.webp) with each shoulder over it in nested
 * pieces (shoulder-<side>-<n>.webp, tools/cast/photo_shoulders.py, cut from doctor.webp), each piece taking its share
 * of the shoulder's movement, so the coat stretches as a shoulder lifts (SHOULDER_MOVES).
 * A picture is placed with one affine matrix from its own pixels to the frame's.
 */
import type {Box, Point} from '../../kit/geometry';
import {DOCTOR_HEIGHT} from '../acting';
import {jaw} from '../lipsync';
import type {CastRig, CastState, FaceState, Side} from '../types';
import {ARM_PICTURES} from './arms.gen';
import {BLINK_PATCH, MOUTH_LEVELS, MOUTH_PATCH, MOUTH_PATCHES, type MouthPatch} from './mouths.gen';
import {SHOULDER_PICTURES, SHOULDER_ROOM} from './shoulders.gen';

export {BLINK_PATCH, MOUTH_PATCH, MOUTH_PATCHES, SHOULDER_PICTURES, SHOULDER_ROOM, type MouthPatch};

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
    ink: {x0: 3, x1: 594, y0: 5, y1: 713},
    outline: [
      [5, 45, 191, 403], [45, 85, 151, 504], [85, 125, 80, 502], [125, 165, 78, 520], [165, 205, 71, 527], [205, 245, 50, 526], [245, 285, 75, 514],
      [285, 325, 121, 493], [325, 365, 148, 466], [365, 405, 134, 431], [405, 445, 88, 484], [445, 485, 45, 544], [485, 525, 27, 571], [525, 565, 7, 586],
      [565, 605, 3, 589], [605, 645, 3, 593], [645, 685, 3, 594], [685, 713, 5, 592],
    ],
    /** The row that stands on the cast's floor: below it only the fade of the bust's bottom edge. */
    floorRow: 728,
    /** The point the bust turns about: the neck, under the chin, in the collar of the coat. */
    pivot: {x: 298.5, y: 560},
    /** The face's middle (between the eyes) and the eyes' line. */
    eyes: {x: 285, y: 300},
    /**
     * His face, from the brow over the blink to the chin under the widest-open mouth (mouth-aa-6), as [first row, row
     * after the last, leftmost column, column after the rightmost]: what nothing drawn over the cast may cover, such as
     * the band of burned-in captions (`CAST_CAPTION_BAND` in theme.ts).
     */
    face: [174, 440, 180, 431],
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

/** Every mouth patch, in the order the page loads them. */
export const MOUTH_NAMES = Object.keys(MOUTH_PATCHES) as MouthPatch[];

/**
 * The doctor's arms, cut from generated photographs of the same baby macaque, their sleeves repainted as his lab coat's
 * (tools/cast/photo_arms.py, tools/cast/photo_sleeves.py): an upper sleeve (arm-upper-L.webp) and a forearm, a sleeve with its cuff, the furred
 * wrist and the hand, either open with the palm to the viewer (arm-fore-L.webp, for both hands up) or held out toward
 * what he points at (arm-point-L.webp). Each hangs straight down from its joint (`joint`: the shoulder, the elbow),
 * the upper sleeve `upper.length` to the elbow. The right side's pictures are their pixels turned over. `outline`s
 * as the pictures'; `palm` the hand's middle.
 */
export const ARM = ARM_PICTURES;
type ArmPicture = {w: number; h: number; joint: Point; outline: Outline};
/** The rows of a forearm picture (from its top, its elbow end) over which its sleeve fades in: from clear to whole, over
 *  the upper sleeve drawn under it, so the straight cut at the elbow never shows as an edge. Both forearms' joints are
 *  further down than the first (arm.gen.ts), so the elbow itself is covered by the upper sleeve and the forearm both. */
export const ARM_SLEEVE_FADE = [2, 22] as const;
/** The bust's row where its bottom edge starts to fade out: his arms are cut off above it, so nothing of a hanging
 *  arm shows through the fade. */
export const ARM_CUT_ROW = 672;
/**
 * The coat's sides, row by row below his shoulders, in the bust's pixels: [row, first column, column after the last]
 * where the bust is all but opaque (alpha 160 of 255), measured on doctor.webp (the lab coat) every 8 rows from row 400 to the
 * fade: narrow at the top, where his shoulders slope down from the collar.
 * Between them his arms are behind the coat; outside them, in sight.
 */
export const COAT_SIDES: ReadonlyArray<readonly [number, number, number]> = [
  [400, 144, 388], [408, 132, 378], [416, 121, 372], [424, 112, 404], [432, 102, 435], [440, 94, 467], [448, 85, 488], [456, 77, 506],
  [464, 68, 524], [472, 59, 532], [480, 51, 533], [488, 45, 537], [496, 41, 546], [504, 38, 554], [512, 34, 561], [520, 30, 566],
  [528, 27, 570], [536, 25, 573], [544, 21, 576], [552, 17, 578], [560, 11, 580], [568, 6, 582], [576, 1, 583], [584, 0, 584],
  [592, 0, 585], [600, 0, 585], [608, 0, 586], [616, 0, 585], [624, 0, 583], [632, 0, 580], [640, 0, 578], [648, 0, 586],
  [656, 0, 592], [664, 0, 594], [672, 0, 597], [680, 0, 597], [688, 0, 597], [696, 0, 581],
];
/** The coat's sides at a row of the bust (the narrower of the two measured rows round it; nothing above row 400). */
export function coatAt(y: number): {left: number; right: number} | null {
  if (y < COAT_SIDES[0]![0] || y > COAT_SIDES[COAT_SIDES.length - 1]![0]) return null;
  const i = Math.min(COAT_SIDES.length - 2, Math.floor((y - COAT_SIDES[0]![0]) / 8));
  const a = COAT_SIDES[i]!;
  const b = COAT_SIDES[i + 1]!;
  return {left: Math.max(a[1], b[1]), right: Math.min(a[2], b[2])};
}
/**
 * His armpits' row in the bust: a hand is seen only above it (below it, it is behind the coat), and the sleeve no more
 * than ARM_UNDERSIDE rows lower (the underside of an arm held out from the shoulder). Below that nothing of an arm is
 * outside the coat: never a hand at his waist or his coat's hem.
 */
export const ARMPIT_ROW = 480;
export const ARM_UNDERSIDE = 40;

/** Where each arm turns, in the bust's pixels: inside the coat, under the shoulder's line, so a raised arm comes out from behind it
 *  (the lab coat's shoulders slope down to his armpits: about 35 px in from its sides at that row). */
export const SHOULDERS: Record<Side, Point> = {L: {x: 112, y: 458}, R: {x: 471, y: 458}};
/**
 * The arms' angles, in degrees (clockwise for screen-left's arm, the picture hanging down at 0; the other way for
 * screen-right's): the upper arm's from straight down, the elbow's bend from straight. Both hands up beside his head
 * (the upper arms out and up, the forearms upright); a point lifts the arm toward what it points at, the forearm
 * no lower than `pointLeast` and no higher than `pointMost` from straight down: the upper arm out from the shoulder to
 * `point.upper` at most (the elbow level with the shoulder, past the coat's side, so the sleeve shows from the
 * shoulder) and the elbow bent at least `point.elbow`, the forearm on to the aim. Lower than both hands up, so that
 * stays the big gesture. `rest` is the turn an arm is drawn from as it starts to rise, sunk out of sight.
 */
export const ARM_ANGLES = {rest: {upper: 0, elbow: 0}, up: {upper: 124, elbow: 54}, point: {upper: 96, elbow: 20}, pointLeast: 116, pointMost: 150} as const;
/**
 * How far below its shoulder an arm going up for "subscribe" starts, in the bust's pixels: far enough that the whole
 * arm, hand upright, is behind the coat or under the row where the bust's bottom edge fades (ARM_CUT_ROW). As both
 * hands go up the shoulder rises to its place with the raise (and slides out from ARM_DRIFT in), so the hands come up
 * from behind the coat's shoulders, upright, and go back down behind them the same way: never popping in or out from
 * one frame to the next, never seen beside the coat below his armpits (ARMPIT_ROW).
 */
export const ARM_SINK = 400;
/**
 * How far in toward his middle an arm going down slides as it sinks behind the coat, in the bust's pixels, at its
 * lowest (both hands; a pointing arm, which is held further out). The coat widens below his shoulders, so a hand
 * sliding down and in goes behind its side, never past its edge to his waist or hem; and comes back up the same way.
 */
export const ARM_DRIFT = {up: 105, point: 170} as const;
/** How far into its pose an arm is (0..1, a point paced by POINT_OUT) by the time its upper arm is out in its pose: it swings out no faster than that
 *  allows, at most 30 degrees a frame, while the arm is still low behind the coat. */
export const ARM_POSED = 0.9;
/** How far a pointing arm sinks behind the coat on its way down, in the bust's pixels (see ARM_SINK). */
export const POINT_SINK = 330;
/**
 * How much shorter a pointing arm's upper arm is seen once it is out, in the bust's pixels: held a little toward the
 * viewer, its elbow comes in toward his middle, so the forearm's cuff comes out from behind the coat's side, on to his
 * shoulder, rather than floating beside his coat with a gap of background between them (the upper sleeve, drawn under
 * the cuff, fills what is left between them). It comes in only once the arm is whole (ARM_FADE), and the elbow stays past the coat's side.
 * More on the right: the lab coat's shoulder falls more steeply there (beside the badge), so the elbow comes in further
 * to be as far past the coat's side as on the left.
 */
export const POINT_TUCK: Record<Side, number> = {L: 30, R: 40};
/**
 * How far into its pose an arm is (0..1) when it starts to fade in, and when it is whole: the frames in which its hand
 * has come out from behind the coat's shoulder but its sleeve has not yet (and the same going down). Behind the coat
 * and under the fade row it is whole all the same; it is faded only where it comes out.
 */
export const ARM_FADE: Record<ArmHand, readonly [number, number]> = {fore: [0.62, 0.95], point: [0.72, 0.92]};
/** A point in the cotton of the pointing forearm's cuff (arm-point-L.webp, the left side's pixels): while it is behind
 *  the coat and the hand is not, the arm is faded to half or less. */
export const POINT_CUFF: Point = {x: 50, y: 108};
/**
 * A point's pace: by the time the engine's raise is POINT_OUT[0] of the way, the arm is POINT_OUT[1] into its pose,
 * still behind the coat; the rest of the raise, more than half its frames, brings it out from behind his shoulder
 * into the aim (and the fall the same in reverse).
 */
export const POINT_OUT = [0.25, 0.63] as const;

/**
 * How a shoulder moves, in the bust's pixels: `rise` up (down if less than 0) and `turn` degrees about its pivot (the
 * base of his neck, SHOULDER_PICTURES), its outer end up; `back` narrows it about the pivot, a shoulder rolled back.
 * Both hands up lift both shoulders and turn them in and up (his shoulders up by his ears, the joint about 3.5% of the
 * bust's height); a point lifts the pointing side's shoulder and rolls it back, the other settles a little (never
 * more than SHOULDER_ROOM). Each is eased with the raise it goes with, so at rest a shoulder is in its place.
 */
export const SHOULDER_MOVES = {up: {rise: 22, turn: 3, back: 1}, point: {rise: 17, turn: 3, back: 0.98}, settle: {rise: -4, turn: -1, back: 1}} as const;
/** A shoulder's movement, in the bust's own pixels: the matrix its pixels are moved by, and the parts it is made of. */
export type ShoulderTurn = {rise: number; turn: number; back: number; m: Affine};
/** The shoulder's matrix for a movement: about its pivot, the outer end up for a turn, narrowed by `back`, lifted by `rise`. */
export function shoulderMatrix(side: Side, rise: number, turn: number, back: number): Affine {
  const P = SHOULDER_PICTURES[side].pivot;
  const sign = side === 'L' ? 1 : -1;
  return mul(translate(P.x, P.y - rise), mul(rotate(sign * turn), mul(scale(back, 1), translate(-P.x, -P.y))));
}
/** A share `t` of a movement: the identity's way to `m`. */
export const partOf = (m: Affine, t: number): Affine => [1 + t * (m[0] - 1), t * m[1], t * m[2], 1 + t * (m[3] - 1), t * m[4], t * m[5]];
/**
 * Each shoulder's movement for how far both hands are up (`up`) and how far each side's arm is lifted on a point
 * (`point`, the side it points to), each eased (smoothstep of 0..1, held past 1): the movements add.
 */
export function shoulderTurns(up: number, point: Record<Side, number>): Record<Side, ShoulderTurn> {
  const out = {} as Record<Side, ShoulderTurn>;
  const U = smooth(up);
  for (const side of ['L', 'R'] as const) {
    const own = smooth(point[side]);
    const other = smooth(point[side === 'L' ? 'R' : 'L']);
    const M = SHOULDER_MOVES;
    const rise = U * M.up.rise + own * M.point.rise + other * M.settle.rise;
    const turn = U * M.up.turn + own * M.point.turn + other * M.settle.turn;
    const back = 1 + U * (M.up.back - 1) + own * (M.point.back - 1) + other * (M.settle.back - 1);
    out[side] = {rise, turn, back, m: shoulderMatrix(side, rise, turn, back)};
  }
  return out;
}

/** How tall the plush is drawn, in px: about 40% of the doctor's height. */
export const PLUSH_PX = 120;
/** Frames the plush takes to hop in, and to hop out; and the frames at the hop's ends over which it fades in or out
 *  (it is drawn whole through the rest of the hop, so it hops rather than fades). */
export const PLUSH_IN = 9;
const PLUSH_FADE = 5.5;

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

/**
 * The mouth patch a face shows, or null for the bust's own closed mouth (at rest, and a closed smile). The shape comes
 * from the lip sync's viseme and shape: lips pressed for m, b and p, the lower lip drawn in for f and v, the wide
 * "ah", the half-open "eh", the rounded "oo" and "w", the spread "ee"; the level from the eased opening, through the
 * jaw's curve, to the nearest of its six.
 */
export function mouthPatchOf(face: FaceState): MouthPatch | null {
  const {shape, open, viseme} = face.mouth;
  if (shape === 'closed') return viseme === 'MBP' ? 'mbp' : null;
  if (shape === 'smile') return null;
  if (shape === 'half' && viseme === 'FV') return 'fv';
  const g = jaw(open);
  let level = 0;
  for (let i = 1; i < MOUTH_LEVELS.length; i++) if (Math.abs(MOUTH_LEVELS[i]! - g) < Math.abs(MOUTH_LEVELS[level]! - g)) level = i;
  const name = shape === 'open' ? 'aa' : shape === 'half' ? 'eh' : shape;
  return `${name}-${level + 1}` as MouthPatch;
}

/** The lids are down: more than half way through a blink. */
export const blinking = (face: FaceState): boolean => face.blink >= 0.5;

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

/** The box two boxes cover together. */
function union(a: Box, b: Box): Box {
  const left = Math.min(a.cx - a.w / 2, b.cx - b.w / 2);
  const right = Math.max(a.cx + a.w / 2, b.cx + b.w / 2);
  const top = Math.min(a.cy - a.h / 2, b.cy - b.h / 2);
  const bottom = Math.max(a.cy + a.h / 2, b.cy + b.h / 2);
  return {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top};
}

/** The box of a few points placed. */
function boxOfPoints(m: Affine, points: readonly Point[]): Box {
  const placed = points.map((p) => apply(m, p));
  const xs = placed.map((c) => c.x);
  const ys = placed.map((c) => c.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  return {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top};
}

/** How far to move a box so that it sits inside the lane, `margin` px from its edges, and under the ceiling. */
function shiftInto(box: Box, lane: CastState['lane'], ceiling: number, margin: number): Point {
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
  return {x: dx, y: dy};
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

/** An arm as drawn: its two pictures' placements, whether the upper sleeve shows (`sleeve`: always, on a point too: with the bust's edges cleaned for photos, the coat's shoulder no longer reaches the cuff, and without the upper sleeve under it a photo showed through between them), the upper arm's angle and the elbow's bend, how far it is raised, its opacity (whole but for the few frames it comes out from behind his shoulder or goes back: ARM_FADE), its ink and the palm's middle. */
export type ArmPlacement = {upper: Affine; fore: Affine; hand: ArmHand; sleeve: boolean; angle: number; elbow: number; amount: number; opacity: number; ink: Box; palm: Point; joint: Point};
/** Which forearm shows: the open hand (both hands up) or the one held out toward what he points at. */
export type ArmHand = 'fore' | 'point';
/**
 * The doctor as drawn: the mouth patch and the blink over the bust, the bust's placement, his arms (null at rest:
 * not drawn), the box his ink reaches (arms included) and the bust's alone.
 */
export type DoctorPlacement = {mouth: MouthPatch | null; blink: boolean; m: Affine; arms: Record<Side, ArmPlacement | null>; shoulders: Record<Side, ShoulderPlacement>; ink: Box; bust: Box};
/** A shoulder as drawn: its movement in the bust's pixels (`turn.m`) and each of its pieces' placement in the frame (its
 *  share of the movement, then the bust's), in the order they are drawn. */
export type ShoulderPlacement = {turn: ShoulderTurn; pieces: Affine[]};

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
  // The bust keeps in the lane by itself. Near the lane's edge, while both hands are up he steps away from it by as
  // much as the raise needs at its widest, the step eased in and out with the raise itself, so he never jumps.
  const kept = keepIn(place(turn), P.outline, state.lane, state.ceiling, MARGIN);
  const up = clamp(d.handsUp ?? 0, 0, 1.1);
  let step = 0;
  if (up > 0) {
    for (let u = 0.1; u <= 1.1 + 1e-9; u += 0.1) {
      const t = armTurns({...state, doctor: {...d, handsUp: u, lift: undefined}}, kept);
      for (const side of ['L', 'R'] as const) {
        const reach = armInk(kept, side, t[side]);
        if (!reach) continue;
        const ink = cutAtFloor(reach, state.floor);
        const dx = shiftInto(ink, state.lane, state.ceiling, MARGIN).x;
        if (Math.abs(dx) > Math.abs(step)) step = dx;
      }
    }
    step *= Math.min(1, up);
  }
  const m = step === 0 ? kept : mul(translate(step, 0), kept);
  // The arms, turned in the bust's own pixels, so they turn, lean and breathe with it.
  const armOf = (side: Side, t: ArmTurn): ArmPlacement | null => {
    const arm = armPlace(m, side, t);
    return arm ? {...arm, ink: cutAtFloor(arm.ink, state.floor)} : null;
  };
  const armsAt = (k: number): Record<Side, ArmPlacement | null> => {
    const turns = armTurns(state, m, k);
    return {L: armOf('L', turns.L), R: armOf('R', turns.R)};
  };
  const fits = (arms: Record<Side, ArmPlacement | null>): boolean =>
    (['L', 'R'] as const).every((side) => {
      const arm = arms[side];
      if (!arm) return true;
      const d = shiftInto(arm.ink, state.lane, state.ceiling, MARGIN);
      return d.x === 0 && d.y === 0;
    });
  // An arm that would leave the lane, or rise past the ceiling, rises less: as far as it fits, found by halving.
  let arms = armsAt(1);
  if (!fits(arms)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (fits(armsAt(mid))) lo = mid;
      else hi = mid;
    }
    arms = armsAt(lo);
  }
  // His shoulders, moved with the raise itself (not with an arm held lower to keep in the lane).
  const raised = armTurns(state, m);
  let bust = boxOfRect(m, P.outline);
  const shoulders = {} as Record<Side, ShoulderPlacement>;
  for (const side of ['L', 'R'] as const) {
    const turn = raised[side].shoulder;
    const pieces = SHOULDER_PICTURES[side].pieces.map((piece) => mul(m, partOf(turn.m, piece.weight)));
    SHOULDER_PICTURES[side].pieces.forEach((piece, i) => (bust = union(bust, boxOfRect(pieces[i]!, piece.outline))));
    shoulders[side] = {turn, pieces};
  }
  let ink = bust;
  for (const side of ['L', 'R'] as const) if (arms[side]) ink = union(ink, arms[side]!.ink);
  return {mouth: mouthPatchOf(face), blink: blinking(face), m, arms, shoulders, ink, bust};
}

/** An arm placed on a bust placed with `m`, or null at rest (not drawn). */
function armPlace(m: Affine, side: Side, t: ArmTurn): ArmPlacement | null {
  if (t.amount <= 0.001) return null;
  // The joint hangs from the shoulder as it moves; the arm sinks and slides in from there.
  const J = apply(t.shoulder.m, SHOULDERS[side]);
  const S = {x: J.x + (side === 'L' ? t.drift : -t.drift), y: J.y + t.sink};
  const U: ArmPicture = ARM.upper;
  const F: ArmPicture & {palm: Point} = ARM[t.hand];
  // The right side's pictures are the left's turned over: their joints and outlines too.
  const x = (pic: ArmPicture, v: number): number => (side === 'L' ? v : pic.w - v);
  const outline = (pic: ArmPicture): Outline => (side === 'L' ? pic.outline : pic.outline.map(([y0, y1, x0, x1]) => [y0, y1, pic.w - x1, pic.w - x0] as const));
  const upper = mul(m, mul(translate(S.x, S.y), mul(rotate(t.upper), translate(-x(U, U.joint.x), -U.joint.y))));
  // (A pointing upper arm is seen shorter by its tuck: POINT_TUCK. Its sleeve is drawn all the same, under the forearm's
  // cuff, so it joins the cuff to the coat's shoulder: tests/cast/photo.test.ts "is whole from the hand to the coat".)
  const elbow = apply(mul(translate(S.x, S.y), rotate(t.upper)), {x: 0, y: ARM.upper.length - t.tuck});
  const fore = mul(m, mul(translate(elbow.x, elbow.y), mul(rotate(t.upper + t.elbow), translate(-x(F, F.joint.x), -F.joint.y))));
  const ink = union(boxOfRect(upper, outline(U)), boxOfRect(fore, outline(F)));
  return {upper, fore, hand: t.hand, sleeve: true, angle: t.upper, elbow: t.elbow, amount: t.amount, opacity: t.opacity, ink, palm: apply(fore, {x: x(F, F.palm.x), y: F.palm.y}), joint: apply(m, S)};
}

/** The part of a box above the floor's cut: his arms are drawn in a layer that ends 2 px above the floor (Cast.tsx). */
function cutAtFloor(box: Box, floor: number): Box {
  const cut = Math.round(floor - 2);
  const top = box.cy - box.h / 2;
  const bottom = Math.min(box.cy + box.h / 2, Math.max(top, cut));
  return {cx: box.cx, cy: (top + bottom) / 2, w: box.w, h: bottom - top};
}

/** The ink an arm reaches on a bust placed with `m`, or null at rest. */
const armInk = (m: Affine, side: Side, t: ArmTurn): Box | null => armPlace(m, side, t)?.ink ?? null;

/**
 * How far each arm is raised (0 at rest, 1 there, a little more as it overshoots) and its angles. Both go up beside
 * his head while he asks the viewer to subscribe (`handsUp`); one lifts toward what he points at (the arm on its side,
 * as far as the engine's eased point has gone), the arm bent at the elbow on the line to it. The forearm keeps its
 * direction from the first frame; the shoulder rises from ARM_SINK (POINT_SINK) below its place and ARM_DRIFT in toward
 * his middle while the upper arm swings out, so a hand comes up from behind his shoulder and goes back down behind it,
 * hanging from it: never beside his waist or his coat's hem.
 */
/** An arm's turn: how far it is raised, its angles, and which forearm shows. */
export type ArmTurn = {amount: number; upper: number; elbow: number; hand: ArmHand; sink: number; drift: number; tuck: number; opacity: number; shoulder: ShoulderTurn};
export function armTurns(state: CastState, bust: Affine, k = 1): Record<Side, ArmTurn> {
  const d = state.doctor;
  const up = clamp(d.handsUp ?? 0, 0, 1.1);
  const bustTurn = Math.atan2(bust[1], bust[0]) / DEG;
  const point: Record<Side, {amount: number; angle: number}> = {L: {amount: 0, angle: 0}, R: {amount: 0, angle: 0}};
  for (const key of ['L', 'R'] as const) {
    const lift = d.lift?.[key];
    const amount = clamp(lift?.amount ?? 0, 0, 1.1);
    const goal = lift?.aim ?? null;
    if (amount <= 0 || goal === null) continue;
    // The arm on the side of what he points at lifts toward it.
    const mid = apply(bust, {x: (SHOULDERS.L.x + SHOULDERS.R.x) / 2, y: SHOULDERS.L.y});
    const side: Side = goal.x < mid.x ? 'L' : 'R';
    const shoulder = apply(bust, SHOULDERS[side]);
    const raw = Math.atan2(-(goal.x - shoulder.x), goal.y - shoulder.y) / DEG - bustTurn;
    const sign = side === 'L' ? 1 : -1;
    const angle = clamp(sign * raw, ARM_ANGLES.pointLeast, ARM_ANGLES.pointMost);
    if (amount > point[side].amount) point[side] = {amount, angle};
  }
  const out = {} as Record<Side, ArmTurn>;
  const A = ARM_ANGLES;
  // The shoulders go with the raise itself (`k` holds an arm lower to keep it in the lane, not the shoulder).
  const shoulders = shoulderTurns(up, {L: point.L.amount, R: point.R.amount});
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const p = point[side];
    const amount = k * Math.max(up, p.amount);
    const w = up + p.amount > 0 ? up / (up + p.amount) : 1;
    // How far into its pose the arm is (0..1, more as it overshoots). A point eases out of the engine's raise: it does
    // its travel behind the coat early and comes out from behind the shoulder slowly, over five frames or so, settling
    // into the aim; both hands up follow the raise as it is (they already turn near the most an arm may in a frame).
    const into = (a: number): number => (a >= 1 ? a : w * a + (1 - w) * (a < POINT_OUT[0] ? (POINT_OUT[1] * a) / POINT_OUT[0] : POINT_OUT[1] + ((1 - POINT_OUT[1]) * (a - POINT_OUT[0])) / (1 - POINT_OUT[0])));
    const q = into(amount);
    // The pose the arm holds: both hands up beside his head, the forearm upright; a point, the upper arm out from the
    // shoulder (`point.upper`) and the forearm on to the aim, bent at the elbow, never a straight bar. It keeps that
    // pose the whole way: going down the shoulder sinks behind the coat and slides in toward his middle, so the arm goes
    // down out of sight behind his shoulder, hanging from it; coming up it rises the same way.
    const pointUpper = Math.min(p.angle - A.point.elbow, A.point.upper);
    // The forearm's direction (from straight down) is held from the first frame; the upper arm swings out from the
    // shoulder with the raise while the arm is still low behind the coat, and is in its pose by ARM_POSED.
    const fore = w * (A.up.upper + A.up.elbow) + (1 - w) * p.angle;
    const upper = A.rest.upper + (w * A.up.upper + (1 - w) * pointUpper - A.rest.upper) * Math.min(1, q / ARM_POSED);
    const elbow = fore - upper;
    const low = 1 - Math.min(1, q);
    const sink = (w * ARM_SINK + (1 - w) * POINT_SINK) * low;
    // In toward his middle early in the fall (all the way by 45% of it), so the arm is over the coat before it
    // reaches the coat's side.
    const drift = (w * ARM_DRIFT.up + (1 - w) * ARM_DRIFT.point) * smooth(low / 0.45);
    // It fades in as it comes out from behind his shoulder and out as it goes back, over the two or three frames in
    // which only the hand and the wrist are out (the sleeve's cuff still behind the coat), so a hand is never seen
    // whole without its sleeve, nor pops in or out.
    const hand: ArmHand = w >= 0.5 ? 'fore' : 'point';
    const [q0, q1] = ARM_FADE[hand];
    const tuck = (1 - w) * POINT_TUCK[side] * smooth((q - ARM_FADE.point[1]) / (1 - ARM_FADE.point[1]));
    // (Read from the raise itself, not from an arm held lower to keep in the lane: that one is whole.)
    const opacity = smooth((into(Math.max(up, p.amount)) - q0) / (q1 - q0));
    out[side] = {amount, upper: sign * upper, elbow: sign * elbow, hand, sink, drift, tuck, opacity, shoulder: shoulders[side]};
  }
  return out;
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
/** The reaching arm's share of the press, `d` frames from the press frame: it starts out before the hop and comes back
 *  after it, over REACH_MOVE frames each way, so that it turns no faster than his own arms. */
const REACH_MOVE = 11;
const armReachOf = (d: number): number => (d < 0 ? smooth((d + REACH_MOVE) / REACH_MOVE) : d <= PRESS_HOLD ? 1 : 1 - smooth((d - PRESS_HOLD) / REACH_MOVE));

/**
 * The plush's arms (plush-arm-L.webp, plush-arm-R.webp, the picture's size): the shoulder each turns about, and the
 * outline it was cut along (its ink lies inside it), in the picture's pixels. From tools/cast/plush_arms.py.
 */
export const PLUSH_ARMS: Record<Side, {shoulder: Point; mitt: Point; cut: readonly Point[]}> = {
  L: {
    shoulder: {x: 196, y: 282},
    mitt: {x: 254, y: 496},
    cut: [[150, 262], [236, 250], [262, 330], [272, 438], [314, 478], [308, 528], [252, 542], [194, 532], [186, 470], [150, 402], [134, 330]].map(([x, y]) => ({x: x!, y: y!})),
  },
  R: {
    shoulder: {x: 452, y: 282},
    mitt: {x: 408, y: 497},
    cut: [[420, 255], [492, 268], [502, 350], [474, 430], [454, 468], [448, 532], [396, 544], [362, 512], [378, 456], [404, 380], [410, 300]].map(([x, y]) => ({x: x!, y: y!})),
  },
};
/** How far the plush's arms turn up when he asks the viewer to subscribe, in degrees (screen-left's clockwise). */
export const PLUSH_ARMS_UP = 140;

/** The plush as drawn: its placement, opacity, ink (arms included), its body's ink alone, why it is there, and its arms. */
export type PlushPlacement = {m: Affine; opacity: number; ink: Box; body: Box; why: 'subscribe' | 'recap' | 'outro'; arms: Record<Side, {angle: number; m: Affine}>};

/** How far past the button's near end, into the button, the reaching mitt aims, in px; and the angles (from hanging
 *  down, outward) the reaching arm keeps between, so that it reaches out to the button and never across its own face. */
const REACH_INTO = 60;
const REACH_LEAST = 45;
const REACH_MOST = 150;

/**
 * The plush's arm angles: both up while he asks the viewer to subscribe (with his hands, `handsUp`), and on the press
 * the arm on the button's side reaching out for the button (`reach` 0..1, toward `tap`). The reach is a blend from the
 * raised (or hanging) arm to the reaching one, both on the arm's own side, outward: it turns as smoothly as `handsUp`
 * and the press ease, never swinging over its head or in front of its face.
 */
function plushArms(state: CastState, m: Affine, reach: number, tap: Point | null, out: number): Record<Side, {angle: number; m: Affine}> {
  const up = clamp(state.doctor.handsUp ?? 0, 0, 1.1);
  const arms = {} as Record<Side, {angle: number; m: Affine}>;
  for (const side of ['L', 'R'] as const) {
    const A = PLUSH_ARMS[side];
    const sign = side === 'L' ? 1 : -1;
    let angle = sign * PLUSH_ARMS_UP * up;
    if (tap && reach > 0 && (side === 'R') === out > 0) {
      // Turned so that the mitt lies on the line from the shoulder to a point inside the button, past its near end.
      const s = apply(m, A.shoulder);
      const r = apply(m, A.mitt);
      const aim = {x: tap.x + out * REACH_INTO, y: tap.y};
      let want = (Math.atan2(aim.y - s.y, aim.x - s.x) - Math.atan2(r.y - s.y, r.x - s.x)) / DEG;
      // On the arm's own side: 0 hanging down, 90 straight out, 180 straight up, read from -90 (across its body) so that
      // an aim straight up never flips to the other side.
      const turned = ((((sign * want + 90) % 360) + 360) % 360) - 90;
      const outward = clamp(turned, REACH_LEAST, REACH_MOST);
      angle += (sign * outward - angle) * clamp01(reach);
    }
    const at = mul(m, mul(translate(A.shoulder.x, A.shoulder.y), mul(rotate(angle), translate(-A.shoulder.x, -A.shoulder.y))));
    arms[side] = {angle, m: at};
  }
  return arms;
}

/**
 * The plush, at its moments only: the subscribe window (it hops in beside the button, hops up and pushes the
 * button's near end with its head on the press, holding the push a few frames, and hops out), the recap (it sits beside him), and the outro (it sits beside him and waves
 * by rocking). Null at every other frame: it is not drawn.
 */
export function placePlush(state: CastState, doctor: DoctorPlacement = placeDoctor(state)): PlushPlacement | null {
  const P = PICTURE.plush;
  const k = PLUSH_PX / P.h;
  const half = ((P.ink.x1 - P.ink.x0) * k) / 2;
  // It keeps above the line it sits on as it keeps above the floor: on a band of captions, the lane ends as far under
  // the band's top as it ends under the floor.
  const lane = state.shelf === undefined || state.shelf === state.floor ? state.lane : {...state.lane, height: state.shelf + (state.lane.y + state.lane.height - state.floor) - state.lane.y};
  const prop = state.prop;
  const f = state.frame;
  const sit = (cx: number, lift: number, rot: number, s: number, squash: number): Affine => {
    let m = translate(cx, (state.shelf ?? state.floor) - lift);
    m = mul(m, rotate(rot));
    m = mul(m, scale(k * s * (1 + 0.5 * squash), k * s * (1 - squash)));
    // The seat: the middle of its ink, its bottom row.
    m = mul(m, translate(-(P.ink.x0 + P.ink.x1) / 2, -P.ink.y1));
    return keepIn(m, P.outline, lane, state.ceiling, MARGIN);
  };
  const result = (m: Affine, opacity: number, why: PlushPlacement['why'], reach = 0, tap: Point | null = null, out = 1): PlushPlacement => {
    let arms = plushArms(state, m, reach, tap, out);
    let ink = union(boxOfRect(m, P.outline), union(boxOfPoints(arms.L.m, PLUSH_ARMS.L.cut), boxOfPoints(arms.R.m, PLUSH_ARMS.R.cut)));
    // Raised arms reach higher and wider than its body: it all stays in the lane.
    const shift = shiftInto(ink, lane, state.ceiling, MARGIN);
    if (shift.x !== 0 || shift.y !== 0) {
      m = mul(translate(shift.x, shift.y), m);
      arms = plushArms(state, m, reach, tap, out);
      ink = union(boxOfRect(m, P.outline), union(boxOfPoints(arms.L.m, PLUSH_ARMS.L.cut), boxOfPoints(arms.R.m, PLUSH_ARMS.R.cut)));
    }
    return {m, opacity, ink, body: boxOfRect(m, P.outline), why, arms};
  };
  // Beside him: on its seat, or nearer the lane's edge if he stands over it (in the hug he is snug against it).
  const doctorLeft = doctor.ink.cx - doctor.ink.w / 2;
  const besideX = clamp(Math.min(state.plush.at.x, doctorLeft + 10 - half), lane.x + MARGIN + half, lane.x + lane.width - MARGIN - half);

  if (prop && prop.kind === 'subscribe') {
    // Style 2's larger button takes the room the plush would stand in: he presses it alone.
    if (prop.aside) return null;
    const t = prop.frame;
    const n = prop.durationInFrames;
    const vis = Math.min(smooth(t / PLUSH_IN), smooth((n - 1 - t) / PLUSH_IN));
    // It hops: drawn whole through the hop, fading only over its first and last few frames.
    const opacity = Math.min(1, t / PLUSH_FADE, (n - 1 - t) / PLUSH_FADE);
    // The button's side of him: it stands between him and the button's near end, a little clear of it.
    const out = prop.bell === 'left' ? -1 : 1;
    const rest = prop.tap.x - out * (half + PLUSH_ROOM);
    // The hop in and the hop out: a small arc as it comes and goes.
    const arc = 26 * Math.sin(Math.PI * clamp01(1 - vis));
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
    return vis > 0.001 && opacity > 0.001 ? result(m, clamp01(opacity), 'subscribe', armReachOf(t - prop.press), prop.tap, out) : null;
  }
  const scene = state.scene;
  if (!scene || (scene.role !== 'recap' && scene.role !== 'outro')) return null;
  const t = scene.frame;
  const n = scene.durationInFrames;
  const vis = scene.role === 'recap' ? Math.min(smooth(t / PLUSH_IN), smooth((n - 1 - t) / PLUSH_IN)) : smooth(t / PLUSH_IN);
  const opacity = scene.role === 'recap' ? Math.min(1, t / PLUSH_FADE, (n - 1 - t) / PLUSH_FADE) : Math.min(1, t / PLUSH_FADE);
  if (vis <= 0.001 || opacity <= 0.001) return null;
  const arc = 16 * Math.sin(Math.PI * clamp01(1 - vis));
  // It leans in toward him in the hug, and in the outro waves by rocking from side to side after it has settled.
  const hug = state.order === 'hug' ? 4 : 0;
  const wave = scene.role === 'outro' ? 5 * Math.sin((2 * Math.PI * f) / 18) * smooth((t - 24) / 10) : 0;
  const m = sit(besideX, arc, clamp(state.plush.rot, -3, 3) + hug + wave, 0.85 + 0.15 * vis, clamp(state.plush.squash, 0, 0.08));
  return result(m, clamp01(opacity), scene.role);
}

/** A box of no size at a point: what a figure that is not drawn reaches. */
const nowhere = (p: Point): Box => ({cx: p.x, cy: p.y, w: 0, h: 0});

/** The box the doctor's ink reaches, and the plush's (nothing, at its seat, when it is not drawn). */
export function reachOf(state: CastState): {doctor: Box; plush: Box} {
  const doctor = placeDoctor(state);
  const plush = placePlush(state, doctor);
  return {doctor: doctor.ink, plush: plush ? plush.ink : nowhere({x: state.plush.at.x, y: (state.shelf ?? state.floor) - 1})};
}

/** The doctor's mouth as drawn for a state, in px of the frame: the opening of the patch that shows (none for his own closed mouth). */
export function mouthOf(state: CastState): {w: number; h: number} {
  const placed = placeDoctor(state);
  if (placed.mouth === null) return {w: 0, h: 0};
  const opening = MOUTH_PATCHES[placed.mouth];
  const [a, b, c, d] = placed.m;
  return {w: opening.wide * Math.hypot(a, b), h: opening.open * Math.hypot(c, d)};
}
