import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {unit} from '../../kit/seed';
import {mix} from '../../templates/surfaces';
import {theme} from '../../theme';
import type {CardShellProps} from '../types';
import {boilOf, drawn, handDash, handLoop, handPatch, hatch, type Stroke} from './hand';

/** Room around the box the strokes may use: the overshoot of a loop, the ring scribbled round a box that was hit. */
const PAD = 26;

const HEX = /^#[0-9a-f]{6}$/i;
/** `mix` for colours that are six-digit hex, as every colour of a look is; anything else is left as it is. */
const tone = (a: string, b: string, t: number): string => (HEX.test(a) && HEX.test(b) ? mix(a, b, t) : a);

/** How much of the box's colour is in its wash at rest. The most, when highlighted, is the look's `card.tint`: the legibility test checks labels against it. */
export const WASH_REST = 0.11;

/**
 * The box of the whiteboard. Its outline is two passes of a marker in the box's colour, each a loop with bowed
 * sides and corners of its own that runs on past where it started; inside is a highlighter wash of the same
 * colour, laid on a little off the outline. The strokes boil (see hand.ts), so the board looks alive while
 * nothing happens. A box draws itself: the first pass strokes in, the second follows, then the wash.
 *
 * Every state is a mark a presenter would make with a marker: highlighted is a stronger wash and a bold
 * underline; hit by a message is a ring scribbled round the box; a changed value is three short strokes flicked
 * off its corner; failed is a red scribble across it; dimmed is fainter ink.
 */
export const SketchShell: React.FC<CardShellProps> = ({w, h, scale, color, glowColor, glow, pulse, changed, failed, dim, appear, seed, clip, children}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const size = Math.max(0.7, Math.min(1, scale));
  const radius = theme.card.radius * Math.max(0.75, scale);
  const shown = clamp01(appear);
  const down = clamp01(failed);
  const ink = down > 0.01 ? tone(color, theme.fail, 0.85 * down) : color;
  const fade = 1 - 0.68 * clamp01(dim);
  const border = theme.card.border * size;

  // Each box is started somewhere near its top left corner, the second pass somewhere across from the first.
  const start = unit(seed, 1) * 0.34 - 0.1;
  const first = handLoop(w, h, {inset: 0, radius, seed, boil, start, overshoot: 30, drift: 4, bow: 2.4, jitter: 1.1});
  const second = handLoop(w, h, {inset: 1.5, radius: radius * 1.15, seed: seed + 7, boil, start: start + 0.42 + 0.16 * unit(seed, 2), overshoot: 22, drift: -3, bow: 2.8, jitter: 1.3});
  const firstDrawn = clamp01(shown / 0.62);
  const secondDrawn = clamp01((shown - 0.22) / 0.6);
  const washIn = clamp01((shown - 0.55) / 0.4);

  // A wash that is stronger while highlighted, and a little while a value has just changed; greyed out once the box is down.
  const most = theme.card.tint;
  const share = Math.min(most, WASH_REST + (most - WASH_REST) * clamp01(glow + 0.5 * changed));
  const wash = tone(tone(theme.panel, color, share), tone(theme.panel, theme.neutral, 0.08), 0.6 * down);
  // Laid on a little off the outline, the way a highlighter never quite follows a marker line.
  const shift = {x: (unit(seed, 3) < 0.5 ? -1 : 1) * (3 + 3 * unit(seed, 13)), y: (unit(seed, 4) < 0.5 ? -1 : 1) * (2 + 3 * unit(seed, 14))};
  const patch = handPatch(w, h, {inset: 5, radius: radius * 0.9, seed, boil, shift, jitter: 1.1});

  const strokeOf = (stroke: Stroke, share: number, width: number, colour: string, opacity: number, key: string): React.ReactNode =>
    share > 0.002 ? (
      <path key={key} d={stroke.d} fill="none" stroke={colour} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" opacity={opacity} {...drawn(stroke, share)} />
    ) : null;

  return (
    <div style={{position: 'absolute', inset: 0}}>
      <svg width={w + 2 * PAD} height={h + 2 * PAD} viewBox={`${-PAD} ${-PAD} ${w + 2 * PAD} ${h + 2 * PAD}`} style={{position: 'absolute', left: -PAD, top: -PAD, overflow: 'visible'}}>
        {washIn > 0.002 ? <path d={patch} fill={wash} opacity={washIn * (1 - 0.45 * clamp01(dim))} /> : null}
        {down > 0.01 ? strokeOf(hatch(w, h, {seed, boil, spacing: 16, margin: 9}), clamp01(down * 1.25), 3.4, theme.fail, 0.6 * fade, 'hatch') : null}
        {strokeOf(first, firstDrawn, border, ink, fade, 'first')}
        {strokeOf(second, secondDrawn, border * 0.55, ink, 0.8 * fade, 'second')}
        {glow > 0.01 ? <Underline w={w} h={h} seed={seed} boil={boil} share={glow} color={glowColor} width={border * 1.45} opacity={fade} /> : null}
        {pulse > 0.01 ? <Ring w={w} h={h} radius={radius} seed={seed} boil={boil} share={pulse} color={glowColor} width={border} /> : null}
        {changed > 0.01 ? <Flicks seed={seed} boil={boil} share={changed} color={color} width={border} /> : null}
      </svg>
      <div style={{position: 'absolute', inset: 0, clipPath: clip, opacity: 1 - 0.5 * clamp01(dim)}}>{children}</div>
    </div>
  );
};

