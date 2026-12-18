/**
 * Finding where a narration take is silent, so it is only ever cut while nobody
 * is speaking.
 *
 * The voice model's alignment says when each character starts, but not when the
 * voice actually goes quiet: it stretches a closing full stop over the pause
 * that follows, and a word is often audible a little before its aligned start.
 * Cutting by the alignment alone leaves a blip of the next word in front of
 * every inserted pause. The samples settle it.
 */
import {SAMPLE_RATE} from '../core/constants';
import type {TakeSegment} from '../core/timing';
import {lastAudibleSample} from './pcm';

const WINDOW = Math.round(0.02 * SAMPLE_RATE);
const HOP = Math.round(0.005 * SAMPLE_RATE);
/** A window is quiet when it is within this much of the quietest window of the gap... */
const ABOVE_FLOOR_DB = 12;
/** ...or under this level whatever the rest of the gap sounds like. */
const QUIET_DB = -60;
/** The ends of a take are trimmed only into a stretch at least this quiet; otherwise everything is kept. */
const SILENT_DB = -45;
/** How far before the first word to look for the start of the take's speech. */
const LEAD_SEARCH_S = 0.6;
/** Silence kept in front of the first word and behind the last one, so neither is clipped. */
const KEEP_BEFORE_S = 0.05;
const KEEP_AFTER_S = 0.12;

export type QuietRun = {
  /** Seconds from the start of the take. */
  start: number;
  end: number;
  /** Level of its loudest 20 ms, in dBFS. */
  peakDb: number;
};

const toDb = (meanSquare: number): number => (meanSquare <= 0 ? -Infinity : 10 * Math.log10(meanSquare));

/**
 * The quiet stretches of a take between two times, earliest first. Empty only
 * when the range is shorter than one 20 ms window. A window is quiet under
 * `quietDb` when it is given, and otherwise under a level found from the range.
 */
export function quietRuns(samples: Float32Array, from: number, to: number, quietDb?: number): QuietRun[] {
  const first = Math.max(0, Math.round(from * SAMPLE_RATE));
  const last = Math.min(samples.length, Math.round(to * SAMPLE_RATE));
  const levels: number[] = [];
  for (let at = first; at + WINDOW <= last; at += HOP) {
    let sum = 0;
    for (let i = at; i < at + WINDOW; i++) sum += samples[i]! * samples[i]!;
    levels.push(sum / WINDOW);
  }
  if (levels.length === 0) return [];

  const floor = Math.min(...levels);
  const threshold = quietDb !== undefined ? 10 ** (quietDb / 10) : Math.max(floor * 10 ** (ABOVE_FLOOR_DB / 10), 10 ** (QUIET_DB / 10));
  const runs: QuietRun[] = [];
  for (let index = 0; index < levels.length; index++) {
    if (levels[index]! > threshold) continue;
    const start = index;
    let peak = levels[index]!;
    while (index + 1 < levels.length && levels[index + 1]! <= threshold) peak = Math.max(peak, levels[++index]!);
    // A run covers its windows in full: from the start of the first to the end of the last.
    runs.push({start: (first + start * HOP) / SAMPLE_RATE, end: (first + index * HOP + WINDOW) / SAMPLE_RATE, peakDb: toDb(peak)});
  }
  return runs;
}

/**
 * Where to cut a take, from its samples: in front of the first word, in the
 * middle of the silence between each pair of scenes, and just after the last
 * word has died away. Returns one more value than there are scenes, as
 * `planTimeline` expects them.
 */
