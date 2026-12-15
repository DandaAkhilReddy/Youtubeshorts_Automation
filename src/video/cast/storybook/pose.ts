/**
 * The storybook design's figures as the engine sees them (`RIG`), and the engine's state turned into this design's
 * pose: the reaches it is handed solved with its own bones (two-bone reaches for the arms and legs, each joint turned
 * by its own share of the reach), the facing as the turn of the 3D head and body, the face's weights mapped onto its
 * brows, lids, mouth corners and cheeks, and the follow-through onto his long fur, the crown, the loose wisps and the
 * plush's shag.
 *
 * It never moves, resizes or retimes anything: a hand goes where it is sent (as far as the arm reaches), a figure
 * stands where it is put. The drawing (Cast.tsx) and the reach the tests hold inside the lane (`reachOf`) both read
 * the pose made here, so they cannot disagree.
 *
 * Pure, no Node APIs.
 */
import type {Box} from '../../kit/geometry';
import {PLUSH_HEIGHT} from '../acting';
import type {ArmState, CastRig, CastState, Expression, PlushArmState, Side} from '../types';
import type {Face, HeadPose} from './head';
import {HEAD, HEAD_REACH, mouthSize} from './head';
import {type DrArm, type DrLeg, type DrPose, DR, DR_HIP_UNITS, GRIP_OF, type Grip, TY, bodyInk, doctorSkeleton, tailInk, drLocals, handInk, handPoint, hipOf, shoulderOf, type DrLocals} from './doctor';
import {type V, DEG, clamp, clamp01, lerp, mat, smooth} from './kit';
import {PL, type PlArm, type PlPose, plLocals, plShoulder, plushSkeleton, type PlLocals} from './plush';

// ------------------------------------------------------------------------------------------------ measures

/** Soles to the top of the crown's fur, standing at rest, in rig units (measured on the drawing: 151 to the hip joint, 248 to the neck, 324 to the top of the crown). */
const DOCTOR_HEIGHT_UNITS = 723;
/**
 * The plush's measures, in plush units (the sheet's, before PL.size): its ink reaches at most 588 above its seat and
 * 66 below it (its feet, splayed toward the viewer), and 205 to either side. The engine stands it on the floor by its
 * seat, so the seat is drawn lifted by what its feet take below it; its rig is measured from that point on the floor.
 */
export const PLUSH_INK = {above: 588, below: 66, side: 205} as const;
/** Rig units of the plush: plush units times PL.size, from the point on the floor under its seat. */
const PLUSH_RIG = PL.size;
/** How far its seat is drawn above the floor, in px at a scale (px per rig unit): its feet's ink ends 3 px below the floor. */
const plushLift = (scale: number): number => PLUSH_INK.below * PLUSH_RIG * scale - 3;
const PLUSH_SEATED_UNITS = (PLUSH_INK.above + PLUSH_INK.below) * PLUSH_RIG;
/** The lift at the engine's own scale (the plush is drawn PLUSH_HEIGHT tall), in rig units. */
const LIFT_RIG = plushLift(PLUSH_HEIGHT / PLUSH_SEATED_UNITS) / (PLUSH_HEIGHT / PLUSH_SEATED_UNITS);
/**
 * How far out to its side a free arm's mitt rests, from the seat, in plush units: on the floor by its hip, inside the
 * plush's own width, where nothing the engine places beside it (the lane's button, the doctor's hug) runs into it.
 */
const PLUSH_REST_X = 156;

export const RIG: CastRig = {
  doctor: {
    height: DOCTOR_HEIGHT_UNITS,
    hip: DR_HIP_UNITS,
    width: 300,
    shoulder: {L: {x: -87.8, y: DR.shoulderY * TY}, R: {x: 87.8, y: DR.shoulderY * TY}},
    eyes: {x: 0, y: -DR.neck - HEAD.HC + 7},
    // The head with its fur and ears, as one circle (its ink reaches 176 units from the skull's middle). A raised arm
    // goes behind it (z 'back') and only its hand shows, beside it; a hand that would come over his face goes under it.
    head: {x: 0, y: -DR.neck - HEAD.HC, r: 176},
    arm: {upper: DR.upperArm, fore: DR.foreArm, hand: 99},
    leg: {thigh: DR.thigh, shin: DR.shin, ankle: DR.ankle},
    stance: 104,
  },
  plush: {
    seated: PLUSH_SEATED_UNITS,
    // Its widest at rest: the shag flaring at its cheeks (212 plush units each side), its splayed feet, and its arms
    // hanging by its hips with the mitts on the floor (220).
    width: 2 * 220 * PLUSH_RIG,
    shoulder: {
      L: {x: -PL.shoulderX * PLUSH_RIG, y: PL.shoulderY * 0.99 * PLUSH_RIG - LIFT_RIG},
      R: {x: PL.shoulderX * PLUSH_RIG, y: PL.shoulderY * 0.99 * PLUSH_RIG - LIFT_RIG},
    },
    eyes: {x: 0, y: (PL.neck - PL.headC) * PLUSH_RIG - LIFT_RIG},
    arm: {upper: PL.upper * PLUSH_RIG, fore: PL.fore * PLUSH_RIG, mitt: PL.mitt * 0.55 * PLUSH_RIG},
  },
};

