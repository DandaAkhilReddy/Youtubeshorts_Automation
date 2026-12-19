/**
 * The placeholder design: the doctor and his plush as clean, plain shapes, so the engine can be seen and tested
 * before the finished designs are adapted. It draws exactly what the state hands it, where it hands it: the pose
 * comes from rig.ts, which the reach the tests check reads too.
 *
 * What it keeps to, as every design must: no text, no filter or blur, no ids (a contact sheet draws many frames in one
 * page), the eyes always open but for a blink, no teeth. The characters' colours are their own (palette below); what
 * it lays on the board, the floor shadow, takes the template's shadow colour.
 */
import React from 'react';
import type {Point} from '../../kit/geometry';
import {shadowColor} from '../../theme';
import {clamp} from '../motion';
import type {CastState, Expression, HandShape} from '../types';
import {LOOK, SHADOW, pointHand, poseDoctor, posePlush, type ArmPose, type DoctorPose, type LegPose, type PlushArmPose, type PlushPose} from './rig';

/** The characters' own colours. */
export const PALETTE = {
  fur: '#9A7B62',
  furLight: '#C8AE92',
  furDark: '#6B5242',
  line: '#4A372B',
  face: '#EBB0A2',
  faceDeep: '#D98F84',
  ear: '#E6A496',
  earInner: '#CF8679',
  pad: '#A8857D',
  iris: '#4A2A17',
  pupil: '#1D2228',
  shine: '#FFFFFF',
  coat: '#FAF8F3',
  coatShade: '#E4DED3',
  coatLine: '#A89F90',
  mouth: '#7A3430',
  tongue: '#D27475',
  blush: '#E98F8A',
  links: ['#0B7A84', '#6A3BC2', '#BD5208', '#1D7A33'],
  plush: '#C99A78',
  plushTip: '#E3BE9E',
  plushDark: '#9E7A62',
  plushLine: '#7C5E4C',
  plushFace: '#C9A486',
  plushMuzzle: '#EAD2B8',
  plushMitt: '#E0BE98',
  stitch: '#5A3A2A',
} as const;

const f1 = (n: number): string => n.toFixed(1);
const pt = (p: Point): string => `${f1(p.x)},${f1(p.y)}`;
const w = (expression: Partial<Record<Expression, number>>, name: Expression): number => expression[name] ?? 0;

// ------------------------------------------------------------------------------------------------ the doctor

const Leg: React.FC<{leg: LegPose; k: number}> = ({leg, k}) => (
  <g>
    <path d={`M${pt(leg.hip)} L${pt(leg.knee)} L${pt(leg.ankle)}`} fill="none" stroke={PALETTE.fur} strokeWidth={17 * k} strokeLinecap="round" strokeLinejoin="round" />
    <ellipse cx={leg.sole.x} cy={leg.sole.y - 5 * k} rx={13 * k} ry={6.5 * k} fill={PALETTE.pad} stroke={PALETTE.line} strokeWidth={1.6} transform={`rotate(${f1(-leg.pitch * 0.5)} ${pt(leg.sole)})`} />
  </g>
);

/**
 * A hand of a shape at the end of the forearm. A point is a fist with the index finger out, the thumb tucked over the
 * curled fingers, the finger turned to what it aims at (`aim`): never an L, never horns. An open hand and a wave show
 * the palm with the fingers apart.
 */
