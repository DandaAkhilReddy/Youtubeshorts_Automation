/**
 * What a box of the whiteboard is drawn with besides its outline: how far in the two passes of the marker run and how
 * they are drawn, the clean board kept round the text, the wash, the bold underline of a highlight and the flicks of a
 * changed value. The plain box (Shell.tsx) and the symbols a box is drawn as (symbols/) are both drawn with these, so
 * they are kept in a module of their own that imports neither of them.
 */
import React from 'react';
import {clamp01} from '../../kit/anim';
import type {Box, Point} from '../../kit/geometry';
import {unit} from '../../kit/seed';
import {mix} from '../../templates/surfaces';
import {theme} from '../../theme';
import type {CardShellProps} from '../types';
import {ROOM_SLACK, WAVER_REACH, drawn, handDash, type Stroke} from './hand';

/** Room around the box the SVG of a shell keeps. Everything the shell draws is inside the box; this only spares a clip. */
export const PAD = 26;

/**
 * Clean board, in px, that the shell keeps between the ink of what it draws over the box (the outline, the ring of
 * a hit, the flicks of a changed value) and the ink of the icon and the text (the boxes NodeCard hands it as
 * `text.ink`, which take in how far the letters reach).
 */
export const CLEAR = 3;

/**
 * The two passes of the marker round a box. A hand going twice round a box: the first pass in the box's colour,
 * its sides bowing either way, its corners each rounded its own way, started near the top left corner just outside
 * its line and run on past where it started, its end drifting in, so that the end shows inside the start; the
 * second, thinner, further in with corners a little rounder, so that the two part and cross (on nearly a fifth of the
 * second's length a pixel or more of clean board shows between them, as in the look the owner chose). Both are drawn
 * inside the box the layout measured, which is the box the layout checks test against labels, arrowheads and the
 * rest (see `passInsets`). Where the icon or the text comes close, a pass eases out of their way (see `Room` in
 * hand.ts) and keeps `CLEAR` px of clean board to them.
 */
export const FIRST_PASS = {inset: 4.5, overshoot: 30, drift: -5, lead: 1.2, bow: 2.4, bowOut: 1, jitter: 0.9, round: 1, width: 1} as const;
export const SECOND_PASS = {gap: 3, overshoot: 22, drift: 1.2, lead: -0.6, bow: 2.6, jitter: 1.15, round: 1.15, width: 0.55} as const;
/** How much wider the second pass is drawn while the box is highlighted, as a share of the look's border. */
export const SECOND_LIT = 0.35;
/** The ring scribbled round a box that a message has just reached: a loop of its own, inside the outline. */
export const HIT_RING = {inset: 14, overshoot: 70, drift: 0, bow: 1.4, outward: true, jitter: 1} as const;

/**
 * How far in the two passes run round a box drawn with a border `border` px wide. On a full-size box the first runs
 * `FIRST_PASS.inset` px in, far enough for its outward bow, its wavering and half its width with a little to spare,
 * and the second `SECOND_PASS.gap` px further in. A smaller box is drawn with a thinner marker, and the passes come out
 * with it: the first by as much as half its width shrinks, which leaves it as close to the edge, and the gap between
 * them by as much as their two half widths shrink, so that it takes as much wavering to part them by a pixel of clean
 * board on a box of any size. That leaves the ring of a hit more room inside them on the small, crowded boxes of a
 * ring or a log, whose text comes nearest their edges.
 */
export function passInsets(border: number): {first: number; second: number} {
  const thinner = theme.card.border - border;
  const first = FIRST_PASS.inset - (thinner * FIRST_PASS.width) / 2;
  return {first, second: first + SECOND_PASS.gap - (thinner * (FIRST_PASS.width + SECOND_PASS.width)) / 2};
}

/**
 * How far into the box the ink of the two passes reaches along a side, away from the corners and from where each
 * starts and ends, on a full-size box (the look's border is 4 px): its inset, its inward bow, its wavering and half
 * its width. On a smaller box it reaches less far. An underline goes only where the box has room for it below the
 * text and above this band, and the passes are kept clear of it (`keepOut`).
 */
