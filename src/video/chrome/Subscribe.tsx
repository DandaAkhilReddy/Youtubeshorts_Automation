/**
 * The subscribe animation, as every design shares it: where it goes, what happens when, and where each of its parts
 * is. A design only draws the parts (`Subscribe` in src/video/design/types.ts); it never moves, resizes or retimes
 * them, so what tests/scenes/subscribe.test.ts checks is what every design draws. Every design draws it in a
 * layer that is exactly its box and clips to it (`SubscribeFrame`), so nothing can reach past the box.
 *
 * The story, in frames from the start of its window: the button is drawn in, with a bell at its left and a hand
 * waiting at its right; the hand reaches in and presses the button with its finger, the button fills with the
 * video's leading colour and its "Subscribe" turns into "Subscribed", the hand draws back to where it waited, the
 * bell rings, and the whole thing fades out before its window ends. The bell, the button and the hand are there
 * for as long as the animation is, and together they are centred in its box, so no side of it is ever empty.
 * Two sizes: "small" sits in the strip under the stage for a few seconds mid-video, "full" sits over the middle
 * of the stage at the end. Pure functions of their arguments.
 */
import React from 'react';
import {clamp01, easeIn, easeInOut, easeOut, ramp} from '../kit/anim';
import type {Box, Point} from '../kit/geometry';
import {fitFontSize, type FontName} from '../kit/text';
import {calloutCentre, theme, type Rect} from '../theme';
import type {SubscribeProps, SubscribeSize} from '../design/types';
import {SUBSCRIBE_TAP, type SubscribeWindow} from '../../core/resolve';
import {COVER_FRAMES} from '../scenes/transition';

/** How long each size is usually shown, in frames at 30 fps: about 3 s in the strip, the last 5 s at the end. */
export const SUBSCRIBE_FRAMES: Record<SubscribeSize, number> = {small: 90, full: 150};
/** The shortest window the animation can play in: in, a press, the label turning and out. */
export const SUBSCRIBE_LEAST = 36;

/** What the button says before and after the tap. */
export const SUBSCRIBE_TEXT = {before: 'Subscribe', after: 'Subscribed'} as const;

/** The small one is as tall as the strip leaves a note (120 px), a little less; the full one is a card over the stage. */
const SMALL = {w: 600, h: 112};
const FULL = {w: 856, h: 290};

/**
 * Where a subscribe animation of `size` may draw, in px of the frame, for a video drawing its diagram on `stage`. A
 * full card told to keep `below` a line (a case note above it) sits lower, as far as the stage lets it.
 */
export function subscribeBox(size: SubscribeSize, stage: Rect, below?: number): Box {
  if (size === 'small') {
    const centre = calloutCentre(stage);
    return {cx: centre.x, cy: centre.y, w: Math.min(SMALL.w, stage.width - 24), h: SMALL.h};
  }
  const middle = stage.y + stage.height / 2;
  const cy = below === undefined ? middle : Math.max(middle, Math.min(stage.y + stage.height - FULL.h / 2 - 4, below + FULL.h / 2));
  return {cx: stage.x + stage.width / 2, cy, w: Math.min(FULL.w, stage.width - 24), h: FULL.h};
}

/**
 * The subscribe windows of a video as they are drawn. A small one sits in the strip under the stage, and the strip
 * is not always free: the hook line has it as the video opens and the end card once the narration is over. So a
 * small window is kept to the frames the strip is free for it, from `strip.from` up to `strip.to`: one that would
 * start under the hook starts when the hook has gone, one that would run into the end card ends before it, and
 * one left with too little time to play in (`SUBSCRIBE_LEAST`) is not drawn at all. A full one is over the stage,
 * and is drawn as it is.
 */