const Hand: React.FC<{arm: ArmPose; k: number; side: 'L' | 'R'; aim: Point | null}> = ({arm, k, side, aim}) => {
  const a = (arm.angle * Math.PI) / 180;
  const dir = {x: Math.sin(a), y: Math.cos(a)};
  const across = {x: -dir.y, y: dir.x};
  const palm = {x: arm.tip.x - dir.x * 7 * k, y: arm.tip.y - dir.y * 7 * k};
  const out = side === 'R' ? 1 : -1;
  const finger = (from: Point, angle: number, length: number): string => {
    const r = a + angle;
    return `M${pt(from)} l${f1(Math.sin(r) * length)},${f1(Math.cos(r) * length)}`;
  };
  const shape: HandShape = arm.shape;
  if (shape === 'point') {
    // The fingertip is where the arm ends; the fist sits behind it on the finger's line.
    const {tip, knuckle, fist, to} = pointHand(arm, k, aim);
    // The thumb lies across the front of the fist, on the side away from the finger's bend.
    const thumbFrom = {x: fist.x - to.y * out * 5 * k - to.x * 2 * k, y: fist.y + to.x * out * 5 * k - to.y * 2 * k};
    return (
      <g>
        <circle cx={f1(fist.x)} cy={f1(fist.y)} r={f1(8.5 * k)} fill={PALETTE.face} stroke={PALETTE.line} strokeWidth={1.6} />
        <path d={`M${pt(knuckle)} L${pt(tip)}`} stroke={PALETTE.line} strokeWidth={f1(7.4 * k)} strokeLinecap="round" />
        <path d={`M${pt(knuckle)} L${pt(tip)}`} stroke={PALETTE.face} strokeWidth={f1(5 * k)} strokeLinecap="round" />
        <path d={`M${pt(thumbFrom)} q${f1(to.x * 4 * k)},${f1(to.y * 4 * k)} ${f1(to.x * 7 * k + to.y * out * 3 * k)},${f1(to.y * 7 * k - to.x * out * 3 * k)}`} stroke={PALETTE.faceDeep} strokeWidth={f1(2.2 * k)} strokeLinecap="round" fill="none" />
      </g>
    );
  }
  const radius = (shape === 'fist' || shape === 'grip' ? 8.5 : 9.5) * k;
  return (
    <g>
      {shape === 'open' || shape === 'wave' ? (
        <path
          d={[...[-0.5, -0.17, 0.17, 0.5].map((spread) => finger(palm, spread, 13 * k)), finger(palm, out * 1.25, 9 * k)].join(' ')}
          stroke={PALETTE.face}
          strokeWidth={f1(4.6 * k)}
          strokeLinecap="round"
          fill="none"
        />
      ) : null}
      {shape === 'thumbsUp' ? <path d={`M${pt({x: palm.x + across.x * 2 * k, y: palm.y + across.y * 2 * k})} l0,${f1(-15 * k)}`} stroke={PALETTE.face} strokeWidth={f1(6 * k)} strokeLinecap="round" /> : null}
      <circle cx={f1(palm.x)} cy={f1(palm.y)} r={f1(radius)} fill={PALETTE.face} stroke={PALETTE.line} strokeWidth={1.6} />
      {shape === 'grip' || shape === 'fist' || shape === 'thumbsUp' ? (
        <path d={`M${pt({x: palm.x - out * 4 * k, y: palm.y - 3 * k})} q${f1(out * 4 * k)},${f1(3 * k)} ${f1(out * 8 * k)},0`} stroke={PALETTE.faceDeep} strokeWidth={1.5} fill="none" />
      ) : null}
    </g>
  );
};

const Arm: React.FC<{arm: ArmPose; k: number; side: 'L' | 'R'; aim: Point | null; hand?: boolean}> = ({arm, k, side, aim, hand = true}) => (
  <g>
    {/* The sleeve, rolled up twice above the wrist: the coat is too big for him. */}
    <path d={`M${pt(arm.shoulder)} L${pt(arm.elbow)} L${pt(arm.wrist)}`} fill="none" stroke={PALETTE.coatLine} strokeWidth={21 * k} strokeLinecap="round" strokeLinejoin="round" />
    <path d={`M${pt(arm.shoulder)} L${pt(arm.elbow)} L${pt(arm.wrist)}`} fill="none" stroke={PALETTE.coat} strokeWidth={18 * k} strokeLinecap="round" strokeLinejoin="round" />
    <circle cx={arm.wrist.x} cy={arm.wrist.y} r={10 * k} fill={PALETTE.coatShade} stroke={PALETTE.coatLine} strokeWidth={1.4} />
    {hand ? <Hand arm={arm} k={k} side={side} aim={aim} /> : null}
  </g>
);