// ------------------------------------------------------------------------------------------------ the face

/**
 * Each face as this design's numbers: the acting director's targets for the look of each weight (cast-v2 acting.md
 * 6.2), with the sheet's pupils, ears and cheeks. Neutral is what the weights leave. None of them lowers the upper lid,
 * and the lower lid is held well short of closing (`bottom` at most 0.62), so the eyes stay open and warm.
 */
const FACES: Record<Expression | 'neutral', Face> = {
  neutral: {brow: 0.1, knit: 0, worry: 0, top: 1, bottom: 0.12, smile: 0.12, pupil: 1, ears: 0, blush: 0, asym: 0},
  curious: {brow: 0.85, knit: 0, worry: 0.15, top: 1.12, bottom: 0, smile: 0.12, pupil: 0.95, ears: 0, blush: 0.1, asym: 0.55},
  surprised: {brow: 1.3, knit: 0, worry: 0.1, top: 1.22, bottom: 0, smile: 0.05, pupil: 0.74, ears: 0.6, blush: 0, asym: 0},
  worried: {brow: 0.3, knit: 0.35, worry: 0.9, top: 1.06, bottom: 0.05, smile: -0.6, pupil: 0.92, ears: 0.4, blush: 0, asym: 0},
  happy: {brow: 0.5, knit: 0, worry: 0, top: 1, bottom: 0.5, smile: 1, pupil: 1.04, ears: 0, blush: 0.8, asym: 0},
  proud: {brow: 0.35, knit: 0, worry: 0, top: 1, bottom: 0.4, smile: 0.95, pupil: 1.04, ears: 0, blush: 0.6, asym: 0},
  cool: {brow: -0.15, knit: 0.4, worry: 0, top: 1, bottom: 0.2, smile: 0.4, pupil: 1, ears: 0, blush: 0.2, asym: 0},
  joy: {brow: 0.85, knit: 0, worry: 0, top: 1.05, bottom: 0.92, smile: 1.25, pupil: 1.05, ears: 0, blush: 1, asym: 0},
  content: {brow: 0.3, knit: 0, worry: 0, top: 1, bottom: 1.32, smile: 0.9, pupil: 1, ears: 0, blush: 0.7, asym: 0},
};
const EXPRESSIONS: readonly Expression[] = ['happy', 'joy', 'proud', 'surprised', 'curious', 'worried', 'content', 'cool'];
/** The lower lid's highest: a smiling squint that never closes the eye. */
const SQUINT_MAX = 0.62;

export function faceOf(state: CastState): Face {
  const f = state.doctor.face;
  let total = 0;
  for (const name of EXPRESSIONS) total += Math.max(0, f.expression[name] ?? 0);
  const scale = total > 1 ? 1 / total : 1;
  const out: Face = {brow: 0, knit: 0, worry: 0, top: 0, bottom: 0, smile: 0, pupil: 0, ears: 0, blush: 0, asym: 0};
  const keys = Object.keys(out) as Array<keyof Face>;
  const blend = (face: Face, w: number): void => {
    for (const key of keys) out[key] += face[key] * w;
  };
  for (const name of EXPRESSIONS) {
    const w = Math.max(0, f.expression[name] ?? 0) * scale;
    if (w > 0) blend(FACES[name], w);
  }
  blend(FACES.neutral, Math.max(0, 1 - total * scale));
  // The accents of speech: a brow lift on a stressed word, the inner brows drawn together on "not" and "but".
  out.brow += 0.9 * f.accent.brow - 0.2 * f.accent.knit;
  out.knit += 0.65 * f.accent.knit;
  // The brows stay between the eyes and the hairline.
  out.brow = clamp(out.brow, -0.4, 1.55);
  out.top = Math.max(0.95, out.top);
  out.bottom = Math.min(SQUINT_MAX, Math.max(0, out.bottom));
  out.ears = clamp01(out.ears + 0.3 * state.doctor.follow.ears);
  out.blush = clamp01(out.blush);
  return out;
}

// ------------------------------------------------------------------------------------------------ the doctor

/** An arm at rest, hanging a little away from his body. */
const REST: Record<Side, {upper: number; fore: number; hand: number}> = {L: {upper: 12, fore: -10, hand: 4}, R: {upper: -12, fore: 10, hand: -4}};
/** How the wrist sits for each hand when it has reached, as the sheet's poses have it (degrees, for the right hand). */
const WRIST: Record<Grip, number> = {relax: -4, point: 0, fist: 0, open: -6, wave: 0, grip: 8, thumb: -8, hug: 10, pinch: 0};
/** How far a wrist bends either way to turn a pointing finger onto what it aims at, in degrees. */
const WRIST_AIM = 70;

