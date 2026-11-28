/**
 * Where the voice sits on the 59-second timeline.
 *
 * The narration is recorded as one take, then cut at scene boundaries and laid
 * out so that it starts after a short lead-in, never runs past the end, and any
 * spare time becomes breathing room between scenes and a hold at the end.
 * The same plan drives both the audio assembler and the animation timing, so the
 * two can never drift apart.
 */
import {
  DURATION_SECONDS,
  MAX_SCENE_GAP_S,
  MAX_TEMPO,
  MAX_VOICE_S,
  VOICE_LEAD_IN_S,
} from './constants';
import {LANGUAGE_INFO, type Language} from './languages';
import {codePointLength, parseNarration, splitWords} from './narration';
import type {Storyboard} from './storyboard';

export type TimedWord = {text: string; start: number; end: number};

/** Timing of one scene's narration on the final video timeline, in seconds. */
export type SceneTiming = {
  start: number;
  end: number;
  /** Cue id -> second at which the word after the marker starts. */
  cueTimes: Record<string, number>;
  words: TimedWord[];
};

export type VoiceTiming = {
  language: Language;
  /** "tts" when measured from a real take, "estimate" when guessed from text length. */
  source: 'tts' | 'estimate';
  scenes: SceneTiming[];
};

/** One scene as it sits inside the raw take, before layout. Seconds from the start of the take. */
export type TakeSegment = {
  /** Where the scene's first / last spoken character starts / ends. */
  speechStart: number;
  speechEnd: number;
};

export type TimelinePlan = {
  /** Playback rate applied to the whole take (1 = untouched, above 1 = faster). */
  tempo: number;
  /** Extra silence inserted before each scene after the first. */
  extraGap: number;
  /**
   * For each scene: the cut window taken from the (tempo-adjusted) take and the
   * second on the video timeline where that window starts.
   */
  placements: Array<{sourceStart: number; sourceEnd: number; timelineStart: number}>;
  /** Second on the video timeline at which the last word ends. */
  voiceEnd: number;
};

export class NarrationTooLongError extends Error {
  constructor(
    readonly speechSeconds: number,
    readonly maxSeconds: number,
  ) {
    super(
      `Narration runs ${speechSeconds.toFixed(1)}s but at most ${maxSeconds.toFixed(1)}s fits ` +
        `(even after speeding up by ${Math.round((MAX_TEMPO - 1) * 100)}%). Shorten the script by about ` +
        `${Math.ceil((1 - maxSeconds / speechSeconds) * 100)}%.`,
    );
    this.name = 'NarrationTooLongError';
  }
}

/**
 * Decide how a take is laid onto the timeline.
 *
 * @param segments  speech window of each scene inside the raw take
 * @param takeEnd   length of the raw take in seconds
 */
export function planTimeline(segments: TakeSegment[], takeEnd: number): TimelinePlan {
  if (segments.length === 0) throw new Error('planTimeline needs at least one scene');
  const first = segments[0]!;
  const last = segments[segments.length - 1]!;
  const rawSpeech = last.speechEnd - first.speechStart;

  let tempo = 1;
  if (rawSpeech > MAX_VOICE_S) {
    tempo = rawSpeech / MAX_VOICE_S;
    if (tempo > MAX_TEMPO) throw new NarrationTooLongError(rawSpeech, MAX_VOICE_S * MAX_TEMPO);
  }
  const scale = 1 / tempo;

  // Cut points sit in the middle of the natural pause between two scenes.
  const cuts: number[] = [first.speechStart * scale];
  for (let i = 1; i < segments.length; i++) {
    const previousEnd = segments[i - 1]!.speechEnd;
    const nextStart = Math.max(previousEnd, segments[i]!.speechStart);
    cuts.push(((previousEnd + nextStart) / 2) * scale);
  }
  cuts.push(Math.min(takeEnd, last.speechEnd) * scale);

  const speech = rawSpeech * scale;
  const slack = Math.max(0, MAX_VOICE_S - speech);
  const gaps = segments.length - 1;
  const extraGap = gaps > 0 ? Math.min(MAX_SCENE_GAP_S, slack / gaps) : 0;

  const placements: TimelinePlan['placements'] = [];
  let cursor = VOICE_LEAD_IN_S;
  for (let i = 0; i < segments.length; i++) {
    const sourceStart = cuts[i]!;
    const sourceEnd = cuts[i + 1]!;
    if (i > 0) cursor += extraGap;
    placements.push({sourceStart, sourceEnd, timelineStart: cursor});
    cursor += sourceEnd - sourceStart;
  }

  const voiceEnd = Math.min(DURATION_SECONDS, cursor);
  return {tempo, extraGap, placements, voiceEnd};
}