/** The coat, open at the front over his fluffy tummy, its hem swinging as he moves. */
const Body: React.FC<{pose: DoctorPose; state: CastState}> = ({pose, state}) => {
  const k = pose.scale;
  const d = state.doctor;
  const {pelvis} = pose;
  const turn = pose.turn;
  const face = d.facing;
  const swing = d.follow.coatSwing;
  const top = LOOK.coat.top * k;
  const hem = LOOK.coat.hem * k;
  const shoulder = LOOK.coat.shoulder * k;
  const flare = LOOK.coat.flare * k;
  // The opening shifts toward the side he faces, as a turned body would show it.
  const open = 13 * k;
  const centre = face * 12 * k;
  const left = `M${f1(-10 * k + centre)},${f1(top + 2 * k)} L${f1(-shoulder)},${f1(top + 10 * k)} Q${f1(-shoulder - 8 * k)},${f1(top * 0.2)} ${f1(-flare - swing * 0.6)},${f1(hem)} L${f1(centre - open)},${f1(hem + 3 * k)} Q${f1(centre - open - 4 * k)},${f1(top * 0.4)} ${f1(-10 * k + centre)},${f1(top + 2 * k)} Z`;
  const right = `M${f1(10 * k + centre)},${f1(top + 2 * k)} L${f1(shoulder)},${f1(top + 10 * k)} Q${f1(shoulder + 8 * k)},${f1(top * 0.2)} ${f1(flare - swing * 0.6)},${f1(hem)} L${f1(centre + open)},${f1(hem + 3 * k)} Q${f1(centre + open + 4 * k)},${f1(top * 0.4)} ${f1(10 * k + centre)},${f1(top + 2 * k)} Z`;
  const breath = 1 + 0.012 * d.breath;
  return (
    <g transform={`translate(${pt(pelvis)}) rotate(${f1(turn)}) scale(1 ${breath.toFixed(4)})`}>
      {/* His fluffy tummy, showing between the coat's fronts. */}
      <ellipse cx={centre} cy={top * 0.35} rx={30 * k} ry={58 * k} fill={PALETTE.furLight} stroke={PALETTE.furDark} strokeWidth={1.4} />
      <path d={left} fill={PALETTE.coat} stroke={PALETTE.coatLine} strokeWidth={2} strokeLinejoin="round" />
      <path d={right} fill={PALETTE.coat} stroke={PALETTE.coatLine} strokeWidth={2} strokeLinejoin="round" />
      {/* A pocket, and the shade of the coat's fold. */}
      <path d={`M${f1(18 * k + centre)},${f1(-6 * k)} l${f1(22 * k)},0 l0,${f1(16 * k)} l${f1(-22 * k)},0 Z`} fill="none" stroke={PALETTE.coatLine} strokeWidth={1.6} />
      <path d={`M${f1(-shoulder + 6 * k)},${f1(top + 16 * k)} Q${f1(-shoulder)},${f1(0)} ${f1(-flare + 10 * k - swing * 0.5)},${f1(hem - 4 * k)}`} fill="none" stroke={PALETTE.coatShade} strokeWidth={4 * k} strokeLinecap="round" />
      {/* The necklace of plastic toy links, in the channel's colours. */}
      {Array.from({length: 7}, (_, i) => {
        const t = (i - 3) / 3;
        const x = centre + t * 24 * k;
        const y = top + 12 * k + (1 - t * t) * 9 * k;
        return <rect key={`link-${i}`} x={x - 5 * k} y={y - 4 * k} width={10 * k} height={8 * k} rx={3.5 * k} fill="none" stroke={PALETTE.links[i % 4]} strokeWidth={3.2 * k} />;
      })}
    </g>
  );
};

/** The brows of a face: lifted, knitted, worried inner ends; the expressions move them, never the lids. */
function brows(state: CastState): {lift: number; inner: number; tilt: number} {
  const e = state.doctor.face.expression;
  const accent = state.doctor.face.accent;
  const lift = 0.85 * w(e, 'curious') + 1.3 * w(e, 'surprised') + 0.3 * w(e, 'worried') + 0.5 * w(e, 'happy') + 0.35 * w(e, 'proud') + 0.85 * w(e, 'joy') - 0.15 * w(e, 'cool') + 1.1 * accent.brow;
  const inner = 0.9 * w(e, 'worried') + 0.15 * w(e, 'curious') - 0.4 * w(e, 'cool') - 0.6 * accent.knit;
  // A curious face lifts one brow more than the other.
  const tilt = 0.6 * w(e, 'curious');
  return {lift, inner, tilt};
}

