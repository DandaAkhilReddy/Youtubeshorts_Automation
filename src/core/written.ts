/**
 * The words a 3-minute Short writes on the board by hand, and when: its case note (src/video/chrome/caseNote.ts).
 *
 * The hook's written question (`hook` of the storyboard) is written in marker on a sticky note at the top of the
 * stage, word by word, each word as the voice says it; it stays until "Here's how." ends the hook. The why scene asks
 * the question back, and it is written again as it is said; it stays through the recap, where the note grows into a
 * prescription: the recap's notes, one line each on its cue, a tick on each, the channel's doctor's signature, and a
 * tick on the question. The next scene's note is the next case's question, written the same way under "NEXT CASE".
 *
 * Nothing here is new in a storyboard: the written question is the `hook` line, the prescription's lines are the
 * notes the recap writes in the strip under the stage, and the next case's question is the note of the next scene.
 * What this module adds is only when each word is written, from the voice timing, so it is worked out once in the
 * resolver and handed to the renderer as frames (`CaseNote` in src/core/resolve.ts).
 *
 * A written word is written when the voice says the same word: it is matched, in order, to the words spoken in its
 * stretch of narration (an English hook line shortens the spoken question in its own words, and says most of them).
 * A word the voice does not say is put between the words around it that it does say, or a little before the first or
 * after the last of them; and a line the voice says none of (a Hindi or Telugu narration of an English line) is
 * spread evenly over its stretch. No Node APIs: this is bundled into the browser.
 */
import {splitWords} from './narration';
import type {TimedWord} from './timing';

/** A word as the board writes it: its text, and the second of the video the marker starts it at. */
export type TimedWriting = {text: string; at: number};

/** The most lines a prescription holds: one for each note the recap writes, four at most. */
export const RX_LINES_MOST = 4;

/** How far apart two written words the voice does not say are put, before the first said one or after the last, in seconds: a word's worth of speech. */
export const UNSAID_STEP_S = 0.25;

/** A word as it is compared: in small letters, without its punctuation ("Here's" is "heres", "order?" is "order"). */
export const comparable = (word: string): string => word.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');

/**
 * When each word of `text` is written, if it is written as `spoken` says it over the stretch `span` (seconds of the
 * video): a word the voice says in the stretch at the start of that word, matched in order, and every other word
 * between those, as the module says. Never earlier than `span.from` or later than `span.to`, and never before the word
 * written before it.
 */
export function writeAlong(text: string, spoken: readonly TimedWord[], span: {from: number; to: number}): TimedWriting[] {
  const written = splitWords(text).map((word) => word.text);
  const to = Math.max(span.from, span.to);
  const said = spoken.filter((word) => word.start >= span.from - 1e-6 && word.start <= to + 1e-6);
  // Matched in order: each written word to the first word said after the last one matched that is the same word.
  const anchors: Array<number | undefined> = [];
  let next = 0;
  for (const word of written) {
    const key = comparable(word);
    const found = key === '' ? -1 : said.findIndex((candidate, index) => index >= next && comparable(candidate.text) === key);
    anchors.push(found >= 0 ? said[found]!.start : undefined);
    if (found >= 0) next = found + 1;
  }
  const known = anchors.flatMap((at, index) => (at === undefined ? [] : [index]));
  const times: number[] = new Array<number>(written.length).fill(span.from);
  if (known.length === 0) {
    // None of it is said: spread over the stretch, the first word at its start.
    written.forEach((_, index) => (times[index] = span.from + ((to - span.from) * index) / Math.max(1, written.length)));
  } else {
    const first = known[0]!;
    const last = known[known.length - 1]!;
    for (let index = 0; index < written.length; index++) {
      const at = anchors[index];
      if (at !== undefined) times[index] = at;
      else if (index < first) {
        // Just before the first word said, a word's worth apart; squeezed between the stretch's start and that word if there is no room.
        const room = anchors[first]! - span.from;
        const step = Math.min(UNSAID_STEP_S, room / (first + 1));
        times[index] = anchors[first]! - (first - index) * step;
      } else if (index > last) {
        const room = to - anchors[last]!;
        const step = Math.min(UNSAID_STEP_S, room / (written.length - last));
        times[index] = anchors[last]! + (index - last) * step;
      } else {
        // Between the said words around it, spaced by the words in between.
        const before = known.filter((k) => k < index).at(-1)!;
        const after = known.find((k) => k > index)!;
        times[index] = anchors[before]! + ((anchors[after]! - anchors[before]!) * (index - before)) / (after - before);
      }
    }
  }
  // Written left to right: never before the word before it, and inside the stretch.
  let floor = span.from;
  return written.map((word, index) => {
    const at = Math.min(to, Math.max(floor, times[index]!));
    floor = at;
    return {text: word, at};
  });
}

/**
 * The stretch of a hook's narration that asks its question: from its first word to the end of the first word that
 * ends on a question mark, or all of it when none does.
 */
export function questionSpan(words: readonly TimedWord[]): {from: number; to: number} {
  if (words.length === 0) return {from: 0, to: 0};
  const asked = words.findIndex((word) => /[?？]["'”’)]*$/u.test(word.text));
  return {from: words[0]!.start, to: words[asked < 0 ? words.length - 1 : asked]!.end};
}
