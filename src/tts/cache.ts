/**
 * The takes already recorded: where each is kept, and how one is found again for the request it was recorded for.
 *
 * A take is kept on disk under a hash of everything that affects its audio (`takeCacheKey`), so re-rendering a video
 * never spends credits twice. Finding one reads files and nothing else: this module never talks to the voice service,
 * and neither does anything it imports. What only reuses takes (the lesson, src/pipeline/lesson.ts) reads them here,
 * and so cannot record one. Recording is src/tts/elevenlabs.ts.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {Language} from '../core/languages';
import type {Config} from '../pipeline/config';
import type {Narrator} from './persona';

export type Alignment = {
  /** One entry per character of the input text. */
  characters: string[];
  /** Seconds from the start of the audio. */
  starts: number[];
  ends: number[];
};

export type TtsRequest = {
  text: string;
  voiceId: string;
  modelId: string;
  language: Language;
  stability: number;
  similarityBoost: number;
  /** Style exaggeration, only when a persona's voice sets it. */
  style?: number;
  /** Speaking speed, only when a persona's voice sets it. */
  speed?: number;
  seed: number;
};

/** Voice settings a request carries only when a persona sets them. */
const OPTIONAL_SETTINGS = ['style', 'speed'] as const;

export type TtsTake = {
  /** Path of the cached MP3. */
  audioFile: string;
  alignment: Alignment;
  /** Credits charged for this take, as reported by the API. Null when served from cache or not reported. */
  creditsCharged: number | null;
  requestId: string | null;
  cached: boolean;
};

/**
 * The folder a take is kept in: a hash of everything the voice service is sent.
 * The voice id and every setting are part of it, so a narration read by another
 * persona, or by the same voice with other settings, is another take. Settings
 * only a persona sets join the hash only when they are set, which keeps every
 * take recorded before personas existed under the name it was saved with.
 */
export function takeCacheKey(request: TtsRequest): string {
  const optional = Object.fromEntries(OPTIONAL_SETTINGS.filter((key) => request[key] !== undefined).map((key) => [key, request[key]]));
  const key: unknown[] = [1, request.text, request.voiceId, request.modelId, request.language, request.stability, request.similarityBoost, request.seed];
  if (Object.keys(optional).length > 0) key.push(optional);
  return crypto.createHash('sha256').update(JSON.stringify(key)).digest('hex').slice(0, 24);
}

/** The cached take for an identical earlier request, if there is one. Costs nothing. */
export function findCachedTake(request: TtsRequest, cacheDir: string): TtsTake | null {
  const dir = path.join(cacheDir, takeCacheKey(request));
  const audioFile = path.join(dir, 'take.mp3');
  const alignmentFile = path.join(dir, 'alignment.json');
  if (!fs.existsSync(audioFile) || !fs.existsSync(alignmentFile)) return null;
  const alignment = JSON.parse(fs.readFileSync(alignmentFile, 'utf8')) as Alignment;
  return {audioFile, alignment, creditsCharged: null, requestId: null, cached: true};
}

/**
 * The request a narration is recorded with: the voice and settings of the
 * narrator the storyboard names for the language. It is also what a recorded
 * take is found by, so another narrator never reuses this one's take.
 */
export function narrationRequest(text: string, language: Language, narrator: Narrator, config: Config): TtsRequest {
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
