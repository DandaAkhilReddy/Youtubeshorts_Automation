import React from 'react';
import {clamp01, easeOut, ramp} from '../../kit/anim';
import {makeCurve} from '../../kit/geometry';
import {fitFontSize, textWidth} from '../../kit/text';
import type {Tempo} from '../../templates';
import {theme} from '../../theme';
import type {ChapterCardProps} from '../types';
import {faceFor} from './faces';
import {boilOf, drawn, handCurve, handRing} from './hand';

/**
 * The ring round the number: how wide, how heavy, and the number in it as a share of its width; and how far past one
 * turn the marker runs and how much it opens out as it goes, less than on a small ring, where an overlap this large
 * would read as a second stroke.
 */
const RING = 230;
const RING_STROKE = 6;
const NUMBER = 0.52;
const RING_TURNS = 1.04;
const RING_OPEN = 0.04;
/** The title under it: as large as this, and smaller only to fit the stage with this much room each side. */
const TITLE_MOST = 96;
const TITLE_LEAST = 48;
const TITLE_SIDE = 40;
/**
 * From the ring down to the title's baseline, and from the baseline down to the line under it, in em of the title:
 * the title's capitals stand clear of the ring by about four tenths of an em.
 */
const TITLE_DROP = 1.15;
const UNDER_DROP = 0.3;
const UNDER_WIDTH = 6;
/**
 * When each part starts to be written, in frames of the card, how long the title takes, and how long after its first
 * letter the line under it starts, as a section line of the header is underlined. The number and the title come in
 * while the ring is still being drawn, so that the whole card stands for most of a second before it is wiped.
 */
const NUMBER_FROM = 4;
const TITLE_FROM = 4;
const TITLE_FRAMES = 14;
const UNDER_AFTER = 4;

/** Where the card's ring, title and line go on the stage, in px of a Short's frame. */
export function sketchChapterCardLayout(box: ChapterCardProps['box'], title: string) {
  const face = faceFor(title, 'heavy');
  const size = Math.max(TITLE_LEAST, Math.floor(fitFontSize(title, box.width - 2 * TITLE_SIDE, TITLE_MOST, face.metrics)));
  const width = textWidth(title, size, face.metrics);
  const cx = box.x + box.width / 2;
  // The ring and the title together, a little above the middle of the stage, where the eye goes first.
  const block = RING + TITLE_DROP * size + UNDER_DROP * size + UNDER_WIDTH;
  const top = box.y + (box.height - block) / 2 - 0.06 * box.height;
  const ring = {x: cx, y: top + RING / 2};
  const baseline = top + RING + TITLE_DROP * size;
  const underY = baseline + UNDER_DROP * size;
  return {face, size, width, ring, baseline, under: {from: {x: cx - width / 2 - 6, y: underY + 2}, to: {x: cx + width / 2 + 10, y: underY - 2}}};
}

/**
 * How far each part of a card is drawn at a frame of it, 0 to 1: the ring, the number in it, the title (how much of it
 * is uncovered from its first letter), the line under the title, and how strong the whole card is (`shown`, which
 * falls to nothing over its last frames, as a scene leaves the board). Pure: a function of the frame and the tempo.
 */
export function sketchChapterCardAt(frame: number, durationInFrames: number, tempo: Tempo): {ring: number; number: number; title: number; line: number; shown: number} {
  // Gone by the last frame of the card, so that the chapter after it starts on a clean board.
  const leave = tempo.change.leave;
  return {
    ring: easeOut(ramp(frame, 0, tempo.draw)),
    number: easeOut(ramp(frame, NUMBER_FROM, tempo.board?.enter.ink ?? 6)),
    title: clamp01(ramp(frame, TITLE_FROM, TITLE_FRAMES)),
    line: easeOut(ramp(frame, TITLE_FROM + UNDER_AFTER, tempo.board?.underline ?? tempo.draw)),
    shown: 1 - ramp(frame, durationInFrames - leave, leave - 1),
  };
}

/**
 * The card between two chapters of a lesson, written on the board by hand: the chapter's number circled in the
 * colour the video leads with, its title written in under it from the left, and a marker line drawn under the title.
 * It is drawn in over the first frames of the card, at the board's tempo, and wiped over its last, as a scene leaves
 * the board, so the chapter starts on a clean board.
 */
export const SketchChapterCard: React.FC<ChapterCardProps> = ({box, number, title, frame, durationInFrames, accent, seed}) => {
  if (frame < 0 || frame >= durationInFrames) return null;
  const at = sketchChapterCardAt(frame, durationInFrames, theme.tempo);
  if (at.shown <= 0.001) return null;
  const boil = boilOf(frame);
  const layout = sketchChapterCardLayout(box, title);
  const ring = handRing(layout.ring, (RING / 2 - RING_STROKE) / (1 + RING_OPEN), {seed: seed + 3, boil, turns: RING_TURNS, open: RING_OPEN});
  const numberFace = faceFor(number, 'heavy');
  const numberSize = NUMBER * RING;
  const written = at.title;
  const u = layout.under;
  const under = handCurve(makeCurve(u.from, {x: (2 * u.from.x + u.to.x) / 3, y: u.from.y}, {x: (u.from.x + 2 * u.to.x) / 3, y: u.to.y}, u.to), {seed: seed + 7, boil, bow: 3, jitter: 0.8});
  const room = {up: 1.05 * layout.size, down: 0.4 * layout.size, side: 12};
  const left = layout.ring.x - layout.width / 2;
  // Nothing of a line is drawn before it starts: a dash of no length would still leave the dot of its round cap.
  const ringDrawn = at.ring;
  const lineDrawn = at.line;
  return (
    <svg width={box.width} height={box.height} viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} style={{position: 'absolute', left: box.x, top: box.y, overflow: 'visible'}} opacity={Number(at.shown.toFixed(4))}>
      {ringDrawn > 0.001 ? <path d={ring.d} fill="none" stroke={accent} strokeWidth={RING_STROKE} strokeLinecap="round" {...drawn(ring, ringDrawn)} /> : null}
      <text
        x={layout.ring.x}
        y={layout.ring.y + 0.35 * numberSize}
        textAnchor="middle"
        fontFamily={numberFace.family}
        fontWeight={numberFace.weight}
        fontSize={numberSize}
        fill={accent}
        opacity={Number(at.number.toFixed(4))}
      >
        {number}
      </text>
      {/* Drawn before the title, so that where the line runs under a descender the letter stays whole. */}
      {lineDrawn > 0.001 ? <path d={under.d} fill="none" stroke={accent} strokeWidth={UNDER_WIDTH} strokeLinecap="round" {...drawn(under, lineDrawn)} /> : null}
      {written > 0.001 ? (
        // Written in from its first letter: a nested <svg> shows only what is inside its own box, so widening it uncovers the line.
        <svg x={left - room.side} y={layout.baseline - room.up} width={written >= 0.999 ? layout.width + 2 * room.side + layout.size : (layout.width + 2 * room.side) * written} height={room.up + room.down} overflow="hidden">
          <text x={room.side} y={room.up} fontFamily={layout.face.family} fontWeight={layout.face.weight} fontSize={layout.size} fill={theme.text}>
            {title}
          </text>
        </svg>
      ) : null}
    </svg>
  );
};
