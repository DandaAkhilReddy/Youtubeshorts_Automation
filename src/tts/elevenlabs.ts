/**
 * ElevenLabs text-to-speech with character timestamps.
 *
 * Takes are cached on disk by a hash of everything that affects the audio, so
 * re-rendering a video never spends credits twice.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {ElevenLabsClient, ElevenLabsError, ElevenLabsTimeoutError} from '@elevenlabs/elevenlabs-js';
import type {Language} from '../core/languages';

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

export class VoiceConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VoiceConfigError';
  }
}

const MISSING_KEY_HELP =
  'ELEVENLABS_API_KEY is not set.\n' +
  '  Local: put ELEVENLABS_API_KEY=... in .env (never commit it).\n' +
  '  GitHub Actions: add it as a repository secret.\n' +
  '  Claude Code cloud environment: the key is saved as a network secret for api.elevenlabs.io and injected by\n' +
  '  the proxy, so set the environment variable ELEVENLABS_API_KEY=proxy-injected as a placeholder.';

let client: ElevenLabsClient | null = null;

/** How long any request to the voice service may take before it is given up, in seconds. */
const REQUEST_TIMEOUT_S = 240;

export function elevenLabs(): ElevenLabsClient {
  if (!process.env.ELEVENLABS_API_KEY) throw new VoiceConfigError(MISSING_KEY_HELP);
  client ??= new ElevenLabsClient({maxRetries: 2, timeoutInSeconds: REQUEST_TIMEOUT_S});
  return client;
}

/**
 * How long the request for one take may take before it is given up, in seconds: 240, as for every request, and for
 * a long narration a second for every five characters, which is three times as long as it takes to say them.
 *
 * A take is one request, answered only when the whole narration has been spoken, and the 59-second narrations
 * (under 900 characters) have been seen to take up to about a minute. A 3-minute one is some 2,400 characters. A
 * request given up is not sent again by the SDK, but it may still have been made and paid for with nothing kept
 * of it, so that the next run pays again: better to wait for it.
 */
export const takeTimeoutSeconds = (characters: number): number => Math.max(REQUEST_TIMEOUT_S, Math.ceil(characters / 5));

/**
 * What the owner is told when the request for a take ended without an answer the service can be held to: it may
 * have recorded the take, and charged for it, before the answer was lost, and nothing of it was kept here.
 */
export const TAKE_MAY_BE_BILLED =
  'The take may have been recorded and charged although nothing of it was kept. Run `npm run yts -- credits` and compare it with what was left before, then produce again: the request was not sent a second time.';

/** Whether a failed request may have been carried out all the same: given up waiting, or answered 408 or 5xx. */
function mayHaveBeenCarriedOut(error: unknown): boolean {
  if (error instanceof ElevenLabsTimeoutError) return true;
  if (!(error instanceof ElevenLabsError)) return false;
  const status = error.statusCode ?? 0;
  return status === 408 || status >= 500;
}

/**
 * Turn an SDK error into one line that says what to do about it. For the request of a take (`take`), an error
 * after which the take may exist and be paid for says so.
 */
export function describeElevenLabsError(error: unknown, options: {take?: boolean} = {}): string {
  const billed = options.take && mayHaveBeenCarriedOut(error) ? `\n  ${TAKE_MAY_BE_BILLED}` : '';
  if (error instanceof ElevenLabsTimeoutError) return `ElevenLabs did not answer in time: ${error.message}${billed}`;
  if (!(error instanceof ElevenLabsError)) return error instanceof Error ? error.message : String(error);
  const body = error.body as {detail?: unknown} | undefined;
  const detail = Array.isArray(body?.detail) ? body.detail[0] : body?.detail;
  const info = (typeof detail === 'object' && detail !== null ? detail : {}) as {code?: string; status?: string; message?: string; msg?: string};
  const code = info.code ?? info.status ?? '';
  const message = info.message ?? info.msg ?? (typeof detail === 'string' ? detail : error.message);
  const hint: Record<number, string> = {
    401: 'The ElevenLabs key was rejected. Check the saved key.',
    402: 'The ElevenLabs account is out of credits for this request.',
    403: 'The ElevenLabs plan does not allow this model, voice or feature.',
    404: 'The voice id was not found. Run `npm run yts -- voices` and update config/channel.json.',
    429: 'ElevenLabs is rate limiting. Wait a minute and retry.',
  };
  const status = error.statusCode ?? 0;
  return `ElevenLabs ${status} ${code}: ${message}${hint[status] ? `\n  ${hint[status]}` : ''}${billed}`;
}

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
 * Generate speech, or return the cached take for an identical request.
 *
 * The request is sent once and never again by the SDK (`maxRetries: 0`): a take is one post of the whole
 * narration, charged when the service records it, and an answer of 408 or 5xx can come after that. Sent again it
 * could be charged up to three times with nothing kept in between. `service` is the client to ask; tests hand one
 * whose fetch is a fake.
 */