export const OUTLINE_BAND = Math.max(
  FIRST_PASS.inset + FIRST_PASS.bow + WAVER_REACH * FIRST_PASS.jitter + FIRST_PASS.width * 2,
  FIRST_PASS.inset + SECOND_PASS.gap + SECOND_PASS.bow + WAVER_REACH * SECOND_PASS.jitter + (SECOND_PASS.width + SECOND_LIT) * 2,
);

/** How far in a pass sets off or ends, at most, besides its bow and wavering: the end of the first drifts in, the second sets off a little in. */
const settles = (pass: {drift: number; lead: number}): number => Math.max(0, -pass.drift, -pass.lead);

/**
 * How far in from the line of an outline the ink of either pass of the marker round it can reach, anywhere along it,
 * on a box drawn with a border `border` px wide: its half width, its inward bow and its wavering, and where it sets
 * off or ends (the end of the first pass drifts in by 5 px, and may do so along the middle of a side, as a symbol's
 * first pass starts anywhere along the first part of its top). `OUTLINE_BAND` leaves those ends out. Whatever a symbol
 * draws inside its outline, standing free of it (a chip's die, a stopwatch's dial), keeps `CLEAR` of this, so that
 * neither pass runs into it whatever the seed of the box or the boil.
 */
export function passReach(border: number): number {
  const {first, second} = passInsets(border);
  return Math.max(
    (border * FIRST_PASS.width) / 2 + FIRST_PASS.bow + WAVER_REACH * FIRST_PASS.jitter + settles(FIRST_PASS),
    second - first + (border * (SECOND_PASS.width + SECOND_LIT)) / 2 + SECOND_PASS.bow + WAVER_REACH * SECOND_PASS.jitter + settles(SECOND_PASS),
  );
}

const HEX = /^#[0-9a-f]{6}$/i;
/** `mix` for colours that are six-digit hex, as every colour of a look is; anything else is left as it is. */
export const tone = (a: string, b: string, t: number): string => (HEX.test(a) && HEX.test(b) ? mix(a, b, t) : a);

/** How much of the box's colour is in its wash at rest. The most, when highlighted, is the look's `card.tint`: the legibility test checks labels against it. */
export const WASH_REST = 0.11;
/** The wash: set in this far, laid off the outline by up to `shift` px each way, its edge wavering by `jitter`. */
export const WASH = {inset: 8, shift: {x: 6, y: 5}, jitter: 1.1} as const;

/** The box the ink of the underline a highlighted box gets would take up, or null when the box has no room for one. */
export function underlineBox(w: number, h: number, below: number, width: number): Box | null {
  const y = underlineAt(h, below, width);
  if (y === null) return null;
  const [x0, x1] = [w * 0.2 - width / 2, w * 0.8 + width / 2];
  const [y0, y1] = [y - RISE - WAVER - BEND / 2 - width / 2, y + WAVER + width / 2];
  return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0};
}

/**
 * What the strokes drawn over a box keep `CLEAR` of: the ink of its icon and text (the boxes NodeCard or LaneLabel
 * hands as `text.ink`), and the underline it gets when highlighted, whether it is highlighted now or not, so that a
 * highlight never moves them.
 */
export function keepOut(w: number, h: number, text: CardShellProps['text'], border: number): readonly Box[] {
  const under = underlineBox(w, h, text.bottom, border * UNDERLINE);
  // A box with no size is the square of an icon the design does not draw there (it draws the box as a symbol).
  const ink = text.ink.filter((box) => box.w > 0 && box.h > 0);
  return under ? [...ink, under] : ink;
}

/**
 * How strong what is inside a box is while its outline is `shown` of the way drawn on a board: the outline is drawn
 * over `outline` frames easing out, and the icon and the label fade in over `ink` frames from frame `inkFrom`.
 */
export function enterInk(shown: number, enter: {outline: number; inkFrom: number; ink: number}): number {
  if (shown >= 1) return 1;
  // The frame this share of the outline is drawn at: `easeOut` the other way round.
  const frame = enter.outline * (1 - Math.cbrt(1 - clamp01(shown)));
  return clamp01((frame - enter.inkFrom) / enter.ink);
}