/** Where the mouth's top lip sits, under the nose. */
const mouthCentre = (faceAt: Point, k: number): Point => ({x: faceAt.x, y: faceAt.y + 14 * k});

const Mouth: React.FC<{at: Point; k: number; state: CastState}> = ({at, k, state}) => {
  const {shape} = state.doctor.face.mouth;
  const e = state.doctor.face.expression;
  const smile = clamp(w(e, 'happy') + w(e, 'proud') + w(e, 'joy') + 0.25 * w(e, 'curious') - 0.8 * w(e, 'worried'), -0.8, 1.2);
  const opening = mouthOpening(state.doctor.face.mouth, k);
  if (opening === null) {
    if (shape === 'smile') {
      return <path d={`M${f1(at.x - 12 * k)},${f1(at.y - 2 * k)} Q${f1(at.x)},${f1(at.y + 9 * k)} ${f1(at.x + 12 * k)},${f1(at.y - 2 * k)}`} fill="none" stroke={PALETTE.mouth} strokeWidth={f1(3 * k)} strokeLinecap="round" />;
    }
    const curve = 5 * k * smile;
    return <path d={`M${f1(at.x - 10 * k)},${f1(at.y)} Q${f1(at.x)},${f1(at.y + curve)} ${f1(at.x + 10 * k)},${f1(at.y)}`} fill="none" stroke={PALETTE.mouth} strokeWidth={f1(2.8 * k)} strokeLinecap="round" />;
  }
  // The jaw drops: the opening hangs from the top lip, a little above it and mostly below.
  const {w: width, h: height} = opening;
  const cy = at.y + 0.2 * height;
  return (
    <g>
      <ellipse cx={f1(at.x)} cy={f1(cy)} rx={f1(width / 2)} ry={f1(height / 2)} fill={PALETTE.mouth} />
      {height > 9 * k ? <ellipse cx={f1(at.x)} cy={f1(cy + height * 0.24)} rx={f1(width * 0.3)} ry={f1(height * 0.2)} fill={PALETTE.tongue} /> : null}
    </g>
  );
};

/**
 * How large the open mouth is drawn, in px, for its shape and opening at scale `k`, or null when it is drawn closed.
 * At the size the engine draws him an opening of 0.3 shows about 10 px and one of 0.5 at least 18 px.
 */
export function mouthOpening(mouth: {shape: string; open: number}, k: number): {w: number; h: number} | null {
  if (mouth.shape === 'closed' || mouth.shape === 'smile' || mouth.open < 0.08) return null;
  const open = mouth.open;
  const size: Record<string, [number, number]> = {half: [22, 4 + 30 * open], open: [26, 5 + 34 * open], oo: [15, 6 + 26 * open], ee: [30, 4 + 28 * open]};
  const [width, height] = size[mouth.shape] ?? size.half!;
  return {w: width * k, h: height * k};
}

