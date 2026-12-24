/**
 * From a storyboard's narration to the text sent to the voice model, and from
 * the model's character alignment back to scene, cue and word timings.
 *
 * The text sent is each scene's narration as the voice is to read it, delivery
 * tags included (`request` in src/core/narration.ts), and the alignment the
 * model returns covers every character of it, a tag's as much as a word's: the
 * owner's clone took about a hundredth of a second over the letters of a
 * [pause] and put the pause itself on the spaces around them. Everything read
 * back here is of what is spoken: a scene starts with its first spoken
 * character and ends with its last spoken letter, and every cue and word is
 * found through the place of its spoken characters in the request
 * (`requestAt`), so that a tag before a word moves neither the word nor a cue
 * on it. tests/tts/tags.test.ts holds this to the alignment of a real take.
 */
import {findCuts} from '../audio/quiet';
import type {Language} from '../core/languages';
import {codePointLength, parseNarration, splitWords, type ParsedNarration} from '../core/narration';
import {FORMATS, type Format} from '../core/format';
import {planTimeline, takeToTimeline, type SceneTiming, type TakeSegment, type TimelinePlan, type VoiceTiming} from '../core/timing';
import type {Alignment} from './cache';

/** A paragraph break between scenes gives the voice a natural beat to breathe. */
export const SCENE_SEPARATOR = '\n\n';

export type NarrationScript = {
  language: Language;
  /** Exactly what is sent to the voice model: each scene's `request`, delivery tags and all. */
  text: string;
  /**
   * Where each scene sits in `text`, in code points (`end` exclusive): its `parsed.request`. Its spoken character at
   * `offset` is at `start + parsed.requestAt[offset]` in `text`.
   */
  scenes: Array<{start: number; end: number; parsed: ParsedNarration}>;
};

/** What a narration script is built from: a storyboard's topic, and the id and narration of each of its scenes. */
export type NarratedScenes = {topicId: string; scenes: ReadonlyArray<{id: string; narration: Partial<Record<Language, string>>}>};

export function buildNarrationScript(storyboard: NarratedScenes, language: Language): NarrationScript {
  const scenes: NarrationScript['scenes'] = [];
  const parts: string[] = [];
  let cursor = 0;
  const separatorLength = codePointLength(SCENE_SEPARATOR);
  storyboard.scenes.forEach((scene, index) => {
    const raw = scene.narration[language];
    if (raw === undefined) throw new Error(`Scene "${scene.id}" of "${storyboard.topicId}" has no ${language} narration`);
    const parsed = parseNarration(raw);
    if (index > 0) cursor += separatorLength;
    const length = codePointLength(parsed.request);
    scenes.push({start: cursor, end: cursor + length, parsed});
    parts.push(parsed.request);
    cursor += length;
  });
  return {language, text: parts.join(SCENE_SEPARATOR), scenes};
}

const isSpace = (ch: string | undefined): boolean => ch === undefined || /^\s*$/u.test(ch);
/** A letter, a digit or a mark that belongs to one (Devanagari and Telugu vowel signs are marks). */
const isSpoken = (ch: string | undefined): boolean => ch !== undefined && /[\p{L}\p{N}\p{M}]/u.test(ch);

/**
 * How an alignment is looked up by the place of a character in the text sent: exactly, when it has a character for
 * each of the text's, and otherwise in proportion, which keeps a take whose alignment the model shortened or lengthened
 * usable (`approximate`).
 */
export function alignmentLookup(script: Pick<NarrationScript, 'text'>, alignment: Alignment): {startAt: (offset: number) => number; endAt: (offset: number) => number; exact: boolean} {
  const textLength = codePointLength(script.text);
  const count = alignment.characters.length;
  if (count === 0 || alignment.starts.length !== count || alignment.ends.length !== count) {
    throw new Error('The voice model returned an empty or inconsistent character alignment');
  }
  // The API aligns per character of the input. If the counts differ (for example a
  // character it merged or split), fall back to proportional lookup rather than fail.
  const exact = count === textLength;
  const indexOf = (offset: number): number =>
    exact ? Math.min(count - 1, Math.max(0, offset)) : Math.min(count - 1, Math.max(0, Math.round((offset / Math.max(1, textLength - 1)) * (count - 1))));
  return {startAt: (offset) => alignment.starts[indexOf(offset)]!, endAt: (offset) => alignment.ends[indexOf(offset)]!, exact};
}

/**
 * Where each scene is spoken in a take, by its alignment (`startAt`, `endAt`): from the start of its first spoken
 * character to the end of its last spoken letter. A delivery tag is not spoken, so a scene that opens on one starts
 * with the word after it, and one that ends on a [long pause] ends with the last word before it: the pause is the
 * scene's gap, as the break after a full stop is. `pauseEnds` is where the last character of each scene's text ends,
 * a tag or closing punctuation, over which the model stretches the pause that follows.
 */