export function subscribeWindows(windows: readonly SubscribeWindow[], strip: {from: number; to: number}): SubscribeWindow[] {
  return windows.flatMap((window) => {
    if (window.size !== 'small') return [window];
    const from = Math.max(window.from, strip.from);
    const to = Math.min(window.from + window.durationInFrames, strip.to);
    if (from === window.from && to === window.from + window.durationInFrames) return [window];
    // A press on a word stays on it as far as the window kept allows.
    const tap = window.tap === undefined ? {} : {tap: Math.max(SUBSCRIBE_TAP.lead, Math.min(window.tap - (from - window.from), to - from - SUBSCRIBE_TAP.least))};
    return to - from >= SUBSCRIBE_LEAST ? [{...window, from, durationInFrames: to - from, ...tap}] : [];
  });
}

export type SubscribeState = {
  /** 0 before and after, 1 while it is fully there. */
  shown: number;
  /** How much of the button's outline is drawn. */
  outline: number;
  /** How strongly the hand shows: it comes onto the board with the button and stays until the animation goes. */
  hand: number;
  /** How far the finger has come in (1: its tip is on the button) and how far it has drawn back again. */
  approach: number;
  retreat: number;
  /** How far the button is pushed in: 0 to 1 and back. */
  press: number;
  /** How far the button has filled with colour. */
  filled: number;
  /** How far "Subscribe" has turned into "Subscribed". */
  turned: number;
  /** The bell's swing in degrees, and how strongly its ring lines show. */
  swing: number;
  ringing: number;
};

/** The frame of the window the finger presses the button on. */
export const tapFrame = (durationInFrames: number): number => Math.max(14, Math.min(Math.round(0.4 * durationInFrames), durationInFrames - 22));

/**
 * The longest the finger takes to come in to a press on a word: a press late in its window keeps the hand waiting
 * rather than creeping up to it. The default press comes soon enough to need no more.
 */
const APPROACH_MOST = 40;

/** Most the bell swings either way, in degrees. */
export const BELL_SWING = 16;

/**
 * Where everything is `frame` frames into a window `durationInFrames` long. Outside the window, nothing is shown.
 * One that holds (`hold`) does not fade out before its window ends: it is whole on its last frame. `at` is the frame
 * the button is pressed on when the window says (`SubscribeWindow.tap`); left out, `tapFrame`.
 */
export function subscribeState(frame: number, durationInFrames: number, hold = false, at?: number): SubscribeState {
  const none: SubscribeState = {shown: 0, outline: 0, hand: 0, approach: 0, retreat: 0, press: 0, filled: 0, turned: 0, swing: 0, ringing: 0};
  if (!(frame >= 0 && frame < durationInFrames) || durationInFrames < SUBSCRIBE_LEAST) return none;
  const tap = at ?? tapFrame(durationInFrames);
  const approach = at === undefined ? tap - 6 : Math.min(tap - 6, APPROACH_MOST);
  const fade = Math.min(8, Math.floor(durationInFrames / 6));
  // Gone by the last frame of the window, so that it never vanishes in one step.
  const shown = easeOut(ramp(frame, 0, COVER_FRAMES)) * (hold ? 1 : 1 - easeInOut(ramp(frame, durationInFrames - fade, fade - 1)));
  const ringFrom = tap + 6;
  const t = frame - ringFrom;
  const ringing = t < 0 ? 0 : clamp01(1 - t / 30);
  return {
    shown,
    outline: easeOut(ramp(frame, 0, Math.min(12, tap - 4))),
    hand: easeOut(ramp(frame, 0, Math.min(8, tap - 4))),
    approach: easeInOut(ramp(frame, tap - 3 - approach, approach)),
    retreat: easeIn(ramp(frame, tap + 8, 10)),
    press: clamp01(ramp(frame, tap - 3, 3) - ramp(frame, tap + 3, 4)),
    filled: easeOut(ramp(frame, tap, 6)),
    turned: easeOut(ramp(frame, tap + 1, 4)),
    swing: t < 0 ? 0 : BELL_SWING * Math.sin((t * 2 * Math.PI) / 9) * Math.exp(-t / 12) * (ringing > 0 ? 1 : 0),
    ringing,
  };
}

// The parts, in units of the button's height, before they are scaled into the box. The row is: the bell, a gap,
// the button, and the hand at the right of the button, tilted a little down to the right, as a hand reaching up to it.