/** SVG rotation of a direction (y down): the rotation that turns +y onto it. */
const svgAngle = (dx: number, dy: number): number => Math.atan2(-dx, dy) * DEG;
const norm180 = (a: number): number => a - 360 * Math.round(a / 360);

/** Two-bone reach from `root` to `target`: both elbows, as world SVG angles of the two bones and the elbow point. */
type Reach = {upper: number; fore: number; elbow: V; tip: V};
function reach2(root: V, target: V, l1: number, l2: number): [Reach, Reach] {
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  const d = Math.hypot(dx, dy);
  const dd = clamp(d, Math.abs(l1 - l2) * 1.0001 + 1e-6, (l1 + l2) * 0.9999);
  const base = Math.atan2(dx, dy);
  const cosA = clamp((l1 * l1 + dd * dd - l2 * l2) / (2 * l1 * dd), -1, 1);
  const tip: V = [root[0] + dd * Math.sin(base), root[1] + dd * Math.cos(base)];
  const solve = (bend: number): Reach => {
    const a1 = base + bend * Math.acos(cosA);
    const elbow: V = [root[0] + l1 * Math.sin(a1), root[1] + l1 * Math.cos(a1)];
    return {upper: svgAngle(elbow[0] - root[0], elbow[1] - root[1]), fore: svgAngle(tip[0] - elbow[0], tip[1] - elbow[1]), elbow, tip};
  };
  return [solve(1), solve(-1)];
}

/** The doctor's arm for its state: the reach solved with his bones, each joint turned by its own share of it. */
function doctorArm(side: Side, arm: ArmState, T: DrLocals): DrArm {
  const grip = GRIP_OF[arm.shape];
  const rest = REST[side];
  const mx = side === 'R' ? 1 : -1;
  const squash = clamp(arm.squash, 0, 0.6) * 0.5;
  if (!arm.target) return {upper: rest.upper, fore: rest.fore, hand: rest.hand, grip, squash, z: arm.z};
  const p = T.p;
  const torsoM = mat.mul(T.root.m, T.torso.m);
  const shoulder = mat.apply(torsoM, shoulderOf(p.turn, mx, p.shoulders));
  const target = arm.target;
  const point = handPoint(grip);
  const u = arm.unroll;
  const over = Math.max(0, Math.max(u.upper, u.fore, u.hand) - 1);
  const away = Math.hypot(target.x - shoulder[0], target.y - shoulder[1]) || 1;
  /**
   * The hand's working point seen from the elbow, with the wrist at `wrist` degrees: its length and its angle. The
   * contact squash of a tap or a grip is in it too, so a hand squashes against what it touches and stays on it.
   */
  const effectiveOf = (wrist: number): {L2: number; offset: number} => {
    const c = Math.cos((wrist * Math.PI) / 180);
    const s = Math.sin((wrist * Math.PI) / 180);
    const local: V = [(point[0] * mx) / (1 - squash), point[1] * (1 - squash)];
    const fromWrist: V = [local[0] * c - local[1] * s, local[0] * s + local[1] * c];
    const effective: V = [fromWrist[0], DR.foreArm + fromWrist[1]];
    return {L2: Math.hypot(effective[0], effective[1]), offset: svgAngle(effective[0], effective[1])};
  };
  /** The reach with the wrist at `wrist` degrees: the hand's working point put on the goal. */
  const solve = (wrist: number): {pick: Reach; offset: number} => {
    const {L2, offset} = effectiveOf(wrist);
    // A strike's overshoot carries the hand on along its reach, the arm snapping straight, never round toward his face.
    const push = over * 0.9 * (DR.upperArm + L2) * p.s;
    const goal: V = [target.x + ((target.x - shoulder[0]) / away) * push, target.y + ((target.y - shoulder[1]) / away) * push];
    const [a, b] = reach2(shoulder, goal, DR.upperArm * p.s, L2 * p.s);
    // The elbow: out, away from his body, for a point; otherwise the lower of the two.
    const pick = arm.elbow === 'out' ? (mx * (a.elbow[0] - shoulder[0]) >= mx * (b.elbow[0] - shoulder[0]) ? a : b) : a.elbow[1] >= b.elbow[1] ? a : b;
    return {pick, offset};
  };
  // The wrist as this hand holds it; a pointing hand turns at the wrist until its index finger lies on the line from
  // its tip to what it aims at (the box's centre), the fingertip staying where it was sent: a wrist bent further than
  // the arm can then reach its target bends only as far as it still can.
  let wrist = WRIST[grip] * mx;
  let solved = solve(wrist);
  // Only a hand raised on its way to what it names aims: one dropping away from it (its target far off the line from
  // the shoulder to the aim) lets the wrist come back straight.
  const aiming = arm.aim ? 1 - smooth(30, 60, Math.abs(norm180(svgAngle(target.x - shoulder[0], target.y - shoulder[1]) - svgAngle(arm.aim.x - shoulder[0], arm.aim.y - shoulder[1])))) : 0;
  if (grip === 'point' && arm.aim && aiming > 0 && Math.hypot(arm.aim.x - target.x, arm.aim.y - target.y) > 1) {
    const want = svgAngle(arm.aim.x - target.x, arm.aim.y - target.y);
    const reaches = (w: number): boolean => (DR.upperArm + effectiveOf(w).L2) * p.s * 0.999 >= away;
    const straight = wrist;
    for (let i = 0; i < 5; i++) {
      let next = straight + aiming * (clamp(norm180(want - (solved.pick.fore - solved.offset)), -WRIST_AIM, WRIST_AIM) - straight);
      if (!reaches(next)) {
        let lo = 0;
        let hi = 1;
        for (let k = 0; k < 16; k++) {
          const mid = (lo + hi) / 2;
          if (reaches(wrist + (next - wrist) * mid)) lo = mid;
          else hi = mid;
        }
        next = wrist + (next - wrist) * lo;
      }
      wrist = next;
      solved = solve(wrist);
    }
  }
  const {pick, offset} = solved;
  let upper = norm180(pick.upper - p.torso);
  // A raised arm sweeps up through its own side, never across his body and face.
  if (mx > 0 && upper > 100) upper -= 360;
  if (mx < 0 && upper < -100) upper += 360;
  const fore = norm180(pick.fore - offset - pick.upper);
  return {
    upper: rest.upper + Math.min(1, u.upper) * (upper - rest.upper),
    fore: rest.fore + Math.min(1, u.fore) * (fore - rest.fore),
    hand: rest.hand + Math.min(1, u.hand) * (wrist - rest.hand),
    grip,
    squash,
    z: arm.z,
  };
}

