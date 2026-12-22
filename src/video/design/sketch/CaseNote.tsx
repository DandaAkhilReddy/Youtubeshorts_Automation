import React from 'react';
import {useCurrentFrame} from 'remotion';
import {NOTE_ROOM, type CaseNoteLayout, type CaseNoteState} from '../../chrome/caseNote';
import {clamp01, easeIn} from '../../kit/anim';
import {makeCurve, type Box} from '../../kit/geometry';
import {unit} from '../../kit/seed';
import {COLOR_HEX, theme, type Rect} from '../../theme';
import type {CaseNoteProps} from '../types';
import {faceFor} from './faces';
import {boilOf, drawn, handCurve, handDash, handHighlight} from './hand';
import {paperShadow} from './Sticky';
import {insideLoop} from './Writing';

/** Where a handwritten line's baseline sits below the middle of its line, in em: its capitals and descenders centred. */
const BASELINE = 0.3;
/** The highlighter under a word of a question written whole: from this far above its baseline to this far below, and past each end, in em. */
const HIGHLIGHT = {above: 0.68, below: 0.16, reach: 0.12} as const;
/** Room round a pull of the highlighter for the waver of its edges, in px. */
const WAVER = 6;
/** The most the note is tilted, in degrees, and how far it lifts as it lands and leaves, in px. */
const TILT_MOST = 0.6;
const LIFT = 6;
/** How much larger it is as it lands, and smaller as it leaves. */
const LANDING_SCALE = 0.012;
const LEAVING_SCALE = 0.02;

/**
 * Where the paper of a case note is at one moment: its rectangle as it grows, and how it is turned, scaled and lifted
 * about the middle of its top edge as it lands and leaves. Everything written on it moves with it. Its four corners
 * stay inside `caseNoteReach(layout)` (tests/scenes/caseNote.test.ts turns them and checks).
 */
export function sketchNotePlacement(layout: CaseNoteLayout, state: Pick<CaseNoteState, 'landed' | 'gone' | 'height'>, seed: number): {paper: Rect; tilt: number; scale: number; lift: number; opacity: number} {
  const {paper, grown} = layout;
  const height = state.height;
  // A slight slant of its own, smaller on a wide note, so that its corners stay in the room kept round it.
  const room = Math.min(NOTE_ROOM.top - LIFT, NOTE_ROOM.bottom - LANDING_SCALE * (grown ?? paper).height) / (paper.width / 2);
  const most = Math.min(TILT_MOST, (Math.asin(Math.max(0, Math.min(1, room))) * 180) / Math.PI);
  const tilt = -most * (0.45 + 0.55 * unit(seed, 3));
  const landing = 1 - clamp01(state.landed);
  const leaving = easeIn(clamp01(state.gone));
  return {
    paper: {...paper, height},
    tilt,
    scale: 1 + LANDING_SCALE * landing - LEAVING_SCALE * leaving,
    lift: LIFT * Math.max(landing, leaving),
    opacity: clamp01(state.landed) * (1 - leaving),
  };
}

/** A word or a line written in from its first letter: what the marker has written of it so far, as a clip widening from the left. */
const Writing: React.FC<{text: string; x: number; cy: number; width: number; size: number; shown: number; color: string; slant?: number}> = ({text, x, cy, width, size, shown, color, slant = 0}) => {
  if (shown <= 0.001) return null;
  const face = faceFor(text, 'heavy');
  const pad = 0.2 * size;
  const top = cy - 0.75 * size;
  const height = 1.5 * size;
  const baseline = cy + BASELINE * size;
  return (
    // Uncovered from the left: a nested <svg> shows only what is inside its own box, so widening it writes the word.
    <svg x={x - pad} y={top} width={(width + 2 * pad) * (shown >= 0.999 ? 1 : clamp01(shown))} height={height} overflow="hidden">
      <text
        x={pad}
        y={baseline - top}
        fontFamily={face.family}
        fontWeight={face.weight}
        fontSize={size}
        fill={color}
        style={{whiteSpace: 'pre'}}
        {...(slant ? {transform: `skewX(${slant}) translate(${(Math.tan((-slant * Math.PI) / 180) * (baseline - top)).toFixed(2)} 0)`} : {})}
      >
        {text}
      </text>
    </svg>
  );
};

