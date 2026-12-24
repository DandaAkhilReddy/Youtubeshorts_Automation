/**
 * The header of a video with low captions (a 3-minute Short) says what the video is and then gets out of the way.
 * Its title and the line under it are on the board from the first frame through the hook, so whichever frame a feed
 * shows as the video's picture still says what it is about; when the hook scene is over ("Here's how.") they leave,
 * and never come back. The channel's mark stays, going up into the top corner of the header, and the board (the
 * stage, the strip and the captions, one layer) moves up and grows into the room they leave, from
 * `GROWN_BOARD` to `GROWN_BOARD_OPEN`, in one transform along the same eased curve.
 *
 * Pure functions of the frame, so that the Short, the lesson that draws each chapter like its Short, and the tests
 * all agree. Nothing here changes where anything is laid out: every check of a storyboard is made on the board as it
 * is laid out, and this only says how the whole board is drawn on the frame.
 */
import type {SceneRole} from '../../core/storyboard';
import {easeInOut, ramp} from '../kit/anim';
import type {Tempo} from '../templates';
import {GROWN_BOARD, GROWN_BOARD_OPEN, LESSON_WIDE_BOARD, LESSON_WIDE_BOARD_END, LESSON_WIDE_BOARD_OPEN} from '../theme';

/** When the header leaves: its first frame of leaving, and how many frames it takes. */
export type HeaderExit = {from: number; frames: number; rise: number};

/**
 * When the header of a video leaves, or null when it stays for the whole video (a video without low captions, every
 * 59-second Short). It starts to leave on the first frame after the hook scene (the scene whose role is `hook`; in a
 * video without one, the first scene), when the hook's picture has gone and the board stands empty before the first
 * part comes in, and it takes the look's `header.leave` frames (`BoardMotion`), or, in a tempo without a board's
 * motion, as long as a change of scene.
 */
export function headerExitFor(
  scenes: ReadonlyArray<{from: number; durationInFrames: number; role?: SceneRole}>,
  /** Whether the video's board is drawn larger than it is laid out: `grownBoardFor(brand, format)` is not null. */
  grown: boolean,
  tempo: Tempo,
): HeaderExit | null {
  if (!grown || scenes.length < 2) return null;
  const hook = scenes.find((scene) => scene.role === 'hook') ?? scenes[0]!;
  const header = tempo.board?.header ?? {leave: tempo.change.leave + tempo.change.enter, rise: 0};
  return {from: hook.from + hook.durationInFrames, frames: header.leave, rise: header.rise};
}

/**
 * The parts a header that leaves names on its line: only those that start before it leaves. A part that starts as
 * the header goes (the first part, which follows the hook) would be written in only to fade out with it, and once
 * the header has gone its line is not drawn, so through the exit the line keeps what it said through the hook.
 * A header that stays names every part.
 */
export function headerSections<T extends {from: number}>(sections: readonly T[], exit: HeaderExit | null): readonly T[] {
  return exit ? sections.filter((section) => section.from < exit.from) : sections;
}

/**
 * How far the header has left at `frame`, eased: 0 is the whole header (the title, the line under it and the mark in
 * its place), 1 is the mark alone in the top corner. Always 0 for a header that stays.
 */
export const headerPresence = (frame: number, exit: HeaderExit | null): number => (exit ? easeInOut(ramp(frame, exit.from, exit.frames)) : 0);

/**
 * How the board of a video with low captions is drawn on the frame at `frame`: `GROWN_BOARD` until the header
 * leaves, `GROWN_BOARD_OPEN` once it has, and between the two, along the header's curve, while it leaves. The scale
 * and the point the stage's top middle lands on move together, so every point of the board moves along a straight
 * line between where it is in the one and where it is in the other: what both keep inside the frame's safe lines,
 * every frame between keeps inside them too.
 */
export function boardTransform(frame: number, exit: HeaderExit | null): typeof GROWN_BOARD {
  const t = headerPresence(frame, exit);
  if (t <= 0) return GROWN_BOARD;
  if (t >= 1) return GROWN_BOARD_OPEN;
  const mix = (a: number, b: number): number => a + (b - a) * t;
  return {
    scale: mix(GROWN_BOARD.scale, GROWN_BOARD_OPEN.scale),
    origin: GROWN_BOARD.origin,
    at: {x: mix(GROWN_BOARD.at.x, GROWN_BOARD_OPEN.at.x), y: mix(GROWN_BOARD.at.y, GROWN_BOARD_OPEN.at.y)},
  };
}

/** How many frames the widescreen lesson takes to make room for YouTube's end screen: a calm second. */
export const LESSON_END_FRAMES = 30;

/**
 * How far a chapter of the widescreen lesson has made room for YouTube's end screen at `frame` (of the chapter), eased:
 * 0 before `endFrom`, 1 once `LESSON_END_FRAMES` have gone. Null `endFrom`: a chapter the end screen is not over.
 */
export const lessonEndPresence = (frame: number, endFrom: number | null): number => (endFrom === null ? 0 : easeInOut(ramp(frame, endFrom, LESSON_END_FRAMES)));

/** How many frames a chapter's board of the widescreen lesson takes to grow into the room its title leaves. */
export const LESSON_BOARD_GROW = 15;

/**
 * How a chapter's board is drawn on the widescreen lesson's frame at `frame` (of the chapter): `LESSON_WIDE_BOARD`
 * under the header through the hook and while its title leaves, `LESSON_WIDE_BOARD_OPEN` once it has gone (growing,
 * eased, over `LESSON_BOARD_GROW` frames from the header's last, so it never reaches a title still to be seen), and
 * `LESSON_WIDE_BOARD_END`, inside the left half, over the lesson's last seconds. Scale and place move together, so
 * every point of the board moves on a straight line between where each has it.
 */
export function lessonBoardTransform(frame: number, exit: HeaderExit | null, endFrom: number | null): typeof GROWN_BOARD {
  const mix = (a: typeof GROWN_BOARD, b: typeof GROWN_BOARD, t: number): typeof GROWN_BOARD =>
    t <= 0 ? a : t >= 1 ? b : {scale: a.scale + (b.scale - a.scale) * t, origin: a.origin, at: {x: a.at.x + (b.at.x - a.at.x) * t, y: a.at.y + (b.at.y - a.at.y) * t}};
  const open = mix(LESSON_WIDE_BOARD, LESSON_WIDE_BOARD_OPEN, exit ? easeInOut(ramp(frame, exit.from + exit.frames, LESSON_BOARD_GROW)) : 1);
  return mix(open, LESSON_WIDE_BOARD_END, lessonEndPresence(frame, endFrom));
}
