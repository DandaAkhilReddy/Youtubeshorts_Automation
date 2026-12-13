import React from 'react';
import {useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../../core/constants';
import {LANGUAGE_INFO, type Language} from '../../../core/languages';
import type {HeaderProps} from '../../chrome/Header';
import {clamp01} from '../../kit/anim';
import {makeCurve} from '../../kit/geometry';
import {seedOf, unit} from '../../kit/seed';
import {canDraw, fitFontSize, textWidth} from '../../kit/text';
import {HEADER, theme} from '../../theme';
import {faceFor, type SetFace} from './faces';
import {boilOf, handCurve, handRing, revealPattern} from './hand';
import {paperShadow} from './Sticky';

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
export const MARK_LEAST = 18;
/** Between the topic line's last word and the mark. */
const MARK_GAP = 24;
/** The language tag: a little sticky note after the topic, its name written this size, with this much paper round it. */
const TAG_SIZE = 36;
const TAG_PAD_X = 15;
const TAG_HEIGHT = 52;
/** Between the topic and the tag. */
const TAG_GAP = 18;
/** Where the topic line ends on the right, and how far in from the header's edges anything on it starts. */
const LINE_INSET = 4;
/** From the underline down to the top of the topic line's letters: room for the tag's tilt and the line's bow. */
const LINE_DROP = 18;
/** From the middle of the underline down to the top of the tag: the line's bow and half its width, and the tag's tilt. */
const TAG_CLEAR = 16;
/** How far above its baseline the middle of a handwritten name sits, in em: about half a capital. */
const LATIN_MIDDLE = 0.36;

/**
 * A language's own name, for the names the handwriting cannot write: how wide it is and how far above its baseline
 * its middle sits (half of its ink's height above the baseline less its depth below), both in em. Shantell Sans has
 * no Devanagari or Telugu, and the measured label widths cover Latin only, so these were measured once from the
 * bundled Anek font files at weight 800, in Chromium, shaped as they are drawn; the tag sets them in exactly that
 * font and weight. A name that is not listed here is measured as Latin, which for these scripts is far too wide,
 * never too narrow, so nothing can overrun the line.
 */
export const NATIVE_NAMES: Readonly<Record<string, {em: number; middle: number}>> = {
  'हिन्दी': {em: 2.0955, middle: (0.906 - 0.125) / 2},
  'తెలుగు': {em: 2.9655, middle: (0.828 - 0.031) / 2},
};

/** Whether a video in this language carries the language tag: every language but English, which needs no saying. */
export const TAGGED = (language: Language): boolean => language !== 'en';

/** What the language tag says, and in which face: the handwriting when it can write the name, else that script's Anek. */
export function languageTagFace(language: Language): {text: string; face: SetFace; em: number; middle: number} {
  const text = LANGUAGE_INFO[language].nativeName;
  const display = theme.display;
  if (display && canDraw(text, display.metrics)) return {text, face: display, em: textWidth(text, 1, display.metrics), middle: LATIN_MIDDLE};
  const face: SetFace = {family: LANGUAGE_INFO[language].fontFamily, weight: 800, metrics: 'heavy'};
  const measured = NATIVE_NAMES[text];
  return {text, face, em: measured?.em ?? textWidth(text, 1, 'heavy'), middle: measured?.middle ?? LATIN_MIDDLE};
}

export type SketchHeaderLayout = {
  number: {text: string; face: SetFace; size: number; ringW: number; cx: number; cy: number} | null;
  title: {x: number; baseline: number; size: number; width: number; face: SetFace};
  under: {from: {x: number; y: number}; to: {x: number; y: number}};
  /** The topic line: where its text sits, and how large it is written. */
  line: {baseline: number; size: number};
  topic: {x: number; size: number; width: number; face: SetFace} | null;
  /** The language tag, before it is tilted: its box in the header, the name's size, and its tilt in degrees. */
  tag: {x: number; y: number; w: number; h: number; text: string; face: SetFace; size: number; middle: number; tilt: number} | null;
  /** The mark, right-aligned at `right`. */
  mark: {right: number; size: number; width: number; face: SetFace} | null;
};

/**
 * Where everything in the header goes. The title takes its line; under it, the topic comes first, then the language
 * tag of a video that is not in English, and the channel's mark is right-aligned at the end of the line. The mark is
 * on every video and the tag on every Hindi or Telugu one, so the topic is the one that gives way: it is fitted to
 * what the two leave, with the mark kept at `MARK_LEAST` or more.
 */
export function sketchHeaderLayout(p: Pick<HeaderProps, 'kicker' | 'title' | 'episode' | 'watermark' | 'language'>): SketchHeaderLayout {
  const seed = seedOf(p.title);
  const numberText = p.episode === null ? null : String(p.episode);
  const numberFace = numberText ? faceFor(numberText, 'heavy') : null;
  // A long number is written smaller rather than given a wider ring, so that the title keeps its room.
  const numberSize = numberText && numberFace ? Math.min(NUMBER_SIZE, fitFontSize(numberText, RING_MOST - RING_PAD, NUMBER_SIZE, numberFace.metrics)) : 0;
  const ringW = numberText && numberFace ? Math.max(RING_H, textWidth(numberText, numberSize, numberFace.metrics) + RING_PAD) : 0;
  const left = numberText ? RING_INSET + ringW + GAP : 0;

  const titleFace = faceFor(p.title, 'heavy');
  const fontSize = Math.floor(fitFontSize(p.title, HEADER.width - left - 8, TITLE_MAX, titleFace.metrics));
  const titleWidth = textWidth(p.title, fontSize, titleFace.metrics);
  const baseline = Math.round(0.86 * fontSize + 6);

  // The underline runs a little past both ends of the title, rising slightly, as a quick hand line does.
  const underY = baseline + 0.17 * fontSize + 6;
  const from = {x: Math.max(4, left - 6), y: underY + 2};
  const to = {x: Math.min(HEADER.width - 4, left + Math.max(titleWidth + 18, UNDER_LEAST * (HEADER.width - left))), y: underY - 3};

  const lineStart = left + 2;
  const lineEnd = HEADER.width - LINE_INSET;
  const lineMost = Math.min(TOPIC_MAX, 0.75 * fontSize);

  // English is what a viewer takes a video to be in: only another language is named on the board.
  const tagName = p.language && TAGGED(p.language) ? languageTagFace(p.language) : null;
  const tagW = tagName ? tagName.em * TAG_SIZE + 2 * TAG_PAD_X : 0;
  const markFace = p.watermark ? faceFor(p.watermark, 'latin') : null;
  const markLeast = p.watermark && markFace ? textWidth(p.watermark, MARK_LEAST, markFace.metrics) + MARK_GAP : 0;

  const topicFace = p.kicker ? faceFor(p.kicker, 'latin') : null;
  const topicRoom = lineEnd - lineStart - (tagName ? tagW + TAG_GAP : 0) - markLeast;
  const topicSize = p.kicker && topicFace ? Math.min(lineMost, fitFontSize(p.kicker, topicRoom, TOPIC_MAX, topicFace.metrics)) : 0;
  const topicWidth = p.kicker && topicFace ? textWidth(p.kicker, topicSize, topicFace.metrics) : 0;
  const lineSize = topicSize || lineMost;
  // The topic line drops a little further when the tag would otherwise reach up to the underline: under a small title.
  const lineBaseline = Math.max(underY + LINE_DROP + lineSize, tagName ? underY + TAG_CLEAR + TAG_HEIGHT / 2 + LATIN_MIDDLE * lineSize : 0);

  const tagX = p.kicker ? lineStart + topicWidth + TAG_GAP : lineStart;
  const tag = tagName
    ? {
        x: tagX,
        y: lineBaseline - LATIN_MIDDLE * lineSize - TAG_HEIGHT / 2,
        w: tagW,
        h: TAG_HEIGHT,
        text: tagName.text,
        face: tagName.face,
        size: TAG_SIZE,
        middle: tagName.middle,
        tilt: -(1.2 + 1.6 * unit(seed, 33)),
      }
    : null;

  // The mark is written in grey at the right end of the topic line, in what room the topic and the tag leave.
  const lastEnd = tag ? tag.x + tag.w : p.kicker ? lineStart + topicWidth : lineStart;
  const markRoom = lineEnd - (lastEnd + MARK_GAP);
  const markFit = p.watermark && markFace ? fitFontSize(p.watermark, markRoom, MARK_MOST, markFace.metrics) : 0;
  // Room for the mark at its least was kept back from the topic, so it can fall short of it only by a rounding error.
  const markSize = Math.min(MARK_MOST, Math.max(MARK_LEAST, Math.min(lineSize, markFit)));
  const mark =
    p.watermark && markFace && markFit >= MARK_LEAST - 0.5 ? {right: lineEnd, size: markSize, width: textWidth(p.watermark, markSize, markFace.metrics), face: markFace} : null;

  return {
    number: numberText && numberFace ? {text: numberText, face: numberFace, size: numberSize, ringW, cx: RING_INSET + ringW / 2, cy: Math.max(RING_H / 2 + 3, baseline - 0.36 * fontSize)} : null,
    title: {x: left, baseline, size: fontSize, width: titleWidth, face: titleFace},
    under: {from, to},
    line: {baseline: lineBaseline, size: lineSize},
    topic: p.kicker && topicFace ? {x: lineStart, size: topicSize, width: topicWidth, face: topicFace} : null,
    tag,
    mark,
  };
}

/**
 * The heading of the whiteboard, written by hand: the episode number circled at the left, the title on one line
 * after it, and under the title a marker line that is drawn from left to right over the whole video, so how far
 * it has got is how far the video has got. Under that, the area of system design the video belongs to, in small
 * blue handwriting, the language of a video that is not in English on a little sticky note, and the channel's mark
 * in grey at the right. All of it is on the board from the first frame, so whichever frame a feed shows as the
 * video's picture says what it is about, in which language, and whose it is.
 */
export const SketchHeader: React.FC<HeaderProps> = ({kicker, title, episode, accent, watermark = null, language = null, totalFrames = TOTAL_FRAMES}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const seed = seedOf(title);
  const layout = sketchHeaderLayout({kicker, title, episode, watermark, language});
  const {number, under: u, line, topic, tag, mark} = layout;

  const under = handCurve(makeCurve(u.from, {x: u.from.x + (u.to.x - u.from.x) / 3, y: u.from.y + 1}, {x: u.from.x + ((u.to.x - u.from.x) * 2) / 3, y: u.to.y + 1}, u.to), {seed, boil, bow: 4, jitter: 0.8});
  const progress = clamp01(frame / (totalFrames - 1));
  const ring = number ? handRing({x: number.cx, y: number.cy}, number.ringW / 2 / RING_SPREAD, {seed: seed + 3, boil, turns: 1.12, open: 0.1, squash: RING_H / number.ringW}) : null;

  return (
    <svg
      width={HEADER.width}
      height={HEADER.height}
      viewBox={`0 0 ${HEADER.width} ${HEADER.height}`}
      style={{position: 'absolute', left: HEADER.x, top: HEADER.y, overflow: 'visible'}}
    >
      {ring && number ? (
        <g>
          <path d={ring.d} fill="none" stroke={theme.text} strokeWidth={5} strokeLinecap="round" />
          <text x={number.cx} y={number.cy + number.size * 0.36} textAnchor="middle" fontFamily={number.face.family} fontWeight={number.face.weight} fontSize={number.size} fill={theme.text}>
            {number.text}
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
      <text x={layout.title.x} y={layout.title.baseline} fontFamily={layout.title.face.family} fontWeight={layout.title.face.weight} fontSize={layout.title.size} fill={theme.text}>
        {title}
      </text>
      {kicker && topic ? (
        <text x={topic.x} y={line.baseline} fontFamily={topic.face.family} fontWeight={topic.face.weight} fontSize={topic.size} fill={accent}>
          {kicker}
        </text>
      ) : null}
      {tag ? <LanguageTag tag={tag} /> : null}
      {mark && watermark ? (
        <text x={mark.right} y={line.baseline} textAnchor="end" fontFamily={mark.face.family} fontWeight={mark.face.weight} fontSize={mark.size} fill={theme.textDim}>
          {watermark}
        </text>
      ) : null}
    </svg>
  );
};

/** A little sticky note pressed onto the board with the language written on it, its bottom edge lifted a little. */
const LanguageTag: React.FC<{tag: NonNullable<SketchHeaderLayout['tag']>}> = ({tag}) => {
  const cx = tag.x + tag.w / 2;
  const cy = tag.y + tag.h / 2;
  return (
    <g transform={`rotate(${tag.tilt.toFixed(2)} ${cx.toFixed(1)} ${cy.toFixed(1)})`}>
      <rect x={tag.x + 2} y={tag.y + 4} width={tag.w - 4} height={tag.h} rx={3} fill={paperShadow(0.2)} />
      <rect x={tag.x} y={tag.y} width={tag.w} height={tag.h} rx={3} fill={theme.paper.fill} />
      <text x={cx} y={cy + tag.middle * tag.size} textAnchor="middle" fontFamily={tag.face.family} fontWeight={tag.face.weight} fontSize={tag.size} fill={theme.paper.ink}>
        {tag.text}
      </text>
    </g>
  );
};
