import React from 'react';
import {useCurrentFrame} from 'remotion';
import {useOnPhoto} from '../../kit/surface';
import {clamp01, easeOut} from '../../kit/anim';
import type {Point} from '../../kit/geometry';
import {seedOf} from '../../kit/seed';
import {theme} from '../../theme';
import type {StepOrder} from '../../scenes/order';
import type {PacketProps} from '../types';
import {boilOf, handBlob, handRing} from './hand';

/**
 * The dashes behind a message: where each starts and ends, in radii behind its centre, and how far to the side of
 * its way it runs. They run beside the way, not on it, because the line under a message is traced over in the
 * message's own colour and would swallow them.
 */
const DASHES = [
  {from: 1.7, to: 3.3, side: 0.95, opacity: 0.9},
  {from: 2.2, to: 3.4, side: -0.95, opacity: 0.75},
  {from: 4.0, to: 4.8, side: 0.95, opacity: 0.45},
];

/**
 * Points along the way the message came, from its head backwards, with their distance from the head. The way
 * is only known as far back as `at` reaches, which is enough for a few short dashes.
 */
function trail(at: PacketProps['at']): Array<Point & {behind: number}> {
  const points: Array<Point & {behind: number}> = [];
  let behind = 0;
  let previous = at(0);
  points.push({...previous, behind});
  for (let i = 1; i <= 60; i++) {
    const p = at(i * 0.005);
    behind += Math.hypot(p.x - previous.x, p.y - previous.y);
    points.push({...p, behind});
    previous = p;
  }
  return points;
}

/** The point `distance` px behind the head, or null when the way is not that long. */
function backAlong(points: ReadonlyArray<Point & {behind: number}>, distance: number): Point | null {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (b.behind >= distance && b.behind > a.behind) {
      const t = (distance - a.behind) / (b.behind - a.behind);
      return {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t};
    }
  }
  return null;
}

/**
 * A message on the whiteboard: a dot pressed with a marker of its colour, a small ring scribbled round it and
 * three short dashes trailing beside its way, the speed lines that say which way it is going. No glow: on a
 * whiteboard, things are drawn, not lit.
 */
export const SketchPacket: React.FC<PacketProps> = ({at, r, color, medium, hop, lock, step}) => {
  const frame = useCurrentFrame();
  const onPhoto = useOnPhoto();
  const boil = boilOf(frame);
  const head = at(0);
  const seed = seedOf(color);
  const points = trail(at);
  // Which way it is going: from a little behind its head to its head (on its first frame, from where it set off).
  const behind = backAlong(points, 3);
  const from = behind ?? hop?.from ?? null;
  const length = from ? Math.hypot(head.x - from.x, head.y - from.y) : 0;
  const way = from && length > 0.01 ? {x: (head.x - from.x) / length, y: (head.y - from.y) / length} : {x: 0, y: 1};
  const dashes = DASHES.map((dash, index) => {
    const a = backAlong(points, r * dash.from);
    const b = backAlong(points, r * dash.to);
    if (!a || !b) return null;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (-(b.y - a.y) / length) * r * dash.side;
    const ny = ((b.x - a.x) / length) * r * dash.side;
    return (
      <path
        key={index}
        d={`M ${(a.x + nx).toFixed(1)} ${(a.y + ny).toFixed(1)} L ${(b.x + nx).toFixed(1)} ${(b.y + ny).toFixed(1)}`}
        stroke={color}
        strokeWidth={Math.max(2.5, r * 0.26)}
        strokeLinecap="round"
        opacity={dash.opacity}
      />
    );
  });
  // What it travels as: a padlock when it is locked; else a dot, ringed when it crosses a plain arrow.
  // In a look that fills its pictures a message the scene numbers carries its number on a badge instead of a dot.
  const fills = theme.fills;
  const badge = step && fills && !lock ? step : null;
  const body = lock ? (
    <LockHead head={head} r={r} color={color} seed={seed} boil={boil} />
  ) : badge ? (
    <StepBadge head={head} r={r} step={badge} />
  ) : (
    <path d={handBlob(head, r * (medium ? 0.6 : 0.82), seed, boil)} fill={color} />
  );
  if (medium === 'radio') {
    return (
      <>
        {hop ? <Ripple from={hop.from} way={way} elapsed={hop.elapsed} color={color} /> : null}
        <RadioArcs head={head} way={way} r={r} color={color} elapsed={hop?.elapsed ?? 0} />
        {body}
      </>
    );
  }
  if (medium === 'fiber') {
    return (
      <>
        <LightStreaks points={points} color={color} />
        {body}
      </>
    );
  }
  // Over a photo a dot is carried on a halo the size of its ring, so it reads on whatever it passes over.
  const halo = onPhoto && !lock && !badge ? <circle cx={head.x.toFixed(1)} cy={head.y.toFixed(1)} r={(r * 1.62).toFixed(2)} fill={theme.overlay.halo} opacity={theme.overlay.haloAlpha} /> : null;
  return (
    <>
      {dashes}
      {halo}
      {lock || badge ? null : <path d={handRing(head, r * 1.5, {seed, boil, turns: 1.15, open: 0.16}).d} fill="none" stroke={color} strokeWidth={Math.max(2, r * 0.18)} strokeLinecap="round" opacity={0.9} />}
      {body}
    </>
  );
};