/** The button: width, height, corner radius. */
const BUTTON = {w: 3.6, h: 1, radius: 0.5};
/** The bell sits this far left of the button's left edge, measured to its centre (right of its right edge, on the right). */
const BELL_LEFT = 0.95;
/**
 * Which end of the button the bell stands at: its left, as every design draws it with its own hand at the right; or,
 * for a button drawn without its hand (the cast presses it, src/video/cast), its right, so that the bell is at the
 * end away from the doctor when he stands at the button's left.
 */
export type BellSide = 'left' | 'right';
/** Where the bell's centre is, in units, the button's top left corner at (0, 0). */
const bellCentreOf = (bell: BellSide): Point => ({x: bell === 'left' ? -BELL_LEFT : BUTTON.w + BELL_LEFT, y: BUTTON.h / 2});
/** The finger's tip lands this far in from the button's right edge and this far below its middle. */
const TIP_IN = 0.42;
const TIP_DOWN = 0.14;
/**
 * The hand, for each size: how large it is drawn (`HAND_SHAPE` is in units of the button's height at 1), its tilt
 * in degrees below the horizontal, pointing from the fingertip back to the hand, and how far right of where it
 * taps it waits before it comes in and after it has drawn back. A hand as large as the button is tall reads as a
 * hand on a phone; in the strip, which is only a little taller than the button, it lies flatter to fit.
 */
export const HAND: Record<SubscribeSize, {scale: number; tilt: number; travel: number}> = {
  small: {scale: 1.35, tilt: 6, travel: 0.5},
  full: {scale: 1.55, tilt: 15, travel: 0.5},
};
/** How wide the strokes are. */
export const SUBSCRIBE_STROKE = 0.05;
/** How far a hand-drawn stroke may stray from its shape (its waver), as a share of the button's height. */
export const SUBSCRIBE_WAVER = 0.02;

/**
 * The bell's outline round its own centre, its pivot at the top of its knob: a dome with a flared lip, and the
 * clapper under the lip. Points of the outline, in units of the button's height.
 */
export const BELL_SHAPE = {
  pivot: {x: 0, y: -0.44},
  dome: [
    {x: -0.4, y: 0.24},
    {x: -0.3, y: 0.14},
    {x: -0.27, y: -0.1},
    {x: -0.18, y: -0.3},
    {x: 0, y: -0.37},
    {x: 0.18, y: -0.3},
    {x: 0.27, y: -0.1},
    {x: 0.3, y: 0.14},
    {x: 0.4, y: 0.24},
  ],
  clapper: {x: 0, y: 0.33, r: 0.08},
  knob: {x: 0, y: -0.4, r: 0.045},
  /** The ring lines: two short arcs either side of the bell, this far from its centre. */
  lines: 0.58,
} as const;

/**
 * The finger and the hand behind it, in the finger's own frame: x runs from the fingertip (0) back towards the
 * hand, y across it, the curled fingers on the +y side. Outlines as points, in units of the button's height.
 */
export const HAND_SHAPE = {
  finger: {from: 0, to: 0.9, half: 0.17},
  nail: {from: 0.05, to: 0.26, half: 0.1},
  creases: [0.5, 0.6],
  palm: {from: 0.78, to: 1.4, top: -0.2, bottom: 0.42, radius: 0.18},
  curls: [0.9, 1.08, 1.26],
} as const;

export type SubscribeParts = {
  /** Units: how many px the button's height is. */
  unit: number;
  /** How many px one unit of `HAND_SHAPE` is: the hand is drawn larger than the units of the other parts. */
  handUnit: number;
  button: {x: number; y: number; w: number; h: number; radius: number};
  bell: Point;
  /** Where the fingertip touches when it presses, and the direction from the tip back to the hand. */
  tip: Point;
  along: Point;
  across: Point;
  travel: number;
  stroke: number;
  waver: number;
  label: {size: number; family: string; weight: number; metrics: FontName};
};

