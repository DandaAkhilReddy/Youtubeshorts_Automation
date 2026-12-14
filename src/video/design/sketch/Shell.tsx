import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import type {Box, Point} from '../../kit/geometry';
import {unit} from '../../kit/seed';
import {mix} from '../../templates/surfaces';
import {theme, dimTo} from '../../theme';
import type {CardShellProps} from '../types';
import {ROOM_SLACK, WAVER_REACH, boilOf, drawn, handDash, handLoop, handPatch, hatch, type Room, type Stroke} from './hand';
import {symbolOf} from './symbols/kinds';
import {SymbolShell, symbolContext} from './symbols/Symbol';

/** Room around the box the SVG keeps. Everything the shell draws is inside the box; this only spares a clip. */
const PAD = 26;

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

/** Corner radius of the look for a box of this scale: as round as the look's on a full-size box, a little tighter on a small one. */
const radiusFor = (scale: number): number => theme.card.radius * Math.max(0.75, scale);

/** The wash of a box: laid on a little off the outline, the way a highlighter never quite follows a marker line; never off the box. */
export function washPatch(o: {w: number; h: number; scale: number; seed: number; boil: number}): string {
  const shift = {x: (unit(o.seed, 3) < 0.5 ? -1 : 1) * WASH.shift.x * (0.5 + 0.5 * unit(o.seed, 13)), y: (unit(o.seed, 4) < 0.5 ? -1 : 1) * WASH.shift.y * (0.4 + 0.6 * unit(o.seed, 14))};
  return handPatch(o.w, o.h, {inset: WASH.inset, radius: radiusFor(o.scale) * 0.9, seed: o.seed, boil: o.boil, shift, jitter: WASH.jitter});
}

/** Everything a shell draws round a box, for a box `w` x `h` at `scale` with this seed, on this boil: the strokes, as the shell draws them. */
export function shellStrokes(o: {w: number; h: number; scale: number; seed: number; boil: number; text: CardShellProps['text']; ring?: boolean}): {first: Stroke; second: Stroke; ring: Stroke | null; border: number} {
  const {w, h, seed, boil} = o;
  const size = Math.max(0.7, Math.min(1, o.scale));
  const border = theme.card.border * size;
  const radius = radiusFor(o.scale);
  const keep = keepOut(w, h, o.text, border);
  const room = (half: number): Room => ({w, h, keep, clear: CLEAR, half});
  const inset = passInsets(border);
  // Each box is started somewhere near its top left corner, the second pass somewhere across from the first.
  const start = unit(seed, 1) * 0.3 - 0.08;
  const first = handLoop(w, h, {...FIRST_PASS, inset: inset.first, radius: radius * FIRST_PASS.round, seed, boil, start, room: room((border * FIRST_PASS.width) / 2)});
  const second = handLoop(w, h, {
    ...SECOND_PASS,
    inset: inset.second,
    radius: radius * SECOND_PASS.round,
    seed: seed + 7,
    boil,
    start: start + 0.42 + 0.16 * unit(seed, 2),
    // Kept as clear as it is when it is drawn widest, while highlighted: a highlight does not move it.
    room: room((border * (SECOND_PASS.width + SECOND_LIT)) / 2),
  });
  const ring = o.ring === false ? null : handLoop(w, h, {...HIT_RING, radius: Math.max(6, radius - 2), seed: seed + 29, boil, start: 0.35 + 0.3 * unit(seed, 9), room: room(border / 2)});
  return {first, second, ring, border};
}

/**
 * The box of the whiteboard. Its outline is two passes of a marker in the box's colour, each a loop with bowed
 * sides and corners of its own that runs on past where it started; inside is a highlighter wash of the same
 * colour, laid on a little off the outline. The strokes boil (see hand.ts), so the board looks alive while
 * nothing happens. A box draws itself: the first pass strokes in, the second follows, then the wash.
 *
 * Every state is a mark a presenter would make with a marker: highlighted is a stronger wash, the second pass gone
 * over in the highlight's colour and, where the box has room under its text, a bold underline; hit by a message is
 * a ring scribbled inside the outline; a changed value is three short strokes flicked into its top left corner;
 * failed is a red scribble across it; dimmed is fainter ink. All of it is drawn inside the box.
 */