/** An eye: dark and round with a catchlight, looking where it is told; the lid comes down only in a blink. */
const Eye: React.FC<{at: Point; k: number; look: Point; blink: number}> = ({at, k, look, blink}) => {
  const r = 10 * k;
  const pupil = {x: at.x + look.x * 3.4 * k, y: at.y + look.y * 2.6 * k};
  const lid = clamp(blink, 0, 1);
  const edge = at.y - r + 2 * r * lid;
  const half = Math.sqrt(Math.max(0, r * r - (edge - at.y) * (edge - at.y)));
  return (
    <g>
      <circle cx={at.x} cy={at.y} r={r} fill={PALETTE.iris} />
      <circle cx={pupil.x} cy={pupil.y} r={5.9 * k} fill={PALETTE.pupil} />
      <circle cx={pupil.x + 3 * k} cy={pupil.y - 3.4 * k} r={2.6 * k} fill={PALETTE.shine} />
      {lid > 0.02 ? (
        lid >= 0.98 ? (
          <circle cx={at.x} cy={at.y} r={r + 0.6} fill={PALETTE.face} />
        ) : (
          <path d={`M${f1(at.x - half)},${f1(edge)} A${f1(r)} ${f1(r)} 0 ${lid > 0.5 ? 1 : 0} 1 ${f1(at.x + half)},${f1(edge)} Z`} fill={PALETTE.face} />
        )
      ) : null}
      {lid > 0.02 ? <path d={`M${f1(at.x - Math.max(half, 2))},${f1(edge)} L${f1(at.x + Math.max(half, 2))},${f1(edge)}`} stroke={PALETTE.line} strokeWidth={1.6 * k} strokeLinecap="round" /> : null}
    </g>
  );
};

const Head: React.FC<{pose: DoctorPose; state: CastState}> = ({pose, state}) => {
  const k = pose.scale;
  const d = state.doctor;
  const {head} = pose;
  const r = LOOK.head.r * k;
  const turn = clamp(d.head.turn + d.facing, -0.75, 0.75);
  const nod = d.head.nod;
  // The face sits low in the head and moves with its turn and nod; the far ear shrinks as he turns.
  const faceAt = {x: head.x + turn * 16 * k, y: head.y + 11 * k + nod * 0.5 * k};
  const ears = {L: 1 - Math.max(0, turn) * 0.5, R: 1 + Math.min(0, turn) * 0.5};
  const brow = brows(state);
  const eyeY = faceAt.y - 9 * k;
  const eyes = {L: {x: faceAt.x - 16 * k + turn * 3 * k, y: eyeY}, R: {x: faceAt.x + 16 * k + turn * 3 * k, y: eyeY}};
  const look = d.face.eyes;
  const blink = d.face.blink;
  const browAt = (side: 'L' | 'R'): string => {
    const eye = eyes[side];
    const out = side === 'R' ? 1 : -1;
    const lift = (brow.lift + (side === 'R' ? brow.tilt : 0)) * 7.5 * k;
    const y = eye.y - 17 * k - lift;
    const innerY = y - brow.inner * 6 * k;
    const outerY = y + brow.inner * 3 * k;
    return `M${f1(eye.x - out * 2 * k)},${f1(innerY)} Q${f1(eye.x + out * 5 * k)},${f1(Math.min(innerY, outerY) - 3 * k)} ${f1(eye.x + out * 10 * k)},${f1(outerY)}`;
  };
  const happy = w(d.face.expression, 'happy') + w(d.face.expression, 'joy') + w(d.face.expression, 'proud');
  // The unruly tuft on his crown, which trails as he moves: it tops out at his full height.
  const tuftBase = head.y - r + 5 * k;
  const tuftTop = head.y + (LOOK.crown - LOOK.head.y) * k;
  const tuft = (dx: number, lean: number): string => `M${f1(head.x + (dx - 6) * k)},${f1(tuftBase)} Q${f1(head.x + (dx + lean) * k + d.follow.tufts * 5 * k)},${f1(tuftTop)} ${f1(head.x + (dx + 6) * k)},${f1(tuftBase)}`;
  return (
    <g transform={`rotate(${f1(d.head.tilt)} ${pt({x: head.x, y: head.y + r * 0.6})})`}>
      {(['L', 'R'] as const).map((side) => {
        const out = side === 'R' ? 1 : -1;
        const at = {x: head.x + out * (r - 2 * k) + turn * 6 * k, y: head.y + 6 * k};
        return (
          <g key={`ear-${side}`}>
            <ellipse cx={at.x} cy={at.y} rx={14 * k * ears[side]} ry={16 * k} fill={PALETTE.ear} stroke={PALETTE.line} strokeWidth={1.6} />
            <ellipse cx={at.x + out * 2 * k} cy={at.y + 1 * k} rx={7.5 * k * ears[side]} ry={9.5 * k} fill={PALETTE.earInner} />
          </g>
        );
      })}
      <path d={`${tuft(-12, -4)} ${tuft(0, 1)} ${tuft(11, 5)}`} fill={PALETTE.fur} stroke={PALETTE.line} strokeWidth={1.8} strokeLinejoin="round" />
      {/* The fur round his face. */}
      <circle cx={head.x} cy={head.y} r={r} fill={PALETTE.fur} stroke={PALETTE.line} strokeWidth={2} />
      <ellipse cx={faceAt.x} cy={faceAt.y} rx={44 * k} ry={41 * k} fill={PALETTE.face} stroke={PALETTE.faceDeep} strokeWidth={1.4} />
      {happy > 0.4 ? (
        <g opacity={clamp((happy - 0.4) * 1.2, 0, 0.55)}>
          <ellipse cx={faceAt.x - 25 * k} cy={faceAt.y + 9 * k} rx={6.5 * k} ry={4.2 * k} fill={PALETTE.blush} />
          <ellipse cx={faceAt.x + 25 * k} cy={faceAt.y + 9 * k} rx={6.5 * k} ry={4.2 * k} fill={PALETTE.blush} />
        </g>
      ) : null}
      <Eye at={eyes.L} k={k} look={look} blink={blink} />
      <Eye at={eyes.R} k={k} look={look} blink={blink} />
      <path d={browAt('L')} fill="none" stroke={PALETTE.furDark} strokeWidth={f1(6 * k)} strokeLinecap="round" />
      <path d={browAt('R')} fill="none" stroke={PALETTE.furDark} strokeWidth={f1(6 * k)} strokeLinecap="round" />
      <circle cx={f1(faceAt.x - 3 * k)} cy={f1(faceAt.y + 3 * k)} r={f1(1.6 * k)} fill={PALETTE.line} />
      <circle cx={f1(faceAt.x + 3 * k)} cy={f1(faceAt.y + 3 * k)} r={f1(1.6 * k)} fill={PALETTE.line} />
      <Mouth at={mouthCentre(faceAt, k)} k={k} state={state} />
    </g>
  );
};

