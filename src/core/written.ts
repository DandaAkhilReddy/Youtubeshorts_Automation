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
 * A written word is written when the voice says the same word (`matchable`: "Finds" is "find"): it is matched, in
 * order, to the words spoken in its stretch of narration (an English hook line shortens the spoken question in its
 * own words, and says most of them).
 * A word the voice does not say is put between the words around it that it does say, or a little before the first or
 * after the last of them. A line the voice says none of (a Hindi or Telugu narration of an English line) is written
 * by the scene's cue markers, which every language's narration marks at the same words: each word as far between the
 * two cues around it as the English narration says it there (`CueGuide`); and only a line the English narration does
 * not say either, or a scene with no cue in its stretch, is spread evenly over it. No Node APIs: this is bundled into
 * the browser.
 *
 * The words a line is matched to are those the voice says, as a timing has them (`TimedWord`): the spoken text of the
 * narration, in which a delivery tag ([pause], [curious], ...) is no word (src/core/narration.ts), timed by the take as it
 * is played (src/tts/played.ts), its ending at a tempo of its own when the voice has one. So a tag is never matched,
 * written or counted, and a cue guide reads the spoken text of the English narration, never the text sent to the voice.
 * tests/scenes/caseNoteVoice.test.ts holds both.
 */
import {parseNarration, splitWords} from './narration';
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
 * A word as it is matched to the words said: `comparable`, its plain English ending taken off, so that a written
 * "Finds" or "orders?" is written as the voice says "find" or "order" (an "s" not after another "s" on a word of four
 * letters or more, or an "ed" on one of five or more). For matching only: the word is written as it is written.
 */
export const matchable = (word: string): string => {
  const key = comparable(word);
  if (key.length >= 4 && /[a-z]s$/u.test(key) && !key.endsWith('ss')) return key.slice(0, -1);
  if (key.length >= 5 && /[a-z]ed$/u.test(key)) return key.slice(0, -2);
  return key;
};

/**
 * Which words of `text`, by their place in it, are the words of `key` (`hookKey` of a storyboard): the first run of
 * words of `text` that are those of `key`, compared without case or punctuation (`comparable`). None when `text` does
 * not say them.
 */
export function keyedWords(text: string, key: string): number[] {
  const words = splitWords(text).map((word) => comparable(word.text));
  const wanted = splitWords(key).map((word) => comparable(word.text)).filter((word) => word !== '');
  if (wanted.length === 0) return [];
  for (let start = 0; start + wanted.length <= words.length; start++) {
    if (wanted.every((word, k) => words[start + k] === word)) return wanted.map((_, k) => start + k);
  }
  return [];
}

/**
 * How to write a line the voice says none of: by the cue markers of its scene. `source` is the scene's narration in
 * the language the line is written in (English), with its cue markers; `times` the second of the video each cue is
 * said at in the narration being drawn; `upTo` where the line's stretch ends in it, as in the narration drawn: where
 * it first asks its question (a hook's), or at its end; and `from`, when the stretch starts at a cue rather than at
 * the narration's start (a next case, written from the cue of its note), that cue.
 */
export type CueGuide = {source: string; times: Readonly<Record<string, number>>; upTo: 'question' | 'all'; from?: string};