export function speechOf(script: NarrationScript, startAt: (offset: number) => number, endAt: (offset: number) => number): {segments: TakeSegment[]; pauseEnds: number[]} {
  const chars = Array.from(script.text);
  const pauseEnds: number[] = [];
  const segments: TakeSegment[] = script.scenes.map((scene) => {
    const spoken = Array.from(scene.parsed.text);
    const sent = (offset: number): number => scene.start + scene.parsed.requestAt[offset]!;
    let last = scene.end - 1;
    while (last > scene.start && isSpace(chars[last])) last--;
    pauseEnds.push(endAt(last));
    if (spoken.length === 0) return {speechStart: startAt(scene.start), speechEnd: startAt(scene.start) + 0.05};
    const first = sent(0);
    // Speech ends with the last letter. Counting the full stop would put the end of the scene, and the cut, at the far side of the pause.
    let lastSpoken = spoken.length - 1;
    while (lastSpoken > 0 && !isSpoken(spoken[lastSpoken])) lastSpoken--;
    if (!isSpoken(spoken[lastSpoken])) lastSpoken = spoken.length - 1;
    return {speechStart: startAt(first), speechEnd: Math.max(endAt(sent(lastSpoken)), startAt(first) + 0.05)};
  });
  // Guard against alignments that are not monotonic across a scene boundary.
  for (let i = 1; i < segments.length; i++) {
    segments[i]!.speechStart = Math.max(segments[i]!.speechStart, segments[i - 1]!.speechEnd);
    segments[i]!.speechEnd = Math.max(segments[i]!.speechEnd, segments[i]!.speechStart + 0.05);
  }
  return {segments, pauseEnds};
}

export type TakeTiming = {
  timing: VoiceTiming;
  timeline: TimelinePlan;
  /** Seconds of speech in the raw take, first word to last word. */
  rawSpeechSeconds: number;
  /** True when the alignment did not match the text character for character and timings were interpolated. */
  approximate: boolean;
};

/**
 * Convert a character alignment into timings on the timeline of a video: the
 * 59-second Short's unless another `format` is named.
 * Throws NarrationTooLongError when the take cannot be made to fit.
 *
 * Pass the decoded take as `samples` whenever it is at hand: the take is then
 * cut where the audio is silent. Without it the cuts are placed from the
 * alignment alone, which is good enough for tests and estimates only.
 */
export function timingFromAlignment(script: NarrationScript, alignment: Alignment, takeSeconds: number, samples?: Float32Array, format: Format = FORMATS.short59): TakeTiming {
  const {startAt, endAt, exact} = alignmentLookup(script, alignment);
  const {segments, pauseEnds} = speechOf(script, startAt, endAt);

  const lastSegment = segments[segments.length - 1]!;
  const takeEnd = Math.max(takeSeconds, lastSegment.speechEnd);
  const cuts = samples
    ? findCuts(samples, segments, takeEnd)
    : [
        segments[0]!.speechStart,
        ...segments.slice(1).map((segment, i) => (segments[i]!.speechEnd + segment.speechStart) / 2),
        // Without the audio, keep the whole pause after the last word rather than risk clipping its tail.
        Math.min(takeEnd, Math.max(lastSegment.speechEnd, pauseEnds[pauseEnds.length - 1]!)),
      ];
  const timeline = planTimeline(segments, takeEnd, cuts, format);

  const scenes: SceneTiming[] = script.scenes.map((scene, index) => {
    const segment = segments[index]!;
    const toTimeline = (takeTime: number): number => takeToTimeline(timeline, index, takeTime);
    /** Where the spoken character at `offset` of the scene is in the text sent: past any tag before it. */
    const sent = (offset: number): number => scene.start + scene.parsed.requestAt[offset]!;
    const spokenLength = scene.parsed.requestAt.length - 1;
    const cueTimes: Record<string, number> = {};
    for (const [id, offset] of Object.entries(scene.parsed.cues)) {
      cueTimes[id] = toTimeline(offset >= spokenLength ? segment.speechEnd : Math.max(segment.speechStart, startAt(sent(offset))));
    }
    const words = splitWords(scene.parsed.text).map((word) => {
      const start = toTimeline(Math.max(segment.speechStart, startAt(sent(word.start))));
      const end = toTimeline(Math.min(segment.speechEnd, endAt(sent(word.end - 1))));
      return {text: word.text, start, end: Math.max(end, start + 0.02)};
    });
    return {start: toTimeline(segment.speechStart), end: toTimeline(segment.speechEnd), cueTimes, words};
  });

  return {
    timing: {language: script.language, source: 'tts', scenes},
    timeline,
    rawSpeechSeconds: segments[segments.length - 1]!.speechEnd - segments[0]!.speechStart,
    approximate: !exact,
  };
}
