import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {unit} from '../../kit/seed';
import {mix} from '../../templates/surfaces';
import {theme} from '../../theme';
import type {CardShellProps} from '../types';
import {boilOf, drawn, handDash, handLoop, handPatch, hatch, type Stroke} from './hand';

/** Room around the box the SVG keeps, for the flicks of a changed value; everything else is drawn inside the box. */
const PAD = 26;

/**
 * The two passes of the marker round a box, and the room they have. Both run inside the box the layout measured,
 * which is the box the layout checks test against labels, arrowheads and the rest, and outside the room the box's
 * text is fitted in (13 px in from every side, see CARD): how far in each runs covers how far it can stray (its
 * bow, its jitter, how far it closes in, half its width), so its ink touches neither. The first pass is drawn near
 * the edge with sides that barely bow; the second, thinner, bows its sides inwards, so that the two lines part
 * along each side and meet in the corners, as a hand going twice round a box draws them. The corners are kept
 * tight, as a round corner set this far in would cut into the corner of a full-width line of text.
 */
export const FIRST_PASS = {inset: 4, overshoot: 36, drift: -1, lead: -0.3, bow: 0.6, outward: true, jitter: 0.8, round: 0.55} as const;
export const SECOND_PASS = {inset: 5.8, overshoot: 22, drift: -0.6, lead: -0.2, bow: -3, outward: true, jitter: 0.8, round: 0.65} as const;
/** How far into the box the outline's ink can reach along a side. A mark drawn inside the box stays clear of it. */
export const OUTLINE_BAND = 12;
/** The ring scribbled round a box that a message has just reached: over the outline, in the message's colour. */
export const HIT_RING = {inset: 5.5, overshoot: 70, drift: 0, bow: 1.4, outward: true, jitter: 1.1, round: 0.55} as const;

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
 * Every state is a mark a presenter would make with a marker: highlighted is a stronger wash, the second pass gone
 * over in the highlight's colour and, where the box has room under its text, a bold underline; hit by a message is
 * a ring scribbled over the outline; a changed value is three short strokes flicked off its corner; failed is a red
 * scribble across it; dimmed is fainter ink.
 */
export const SketchShell: React.FC<CardShellProps> = ({w, h, scale, color, glowColor, glow, pulse, changed, failed, dim, appear, seed, clip, text, children}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const size = Math.max(0.7, Math.min(1, scale));
  // Corners as round as the look's on a full-size card, tighter on a small one; never rounder (see FIRST_PASS).
  const radius = theme.card.radius * Math.min(1, Math.max(0.75, scale));
  const shown = clamp01(appear);
  const down = clamp01(failed);
  const ink = down > 0.01 ? tone(color, theme.fail, 0.85 * down) : color;
  const fade = 1 - 0.68 * clamp01(dim);
  const border = theme.card.border * size;

  // Each box is started near its top left corner, where it holds no text, the second pass somewhere across from the first.
  const start = unit(seed, 1) * 0.12 - 0.06;
  const first = handLoop(w, h, {...FIRST_PASS, radius: radius * FIRST_PASS.round, seed, boil, start});
  const second = handLoop(w, h, {...SECOND_PASS, radius: radius * SECOND_PASS.round, seed: seed + 7, boil, start: start + 0.42 + 0.16 * unit(seed, 2)});
  const firstDrawn = clamp01(shown / 0.62);
  const secondDrawn = clamp01((shown - 0.22) / 0.6);
  const washIn = clamp01((shown - 0.55) / 0.4);

  // A wash that is stronger while highlighted, and a little while a value has just changed; greyed out once the box is down.
  const most = theme.card.tint;
  const share = Math.min(most, WASH_REST + (most - WASH_REST) * clamp01(glow + 0.5 * changed));
  const wash = tone(tone(theme.panel, color, share), tone(theme.panel, theme.neutral, 0.08), 0.6 * down);
  // Laid on a little off the outline, the way a highlighter never quite follows a marker line.
  const shift = {x: (unit(seed, 3) < 0.5 ? -1 : 1) * (3 + 3 * unit(seed, 13)), y: (unit(seed, 4) < 0.5 ? -1 : 1) * (2 + 3 * unit(seed, 14))};
  const patch = handPatch(w, h, {inset: FIRST_PASS.inset + 3, radius: radius * FIRST_PASS.round, seed, boil, shift, jitter: 1.1});
  // A highlight goes over the second pass in its own colour, so its colour shows on every box, with room under the text or not.
  const lit = clamp01(glow);
  const secondInk = lit > 0.01 ? tone(ink, glowColor, lit) : ink;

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
        {strokeOf(second, secondDrawn, border * (0.5 + 0.4 * lit), secondInk, (0.8 + 0.2 * lit) * fade, 'second')}
        {glow > 0.01 ? <Underline w={w} h={h} below={text.bottom} seed={seed} boil={boil} share={glow} color={glowColor} width={border * 1.3} opacity={fade} /> : null}
        {pulse > 0.01 ? <Ring w={w} h={h} radius={radius} seed={seed} boil={boil} share={pulse} color={glowColor} width={border} /> : null}
        {changed > 0.01 ? <Flicks seed={seed} boil={boil} share={changed} color={color} width={border} /> : null}
      </svg>
      <div style={{position: 'absolute', inset: 0, clipPath: clip, opacity: 1 - 0.5 * clamp01(dim)}}>{children}</div>
    </div>
  );
};

