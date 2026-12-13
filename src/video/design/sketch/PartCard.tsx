import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {textWidth} from '../../kit/text';
import {theme} from '../../theme';
import type {CardLineProps, PartCardProps} from '../types';
import {faceFor, handAlike, type HandSetting} from './faces';
import {boilOf, drawn, handHighlight, handRing} from './hand';
import {MIDDLE, MarkInk, insideLoop} from './Writing';

/*
 * A card of the agenda or the recap on the whiteboard: one pass of the board's marker round it, the number of its
 * part circled in the colour the video leads with, and its title written by hand after it. On an agenda card a
 * highlighter is pulled across the title once the list is complete; on a recap card a green tick is drawn at the
 * right and what to remember is written under the title. Everything stays inside the card's box, and every line is
 * written no wider than the layout measured it (`handAlike`).
 */

/** The outline: the marker the board's lines are drawn with, run on past where it started. */
export const CARD_OUTLINE = {width: 3.4, bow: 1.8, jitter: 0.7, overshoot: 40, close: 1.8, radius: 26} as const;
/** The ring round the number: its marker, and how far it opens out and wavers as it is drawn (see `handRing`). */
const RING = {width: 4, open: 0.08, waver: 0.035} as const;
/** The number is written this share of its ring's width high. */
const NUMBER = 0.5;
/** How far above its baseline the middle of a number sits, in em: half a digit's height. */
const DIGIT_MIDDLE = 0.35;
/** The highlighter: how far it reaches past each end of the title, how tall it is in em of the title, and the room its uneven edges are given. */
export const SWEEP = {reach: 10, height: 1.02, room: 6} as const;
/** The tick: its ring, and its two strokes as a share of the ring's radius. */
const TICK = {ringWidth: 3.4, arm: 0.5, ink: {share: 0.2, least: 3.4}} as const;
/** Room a written line's box keeps beside its letters, and above and below its middle in em: nothing of a letter is cut. */
const LINE_ROOM = {side: 6, reach: 1} as const;

/** The handwriting of the titles of a stack, and of its second lines: one size for each kind (`handAlike`). */
export const cardSetting = (line: CardLineProps, alike: readonly string[]): HandSetting => handAlike(line.text, line.size, 'latin', 700, alike);

/**
 * A line written from left to right, in the card's own coordinates: `shown` of it, from its first letter. A nested
 * <svg> shows only what is inside its own box, so widening that box uncovers the line.
 */
const Written: React.FC<{x: number; cy: number; text: string; set: HandSetting; color: string; shown: number}> = ({x, cy, text, set, color, shown}) => {
  if (shown <= 0.001) return null;
  const width = textWidth(text, set.size, set.metrics) + 2 * LINE_ROOM.side;
  const reach = LINE_ROOM.reach * set.size;
  return (
    <svg x={x - LINE_ROOM.side} y={cy - reach} width={shown >= 0.999 ? width + set.size : width * clamp01(shown)} height={2 * reach} overflow="hidden">
      <text x={LINE_ROOM.side} y={reach + MIDDLE * set.size} fontFamily={set.family} fontWeight={set.weight} fontSize={set.size} fill={color} style={{whiteSpace: 'pre'}}>
        {text}
      </text>
    </svg>
  );
};

