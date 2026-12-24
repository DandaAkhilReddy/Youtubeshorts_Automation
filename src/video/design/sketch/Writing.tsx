import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01, lerp} from '../../kit/anim';
import {BADGE, PORT, ROW_SIZE, markShown} from '../../kit/card';
import type {Box, Point} from '../../kit/geometry';
import {unit} from '../../kit/seed';
import {CALLOUT_CHROME, calloutFontSize, fitFontSize, textWidth} from '../../kit/text';
import {TYPE, theme, dimTo} from '../../theme';
import type {ArrowLabelProps, BadgeProps, BigWordProps, BubbleProps, DataRowsProps, MarkProps, MessageLabelProps, NoteProps, PortProps, SequenceLabelProps} from '../types';
import {faceFor, handSetting, inkReach, type HandSetting} from './faces';
import {boilOf, drawn, handDash, handHighlight, handLoop, handPatch, handRing, type Stroke} from './hand';

/*
 * The small things written over the whiteboard: notes, the labels of arrows and messages, badges, stored rows and
 * the tick or cross a message leaves. Each is written by hand where the layout put it, inside the box the layout
 * measured for it and the layout checks tested: the paper under it, the marker loop round it and its letters all
 * stay in that box. Its words are handwritten when the handwriting fits the room they were measured in
 * (`handSetting`), else they are written as they were measured. Nothing casts a shadow; the strokes boil with the
 * rest of the board.
 */

/**
 * Where a handwritten line sits in its box: its baseline this far below the middle, in em, which centres its small
 * letters (an x-height of 0.51 em) and, with them, the capitals (0.70 em up) and the descenders (about 0.25 em down).
 */
export const MIDDLE = 0.25;
/** How tall a handwritten line's ink is, capitals to descenders, in em; it is centred in its box. */
export const LINE_INK = 0.95;

/**
 * How far from its middle line the ink of `texts` written like this can reach, up or down, in px: the room a mark
 * drawn round them has to leave, worked out from `inkReach` and where `Words` puts the baseline.
 */
export const wordsReach = (set: HandSetting, texts: readonly string[]): number => {
  const reach = inkReach(texts, set.metrics);
  return Math.max(reach.up - MIDDLE, reach.down + MIDDLE) * set.size;
};

/**
 * A loop of marker that stays inside a w x h box: how far in it runs is worked out from how far it can stray, so
 * that no part of the stroke, its round ends included, crosses the box's edge. It closes a little inside where it
 * started, never outside.
 */
export function insideLoop(w: number, h: number, o: {seed: number; boil: number; width: number; bow: number; jitter: number; radius: number; overshoot: number; close: number}): Stroke {
  const inset = loopInset(o);
  return handLoop(w, h, {inset, radius: Math.max(4, Math.min(o.radius, h / 2 - inset)), seed: o.seed, boil: o.boil, start: 0.03 + 0.2 * unit(o.seed, 81), overshoot: o.overshoot, drift: -o.close, lead: -0.3, bow: o.bow, jitter: o.jitter});
}

/** How far inside its box `insideLoop` runs: half its width, its bow and its jitter, and a little for the curve between its points. */
export const loopInset = (o: {width: number; bow: number; jitter: number}): number => o.width / 2 + o.bow + o.jitter + 0.8;

/** How far in from its box's edge the ink of an `insideLoop` can reach: where whatever it encloses has to start. */
export const loopReach = (o: {width: number; bow: number; jitter: number; close: number}): number => loopInset(o) + o.width / 2 + o.bow + o.jitter + o.close + 0.8;

/**
 * The roundest corners to ask of an `insideLoop` drawn round a text `across` px wide whose ink reaches `reach` px
 * above and below the middle of a w x h box, at most `want`: corners whose curve keeps a pixel clear of the text's
 * own corners, as the sides do. A corner can come out 1.3 times as round as asked (see `handLoop`).
 */
