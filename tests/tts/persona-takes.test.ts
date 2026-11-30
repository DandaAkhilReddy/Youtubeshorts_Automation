/**
 * Recorded takes and narrators: every take is found by the voice and settings it
 * was recorded with, takes recorded before personas existed are still found,
 * and a narration is only ever recorded by the narrator it was written for.
 * Takes are files written by the test; the voice service is never called.
 *
 * The voice section is the test's own, so that a voice, model or setting the
 * owner chooses in config/channel.json changes nothing here.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {writeWav} from '../../src/audio/pcm';
import {SAMPLE_RATE} from '../../src/core/constants';
import type {Language} from '../../src/core/languages';
import {storyboardSchema, type Storyboard} from '../../src/core/storyboard';
import {configSchema, type Config} from '../../src/pipeline/config';
import {findCachedTake, takeCacheKey, type Alignment, type TtsRequest, type TtsTake} from '../../src/tts/elevenlabs';
import {narrate, narrationCost, type VoiceService} from '../../src/tts/narrate';
import {PersonaError, castPersona} from '../../src/tts/persona';
import {buildNarrationScript} from '../../src/tts/take';
import {takeFolderName, testConfig} from '../pipeline/project';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
/** The channel the tests are written for, with a voice section of the test's own: no personas, no rotation, fixed voices and settings. */
const base: Config = configSchema.parse({
  ...testConfig(),
  voice: {
    model: 'eleven_v4',
    stability: 0.5,
    similarityBoost: 0.75,
    seed: 59,
    voices: {en: {id: 'voice-default-en', name: 'Mark'}, hi: {id: 'voice-default-hi', name: 'Bunty'}, te: {id: 'voice-default-te', name: 'Srinu'}},
  },
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-persona-takes-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

const config: Config = configSchema.parse({
  ...base,
  voice: {
    ...base.voice,
    personas: [
      {
        id: 'roast',
        name: 'The Roaster',
        tone: 'roast',
        voices: {en: {id: 'voice-roast-en', name: 'Gravel', stability: 0.35}, hi: {id: 'voice-roast-hi', name: 'Tez'}},
      },
    ],
    rotation: {by: 'fixed', persona: 'roast'},
  },
});

const sample = (): Storyboard => storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));
const roasted = (languages: Partial<Record<Language, string>>): Storyboard => ({...sample(), persona: languages});

const request = (overrides: Partial<TtsRequest> = {}): TtsRequest => ({
  text: 'Server two crashes.',
  voiceId: base.voice.voices.en.id,
  modelId: base.voice.model,
  language: 'en',
  stability: base.voice.stability,
  similarityBoost: base.voice.similarityBoost,
  seed: base.voice.seed,
  ...overrides,
});

/** Leave a take in the cache as a paid run would have. */
function recordTake(cacheDir: string, take: TtsRequest): string {
  const folder = path.join(cacheDir, takeCacheKey(take));
  fs.mkdirSync(folder, {recursive: true});
  fs.writeFileSync(path.join(folder, 'take.mp3'), 'audio');
  fs.writeFileSync(path.join(folder, 'alignment.json'), JSON.stringify({characters: [], starts: [], ends: []}));
  return folder;
}

describe('the take cache', () => {
  it('keeps every take recorded before personas existed under the folder name it was saved with', () => {
    for (const language of ['en', 'hi', 'te'] as const) {
      const before = request({language, voiceId: base.voice.voices[language].id, text: buildNarrationScript(sample(), language).text});
      expect(takeCacheKey(before)).toBe(takeFolderName(before));
    }
  });

  it('is keyed on the voice and every setting, so a take is never reused by a voice or settings it was not recorded with', () => {
    const base = request();
    const variants: TtsRequest[] = [
      request({voiceId: 'voice-roast-en'}),
      request({stability: 0.35}),
      request({similarityBoost: 0.9}),
      request({style: 0}),
      request({style: 0.4}),
      request({speed: 1}),
      request({speed: 1.05}),
      request({style: 0.4, speed: 1.05}),
      request({seed: 60}),
      request({modelId: 'eleven_v4_turbo'}),
      request({text: 'Server two crashed.'}),
    ];
    const keys = new Set([base, ...variants].map(takeCacheKey));
    expect(keys.size).toBe(variants.length + 1);
    // The same request always finds the same folder, whatever order its fields were written in.
    const {style: _style, ...reordered} = request({style: 0.4});
    expect(takeCacheKey({speed: undefined, ...reordered, style: 0.4})).toBe(takeCacheKey(request({style: 0.4})));
  });

  it('finds a take only for the request it was recorded with', () => {
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'cache-'));
    recordTake(cacheDir, request());
    expect(findCachedTake(request(), cacheDir)).not.toBeNull();
    expect(findCachedTake(request({voiceId: 'voice-roast-en', stability: 0.35}), cacheDir)).toBeNull();
    expect(findCachedTake(request({style: 0.2}), cacheDir)).toBeNull();
  });
});

