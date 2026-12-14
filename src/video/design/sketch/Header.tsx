import React from 'react';
import {useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../../core/constants';
import {LANGUAGE_INFO, type Language} from '../../../core/languages';
import type {HeaderProps} from '../../chrome/Header';
import {sectionsAt, type SectionLine} from '../../chrome/sections';
import {clamp01} from '../../kit/anim';
import {makeCurve, type Point} from '../../kit/geometry';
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
export const LATIN_MIDDLE = 0.36;
/** A progress mark, one for each part of a video that has parts: how wide it is, and the room between two. */
export const PART_MARK = 18;
export const PART_MARK_GAP = 8;
/** Between the last progress mark and what is written after it, and between the marks and the ring over them. */
export const PART_MARKS_GAP = 14;
const PART_MARKS_CLEAR = 10;
/** The marker underline of a section line: how far under the baseline it runs, in em, and how far past the two ends. */
export const SECTION_UNDER = {drop: 0.3, before: 2, after: 8, width: 4} as const;
/** Room a line that is being written keeps round its letters, beside them and above and below its baseline in em. */
const WRITING_ROOM = {side: 6, up: 1.05, down: 0.4} as const;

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
  /**
   * For a video with parts: the line of each section, written where the topic is and at its size, with the marker
   * underline drawn under it; and the progress marks, one for each part. Empty for a video without parts.
   */
  sections: Array<{text: string; x: number; width: number; face: SetFace; under: {from: Point; to: Point}}>;
  marks: Array<{cx: number; cy: number; r: number}>;
};

/**
 * Where everything in the header goes. The title takes its line; under it, the topic comes first, then the language
 * tag of a video that is not in English, and the channel's mark is right-aligned at the end of the line. The mark is
 * on every video and the tag on every Hindi or Telugu one, so the topic is the one that gives way: it is fitted to
 * what the two leave, with the mark kept at `MARK_LEAST` or more.
 *
 * A video with parts writes the part being taught on the topic's line instead of the topic, with a progress mark
 * for each part in front: under the ring of the episode number, or at the start of the line when there is none.
 * The topic and every section line are fitted together, at the one size the longest of them fits, and the tag and
 * the mark are placed after the longest: nothing in the header moves or changes size when the part changes.
 */
