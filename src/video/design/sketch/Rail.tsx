import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {makeCurve, type Point} from '../../kit/geometry';
import {fitFontSize, textWidth} from '../../kit/text';
import {theme} from '../../theme';
import type {RailProps} from '../types';
import {faceFor, type SetFace} from './faces';
import {FooterInk, sketchFooterLayout, type SketchFooterLayout} from './Footer';
import {boilOf, drawn, handCurve, handHighlight, handRing, revealPattern} from './hand';
import {LATIN_MIDDLE, LineWritten, PART_MARK, PART_MARK_GAP, PART_MARKS_GAP, PartMark, SECTION_UNDER} from './Header';
import {MarkInk} from './Writing';

/** The channel's mark at the top of the rail: as small as a Short's header writes it, in the grey of quiet text. */
const MARK_SIZE = 30;
const MARK_BASELINE = 34;
/** The lesson's title: as large as this, and smaller only to fit the rail's width; how far under the mark it starts. */
const TITLE_MOST = 84;
const TITLE_LEAST = 40;
const TITLE_TOP = 66;
/** The underline of a short title still runs this share of the way across: it is the lesson's progress line. */
const UNDER_LEAST = 0.62;
const UNDER_WIDTH = 6;
/** The chapters: how far under the title's line the list starts, and how tall a row is. */
const LIST_GAP = 66;
const ROW = 94;
/** The ring round a chapter's number, and the number in it as a share of the ring. */
const RING = 60;
const RING_STROKE = 4;
const NUMBER = 0.5;
/** Between the ring and the chapter's title; the most a title is written; the room kept at the right for a tick. */
const TITLE_GAP = 28;
const CHAPTER_MOST = 46;
const TICK = 54;
const TICK_GAP = 24;
/** The tick's ring and its strokes, as the recap card draws them. */
const TICK_INK = {ringWidth: 3.4, arm: 0.5, ink: {share: 0.2, least: 3.4}} as const;
/** The highlighter over the title being taught: how far it reaches past each end, and how tall it is in em. */
const SWEEP = {reach: 10, height: 1.02, room: 6} as const;
/** The part line under the list: how far under the last row it is, and the most it is written. */
const PART_GAP = 58;
const PART_MOST = 36;
/** The foot of the rail, where the channel's second mark is signed. */
const FOOT_HEIGHT = 50;

export type SketchRailLayout = {
  mark: {size: number; baseline: number; face: SetFace} | null;
  title: {size: number; baseline: number; width: number; face: SetFace};
  under: {from: Point; to: Point};
  /** One row per chapter: the ring's centre, where its title starts, and the tick's centre. */
  rows: Array<{cy: number; ring: Point; titleX: number; tick: Point}>;
  /** The chapters' titles, at one size: the one the longest fits. */
  chapter: {size: number; face: SetFace; widths: number[]};
  /** The part line: its baseline, its size, where the marks start and where the words start. */
  part: {baseline: number; size: number; marksX: number; textX: number};
  foot: {top: number; layout: SketchFooterLayout} | null;
};

/**
 * Where everything on the rail goes, in the rail's own coordinates. Every line is fitted once for the whole lesson:
 * the chapters' titles at the size the longest fits, and the part lines and topics of every chapter at the size
 * the longest of them fits, so nothing moves or changes size as the lesson goes on.
 */
