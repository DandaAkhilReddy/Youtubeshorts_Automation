import React from 'react';
import {useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../../core/constants';
import type {HeaderProps} from '../../chrome/Header';
import {clamp01} from '../../kit/anim';
import {makeCurve} from '../../kit/geometry';
import {seedOf} from '../../kit/seed';
import {fitFontSize, textWidth} from '../../kit/text';
import {HEADER, theme} from '../../theme';
import {faceFor} from './faces';
import {boilOf, handCurve, handRing, revealPattern} from './hand';

/** Largest size of the title. */
const TITLE_MAX = 92;
/** The episode number, and the ring drawn round it: as tall as a capital of the title, never wider than `RING_MOST`. */
const NUMBER_SIZE = 46;
const RING_H = 84;
const RING_PAD = 38;
const RING_MOST = 104;
/** Between the ring and the title. */
const GAP = 22;
/** A ring opens out as it is drawn and wavers (see `handRing`): this keeps its widest point inside the header. */
const RING_SPREAD = 1.12;
const RING_INSET = 4;
/** The area of system design: small, and never as large as the title over it. */
const TOPIC_MAX = 34;
/** The underline of a short title still runs this share of the way across: it is the progress line. */
const UNDER_LEAST = 0.62;
/** The channel's mark, at the right end of the topic line: never larger than this, never smaller than `MARK_LEAST`. */
const MARK_MOST = 28;
const MARK_LEAST = 18;
/** Between the topic and the mark. */
const MARK_GAP = 24;

/**
 * The heading of the whiteboard, written by hand: the episode number circled at the left, the title on one line
 * after it, and under the title a marker line that is drawn from left to right over the whole video, so how far
 * it has got is how far the video has got. Under that, the area of system design the video belongs to, in small
 * blue handwriting. All of it is on the board from the first frame.
 */
export const SketchHeader: React.FC<HeaderProps> = ({kicker, title, episode, accent, watermark = null}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const seed = seedOf(title);

  const number = episode === null ? null : String(episode);
  const numberFace = number ? faceFor(number, 'heavy') : null;
  // A long number is written smaller rather than given a wider ring, so that the title keeps its room.
  const numberSize = number && numberFace ? Math.min(NUMBER_SIZE, fitFontSize(number, RING_MOST - RING_PAD, NUMBER_SIZE, numberFace.metrics)) : 0;
  const ringW = number && numberFace ? Math.max(RING_H, textWidth(number, numberSize, numberFace.metrics) + RING_PAD) : 0;
  const left = number ? RING_INSET + ringW + GAP : 0;

  const titleFace = faceFor(title, 'heavy');
  const fontSize = Math.floor(fitFontSize(title, HEADER.width - left - 8, TITLE_MAX, titleFace.metrics));
  const titleWidth = textWidth(title, fontSize, titleFace.metrics);
  const baseline = Math.round(0.86 * fontSize + 6);

  // The underline runs a little past both ends of the title, rising slightly, as a quick hand line does.
  const underY = baseline + 0.17 * fontSize + 6;
  const from = {x: Math.max(4, left - 6), y: underY + 2};
  const to = {x: Math.min(HEADER.width - 4, left + Math.max(titleWidth + 18, UNDER_LEAST * (HEADER.width - left))), y: underY - 3};
  const under = handCurve(makeCurve(from, {x: from.x + (to.x - from.x) / 3, y: from.y + 1}, {x: from.x + ((to.x - from.x) * 2) / 3, y: to.y + 1}, to), {seed, boil, bow: 4, jitter: 0.8});
  const progress = clamp01(frame / (TOTAL_FRAMES - 1));

  const ringCy = Math.max(RING_H / 2 + 3, baseline - 0.36 * fontSize);
  const ringCx = RING_INSET + ringW / 2;
  const ring = number ? handRing({x: ringCx, y: ringCy}, ringW / 2 / RING_SPREAD, {seed: seed + 3, boil, turns: 1.12, open: 0.1, squash: RING_H / ringW}) : null;

  const topicFace = kicker ? faceFor(kicker, 'latin') : null;
  const topicSize = kicker && topicFace ? Math.min(TOPIC_MAX, 0.75 * fontSize, fitFontSize(kicker, HEADER.width - left - 8, TOPIC_MAX, topicFace.metrics)) : 0;
  const topicBaseline = underY + 14 + topicSize;

  // The channel's mark is written in grey at the right end of the topic line, in what room the topic leaves.
  const markFace = watermark ? faceFor(watermark, 'latin') : null;
  const topicEnd = kicker && topicFace ? left + 2 + textWidth(kicker, topicSize, topicFace.metrics) : left;
  const markRoom = HEADER.width - 4 - (topicEnd + MARK_GAP);
  const markSize = watermark && markFace ? Math.min(MARK_MOST, topicSize || MARK_MOST, fitFontSize(watermark, markRoom, MARK_MOST, markFace.metrics)) : 0;
  const showMark = watermark !== null && markFace !== null && markSize >= MARK_LEAST;

  return (
    <svg
      width={HEADER.width}
      height={HEADER.height}
      viewBox={`0 0 ${HEADER.width} ${HEADER.height}`}
      style={{position: 'absolute', left: HEADER.x, top: HEADER.y, overflow: 'visible'}}
    >
      {ring && number && numberFace ? (
        <g>
          <path d={ring.d} fill="none" stroke={theme.text} strokeWidth={5} strokeLinecap="round" />
          <text x={ringCx} y={ringCy + numberSize * 0.36} textAnchor="middle" fontFamily={numberFace.family} fontWeight={numberFace.weight} fontSize={numberSize} fill={theme.text}>
            {number}
          </text>
        </g>
      ) : null}
      {/* Drawn before the title, so that where the line runs under a descender the letter stays whole. */}
      {progress > 0.001 ? (
        <path
          d={under.d}
          fill="none"
          stroke={accent}
          strokeWidth={6}
          strokeLinecap="round"
          strokeDasharray={progress >= 0.999 ? undefined : revealPattern(under.length * progress, under.length, null, 0)}
        />
      ) : null}
      <text x={left} y={baseline} fontFamily={titleFace.family} fontWeight={titleFace.weight} fontSize={fontSize} fill={theme.text}>
        {title}
      </text>
      {kicker && topicFace ? (
        <text x={left + 2} y={topicBaseline} fontFamily={topicFace.family} fontWeight={topicFace.weight} fontSize={topicSize} fill={accent}>
          {kicker}
        </text>
      ) : null}
      {showMark && markFace ? (
        <text x={HEADER.width - 4} y={kicker ? topicBaseline : underY + 14 + markSize} textAnchor="end" fontFamily={markFace.family} fontWeight={markFace.weight} fontSize={markSize} fill={theme.textDim}>
          {watermark}
        </text>
      ) : null}
    </svg>
  );
};
