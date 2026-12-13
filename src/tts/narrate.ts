/**
 * Storyboard narration -> a voice track as long as its video (59 seconds, or
 * the length a 3-minute Short's narration gives it) plus the timing that drives
 * the animation.
 */
import fs from 'node:fs';
import path from 'node:path';
import {applyTempo, assembleVoice, decodeTake} from '../audio/assemble';
import {lastAudibleSample, writeWav} from '../audio/pcm';
import {MIN_VOICE_S, SAMPLE_RATE} from '../core/constants';
import {shortestLength} from '../core/format';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {codePointLength} from '../core/narration';
import type {AnyStoryboard} from '../core/storyboard';
import {formatOf, videoLengthOf, type VoiceTiming} from '../core/timing';
import type {Config} from '../pipeline/config';
import {PATHS} from '../pipeline/paths';
import {creditStatus, findCachedTake, synthesize, takeCacheKey, type TtsRequest, type TtsTake} from './elevenlabs';
import {PersonaError, storyboardNarrator, type Narrator} from './persona';
import {buildNarrationScript, timingFromAlignment} from './take';

export type NarrationResult = {
  /** Mono 48 kHz WAV, exactly as long as the video (59 s for a 59-second Short), with the narration laid out on the timeline. */
  voiceFile: string;
  timing: VoiceTiming;
  stats: {
    voice: string;
    /** The persona that narrated, or "default". Reports written before there were personas have none: their narrator was the default. */
    persona?: string;
    /**
     * The voice is marked as a clone of a real person's voice ("clone": true in config/channel.json), so the video is
     * uploaded with YouTube's altered or synthetic content label. Reports written before voices could be marked have none.
     */
    clonedVoice?: boolean;
    model: string;
    characters: number;
    /** Credits the API reported for this take. Null when the take came from the cache. */
    creditsCharged: number | null;
    cached: boolean;
    /** Length of speech in the raw take, in seconds. */
    rawSpeechSeconds: number;
    /** Characters per second actually spoken; use it to tune LANGUAGE_INFO.charsPerSecond. */
    charsPerSecond: number;
    tempo: number;
    extraGapSeconds: number;
    voiceEndSeconds: number;
  };
  warnings: string[];
};

/** Where takes come from: the on-disk cache first, then the voice service, which charges for every new one. */
export type VoiceService = {
  findCachedTake: typeof findCachedTake;
  synthesize: typeof synthesize;
  creditStatus: typeof creditStatus;
};

export type NarrateOptions = {
  /** A storyboard of either version: its format decides the timeline the take is laid on. */
  storyboard: AnyStoryboard;
  language: Language;
  config: Config;
  outputFile: string;
  cacheDir?: string;
  /** Reuse the take already recorded for this exact narration and fail if there is none, instead of paying for a new one. */
  cachedOnly?: boolean;
  /** Defaults to the take cache and ElevenLabs. Tests pass recordings of their own. */
  service?: Partial<VoiceService>;
};