/** How far below the column of text its letters can reach: the descenders of a handwritten label, about 0.13 of a label's size. */
const DESCENT = 6;
/** How much an underline rises from its left end to its right, how far its ends waver and how far it bends, in px. */
const RISE = 1;
const WAVER = 0.8;
const BEND = 1.6;

/** Where the underline of a box `h` tall whose text ends at `below` runs, or null when there is no room for it under the text. */
export function underlineAt(h: number, below: number, width: number): number | null {
  // Its ink reaches above its line by its rise, its waver, half its bend and half its width, and below it by its waver and half its width.
  const y = below + DESCENT + RISE + WAVER + BEND / 2 + width / 2;
  return y + WAVER + width / 2 <= h - OUTLINE_BAND ? y : null;
}

/**
 * The bold underline of a highlighted box, under its text. It is left out where the text leaves no room above the
 * outline, as in a box with a second line, rather than run through letters.
 */
const Underline: React.FC<{w: number; h: number; below: number; seed: number; boil: number; share: number; color: string; width: number; opacity: number}> = ({w, h, below, seed, boil, share, color, width, opacity}) => {
  const y = underlineAt(h, below, width);
  if (y === null) return null;
  const wobble = (unit(seed + 13 * (boil + 1), 6) * 2 - 1) * WAVER;
  const a = {x: w * (0.2 + 0.04 * unit(seed, 7)), y: y + wobble};
  const b = {x: w * (0.8 - 0.04 * unit(seed, 8)), y: y - RISE - wobble};
  const d = handDash(a, b, -BEND);
  const stroke = {d, length: Math.hypot(b.x - a.x, b.y - a.y) * 1.02};
  return <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" opacity={opacity * clamp01(share * 2)} {...drawn(stroke, clamp01(share * 1.3))} />;
};

/** The ring scribbled round a box that a message has just reached: drawn on quickly, gone as quickly. */
const Ring: React.FC<{w: number; h: number; radius: number; seed: number; boil: number; share: number; color: string; width: number}> = ({w, h, radius, seed, boil, share, color, width}) => {
  // A loop scribbled over the outline, inside the box. Not outside: arrowheads end 10 px from a box and the cards
  // of a sequence stand 14 px apart, and a ring out there would be drawn over them (more so while the card swells
  // with the hit).
  const ring = handLoop(w, h, {...HIT_RING, radius: radius * HIT_RING.round, seed: seed + 29, boil, start: 0.35 + 0.3 * unit(seed, 9)});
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
