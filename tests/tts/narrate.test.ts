/**
 * The check on the voice track before it is mixed, and what a narration costs.
 * Takes are generated tones with a made-up alignment; the voice service is
 * never called.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {writeWav} from '../../src/audio/pcm';
import {SAMPLE_RATE, TOTAL_SAMPLES} from '../../src/core/constants';
import {storyboardSchema} from '../../src/core/storyboard';
import type {Alignment, TtsTake} from '../../src/tts/elevenlabs';
import {IncompleteTakeError, narrate, narrationCost, voiceTrackProblem, type VoiceService} from '../../src/tts/narrate';
import {buildNarrationScript} from '../../src/tts/take';
import {takeFolderName, testConfig} from '../pipeline/project';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const sample = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));
// The channel the tests are written for: the voices, model and settings the owner chooses change nothing here.
const config = testConfig();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-narrate-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

/** A tone between two times, in seconds, on an otherwise silent track. */
function tone(track: Float32Array, from: number, to: number): Float32Array {
  for (let i = Math.round(from * SAMPLE_RATE); i < Math.min(track.length, Math.round(to * SAMPLE_RATE)); i++) {
    track[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
  }
  return track;
}

describe('voiceTrackProblem', () => {
  const scenes = [
    {start: 0.3, end: 12},
    {start: 13.3, end: 26},
    {start: 27.2, end: 39},
    {start: 40.5, end: 53.8},
  ];
  const spoken = (until = 53.8): Float32Array => {
    const track = new Float32Array(TOTAL_SAMPLES);
    for (const scene of scenes) if (scene.start < until) tone(track, scene.start, Math.min(scene.end, until));
    return track;
  };

  it('accepts a track with every scene spoken to the end', () => {
    expect(voiceTrackProblem(spoken(), scenes)).toBeNull();
  });

  it('rejects a silent track', () => {
    expect(voiceTrackProblem(new Float32Array(TOTAL_SAMPLES), scenes)).toBe('the voice track is silent');
  });

  it('rejects a track that goes quiet after the first scene, naming the scene that is missing', () => {
    expect(voiceTrackProblem(spoken(12), scenes)).toMatch(/scene 2 of 4 should be spoken from 13\.3 s to 26\.0 s, but the voice is silent there/);
  });

  it('rejects a track with a hole where one scene belongs', () => {
    const track = spoken();
    track.fill(0, Math.round(27 * SAMPLE_RATE), Math.round(39.5 * SAMPLE_RATE));
    expect(voiceTrackProblem(track, scenes)).toMatch(/scene 3 of 4/);
  });

  it('rejects a last scene that is cut off partway, which a music bed would hide', () => {
    expect(voiceTrackProblem(spoken(47), scenes)).toMatch(/the voice stops at 47\.0 s, but the narration should run until 53\.8 s/);
  });

  it('allows the last sound to fade a little before the aligned end of the last word', () => {
    expect(voiceTrackProblem(spoken(53.2), scenes)).toBeNull();
  });

  it('rejects a last scene that stops two seconds short: that is a missing word, not a fading consonant', () => {
    expect(voiceTrackProblem(spoken(51.8), scenes)).toMatch(/the voice stops at 51\.8 s, but the narration should run until 53\.8 s/);
  });
});

describe('narrationCost', () => {
  it('is about one credit per character until this exact narration has been recorded', () => {
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'cache-'));
    const text = buildNarrationScript(sample, 'hi').text;
    expect(narrationCost(sample, 'hi', config, cacheDir)).toEqual({characters: Array.from(text).length, recorded: false});

    const folder = path.join(
      cacheDir,
      takeFolderName({text, voiceId: config.voice.voices.hi.id, modelId: config.voice.model, language: 'hi', stability: config.voice.stability, similarityBoost: config.voice.similarityBoost, seed: config.voice.seed}),
    );
    fs.mkdirSync(folder, {recursive: true});
    fs.writeFileSync(path.join(folder, 'take.mp3'), 'audio');
    fs.writeFileSync(path.join(folder, 'alignment.json'), JSON.stringify({characters: [], starts: [], ends: []}));
    expect(narrationCost(sample, 'hi', config, cacheDir).recorded).toBe(true);

    // Another language, or one changed word, is another recording.
    expect(narrationCost(sample, 'te', config, cacheDir).recorded).toBe(false);
    const edited = structuredClone(sample);
    edited.scenes[0]!.narration.hi = `${edited.scenes[0]!.narration.hi} एक और बात.`;
    expect(narrationCost(edited, 'hi', config, cacheDir).recorded).toBe(false);
  });
});

describe.skipIf(!hasFfmpeg)('narrate', () => {
  const script = buildNarrationScript(sample, 'te');
  const characters = Array.from(script.text);
  const SECONDS_PER_CHAR = 50 / characters.length;
  const alignment: Alignment = {
    characters,
    starts: characters.map((_, i) => 0.1 + i * SECONDS_PER_CHAR),
    ends: characters.map((_, i) => 0.1 + (i + 1) * SECONDS_PER_CHAR),
  };

  /** A recording of `audioSeconds` of sound for an alignment that says 50 s were spoken. */
  function recorded(name: string, audioSeconds: number): {take: TtsTake; folder: string} {
    const folder = path.join(tmp, 'takes', name);
    const audioFile = path.join(folder, 'take.wav');
    writeWav(audioFile, [tone(new Float32Array(Math.round(audioSeconds * SAMPLE_RATE)), 0, audioSeconds)]);
    return {take: {audioFile, alignment, creditsCharged: null, requestId: null, cached: true}, folder};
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

  it('lays a complete take onto the timeline', async () => {
    const outputFile = path.join(tmp, 'complete', 'voice.wav');
    const result = await narrate({storyboard: sample, language: 'te', config, outputFile, service: serviceWith(recorded('complete', 50.3).take)});
    expect(result.timing.source).toBe('tts');
    expect(result.stats.cached).toBe(true);
    expect(fs.statSync(outputFile).size).toBe(44 + TOTAL_SAMPLES * 2);
  }, 60_000);

  it('refuses a take whose audio ends long before its alignment does, and names the folder to delete', async () => {
    const outputFile = path.join(tmp, 'cut', 'voice.wav');
    const {take, folder} = recorded('cut', 12);

    const failure = await narrate({storyboard: sample, language: 'te', config, outputFile, service: serviceWith(take)}).then(
      () => null,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(IncompleteTakeError);
    const error = failure as IncompleteTakeError;
    expect(error.message).toMatch(/recording of the Telugu narration is incomplete/);
    expect(error.message).toContain(folder);
    expect(error.message).toMatch(/Delete that folder/);
    expect(error.takeFolder).toBe(folder);
    expect(fs.existsSync(outputFile)).toBe(false);
  }, 60_000);
});