export function findCuts(samples: Float32Array, segments: readonly TakeSegment[], takeEnd: number): number[] {
  if (segments.length === 0) return [];
  const firstWord = segments[0]!.speechStart;
  const lastWord = segments[segments.length - 1]!.speechEnd;

  // Start: as close to the first word as silence allows. Keeps everything when the take opens on sound.
  const leadFrom = Math.max(0, firstWord - LEAD_SEARCH_S);
  const lead = quietRuns(samples, leadFrom, firstWord).at(-1);
  const cuts = [lead && lead.peakDb <= SILENT_DB ? Math.max(lead.start, lead.end - KEEP_BEFORE_S) : leadFrom];

  // Between scenes: the middle of the longest quiet stretch of the gap.
  for (let i = 1; i < segments.length; i++) {
    const from = segments[i - 1]!.speechEnd;
    const to = Math.max(from, segments[i]!.speechStart);
    const longest = quietRuns(samples, from, to).reduce<QuietRun | null>((best, run) => (!best || run.end - run.start > best.end - best.start ? run : best), null);
    cuts.push(longest ? (longest.start + longest.end) / 2 : (from + to) / 2);
  }

  // End: shortly after the voice first falls silent. Keeps everything when it never does.
  const tailEnd = Math.max(lastWord, takeEnd);
  const tail = quietRuns(samples, lastWord, tailEnd).find((run) => run.peakDb <= SILENT_DB);
  cuts.push(tail ? Math.min(tail.end, tail.start + KEEP_AFTER_S) : tailEnd);
  return cuts;
}

/** A voice is not heard while its level stays this far under the median level of its speech: a breath, or the fading tail of a word, is that quiet. */
const UNHEARD_DB = 25;

/**
 * The pauses of a voice track: the stretches in which no voice is heard, earliest first, in seconds from its start.
 * A breath before a word belongs to the pause, so that a pause ends as the word after it is heard. The level of the
 * speech is the median of the track's 20 ms windows louder than `QUIET_DB`.
 */
export function voicePauses(samples: Float32Array): QuietRun[] {
  const end = samples.length / SAMPLE_RATE;
  const loud: number[] = [];
  for (let at = 0; at + WINDOW <= samples.length; at += WINDOW) {
    let sum = 0;
    for (let i = at; i < at + WINDOW; i++) sum += samples[i]! * samples[i]!;
    if (sum / WINDOW > 10 ** (QUIET_DB / 10)) loud.push(sum / WINDOW);
  }
  if (loud.length === 0) return quietRuns(samples, 0, end);
  loud.sort((a, b) => a - b);
  return quietRuns(samples, 0, end, toDb(loud[Math.floor(loud.length / 2)]!) - UNHEARD_DB);
}

/**
 * How far either side of a place where a lesson joins two stretches of a take (src/core/lesson.ts `chapterSplices`)
 * the take has to be silent, and how quiet silent is: nothing audible, as `lastAudibleSample` hears it.
 */
export const SPLICE_REACH_S = 0.02;
export const SPLICE_QUIET_DB = -50;
/** The level reported for digital silence, which has none. */
const SILENCE_DB = -120;

/**
 * The loudest sample of a take within `reach` seconds either side of a point, in dBFS: whether a cut there would cut
 * a sound short. `SILENCE_DB` where there is nothing at all.
 */
export function peakAround(samples: Float32Array, seconds: number, reach = SPLICE_REACH_S): number {
  const from = Math.max(0, Math.round((seconds - reach) * SAMPLE_RATE));
  const to = Math.min(samples.length, Math.round((seconds + reach) * SAMPLE_RATE));
  let peak = 0;
  for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(samples[i]!));
  return peak <= 0 ? SILENCE_DB : Math.max(SILENCE_DB, 20 * Math.log10(peak));
}

/**
 * Where a take can be cut between two times without cutting a sound short: the stretches of the points at which
 * nothing is audible within `SPLICE_REACH_S` either side (`peakAround` at `SPLICE_QUIET_DB` or under), earliest first,
 * each from its first such point to its last, in seconds of the take, to the sample. Empty when every point between
 * the two times is within reach of a sound. Unlike `quietRuns`, which calls quiet whatever is quiet for its range, this
 * is silence by one fixed level: a range that is all speech has none.
 */