// ------------------------------------------------------------------------------------------------ the plush

const PlushArm: React.FC<{arm: PlushArmPose; k: number}> = ({arm, k}) => (
  <g>
    <path d={`M${pt(arm.shoulder)} Q${pt(arm.elbow)} ${pt(arm.mitt)}`} fill="none" stroke={PALETTE.plushLine} strokeWidth={30 * k} strokeLinecap="round" />
    <path d={`M${pt(arm.shoulder)} Q${pt(arm.elbow)} ${pt(arm.mitt)}`} fill="none" stroke={PALETTE.plush} strokeWidth={26 * k} strokeLinecap="round" />
    <path d={`M${pt(arm.shoulder)} Q${pt(arm.elbow)} ${pt(arm.mitt)}`} fill="none" stroke={PALETTE.plushTip} strokeWidth={6 * k} strokeLinecap="round" strokeDasharray={`${f1(3 * k)} ${f1(9 * k)}`} />
    <ellipse cx={arm.mitt.x} cy={arm.mitt.y} rx={16 * k} ry={13 * k} fill={PALETTE.plushMitt} stroke={PALETTE.plushLine} strokeWidth={1.8} />
  </g>
);

const PlushBody: React.FC<{pose: PlushPose; state: CastState}> = ({pose, state}) => {
  const k = pose.scale;
  const p = state.plush;
  const {body, seat} = pose;
  const bw = (LOOK.plush.body.w / 2) * k;
  const bh = (LOOK.plush.body.h / 2) * k;
  const squash = 1 - p.squash;
  return (
    <g transform={`translate(${pt(seat)}) scale(${(1 / squash).toFixed(4)} ${squash.toFixed(4)}) translate(${f1(-seat.x)} ${f1(-seat.y)})`}>
      {/* Its legs, splayed forward, soles up. */}
      {(['L', 'R'] as const).map((side) => {
        const out = side === 'R' ? 1 : -1;
        const swing = p.legs[side].swing;
        const legs = LOOK.plush.legs;
        const at = {x: seat.x + out * legs.x * k, y: seat.y + legs.y * k};
        return (
          <g key={`leg-${side}`} transform={`rotate(${f1(out * 10 + swing)} ${pt({x: seat.x + out * 40 * k, y: seat.y + legs.y * k})})`}>
            <ellipse cx={at.x} cy={at.y} rx={legs.rx * k} ry={legs.ry * k} fill={PALETTE.plush} stroke={PALETTE.plushLine} strokeWidth={2} />
            <ellipse cx={at.x + out * 30 * k} cy={at.y - 2 * k} rx={13 * k} ry={16 * k} fill={PALETTE.plushMitt} stroke={PALETTE.plushLine} strokeWidth={1.6} />
          </g>
        );
      })}
      <ellipse cx={body.x} cy={body.y} rx={bw} ry={bh} fill={PALETTE.plush} stroke={PALETTE.plushLine} strokeWidth={2.4} />
      <ellipse cx={body.x} cy={body.y + 10 * k} rx={bw * 0.58} ry={bh * 0.66} fill={PALETTE.plushTip} opacity={0.55} />
      {/* Shaggy tips along its sides. */}
      {Array.from({length: 9}, (_, i) => {
        const a = Math.PI * (0.15 + (0.7 * i) / 8);
        const side = i % 2 === 0 ? 1 : -1;
        const at = {x: body.x + side * Math.sin(a) * bw * 0.98, y: body.y - Math.cos(a) * bh * 0.95};
        return <path key={`tuft-${i}`} d={`M${pt(at)} l${f1(side * 7 * k)},${f1(3 * k)}`} stroke={PALETTE.plushDark} strokeWidth={2.4} strokeLinecap="round" />;
      })}
    </g>
  );
};