export const cornerRadius = (w: number, h: number, across: number, reach: number, style: {width: number; bow: number; jitter: number; close: number}, want: number): number =>
  Math.min(want, Math.max(0, Math.max((w - across) / 2, h / 2 - reach) - loopReach(style) - 1) / 1.3);

/** A sheet of paper or a dab of highlighter filling a w x h box, its edge a little uneven, never past the box. */
export const sheet = (w: number, h: number, seed: number, boil: number, radius: number): string =>
  handPatch(w, h, {inset: 1.6, radius: Math.min(radius, h / 2 - 2), seed, boil, shift: {x: 0, y: 0}, jitter: 0.6});

/** The words of a piece, centred on (cx, cy), in SVG; `tracking` spaces the letters of a text written as it was measured with it. */
export const Words: React.FC<{text: string; cx: number; cy: number; set: HandSetting; color: string; tracking?: number}> = ({text, cx, cy, set, color, tracking}) => (
  <text x={cx} y={cy + MIDDLE * set.size} textAnchor="middle" fontFamily={set.family} fontWeight={set.weight} fontSize={set.size} letterSpacing={tracking} fill={color} style={{whiteSpace: 'pre'}}>
    {text}
  </text>
);

type LoopStyle = {width: number; bow: number; jitter: number; overshoot: number; close: number};

/** The loop round the label of a message, and a thinner one for a label that is set close to its box's edges. */
const LABEL_LOOP: LoopStyle = {width: 2.4, bow: 0.6, jitter: 0.45, overshoot: 18, close: 0.4};
const THIN_LOOP: LoopStyle = {width: 1.8, bow: 0.35, jitter: 0.3, overshoot: 14, close: 0.2};

/**
 * The loop for a label `size` px high in a box `h` tall: the one whose ink keeps a pixel clear of the label's
 * capitals and descenders, or none when even the thin one would touch them.
 */
export function labelLoop(h: number, size: number): LoopStyle | null {
  const room = (h - LINE_INK * size) / 2;
  return [LABEL_LOOP, THIN_LOOP].find((loop) => loopReach(loop) + 1 <= room) ?? null;
}

/** The loop round a note: a bolder marker, run on further past where it started. */
const NOTE_LOOP: LoopStyle = {width: 3, bow: 1.1, jitter: 0.5, overshoot: 30, close: 1.2};

/**
 * A note on the whiteboard: written by hand in its colour on a patch of clean board, a loose loop of the same
 * marker drawn round it. It fades in as the loop is drawn.
 */
export const SketchNote: React.FC<NoteProps> = ({text, box, color, appear, maxWidth, seed}) => {
  const frame = useCurrentFrame();
  if (appear <= 0.001) return null;
  const boil = boilOf(frame);
  const size = calloutFontSize(text, maxWidth);
  // The room its text was measured in: as wide as it is on one line, and never wider than the box leaves.
  const set = handSetting(text, size, 'latin', 700, [text], Math.min(textWidth(text, size, 'latin'), box.w - CALLOUT_CHROME));
  const ring = insideLoop(box.w, box.h, {...NOTE_LOOP, seed, boil, radius: 18});
  return (
    <div style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, width: box.w, height: box.h, opacity: clamp01(appear * 1.6)}}>
      <svg width={box.w} height={box.h} viewBox={`0 0 ${box.w} ${box.h}`} style={{position: 'absolute', left: 0, top: 0}}>
        <path d={sheet(box.w, box.h, seed, boil, 20)} fill={theme.chip} />
        <path d={ring.d} fill="none" stroke={color} strokeWidth={NOTE_LOOP.width} strokeLinecap="round" strokeLinejoin="round" {...drawn(ring, clamp01(appear * 1.25))} />
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: `0 ${CALLOUT_CHROME / 2}px`,
          fontFamily: set.family,
          fontWeight: set.weight,
          fontSize: set.size,
          lineHeight: 1.15,
          color,
          textAlign: 'center',
          // Only a text the layout itself would wrap is wrapped: one too long for one line at the smallest size.
          whiteSpace: set.hand ? 'nowrap' : 'normal',
          textWrap: 'balance',
        }}
      >
        {text}
      </div>
    </div>
  );
};