/**
 * A leg from the hip to the ankle above its sole. The knee bends toward where he faces; seen from the front it comes
 * toward the viewer, so the leg is drawn straight and a little shorter, and it turns smoothly from one to the other.
 * When the hips rise past what the leg reaches, the heel lifts: he goes up on his toes.
 */
function doctorLeg(side: Side, state: CastState, base: DrPose): DrLeg {
  const d = state.doctor;
  const s = base.s;
  const mx = side === 'R' ? 1 : -1;
  const leg = d.legs[side];
  const hipLocal = hipOf(base.turn, mx);
  const hip: V = [base.x + hipLocal[0] * s, base.y + hipLocal[1] * s];
  let ankle: V = [leg.sole.x, leg.sole.y - DR.ankle * s];
  const Lt = DR.thigh * s;
  const Ls = DR.shin * s;
  const far = Math.hypot(ankle[0] - hip[0], ankle[1] - hip[1]);
  const most = (Lt + Ls) * 0.999;
  let tiptoe = 0;
  if (far > most) {
    // Out of the leg's reach (a long stride, the hips up): the ankle stays over its sole and rises, the heel lifting
    // onto the toes, so a planted foot never slides.
    const dx = ankle[0] - hip[0];
    const rise = Math.abs(dx) < most ? hip[1] + Math.sqrt(most * most - dx * dx) : hip[1];
    tiptoe = clamp01((ankle[1] - rise) / s / 30);
    ankle = Math.abs(dx) < most ? [ankle[0], rise] : [hip[0] + Math.sign(dx) * most, hip[1]];
  }
  const facing = d.facing;
  const toward = Math.abs(facing) > 0.02 ? Math.sign(facing) : mx;
  const [one, two] = reach2(hip, ankle, Lt, Ls);
  const side_ = toward * (one.elbow[0] - hip[0]) >= toward * (two.elbow[0] - hip[0]) ? one.elbow : two.elbow;
  const straight: V = [lerp(hip[0], ankle[0], Lt / (Lt + Ls)), lerp(hip[1], ankle[1], Lt / (Lt + Ls))];
  const w = smooth(0.06, 0.45, Math.abs(facing));
  const knee: V = [lerp(straight[0], side_[0], w), lerp(straight[1], side_[1], w)];
  const thighWorld = svgAngle(knee[0] - hip[0], knee[1] - hip[1]);
  const shinWorld = svgAngle(ankle[0] - knee[0], ankle[1] - knee[1]);
  // The foot: turned out a little seen from the front, toward where he faces when he turns, shortened as it points at us.
  const along = lerp(0.5, 1, smooth(0.15, 0.7, Math.abs(base.turn)));
  const footK = lerp(mx * 0.5, (Math.abs(facing) > 0.02 ? Math.sign(facing) : mx) * along, smooth(0.08, 0.4, Math.abs(facing)));
  const toes = footK >= 0 ? 1 : -1;
  const pitch = leg.pitch - 22 * tiptoe;
  const footWorld = -pitch * toes;
  return {
    thigh: thighWorld,
    shin: norm180(shinWorld - thighWorld),
    foot: norm180(footWorld - shinWorld),
    thighLength: Math.hypot(knee[0] - hip[0], knee[1] - hip[1]) / s,
    shinLength: Math.hypot(ankle[0] - knee[0], ankle[1] - knee[1]) / s,
    footK,
  };
}