const rotate = (p: Point, degrees: number, about: Point = {x: 0, y: 0}): Point => {
  const a = (degrees * Math.PI) / 180;
  const dx = p.x - about.x;
  const dy = p.y - about.y;
  return {x: about.x + dx * Math.cos(a) - dy * Math.sin(a), y: about.y + dx * Math.sin(a) + dy * Math.cos(a)};
};

/** A box round points, grown by `pad`. */
const around = (points: readonly Point[], pad: number): Box => {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x0 = Math.min(...xs) - pad;
  const x1 = Math.max(...xs) + pad;
  const y0 = Math.min(...ys) - pad;
  const y1 = Math.max(...ys) + pad;
  return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0};
};

/** The smallest box round `boxes`. */
export const union = (boxes: readonly Box[]): Box =>
  around(
    boxes.flatMap((b) => [
      {x: b.cx - b.w / 2, y: b.cy - b.h / 2},
      {x: b.cx + b.w / 2, y: b.cy + b.h / 2},
    ]),
    0,
  );

/** Points round the finger and the hand, in the finger's own frame (see `HAND_SHAPE`). */
function handOutline(): Point[] {
  const {finger, palm} = HAND_SHAPE;
  const tipArc = Array.from({length: 7}, (_, i) => {
    const a = Math.PI / 2 + (Math.PI * i) / 6;
    return {x: finger.half + finger.half * Math.cos(a), y: finger.half * Math.sin(a)};
  });
  return [
    ...tipArc,
    {x: finger.to, y: -finger.half},
    {x: palm.from, y: palm.top},
    {x: palm.to, y: palm.top},
    {x: palm.to, y: palm.bottom},
    {x: palm.from, y: palm.bottom},
    {x: finger.to, y: finger.half},
  ];
}

/** The ink of the bell at every swing it can take, round its centre at (0, 0), in units. */
function bellReach(): Point[] {
  const points: Point[] = [];
  const {dome, clapper, knob, pivot, lines} = BELL_SHAPE;
  for (let swing = -BELL_SWING; swing <= BELL_SWING; swing += 2) {
    for (const p of dome) points.push(rotate(p, swing, pivot));
    for (const c of [clapper, knob]) {
      const at = rotate(c, swing, pivot);
      points.push({x: at.x - c.r, y: at.y - c.r}, {x: at.x + c.r, y: at.y + c.r});
    }
  }
  // The ring lines stand still either side of it.
  for (const side of [-1, 1]) for (const a of [-40, 0, 40]) points.push(rotate({x: side * lines, y: 0}, a));
  return points;
}

/** Everything the parts can reach while an animation of `size` plays, in units, the button's top left corner at (0, 0). */
function reachInUnits(size: SubscribeSize, withHand = true, bellSide: BellSide = 'left'): Box {
  const stroke = SUBSCRIBE_STROKE / 2 + SUBSCRIBE_WAVER + 0.01;
  const button = around(
    [
      {x: 0, y: 0},
      {x: BUTTON.w, y: BUTTON.h},
    ],
    stroke,
  );
  const bellCentre = bellCentreOf(bellSide);
  const bell = around(
    bellReach().map((p) => ({x: p.x + bellCentre.x, y: p.y + bellCentre.y})),
    stroke,
  );
  const tip = {x: BUTTON.w - TIP_IN, y: BUTTON.h / 2 + TIP_DOWN};
  const {scale, tilt, travel} = HAND[size];
  const hand = handOutline().map((p) => rotate({x: p.x * scale, y: p.y * scale}, tilt));
  const finger = around(
    [0, travel].flatMap((shift) => hand.map((p) => ({x: p.x + tip.x + shift, y: p.y + tip.y}))),
    stroke,
  );
  return union(withHand ? [button, bell, finger] : [button, bell]);
}

