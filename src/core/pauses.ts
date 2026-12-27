/**
 * When a line of words is heard, from the pauses of the voice track: shared by the caption track (src/core/srt.ts)
 * and the burned-in caption pages (`buildCaptionPages` in src/core/resolve.ts), so that a page comes up on screen
 * exactly when the same words come up in the uploaded subtitles.
 */
import type {TimedWord} from './timing';

/** A stretch of the voice track in which nobody speaks, in seconds on the video's timeline. */
export type Pause = {start: number; end: number};

/** A pause at least this long is one between words, not the silence of a stop consonant inside a word. */
const MIN_PAUSE_SECONDS = 0.08;
/** Pauses this close together are one: a click or a breath between them is not the voice coming back. */
const PAUSE_GAP_SECONDS = 0.04;
/** How much later than the alignment says a word starts its voice may come back and still be waited for. */
const LATE_VOICE_SECONDS = 0.15;

/** A line that starts after this ends a clause or a sentence, so its first word follows a pause. */
export const ENDS_CLAUSE = /[,;:–—\-.?!।]$/u;

/** The pauses of a voice track in the order they come, those with only a click or a breath between them made one. */
export function joinPauses(pauses: readonly Pause[]): Pause[] {
  const joined: Pause[] = [];
  for (const pause of [...pauses].sort((a, b) => a.start - b.start)) {
    const last = joined[joined.length - 1];
    if (last && pause.start - last.end <= PAUSE_GAP_SECONDS) last.end = Math.max(last.end, pause.end);
    else joined.push({start: pause.start, end: pause.end});
  }
  return joined;
}

/**
 * When the voice is heard saying `first`, the first word of a line that starts where the narration pauses: as the
 * last pause of the voice track (`joinPauses`) that ends after `after` and before the alignment's time for the word
 * (or a little after it) ends, or at the alignment's time when there is no such pause.
 *
 * The voice model's alignment can put the start of a word that follows a pause up to about half a second after the
 * voice comes back (it stretches the punctuation and the space before it), and now and then a little before. A line
 * that came up by the alignment would come up late, and the one before it would stay on screen while the next line
 * is already being said. `after` is the start of the word before, or of the line before when that came up later, so
 * that a line never comes up on the voice of a word it does not hold.
 */
export function heardFrom(first: TimedWord, after: number, pauses: readonly Pause[]): number {
  const ends = pauses.filter((pause) => pause.end - pause.start >= MIN_PAUSE_SECONDS && pause.end > after && pause.end <= first.start + LATE_VOICE_SECONDS).map((pause) => pause.end);
  return ends.length > 0 ? Math.max(...ends) : first.start;
}
