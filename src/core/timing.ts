/**
 * Where the voice sits on the timeline of its video.
 *
 * The narration is recorded as one take, then cut at scene boundaries and laid
 * out so that it starts after a short lead-in and never runs past the end. In
 * the 59-second Short, whose length is fixed, any spare time becomes breathing
 * room between scenes and a hold at the end. In a format that fits its
 * narration (src/core/format.ts) the take is laid out as it was spoken, and the
 * video ends a tail after its last word. The same plan drives both the audio
 * assembler and the animation timing, so the two can never drift apart.
 */
import {MAX_TEMPO} from './constants';
import {FORMATS, longestLength, maxVoiceSeconds, videoLength, type Format, type ShortFormat, type VideoLength} from './format';
import {LANGUAGE_INFO, type Language} from './languages';
import {codePointLength, parseNarration, splitWords, tagPauses, type ParsedNarration} from './narration';
import {formatIdOf, type AnyStoryboard, type Storyboard} from './storyboard';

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
  /** Where the scene's first spoken character starts. */
  speechStart: number;
  /** Where its last spoken letter ends. The pause after a closing full stop is not speech. */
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
 * Where a take is cut: before the first scene, between each pair of scenes and
 * after the last, in seconds of the raw take. Each cut is kept inside the gap it
 * belongs to, so a cut can never remove part of a word the alignment knows about.
 * Without `given`, cuts fall in the middle of each gap.
 */
function cutPoints(segments: TakeSegment[], takeEnd: number, given?: readonly number[]): number[] {
  if (given && given.length !== segments.length + 1) {
    throw new Error(`planTimeline needs ${segments.length + 1} cuts for ${segments.length} scenes, got ${given.length}`);
  }
  const count = segments.length;
  const cuts: number[] = [];
  for (let i = 0; i <= count; i++) {
    const from = i === 0 ? 0 : segments[i - 1]!.speechEnd;
    const to = i === count ? Math.max(from, takeEnd) : Math.max(from, segments[i]!.speechStart);
    const fallback = i === 0 ? to : i === count ? from : (from + to) / 2;
    cuts.push(Math.min(to, Math.max(from, given?.[i] ?? fallback)));
  }
  return cuts;
}

/**
 * Decide how a take is laid onto the timeline.
 *
 * @param segments  speech window of each scene inside the raw take
 * @param takeEnd   length of the raw take in seconds
 * @param cuts      where to cut the take, one more value than there are scenes
 *                  (see `cutPoints`). Pass cuts found in the audio when it is at
 *                  hand: the alignment says when a word starts, not when the
 *                  voice goes quiet.
 * @param format    the format of the video: the 59-second Short unless another
 *                  is named. Its longest length is what the take has to fit,
 *                  sped up by at most MAX_TEMPO; a take that still runs over
 *                  is refused with NarrationTooLongError.
 */
