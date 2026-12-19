/**
 * Storyboard narration -> a voice track as long as its video (59 seconds, or
 * the length a 3-minute Short's narration gives it) plus the timing that drives
 * the animation.
 */
import fs from 'node:fs';
import path from 'node:path';
import {applyTempo, assembleVoice} from '../audio/assemble';
import {writeWav} from '../audio/pcm';
import {voiceTrackProblem} from '../audio/quiet';
import {MIN_VOICE_S, SAMPLE_RATE} from '../core/constants';
import {shortestLength} from '../core/format';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {codePointLength} from '../core/narration';
import type {AnyStoryboard} from '../core/storyboard';
import {endingFrom, formatOf, videoLengthOf, type VoiceTiming} from '../core/timing';
import type {Config} from '../pipeline/config';
import {PATHS} from '../pipeline/paths';
import {narrationRequest} from './cache';
import {creditStatus, findCachedTake, synthesize, takeCacheKey, type TtsRequest, type TtsTake} from './elevenlabs';
import {PersonaError, storyboardNarrator} from './persona';
import {playNarration} from './played';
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
    /** Characters sent to the voice service, delivery tags included: what a take costs, about a credit each. */
    characters: number;
    /** Credits the API reported for this take. Null when the take came from the cache. */
    creditsCharged: number | null;
    cached: boolean;
    /**
     * How much faster than it was recorded the take is played: the tempo of the narrator's voice in config/channel.json
     * (src/tts/played.ts). Every time below is of the take as played. Left out for a take played as recorded, as in
     * the reports written before voices had a tempo.
     */
    voiceTempo?: number;
    /**
     * The tempo the ending of a 3-minute Short, its next scene and outro, was played at, when it was another than
     * `voiceTempo` (`endingTempo` in config/channel.json): the take was cut in the pause before the ending, each side
     * played at its own tempo (src/tts/played.ts), and every time below is of the take so played. Left out when the
     * whole take is played at one tempo, as in the reports written before endings had a tempo of their own.
     */
    endingTempo?: number;
    /** Length of speech in the take as played (at `voiceTempo`, and its ending at `endingTempo`), before the timeline's own fit, in seconds. */
    rawSpeechSeconds: number;
    /** Spoken characters (delivery tags left out) per second heard in the take as played. `yts pace` measures a voice's pace as recorded, from the takes themselves. */
    charsPerSecond: number;
    /** The timeline's own speed-up of the take as played, for a take that runs past the longest video of its format: 1 for none. */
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
  /** Where takes played at their voice's tempo are kept (src/audio/stretch.ts): .cache/tempo unless given. Never the take cache. */
  tempoCacheDir?: string;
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

// The check of an assembled voice track lives with the other checks of silence, where the lesson uses it too.
export {voiceTrackProblem};

/**
 * What the voice-over of a storyboard costs in one language: about one credit
 * per character, or nothing when this exact narration has been recorded by its
 * narrator with the current voice settings. Reads the take cache only. Throws
 * PersonaError when the storyboard names a persona the config cannot voice.
 */
export function narrationCost(storyboard: AnyStoryboard, language: Language, config: Config, cacheDir: string = PATHS.ttsCache): {characters: number; recorded: boolean} {
  const narrator = storyboardNarrator(config, storyboard, language);
  const script = buildNarrationScript(storyboard, language);
  return {characters: codePointLength(script.text), recorded: findCachedTake(narrationRequest(script.text, language, narrator, config), cacheDir) !== null};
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
    return takeCacheKey(narrationRequest(buildNarrationScript(storyboard, language).text, language, narrator, config));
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

  // The request, and so the take and the key it is kept under, are the same whatever tempo the voice is played at.
  const request = narrationRequest(script.text, language, narrator, config);
  const take = await synthesizeWithBudget(service, request, cacheDir, characters, options.cachedOnly ?? false);
  // From here on, the take as the video plays it: stretched to the voice's tempo, a 3-minute Short's ending to the
  // ending's when it has one of its own, and its alignment with it.
  const ending = endingFrom(storyboard);
  const played = await playNarration(take, script, {tempo: narrator.tempo, ...(ending !== null ? {ending: {tempo: narrator.endingTempo, scene: ending}} : {})}, options.tempoCacheDir ?? PATHS.tempoCache);
  // An ending that could not be cut from the take in silence is played at the voice's tempo, and the report says why.
  if (played.warning !== undefined) warnings.push(played.warning);
  const samples = played.samples;
  const takeSeconds = samples.length / SAMPLE_RATE;

  // Throws NarrationTooLongError when the script cannot fit; the caller decides whether to shorten and retry.
  const format = formatOf(storyboard);
  const fitted = timingFromAlignment(script, played.alignment, takeSeconds, samples, format);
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
      // Said only when it is not 1, so that a voice played as recorded is reported exactly as before there were tempos.
      ...(played.tempo !== 1 ? {voiceTempo: played.tempo} : {}),
      ...(played.ending !== undefined ? {endingTempo: played.ending.tempo} : {}),
      rawSpeechSeconds: fitted.rawSpeechSeconds,
      charsPerSecond: script.scenes.reduce((sum, scene) => sum + codePointLength(scene.parsed.text), 0) / fitted.rawSpeechSeconds,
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