export function sketchRailLayout(p: Pick<RailProps, 'box' | 'title' | 'watermark' | 'footer' | 'chapters'>): SketchRailLayout {
  const {width, height} = p.box;
  const mark = p.watermark ? {size: MARK_SIZE, baseline: MARK_BASELINE, face: faceFor(p.watermark, 'latin')} : null;

  const titleFace = faceFor(p.title, 'heavy');
  const titleSize = Math.max(TITLE_LEAST, Math.floor(fitFontSize(p.title, width - 8, TITLE_MOST, titleFace.metrics)));
  const titleTop = mark ? TITLE_TOP : 0;
  const baseline = titleTop + Math.round(0.86 * titleSize + 6);
  const titleWidth = textWidth(p.title, titleSize, titleFace.metrics);
  // The underline runs a little past both ends of the title, rising slightly, as the Short's does.
  const underY = baseline + 0.17 * titleSize + 6;
  const under = {from: {x: 4, y: underY + 2}, to: {x: Math.min(width - 4, Math.max(titleWidth + 18, UNDER_LEAST * width)), y: underY - 3}};

  const titleX = RING + TITLE_GAP;
  const room = width - titleX - TICK - TICK_GAP;
  const titles = p.chapters.map((chapter) => chapter.title);
  const chapterFace = faceFor(titles.join(' '), 'latin');
  const chapterSize = Math.min(CHAPTER_MOST, ...titles.map((title) => fitFontSize(title, room, CHAPTER_MOST, chapterFace.metrics)));
  const widths = titles.map((title) => textWidth(title, chapterSize, chapterFace.metrics));
  // The ticks stand in a column just after the longest title, where the eye that reads a title finds its tick.
  const tickX = Math.min(width - TICK / 2 - 2, titleX + Math.max(0, ...widths) + TICK_GAP + TICK / 2);
  const listTop = underY + LIST_GAP;
  const rows = p.chapters.map((_, index) => {
    const cy = listTop + index * ROW + ROW / 2;
    return {cy, ring: {x: RING / 2 + 2, y: cy}, titleX, tick: {x: tickX, y: cy}};
  });

  // The part line: as many marks as the chapter with the most parts has, and every line of every chapter at one size.
  const most = Math.max(0, ...p.chapters.map((chapter) => chapter.sections.length));
  const marksW = most * PART_MARK + Math.max(0, most - 1) * PART_MARK_GAP;
  const textX = most > 0 ? marksW + PART_MARKS_GAP : 0;
  const lines = p.chapters.flatMap((chapter) => [...chapter.sections.map((section) => section.title), ...(chapter.topic ? [chapter.topic] : [])]);
  const partSize = lines.length > 0 ? Math.min(PART_MOST, ...lines.map((line) => fitFontSize(line, width - textX - SECTION_UNDER.after - 4, PART_MOST, faceFor(line, 'latin').metrics))) : PART_MOST;
  const partBaseline = listTop + p.chapters.length * ROW + PART_GAP;

  const footLayout = p.footer ? sketchFooterLayout(p.footer, {width, height: FOOT_HEIGHT}) : null;
  return {
    mark,
    title: {size: titleSize, baseline, width: titleWidth, face: titleFace},
    under,
    rows,
    chapter: {size: chapterSize, face: chapterFace, widths},
    part: {baseline: partBaseline, size: partSize, marksX: 2, textX},
    foot: footLayout ? {top: height - FOOT_HEIGHT, layout: footLayout} : null,
  };
}

/**
 * The rail of a lesson on the whiteboard, written by hand like a Short's header: the channel's mark small and grey
 * at the top; the lesson's title large, with a marker line under it that is drawn from left to right over the whole
 * lesson; the chapters as a list, each number circled, the one being taught circled in the colour the video leads
 * with and its title swept with the highlighter, those that are over ticked in green as the recap ticks them, those
 * still to come in grey; under the list the part line of the chapter on the board, as its Short's header writes it;
 * and the channel's second mark signed at the foot. Nothing on it moves: it is written in, ticked or wiped in place.
 */