/** A word that ends a question: on a question mark, perhaps inside quotes or a bracket. */
const ASKS = /[?\uFF1F]["'\u201D\u2019)]*$/u;

/**
 * When each of the `written` words is written over `span` by the cues of `guide` (`CueGuide`): found in order in the
 * source, as `writeAlong` finds them in a take, by the place of their characters; a word the source does not say
 * between the words around it that it does; and each written as far in time between the two cues around it, said in
 * the stretch (or its start or end), as it is said along in characters between them in the source. Undefined when the
 * source says none of the words, or the narration drawn says none of its cues inside the stretch.
 */
function byCues(written: readonly string[], guide: CueGuide, span: {from: number; to: number}): number[] | undefined {
  const parsed = parseNarration(guide.source);
  const words = splitWords(parsed.text);
  if (words.length === 0 || span.to <= span.from) return undefined;
  // Where the stretch starts in the source: at its cue, or at the start.
  const start = guide.from === undefined ? 0 : parsed.cues[guide.from];
  if (start === undefined) return undefined;
  const asked = words.findIndex((word) => word.start >= start && ASKS.test(word.text));
  const end = guide.upTo === 'question' && asked >= 0 ? words[asked]!.end : words.at(-1)!.end;
  const said = words.filter((word) => word.start >= start && word.start < end);
  if (said.length === 0) return undefined;
  // Where each written word starts in the source: matched in order.
  const places: Array<number | undefined> = [];
  let next = 0;
  for (const word of written) {
    const key = matchable(word);
    const found = key === '' ? -1 : said.findIndex((candidate, index) => index >= next && matchable(candidate.text) === key);
    places.push(found >= 0 ? said[found]!.start : undefined);
    if (found >= 0) next = found + 1;
  }
  const known = places.flatMap((place, index) => (place === undefined ? [] : [index]));
  if (known.length === 0) return undefined;
  // A word the source does not say: between those around it, or a word's length before the first or after the last.
  const step = (end - start) / said.length;
  const at = places.map((place, index) => {
    if (place !== undefined) return place;
    const before = known.filter((k) => k < index).at(-1);
    const after = known.find((k) => k > index);
    if (before !== undefined && after !== undefined) return places[before]! + ((places[after]! - places[before]!) * (index - before)) / (after - before);
    if (after !== undefined) return Math.max(start, places[after]! - (after - index) * step);
    return Math.min(end, places[before!]! + (index - before!) * step);
  });
  // The cues of the stretch, in the source's order, each later than the one before in the source and in time.
  const anchors: Array<{place: number; time: number}> = [{place: start, time: span.from}];
  for (const id of parsed.order) {
    const place = parsed.cues[id];
    const time = guide.times[id];
    const last = anchors.at(-1)!;
    if (place === undefined || time === undefined || place <= last.place || place >= end || time <= last.time || time >= span.to) continue;
    anchors.push({place, time});
  }
  if (anchors.length < 2) return undefined;
  anchors.push({place: end, time: span.to});
  return at.map((place) => {
    // The two anchors around it: the last pair when it is at the end of the stretch.
    const found = anchors.findIndex((_, i) => i + 1 < anchors.length && place < anchors[i + 1]!.place);
    const k = found < 0 ? anchors.length - 2 : found;
    const [a, b] = [anchors[k]!, anchors[k + 1]!];
    return b.place <= a.place ? a.time : a.time + ((b.time - a.time) * (Math.min(place, b.place) - a.place)) / (b.place - a.place);
  });
}

/**
 * When each word of `text` is written, if it is written as `spoken` says it over the stretch `span` (seconds of the
 * video): a word the voice says in the stretch at the start of that word, matched in order, and every other word
 * between those, as the module says; when the voice says none of them, by the cues of `guide` if there is one, and
 * else spread evenly. Never earlier than `span.from` or later than `span.to`, and never before the word written
 * before it.
 */
export function writeAlong(text: string, spoken: readonly TimedWord[], span: {from: number; to: number}, guide?: CueGuide): TimedWriting[] {
  const written = splitWords(text).map((word) => word.text);
  const to = Math.max(span.from, span.to);
  const said = spoken.filter((word) => word.start >= span.from - 1e-6 && word.start <= to + 1e-6);
  // Matched in order: each written word to the first word said after the last one matched that is the same word.
  const anchors: Array<number | undefined> = [];
  let next = 0;
  for (const word of written) {
    const key = matchable(word);
    const found = key === '' ? -1 : said.findIndex((candidate, index) => index >= next && matchable(candidate.text) === key);
    anchors.push(found >= 0 ? said[found]!.start : undefined);
    if (found >= 0) next = found + 1;
  }
  const known = anchors.flatMap((at, index) => (at === undefined ? [] : [index]));
  const times: number[] = new Array<number>(written.length).fill(span.from);
  const guided = known.length === 0 && guide ? byCues(written, guide, {from: span.from, to}) : undefined;
  if (guided) {
    // None of it is said: written by the cues around each word.
    guided.forEach((at, index) => (times[index] = at));
  } else if (known.length === 0) {
    // None of it is said, and no cue to go by: spread over the stretch, the first word at its start.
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
  const asked = words.findIndex((word) => ASKS.test(word.text));
  return {from: words[0]!.start, to: words[asked < 0 ? words.length - 1 : asked]!.end};
}