/** One pull of the highlighter under a word, from left to right: what of it has been pulled so far, as a clip widening from the left. */
const Marked: React.FC<{x: number; cy: number; width: number; size: number; shown: number; seed: number; boil: number}> = ({x, cy, width, size, shown, seed, boil}) => {
  if (shown <= 0.001) return null;
  const across = width + 2 * HIGHLIGHT.reach * size;
  const height = (HIGHLIGHT.above + HIGHLIGHT.below) * size;
  const left = x - HIGHLIGHT.reach * size - WAVER;
  const top = cy + (BASELINE - HIGHLIGHT.above) * size - WAVER;
  return (
    <svg x={left} y={top} width={(across + 2 * WAVER) * clamp01(shown)} height={height + 2 * WAVER} overflow="hidden" data-note-highlight="true">
      <path
        transform={`translate(${WAVER} ${WAVER})`}
        d={handHighlight(across, height, {seed, boil, slant: height * 0.28, bow: 1.8, jitter: 1.2})}
        fill={theme.paper.highlight.color}
        opacity={theme.paper.highlight.strength}
      />
    </svg>
  );
};

/** A tick of green marker in `box`: a short stroke down, a long one up, drawn as `shown` goes from 0 to 1. */
const Tick: React.FC<{box: Box; shown: number; seed: number; boil: number}> = ({box, shown, seed, boil}) => {
  if (shown <= 0.001) return null;
  const x0 = box.cx - box.w / 2;
  const y0 = box.cy - box.h / 2;
  const wobble = (i: number): number => (unit(seed + 13 * (boil + 1), i) * 2 - 1) * 0.02 * box.w;
  const a = {x: x0 + 0.1 * box.w + wobble(1), y: y0 + 0.52 * box.h};
  const b = {x: x0 + 0.38 * box.w, y: y0 + 0.84 * box.h + wobble(2)};
  const c = {x: x0 + 0.9 * box.w + wobble(3), y: y0 + 0.12 * box.h};
  const first = {d: handDash(a, b, 1.2), length: Math.hypot(b.x - a.x, b.y - a.y)};
  const second = {d: handDash(b, c, -2), length: Math.hypot(c.x - b.x, c.y - b.y)};
  const split = 0.35;
  const width = Math.max(3.5, 0.12 * box.w);
  return (
    <g fill="none" stroke={theme.ok} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      <path d={first.d} {...drawn(first, clamp01(shown / split))} />
      {shown > split ? <path d={second.d} {...drawn(second, clamp01((shown - split) / (1 - split)))} /> : null}
    </g>
  );
};

/**
 * A case note on the whiteboard: our sticky note, pressed onto the top of the board at a slight slant, with the
 * question written on it in marker word by word as the voice says it, its key words in the blue marker. A question
 * written whole is on the note from the start, and a highlighter is pulled under each word as the voice says it. The
 * next case's note has "NEXT CASE" stamped
 * on it in red, circled. At the recap the note grows down into a prescription: a marker rule under the question, a
 * blue "Rx", a line for each of the recap's notes with a green tick before it, the doctor's signature in blue marker
 * with a flourish under it, and a green tick after the question. It lands from just above and leaves by lifting off.
 */