export const SketchRail: React.FC<RailProps> = ({box, title, watermark, footer, chapters, state, accent, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const layout = sketchRailLayout({box, title, watermark, footer, chapters});
  const u = layout.under;
  const under = handCurve(makeCurve(u.from, {x: u.from.x + (u.to.x - u.from.x) / 3, y: u.from.y + 1}, {x: u.from.x + ((u.to.x - u.from.x) * 2) / 3, y: u.to.y + 1}, u.to), {seed, boil, bow: 4, jitter: 0.8});
  const part = state.part;
  const shown = part ? chapters[part.chapter] : undefined;

  return (
    <svg width={box.width} height={box.height} viewBox={`0 0 ${box.width} ${box.height}`} style={{position: 'absolute', left: box.x, top: box.y, overflow: 'visible'}}>
      {layout.mark && watermark ? (
        <text x={0} y={layout.mark.baseline} fontFamily={layout.mark.face.family} fontWeight={layout.mark.face.weight} fontSize={layout.mark.size} fill={theme.textDim}>
          {watermark}
        </text>
      ) : null}
      {/* Drawn before the title, so that where the line runs under a descender the letter stays whole. */}
      {state.progress > 0.001 ? (
        <path
          d={under.d}
          fill="none"
          stroke={accent}
          strokeWidth={UNDER_WIDTH}
          strokeLinecap="round"
          strokeDasharray={state.progress >= 0.999 ? undefined : revealPattern(under.length * state.progress, under.length, null, 0)}
        />
      ) : null}
      <text x={0} y={layout.title.baseline} fontFamily={layout.title.face.family} fontWeight={layout.title.face.weight} fontSize={layout.title.size} fill={theme.text}>
        {title}
      </text>

      {chapters.map((chapter, index) => {
        const row = layout.rows[index]!;
        const now = state.chapters[index]!;
        const done = now.ticked > 0 || (now.tick?.opacity ?? 0) > 0;
        const rowSeed = seed + 101 * (index + 1);
        const half = RING / 2 - RING_STROKE / 2 - 1;
        const ring = handRing(row.ring, half / 1.12, {seed: rowSeed, boil, turns: 1.1, open: 0.08});
        const size = layout.chapter.size;
        const across = layout.chapter.widths[index]! + 2 * SWEEP.reach;
        const band = SWEEP.height * size;
        const titleY = row.cy + LATIN_MIDDLE * size;
        // Grey while still to come, ink once reached; the one being taught in the leading colour, which fades in and out.
        const ink = done ? theme.text : theme.textDim;
        const tickHalf = TICK / 2;
        return (
          <g key={`chapter-${index}`}>
            {now.sweep > 0.001 ? (
              <svg x={row.titleX - SWEEP.reach} y={row.cy - band / 2 - SWEEP.room} width={across * clamp01(now.sweep)} height={band + 2 * SWEEP.room} overflow="hidden" opacity={Number((theme.highlighter.strength * clamp01(now.current)).toFixed(4))}>
                <path transform={`translate(0 ${SWEEP.room})`} d={handHighlight(across, band, {seed: rowSeed + 17, boil, slant: band * 0.32, bow: 1.8, jitter: 1.3})} fill={theme.highlighter.color} />
              </svg>
            ) : null}
            <g opacity={Number((1 - clamp01(now.current)).toFixed(4))}>
              <path d={ring.d} fill="none" stroke={ink} strokeWidth={RING_STROKE} strokeLinecap="round" />
              <ChapterNumber text={chapter.number} at={row.ring} size={NUMBER * RING} color={ink} />
            </g>
            {now.current > 0.001 ? (
              <g opacity={Number(clamp01(now.current).toFixed(4))}>
                <path d={ring.d} fill="none" stroke={accent} strokeWidth={RING_STROKE} strokeLinecap="round" />
                <ChapterNumber text={chapter.number} at={row.ring} size={NUMBER * RING} color={accent} />
              </g>
            ) : null}
            <text x={row.titleX} y={titleY} fontFamily={layout.chapter.face.family} fontWeight={layout.chapter.face.weight} fontSize={size} fill={now.current > 0.5 || done ? theme.text : theme.textDim}>
              {chapter.title}
            </text>
            {now.tick && now.tick.opacity > 0.001 ? (
              // On a board the tick is whole: it fades in and grows to its size about its middle, never past it.
              <g transform={`translate(${row.tick.x.toFixed(1)} ${row.tick.y.toFixed(1)}) scale(${Math.min(1, now.tick.scale).toFixed(4)}) translate(${(-tickHalf).toFixed(1)} ${(-tickHalf).toFixed(1)})`} opacity={Number(clamp01(now.tick.opacity).toFixed(4))}>
                <MarkInk type="ok" half={tickHalf} shown={1} color={theme.ok} ringWidth={TICK_INK.ringWidth} arm={TICK_INK.arm} ink={TICK_INK.ink} seed={rowSeed + 11} boil={boil} />
              </g>
            ) : !now.tick && now.ticked > 0.001 ? (
              <g transform={`translate(${(row.tick.x - tickHalf).toFixed(1)} ${(row.tick.y - tickHalf).toFixed(1)})`}>
                <MarkInk type="ok" half={tickHalf} shown={clamp01(now.ticked)} color={theme.ok} ringWidth={TICK_INK.ringWidth} arm={TICK_INK.arm} ink={TICK_INK.ink} seed={rowSeed + 11} boil={boil} />
              </g>
            ) : null}
          </g>
        );
      })}

      {part && shown ? <PartLine chapter={shown} state={part.state} opacity={part.opacity} layout={layout.part} accent={accent} seed={seed + 1000 * (part.chapter + 1)} boil={boil} /> : null}

      {layout.foot && footer ? (
        <g transform={`translate(0 ${layout.foot.top})`}>
          <FooterInk text={footer} layout={layout.foot.layout} />
        </g>
      ) : null}
    </svg>
  );
};

/** A chapter's number, centred in its ring. */
const ChapterNumber: React.FC<{text: string; at: Point; size: number; color: string}> = ({text, at, size, color}) => {
  const face = faceFor(text, 'heavy');
  return (
    <text x={at.x} y={at.y + 0.35 * size} textAnchor="middle" fontFamily={face.family} fontWeight={face.weight} fontSize={size} fill={color}>
      {text}
    </text>
  );
};

/**
 * The part line of the chapter on the board, as its Short's header writes it: a progress mark for each part, filled
 * once its part is done, and the part being taught written in after them with a marker line under it; the topic of
 * the chapter while none is.
 */
const PartLine: React.FC<{
  chapter: RailProps['chapters'][number];
  state: NonNullable<RailProps['state']['part']>['state'];
  opacity: number;
  layout: SketchRailLayout['part'];
  accent: string;
  seed: number;
  boil: number;
}> = ({chapter, state, opacity, layout, accent, seed, boil}) => {
  if (opacity <= 0.001) return null;
  const middle = layout.baseline - LATIN_MIDDLE * layout.size;
  const underY = layout.baseline + SECTION_UNDER.drop * layout.size;
  return (
    <g opacity={Number(clamp01(opacity).toFixed(4))}>
      {chapter.sections.map((_, index) => (
        <PartMark
          key={`mark-${index}`}
          place={{cx: layout.marksX + PART_MARK / 2 + index * (PART_MARK + PART_MARK_GAP), cy: middle, r: PART_MARK / 2}}
          state={state.marks[index]!}
          accent={accent}
          seed={seed + 61 + index}
          boil={boil}
        />
      ))}
      {chapter.topic ? <LineWritten text={chapter.topic} x={layout.textX} baseline={layout.baseline} size={layout.size} face={faceFor(chapter.topic, 'latin')} color={accent} state={state.topic} /> : null}
      {chapter.sections.map((section, index) => {
        const line = state.lines[index]!;
        if (line.opacity <= 0.001) return null;
        const face = faceFor(section.title, 'latin');
        const width = textWidth(section.title, layout.size, face.metrics);
        const from = {x: layout.textX - SECTION_UNDER.before, y: underY + 1};
        const to = {x: layout.textX + width + SECTION_UNDER.after, y: underY - 1};
        const stroke = handCurve(makeCurve(from, {x: (2 * from.x + to.x) / 3, y: from.y}, {x: (from.x + 2 * to.x) / 3, y: to.y}, to), {seed: seed + 71 + index, boil, bow: 2, jitter: 0.6});
        return (
          <g key={`section-${index}`}>
            {line.under > 0.001 ? <path d={stroke.d} fill="none" stroke={accent} strokeWidth={SECTION_UNDER.width} strokeLinecap="round" opacity={line.opacity} {...drawn(stroke, line.under)} /> : null}
            <LineWritten text={section.title} x={layout.textX} baseline={layout.baseline} size={layout.size} face={face} color={accent} state={line} />
          </g>
        );
      })}
    </g>
  );
};
