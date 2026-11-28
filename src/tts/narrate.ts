/**
 * Storyboard narration -> a 59-second voice track plus the timing that drives
 * the animation.
 */
import fs from 'node:fs';
import path from 'node:path';
import {applyTempo, assembleVoice, decodeTake} from '../audio/assemble';
import {lastAudibleSample, writeWav} from '../audio/pcm';
import {MIN_VOICE_S, SAMPLE_RATE} from '../core/constants';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {codePointLength} from '../core/narration';
import type {Storyboard} from '../core/storyboard';
import type {VoiceTiming} from '../core/timing';
import type {Config} from '../pipeline/config';
import {PATHS} from '../pipeline/paths';
import {creditStatus, findCachedTake, synthesize, type TtsRequest, type TtsTake} from './elevenlabs';
import {buildNarrationScript, timingFromAlignment} from './take';

export type NarrationResult = {
  /** Mono 48 kHz WAV, exactly 59 s, with the narration laid out on the timeline. */
  voiceFile: string;
  timing: VoiceTiming;
  stats: {
    voice: string;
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

export type NarrateOptions = {
  storyboard: Storyboard;
  language: Language;
  config: Config;
  outputFile: string;
  cacheDir?: string;
  /** Reuse the take already recorded for this exact narration and fail if there is none, instead of paying for a new one. */
  cachedOnly?: boolean;
};

/** Generate (or reuse) the narration take and fit it to the timeline. */
export async function narrate(options: NarrateOptions): Promise<NarrationResult> {
  const {storyboard, language, config} = options;
  const voice = config.voice.voices[language];
  const script = buildNarrationScript(storyboard, language);
  const characters = codePointLength(script.text);
  const cacheDir = options.cacheDir ?? PATHS.ttsCache;
  const warnings: string[] = [];

  const request = {
    text: script.text,
    voiceId: voice.id,
    modelId: config.voice.model,
    language,
    stability: config.voice.stability,
    similarityBoost: config.voice.similarityBoost,
    seed: config.voice.seed,
  };

  const take = await synthesizeWithBudget(request, cacheDir, characters, options.cachedOnly ?? false);
  const samples = await decodeTake(take.audioFile);
  const takeSeconds = samples.length / SAMPLE_RATE;

  // Throws NarrationTooLongError when the script cannot fit; the caller decides whether to shorten and retry.
  const fitted = timingFromAlignment(script, take.alignment, takeSeconds, samples);
  if (fitted.approximate) {
    warnings.push('The voice model changed some characters of the script, so cue timings were interpolated and may be slightly off.');
  }
  if (fitted.rawSpeechSeconds < MIN_VOICE_S) {
    warnings.push(
      `${LANGUAGE_INFO[language].name} narration is only ${fitted.rawSpeechSeconds.toFixed(1)} s long; the video will hold on its last scene. Aim for 50 to 56 s.`,
    );
  }

  const adjusted = await applyTempo(samples, fitted.timeline.tempo);
  const track = assembleVoice(adjusted, fitted.timeline);
  if (lastAudibleSample(track) < 0) throw new Error('The assembled voice track is silent');
  fs.mkdirSync(path.dirname(options.outputFile), {recursive: true});
  writeWav(options.outputFile, [track]);

  return {
    voiceFile: options.outputFile,
    timing: fitted.timing,
    stats: {
      voice: voice.name || voice.id,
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
async function synthesizeWithBudget(request: TtsRequest, cacheDir: string, characters: number, cachedOnly: boolean): Promise<TtsTake> {
  const cached = findCachedTake(request, cacheDir);
  if (cached) return cached;
  if (cachedOnly) {
    throw new Error(
      `No recorded take matches this ${LANGUAGE_INFO[request.language].name} narration: the script or the voice settings changed since it was recorded, or it never was. ` +
        `Recording it costs about ${characters} ElevenLabs credits; run without the cached-only option once the owner agrees to that.`,
    );
  }
  const credits = await creditStatus();
  if (credits.remaining < characters) {
    throw new Error(
      `ElevenLabs has ${credits.remaining} credits left this period but this narration needs about ${characters}. ` +
        'Top up, switch voice.model to eleven_v4_turbo (half the cost) in config/channel.json, or wait for the monthly reset.',
    );
  }
  return synthesize(request, cacheDir);
}
