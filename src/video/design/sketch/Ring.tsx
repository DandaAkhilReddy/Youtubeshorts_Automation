import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {unit} from '../../kit/seed';
import {canDraw, fitFontSize, textWidth} from '../../kit/text';
import {mix} from '../../templates/surfaces';
import {TYPE, theme} from '../../theme';
import type {KeyLabelProps, TallyProps} from '../types';
import {HAND_LEAST, INK_REACH, handAlike, inkReach, type HandSetting} from './faces';
import {boilOf, drawn, handDash, type Stroke} from './hand';
import {MIDDLE, Words, insideLoop, loopInset, loopReach, sheet, wordsReach} from './Writing';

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
 * over bolder, by `KEY_LIT`, while the key is lit.
 */
export const KEY_LOOP: LoopStyle = {width: 2.2, bow: 0.3, jitter: 0.3, overshoot: 18, close: 0.2};
export const KEY_LIT = 0.6;

/**
 * Where a key's words sit in its box: how far below the box's middle `Words` is handed their middle, and how far
 * their ink can reach from the box's middle, up or down, in px. Handwriting sits on its middle line, as every
 * written piece does. A key set as measured is centred on the ink of the technical font instead, much as the first
 * design centres it: that face reaches far above its small letters and hardly below its baseline (`INK_REACH`), so
 * on the handwriting's middle line it would sit high in its box and leave a loop no room above it (in a 44 px box
 * at 26 px, 5.88 px where its loop needs 6.8).
 */
export function keyPlace(set: HandSetting, text: string): {shift: number; reach: number} {
  if (set.hand) return {shift: 0, reach: wordsReach(set, [text])};
  const ink = inkReach([text], set.metrics);
  return {shift: ((ink.up - ink.down) / 2 - MIDDLE) * set.size, reach: ((ink.up + ink.down) / 2) * set.size};
}

/**
 * The loop for a key's label set as `set` in a box `h` tall, laid out for its boldest stroke, the one it is gone over
 * with while the key is lit: however lit, its ink stays in the box and a pixel clear of the highest and lowest ink any
 * text can have where the key's words sit (`keyPlace`). Null where there is no room for that: a thinner loop, which
 * could not be gone over bolder, would show nothing when the key flashes in its own colour, so the key is underlined
 * instead (`keyUnderline`), which can be. The line needs less room than any loop: 5.2 px below the words' ink, where
 * the thinnest loop would need 5.9 px above and below them.
 */
export function keyLoop(h: number, set: HandSetting, text: string): LoopStyle | null {
  const bold = {...KEY_LOOP, width: KEY_LOOP.width + KEY_LIT};
  return loopReach(bold) + 1 <= h / 2 - keyPlace(set, text).reach ? bold : null;
}

/**
 * The roundest corners to ask of a key's loop, at most `want`, round words `across` px wide whose ink reaches
 * `reach` px above and below the middle of a w x h box. `cornerRadius` settles for a bound that is safe in any box;
 * this one is exact, so that a key whose words fill its box still gets a round loop. The middle of a corner drawn
 * R round, `loopInset` in from the box's edges, has to stay `clear` px from the corner of the words' ink, as the
 * sides stay from the words: that holds for every R up to the larger root of R - |(a + R, b + R)| = clear, (a, b)
 * being how far the inset lies past the corner of the ink. `handLoop` may draw a corner up to 1.3 times as round
 * as asked.
 */
export function keyCorner(w: number, h: number, across: number, reach: number, style: LoopStyle, want: number): number {
  const inset = loopInset(style);
  const clear = loopReach(style) - inset + 1;
  const a = inset - (w - across) / 2;
  const b = inset - (h / 2 - reach);
  const p = a + b + clear;
  const q = a * a + b * b - clear * clear;
  return Math.max(0, Math.min(want, (p * p >= q ? Math.sqrt(p * p - q) - p : 0) / 1.3));
}