/** The unit and the button's top left corner in `box`: the button's height is as large as lets everything fit with 4% to spare. */
function placeParts(box: Box, size: SubscribeSize, hand: boolean, bell: BellSide): {unit: number; x: number; y: number} {
  // The drawn hand waits at the button's right: a bell there would be under it.
  if (hand && bell === 'right') throw new Error('The bell stands at the right of the button only when the button is drawn without its hand.');
  const reach = reachInUnits(size, hand, bell);
  // The full one is drawn on a card with a loop round it: its parts keep further in.
  const inner = size === 'full' ? {w: box.w - 64, h: box.h - 64} : {w: box.w - 8, h: box.h - 8};
  const unit = 0.96 * Math.min(inner.w / reach.w, inner.h / reach.h);
  // The button's top left corner, so that the middle of all the parts can reach is the middle of the box: the bell,
  // the button and the hand are always there, so the box is filled evenly from side to side.
  return {unit, x: box.cx - unit * reach.cx, y: box.cy - unit * reach.cy};
}

/** Where the button is in `box`, in px of the frame, for a piece drawn with or without its own hand: no font needed. */
export function subscribeButton(box: Box, size: SubscribeSize, hand = true, bell: BellSide = 'left'): {x: number; y: number; w: number; h: number} {
  const {unit, x, y} = placeParts(box, size, hand, bell);
  return {x, y, w: BUTTON.w * unit, h: BUTTON.h * unit};
}

/** Where every part goes in `box` (px of the frame): the button's height is as large as lets everything fit with 4% to spare. */
export function subscribeParts(box: Box, size: SubscribeSize, labelFace: {family: string; weight: number; metrics: FontName}, hand = true, bell: BellSide = 'left'): SubscribeParts {
  const {unit, x, y} = placeParts(box, size, hand, bell);
  const bellAt = bellCentreOf(bell);
  const tilt = (HAND[size].tilt * Math.PI) / 180;
  // Both labels at one size, the largest at which the longer one leaves the button's round ends clear.
  const room = unit * (BUTTON.w - 0.75);
  const most = 0.46 * unit;
  const labelSize = Math.min(fitFontSize(SUBSCRIBE_TEXT.before, room, most, labelFace.metrics), fitFontSize(SUBSCRIBE_TEXT.after, room, most, labelFace.metrics));
  return {
    unit,
    handUnit: HAND[size].scale * unit,
    button: {x, y, w: BUTTON.w * unit, h: BUTTON.h * unit, radius: BUTTON.radius * unit},
    bell: {x: x + bellAt.x * unit, y: y + bellAt.y * unit},
    tip: {x: x + (BUTTON.w - TIP_IN) * unit, y: y + (BUTTON.h / 2 + TIP_DOWN) * unit},
    along: {x: Math.cos(tilt), y: Math.sin(tilt)},
    across: {x: -Math.sin(tilt), y: Math.cos(tilt)},
    travel: HAND[size].travel * unit,
    stroke: SUBSCRIBE_STROKE * unit,
    waver: SUBSCRIBE_WAVER * unit,
    label: {...labelFace, size: labelSize},
  };
}

/** The finger and hand at `state`, in px of the frame: the outline (see `HAND_SHAPE`) placed at the tip and pushed right by how far it is from the button. */
export function handAt(parts: SubscribeParts, state: SubscribeState): {offset: number; place: (p: Point) => Point} {
  const offset = parts.travel * (1 - state.approach + state.retreat);
  const place = (p: Point): Point => ({
    x: parts.tip.x + offset + (p.x * parts.along.x + p.y * parts.across.x) * parts.handUnit,
    y: parts.tip.y + (p.x * parts.along.y + p.y * parts.across.y) * parts.handUnit,
  });
  return {offset, place};
}

/**
 * Every box the ink of the animation reaches at `state`, in px of the frame: the button as it is pressed, the bell
 * as it swings, the finger where it is. The tests hold each of them inside the box the animation was handed.
 */