/** Map a time inside the raw take to the video timeline, for a time that belongs to scene `index`. */
export function takeToTimeline(plan: TimelinePlan, index: number, takeSeconds: number): number {
  const placement = plan.placements[index];
  if (!placement) throw new Error(`No placement for scene ${index}`);
  const scaled = takeSeconds / plan.tempo;
  const clamped = Math.min(Math.max(scaled, placement.sourceStart), placement.sourceEnd);
  return placement.timelineStart + (clamped - placement.sourceStart);
}

/** Natural pause assumed between scenes when no take exists yet. */
export const ESTIMATED_PAUSE_S = 0.35;

/**
 * Guess the timing from text length alone. Used for previews, tests and budget
 * checks before any speech has been generated. Never throws for long scripts:
 * it squeezes them to fit so a preview can always be rendered (validation is
 * what reports a script as too long).
 */
export function estimateTiming(storyboard: Storyboard, language: Language): VoiceTiming {
  const cps = LANGUAGE_INFO[language].charsPerSecond;
  const parsed = storyboard.scenes.map((scene) => {
    const raw = scene.narration[language];
    if (raw === undefined) {
      throw new Error(`Scene "${scene.id}" of "${storyboard.topicId}" has no ${language} narration`);
    }
    return parseNarration(raw);
  });

  const segments: TakeSegment[] = [];
  let cursor = 0;
  for (const p of parsed) {
    const duration = Math.max(0.4, codePointLength(p.text) / cps);
    segments.push({speechStart: cursor, speechEnd: cursor + duration});
    cursor += duration + ESTIMATED_PAUSE_S;
  }
  let takeEnd = segments[segments.length - 1]!.speechEnd;

  // Squeeze an over-long estimate instead of failing.
  const rawSpeech = takeEnd - segments[0]!.speechStart;
  if (rawSpeech > MAX_VOICE_S) {
    const factor = MAX_VOICE_S / rawSpeech;
    for (const s of segments) {
      s.speechStart *= factor;
      s.speechEnd *= factor;
    }
    takeEnd *= factor;
  }

  const plan = planTimeline(segments, takeEnd);
  const scenes: SceneTiming[] = parsed.map((p, index) => {
    const segment = segments[index]!;
    const length = Math.max(1, codePointLength(p.text));
    const at = (offset: number): number =>
      takeToTimeline(
        plan,
        index,
        segment.speechStart + (offset / length) * (segment.speechEnd - segment.speechStart),
      );
    const cueTimes: Record<string, number> = {};
    for (const [id, offset] of Object.entries(p.cues)) cueTimes[id] = at(offset);
    const words = splitWords(p.text).map((w) => ({text: w.text, start: at(w.start), end: at(w.end)}));
    return {start: at(0), end: at(length), cueTimes, words};
  });

  return {language, source: 'estimate', scenes};
}

/** Estimated spoken length of the whole narration in seconds, pauses included. */
export function estimateSpeechSeconds(storyboard: Storyboard, language: Language): number {
  const cps = LANGUAGE_INFO[language].charsPerSecond;
  let total = 0;
  for (const scene of storyboard.scenes) {
    const raw = scene.narration[language];
    if (raw === undefined) continue;
    total += codePointLength(parseNarration(raw).text) / cps;
  }
  return total + ESTIMATED_PAUSE_S * Math.max(0, storyboard.scenes.length - 1);
}