const STILL_LEG: DrLeg = {thigh: 0, shin: 0, foot: 0, thighLength: DR.thigh, shinLength: DR.shin, footK: 0.5};
const STILL_ARM: DrArm = {upper: 0, fore: 0, hand: 0, grip: 'relax', squash: 0, z: 'front'};

/** The doctor's pose for a state, and its groups' transforms. */
export function doctorPose(state: CastState): DrLocals {
  const d = state.doctor;
  const s = d.scale;
  const facing = clamp(d.facing, -1, 1);
  const torso = clamp(d.bend + d.lean * clamp(facing / 0.5, -1, 1), -14, 14);
  const tuft = d.follow.tufts;
  const head: HeadPose = {
    // The face's turn from the viewer is the body's facing plus the head's own turn (the engine keeps the sum near the
    // viewer while he speaks); never counted twice.
    turn: clamp(facing + d.head.turn, -0.65, 0.65),
    nod: -d.head.nod,
    look: {x: clamp(d.face.eyes.x, -1, 1), y: clamp(d.face.eyes.y, -1, 1)},
    lid: clamp01(d.face.blink),
    face: faceOf(state),
    mouth: {shape: d.face.mouth.shape, open: clamp01(d.face.mouth.open)},
    tufts: [22 * tuft, 18 * tuft, 15 * tuft, 17 * tuft, 20 * tuft, 19 * tuft],
    sway: [30 * d.follow.fur + 12 * tuft, 0],
    frame: state.frame,
    lod: 1.45,
  };
  const base: DrPose = {
    x: d.at.x,
    y: d.at.y,
    s,
    turn: facing,
    torso,
    chest: clamp01(d.breath),
    shoulders: d.shoulders / s / 2.2,
    head,
    tilt: d.head.tilt,
    bob: d.face.accent.bob / s,
    armL: STILL_ARM,
    armR: STILL_ARM,
    legL: STILL_LEG,
    legR: STILL_LEG,
    // The engine's coat swing is the long fur's follow-through: it hangs and swings on as he moves and stops.
    swing: clamp(2.6 * d.follow.coatSwing + 6 * d.follow.fur, -26, 26),
    lift: clamp01(d.follow.coatLift),
    tail: d.follow.tail,
    lod: 1.45,
  };
  const legs = {legL: doctorLeg('L', state, base), legR: doctorLeg('R', state, base)};
  const withLegs = {...base, ...legs};
  const T0 = drLocals(withLegs);
  const pose: DrPose = {...withLegs, armL: doctorArm('L', d.arms.L, T0), armR: doctorArm('R', d.arms.R, T0)};
  return drLocals(pose);
}

// ------------------------------------------------------------------------------------------------ the plush

/** Where the engine lets a free arm hang: beside the plush, its mitt on the floor (the engine eases toward the same point). */
function hangingPoint(state: CastState, side: Side): V {
  const P = state.plush;
  const shoulder = RIG.plush.shoulder[side];
  const length = (RIG.plush.arm.upper + RIG.plush.arm.fore + RIG.plush.arm.mitt) * P.scale;
  return [P.at.x + shoulder.x * P.scale + (side === 'R' ? 0.32 : -0.32) * length, state.floor - 22];
}

/** Where this plush's free arm rests: its mitt on the floor by its hip, within its own width. */
function restPoint(state: CastState, side: Side): V {
  const P = state.plush;
  return [P.at.x + (side === 'R' ? 1 : -1) * PLUSH_REST_X * PL.size * P.scale, state.floor - 22];
}

/** How near the engine's hanging point a mitt sent somewhere still drifts toward this plush's own resting place, in plush units. */
const REST_PULL = 150;

/**
 * A mitt the engine sends on its way to or from hanging free goes from or to this plush's own resting place: near the
 * engine's hanging point it is drawn that much nearer the plush's hip, the shift fading to nothing within `REST_PULL`.
 * Continuous, so a mitt never jumps as it is let go or taken up; far from it, the mitt goes exactly where it is sent.
 */
function settled(state: CastState, side: Side, at: V): V {
  const hang = hangingPoint(state, side);
  const rest = restPoint(state, side);
  const k = state.plush.scale * PL.size;
  const w = 1 - smooth(0, REST_PULL * k, Math.hypot(at[0] - hang[0], at[1] - hang[1]));
  return [at[0] + (rest[0] - hang[0]) * w, at[1] + (rest[1] - hang[1]) * w];
}