export const SketchShell: React.FC<CardShellProps> = (props) => {
  const symbol = symbolOf(props.kind);
  const frame = useCurrentFrame();
  return symbol && (symbol.fits?.(symbolContext(props, frame)) ?? true) ? <SymbolShell {...props} def={symbol} /> : <BoxShell {...props} />;
};

/** The plain box of the whiteboard: a kind it draws no symbol for (`box`), and the block of a lane without one. */
const BoxShell: React.FC<CardShellProps> = ({w, h, scale, color, glowColor, glow, pulse, ping, changed, failed, dim, appear, seed, clip, text, children}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const shown = clamp01(appear);
  const down = clamp01(failed);
  const ink = down > 0.01 ? tone(color, theme.fail, 0.85 * down) : color;
  const fade = dimTo(clamp01(dim), 0.68);
  const {first, second, ring, border} = shellStrokes({w, h, scale, seed, boil, text, ring: pulse > 0.01 || ping !== undefined});
  // On a board `appear` is the outline being drawn, from its first frame to its last: the second pass follows the
  // first closely, the wash comes with them, and what is inside fades in whole over a few frames (`enterInk`).
  const enter = theme.tempo.board?.enter;
  const firstDrawn = enter ? shown : clamp01(shown / 0.62);
  const secondDrawn = enter ? clamp01((shown - 0.12) / 0.88) : clamp01((shown - 0.22) / 0.6);
  const washIn = enter ? shown : clamp01((shown - 0.55) / 0.4);
  const inkIn = enter ? enterInk(shown, enter) : 1;

  // A wash that is stronger while highlighted, and a little while a value has just changed; greyed out once the box is down.
  const most = theme.card.tint;
  const share = Math.min(most, WASH_REST + (most - WASH_REST) * clamp01(glow + 0.5 * changed));
  const wash = tone(tone(theme.panel, color, share), tone(theme.panel, theme.neutral, 0.08), 0.6 * down);
  const patch = washPatch({w, h, scale, seed, boil});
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
        {washIn > 0.002 ? <path d={patch} fill={wash} opacity={washIn * dimTo(clamp01(dim), 0.45)} /> : null}
        {down > 0.01 ? strokeOf(hatch(w, h, {seed, boil, spacing: 16, margin: 9}), clamp01(down * 1.25), 3.4, theme.fail, 0.6 * fade, 'hatch') : null}
        {strokeOf(first, firstDrawn, border * FIRST_PASS.width, ink, fade, 'first')}
        {strokeOf(second, secondDrawn, border * (SECOND_PASS.width + SECOND_LIT * lit), secondInk, (0.8 + 0.2 * lit) * fade, 'second')}
        {glow > 0.01 ? <Underline w={w} h={h} below={text.bottom} seed={seed} boil={boil} share={glow} color={glowColor} width={border * UNDERLINE} opacity={fade} /> : null}
        {ring && pulse > 0.01 ? strokeOf(ring, clamp01(pulse * 1.8), border, glowColor, clamp01(pulse * 2.4), 'ring') : null}
        {/* The ring of a pulse on a board: whole, closing on the box from outside and opening again about its middle. */}
        {ring && ping ? (
          <g transform={`translate(${(w / 2).toFixed(2)} ${(h / 2).toFixed(2)}) scale(${ping.scale.toFixed(4)}) translate(${(-w / 2).toFixed(2)} ${(-h / 2).toFixed(2)})`}>
            <path d={ring.d} fill="none" stroke={glowColor} strokeWidth={border / ping.scale} strokeLinecap="round" strokeLinejoin="round" opacity={Number(clamp01(ping.strength).toFixed(4))} />
          </g>
        ) : null}
        {changed > 0.01 ? <Flicks w={w} h={h} seed={seed} boil={boil} share={changed} color={color} width={border} passes={[first, second]} text={text} /> : null}
      </svg>
      <div style={{position: 'absolute', inset: 0, clipPath: clip, opacity: dimTo(clamp01(dim), 0.5) * inkIn}}>{children}</div>
    </div>
  );
};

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
 */