export function sketchHeaderLayout(p: Pick<HeaderProps, 'kicker' | 'title' | 'episode' | 'watermark' | 'language' | 'sections'>): SketchHeaderLayout {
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

  // The progress marks of a video with parts go under the ring, centred on it, or without a ring at the start of the line.
  const sectionTexts = (p.sections ?? []).map((section) => section.title);
  const parts = sectionTexts.length;
  const marksW = parts * PART_MARK + Math.max(0, parts - 1) * PART_MARK_GAP;
  const marksX = numberText ? Math.max(2, RING_INSET + ringW / 2 - marksW / 2) : RING_INSET;

  const lineStart = Math.max(left + 2, parts > 0 ? marksX + marksW + PART_MARKS_GAP : 0);
  const lineEnd = HEADER.width - LINE_INSET;
  const lineMost = Math.min(TOPIC_MAX, 0.75 * fontSize);

  // English is what a viewer takes a video to be in: only another language is named on the board.
  const tagName = p.language && TAGGED(p.language) ? languageTagFace(p.language) : null;
  const tagW = tagName ? tagName.em * TAG_SIZE + 2 * TAG_PAD_X : 0;
  const markFace = p.watermark ? faceFor(p.watermark, 'latin') : null;
  const markLeast = p.watermark && markFace ? textWidth(p.watermark, MARK_LEAST, markFace.metrics) + MARK_GAP : 0;

  const topicFace = p.kicker ? faceFor(p.kicker, 'latin') : null;
  const sectionFaces = sectionTexts.map((text) => faceFor(text, 'latin'));
  const topicRoom = lineEnd - lineStart - (tagName ? tagW + TAG_GAP : 0) - markLeast;
  // The topic and the section lines take turns on one line: all of them are written at the size the longest fits.
  const written = p.kicker && topicFace ? [{text: p.kicker, face: topicFace}] : [];
  const lines = [...written, ...sectionTexts.map((text, index) => ({text, face: sectionFaces[index]!}))];
  const topicSize = lines.length > 0 ? Math.min(lineMost, ...lines.map((entry) => fitFontSize(entry.text, topicRoom, TOPIC_MAX, entry.face.metrics))) : 0;
  const topicWidth = p.kicker && topicFace ? textWidth(p.kicker, topicSize, topicFace.metrics) : 0;
  const sectionWidths = sectionTexts.map((text, index) => textWidth(text, topicSize, sectionFaces[index]!.metrics));
  const widest = Math.max(topicWidth, ...sectionWidths);
  const lineSize = topicSize || lineMost;
  const numberCy = Math.max(RING_H / 2 + 3, baseline - 0.36 * fontSize);
  const lineBaseline = Math.max(
    underY + LINE_DROP + lineSize,
    // The topic line drops a little further when the tag would otherwise reach up to the underline: under a small title.
    tagName ? underY + TAG_CLEAR + TAG_HEIGHT / 2 + LATIN_MIDDLE * lineSize : 0,
    // And when the progress marks would otherwise reach up to the ring they are under.
    parts > 0 && numberText ? numberCy + RING_H / 2 + PART_MARKS_CLEAR + PART_MARK / 2 + LATIN_MIDDLE * lineSize : 0,
  );

  const tagX = lines.length > 0 ? lineStart + widest + TAG_GAP : lineStart;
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
  const lastEnd = tag ? tag.x + tag.w : lineStart + widest;
  const markRoom = lineEnd - (lastEnd + MARK_GAP);
  const markFit = p.watermark && markFace ? fitFontSize(p.watermark, markRoom, MARK_MOST, markFace.metrics) : 0;
  // Room for the mark at its least was kept back from the topic, so it can fall short of it only by a rounding error.
  const markSize = Math.min(MARK_MOST, Math.max(MARK_LEAST, Math.min(lineSize, markFit)));
  const mark =
    p.watermark && markFace && markFit >= MARK_LEAST - 0.5 ? {right: lineEnd, size: markSize, width: textWidth(p.watermark, markSize, markFace.metrics), face: markFace} : null;

  const sectionUnderY = lineBaseline + SECTION_UNDER.drop * lineSize;
  const markCy = lineBaseline - LATIN_MIDDLE * lineSize;
  return {
    number: numberText && numberFace ? {text: numberText, face: numberFace, size: numberSize, ringW, cx: RING_INSET + ringW / 2, cy: numberCy} : null,
    title: {x: left, baseline, size: fontSize, width: titleWidth, face: titleFace},
    under: {from, to},
    line: {baseline: lineBaseline, size: lineSize},
    topic: p.kicker && topicFace ? {x: lineStart, size: topicSize, width: topicWidth, face: topicFace} : null,
    tag,
    mark,
    sections: sectionTexts.map((text, index) => ({
      text,
      x: lineStart,
      width: sectionWidths[index]!,
      face: sectionFaces[index]!,
      // A quick marker line under the words, rising a little, as the one under the title does.
      under: {from: {x: lineStart - SECTION_UNDER.before, y: sectionUnderY + 1}, to: {x: lineStart + sectionWidths[index]! + SECTION_UNDER.after, y: sectionUnderY - 1}},
    })),
    marks: sectionTexts.map((_, index) => ({cx: marksX + PART_MARK / 2 + index * (PART_MARK + PART_MARK_GAP), cy: markCy, r: PART_MARK / 2})),
  };
}

/**
 * The heading of the whiteboard, written by hand: the episode number circled at the left, the title on one line
 * after it, and under the title a marker line that is drawn from left to right over the whole video, so how far
 * it has got is how far the video has got. Under that, the area of system design the video belongs to, in small
 * blue handwriting, the language of a video that is not in English on a little sticky note, and the channel's mark
 * in grey at the right. All of it is on the board from the first frame, so whichever frame a feed shows as the
 * video's picture says what it is about, in which language, and whose it is.
 *
 * A video with parts (`sections`) has a small mark for each of them in front of that line, filled in as its part is
 * done, and while a part is taught the line names it instead of the topic: "1 · Part title", written in when the
 * part starts, with a marker line drawn under it (`sectionsAt`).
 */