export function silentStretches(samples: Float32Array, from: number, to: number): Array<{start: number; end: number}> {
  const first = Math.max(0, Math.round(from * SAMPLE_RATE));
  const last = Math.min(samples.length - 1, Math.round(to * SAMPLE_RATE));
  const reach = Math.round(SPLICE_REACH_S * SAMPLE_RATE);
  const audible = 10 ** (SPLICE_QUIET_DB / 20);
  const stretches: Array<{start: number; end: number}> = [];
  // `peakAround` at a point reads the samples from `reach` before it up to `reach` after it, that one left out: a
  // sound at sample k is heard from the points k - reach + 1 to k + reach. `next` is the first point no sound met so
  // far is heard from.
  let next = first;
  for (let k = Math.max(0, first - reach); k < Math.min(samples.length, last + reach) && next <= last; k++) {
    if (Math.abs(samples[k]!) <= audible) continue;
    if (k - reach >= next) stretches.push({start: next, end: Math.min(k - reach, last)});
    next = Math.max(next, k + reach + 1);
  }
  if (next <= last) stretches.push({start: next, end: last});
  return stretches.map((stretch) => ({start: stretch.start / SAMPLE_RATE, end: stretch.end / SAMPLE_RATE}));
}

/**
 * Where a take can be cut between two times without cutting a sound short, for a lesson that has to move a cut
 * (src/pipeline/lesson.ts): the middle of the longest of the take's silent stretches there (`silentStretches`), the
 * latest of them on a tie, to the sample, or null when there is none. The longest, because the range runs from the
 * start of the last word before the pause to the aligned start of the first word after it, and the alignment lags the
 * voice: a stretch other than the pause can be a stop closure inside either word, such as the one before the "p" of
 * "chips" at its start or the "t" of "But" at its end, and a closure is a few tens of milliseconds where the pause is
 * longer. Taking the latest would land in the closure of the first word after the pause and drop its start. Its
 * middle, as a Short cuts a pause (`findCuts`) and a tempo is joined (`endingCut` in src/tts/played.ts): as far from
 * both sounds as the pause allows. Pure: the same samples and range give the same point.
 */
export function spliceSilentPoint(samples: Float32Array, from: number, to: number): number | null {
  let best: {start: number; end: number} | undefined;
  for (const stretch of silentStretches(samples, from, to)) {
    // Compared in whole samples, so that a tie is a tie, and the later stretch wins it.
    const length = Math.round((stretch.end - stretch.start) * SAMPLE_RATE);
    if (best === undefined || length >= Math.round((best.end - best.start) * SAMPLE_RATE)) best = stretch;
  }
  if (best === undefined) return null;
  const point = Math.round(((best.start + best.end) / 2) * SAMPLE_RATE) / SAMPLE_RATE;
  return peakAround(samples, point) <= SPLICE_QUIET_DB ? point : null;
}

/** How far before the end of the last word the sound may stop: a trailing consonant can fade below the threshold. */
const END_TOLERANCE_S = 1;

const seconds = (value: number): string => `${value.toFixed(1)} s`;

/**
 * What is wrong with an assembled voice track, or null when it holds the whole
 * narration: every scene must have sound in the stretch where it is spoken, and
 * the sound must last until about the end of the last word.
 *
 * This is the only point where the voice can be checked on its own. Once the
 * music bed is mixed under it, a track whose narration stops early is as loud
 * and as long as a complete one.
 */
export function voiceTrackProblem(track: Float32Array, scenes: ReadonlyArray<{start: number; end: number}>): string | null {
  const lastAudible = lastAudibleSample(track);
  if (lastAudible < 0) return 'the voice track is silent';
  for (const [index, scene] of scenes.entries()) {
    const from = Math.max(0, Math.round(scene.start * SAMPLE_RATE));
    const to = Math.min(track.length, Math.round(scene.end * SAMPLE_RATE));
    if (lastAudibleSample(track.subarray(from, to)) < 0) {
      return `scene ${index + 1} of ${scenes.length} should be spoken from ${seconds(scene.start)} to ${seconds(scene.end)}, but the voice is silent there`;
    }
  }
  const voiceEnd = scenes[scenes.length - 1]?.end ?? 0;
  const soundEnd = (lastAudible + 1) / SAMPLE_RATE;
  if (soundEnd < voiceEnd - END_TOLERANCE_S) {
    return `the voice stops at ${seconds(soundEnd)}, but the narration should run until ${seconds(voiceEnd)}`;
  }
  return null;
}