export function planTimeline(segments: TakeSegment[], takeEnd: number, cuts?: readonly number[], format: Format = FORMATS.short59): TimelinePlan {
  if (segments.length === 0) throw new Error('planTimeline needs at least one scene');
  const raw = cutPoints(segments, takeEnd, cuts);
  // Everything between the first and the last cut is laid out, natural pauses included.
  const rawSpan = raw[raw.length - 1]! - raw[0]!;
  const maxVoice = maxVoiceSeconds(format);

  let tempo = 1;
  if (rawSpan > maxVoice) {
    tempo = rawSpan / maxVoice;
    if (tempo > MAX_TEMPO) throw new NarrationTooLongError(rawSpan, maxVoice * MAX_TEMPO);
  }
  const scale = 1 / tempo;

  // A video of a fixed length shares out the time its narration leaves over. One that fits its narration has none.
  const slack = format.length.kind === 'exact' ? Math.max(0, maxVoice - rawSpan * scale) : 0;
  const gaps = segments.length - 1;
  const extraGap = gaps > 0 ? Math.min(format.maxSceneGapSeconds, slack / gaps) : 0;

  const placements: TimelinePlan['placements'] = [];
  let cursor = format.leadInSeconds;
  for (let i = 0; i < segments.length; i++) {
    const sourceStart = raw[i]! * scale;
    const sourceEnd = raw[i + 1]! * scale;
    if (i > 0) cursor += extraGap;
    placements.push({sourceStart, sourceEnd, timelineStart: cursor});
    cursor += sourceEnd - sourceStart;
  }

  const voiceEnd = Math.min(longestLength(format).seconds, cursor);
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

/**
 * Natural pause assumed between scenes when no take exists yet. A pause tag ([pause], [long pause]) adds the seconds
 * `DELIVERY_TAGS` in src/core/narration.ts gives it, where it is written: within a scene, or in the gap before or after
 * it.
 */
export const ESTIMATED_PAUSE_S = 0.35;

/**
 * How fast the voice that reads a storyboard's narration in a language speaks, against that language's rate
 * (`LANGUAGE_INFO[language].charsPerSecond`): 1 at that rate, 0.9 for a voice a tenth slower. A voice in
 * config/channel.json can carry its own, measured from its recorded takes (`yts pace`), and src/tts/persona.ts
 * (`paceOf`) gives the one of the narrator a storyboard names. Everything that budgets or estimates a narration
 * before it is voiced goes by it: the writer's budget, the validator's 59-second estimate, the layout checks and
 * a preview's timing.
 */
export type PaceOf = (storyboard: Pick<Storyboard, 'persona'>, language: Language) => number;

/**
 * How much faster than it was recorded the voice that reads a storyboard's narration in a language is played: its
 * `tempo` in config/channel.json, 1 for a voice played as recorded. src/tts/persona.ts (`voiceTempoOf`) gives the one
 * of the narrator a storyboard names. Its pace (`PaceOf`) is already the pace as played; the tempo says how much of
 * that the playing adds, for the few rules that bound a fixed line at the pace the voice records it at.
 */
export type TempoOf = (storyboard: Pick<Storyboard, 'persona'>, language: Language) => number;

/**
 * The pace of a voice as it is heard: the pace it speaks at when recorded (`yts pace` measures it from takes, which
 * are all recorded at speed 1), times the tempo its takes are played at. Rounded to six decimals, so that a pace of 0.9
 * played at 1.1 is 0.99 and not 0.9900000000000001; a voice played as recorded keeps its pace exactly.
 */
export const playedPace = (pace: number, tempo: number): number => (tempo === 1 ? pace : Math.round(pace * tempo * 1e6) / 1e6);

/** The pace a voice played at `tempo` was recorded at, from its pace as played: `playedPace` undone, to the same six decimals. */
export const recordedPace = (played: number, tempo: number): number => (tempo === 1 ? played : Math.round((played / tempo) * 1e6) / 1e6);

/**
 * How fast a narration is heard, scene by scene. A number is a pace as heard (`PaceOf`) for every scene. A voice whose
 * 3-minute Short's ending, its next scene and outro (`endingFrom`), is played at another tempo than the teaching before
 * it (`endingTempo` in config/channel.json, src/tts/played.ts) is heard at two: `pace` up to its ending, and `ending`
 * in it. A storyboard without an ending, any 59-second one, is heard at `pace` throughout.
 */
export type Pacing = number | {pace: number; ending: number};

/** The pacing of the voice that reads a storyboard's narration in a language: src/tts/persona.ts (`pacingOf`) gives the channel's. */
export type PacingOf = (storyboard: Pick<Storyboard, 'persona'>, language: Language) => Pacing;

/**
 * The pacing of a voice heard at `pace`, played at `tempo` and in its ending at `endingTempo`: its pace alone when the
 * two tempos are the same, and otherwise that pace and the pace its ending is heard at, its pace as recorded played at
 * the ending's tempo (0.94 for a voice of pace 0.94 played at 1.05 and in its ending at 1).
 */
export const pacingAt = (pace: number, tempo: number, endingTempo: number): Pacing =>
  endingTempo === tempo ? pace : {pace, ending: playedPace(recordedPace(pace, tempo), endingTempo)};

/** The pace a pacing hears the teaching at, everything before an ending. */
export const teachingPace = (pacing: Pacing): number => (typeof pacing === 'number' ? pacing : pacing.pace);

/** The pace a pacing hears the ending at: the same as the teaching's unless the ending is played at a tempo of its own. */
export const endingPace = (pacing: Pacing): number => (typeof pacing === 'number' ? pacing : pacing.ending);

/**
 * Where the ending of a storyboard starts: the place of its next scene in a 3-minute Short, which the outro follows.
 * Null for a storyboard without one, such as every 59-second one.
 */
export function endingFrom(storyboard: Pick<AnyStoryboard, 'scenes'>): number | null {
  const index = storyboard.scenes.findIndex((scene) => 'role' in scene && scene.role === 'next');
  return index < 0 ? null : index;
}

/** The pace the scene at `index` of a storyboard whose ending starts at `ending` is heard at. */
export const scenePace = (pacing: Pacing, index: number, ending: number | null): number => (ending !== null && index >= ending ? endingPace(pacing) : teachingPace(pacing));

/** The format a storyboard's video is made in, with its numbers: the 59-second Short for a storyboard of version 1. */
export const formatOf = (storyboard: Parameters<typeof formatIdOf>[0]): ShortFormat => FORMATS[formatIdOf(storyboard)];

/**
 * How long the video of a timing is in a format (`videoLength` in src/core/format.ts): the format's own length when
 * that is fixed, and otherwise a tail after the last word the timing has. Everything that needs the length of one
 * video asks here with that video's timing, so the picture, the sound and the checks of it agree.
 */
export const videoLengthOf = (timing: Pick<VoiceTiming, 'scenes'>, format: Format): VideoLength => videoLength(format, timing.scenes[timing.scenes.length - 1]?.end ?? 0);

/** Characters a voice speaks per second at a pace. */
const charsPerSecondAt = (language: Language, pace: number): number => LANGUAGE_INFO[language].charsPerSecond * pace;

/** How long the estimate gives one scene's spoken text at a pace, before a take exists: never under 0.4 s. */
export const estimatedSceneSeconds = (text: string, language: Language, pace = 1): number => Math.max(0.4, codePointLength(text) / charsPerSecondAt(language, pace));

/**
 * Guess the timing from text length alone, at the pace of the voice that will
 * read it (and in a 3-minute Short's ending, at the pace it is heard at there),
 * with the pauses its pause tags ask for, on the timeline of the storyboard's
 * format. Used for previews, tests and budget checks before any speech has been
 * generated. Never throws for long scripts: it squeezes them to fit so a
 * preview can always be rendered (validation is what reports a script as too
 * long).
 */
export function estimateTiming(storyboard: AnyStoryboard, language: Language, pace: Pacing = 1): VoiceTiming {
  return estimateTake(storyboard, language, pace).timing;
}

/**
 * The same guess, with the plan of the take it stands for: where each scene's stretch of the guessed take sits on
 * the timeline (`TimelinePlan`), as a recorded take has one. The lesson cuts a Short's timeline into a chapter by
 * those stretches, in a preview as from a take.
 */
export function estimateTake(storyboard: AnyStoryboard, language: Language, pace: Pacing = 1): {timing: VoiceTiming; plan: TimelinePlan} {
  const format = formatOf(storyboard);
  const maxVoice = maxVoiceSeconds(format);
  const ending = endingFrom(storyboard);
  const parsed = storyboard.scenes.map((scene) => {
    const raw = scene.narration[language];
    if (raw === undefined) {
      throw new Error(`Scene "${scene.id}" of "${storyboard.topicId}" has no ${language} narration`);
    }
    return parseNarration(raw);
  });

  // Each scene at the pace it is heard at, with the pauses of its tags: those within it in its speech, and those before
  // its first word or after its last in the gap they fall in, as a take has them.
  const segments: TakeSegment[] = [];
  let cursor = 0;
  parsed.forEach((p, index) => {
    const {before, within, after} = tagPauses(p);
    cursor += before;
    const duration = estimatedSceneSeconds(p.text, language, scenePace(pace, index, ending)) + within;
    segments.push({speechStart: cursor, speechEnd: cursor + duration});
    cursor += duration + after + ESTIMATED_PAUSE_S;
  });
  let takeEnd = segments[segments.length - 1]!.speechEnd;

  // Squeeze an over-long estimate instead of failing.
  const rawSpeech = takeEnd - segments[0]!.speechStart;
  if (rawSpeech > maxVoice) {
    const factor = maxVoice / rawSpeech;
    for (const s of segments) {
      s.speechStart *= factor;
      s.speechEnd *= factor;
    }
    takeEnd *= factor;
  }

  const plan = planTimeline(segments, takeEnd, undefined, format);
  const scenes: SceneTiming[] = parsed.map((p, index) => {
    const segment = segments[index]!;
    const length = Math.max(1, codePointLength(p.text));
    const share = spokenShare(p, length, charsPerSecondAt(language, scenePace(pace, index, ending)));
    const at = (offset: number): number =>
      takeToTimeline(
        plan,
        index,
        segment.speechStart + share(offset) * (segment.speechEnd - segment.speechStart),
      );
    const cueTimes: Record<string, number> = {};
    for (const [id, offset] of Object.entries(p.cues)) cueTimes[id] = at(offset);
    const words = splitWords(p.text).map((w) => ({text: w.text, start: at(w.start), end: at(w.end)}));
    return {start: at(0), end: at(length), cueTimes, words};
  });

  return {timing: {language, source: 'estimate', scenes}, plan};
}

/**
 * How far into a scene's speech the spoken character at `offset` starts, from 0 to 1: in proportion to the characters
 * before it, and past the pause of every pause tag before it within the scene, which the speech of the scene includes.
 */
function spokenShare(parsed: ParsedNarration, length: number, charsPerSecond: number): (offset: number) => number {
  const inner = parsed.tags.flatMap((tag) => {
    const seconds = tagPauses({text: parsed.text, tags: [tag]}).within;
    return seconds > 0 ? [{at: tag.at, seconds}] : [];
  });
  if (inner.length === 0) return (offset) => offset / length;
  // In characters: those before the offset, and each pause before it as many characters as the voice says in its time.
  const pausedBefore = (offset: number): number => inner.filter((pause) => pause.at <= offset).reduce((sum, pause) => sum + pause.seconds, 0) * charsPerSecond;
  const total = length + pausedBefore(Infinity);
  return (offset) => (offset + pausedBefore(offset)) / total;
}

/**
 * Estimated spoken length of the whole narration in seconds, pauses included, at the pace of the voice that reads it:
 * each scene at the pace it is heard at (`Pacing`), with the pauses of its pause tags, from the first word to the
 * last, as `estimateTake` lays them out.
 */
export function estimateSpeechSeconds(storyboard: Pick<AnyStoryboard, 'scenes'>, language: Language, pace: Pacing = 1): number {
  const ending = endingFrom(storyboard);
  const last = storyboard.scenes.length - 1;
  let total = 0;
  storyboard.scenes.forEach((scene, index) => {
    const raw = scene.narration[language];
    if (raw === undefined) return;
    const parsed = parseNarration(raw);
    const {before, within, after} = tagPauses(parsed);
    // A pause before the first word or after the last is no part of the video: the take is cut to its words.
    total += codePointLength(parsed.text) / charsPerSecondAt(language, scenePace(pace, index, ending)) + (index === 0 ? 0 : before) + within + (index === last ? 0 : after);
  });
  return total + ESTIMATED_PAUSE_S * Math.max(0, storyboard.scenes.length - 1);
}