/**
 * A soft reach for a cloth arm: from the shoulder to the wrist, bent gently at the elbow toward where a limp arm falls
 * (down, and in toward the body), never folded into a wide V. What the bones have left over goes toward the viewer: they
 * are drawn shorter (foreshortened), as the plush's legs are. Continuous in the wrist's place, whatever the arm is doing.
 */
function softReach(S: V, W: V, U: number, F: number, mx: number): {elbow: V; wrist: V} {
  let dx = W[0] - S[0];
  let dy = W[1] - S[1];
  let d = Math.hypot(dx, dy);
  const full = (U + F) * 0.999;
  if (d > full) {
    dx = (dx * full) / d;
    dy = (dy * full) / d;
    d = full;
  }
  const dir: V = d > 1e-6 ? [dx / d, dy / d] : [0, 1];
  const wrist: V = [S[0] + dir[0] * d, S[1] + dir[1] * d];
  const along = (d * U) / (U + F);
  const room = Math.min(Math.sqrt(Math.max(0, U * U - along * along)), Math.sqrt(Math.max(0, F * F - (d - along) * (d - along))));
  const h = Math.min(room, 0.25 * d);
  const perp: V = [-dir[1], dir[0]];
  // Down, and a little in toward the body: the side the elbow falls to. Near the line of that pull the bend fades out
  // and comes back on the other side, so the arm never flips.
  const pull: V = [-mx * 0.5, 1];
  const side = clamp((perp[0] * pull[0] + perp[1] * pull[1]) / 0.2, -1, 1);
  return {elbow: [S[0] + dir[0] * along + perp[0] * h * side, S[1] + dir[1] * along + perp[1] * h * side], wrist};
}

/** How far a posed mitt is kept from the middle of the plush's face panel, in plush units: the panel and the mitt. */
const PLUSH_FACE_CLEAR = 170;