/** The bold underline of a highlighted box, along the bottom of its inside where the label ends. */
const Underline: React.FC<{w: number; h: number; seed: number; boil: number; share: number; color: string; width: number; opacity: number}> = ({w, h, seed, boil, share, color, width, opacity}) => {
  const y = h - 11 - unit(seed, 5) * 2;
  const wobble = (unit(seed + 13 * (boil + 1), 6) * 2 - 1) * 1.2;
  const a = {x: w * (0.2 + 0.04 * unit(seed, 7)), y: y + wobble};
  const b = {x: w * (0.8 - 0.04 * unit(seed, 8)), y: y - 1.5 - wobble};
  const d = handDash(a, b, -2.5 + wobble);
  const stroke = {d, length: Math.hypot(b.x - a.x, b.y - a.y) * 1.02};
  return <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" opacity={opacity * clamp01(share * 2)} {...drawn(stroke, clamp01(share * 1.3))} />;
};

/** The ring scribbled round a box that a message has just reached: drawn on quickly, gone as quickly. */
const Ring: React.FC<{w: number; h: number; radius: number; seed: number; boil: number; share: number; color: string; width: number}> = ({w, h, radius, seed, boil, share, color, width}) => {
  // A loop scribbled just inside the box, rounder than its outline. Not outside: arrowheads end 10 px from a box and
  // the cards of a sequence stand 14 px apart, and a ring out there would be drawn over them (more so while the card
  // swells with the hit).
  const ring = handLoop(w, h, {inset: 7, radius: Math.max(6, radius - 2), seed: seed + 29, boil, start: 0.35 + 0.3 * unit(seed, 9), overshoot: 70, drift: 0, bow: 2, outward: true, jitter: 1.1});
  return <path d={ring.d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" opacity={clamp01(share * 2.4)} {...drawn(ring, clamp01(share * 1.8))} />;
};

/**
 * Three short strokes flicked into the box from its top left corner: this box's value has just changed. They stay
 * inside the box, as everything a design draws does: the board just above a box is where the layout puts the rows
 * stored under the box above it, the title of its group and the label of an arrow, and the stage can end just to
 * its left. They start inside both marker loops of the rounded corner and stay clear of the icon and the label.
 */
const Flicks: React.FC<{seed: number; boil: number; share: number; color: string; width: number}> = ({seed, boil, share, color, width}) => {
  const reach = clamp01(share * 1.8);
  return (
    <g opacity={clamp01(share * 2.4)}>
      {[22, 45, 68].map((angle, index) => {
        const a = ((angle + (unit(seed + boil, 20 + index) * 2 - 1) * 4) * Math.PI) / 180;
        const near = 15;
        const far = near + (index === 1 ? 17 : 12) * reach;
        const from = {x: Math.cos(a) * near, y: Math.sin(a) * near};
        const to = {x: Math.cos(a) * far, y: Math.sin(a) * far};
        return <path key={index} d={handDash(from, to, 1.2)} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />;
      })}
    </g>
  );
};