export function flickStrokes(o: {w: number; h: number; seed: number; boil: number; reach: number; width: number; passes: readonly Stroke[]; passWidths: readonly number[]; text: CardShellProps['text']}): Array<{from: Point; to: Point}> {
  const keep = keepOut(o.w, o.h, o.text, o.width);
  const half = o.width / 2 + FLICK_BEND / 2;
  // How close the middle of a flick may come to the middle of each pass as it is drawn: their ink, and a gap.
  const lines = o.passes.map((pass, k) => {
    const points = pass.line ?? [];
    return {segments: points.slice(1).map((p, j): Segment => [points[j]!, p]), reach: o.passWidths[k]! / 2 + half + FLICK_GAP + ROOM_SLACK};
  });
  return [25, 45, 65].flatMap((angle, index) => {
    const a = ((angle + (unit(o.seed + o.boil, 20 + index) * 2 - 1) * 4) * Math.PI) / 180;
    const way = {x: Math.cos(a), y: Math.sin(a)};
    // It starts a hair past the last point where the ink of a pass at the top left corner (in the top left quarter of
    // the box: the ray meets the far sides too) reaches its line.
    const corner = (segment: Segment): boolean => Math.min(segment[0].x, segment[1].x) <= o.w / 2 && Math.min(segment[0].y, segment[1].y) <= o.h / 2;
    const from = Math.max(0, ...lines.flatMap(({segments, reach}) => segments.filter(corner).map((segment) => lastWithin(way, segment, reach)))) + 0.05;
    // It runs in as far as it is flicked, and stops short of any other ink: checked every quarter of a pixel, which the
    // slack covers, against the pieces of the passes that can come near it.
    const far = from + (index === 1 ? 22 : 16) * o.reach;
    const near = lines.map(({segments, reach}) => ({reach, segments: segments.filter(([p, q]) => Math.min(p.x, q.x) < way.x * far + reach && Math.min(p.y, q.y) < way.y * far + reach)}));
    const touches = (p: Point): boolean =>
      near.some(({segments, reach}) => segments.some((segment) => toSegment(p, segment) < reach)) ||
      keep.some((box) => Math.hypot(p.x - Math.min(box.cx + box.w / 2, Math.max(box.cx - box.w / 2, p.x)), p.y - Math.min(box.cy + box.h / 2, Math.max(box.cy - box.h / 2, p.y))) < half + CLEAR + ROOM_SLACK);
    let to = from;
    for (let t = from; t <= far + 1e-9; t += 0.25) {
      if (touches({x: way.x * t, y: way.y * t})) break;
      to = t;
    }
    if (to - from < FLICK_LEAST * Math.min(1, o.reach * 2) || touches({x: way.x * from, y: way.y * from})) return [];
    return [{from: {x: way.x * from, y: way.y * from}, to: {x: way.x * to, y: way.y * to}}];
  });
}

/** Three short strokes flicked into the box from its top left corner: this box's value has just changed. */
export const Flicks: React.FC<{w: number; h: number; seed: number; boil: number; share: number; color: string; width: number; passes: readonly Stroke[]; text: CardShellProps['text']}> = ({w, h, seed, boil, share, color, width, passes, text}) => {
  const reach = clamp01(share * 1.8);
  const strokes = flickStrokes({w, h, seed, boil, reach, width, passes, passWidths: [width * FIRST_PASS.width, width * (SECOND_PASS.width + SECOND_LIT)], text});
  return (
    <g opacity={clamp01(share * 2.4)}>
      {strokes.map(({from, to}, index) => (
        <path key={index} d={handDash(from, to, FLICK_BEND)} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />
      ))}
    </g>
  );
};