/** The plush's arm for its state: its mitt sent to its point (free: lying on the floor beside it, where the engine lets it hang). */
function plushArm(side: Side, arm: PlushArmState, T: PlLocals, state: CastState): PlArm {
  const q = T.q;
  const mx = side === 'R' ? 1 : -1;
  const k = q.s * PL.size;
  const lean = mat.mul(T.root.m, T.upper.m);
  const S = mat.apply(lean, plShoulder(q, mx));
  const U = PL.upper * k;
  const F = PL.fore * k;
  const M = PL.mitt * 0.55 * k;
  let mitt: V;
  if (arm.mode === 'free' || !arm.target) {
    // Resting by its hip: a swing turns it about the shoulder.
    const rest = restPoint(state, side);
    const a = (-arm.swing * Math.PI) / 180;
    const off: V = [rest[0] - S[0], rest[1] - S[1]];
    mitt = [S[0] + off[0] * Math.cos(a) - off[1] * Math.sin(a), Math.min(rest[1], S[1] + off[0] * Math.sin(a) + off[1] * Math.cos(a))];
  } else mitt = arm.mode === 'posed' ? settled(state, side, [arm.target.x, arm.target.y]) : [arm.target.x, arm.target.y];
  if (arm.mode === 'posed') {
    // Its own mitt never covers its face: one sent there (a wave "up beside its head") goes beside it instead.
    const head = mat.mul(lean, T.head.m);
    const face = mat.apply(head, [clamp(q.head.turn, -0.6, 0.6) * 46, -PL.headC + 22]);
    const clear = PLUSH_FACE_CLEAR * k;
    const dx = mitt[0] - face[0];
    const dy = mitt[1] - face[1];
    const d = Math.hypot(dx, dy);
    if (d < clear) mitt = d > 1e-6 ? [face[0] + (dx / d) * clear, face[1] + (dy / d) * clear] : [face[0] - mx * clear, face[1]];
  }
  // Near the floor the mitt lies flat on it, pointing out; higher up it goes on from the forearm, a little limp.
  const flat = clamp01((mitt[1] - (state.floor - 70)) / 40);
  const flatWorld = -mx * 78;
  const droop = -mx * 12;
  const dirOf = (deg: number): V => [-Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
  let mittWorld = flatWorld;
  let reach = softReach(S, [mitt[0] - dirOf(mittWorld)[0] * M, mitt[1] - dirOf(mittWorld)[1] * M], U, F, mx);
  for (let i = 0; i < 3; i++) {
    const fore = svgAngle(reach.wrist[0] - reach.elbow[0], reach.wrist[1] - reach.elbow[1]);
    mittWorld = fore + droop + norm180(flatWorld - (fore + droop)) * flat;
    reach = softReach(S, [mitt[0] - dirOf(mittWorld)[0] * M, mitt[1] - dirOf(mittWorld)[1] * M], U, F, mx);
  }
  const {elbow, wrist} = reach;
  const upperWorld = svgAngle(elbow[0] - S[0], elbow[1] - S[1]);
  const foreWorld = svgAngle(wrist[0] - elbow[0], wrist[1] - elbow[1]);
  return {
    upper: norm180(upperWorld - q.rot),
    fore: norm180(foreWorld - upperWorld),
    mitt: norm180(mittWorld - foreWorld),
    upperLength: Math.hypot(elbow[0] - S[0], elbow[1] - S[1]) / k,
    foreLength: Math.hypot(wrist[0] - elbow[0], wrist[1] - elbow[1]) / k,
  };
}

/**
 * The plush's pose for a state, and its groups' transforms. A mitt the doctor holds goes to his palm where his arm has
 * actually put it (his reach can fall a little short of the point they were both sent to), so hand and mitt meet.
 */
export function plushPose(state: CastState, doctor: DrLocals = doctorPose(state)): PlLocals {
  const P = state.plush;
  const base: PlPose = {
    x: P.at.x,
    y: P.at.y - plushLift(P.scale),
    s: P.scale,
    rot: P.rot + P.lean,
    slump: 0.12,
    squash: clamp(P.squash, -0.3, 0.3),
    head: {rot: P.head.tilt, turn: clamp(P.head.turn + 0.5 * P.facing, -0.6, 0.6), nod: -P.head.nod},
    look: {x: clamp(P.face.look.x, -1, 1), y: clamp(P.face.look.y, -1, 1)},
    mouth: P.face.mouth,
    armL: {upper: 0, fore: 0, mitt: 0, upperLength: PL.upper, foreLength: PL.fore},
    armR: {upper: 0, fore: 0, mitt: 0, upperLength: PL.upper, foreLength: PL.fore},
    legL: [60 + P.legs.L.swing, -10, -40],
    legR: [-60 + P.legs.R.swing, 10, 40],
    legFore: 1,
    sway: [25 * P.follow.fur, 0],
    tuft: clamp(2.2 * P.follow.cap + 12 * P.follow.fur, -18, 18),
    lod: 1.35,
  };
  const T0 = plLocals(base);
  const palm = (side: Side): PlushArmState => {
    const arm = P.arms[side];
    if (arm.mode !== 'held' || !arm.target) return arm;
    const sk = doctorSkeleton(doctor);
    const holder: Side = side === 'R' ? 'L' : 'R';
    const grip = (holder === 'L' ? doctor.p.armL : doctor.p.armR).grip;
    const point = handPoint(grip);
    const at = mat.apply(sk.hand[holder], [point[0] * (holder === 'R' ? 1 : -1), point[1]]);
    // Only while his hand is there (or on its way): a hand that has let go leaves the mitt to the engine's point.
    return Math.hypot(at[0] - arm.target.x, at[1] - arm.target.y) < 40 ? {...arm, target: {x: at[0], y: at[1]}} : arm;
  };
  return plLocals({...base, armL: plushArm('L', palm('L'), T0, state), armR: plushArm('R', palm('R'), T0, state)});
}

// ------------------------------------------------------------------------------------------------ reach

type Disc = [x: number, y: number, rx: number, ry?: number];
function boxOf(discs: readonly Disc[]): Box {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const [x, y, rx, ry = rx] of discs) {
    left = Math.min(left, x - rx);
    right = Math.max(right, x + rx);
    top = Math.min(top, y - ry);
    bottom = Math.max(bottom, y + ry);
  }
  return {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top};
}

/** The floor shadows: how far below the floor their middle sits and their depth (px), and their half-widths (each figure's own units). */
export const SHADOW = {drop: 1, depth: 3.5, doctor: 120, plush: 150 * PL.size} as const;