/**
 * The numbered badge a message carries in a look that fills its pictures, as shares of the message's radius `r`: a
 * disc `radius` r round its head, ringed `ring` r wide in the look's outline, its number written `size` r tall (`two`
 * r for a number of two figures). All of it stays within `STEP_REACH` radii of the head, as everything of a message does,
 * and clear of the label riding beside it (`MESSAGE_LABEL_OFFSET`). As large as that allows: the number is read on a
 * phone, where a message's radius is a few pixels.
 */
export const STEP_BADGE = {radius: 1.8, ring: 0.16, size: 2.1, two: 1.55} as const;
export const STEP_REACH = STEP_BADGE.radius + STEP_BADGE.ring / 2;

/** The colours of a step badge: a message going on its way, or a reply coming back. Null in a look without fills. */
export function stepInk(step: StepOrder): {fill: string; number: string; ring: string} | null {
  const fills = theme.fills;
  if (!fills) return null;
  return step.reply ? {fill: fills.step.reply, number: fills.step.replyNumber, ring: fills.outline} : {fill: fills.step.fill, number: fills.step.number, ring: fills.outline};
}

const StepBadge: React.FC<{head: Point; r: number; step: StepOrder}> = ({head, r, step}) => {
  const ink = stepInk(step);
  if (!ink) return null;
  const text = String(step.n);
  const size = r * (text.length > 1 ? STEP_BADGE.two : STEP_BADGE.size);
  return (
    <>
      <circle cx={head.x.toFixed(1)} cy={head.y.toFixed(1)} r={(r * STEP_BADGE.radius).toFixed(2)} fill={ink.fill} stroke={ink.ring} strokeWidth={(r * STEP_BADGE.ring).toFixed(2)} />
      <text x={head.x.toFixed(1)} y={(head.y + size * 0.36).toFixed(1)} textAnchor="middle" fontFamily={theme.fontLatin} fontWeight={800} fontSize={size.toFixed(1)} fill={ink.number}>
        {text}
      </text>
    </>
  );
};

/** The arcs of a radio message round its head, as shares of its radius, each with how strong it is drawn. */
export const RADIO_ARCS = [
  {radius: 0.7, opacity: 1},
  {radius: 1.15, opacity: 0.7},
  {radius: 1.6, opacity: 0.45},
] as const;
/** How wide each arc of a radio message reaches, in degrees, how much its radius breathes and over how many frames. */
export const RADIO_SPREAD = 110;
export const RADIO_BREATH = {share: 0.08, frames: 10} as const;
/** The ripple a radio message leaves where it sets off: two arcs that grow from `from` to `to` px over `frames` and fade from `strength`. */
export const RIPPLE = {from: 10, to: 70, frames: 14, strength: 0.6, spread: 130, apart: 0.55} as const;

