/**
 * From a storyboard's narration to the text sent to the voice model, and from
 * the model's character alignment back to scene, cue and word timings.
 */
import {findCuts} from '../audio/quiet';
import type {Language} from '../core/languages';
import {codePointLength, parseNarration, splitWords, type ParsedNarration} from '../core/narration';
import {FORMATS, type Format} from '../core/format';
import type {AnyStoryboard} from '../core/storyboard';
import {planTimeline, takeToTimeline, type SceneTiming, type TakeSegment, type TimelinePlan, type VoiceTiming} from '../core/timing';
import type {Alignment} from './elevenlabs';

/** A paragraph break between scenes gives the voice a natural beat to breathe. */
export const SCENE_SEPARATOR = '\n\n';

export type NarrationScript = {
  language: Language;
  /** Exactly what is sent to the voice model. */
  text: string;
  /** Where each scene sits in `text`, in code points (`end` exclusive). */
  scenes: Array<{start: number; end: number; parsed: ParsedNarration}>;
};

export function buildNarrationScript(storyboard: Pick<AnyStoryboard, 'topicId' | 'scenes'>, language: Language): NarrationScript {
  const scenes: NarrationScript['scenes'] = [];
  const parts: string[] = [];
  let cursor = 0;
  const separatorLength = codePointLength(SCENE_SEPARATOR);
  storyboard.scenes.forEach((scene, index) => {
    const raw = scene.narration[language];
    if (raw === undefined) throw new Error(`Scene "${scene.id}" of "${storyboard.topicId}" has no ${language} narration`);
    const parsed = parseNarration(raw);
    if (index > 0) cursor += separatorLength;
    const length = codePointLength(parsed.text);
    scenes.push({start: cursor, end: cursor + length, parsed});
    parts.push(parsed.text);
    cursor += length;
  });
  return {language, text: parts.join(SCENE_SEPARATOR), scenes};
}

const isSpace = (ch: string | undefined): boolean => ch === undefined || /^\s*$/u.test(ch);
/** A letter, a digit or a mark that belongs to one (Devanagari and Telugu vowel signs are marks). */
const isSpoken = (ch: string | undefined): boolean => ch !== undefined && /[\p{L}\p{N}\p{M}]/u.test(ch);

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
  const startAt = (offset: number): number => alignment.starts[indexOf(offset)]!;
  const endAt = (offset: number): number => alignment.ends[indexOf(offset)]!;

  const chars = Array.from(script.text);
  /** Where each scene's closing punctuation ends: the model stretches it over the pause that follows. */
  const pauseEnds: number[] = [];
  const segments: TakeSegment[] = script.scenes.map((scene) => {
    let first = scene.start;
    let last = scene.end - 1;
    while (first < last && isSpace(chars[first])) first++;
    while (last > first && isSpace(chars[last])) last--;
    // Speech ends with the last letter. Counting the full stop would put the end of the scene, and the cut, at the far side of the pause.
    let lastSpoken = last;
    while (lastSpoken > first && !isSpoken(chars[lastSpoken])) lastSpoken--;
    if (!isSpoken(chars[lastSpoken])) lastSpoken = last;
    pauseEnds.push(endAt(last));
    return {speechStart: startAt(first), speechEnd: Math.max(endAt(lastSpoken), startAt(first) + 0.05)};
  });
  // Guard against alignments that are not monotonic across a scene boundary.
  for (let i = 1; i < segments.length; i++) {
    segments[i]!.speechStart = Math.max(segments[i]!.speechStart, segments[i - 1]!.speechEnd);
    segments[i]!.speechEnd = Math.max(segments[i]!.speechEnd, segments[i]!.speechStart + 0.05);
  }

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
    const cueTimes: Record<string, number> = {};
    for (const [id, offset] of Object.entries(scene.parsed.cues)) {
      const global = scene.start + offset;
      cueTimes[id] = toTimeline(global >= scene.end ? segment.speechEnd : Math.max(segment.speechStart, startAt(global)));
    }
    const words = splitWords(scene.parsed.text).map((word) => {
      const start = toTimeline(Math.max(segment.speechStart, startAt(scene.start + word.start)));
      const end = toTimeline(Math.min(segment.speechEnd, endAt(scene.start + word.end - 1)));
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
