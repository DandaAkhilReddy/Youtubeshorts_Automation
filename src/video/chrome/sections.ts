/**
 * The section line of a header and the progress marks beside it, at a frame.
 *
 * A video with parts names the part being taught under its title: "1 · Part title". The line is written in by
 * hand when its part starts and a marker underline is drawn under it; just before the next part it is wiped, and
 * the next one is written. While no part is taught (the hook, the agenda, from the recap on) the line is the topic
 * of the video, as on a video without parts. Beside it there is one small mark for each part, filled in when its
 * part is done.
 *
 * Pure: a function of the sections, the frame and the tempo, so any frame can be drawn without the ones before it.
 */
import {clamp01, easeOut, ramp} from '../kit/anim';
import type {Tempo} from '../templates';

/** A part of the video in its header: what the line says while it is taught, and the frames it is taught in. */
export type HeaderSection = {title: string; from: number; to: number};

/** Frames a section line takes to be written, and how long after its first letter its underline starts to be drawn. */
export const SECTION_WRITE = 12;
export const SECTION_UNDER_AFTER = 4;
/** Frames a progress mark takes to fill in once its part is done. */
export const MARK_FILL = 10;

/** A line of the header at a frame: how strong it is, how far it is written, and how much of its underline is drawn. */
export type SectionLine = {opacity: number; written: number; under: number};

export type SectionsState = {
  /** The topic of the video: it has the line whenever no part is being taught. */
  topic: SectionLine;
  /** The line of each section. */
  lines: SectionLine[];
  /** The mark of each section: how far it is filled in, and whether its part is the one being taught. */
  marks: Array<{fill: number; current: boolean}>;
};

/**
 * A line that has the board from `from` up to `to`. It is written once the line before it is gone and the board
 * has stood empty for a moment, as a scene is (`Tempo.change`), and wiped over the last frames before `to`. The
 * line the video starts with is on the board from the first frame.
 */
function lineAt(frame: number, from: number, to: number, tempo: Tempo): SectionLine {
  if (frame < from || frame >= to) return {opacity: 0, written: 0, under: 0};
  // On a board the words are not written and wiped: they fade in place, out over the last frames of their stretch
  // and in over the first of the next, and nothing moves. The marker line under them is drawn in, easing out.
  const section = tempo.board?.section;
  if (section) {
    return {
      opacity: (from <= 0 ? 1 : clamp01((frame - from + 1) / section.fade)) * (1 - ramp(frame, to - section.fade, section.fade)),
      written: 1,
      under: from <= 0 ? 1 : easeOut(ramp(frame, from, section.underline)),
    };
  }
  const {leave, empty} = tempo.change;
  const starts = from + empty;
  return {
    opacity: 1 - ramp(frame, to - leave, leave),
    written: from <= 0 ? 1 : clamp01(ramp(frame, starts, SECTION_WRITE)),
    under: from <= 0 ? 1 : easeOut(ramp(frame, starts + SECTION_UNDER_AFTER, tempo.draw)),
  };
}

export function sectionsAt(sections: readonly HeaderSection[], frame: number, tempo: Tempo): SectionsState {
  const inside = sections.some((section) => frame >= section.from && frame < section.to);
  // The topic has the stretch between the section that ended last and the one that starts next.
  const since = Math.max(-Infinity, ...sections.filter((section) => section.to <= frame).map((section) => section.to));
  const until = Math.min(Infinity, ...sections.filter((section) => section.from > frame).map((section) => section.from));
  return {
    topic: inside ? {opacity: 0, written: 0, under: 0} : lineAt(frame, since, until, tempo),
    lines: sections.map((section) => lineAt(frame, section.from, section.to, tempo)),
    marks: sections.map((section) => ({
      fill: easeOut(ramp(frame, section.to, MARK_FILL)),
      current: frame >= section.from && frame < section.to,
    })),
  };
}
