/**
 * The rail of a lesson at a frame: what it lists, and what of it is marked, ticked or written in.
 *
 * The rail at the right of a lesson's frame carries what a Short's header carries, for the whole lesson: its title
 * (underlined, the line growing with the lesson), its chapters, and the part of the chapter being taught. A chapter
 * is the one being taught from its card on (from the first frame for the first chapter), until the next card: it is
 * marked, with a highlighter pulled across its title, and lets go of the mark over as many frames as any highlight
 * takes to go (`BoardMotion.highlight`), the first chapter as much as the others. Once it is over it is ticked, as
 * the recap board ticks a part.
 * Under the list, the chapter on the board writes its parts as its Short's header writes them (`sectionsAt`): a
 * progress mark for each part, and the part being taught, "2 · What MCP is". That line is the chapter's own, so it
 * fades out as the chapter ends and the next chapter's fades in after its card.
 *
 * Pure: a function of the lesson, the frame and the tempo, so any frame can be drawn without the ones before it.
 */
import type {LessonChapterProps} from '../../core/lesson';
import {sectionTitle, sectionsOf} from '../../core/sections';
import {clamp01, easeInOut, easeOut, ramp} from '../kit/anim';
import {STEADY_TEMPO, type Tempo} from '../templates';
import {sectionsAt, type HeaderSection, type SectionsState} from './sections';

/** Frames a tick takes to be drawn where the tempo has no board: its ring, then its two strokes. */
export const RAIL_TICK_FRAMES = 14;

/** A chapter as the rail lists it, whatever the frame. */
export type RailChapter = {
  /** Its number, as its card writes it, and its title. */
  number: string;
  title: string;
  /** What the part line says while none of its parts is taught: its kicker, as its Short's header writes it. */
  topic: string | null;
  /** Its parts as the part line writes them ("1 · The problem"), each with its frames, counted from the chapter's first. */
  sections: HeaderSection[];
  /** The frame of the lesson it becomes the one being taught (its card's first, or 0), and the frame it stops. */
  start: number;
  end: number;
  /** Its own frames, after its card. */
  from: number;
  to: number;
};

/** A chapter of the list at a frame. */
export type RailChapterState = {
  /** Whether it is over: taught, and ticked or about to be. */
  over: boolean;
  /** 0 to 1: how much it is marked as the chapter being taught. */
  current: number;
  /** 0 to 1: how far the highlighter has been pulled across its title. */
  sweep: number;
  /** 0 to 1: how much of its tick is drawn. */
  ticked: number;
  /** On a board a tick is not drawn in: it fades in and grows to its size (`BoardMotion.tick`). */
  tick?: {scale: number; opacity: number};
};

/** The part line under the list at a frame: whose it is, how strong, and its sections and marks as a header has them. */
export type RailPart = {chapter: number; opacity: number; state: SectionsState};

export type RailState = {
  /** 0 to 1: how far the lesson has got, which is how much of the line under the title is drawn. */
  progress: number;
  chapters: RailChapterState[];
  /** The part line of the chapter on the board; none while a card is up. */
  part: RailPart | null;
};

/** The chapters of a lesson as the rail lists them. */
export function railChapters(chapters: readonly LessonChapterProps[], totalFrames: number): RailChapter[] {
  return chapters.map((chapter, index) => {
    const next = chapters[index + 1];
    return {
      number: String(chapter.number),
      title: chapter.title,
      topic: chapter.kicker,
      sections: sectionsOf(chapter.video.scenes, chapter.video.parts).map((section) => ({title: sectionTitle(section), from: section.from, to: section.to})),
      start: chapter.card ? chapter.card.from : 0,
      end: next ? (next.card ? next.card.from : next.from) : totalFrames,
      from: chapter.from,
      to: chapter.from + chapter.durationInFrames,
    };
  });
}

/** The rail at a frame of the lesson. */
export function railAt(chapters: readonly RailChapter[], frame: number, totalFrames: number, tempo: Tempo = STEADY_TEMPO): RailState {
  const board = tempo.board;
  const rise = board?.highlight.rise ?? tempo.draw;
  const fall = board?.highlight.fall ?? tempo.draw;
  const sweepFrames = board?.sweep.frames ?? tempo.draw;
  const last = chapters.length - 1;
  const states = chapters.map((chapter, index): RailChapterState => {
    // The first chapter is marked from the first frame, whole, as the header's lines are; the others as their card
    // comes. Every chapter but the last lets go from its end over `fall` frames, the first one too.
    const on = chapter.start <= 0 ? 1 : clamp01(easeOut(ramp(frame, chapter.start, rise)));
    const off = index === last ? 0 : easeInOut(ramp(frame, chapter.end, fall));
    const current = frame < chapter.start ? 0 : clamp01(on - off);
    const sweep = frame < chapter.start || current <= 0 ? 0 : chapter.start <= 0 ? 1 : easeInOut(ramp(frame, chapter.start, sweepFrames));
    // A chapter is ticked as it ends: as the next card comes. The last is never over while the lesson lasts.
    if (index === last || frame < chapter.end) return {over: false, current, sweep, ticked: 0, ...(board ? {tick: {scale: 1, opacity: 0}} : {})};
    if (!board) return {over: true, current, sweep, ticked: clamp01(ramp(frame, chapter.end, RAIL_TICK_FRAMES))};
    const tickAt = chapter.end + board.tick.delay;
    const tick = frame < tickAt ? {scale: 1, opacity: 0} : {scale: board.tick.from + (1 - board.tick.from) * clamp01((frame - tickAt + 1) / board.tick.grow), opacity: clamp01((frame - tickAt + 1) / board.tick.fade)};
    return {over: true, current, sweep, ticked: frame < tickAt ? 0 : 1, tick};
  });

  // The part line is the chapter's that is on the board, from its first frame to its last; none during a card.
  const index = chapters.findIndex((chapter) => frame >= chapter.from && frame < chapter.to);
  let part: RailPart | null = null;
  if (index >= 0) {
    const chapter = chapters[index]!;
    const fade = board?.section.fade ?? tempo.change.leave;
    const fadeIn = chapter.from <= 0 ? 1 : clamp01((frame - chapter.from + 1) / fade);
    // Gone by the chapter's last frame: the card after it has no part line.
    const fadeOut = index === last ? 1 : 1 - ramp(frame, chapter.to - fade, fade - 1);
    part = {chapter: index, opacity: clamp01(fadeIn * fadeOut), state: sectionsAt(chapter.sections, frame - chapter.from, tempo)};
  }
  return {progress: clamp01(frame / Math.max(1, totalFrames - 1)), chapters: states, part};
}