export function subscribeInk(parts: SubscribeParts, state: SubscribeState): Box[] {
  if (state.shown <= 0.001) return [];
  const pad = parts.stroke / 2 + parts.waver;
  const scale = 1 - 0.05 * state.press;
  const b = parts.button;
  const button: Box = {cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w * scale + 2 * pad, h: b.h * scale + 2 * pad};
  const {dome, clapper, knob, pivot, lines} = BELL_SHAPE;
  const bellPoints: Point[] = [];
  for (const p of dome) bellPoints.push(rotate(p, state.swing, pivot));
  for (const c of [clapper, knob]) {
    const at = rotate(c, state.swing, pivot);
    bellPoints.push({x: at.x - c.r, y: at.y - c.r}, {x: at.x + c.r, y: at.y + c.r});
  }
  if (state.ringing > 0.01) for (const side of [-1, 1]) for (const a of [-40, 0, 40]) bellPoints.push(rotate({x: side * lines, y: 0}, a));
  const bell = around(
    bellPoints.map((p) => ({x: parts.bell.x + p.x * parts.unit, y: parts.bell.y + p.y * parts.unit})),
    pad,
  );
  const ink = [button, bell];
  if (state.hand > 0.001) {
    const {place} = handAt(parts, state);
    ink.push(around(handOutline().map(place), pad));
  }
  return ink;
}

/** Points round the finger and hand in px of the frame, to draw. */
export const handPoints = (parts: SubscribeParts, state: SubscribeState): Point[] => handOutline().map(handAt(parts, state).place);

/** The layer a design draws the animation in: exactly its box, clipped to it, and as far in as the animation is shown. */
export const SubscribeFrame: React.FC<{box: Box; shown: number; children: React.ReactNode}> = ({box, shown, children}) => (
  <div
    data-subscribe=""
    style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, width: box.w, height: box.h, overflow: 'hidden', opacity: Number(shown.toFixed(4))}}
  >
    {children}
  </div>
);

/**
 * The first design's subscribe animation: plain. A pill-shaped button in the panel colour that fills with the
 * leading colour as it is tapped, its label turning from "Subscribe" to "Subscribed", a ring spreading from where it
 * was tapped, and no finger or bell. It keeps to the same box and the same timing as every design.
 */
export const PlainSubscribe: React.FC<SubscribeProps> = ({box, size, frame, durationInFrames, accent, hold, hand, bell, tap: at}) => {
  const state = subscribeState(frame, durationInFrames, hold, at);
  if (state.shown <= 0.001) return null;
  const face = {family: theme.fontLatin, weight: 800, metrics: 'heavy' as const};
  const parts = subscribeParts(box, size, face, hand !== false, bell);
  const b = parts.button;
  const scale = 1 - 0.05 * state.press;
  const tap = at ?? tapFrame(durationInFrames);
  const ripple = clamp01((frame - tap) / 12);
  const label = (text: string, color: string, opacity: number): React.ReactNode =>
    opacity > 0.001 ? (
      <div style={{position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: face.family, fontWeight: face.weight, fontSize: parts.label.size, color, opacity, whiteSpace: 'nowrap'}}>
        {text}
      </div>
    ) : null;
  return (
    <SubscribeFrame box={box} shown={state.shown}>
    <div style={{position: 'absolute', left: b.x - (box.cx - box.w / 2), top: b.y - (box.cy - box.h / 2), width: b.w, height: b.h, transform: `scale(${scale.toFixed(3)})`}}>
      <div style={{position: 'absolute', inset: 0, borderRadius: b.radius, background: theme.panel, border: `${parts.stroke.toFixed(1)}px solid ${accent}`}} />
      <div style={{position: 'absolute', inset: 0, borderRadius: b.radius, background: accent, opacity: state.filled}} />
      {ripple > 0 && ripple < 1 ? (
        <div style={{position: 'absolute', inset: 0, borderRadius: b.radius, boxShadow: `inset 0 0 0 ${(parts.stroke * 2).toFixed(1)}px ${theme.onColor}`, opacity: 0.5 * (1 - ripple)}} />
      ) : null}
      {label(SUBSCRIBE_TEXT.before, theme.text, 1 - state.turned)}
      {label(SUBSCRIBE_TEXT.after, theme.onColor, state.turned)}
    </div>
    </SubscribeFrame>
  );
};