describe('narrationCost', () => {
  it('prices a narration with the narrator the storyboard names, so another narrator\'s take does not count', () => {
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'cost-'));
    const text = buildNarrationScript(sample(), 'hi').text;
    recordTake(cacheDir, request({text, language: 'hi', voiceId: base.voice.voices.hi.id}));
    expect(narrationCost(sample(), 'hi', config, cacheDir).recorded).toBe(true);

    // The same words, written down as the roast persona's: its own voice has never recorded them.
    const board = roasted({hi: 'roast'});
    expect(narrationCost(board, 'hi', config, cacheDir)).toEqual({characters: Array.from(text).length, recorded: false});
    recordTake(cacheDir, request({text, language: 'hi', voiceId: 'voice-roast-hi'}));
    expect(narrationCost(board, 'hi', config, cacheDir).recorded).toBe(true);
  });

  it('refuses to price a narration whose persona the config cannot voice', () => {
    expect(() => narrationCost(roasted({te: 'roast'}), 'te', config, tmp)).toThrow(/has no Telugu voice/);
    expect(() => narrationCost(roasted({en: 'ghost'}), 'en', config, tmp)).toThrow(PersonaError);
  });
});

describe('narrate', () => {
  const untouchable: VoiceService = {
    findCachedTake: () => {
      throw new Error('the take cache must not be asked for a narrator the config cannot voice');
    },
    synthesize: async () => {
      throw new Error('a test must never record a take');
    },
    creditStatus: async () => {
      throw new Error('a test must never ask for the credit balance');
    },
  };

  it('refuses a narration written for a persona the config cannot voice, before the cache, the balance or the voice service is asked', async () => {
    for (const [board, language] of [
      [roasted({en: 'ghost'}), 'en'],
      [roasted({te: 'roast'}), 'te'],
    ] as const) {
      const outputFile = path.join(tmp, 'refused', language, 'voice.wav');
      const failure = await narrate({storyboard: board, language, config, outputFile, service: untouchable}).then(
        () => null,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(PersonaError);
      expect((failure as Error).message).toMatch(/Nothing was recorded/);
      expect(fs.existsSync(outputFile)).toBe(false);
    }
  });

  it.skipIf(!hasFfmpeg)('records with the narrator\'s voice and settings and says who narrated', async () => {
    const board = roasted({en: 'roast'});
    const script = buildNarrationScript(board, 'en');
    const characters = Array.from(script.text);
    const perChar = 50 / characters.length;
    const alignment: Alignment = {characters, starts: characters.map((_, i) => 0.1 + i * perChar), ends: characters.map((_, i) => 0.1 + (i + 1) * perChar)};
    const audioFile = path.join(tmp, 'roast-take', 'take.wav');
    const track = new Float32Array(Math.round(50.3 * SAMPLE_RATE));
    for (let i = 0; i < track.length; i++) track[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
    writeWav(audioFile, [track]);
    const asked: TtsRequest[] = [];
    const take: TtsTake = {audioFile, alignment, creditsCharged: null, requestId: null, cached: true};
    const result = await narrate({
      storyboard: board,
      language: 'en',
      config,
      outputFile: path.join(tmp, 'roast-take', 'voice.wav'),
      service: {...untouchable, findCachedTake: (wanted) => (asked.push(wanted), take)},
    });
    expect(asked).toEqual([expect.objectContaining({voiceId: 'voice-roast-en', stability: 0.35, similarityBoost: base.voice.similarityBoost, text: script.text})]);
    expect(asked[0]).not.toHaveProperty('style');
    expect(result.stats).toMatchObject({persona: 'roast', voice: 'Gravel', cached: true, clonedVoice: false});

    // The same voice marked as a clone of a real person's voice: the run says so, and produce writes it into report.json for the uploads.
    const marked = configSchema.parse({
      ...config,
      voice: {...config.voice, personas: config.voice.personas!.map((persona) => ({...persona, voices: {...persona.voices, en: {...persona.voices.en!, clone: true}}}))},
    });
    const cloned = await narrate({storyboard: board, language: 'en', config: marked, outputFile: path.join(tmp, 'roast-take', 'voice-clone.wav'), service: {...untouchable, findCachedTake: () => take}});
    expect(cloned.stats).toMatchObject({persona: 'roast', clonedVoice: true});
  }, 60_000);
});

describe("the owner's cloned voice", () => {
  // A clone of an English voice, as the owner's ElevenLabs account has one; the id is made up. config/channel.json
  // does not use a clone (that is the owner's choice); these are the two ways README "Your own voice" describes.
  const CLONE = {id: 'TestCloneVoiceId00000', name: 'Test clone'};
  const voice = base.voice;

  it('narrates all three languages as a persona: eleven_v4 speaks Hindi and Telugu with the English clone', () => {
    const own = configSchema.parse({
      ...base,
      voice: {...voice, personas: [{id: 'own', name: 'Own voice', tone: 'teacher', voices: {en: CLONE, hi: CLONE, te: CLONE}}], rotation: {by: 'fixed', persona: 'own'}},
    });
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'clone-'));
    for (const language of ['en', 'hi', 'te'] as const) {
      expect(castPersonaFor(own, language)).toBe('own');
      const board = roasted({[language]: 'own'});
      const text = buildNarrationScript(board, language).text;
      expect(narrationCost(board, language, own, cacheDir).recorded).toBe(false);
      // The take a paid run records: the clone's id, the language's own code and the shared settings, nothing a clone refuses.
      recordTake(cacheDir, request({text, language, voiceId: CLONE.id, modelId: own.voice.model}));
      expect(narrationCost(board, language, own, cacheDir).recorded).toBe(true);
    }
    // Each language is a take of its own, although the voice is one.
    const keys = (['en', 'hi', 'te'] as const).map((language) => takeCacheKey(request({text: 'same words', language, voiceId: CLONE.id})));
    expect(new Set(keys).size).toBe(3);
  });

  it('can be the default English voice instead, and then every English narration is recorded again', () => {
    const withEnglish = (en: {id: string; name: string}): Config => configSchema.parse({...base, voice: {...voice, voices: {...voice.voices, en}}});
    const before = withEnglish({id: 'voice-before-en', name: 'Before'});
    const switched = withEnglish(CLONE);
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'switch-'));
    const text = buildNarrationScript(sample(), 'en').text;
    // A take of the English voice used so far is no use to the clone: --cached refuses until the narration is voiced again.
    recordTake(cacheDir, request({text, language: 'en', voiceId: 'voice-before-en'}));
    expect(narrationCost(sample(), 'en', before, cacheDir).recorded).toBe(true);
    expect(narrationCost(sample(), 'en', switched, cacheDir).recorded).toBe(false);
    // Hindi and Telugu keep their voices and their takes.
    recordTake(cacheDir, request({text: buildNarrationScript(sample(), 'hi').text, language: 'hi', voiceId: voice.voices.hi.id}));
    expect(narrationCost(sample(), 'hi', switched, cacheDir).recorded).toBe(true);
  });
});

/** Who the rotation picks for one language of the sample topic. */
function castPersonaFor(config: Config, language: Language): string {
  return castPersona(config, {topicId: 'load-balancing', day: '2026-12-05', episode: 1}, language);
}