/**
 * The line under a key whose letters leave its loop no room (an accent reaches too high for one in the handwriting,
 * and in the technical font at either size the layout sets keys at): the loop's marker, gone over bolder by as much
 * while the key is lit, and how far its middle strays from where it is drawn, its ends and its bow together.
 */
const KEY_LINE = {width: KEY_LOOP.width, lit: KEY_LIT, stray: 0.7};

/**
 * Where the line under a key's words runs, in px from the top of its box `h` tall: at its boldest, a pixel below
 * the lowest ink its letters can have (`inkReach`) and its round ends inside the box, however it strays. Null when
 * there is no room for it either.
 */
export function keyUnderline(h: number, set: HandSetting, text: string): number | null {
  const baseline = h / 2 + keyPlace(set, text).shift + MIDDLE * set.size;
  const half = (KEY_LINE.width + KEY_LINE.lit) / 2 + KEY_LINE.stray;
  const y = baseline + inkReach([text], set.metrics).down * set.size + 1 + half;
  return y + half <= h ? y : null;
}

/** The line under a key's words, `across` px wide in a box `w` wide, at the height `y`: a slightly bowed marker stroke, its ends inside the box. */
function underKey(w: number, y: number, across: number, seed: number, boil: number): Stroke {
  const half = (KEY_LINE.width + KEY_LINE.lit) / 2;
  const wobble = (index: number): number => (unit(seed + 17 * (boil + 1), index) * 2 - 1) * (KEY_LINE.stray - 0.3);
  const a = {x: Math.max(half, (w - across) / 2), y: y + wobble(1)};
  const b = {x: Math.min(w - half, (w + across) / 2), y: y + wobble(2)};
  // A bend of 0.6 bows its middle 0.3 px off the line between its ends: with their wobble, within `stray`.
  return {d: handDash(a, b, unit(seed, 5) < 0.5 ? -0.6 : 0.6), length: Math.hypot(b.x - a.x, b.y - a.y) * 1.02};
}

/**
 * A key's label: written in the key's colour on a patch of clean board and circled with the same marker, all of
 * it inside the box the layout placed it in; underlined instead where its letters leave no room for a loop that can
 * be gone over bolder (`keyLoop`). A key that
 * is lit (highlighted, or flashing as it sets off for a new owner) has its loop, or its line, gone over, bolder, in
 * the colour it lights up in. Nothing glows or swells: the box stays the size the layout gave it. Its words are set
 * like the other keys of the ring, those of every scene that draws it.
 */
export const SketchKeyLabel: React.FC<KeyLabelProps> = ({box, text, texts, color, ringColor, energy, appear, opacity, fontSize, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const set = handAlike(text, fontSize, 'mono', 700, texts);
  const lit = clamp01(energy);
  const place = keyPlace(set, text);
  const loop = keyLoop(box.h, set, text);
  const across = textWidth(text, set.size, set.metrics);
  // Corners as round as a label's, or tighter where the letters come close to the corners of the box.
  const corner = loop ? keyCorner(box.w, box.h, across, place.reach, loop, box.h * 0.32) : box.h * 0.32;
  const under = loop ? null : keyUnderline(box.h, set, text);
  const stroke = loop ? insideLoop(box.w, box.h, {...loop, seed, boil, radius: corner}) : under !== null ? underKey(box.w, under, across, seed, boil) : null;
  const width = loop ? loop.width - KEY_LIT * (1 - lit) : KEY_LINE.width + KEY_LINE.lit * lit;
  return (
    <svg width={box.w} height={box.h} viewBox={`0 0 ${box.w} ${box.h}`} style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, opacity}}>
      <path d={sheet(box.w, box.h, seed, boil, corner + 2)} fill={theme.chip} />
      {stroke ? (
        <path d={stroke.d} fill="none" stroke={lit > 0.01 ? tone(color, ringColor, lit) : color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" {...drawn(stroke, clamp01(appear * 1.3))} />
      ) : null}
      <Words text={text} cx={box.w / 2} cy={box.h / 2 + place.shift} set={set} color={color} />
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