/** How far below the column of text its letters can reach: the descenders of a handwritten label, about 0.13 of a label's size. */
const DESCENT = 6;
/** How much wider than the look's border an underline is drawn. */
export const UNDERLINE = 1.3;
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
export const Underline: React.FC<{w: number; h: number; below: number; seed: number; boil: number; share: number; color: string; width: number; opacity: number}> = ({w, h, below, seed, boil, share, color, width, opacity}) => {
  const y = underlineAt(h, below, width);
  if (y === null) return null;
  const wobble = (unit(seed + 13 * (boil + 1), 6) * 2 - 1) * WAVER;
  const a = {x: w * (0.2 + 0.04 * unit(seed, 7)), y: y + wobble};
  const b = {x: w * (0.8 - 0.04 * unit(seed, 8)), y: y - RISE - wobble};
  const d = handDash(a, b, -BEND);
  const stroke = {d, length: Math.hypot(b.x - a.x, b.y - a.y) * 1.02};
  // On a board the highlight rises over the frames an underline is drawn in, easing out, and the line is drawn as far as it has risen.
  const along = theme.tempo.board ? clamp01(share) : clamp01(share * 1.3);
  return <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" opacity={opacity * clamp01(share * 2)} {...drawn(stroke, along)} />;
};

/** How far a flick bends to one side, and the clean board it keeps from the outline it starts inside. */
export const FLICK_BEND = 1.2;
export const FLICK_GAP = 1.5;
/** A flick shorter than this is left out rather than drawn as a dot. */
const FLICK_LEAST = 6;

type Segment = readonly [Point, Point];

/** How far `p` is from the segment from `a` to `b`. */
function toSegment(p: Point, [a, b]: Segment): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/**
 * How far along the ray from the corner (0, 0) in the direction `way` (of length 1) the last point within `r` of the
 * segment from `a` to `b` is; -Infinity when none is. Everything within `r` of the segment is a disc round each end and
 * the band between the lines `r` either side of it, so the last such point is where the ray leaves one of those.
 */
function lastWithin(way: Point, [a, b]: Segment, r: number): number {
  let last = -Infinity;
  for (const end of [a, b]) {
    const off = end.x * way.y - end.y * way.x;
    if (Math.abs(off) <= r) last = Math.max(last, end.x * way.x + end.y * way.y + Math.sqrt(r * r - off * off));
  }
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = Math.hypot(dx, dy);
  const across = (way.x * -dy + way.y * dx) / Math.max(length, 1e-12);
  if (length > 0 && Math.abs(across) > 1e-12) {
    for (const side of [-1, 1]) {
      const t = ((a.x * -dy + a.y * dx) / length + side * r) / across;
      const s = ((way.x * t - a.x) * dx + (way.y * t - a.y) * dy) / (length * length);
      if (s >= 0 && s <= 1) last = Math.max(last, t);
    }
  }
  return last;
}

/**
 * The three short strokes flicked into a box from its top left corner when its value has just changed, as far as
 * `reach` (0 to 1) of the way out: each starts inside both passes of the outline, `FLICK_GAP` clear of their ink,
 * and ends before it comes within `CLEAR` of the icon or the text, or is left out when that leaves too little of it.
 * The passes are measured along their `line`, as straight pieces between its points, which stray from the passes as
 * drawn by less than the slack the gap is checked with.
 *
 * They are aimed from the box's corner, or from `from`, the corner of a symbol whose outline stands in from the box's
 * (the body of a padlock under its shackle). One whose way in crosses no pass near that corner would start on bare
 * board, off the outline, and is left out.
 */