const PlushHead: React.FC<{pose: PlushPose; state: CastState}> = ({pose, state}) => {
  const k = pose.scale;
  const p = state.plush;
  const {head} = pose;
  const r = LOOK.plush.head.r * k;
  const turn = clamp(p.head.turn + 0.3 * p.facing, -0.6, 0.6);
  const face = {x: head.x + turn * 20 * k, y: head.y + 12 * k};
  const look = p.face.look;
  const mouthAt = {x: face.x, y: face.y + 24 * k};
  return (
    <g transform={`rotate(${f1(p.head.tilt)} ${pt({x: head.x, y: head.y + r * 0.7})})`}>
      <circle cx={head.x} cy={head.y} r={r} fill={PALETTE.plush} stroke={PALETTE.plushLine} strokeWidth={2.4} />
      {/* A shaggy fringe on top, tilted by its cap of fur. */}
      <path
        d={`M${f1(head.x - 26 * k)},${f1(head.y - r + 10 * k)} q${f1(8 * k)},${f1(-18 * k)} ${f1(18 * k)},${f1(-2 * k)} q${f1(8 * k + p.follow.cap)},${f1(-16 * k)} ${f1(17 * k)},${f1(0)} q${f1(9 * k)},${f1(-13 * k)} ${f1(17 * k)},${f1(4 * k)}`}
        fill={PALETTE.plush}
        stroke={PALETTE.plushLine}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <ellipse cx={face.x} cy={face.y} rx={50 * k} ry={44 * k} fill={PALETTE.plushFace} stroke={PALETTE.plushLine} strokeWidth={1.6} />
      <ellipse cx={face.x} cy={face.y + 21 * k} rx={33 * k} ry={20 * k} fill={PALETTE.plushMuzzle} />
      {/* Embroidered eyes, wide-set, always open. */}
      {(['L', 'R'] as const).map((side) => {
        const out = side === 'R' ? 1 : -1;
        const at = {x: face.x + out * 24 * k + look.x * 3 * k, y: face.y - 10 * k + look.y * 2.5 * k};
        return (
          <g key={`eye-${side}`}>
            <circle cx={at.x} cy={at.y} r={7 * k} fill={PALETTE.stitch} />
            <circle cx={at.x + 2.2 * k} cy={at.y - 2.4 * k} r={2 * k} fill={PALETTE.shine} />
          </g>
        );
      })}
      <ellipse cx={face.x} cy={face.y + 12 * k} rx={7 * k} ry={4.5 * k} fill={PALETTE.stitch} />
      {p.face.mouth === 'o' ? (
        <ellipse cx={mouthAt.x} cy={mouthAt.y + 2 * k} rx={5 * k} ry={6 * k} fill="none" stroke={PALETTE.stitch} strokeWidth={2.4 * k} />
      ) : (
        <path
          d={p.face.mouth === 'glad' ? `M${f1(mouthAt.x - 15 * k)},${f1(mouthAt.y - 2 * k)} Q${f1(mouthAt.x)},${f1(mouthAt.y + 13 * k)} ${f1(mouthAt.x + 15 * k)},${f1(mouthAt.y - 2 * k)}` : `M${f1(mouthAt.x - 10 * k)},${f1(mouthAt.y)} Q${f1(mouthAt.x)},${f1(mouthAt.y + 7 * k)} ${f1(mouthAt.x + 10 * k)},${f1(mouthAt.y)}`}
          fill="none"
          stroke={PALETTE.stitch}
          strokeWidth={2.6 * k}
          strokeLinecap="round"
        />
      )}
    </g>
  );
};