/** An arc of a circle round `c` from angle `a0` to `a1`, in radians, as SVG path data. */
const arcPath = (c: Point, radius: number, a0: number, a1: number): string => {
  const steps = 10;
  return Array.from({length: steps + 1}, (_, k) => {
    const a = a0 + ((a1 - a0) * k) / steps;
    return `${k === 0 ? 'M' : 'L'} ${(c.x + radius * Math.cos(a)).toFixed(1)} ${(c.y + radius * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
};

/** Three arcs round the head of a radio message, opening the way it goes and breathing a little: the waves it travels as. */
const RadioArcs: React.FC<{head: Point; way: Point; r: number; color: string; elapsed: number}> = ({head, way, r, color, elapsed}) => {
  const facing = Math.atan2(way.y, way.x);
  const half = (RADIO_SPREAD / 2) * (Math.PI / 180);
  const breath = 1 + RADIO_BREATH.share * Math.sin((elapsed / RADIO_BREATH.frames) * 2 * Math.PI);
  const width = Math.max(2.5, 0.24 * r);
  return (
    <>
      {RADIO_ARCS.map((arc, index) => (
        <path key={index} d={arcPath(head, arc.radius * r * breath, facing - half, facing + half)} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" opacity={arc.opacity} />
      ))}
    </>
  );
};

/** The ripple a radio message leaves at its sender as it sets off: two arcs that spread out the way it goes and fade. */
const Ripple: React.FC<{from: Point; way: Point; elapsed: number; color: string}> = ({from, way, elapsed, color}) => {
  if (elapsed < 0 || elapsed >= RIPPLE.frames) return null;
  const facing = Math.atan2(way.y, way.x);
  const half = (RIPPLE.spread / 2) * (Math.PI / 180);
  const grown = easeOut(clamp01(elapsed / RIPPLE.frames));
  const strength = RIPPLE.strength * (1 - clamp01(elapsed / RIPPLE.frames));
  return (
    <>
      {[1, RIPPLE.apart].map((share, index) => (
        <path key={index} d={arcPath(from, (RIPPLE.from + (RIPPLE.to - RIPPLE.from) * grown) * share, facing - half, facing + half)} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" opacity={Number(strength.toFixed(4))} />
      ))}
    </>
  );
};

/** The streaks of light a message runs down a fiber as: three, behind its head, each with a thin white core. */
export const LIGHT_STREAKS = [
  {from: 0, width: 6, opacity: 1},
  {from: 25, width: 5, opacity: 0.6},
  {from: 50, width: 4, opacity: 0.3},
] as const;
/** How long a streak of light is, in px. */
export const STREAK_LENGTH = 16;

const LightStreaks: React.FC<{points: ReadonlyArray<Point & {behind: number}>; color: string}> = ({points, color}) => (
  <>
    {LIGHT_STREAKS.map((streak, index) => {
      const run = points.filter((p) => p.behind >= streak.from && p.behind <= streak.from + STREAK_LENGTH);
      const start = backAlong(points, streak.from);
      const end = backAlong(points, streak.from + STREAK_LENGTH) ?? points[points.length - 1];
      if (!start || !end || Math.hypot(end.x - start.x, end.y - start.y) < 1) return null;
      const line = [start, ...run.filter((p) => p.behind > streak.from && p.behind < streak.from + STREAK_LENGTH), end];
      const d = line.map((p, k) => `${k === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      return (
        <g key={index} opacity={streak.opacity}>
          <path d={d} fill="none" stroke={color} strokeWidth={streak.width} strokeLinecap="round" strokeLinejoin="round" />
          <path d={d} fill="none" stroke={theme.panel} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    })}
  </>
);

/**
 * A padlock, the head of a locked message, as shares of its radius `r`: a body 2 r wide and 1.5 r tall round the head,
 * its corners rounded by a quarter of `r`, and a shackle above it. All of it stays within `LOCK_REACH` radii of the head.
 */
export const LOCK_HEAD = {body: {w: 2, h: 1.5, corner: 0.25}, shackle: {inner: 1.1, rise: 0.9, stroke: 0.28}, keyhole: 0.2} as const;
export const LOCK_REACH = 2;

const LockHead: React.FC<{head: Point; r: number; color: string; seed: number; boil: number}> = ({head, r, color}) => {
  const {body, shackle, keyhole} = LOCK_HEAD;
  const [w, h] = [body.w * r, body.h * r];
  const top = head.y - h / 2;
  const half = (shackle.inner * r) / 2 + (shackle.stroke * r) / 2;
  const rise = shackle.rise * r;
  // The shackle: up from the body, over in a half round, and down into it again.
  const bend = {x: head.x, y: top - rise + half};
  const arch = Array.from({length: 9}, (_, k) => {
    const a = Math.PI + (k / 8) * Math.PI;
    return `L ${(bend.x + half * Math.cos(a)).toFixed(1)} ${(bend.y + half * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
  const bar = `M ${(head.x - half).toFixed(1)} ${(top + 1).toFixed(1)} ${arch} L ${(head.x + half).toFixed(1)} ${(top + 1).toFixed(1)}`;
  return (
    <>
      <path d={bar} fill="none" stroke={color} strokeWidth={(shackle.stroke * r).toFixed(2)} strokeLinecap="round" />
      <rect x={(head.x - w / 2).toFixed(1)} y={top.toFixed(1)} width={w.toFixed(1)} height={h.toFixed(1)} rx={(body.corner * r).toFixed(2)} fill={color} />
      <circle cx={head.x.toFixed(1)} cy={(head.y - 0.05 * r).toFixed(1)} r={(keyhole * r).toFixed(2)} fill={theme.panel} />
    </>
  );
};