export const SketchHeader: React.FC<HeaderProps> = ({kicker, title, episode, accent, watermark = null, language = null, totalFrames = TOTAL_FRAMES, sections = []}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const seed = seedOf(title);
  const layout = sketchHeaderLayout({kicker, title, episode, watermark, language, sections});
  const {number, under: u, line, topic, tag, mark} = layout;
  // A video without parts has its topic on the line from the first frame to the last, as it always had.
  const parts = sections.length > 0 ? sectionsAt(sections, frame, theme.tempo) : null;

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
      {kicker && topic && !parts ? (
        <text x={topic.x} y={line.baseline} fontFamily={topic.face.family} fontWeight={topic.face.weight} fontSize={topic.size} fill={accent}>
          {kicker}
        </text>
      ) : null}
      {parts ? (
        <g>
          {layout.marks.map((place, index) => (
            <PartMark key={`mark-${index}`} place={place} state={parts.marks[index]!} accent={accent} seed={seed + 61 + index} boil={boil} />
          ))}
          {kicker && topic ? <LineWritten text={kicker} x={topic.x} baseline={line.baseline} size={line.size} face={topic.face} color={accent} state={parts.topic} /> : null}
          {layout.sections.map((section, index) => {
            const state = parts.lines[index]!;
            if (state.opacity <= 0.001) return null;
            const stroke = handCurve(makeCurve(section.under.from, {x: (2 * section.under.from.x + section.under.to.x) / 3, y: section.under.from.y}, {x: (section.under.from.x + 2 * section.under.to.x) / 3, y: section.under.to.y}, section.under.to), {
              seed: seed + 71 + index,
              boil,
              bow: 2,
              jitter: 0.6,
            });
            return (
              <g key={`section-${index}`}>
                {state.under > 0.001 ? (
                  <path
                    d={stroke.d}
                    fill="none"
                    stroke={accent}
                    strokeWidth={SECTION_UNDER.width}
                    strokeLinecap="round"
                    opacity={state.opacity}
                    strokeDasharray={state.under >= 0.999 ? undefined : revealPattern(stroke.length * state.under, stroke.length, null, 0)}
                  />
                ) : null}
                <LineWritten text={section.text} x={section.x} baseline={line.baseline} size={line.size} face={section.face} color={accent} state={state} />
              </g>
            );
          })}
        </g>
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

/**
 * A line of the header that is written in from its first letter and wiped as a whole: the topic of a video with
 * parts, or the line of one of its sections. A nested <svg> shows only what is inside its own box, so widening
 * that box uncovers the line.
 */
export const LineWritten: React.FC<{text: string; x: number; baseline: number; size: number; face: SetFace; color: string; state: SectionLine}> = ({text, x, baseline, size, face, color, state}) => {
  if (state.opacity <= 0.001 || state.written <= 0.001) return null;
  const width = textWidth(text, size, face.metrics) + 2 * WRITING_ROOM.side;
  const up = WRITING_ROOM.up * size;
  return (
    <svg x={x - WRITING_ROOM.side} y={baseline - up} width={state.written >= 0.999 ? width + size : width * clamp01(state.written)} height={up + WRITING_ROOM.down * size} overflow="hidden" opacity={state.opacity}>
      <text x={WRITING_ROOM.side} y={up} fontFamily={face.family} fontWeight={face.weight} fontSize={size} fill={color}>
        {text}
      </text>
    </svg>
  );
};

/**
 * The progress mark of one part: a small ring, grey while its part is still to come, in the video's colour while it
 * is taught, and filled in once it is done.
 */
export const PartMark: React.FC<{place: {cx: number; cy: number; r: number}; state: {fill: number; current: boolean}; accent: string; seed: number; boil: number}> = ({place, state, accent, seed, boil}) => {
  const reached = state.current || state.fill > 0.001;
  // The largest ring whose stroke, opened out a little as it is drawn, stays inside the mark's square.
  const ring = handRing({x: place.cx, y: place.cy}, (place.r - 1.5) / 1.1, {seed, boil, turns: 1.08, open: 0.06});
  return (
    <g>
      {state.fill > 0.001 ? <circle cx={place.cx} cy={place.cy} r={(place.r - 3) * clamp01(state.fill)} fill={accent} /> : null}
      <path d={ring.d} fill="none" stroke={reached ? accent : theme.textDim} strokeWidth={3} strokeLinecap="round" opacity={reached ? 1 : 0.7} />
    </g>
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