export async function synthesize(request: TtsRequest, cacheDir: string, service?: ElevenLabsClient): Promise<TtsTake> {
  const cached = findCachedTake(request, cacheDir);
  if (cached) return cached;
  const dir = path.join(cacheDir, takeCacheKey(request));
  const audioFile = path.join(dir, 'take.mp3');
  const alignmentFile = path.join(dir, 'alignment.json');

  let response;
  try {
    response = await (service ?? elevenLabs())
      .textToSpeech.convertWithTimestamps(
        request.voiceId,
        {
          text: request.text,
          modelId: request.modelId,
          languageCode: request.language,
          outputFormat: 'mp3_44100_128',
          seed: request.seed,
          voiceSettings: {
            stability: request.stability,
            similarityBoost: request.similarityBoost,
            ...(request.style !== undefined ? {style: request.style} : {}),
            ...(request.speed !== undefined ? {speed: request.speed} : {}),
          },
        },
        {timeoutInSeconds: takeTimeoutSeconds(Array.from(request.text).length), maxRetries: 0},
      )
      .withRawResponse();
  } catch (error) {
    throw new Error(describeElevenLabsError(error, {take: true}), {cause: error});
  }

  const {audioBase64, alignment: raw} = response.data;
  if (!raw) throw new Error(`ElevenLabs returned no character alignment for model ${request.modelId}; timing cannot be derived.`);
  const alignment: Alignment = {
    characters: raw.characters,
    starts: raw.characterStartTimesSeconds,
    ends: raw.characterEndTimesSeconds,
  };

  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(audioFile, Buffer.from(audioBase64, 'base64'));
  fs.writeFileSync(alignmentFile, JSON.stringify(alignment));
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify(request, null, 2));

  const cost = Number(response.rawResponse.headers.get('character-cost'));
  return {
    audioFile,
    alignment,
    creditsCharged: Number.isFinite(cost) && cost > 0 ? cost : null,
    requestId: response.rawResponse.headers.get('request-id'),
    cached: false,
  };
}

export type CreditStatus = {tier: string; used: number; limit: number; remaining: number};

/** How many credits are left on the account this period. */
export async function creditStatus(): Promise<CreditStatus> {
  try {
    const subscription = await elevenLabs().user.subscription.get();
    const used = subscription.characterCount;
    const limit = subscription.characterLimit;
    return {tier: subscription.tier, used, limit, remaining: Math.max(0, limit - used)};
  } catch (error) {
    throw new Error(describeElevenLabsError(error), {cause: error});
  }
}

export type VoiceSummary = {id: string; name: string; category: string; language: string | null; accent: string | null; gender: string | null; useCase: string | null; previewUrl: string | null};

/** Voices already in the account's library. */
export async function listAccountVoices(): Promise<VoiceSummary[]> {
  try {
    const result = await elevenLabs().voices.search({pageSize: 100});
    return result.voices.map((voice) => ({
      id: voice.voiceId,
      name: voice.name ?? '',
      category: voice.category ?? '',
      language: voice.labels?.language ?? null,
      accent: voice.labels?.accent ?? null,
      gender: voice.labels?.gender ?? null,
      useCase: voice.labels?.use_case ?? null,
      previewUrl: voice.previewUrl ?? null,
    }));
  } catch (error) {
    throw new Error(describeElevenLabsError(error), {cause: error});
  }
}
