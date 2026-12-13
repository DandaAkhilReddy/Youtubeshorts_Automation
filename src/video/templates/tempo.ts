import type {Tempo} from './types';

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