/** A take that does not hold the whole narration. Recording it again is the only fix, and that costs credits. */
export class IncompleteTakeError extends Error {
  constructor(
    message: string,
    /** The folder the take is cached in. While it exists, the same take is reused. */
    readonly takeFolder: string,
  ) {
    super(message);
    this.name = 'IncompleteTakeError';
  }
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

/**
 * The request a narration is recorded with: the voice and settings of the
 * narrator the storyboard names for the language. It is also what a recorded
 * take is found by, so another narrator never reuses this one's take.
 */
function takeRequest(text: string, language: Language, narrator: Narrator, config: Config): TtsRequest {
  return {
    text,
    voiceId: narrator.voice.id,
    modelId: config.voice.model,
    language,
    stability: narrator.settings.stability,
    similarityBoost: narrator.settings.similarityBoost,
    ...(narrator.settings.style !== undefined ? {style: narrator.settings.style} : {}),
    ...(narrator.settings.speed !== undefined ? {speed: narrator.settings.speed} : {}),
    seed: config.voice.seed,
  };
}

/**
 * What the voice-over of a storyboard costs in one language: about one credit
 * per character, or nothing when this exact narration has been recorded by its
 * narrator with the current voice settings. Reads the take cache only. Throws
 * PersonaError when the storyboard names a persona the config cannot voice.
 */
export function narrationCost(storyboard: AnyStoryboard, language: Language, config: Config, cacheDir: string = PATHS.ttsCache): {characters: number; recorded: boolean} {
  const narrator = storyboardNarrator(config, storyboard, language);
  const script = buildNarrationScript(storyboard, language);
  return {characters: codePointLength(script.text), recorded: findCachedTake(takeRequest(script.text, language, narrator, config), cacheDir) !== null};
}

/**
 * Which take a narration is recorded as: the key of its request, made of the
 * script and the voice and settings of its narrator. A saved timing is the
 * timing of one take, so a preview reuses it only while this key is the same:
 * another narrator, voice or setting speaks at another pace. Null when the
 * storyboard names a persona the config cannot voice, which has no take.
 */
export function narrationTakeKey(storyboard: AnyStoryboard, language: Language, config: Config): string | null {
  try {
    const narrator = storyboardNarrator(config, storyboard, language);
    return takeCacheKey(takeRequest(buildNarrationScript(storyboard, language).text, language, narrator, config));
  } catch (error) {
    if (error instanceof PersonaError) return null;
    throw error;
  }
}

/** A path as the owner would type it: relative to the project when it is inside it. */
const displayPath = (file: string): string => {
  const relative = path.relative(PATHS.root, file);
  return relative.startsWith('..') || path.isAbsolute(relative) ? file : relative;
};

/** Generate (or reuse) the narration take and fit it to the timeline. */
export async function narrate(options: NarrateOptions): Promise<NarrationResult> {
  const {storyboard, language, config} = options;
  // First, before the cache or the voice service is asked anything: a script is only ever read by the narrator it was written for.
  const narrator = storyboardNarrator(config, storyboard, language);
  const script = buildNarrationScript(storyboard, language);
  const characters = codePointLength(script.text);
  const cacheDir = options.cacheDir ?? PATHS.ttsCache;
  const service: VoiceService = {findCachedTake, synthesize, creditStatus, ...options.service};
  const warnings: string[] = [];

  const request = takeRequest(script.text, language, narrator, config);
  const take = await synthesizeWithBudget(service, request, cacheDir, characters, options.cachedOnly ?? false);
  const samples = await decodeTake(take.audioFile);
  const takeSeconds = samples.length / SAMPLE_RATE;

  // Throws NarrationTooLongError when the script cannot fit; the caller decides whether to shorten and retry.
  const format = formatOf(storyboard);
  const fitted = timingFromAlignment(script, take.alignment, takeSeconds, samples, format);
  if (fitted.approximate) {
    warnings.push('The voice model changed some characters of the script, so cue timings were interpolated and may be slightly off.');
  }
  // How long the video of this take is: 59 s, or in a format that fits its narration, a tail after the take's last word.
  const length = videoLengthOf(fitted.timing, format);
  if (format.length.kind === 'exact') {
    if (fitted.rawSpeechSeconds < MIN_VOICE_S) {
      warnings.push(
        `${LANGUAGE_INFO[language].name} narration is only ${fitted.rawSpeechSeconds.toFixed(1)} s long; the video will hold on its last scene. Aim for 50 to 56 s.`,
      );
    }
  } else {
    const held = length.seconds - (fitted.timing.scenes[fitted.timing.scenes.length - 1]!.end + format.tailSeconds);
    if (length.frames === shortestLength(format).frames && held > 0.5) {
      warnings.push(
        `${LANGUAGE_INFO[language].name} narration is only ${fitted.rawSpeechSeconds.toFixed(1)} s long; a ${format.name} is at least ${shortestLength(format).seconds} s, so the video holds on its last picture for ${held.toFixed(1)} s.`,
      );
    }
  }

  const adjusted = await applyTempo(samples, fitted.timeline.tempo);
  const track = assembleVoice(adjusted, fitted.timeline, length.samples);
  const problem = voiceTrackProblem(track, fitted.timing.scenes);
  if (problem !== null) {
    const takeFolder = path.dirname(take.audioFile);
    throw new IncompleteTakeError(
      `The recording of the ${LANGUAGE_INFO[language].name} narration is incomplete: ${problem}. Nothing was produced from it.\n` +
        `  The take is kept in ${displayPath(takeFolder)} and would be reused as it is. Delete that folder and produce again to record a new one, ` +
        `which costs about ${characters} ElevenLabs credits.`,
      takeFolder,
    );
  }
  fs.mkdirSync(path.dirname(options.outputFile), {recursive: true});
  writeWav(options.outputFile, [track]);

  return {
    voiceFile: options.outputFile,
    timing: fitted.timing,
    stats: {
      voice: narrator.voice.name || narrator.voice.id,
      persona: narrator.persona,
      clonedVoice: narrator.voice.clone,
      model: config.voice.model,
      characters,
      creditsCharged: take.creditsCharged,
      cached: take.cached,
      rawSpeechSeconds: fitted.rawSpeechSeconds,
      charsPerSecond: characters / fitted.rawSpeechSeconds,
      tempo: fitted.timeline.tempo,
      extraGapSeconds: fitted.timeline.extraGap,
      voiceEndSeconds: fitted.timeline.voiceEnd,
    },
    warnings,
  };
}

/** Refuse to start a take the account cannot pay for, instead of failing halfway through a daily run. */
async function synthesizeWithBudget(service: VoiceService, request: TtsRequest, cacheDir: string, characters: number, cachedOnly: boolean): Promise<TtsTake> {
  const cached = service.findCachedTake(request, cacheDir);
  if (cached) return cached;
  if (cachedOnly) {
    throw new Error(
      `No recorded take matches this ${LANGUAGE_INFO[request.language].name} narration: the script, its narrator or the voice settings changed since it was recorded, or it never was. ` +
        `Recording it costs about ${characters} ElevenLabs credits; run without the cached-only option once the owner agrees to that.`,
    );
  }
  const credits = await service.creditStatus();
  if (credits.remaining < characters) {
    throw new Error(
      `ElevenLabs has ${credits.remaining} credits left this period but this narration needs about ${characters}. ` +
        'Top up, switch voice.model to eleven_v4_turbo (half the cost) in config/channel.json, or wait for the monthly reset.',
    );
  }
  return service.synthesize(request, cacheDir);
}