/** Where each figure's ink reaches, from its skeleton and each part's measured margin (rig units), with no browser. */
export function reachOfPoses(state: CastState, T: DrLocals, Q: PlLocals): {doctor: Box; plush: Box} {
  const sk = doctorSkeleton(T);
  const s = T.p.s;
  const head = sk.headCentre;
  const legOf = (side: Side): DrLeg => (side === 'L' ? T.p.legL : T.p.legR);
  // The hand as it is drawn: every joint of its fingers and thumb, and its palm's outline, with their widths.
  const hand = (side: Side): Disc[] => {
    const mx = side === 'R' ? 1 : -1;
    const m = sk.hand[side];
    return handInk((side === 'L' ? T.p.armL : T.p.armR).grip).map(([x, y, r]): Disc => {
      const p = mat.apply(m, [x * mx, y]);
      return [p[0], p[1], r * s];
    });
  };
  const feet = (side: Side): Disc[] => {
    const a = sk.ankle[side];
    const k = legOf(side).footK;
    // The foot from its heel to its toes, in the direction it points, and the sole under the ankle.
    return [
      [a[0] + 23 * k * s, a[1] + 8 * s, (51 * Math.abs(k) + 8) * s, 24 * s],
      [a[0], a[1] + 4 * s, 26 * s, 28 * s],
    ];
  };
  const doctor = boxOf([
    // The head with its fur, ears, crown and the loose wisps of it.
    [head[0], head[1], HEAD_INK * s],
    // The body's long fur, row by row as it swings, and the belly under it.
    ...bodyInk(T).map(([x, y, r]): Disc => [x, y, r]),
    // The stub of a tail, seen when he turns side-on.
    ...tailInk(T).map(([x, y, r]): Disc => [x, y, r]),
    [sk.neck[0], sk.neck[1] + 20 * s, 110 * s, 40 * s],
    ...(['L', 'R'] as const).flatMap((side): Disc[] => [
      [sk.shoulder[side][0], sk.shoulder[side][1], 42 * s],
      [sk.elbow[side][0], sk.elbow[side][1], 42 * s],
      [sk.wrist[side][0], sk.wrist[side][1], 42 * s],
      ...hand(side),
      [sk.knee[side][0], sk.knee[side][1], 56 * s],
      // The shin down to the ankle, its fur as wide as it is drawn (31 to 41 units and 15 of strands); the knee and
      // the foot cover it up and down.
      ...[0.35, 0.7, 0.92].map((t): Disc => [lerp(sk.knee[side][0], sk.ankle[side][0], t), lerp(sk.knee[side][1], sk.ankle[side][1], t), 52 * s, 10 * s]),
      ...feet(side),
    ]),
    [sk.hip[0], state.floor + SHADOW.drop, SHADOW.doctor * s, SHADOW.depth],
  ]);
  const ps = plushSkeleton(Q);
  const k = Q.q.s * PL.size;
  const rootAngle = Q.q.rot;
  // Its body, a box about its seat leaning with it; its legs and feet, a box under it; its head, an ellipse about its
  // middle, turned with it.
  const corners = [
    ...([
      [-196, -330],
      [196, -330],
      [196, 50],
      [-196, 50],
    ] as const).map(([x, y]) => mat.apply(ps.lean, [x, y])),
    ...([
      [-PLUSH_INK.side, -70],
      [PLUSH_INK.side, PLUSH_INK.below + 2],
    ] as const).map(([x, y]) => mat.apply(ps.root, [x, y])),
  ];
  const headAngle = ((rootAngle + Q.q.head.rot) * Math.PI) / 180;
  const ellipse = (a: number, b: number): V => [
    Math.sqrt(a * a * Math.cos(headAngle) ** 2 + b * b * Math.sin(headAngle) ** 2),
    Math.sqrt(a * a * Math.sin(headAngle) ** 2 + b * b * Math.cos(headAngle) ** 2),
  ];
  const [hx, hy] = ellipse(PLUSH_HEAD_INK.side, PLUSH_HEAD_INK.above);
  const plush = boxOf([
    ...corners.map((p): Disc => [p[0], p[1], 0]),
    [ps.head[0], ps.head[1], hx * k, hy * k],
    ...(['L', 'R'] as const).flatMap((side): Disc[] => [
      [ps.shoulder[side][0], ps.shoulder[side][1], 74 * k],
      [ps.elbow[side][0], ps.elbow[side][1], 72 * k],
      [ps.wrist[side][0], ps.wrist[side][1], 66 * k],
      // The mitt: its outline from the wrist, thumb lump included, turned as it lies.
      ...([
        [-40, -20],
        [48, -20],
        [48, 78],
        [-40, 78],
      ] as const).map(([x, y]): Disc => {
        const p = mat.apply(ps.mittFrame[side], [x, y]);
        return [p[0], p[1], 0];
      }),
    ]),
    [Q.q.x, state.floor + SHADOW.drop, SHADOW.plush * k, SHADOW.depth],
  ]);
  return {doctor, plush};
}

/** How far the plush's head reaches from its middle, at most: to either side (its shag flares at the cheeks and its ears) and up. */
const PLUSH_HEAD_INK = {side: 212, above: 192} as const;

/** How far the head's ink reaches from the skull's centre, in any turn, nod and tilt, with a margin (head.ts keeps its wisps and crown inside `HEAD_REACH`). */
const HEAD_INK = Math.max(176, HEAD_REACH + 2);

export function reachOf(state: CastState): {doctor: Box; plush: Box} {
  const doctor = doctorPose(state);
  return reachOfPoses(state, doctor, plushPose(state, doctor));
}

/**
 * The doctor's mouth as drawn for a state, in px of the frame: its width and the height of the dark opening between
 * the lips (none when it is drawn closed). From the same measures the drawing uses (head.ts `mouthSize`), at the turn
 * and nod `doctorPose` gives the head.
 */
export function mouthOf(state: CastState): {w: number; h: number} {
  const d = state.doctor;
  const size = mouthSize(clamp(clamp(d.facing, -1, 1) + d.head.turn, -0.65, 0.65), -d.head.nod, {shape: d.face.mouth.shape, open: clamp01(d.face.mouth.open)});
  return {w: size.w * d.scale, h: size.h * d.scale};
}