// ------------------------------------------------------------------------------------------------ the pair

/** Both figures, in frame coordinates, in the order the state asks for. */
export const PlaceholderCast: React.FC<{state: CastState}> = ({state}) => {
  const doctor = poseDoctor(state);
  const plush = posePlush(state);
  const k = doctor.scale;
  const q = plush.scale;
  const hug = state.order === 'hug';
  const nearPlushArm = <PlushArm arm={plush.arms.R} k={q} />;
  return (
    <g>
      {/* Their shadows on the floor, in the template's shadow colour. */}
      <ellipse cx={plush.seat.x} cy={state.floor + SHADOW.drop} rx={SHADOW.plush * q} ry={SHADOW.depth} fill={shadowColor(0.22)} />
      <ellipse cx={doctor.pelvis.x} cy={state.floor + SHADOW.drop} rx={SHADOW.doctor * k} ry={SHADOW.depth} fill={shadowColor(0.22)} />
      {/* The plush: its far arm behind it, then its body and head. */}
      <PlushArm arm={plush.arms.L} k={q} />
      <PlushBody pose={plush} state={state} />
      <PlushHead pose={plush} state={state} />
      {/* In the hug its near arm goes round his back: drawn behind him. */}
      {hug ? nearPlushArm : null}
      {/* The doctor: legs, then his coat, then his head. */}
      <Leg leg={doctor.legs.L} k={k} />
      <Leg leg={doctor.legs.R} k={k} />
      <Body pose={doctor} state={state} />
      {/* An arm raised high beside his head passes behind it: it never crosses his face. */}
      {(['L', 'R'] as const).map((side) => (state.doctor.arms[side].z === 'back' ? <Arm key={`back-${side}`} arm={doctor.arms[side]} k={k} side={side} aim={state.doctor.arms[side].aim} hand={false} /> : null))}
      <Head pose={doctor} state={state} />
      {/* Its hand, clear of his head, in front of it. */}
      {(['L', 'R'] as const).map((side) => (state.doctor.arms[side].z === 'back' ? <Hand key={`hand-${side}`} arm={doctor.arms[side]} k={k} side={side} aim={state.doctor.arms[side].aim} /> : null))}
      {/* A held plush arm sits between his body and his near arm. */}
      {hug ? null : nearPlushArm}
      {(['L', 'R'] as const).map((side) => (state.doctor.arms[side].z === 'back' ? null : <Arm key={`front-${side}`} arm={doctor.arms[side]} k={k} side={side} aim={state.doctor.arms[side].aim} />))}
      {/* In the hug only the plush's mitt shows, at his far side. */}
      {hug ? <ellipse cx={plush.arms.R.mitt.x} cy={plush.arms.R.mitt.y} rx={16 * q} ry={13 * q} fill={PALETTE.plushMitt} stroke={PALETTE.plushLine} strokeWidth={1.8} /> : null}
    </g>
  );
};