export function flickStrokes(o: {w: number; h: number; seed: number; boil: number; reach: number; width: number; passes: readonly Stroke[]; passWidths: readonly number[]; text: CardShellProps['text']; from?: Point}): Array<{from: Point; to: Point}> {
  const keep = keepOut(o.w, o.h, o.text, o.width);
  const half = o.width / 2 + FLICK_BEND / 2;
  const corner = o.from ?? {x: 0, y: 0};
  // How close the middle of a flick may come to the middle of each pass as it is drawn: their ink, and a gap.
  const lines = o.passes.map((pass, k) => {
    const points = pass.line ?? [];
    return {segments: points.slice(1).map((p, j): Segment => [points[j]!, p]), reach: o.passWidths[k]! / 2 + half + FLICK_GAP + ROOM_SLACK};
  });
  /** A point `t` px along the way `way` from the corner. */
  const along = (way: Point, t: number): Point => ({x: corner.x + way.x * t, y: corner.y + way.y * t});
  /** A piece of a pass as seen from the corner. */
  const fromCorner = ([a, b]: Segment): Segment => [
    {x: a.x - corner.x, y: a.y - corner.y},
    {x: b.x - corner.x, y: b.y - corner.y},
  ];
  // The pieces of a pass at the corner: in the quarter of what lies beyond the corner nearest to it (the ray meets the
  // far sides too).
  const atCorner = (segment: Segment): boolean => Math.min(segment[0].x, segment[1].x) <= corner.x + (o.w - corner.x) / 2 && Math.min(segment[0].y, segment[1].y) <= corner.y + (o.h - corner.y) / 2;
  return [25, 45, 65].flatMap((angle, index) => {
    const a = ((angle + (unit(o.seed + o.boil, 20 + index) * 2 - 1) * 4) * Math.PI) / 180;
    const way = {x: Math.cos(a), y: Math.sin(a)};
    // It starts a hair past the last point where the ink of a pass at the corner reaches its line.
    const crossed = Math.max(-Infinity, ...lines.flatMap(({segments, reach}) => segments.filter(atCorner).map((segment) => lastWithin(way, fromCorner(segment), reach))));
    if (crossed === -Infinity) return [];
    const from = Math.max(0, crossed) + 0.05;
    // It runs in as far as it is flicked, and stops short of any other ink: checked every quarter of a pixel, which the
    // slack covers, against the pieces of the passes that can come near it.
    const far = from + (index === 1 ? 22 : 16) * o.reach;
    const near = lines.map(({segments, reach}) => ({reach, segments: segments.filter(([p, q]) => Math.min(p.x, q.x) < corner.x + way.x * far + reach && Math.min(p.y, q.y) < corner.y + way.y * far + reach)}));
    const touches = (p: Point): boolean =>
      near.some(({segments, reach}) => segments.some((segment) => toSegment(p, segment) < reach)) ||
      keep.some((box) => Math.hypot(p.x - Math.min(box.cx + box.w / 2, Math.max(box.cx - box.w / 2, p.x)), p.y - Math.min(box.cy + box.h / 2, Math.max(box.cy - box.h / 2, p.y))) < half + CLEAR + ROOM_SLACK);
    let to = from;
    for (let t = from; t <= far + 1e-9; t += 0.25) {
      if (touches(along(way, t))) break;
      to = t;
    }
    if (to - from < FLICK_LEAST * Math.min(1, o.reach * 2) || touches(along(way, from))) return [];
    return [{from: along(way, from), to: along(way, to)}];
  });
}

/** Three short strokes flicked into the box from its top left corner (or `from`, see `flickStrokes`): this box's value has just changed. */
export const Flicks: React.FC<{w: number; h: number; seed: number; boil: number; share: number; color: string; width: number; passes: readonly Stroke[]; text: CardShellProps['text']; from?: Point}> = ({w, h, seed, boil, share, color, width, passes, text, from}) => {
  const reach = clamp01(share * 1.8);
  const strokes = flickStrokes({w, h, seed, boil, reach, width, passes, passWidths: [width * FIRST_PASS.width, width * (SECOND_PASS.width + SECOND_LIT)], text, ...(from ? {from} : {})});
  return (
    <g opacity={clamp01(share * 2.4)}>
      {strokes.map(({from: start, to}, index) => (
        <path key={index} d={handDash(start, to, FLICK_BEND)} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />
      ))}
    </g>
  );
};
