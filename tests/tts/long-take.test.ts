/**
 * The voice-over of a 3-minute Short: one take of the whole narration, some 2,300 characters, laid on a timeline as
 * long as the take makes it. Takes are generated tones with a made-up alignment, as in narrate.test.ts; the voice
 * service is never called.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {readWavMono, writeWav} from '../../src/audio/pcm';
import {SAMPLE_RATE, TOTAL_SAMPLES} from '../../src/core/constants';
import {FORMATS, videoLength} from '../../src/core/format';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {NarrationTooLongError} from '../../src/core/timing';
import type {Alignment, TtsTake} from '../../src/tts/elevenlabs';
import {narrate, narrationCost, narrationTakeKey, type VoiceService} from '../../src/tts/narrate';
import {buildNarrationScript} from '../../src/tts/take';
import {testConfig} from '../pipeline/project';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const long = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
const config = testConfig();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-long-take-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

describe('the request for a take', () => {
  it('is one request of the whole narration: for a 3-minute Short, about 2,500 characters', () => {
    const script = buildNarrationScript(long, 'en');
    const characters = Array.from(script.text).length;
    // 2,523 spoken characters (the fixture lengthened on 20 December 2026 for the owner's 2:45 to 3:00), and a
    // paragraph break between each two of the 13 scenes.
    expect(characters).toBe(2523 + 12 * 2);
    expect(script.scenes).toHaveLength(13);
    expect(narrationCost(long, 'en', config, path.join(tmp, 'no-cache'))).toEqual({characters, recorded: false});
    // Its take is its own: not the take of the 59-second narration of the same topic.
    expect(narrationTakeKey(long, 'en', config)).toMatch(/^[0-9a-f]{24}$/);
  });
});

describe.skipIf(!hasFfmpeg)('narrate, for a 3-minute storyboard', () => {
  const script = buildNarrationScript(long, 'en');
  const characters = Array.from(script.text);

  /** A take that says the script at `cps` characters a second, pausing `pause` seconds between scenes: a tone while it speaks. */
  function recorded(name: string, cps: number, pause = 0.45): {take: TtsTake; seconds: number} {
    const starts: number[] = [];
    const ends: number[] = [];
    let clock = 0.15;
    characters.forEach((char, index) => {
      const length = char === '\n' ? (characters[index - 1] === '\n' ? 0 : pause) : 1 / cps;
      starts.push(clock);
      clock += length;
      ends.push(clock);
    });
    const seconds = clock + 0.4;
    const track = new Float32Array(Math.round(seconds * SAMPLE_RATE));
    for (const scene of script.scenes) {
      const from = starts[scene.start]!;
      const to = ends[scene.end - 1]!;
      for (let i = Math.round(from * SAMPLE_RATE); i < Math.round(to * SAMPLE_RATE); i++) track[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
    }
    const audioFile = path.join(tmp, 'takes', name, 'take.wav');
    writeWav(audioFile, [track]);
    const alignment: Alignment = {characters, starts, ends};
    return {take: {audioFile, alignment, creditsCharged: null, requestId: null, cached: true}, seconds};
  }

  const serviceWith = (take: TtsTake): VoiceService => ({
    findCachedTake: () => take,
    synthesize: async () => {
      throw new Error('a test must never record a take');
    },
    creditStatus: async () => {
      throw new Error('a test must never ask for the credit balance');
    },
  });

  it('lays the take on a timeline as long as the take makes it, and writes a voice track of exactly that length', async () => {
    const outputFile = path.join(tmp, 'fits', 'voice.wav');
    const {take} = recorded('fits', 15.6);
    const result = await narrate({storyboard: long, language: 'en', config, outputFile, service: serviceWith(take)});
    expect(result.timing.source).toBe('tts');
    expect(result.timing.scenes).toHaveLength(13);
    expect(result.stats.tempo).toBe(1);
    expect(result.stats.extraGapSeconds).toBe(0);
    expect(result.stats.characters).toBe(2547);
    expect(result.warnings).toEqual([]);

    // 2,523 characters at 15.6 a second and twelve pauses: about 167 s of speech, so a video of about 169 s.
    const lastWord = result.timing.scenes.at(-1)!.end;
    const length = videoLength(FORMATS.short3, lastWord);
    expect(length.seconds).toBeGreaterThan(165);
    expect(length.seconds).toBeLessThan(173);
    const voice = readWavMono(outputFile)!;
    expect(voice).toHaveLength(length.samples);
    expect(voice.length).toBeGreaterThan(2 * TOTAL_SAMPLES);
    expect(fs.statSync(outputFile).size).toBe(44 + length.samples * 2);
    // Silent through the lead-in and through the tail, spoken in between.
    expect(voice.subarray(0, Math.round(0.25 * SAMPLE_RATE)).every((sample) => Math.abs(sample) < 1e-3)).toBe(true);
    expect(voice.subarray(Math.round((lastWord + 0.3) * SAMPLE_RATE)).every((sample) => Math.abs(sample) < 1e-3)).toBe(true);
    expect(Math.abs(voice[Math.round(80 * SAMPLE_RATE)]!) + Math.abs(voice[Math.round(80 * SAMPLE_RATE) + 67]!)).toBeGreaterThan(0.05);
  }, 120_000);

  it('speeds up a take a little too long for 179 s, and says how much', async () => {
    const outputFile = path.join(tmp, 'tight', 'voice.wav');
    const {take} = recorded('tight', 13.9);
    const result = await narrate({storyboard: long, language: 'en', config, outputFile, service: serviceWith(take)});
    expect(result.stats.tempo).toBeGreaterThan(1.01);
    expect(result.stats.tempo).toBeLessThanOrEqual(1.07);
    expect(result.stats.voiceEndSeconds).toBeLessThanOrEqual(179 - 1.5 + 1e-6);
    const voice = readWavMono(outputFile)!;
    expect(voice.length).toBeLessThanOrEqual(179 * SAMPLE_RATE);
    expect(voice.length).toBeGreaterThan(178 * SAMPLE_RATE);
  }, 120_000);

  it('refuses a take that cannot be made to fit, before any voice track is written', async () => {
    const outputFile = path.join(tmp, 'over', 'voice.wav');
    const {take} = recorded('over', 12.3);
    const failure = await narrate({storyboard: long, language: 'en', config, outputFile, service: serviceWith(take)}).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(NarrationTooLongError);
    expect((failure as NarrationTooLongError).message).toMatch(/Narration runs 21\d\.\ds but at most 189\.6s fits/);
    expect(fs.existsSync(outputFile)).toBe(false);
  }, 120_000);

  it('warns when the narration is so short that the video is held at its least length', async () => {
    const outputFile = path.join(tmp, 'quick', 'voice.wav');
    // A voice far faster than any of the channel's: the 2,523 characters in under two minutes.
    const {take} = recorded('quick', 23);
    const result = await narrate({storyboard: long, language: 'en', config, outputFile, service: serviceWith(take)});
    expect(readWavMono(outputFile)).toHaveLength(150 * SAMPLE_RATE);
    expect(result.warnings).toEqual([expect.stringMatching(/^English narration is only 11\d\.\d s long; a 3-minute Short is at least 150 s, so the video holds on its last picture for 3\d\.\d s\.$/)]);
  }, 120_000);
});
