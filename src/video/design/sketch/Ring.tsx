import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {unit} from '../../kit/seed';
import {canDraw, fitFontSize, textWidth} from '../../kit/text';
import {mix} from '../../templates/surfaces';
import {TYPE, theme} from '../../theme';
import type {KeyLabelProps, TallyProps} from '../types';
import {HAND_LEAST, INK_REACH, handAlike, type HandSetting} from './faces';
import {boilOf, drawn, handDash} from './hand';
import {Words, cornerRadius, insideLoop, loopReach, sheet, wordsReach} from './Writing';

/*
 * The hash ring on the whiteboard: each key's label written in its colour and circled with the same marker, and
 * the count of keys that moved written in the middle of the ring.
 */

const HEX = /^#[0-9a-f]{6}$/i;
/** `mix` for six-digit hex colours, as every colour of a look is; anything else is left as it is. */
const tone = (a: string, b: string, t: number): string => (HEX.test(a) && HEX.test(b) ? mix(a, b, t) : a);

type LoopStyle = {width: number; bow: number; jitter: number; overshoot: number; close: number};

/**
 * The loop round a key, close and steady: a key's label leaves little room above and below its letters. It is gone
 * over a little bolder while the key is lit, where that still clears every letter.
 */
export const KEY_LOOP: LoopStyle = {width: 2.2, bow: 0.3, jitter: 0.3, overshoot: 18, close: 0.2};
export const KEY_LIT = 0.6;
const THIN_LOOP: LoopStyle = {width: 1.8, bow: 0.35, jitter: 0.3, overshoot: 14, close: 0.2};

/**
 * The loop for a key's label set as `set` in a box `h` tall, and how much bolder it may go while lit: laid out for
 * its boldest stroke, so that however lit, its ink stays in the box and a pixel clear of the highest and lowest
 * ink any text can have (`wordsReach`).
 */
export function keyLoop(h: number, set: HandSetting, text: string): {style: LoopStyle; lit: number} | null {
  const room = h / 2 - wordsReach(set, [text]);
  const bold = {...KEY_LOOP, width: KEY_LOOP.width + KEY_LIT};
  if (loopReach(bold) + 1 <= room) return {style: bold, lit: KEY_LIT};
  const plain = [KEY_LOOP, THIN_LOOP].find((loop) => loopReach(loop) + 1 <= room);
  return plain ? {style: plain, lit: 0} : null;
}

/**
 * A key's label: written in the key's colour on a patch of clean board and circled with the same marker, all of
 * it inside the box the layout placed it in. A key that is lit (highlighted, or flashing as it sets off for a new
 * owner) has its loop gone over, bolder, in the colour it lights up in. Nothing glows or swells: the box stays
 * the size the layout gave it. Its words are set like the other keys of the ring.
 */
export const SketchKeyLabel: React.FC<KeyLabelProps> = ({box, text, texts, color, ringColor, energy, appear, opacity, fontSize, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const set = handAlike(text, fontSize, 'mono', 700, texts);
  const lit = clamp01(energy);
  const loop = keyLoop(box.h, set, text);
  const across = textWidth(text, set.size, set.metrics);
  // Corners as round as a label's, or tighter where the letters come close to the ends of the box.
  const corner = loop ? cornerRadius(box.w, box.h, across, wordsReach(set, [text]), loop.style, box.h * 0.32) : box.h * 0.32;
  const ring = loop ? insideLoop(box.w, box.h, {...loop.style, seed, boil, radius: corner}) : null;
  const width = loop ? loop.style.width - loop.lit * (1 - lit) : 0;
  return (
    <svg width={box.w} height={box.h} viewBox={`0 0 ${box.w} ${box.h}`} style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, opacity}}>
      <path d={sheet(box.w, box.h, seed, boil, corner + 2)} fill={theme.chip} />
      {ring ? (
        <path d={ring.d} fill="none" stroke={lit > 0.01 ? tone(color, ringColor, lit) : color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" {...drawn(ring, clamp01(appear * 1.3))} />
      ) : null}
      <Words text={text} cx={box.w / 2} cy={box.h / 2} set={set} color={color} />
    </svg>
  );
};

/** Room the count keeps from the edges of its box, and between its two lines. */
const TALLY_MARGIN = 8;
const TALLY_GAP = 10;
/** The largest sizes of the count, of the total after it and of the words under it: those the first design sets them at. */
const COUNT_SIZE = 62;
const TOTAL_SIZE = 42;
const WORDS_SIZE = TYPE.small + 2;
/** How far the handwriting reaches above its baseline and below it, in em, whatever it writes. */
const ASCENT = INK_REACH.hand.up;
const DESCENT = INK_REACH.hand.down;
/** The underline under the count: how far below the baseline it runs, in em of the count, and its width. */
const UNDERLINE_DROP = 0.2;
const UNDERLINE = 3;