export const SketchPartCard: React.FC<PartCardProps> = ({box, ring, tick, number, title, second, alike, draw, write, secondShown, sweep, ticked, strength, whole, accent, seed}) => {
  const frame = useCurrentFrame();
  if (draw <= 0.001) return null;
  const boil = boilOf(frame);
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  const outline = insideLoop(box.w, box.h, {...CARD_OUTLINE, seed, boil});

  // The largest ring whose stroke, opened out and wavering, stays inside its square.
  const half = Math.min(ring.w, ring.h) / 2;
  const radius = (half - RING.width / 2 - 0.5) / (1 + RING.open * 0.7 + RING.waver);
  const circle = handRing({x: ring.cx - left, y: ring.cy - top}, radius, {seed: seed + 3, boil, turns: 1.1, open: RING.open});
  const numberFace = faceFor(number, 'heavy');
  const numberSize = NUMBER * 2 * half;

  const titleSet = cardSetting(title, alike.titles);
  const secondSet = second ? cardSetting(second, alike.seconds) : null;
  const titleX = title.x - left;
  const titleY = title.cy - top;
  const across = textWidth(title.text, titleSet.size, titleSet.metrics) + 2 * SWEEP.reach;
  const band = SWEEP.height * titleSet.size;
  const tickHalf = tick ? Math.min(tick.w, tick.h) / 2 : 0;

  return (
    // On a board the card comes whole: it fades in and rises a little into its place, inside its own layer.
    <svg
      width={box.w}
      height={box.h}
      viewBox={`0 0 ${box.w} ${box.h}`}
      style={{position: 'absolute', left, top, opacity: whole ? Number((clamp01(strength) * clamp01(whole.opacity)).toFixed(4)) : clamp01(strength), ...(whole && whole.rise > 0.0005 ? {transform: `translateY(${(whole.rise * box.h).toFixed(2)}px)`} : {})}}
    >
      <path d={outline.d} fill="none" stroke={theme.line} strokeWidth={CARD_OUTLINE.width} strokeLinecap="round" strokeLinejoin="round" {...drawn(outline, draw)} />
      {write > 0.001 ? (
        <>
          <path d={circle.d} fill="none" stroke={accent} strokeWidth={RING.width} strokeLinecap="round" {...drawn(circle, clamp01(write * 1.2))} />
          <text
            x={ring.cx - left}
            y={ring.cy - top + DIGIT_MIDDLE * numberSize}
            textAnchor="middle"
            fontFamily={numberFace.family}
            fontWeight={numberFace.weight}
            fontSize={numberSize}
            fill={accent}
            opacity={clamp01(write * 2)}
          >
            {number}
          </text>
        </>
      ) : null}
      {/* The highlighter is under the title, as its ink is under what it marks: a little of the board shows through. */}
      {sweep > 0.001 ? (
        <svg x={titleX - SWEEP.reach} y={titleY - band / 2 - SWEEP.room} width={across * clamp01(sweep)} height={band + 2 * SWEEP.room} overflow="hidden" opacity={theme.highlighter.strength}>
          <path transform={`translate(0 ${SWEEP.room})`} d={handHighlight(across, band, {seed: seed + 17, boil, slant: band * 0.32, bow: 1.8, jitter: 1.3})} fill={theme.highlighter.color} />
        </svg>
      ) : null}
      <Written x={titleX} cy={titleY} text={title.text} set={titleSet} color={theme.text} shown={write} />
      {second && secondSet ? (
        whole ? (
          <g opacity={Number(clamp01(whole.second).toFixed(4))}>
            <Written x={second.x - left} cy={second.cy - top} text={second.text} set={secondSet} color={theme.textDim} shown={secondShown} />
          </g>
        ) : (
          <Written x={second.x - left} cy={second.cy - top} text={second.text} set={secondSet} color={theme.textDim} shown={secondShown} />
        )
      ) : null}
      {tick && ticked > 0.001 && whole ? (
        // On a board the tick is whole: it fades in and grows to its size about its middle, never past it.
        <g transform={`translate(${(tick.cx - left).toFixed(1)} ${(tick.cy - top).toFixed(1)}) scale(${Math.min(1, whole.tick.scale).toFixed(4)}) translate(${(-tickHalf).toFixed(1)} ${(-tickHalf).toFixed(1)})`} opacity={Number(clamp01(whole.tick.opacity).toFixed(4))}>
          <MarkInk type="ok" half={tickHalf} shown={1} color={theme.ok} ringWidth={TICK.ringWidth} arm={TICK.arm} ink={TICK.ink} seed={seed + 11} boil={boil} />
        </g>
      ) : tick && ticked > 0.001 ? (
        <g transform={`translate(${(tick.cx - left - tickHalf).toFixed(1)} ${(tick.cy - top - tickHalf).toFixed(1)})`}>
          <MarkInk type="ok" half={tickHalf} shown={clamp01(ticked)} color={theme.ok} ringWidth={TICK.ringWidth} arm={TICK.arm} ink={TICK.ink} seed={seed + 11} boil={boil} />
        </g>
      ) : null}
    </svg>
  );
};