export const SketchCaseNote: React.FC<CaseNoteProps> = ({layout, state, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const place = sketchNotePlacement(layout, state, seed);
  if (place.opacity <= 0.001) return null;
  const {paper} = place;
  const ink = theme.paper.ink;
  const {question, stamp, rx} = layout;
  const words = question.lines.flatMap((line) => line.words.map((word) => ({...word, cy: line.cy})));
  const stampLoop = stamp ? insideLoop(stamp.box.w, stamp.box.h, {seed: seed + 5, boil, width: 2.6, bow: 0.8, jitter: 0.4, radius: 10, overshoot: 22, close: 0.8}) : null;
  const rule = rx ? handCurve(makeCurve({x: rx.rule.x0, y: rx.rule.y}, {x: (2 * rx.rule.x0 + rx.rule.x1) / 3, y: rx.rule.y + 1.5}, {x: (rx.rule.x0 + 2 * rx.rule.x1) / 3, y: rx.rule.y - 1.5}, {x: rx.rule.x1, y: rx.rule.y}), {seed: seed + 7, boil, bow: 2, jitter: 0.6}) : null;
  const sign = rx?.signature ?? null;
  const flourish = sign
    ? handCurve(
        makeCurve(
          {x: sign.box.cx - sign.box.w / 2, y: sign.box.cy + sign.box.h / 2 - 3},
          {x: sign.box.cx - sign.box.w / 6, y: sign.box.cy + sign.box.h / 2 + 2},
          {x: sign.box.cx + sign.box.w / 6, y: sign.box.cy + sign.box.h / 2 - 8},
          {x: sign.box.cx + sign.box.w / 2, y: sign.box.cy + sign.box.h / 2 - 5},
        ),
        {seed: seed + 11, boil, bow: 3, jitter: 0.6},
      )
    : null;
  return (
    <div
      data-case-note
      style={{
        position: 'absolute',
        left: paper.x,
        top: paper.y,
        width: paper.width,
        height: paper.height,
        transformOrigin: '50% 0%',
        transform: `translateY(${(-place.lift).toFixed(2)}px) rotate(${place.tilt.toFixed(3)}deg) scale(${place.scale.toFixed(4)})`,
        opacity: Number(place.opacity.toFixed(4)),
      }}
    >
      <div style={{position: 'absolute', inset: 0, background: theme.paper.fill, borderRadius: 3, boxShadow: `0 1px 1px ${paperShadow(0.18)}, 0 16px 14px -12px ${paperShadow(0.42)}`}} />
      <svg width={paper.width} height={paper.height} viewBox={`${paper.x} ${paper.y} ${paper.width} ${paper.height}`} style={{position: 'absolute', left: 0, top: 0}}>
        {stamp && stampLoop ? (
          <g opacity={Number(clamp01(state.stamp * 1.4).toFixed(4))} transform={`translate(${(stamp.box.cx - stamp.box.w / 2).toFixed(2)} ${(stamp.box.cy - stamp.box.h / 2).toFixed(2)})`}>
            <path d={stampLoop.d} fill="none" stroke={theme.fail} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" {...drawn(stampLoop, clamp01(state.stamp))} />
            <text x={stamp.box.w / 2} y={stamp.box.h / 2 + 0.36 * stamp.size} textAnchor="middle" fontFamily={theme.fontMono} fontWeight={700} fontSize={stamp.size} fill={theme.fail}>
              {stamp.text}
            </text>
          </g>
        ) : null}
        {state.marks
          ? words.map((word) => (
              <Marked key={`mark-${word.index}`} x={word.x} cy={word.cy} width={word.width} size={question.size} shown={state.marks![word.index] ?? 0} seed={seed + 101 + word.index} boil={boil} />
            ))
          : null}
        {words.map((word) => (
          <Writing key={word.index} text={word.text} x={word.x} cy={word.cy} width={word.width} size={question.size} shown={state.words[word.index] ?? 0} color={word.key ? theme.paper.mark : ink} />
        ))}
        {question.tick ? <Tick box={question.tick} shown={state.tick} seed={seed + 17} boil={boil} /> : null}
        {rx && rule && state.grown > 0.001 ? (
          <g>
            {state.rule > 0.001 ? <path d={rule.d} fill="none" stroke={ink} strokeOpacity={0.55} strokeWidth={2.5} strokeLinecap="round" {...drawn(rule, state.rule)} /> : null}
            <Writing text="Rx" x={rx.mark.box.cx - rx.mark.box.w / 2} cy={rx.mark.box.cy} width={rx.mark.box.w} size={rx.mark.size} shown={state.mark} color={theme.paper.mark} />
            {rx.lines.map((line, index) => (
              <g key={index}>
                <Tick box={line.tick} shown={state.lines[index]?.tick ?? 0} seed={seed + 23 + index} boil={boil} />
                <Writing text={line.text} x={line.x} cy={line.cy} width={line.width} size={rx.size} shown={state.lines[index]?.text ?? 0} color={line.color ? COLOR_HEX[line.color] : ink} />
              </g>
            ))}
            {sign ? <Writing text={sign.text} x={sign.box.cx - sign.box.w / 2} cy={sign.box.cy - 0.06 * sign.size} width={sign.box.w} size={sign.size} shown={clamp01(state.signature / 0.8)} color={theme.paper.mark} slant={-10} /> : null}
            {flourish && state.signature > 0.8 ? <path d={flourish.d} fill="none" stroke={theme.paper.mark} strokeWidth={2.6} strokeLinecap="round" {...drawn(flourish, clamp01((state.signature - 0.8) / 0.2))} /> : null}
          </g>
        ) : null}
      </svg>
    </div>
  );
};