/** How the count is set: the sizes of its parts and the face, fitted to the room in the middle of the ring. */
export function tallySetting(moved: number, total: number, box: {w: number; h: number}): {family: string; weight: number; count: number; total: number; words: number; hand: boolean} {
  const face = theme.display;
  const room = box.w - 2 * TALLY_MARGIN;
  const count = String(moved);
  const rest = ` / ${total}`;
  const words = moved === 1 ? 'key moved' : 'keys moved';
  if (face && [count, rest, words].every((text) => canDraw(text, face.metrics))) {
    // The count and its total keep the proportion the first design gives them, shrunk together to fit across.
    const across = textWidth(count, COUNT_SIZE, face.metrics) + textWidth(rest, TOTAL_SIZE, face.metrics);
    const wordsSize = fitFontSize(words, room, WORDS_SIZE, face.metrics);
    const tall = (k: number): number => (ASCENT + UNDERLINE_DROP) * COUNT_SIZE * k + UNDERLINE / 2 + TALLY_GAP + (ASCENT + DESCENT) * wordsSize;
    const k = Math.min(1, room / across, Math.max(0, (box.h - 2 * TALLY_MARGIN - UNDERLINE / 2 - TALLY_GAP - (ASCENT + DESCENT) * wordsSize) / ((ASCENT + UNDERLINE_DROP) * COUNT_SIZE)));
    if (TOTAL_SIZE * k >= HAND_LEAST && wordsSize >= HAND_LEAST && tall(k) <= box.h - 2 * TALLY_MARGIN + 1e-9) {
      return {family: face.family, weight: face.weight, count: COUNT_SIZE * k, total: TOTAL_SIZE * k, words: wordsSize, hand: true};
    }
  }
  return {family: theme.fontMono, weight: 700, count: COUNT_SIZE, total: TOTAL_SIZE, words: WORDS_SIZE, hand: false};
}

/**
 * The count of keys that moved, written by hand in the middle of the ring, in the room the layout keeps free there:
 * the number in the colour of where the keys went, underlined with the same marker, the total after it and the
 * words under it in quiet grey. It fades in as the underline is drawn.
 */
export const SketchTally: React.FC<TallyProps> = ({box, moved, total, color, appear, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const set = tallySetting(moved, total, box);
  const metrics = set.hand ? theme.display!.metrics : 'mono';
  const count = String(moved);
  const rest = ` / ${total}`;
  const words = moved === 1 ? 'key moved' : 'keys moved';
  const countWidth = textWidth(count, set.count, metrics);
  const across = countWidth + textWidth(rest, set.total, metrics);
  // The two lines and the underline between them, centred in the box.
  const tall = (ASCENT + UNDERLINE_DROP) * set.count + UNDERLINE / 2 + TALLY_GAP + (ASCENT + DESCENT) * set.words;
  const top = (box.h - tall) / 2;
  const baseline = top + ASCENT * set.count;
  const underline = baseline + UNDERLINE_DROP * set.count;
  const wordsBaseline = underline + UNDERLINE / 2 + TALLY_GAP + ASCENT * set.words;
  const left = (box.w - across) / 2;
  const wobble = (index: number): number => (unit(seed + 13 * (boil + 1), index) * 2 - 1) * 0.6;
  // Under the count, and never shorter than about half its size: a "1" is narrow.
  const reach = Math.max(countWidth - 4, 0.55 * set.count) / 2;
  const middle = left + countWidth / 2;
  const a = {x: middle - reach, y: underline + wobble(1)};
  const b = {x: middle + reach, y: underline - 0.6 + wobble(2)};
  const stroke = {d: handDash(a, b, -1.2), length: Math.hypot(b.x - a.x, b.y - a.y) * 1.02};
  const shown = clamp01(appear);
  return (
    <svg width={box.w} height={box.h} viewBox={`0 0 ${box.w} ${box.h}`} style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, opacity: clamp01(shown * 1.6)}}>
      <text x={left} y={baseline} fontFamily={set.family} fontWeight={set.weight} fill={theme.textDim} style={{whiteSpace: 'pre'}}>
        <tspan fontSize={set.count} fill={color}>
          {count}
        </tspan>
        <tspan fontSize={set.total}>{rest}</tspan>
      </text>
      {reach > 3 ? <path d={stroke.d} fill="none" stroke={color} strokeWidth={UNDERLINE} strokeLinecap="round" {...drawn(stroke, clamp01(shown * 1.4 - 0.2))} /> : null}
      <text x={box.w / 2} y={wordsBaseline} textAnchor="middle" fontFamily={set.hand ? set.family : theme.fontLatin} fontWeight={set.hand ? set.weight : 600} fontSize={set.words} fill={theme.textDim}>
        {words}
      </text>
    </svg>
  );
};