/** A speech bubble's tail: how its sides bow, and how far its filled foot covers the loop it grows out of. */
const TAIL = {bend: 3, over: 7, tuck: 2} as const;

/**
 * A speech bubble on the whiteboard: a note with a tail down to the box that says it, its words written by hand one
 * at a time as the voice says them. Each word has its place from the start, so nothing moves as they are written.
 */
export const SketchBubble: React.FC<BubbleProps> = ({words, box, tail, color, appear, maxWidth, seed}) => {
  const frame = useCurrentFrame();
  if (appear <= 0.001) return null;
  const boil = boilOf(frame);
  const text = words.map((word) => word.text).join(' ');
  const size = calloutFontSize(text, maxWidth);
  const set = handSetting(text, size, 'latin', 700, [text], Math.min(textWidth(text, size, 'latin'), box.w - CALLOUT_CHROME));
  const ring = insideLoop(box.w, box.h, {...NOTE_LOOP, seed, boil, radius: 18});
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  // The tail grows out of the loop on the side facing its box: its fill wipes the loop between its two sides.
  const [a, tip, b] = tail;
  const way = tip.y > box.cy ? 1 : -1;
  const foot = box.cy + way * (box.h / 2 - loopInset(NOTE_LOOP));
  const from = {x: a.x, y: foot};
  const to = {x: b.x, y: foot};
  const under = `M ${a.x + TAIL.tuck} ${foot - way * TAIL.over} L ${a.x + TAIL.tuck} ${foot} L ${tip.x} ${tip.y} L ${b.x - TAIL.tuck} ${foot} L ${b.x - TAIL.tuck} ${foot - way * TAIL.over} Z`;
  return (
    <div style={{position: 'absolute', left, top, width: box.w, height: box.h, opacity: clamp01(appear * 1.6)}}>
      <svg width={box.w} height={box.h} viewBox={`${left} ${top} ${box.w} ${box.h}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        <g transform={`translate(${left}, ${top})`}>
          <path d={sheet(box.w, box.h, seed, boil, 20)} fill={theme.chip} />
          <path d={ring.d} fill="none" stroke={color} strokeWidth={NOTE_LOOP.width} strokeLinecap="round" strokeLinejoin="round" {...drawn(ring, clamp01(appear * 1.25))} />
        </g>
        <path d={under} fill={theme.chip} />
        <path d={`${handDash(from, tip, -way * TAIL.bend)} ${handDash(tip, to, -way * TAIL.bend)}`} fill="none" stroke={color} strokeWidth={NOTE_LOOP.width} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: `0 ${CALLOUT_CHROME / 2}px`,
          fontFamily: set.family,
          fontWeight: set.weight,
          fontSize: set.size,
          lineHeight: 1.15,
          color,
          textAlign: 'center',
          whiteSpace: set.hand ? 'nowrap' : 'normal',
          textWrap: 'balance',
        }}
      >
        <span>
          {words.map((word, k) => (
            <React.Fragment key={k}>
              {k > 0 ? ' ' : null}
              <span style={{opacity: clamp01(word.appear)}}>{word.text}</span>
            </React.Fragment>
          ))}
        </span>
      </div>
    </div>
  );
};

/** The label of an arrow, written on the board in the grey of quiet text, the line wiped away under it. */
export const SketchArrowLabel: React.FC<ArrowLabelProps> = ({box, text, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const set = handSetting(text, TYPE.small, 'mono', 500);
  return (
    <g transform={`translate(${(box.cx - box.w / 2).toFixed(1)}, ${(box.cy - box.h / 2).toFixed(1)})`}>
      <path d={sheet(box.w, box.h, seed, boil, 14)} fill={theme.bg} />
      <Words text={text} cx={box.w / 2} cy={box.h / 2} set={set} color={theme.textDim} />
    </g>
  );
};

/** A label written in a colour, with a loop of the same marker round it where it has room for one: the label of a message. */
const ColouredLabel: React.FC<{box: Box; text: string; color: string; set: HandSetting; seed: number; loop: number; strength: number; ink: string}> = ({box, text, color, set, seed, loop, strength, ink}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const style = labelLoop(box.h, set.size);
  const ring = style ? insideLoop(box.w, box.h, {...style, seed, boil, radius: box.h * 0.32}) : null;
  return (
    <>
      <path d={sheet(box.w, box.h, seed, boil, box.h * 0.36)} fill={theme.chip} />
      {ring && style ? <path d={ring.d} fill="none" stroke={color} strokeWidth={style.width} strokeLinecap="round" strokeLinejoin="round" opacity={strength} {...drawn(ring, loop)} /> : null}
      <Words text={text} cx={box.w / 2} cy={box.h / 2} set={set} color={ink} />
    </>
  );
};

/** The label riding beside a message: its words in the message's colour, circled with the same marker. */
export const SketchMessageLabel: React.FC<MessageLabelProps> = ({box, text, color, opacity, seed}) => (
  <g opacity={opacity} transform={`translate(${(box.cx - box.w / 2).toFixed(1)}, ${(box.cy - box.h / 2).toFixed(1)})`}>
    <ColouredLabel box={box} text={text} color={color} set={handSetting(text, TYPE.technical, 'mono', 700)} seed={seed} loop={1} strength={1} ink={color} />
  </g>
);

/** The label of a message in a sequence: like a diagram's, and quieter once a later message is sent. */
export const SketchSequenceLabel: React.FC<SequenceLabelProps> = ({box, text, color, fontSize, appear, fresh, seed}) => {
  const shown = clamp01(appear);
  return (
    <g opacity={shown} transform={`translate(${(box.cx - box.w / 2).toFixed(1)}, ${(box.cy - box.h / 2).toFixed(1)})`}>
      <ColouredLabel
        box={box}
        text={text}
        color={color}
        set={handSetting(text, fontSize, 'mono', 700)}
        seed={seed}
        loop={clamp01(shown * 1.3)}
        strength={lerp(0.45, 1, fresh)}
        ink={fresh >= 0.999 ? color : blend(theme.textCalm, color, fresh)}
      />
    </g>
  );
};

/** Colour `t` of the way from `a` to `b`, both six-digit hex. */
function blend(a: string, b: string, t: number): string {
  const channel = (hex: string, at: number): number => parseInt(hex.slice(at, at + 2), 16);
  const k = clamp01(t);
  const part = (at: number): string => Math.round(lerp(channel(a, at), channel(b, at), k)).toString(16).padStart(2, '0');
  return `#${part(1)}${part(3)}${part(5)}`;
}

/** A badge: a dab of marker in its colour filling its box, the words written on it in white. */
export const SketchBadge: React.FC<BadgeProps> = ({box, text, says, color, appear, pop, dim, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  // A badge that counts is written as it was measured, in the technical font: handwritten figures are each their
  // own width, and would shift about while they change.
  const set: HandSetting = says === undefined ? handSetting(text, BADGE.fontSize, 'mono', 700) : {family: theme.fontMono, weight: 700, metrics: 'mono', size: BADGE.fontSize, hand: false};
  // On a board a badge pops in frame by frame, or fades in where it stands when it counts (`pop`); else it grows into place.
  const grow = pop ? pop.scale : 0.85 + 0.15 * clamp01(appear);
  const strength = pop ? pop.opacity : clamp01(appear * 1.6);
  return (
    <svg
      width={box.w}
      height={box.h}
      viewBox={`0 0 ${box.w} ${box.h}`}
      style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, overflow: 'visible', opacity: strength * (theme.tempo.board ? dimTo(dim, 0) : 0.55 + 0.45 * (1 - 0.72 * dim))}}
    >
      {/* It grows into place about its middle, never past its box. */}
      <g transform={`translate(${(box.w / 2).toFixed(1)} ${(box.h / 2).toFixed(1)}) scale(${grow.toFixed(3)}) translate(${(-box.w / 2).toFixed(1)} ${(-box.h / 2).toFixed(1)})`}>
        <path d={sheet(box.w, box.h, seed, boil, box.h / 2)} fill={color} />
        <Words text={says ?? text} cx={box.w / 2} cy={box.h / 2} set={set} color={theme.onColor} />
      </g>
    </svg>
  );
};

/** The loop round a row of stored data: a thinner marker in the box's colour. */
const ROW_LOOP: LoopStyle = {width: 1.8, bow: 0.4, jitter: 0.4, overshoot: 14, close: 0.3};

/** Rows of data: each written in ink on its own slip of paper, ringed in the box's colour, all set alike. */
export const SketchDataRows: React.FC<DataRowsProps> = ({rows, texts, color, dim, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  return (
    <svg width={1} height={1} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible', opacity: dimTo(dim, 0.72)}}>
      {rows.map((row, index) => {
        const {box} = row;
        const own = seed + 101 * (index + 1);
        const ring = insideLoop(box.w, box.h, {...ROW_LOOP, seed: own, boil, radius: 12});
        return (
          <g key={index} transform={`translate(${(box.cx - box.w / 2).toFixed(1)}, ${(box.cy - box.h / 2).toFixed(1)})`} opacity={clamp01(row.appear)}>
            <path d={sheet(box.w, box.h, own, boil, 12)} fill={theme.chip} />
            <path d={ring.d} fill="none" stroke={color} strokeWidth={ROW_LOOP.width} strokeLinecap="round" strokeLinejoin="round" opacity={0.75} {...drawn(ring, clamp01(row.appear * 1.3))} />
            <Words text={row.text} cx={box.w / 2} cy={box.h / 2} set={handSetting(row.text, ROW_SIZE, 'mono', 500, texts)} color={theme.text} />
          </g>
        );
      })}
    </svg>
  );
};

/** A dot of clean board under a mark, so that it reads over whatever line it lands on. */
const disc = (c: Point, r: number, seed: number, boil: number): string => {
  const points = Array.from({length: 9}, (_, i) => {
    const a = (i / 9) * Math.PI * 2 + unit(seed, 2) * 0.7;
    const rr = r * (0.965 + 0.035 * unit(seed + 97 * (boil + 1), i));
    return `${i === 0 ? 'M' : 'L'} ${(c.x + rr * Math.cos(a)).toFixed(1)} ${(c.y + rr * Math.sin(a)).toFixed(1)}`;
  });
  return `${points.join(' ')} Z`;
};

/** The ring of a mark opens out this much as it is drawn, and wavers by this share of its radius (see `handRing`). */
const MARK_OPEN = 0.06;
const MARK_WAVER = 0.035;

/**
 * A tick or a cross written with a marker of `color` on a dot of clean board and circled, in the square from (0, 0)
 * to (2 x `half`, 2 x `half`): the ring is drawn in first and the strokes follow as `shown` goes from 0 to 1. The
 * arms reach `arm` of the ring's radius from its middle, in strokes `ink` px wide for a ring of radius `r` (or at
 * least `least`). All of it stays inside the square, the ring opened out and wavering included.
 */
export const MarkInk: React.FC<{type: 'ok' | 'fail'; half: number; shown: number; color: string; ringWidth: number; arm: number; ink: {share: number; least: number}; seed: number; boil: number; solid?: boolean}> = ({
  type,
  half,
  shown,
  color,
  ringWidth,
  arm: reach,
  ink: inkOf,
  seed,
  boil,
  solid = false,
}) => {
  // A solid mark, in a look that fills its pictures: a disc of its colour ringed in the dark outline, the tick or
  // cross written on it in white, as a status icon is drawn.
  const fills = solid ? theme.fills : null;
  // The largest ring whose stroke, opened out and wavering, stays inside the square.
  const r = (half - ringWidth / 2 - 0.5) / (1 + MARK_OPEN * 0.7 + MARK_WAVER);
  const ring = handRing({x: half, y: half}, r, {seed, boil, turns: 1.08, open: MARK_OPEN});
  const arm = r * reach;
  const wobble = (index: number): number => (unit(seed + 13 * (boil + 1), index) * 2 - 1) * r * 0.05;
  const strokes: Array<[Point, Point]> =
    type === 'ok'
      ? [
          [{x: half - arm * 0.95, y: half + wobble(1)}, {x: half - arm * 0.25, y: half + arm * 0.7}],
          [{x: half - arm * 0.25, y: half + arm * 0.7}, {x: half + arm, y: half - arm * 0.75 + wobble(2)}],
        ]
      : [
          [{x: half - arm * 0.75, y: half - arm * 0.75 + wobble(1)}, {x: half + arm * 0.75, y: half + arm * 0.75}],
          [{x: half + arm * 0.75 + wobble(2), y: half - arm * 0.75}, {x: half - arm * 0.75, y: half + arm * 0.75}],
        ];
  const ink = Math.max(inkOf.least, r * inkOf.share);
  return (
    <>
      <path d={disc({x: half, y: half}, r, seed, boil)} fill={fills ? color : theme.chip} opacity={fills ? clamp01(shown * 1.6) : undefined} />
      <path d={ring.d} fill="none" stroke={fills ? fills.outline : color} strokeWidth={ringWidth} strokeLinecap="round" {...drawn(ring, clamp01(shown * 1.2))} />
      {strokes.map(([a, b], index) => {
        const d = handDash(a, b, (index === 0 ? 1 : -1) * 1.2);
        const stroke = {d, length: Math.hypot(b.x - a.x, b.y - a.y) * 1.02};
        // The second stroke follows the first, as a hand writes them.
        const share = clamp01((shown - 0.15 - 0.3 * index) / 0.4);
        return share > 0.002 ? <path key={index} d={d} fill="none" stroke={fills ? theme.onColor : color} strokeWidth={ink} strokeLinecap="round" {...drawn(stroke, share)} /> : null;
      })}
    </>
  );
};

/**
 * A padlock, as a stamp draws it in a square of `2 * half` px round (`half`, `half`): its body, its keyhole, and its
 * shackle, which is lifted and swung open about its right foot as `open` goes from 0 to 1. Lengths are shares of
 * `half`, so that it grows with the stamp; all of it stays inside the ring a stamp is circled with (`PADLOCK_REACH`).
 */
export const PADLOCK = {
  /** The body: half its width, and where its top and bottom are below the middle. */
  body: {half: 0.45, top: -0.02, bottom: 0.56},
  /** The shackle: its legs stand this far either side of the middle, and its arch rises to `top`. */
  shackle: {legs: 0.27, top: -0.52},
  /** How high the shackle of an open padlock is lifted, and how far it swings, in degrees, about its right foot. */
  lift: 0.2,
  swing: 25,
  /** How wide its strokes are. */
  stroke: 0.12,
} as const;

/** Where the shackle of a padlock runs, as a share of `half` from the middle, `open` of the way open: up its left leg, over its arch, down its right leg. */
export function shacklePoints(open: number): Point[] {
  const {legs, top} = PADLOCK.shackle;
  const foot = PADLOCK.body.top + 0.04;
  const centre = top + legs;
  const points: Point[] = [{x: -legs, y: foot}, {x: -legs, y: centre}];
  for (let k = 1; k < 12; k++) {
    const a = Math.PI + (k / 12) * Math.PI;
    points.push({x: legs * Math.cos(a), y: centre + legs * Math.sin(a)});
  }
  points.push({x: legs, y: centre}, {x: legs, y: foot});
  // Lifted, then swung open about its right foot: turned clockwise on the board, so that the left leg comes up out of
  // the body and the arch leans over to the right.
  const turn = (PADLOCK.swing * Math.PI * clamp01(open)) / 180;
  const lift = PADLOCK.lift * clamp01(open);
  const pivot = {x: legs, y: foot};
  return points.map((p) => {
    const dx = p.x - pivot.x;
    const dy = p.y - pivot.y;
    return {x: pivot.x + dx * Math.cos(turn) - dy * Math.sin(turn), y: pivot.y + dx * Math.sin(turn) + dy * Math.cos(turn) - lift};
  });
}

/** A padlock written with a marker of `color` on a dot of clean board and circled, as a tick is, `open` of the way open. */
const PadlockInk: React.FC<{half: number; shown: number; open: number; color: string; seed: number; boil: number}> = ({half, shown, open, color, seed, boil}) => {
  // The ring and the dot of board under it are a tick's (see `MarkInk`), so a padlock stands where a tick would.
  const ringWidth = 3;
  const r = (half - ringWidth / 2 - 0.5) / (1 + MARK_OPEN * 0.7 + MARK_WAVER);
  const ring = handRing({x: half, y: half}, r, {seed, boil, turns: 1.08, open: MARK_OPEN});
  const at = (p: Point): Point => ({x: half + p.x * half, y: half + p.y * half});
  const wobble = (index: number): number => (unit(seed + 13 * (boil + 1), index) * 2 - 1) * half * 0.015;
  const {body} = PADLOCK;
  const corners = [at({x: -body.half, y: body.top}), at({x: body.half, y: body.top}), at({x: body.half, y: body.bottom}), at({x: -body.half, y: body.bottom})].map((p, index) => ({x: p.x + wobble(2 * index), y: p.y + wobble(2 * index + 1)}));
  const shackle = shacklePoints(open).map(at);
  const width = Math.max(2.4, half * PADLOCK.stroke);
  const d = (points: readonly Point[], closed: boolean): string => `${points.map((p, index) => `${index === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')}${closed ? ' Z' : ''}`;
  const drawnIn = clamp01((shown - 0.15) / 0.5);
  return (
    <>
      <path d={disc({x: half, y: half}, r, seed, boil)} fill={theme.chip} />
      <path d={ring.d} fill="none" stroke={color} strokeWidth={ringWidth} strokeLinecap="round" {...drawn(ring, clamp01(shown * 1.2))} />
      <g opacity={drawnIn}>
        <path d={d(shackle, false)} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
        <path d={d(corners, true)} fill={theme.chip} stroke={color} strokeWidth={width} strokeLinejoin="round" />
        <circle cx={(half).toFixed(1)} cy={(half + 0.24 * half).toFixed(1)} r={(0.08 * half).toFixed(2)} fill={color} />
      </g>
    </>
  );
};

/**
 * The tick or cross a message leaves, or a stamp that stays by a box: written with a marker of its colour on a dot of
 * clean board and circled, the strokes drawn in as it lands. A padlock, closed or open, is drawn in the green of
 * what is safe: a locked message is no failure. All of it inside the square the layout gives the mark at this size.
 */
export const SketchMark: React.FC<MarkProps> = ({type, strength, box, seed, open, big}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  // A large padlock says it from across the room: closed in red, open in green.
  const color = type === 'fail' || (big && type === 'locked') ? theme.fail : theme.ok;
  const half = Math.min(box.w, box.h) / 2;
  const shown = markShown(strength);
  return (
    <svg width={2 * half} height={2 * half} viewBox={`0 0 ${2 * half} ${2 * half}`} style={{position: 'absolute', left: box.cx - half, top: box.cy - half, opacity: shown}}>
      {type === 'ok' || type === 'fail' ? (
        <MarkInk type={type} half={half} shown={shown} color={color} ringWidth={3} arm={0.5} ink={{share: 0.2, least: 3}} seed={seed} boil={boil} solid />
      ) : (
        <PadlockInk half={half} shown={shown} open={type === 'unlocked' ? (open ?? 1) : 0} color={color} seed={seed} boil={boil} />
      )}
    </svg>
  );
};

/** The marker round a box's port. */
const PORT_LOOP: LoopStyle = {width: 4.5, bow: 0.5, jitter: 0.5, overshoot: 16, close: 0.4};

/** A socket on the foot of a box (`port`, style 2): a slip of clean board ringed in the port's colour, its word, two slots. */
export const SketchPort: React.FC<PortProps> = ({box, text, color, appear, dim, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const grow = 0.6 + 0.4 * Math.min(1.1, appear);
  const ring = insideLoop(box.w, box.h, {...PORT_LOOP, seed, boil, radius: 16});
  return (
    <svg width={box.w} height={box.h} viewBox={`0 0 ${box.w} ${box.h}`} style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, overflow: 'visible', opacity: clamp01(appear * 1.6) * dimTo(dim, 0.6)}}>
      <g transform={`translate(${(box.w / 2).toFixed(1)} ${(box.h / 2).toFixed(1)}) scale(${grow.toFixed(3)}) translate(${(-box.w / 2).toFixed(1)} ${(-box.h / 2).toFixed(1)})`}>
        <path d={sheet(box.w, box.h, seed, boil, 16)} fill={theme.chip} />
        <path d={ring.d} fill="none" stroke={color} strokeWidth={PORT_LOOP.width} strokeLinecap="round" strokeLinejoin="round" />
        <Words text={text} cx={box.w / 2} cy={box.h / 2 - 4} set={handSetting(text, PORT.fontSize, 'mono', 700)} color={theme.text} />
        {[0.38, 0.62].map((at) => (
          <path key={at} d={`M ${(box.w * at).toFixed(1)} ${(box.h - 13).toFixed(1)} l 0 6`} stroke={color} strokeWidth={6} strokeLinecap="round" />
        ))}
      </g>
    </svg>
  );
};

/** A big keyword or number on the whiteboard: a highlighter swiped across the middle of the stage, the word written large over it in marker. */
export const SketchBigWord: React.FC<BigWordProps> = ({box, text, size, color, scale, opacity, seed}) => {
  const frame = useCurrentFrame();
  const face = faceFor(text, 'heavy');
  const swipe = {width: box.w - 0.04 * size, height: 0.56 * size};
  // The handwriting's capitals and digits, centred in the box.
  const baseline = box.h / 2 + 0.35 * size;
  return (
    <div
      data-big-word="true"
      style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, width: box.w, height: box.h, transform: `scale(${scale.toFixed(4)})`, opacity: Number(opacity.toFixed(4))}}
    >
      <svg width={box.w} height={box.h} viewBox={`0 0 ${box.w.toFixed(2)} ${box.h.toFixed(2)}`} style={{overflow: 'visible'}}>
        <path
          transform={`translate(${((box.w - swipe.width) / 2).toFixed(2)} ${(baseline - 0.46 * size).toFixed(2)})`}
          d={handHighlight(swipe.width, swipe.height, {seed, boil: boilOf(frame), slant: swipe.height * 0.3, bow: 3, jitter: 1.6})}
          fill={theme.highlighter.color}
          opacity={theme.highlighter.strength}
        />
        <text x={box.w / 2} y={baseline} textAnchor="middle" fontFamily={face.family} fontWeight={face.weight} fontSize={fitFontSize(text, box.w - 0.3 * size, size, face.metrics)} fill={color} style={{whiteSpace: 'pre'}}>
          {text}
        </text>
      </svg>
    </div>
  );
};
