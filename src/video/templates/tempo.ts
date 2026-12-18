import type {BoardMotion, Tempo} from './types';

/**
 * How every 59-second Short moves, in every look: the numbers its storyboards were written, timed and checked
 * against. They were constants of the drawing code before a look could name a tempo of its own, and a video that
 * names no format, or a look that names no tempo, still moves exactly like this.
 */
export const STEADY_TEMPO: Tempo = {
  draw: 14,
  travel: 'eased',
  travelFade: 0,
  pulse: {rise: 13, hold: 0, fall: 13},
  count: 72,
  change: {leave: 8, empty: 0, enter: 10},
};

/** Frames a scene change takes from the first frame the old picture fades to the last the new one comes in. */
export const changeFrames = (tempo: Tempo): number => tempo.change.leave + tempo.change.empty + tempo.change.enter;

/**
 * How the pieces of a 3-minute Short move on the board: the numbers measured from the two reference explainers
 * (the table "Our pieces: the numbers to build to", kept in docs/DESIGN_3MIN.md). Frames at 30 a second.
 */
export const BOARD_MOTION: BoardMotion = {
  // 338 px a second on the 1920 px side of the frame: 11.3 px a frame, 18 to 54 frames an arrow.
  travel: {speed: 11.3, least: 18, most: 54, short: 28, replyGap: 10, burstGap: 15},
  arrival: {delay: 1, rise: 10, hold: 4, fall: 10},
  ping: {from: 1.55, faint: 0.12, close: 10, hold: 2, open: 10, to: 1.5},
  highlight: {rise: 18, fall: 15},
  line: {labelFrom: 2, label: 3},
  enter: {outline: 12, inkFrom: 4, ink: 4},
  pop: {overshoot: 0.012},
  count: {fade: 4},
  card: {fade: 4, rise: 0.08, riseFrames: 8},
  sweep: {frames: 21, gap: 10},
  tick: {delay: 5, fade: 8, from: 0.63, grow: 3, settle: 0.7, settleFrames: 14, takeaway: 6},
  dim: {level: 0.4, frames: 14},
  change: {emptyAtPart: 15},
  section: {fade: 6, underline: 18},
  code: {panel: 4, line: 11, each: 6, apart: 4, others: 0.34, note: 6},
  underline: 18,
  header: {leave: 15, rise: 24},
};

/**
 * The tempo of a 3-minute Short on the white board and the dark one. A line is drawn over 17 frames, a message
 * keeps one speed and fades over 5 frames at each end, a `pulse` step is a ring 22 frames long, a number counts
 * over 66 frames, and at a change of scene the old picture leaves over 11 frames, the board is empty for 4 (15 at
 * a new part) and a picture shown whole comes in over 14.
 */
export const BOARD_TEMPO: Tempo = {
  draw: 17,
  travel: 'linear',
  travelFade: 5,
  pulse: {rise: 10, hold: 2, fall: 10},
  count: 66,
  change: {leave: 11, empty: 4, enter: 14},
  board: BOARD_MOTION,
};
