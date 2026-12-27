/**
 * A voice's ending tempo: the tempo the ending of a 3-minute Short, its next scene and its outro, is played at
 * (`endingTempo` in config/channel.json), the owner's "voice D" of 15 December 2026: a twentieth faster while it teaches
 * and as recorded at the end, slow and curious. The take is cut in the pause before the next scene and each side played
 * at its own tempo (src/tts/played.ts, src/audio/stretch.ts), and every time of its alignment is mapped piece by piece,
 * so that the cuts, cues, words and captions are all on the take as played. A voice without one, and a 59-second Short,
 * which has no ending, are played as they were. Takes are generated tones with a made-up alignment, as in
 * tempo.test.ts, and one with the alignment of a real take whose alignment lags its pause
 * (tests/fixtures/tts/late-ending.json); the voice service is never called.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {decodeTake} from '../../src/audio/assemble';
import {readWavMono, writeWav} from '../../src/audio/pcm';
import {SPLICE_QUIET_DB, peakAround, silentStretches} from '../../src/audio/quiet';
import {JOIN_FADE_SAMPLES, piecewiseLength, piecesKey, stretchKey, stretchPieces, stretchedLength} from '../../src/audio/stretch';
import {SAMPLE_RATE} from '../../src/core/constants';
import {FORMATS} from '../../src/core/format';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {endingFrom, estimateSpeechSeconds, estimateTiming, videoLengthOf} from '../../src/core/timing';
import {configSchema, type Config} from '../../src/pipeline/config';
import {narrationFingerprint, previewTiming, type SavedTiming} from '../../src/pipeline/inspect';
import {PATHS, outputPaths, storyboardPath} from '../../src/pipeline/paths';
import {produceShort, type ProduceReport} from '../../src/pipeline/produce';
import type {Alignment, TtsTake} from '../../src/tts/cache';
import {narrate, narrationTakeKey, type VoiceService} from '../../src/tts/narrate';
import {TEMPO_RANGE, describePersonas, endingTempoOf, narrationEndingTempo, narrationPacing, narratorFor} from '../../src/tts/persona';
import {endingCut, playNarration, playTake, playedAlignment} from '../../src/tts/played';
import {buildNarrationScript} from '../../src/tts/take';
import {NARRATION_STATS, TOPIC, fakeStages, sampleStoryboard, scratchProject, testConfig} from '../pipeline/project';

const hasRubberband = spawnSync('ffmpeg', ['-hide_banner', '-h', 'filter=rubberband']).stdout?.toString().includes('rubberband AVOptions') ?? false;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-ending-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

const short3 = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
const sample59 = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

/** The channel the tests are written for, its English voice given a pace, a tempo and an ending tempo when asked. */
function channelAt(pace: number | undefined, tempo: number | undefined, endingTempo?: number): Config {
  const config = testConfig();
  config.voice.voices.en = {...config.voice.voices.en, ...(pace !== undefined ? {pace} : {}), ...(tempo !== undefined ? {tempo} : {}), ...(endingTempo !== undefined ? {endingTempo} : {})};
  return configSchema.parse(config);
}

/** What config/channel.json says about a voice section, as `path: message` lines. */
function problems(voice: Record<string, unknown>): string[] {
  const config = testConfig();
  const result = configSchema.safeParse({...config, voice: {...config.voice, ...voice}});
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

describe('an ending tempo in config/channel.json', () => {
  const voices = testConfig().voice.voices;

  it('is a tempo, on a voice of voice.voices or of a persona, and the voice\'s own tempo when it is left out', () => {
    for (const endingTempo of [TEMPO_RANGE.min, 1, 1.05, TEMPO_RANGE.max]) expect(problems({voices: {...voices, en: {...voices.en, endingTempo}}}), `${endingTempo}`).toEqual([]);
    for (const endingTempo of [0.79, 1.26]) expect(problems({voices: {...voices, en: {...voices.en, endingTempo}}})).toEqual([expect.stringMatching(/^voice\.voices\.en\.endingTempo:/)]);
    expect(narratorFor(channelAt(0.94, 1.05), 'default', 'en')).toMatchObject({tempo: 1.05, endingTempo: 1.05});
    expect(narratorFor(channelAt(0.94, 1.05, 1), 'default', 'en')).toMatchObject({pace: 0.987, recordedPace: 0.94, tempo: 1.05, endingTempo: 1});
    expect(narratorFor(testConfig(), 'default', 'en')).toMatchObject({tempo: 1, endingTempo: 1});
  });

  it("is followed by a persona's voice without an id, unless it has a tempo of its own; a voice of its own has its own", () => {
    const config = configSchema.parse({
      ...testConfig(),
      voice: {
        ...testConfig().voice,
        voices: {...voices, en: {...voices.en, pace: 0.94, tempo: 1.05, endingTempo: 1}},
        personas: [
          {id: 'roast', name: 'R', tone: 'roast', voices: {en: {}, hi: {tempo: 1.2}, te: {id: 'v-roast-te', name: 'Teja', tempo: 1.1, endingTempo: 0.95}}},
          {id: 'quick', name: 'Q', tone: 'teacher', voices: {en: {tempo: 1.1}}},
        ],
      },
    });
    expect(narratorFor(config, 'roast', 'en')).toMatchObject({tempo: 1.05, endingTempo: 1});
    expect(narratorFor(config, 'quick', 'en')).toMatchObject({tempo: 1.1, endingTempo: 1.1});
    expect(narratorFor(config, 'roast', 'hi')).toMatchObject({tempo: 1.2, endingTempo: 1.2});
    expect(narratorFor(config, 'roast', 'te')).toMatchObject({tempo: 1.1, endingTempo: 0.95});
    expect(describePersonas(config)).toContain(`  en  ${voices.en.name} (${voices.en.id})  pace 0.94, tempo 1.05, ending at tempo 1, so heard at 0.987 and at 0.94 in the ending`);
  });

  it('makes the pacing a narration is estimated at: its pace as heard, and in a 3-minute Short\'s ending the pace it is heard at there', () => {
    const owner = channelAt(0.94, 1.05, 1);
    expect(narrationEndingTempo(owner, {}, 'en')).toBe(1);
    expect(endingTempoOf(owner)({}, 'en')).toBe(1);
    expect(narrationPacing(owner, {}, 'en')).toEqual({pace: 0.987, ending: 0.94});
    // One tempo throughout is one pace.
    expect(narrationPacing(channelAt(0.94, 1.05), {}, 'en')).toBe(0.987);
    expect(narrationPacing(owner, {}, 'hi')).toBe(1);
    // Only a 3-minute Short has an ending, from its next scene on; a 59-second one is heard at one pace throughout.
    expect(endingFrom(short3)).toBe(short3.scenes.findIndex((scene) => scene.role === 'next'));
    expect(endingFrom(sample59)).toBeNull();
    expect(estimateTiming(sample59, 'en', narrationPacing(owner, sample59, 'en'))).toEqual(estimateTiming(sample59, 'en', 0.987));
    // The ending heard as recorded is longer than at the voice's tempo, by its characters at the two paces.
    const ending = short3.scenes.slice(endingFrom(short3)!).reduce((sum, scene) => sum + Array.from(scene.narration.en.replace(/\{[^}]*\}/gu, '')).length, 0);
    const longer = estimateSpeechSeconds(short3, 'en', {pace: 0.987, ending: 0.94}) - estimateSpeechSeconds(short3, 'en', 0.987);
    expect(longer).toBeCloseTo(ending / (15.8 * 0.94) - ending / (15.8 * 0.987), 9);
  });
});

describe('a take played in pieces', () => {
  it('is exactly as long as its pieces each at its tempo, kept under a name of its own, and the take stretched whole for one piece', () => {
    expect(piecewiseLength(48_000, [{from: 0, tempo: 1.05}])).toBe(stretchedLength(48_000, 1.05));
    expect(piecewiseLength(96_001, [{from: 0, tempo: 1.05}, {from: 48_000, tempo: 1}])).toBe(stretchedLength(48_000, 1.05) + 48_001);
    expect(piecesKey('abc', [{from: 0, tempo: 1.05}])).toBe(stretchKey('abc', 1.05));
    expect(piecesKey('abc', [{from: 0, tempo: 1.05}, {from: 100, tempo: 1}])).not.toBe(piecesKey('abc', [{from: 0, tempo: 1.05}, {from: 101, tempo: 1}]));
    expect(() => piecewiseLength(100, [{from: 10, tempo: 1}])).toThrow(/first sample/);
    expect(() => piecewiseLength(100, [{from: 0, tempo: 1}, {from: 100, tempo: 1}])).toThrow(/in order/);
  });

  it.skipIf(!hasRubberband)('joins its pieces where they meet, faded over a few milliseconds, the piece at a tempo of 1 as it was recorded', async () => {
    // A tone, a silence, a tone: cut in the silence.
    const samples = new Float32Array(3 * SAMPLE_RATE);
    for (let i = 0; i < samples.length; i++) if (i < SAMPLE_RATE || i >= 2 * SAMPLE_RATE) samples[i] = 0.3 * Math.sin((2 * Math.PI * 200 * i) / SAMPLE_RATE);
    const cut = Math.round(1.5 * SAMPLE_RATE);
    const played = await stretchPieces(samples, [{from: 0, tempo: 1.05}, {from: cut, tempo: 1}]);
    const head = stretchedLength(cut, 1.05);
    expect(played).toHaveLength(head + samples.length - cut);
    // The tail is the take itself, past the fade in.
    for (let i = JOIN_FADE_SAMPLES; i < samples.length - cut; i += 997) expect(played[head + i]).toBe(samples[cut + i]);
    // Where they meet, silence on both sides: no step a click is made of.
    let step = 0;
    for (let i = head - 2400; i < head + 2400; i++) step = Math.max(step, Math.abs(played[i + 1]! - played[i]!));
    expect(step).toBeLessThan(1e-3);
  }, 60_000);
});

describe.skipIf(!hasRubberband)("a narration's take played with its ending at a tempo of its own", () => {
  const script = buildNarrationScript(short3, 'en');
  const characters = Array.from(script.text);
  const ending = endingFrom(short3)!;

  /** A take that says the script at 14.85 characters a second (the owner's voice, as recorded), pausing between scenes: a tone while it speaks. */
  const take = ((): TtsTake => {
    const starts: number[] = [];
    const ends: number[] = [];
    let clock = 0.15;
    characters.forEach((char, index) => {
      const length = char === '\n' ? (characters[index - 1] === '\n' ? 0 : 0.45) : 1 / 14.85;
      starts.push(clock);
      clock += length;
      ends.push(clock);
    });
    const track = new Float32Array(Math.round((clock + 0.4) * SAMPLE_RATE));
    for (const scene of script.scenes) {
      for (let i = Math.round(starts[scene.start]! * SAMPLE_RATE); i < Math.round(ends[scene.end - 1]! * SAMPLE_RATE); i++) track[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
    }
    const audioFile = path.join(tmp, 'take', 'take.wav');
    writeWav(audioFile, [track]);
    const alignment: Alignment = {characters, starts, ends};
    return {audioFile, alignment, creditsCharged: null, requestId: null, cached: true};
  })();

  const service: VoiceService = {
    findCachedTake: () => take,
    synthesize: async () => {
      throw new Error('a test must never record a take');
    },
    creditStatus: async () => {
      throw new Error('a test must never ask for the credit balance');
    },
  };
  const narrated = (config: Config, name: string, storyboard = short3) =>
    narrate({storyboard, language: 'en', config, outputFile: path.join(tmp, name, 'voice.wav'), cacheDir: path.join(tmp, 'never-recorded'), tempoCacheDir: path.join(tmp, 'tempo-cache'), cachedOnly: true, service});

  it('is cut in the pause before the next scene, played at the voice\'s tempo up to it and as recorded after it, its alignment mapped piece by piece', async () => {
    const recorded = await decodeTake(take.audioFile);
    const played = await playNarration(take, script, {tempo: 1.05, ending: {tempo: 1, scene: ending}}, path.join(tmp, 'tempo-cache'));
    expect(played.tempo).toBe(1.05);
    const cut = played.ending!.cut;
    expect(played.ending!.tempo).toBe(1);
    // In the pause: after the last letter of the scene before, before the first word of the next scene.
    const before = script.scenes[ending - 1]!;
    expect(cut.recorded).toBeGreaterThan(take.alignment.ends[before.end - 2]!);
    expect(cut.recorded).toBeLessThan(take.alignment.starts[script.scenes[ending]!.start]!);
    const cutSample = Math.round(cut.recorded * SAMPLE_RATE);
    expect(cut.played).toBe(stretchedLength(cutSample, 1.05) / SAMPLE_RATE);
    expect(played.samples).toHaveLength(stretchedLength(cutSample, 1.05) + recorded.length - cutSample);
    take.alignment.starts.forEach((start, index) => {
      const expected = start < cut.recorded ? start / 1.05 : cut.played + (start - cut.recorded);
      expect(played.alignment.starts[index], `${index}`).toBeCloseTo(expected, 9);
    });
    expect(endingCut(script, take.alignment, recorded, ending)).toBe(cut.recorded);
    // One tempo throughout, or no ending, is the take played whole.
    for (const playing of [{tempo: 1.05, ending: {tempo: 1.05, scene: ending}}, {tempo: 1.05}]) {
      const whole = await playNarration(take, script, playing, path.join(tmp, 'tempo-cache'));
      const alone = await playTake(take, 1.05, path.join(tmp, 'tempo-cache'));
      expect(whole.ending).toBeUndefined();
      expect(whole.samples).toEqual(alone.samples);
      expect(whole.alignment).toEqual(playedAlignment(take.alignment, 1.05));
    }
  }, 120_000);

  it("times the teaching at the voice's tempo and the ending as recorded, and says both tempos", async () => {
    const asRecorded = await narrated(channelAt(0.94, undefined), 'recorded');
    const owner = await narrated(channelAt(0.94, 1.05, 1), 'owner');
    expect(owner.stats).toMatchObject({voiceTempo: 1.05, endingTempo: 1});
    // The request, and so the take and its key, are the same at any tempo: nothing is recorded again.
    expect(narrationTakeKey(short3, 'en', channelAt(0.94, 1.05, 1))).toBe(narrationTakeKey(short3, 'en', channelAt(0.94, undefined)));
    const lead = FORMATS.short3.leadInSeconds;
    // Before the ending, every word is a twentieth sooner, as one scaling of the take's own times, less one shift of
    // under half a frame (where the first cut falls in the stretched audio).
    const teaching: number[] = [];
    asRecorded.timing.scenes.slice(0, ending).forEach((scene, index) => {
      scene.words.forEach((word, at) => teaching.push(owner.timing.scenes[index]!.words[at]!.start - lead - (word.start - lead) / 1.05));
    });
    expect(Math.max(...teaching) - Math.min(...teaching)).toBeLessThan(1e-6);
    expect(Math.abs(teaching[0]!)).toBeLessThan(1 / 60);
    // In the ending, the words keep the times between them they were recorded with: heard at natural speed.
    const gaps = (timing: typeof owner.timing): number[] => timing.scenes.slice(ending).flatMap((scene) => scene.words.map((word) => word.start - timing.scenes[ending]!.words[0]!.start));
    gaps(owner.timing).forEach((gap, index) => expect(gap, `${index}`).toBeCloseTo(gaps(asRecorded.timing)[index]!, 6));
    // The voice track is the video's length to the sample, and sounds where each scene is said, on both sides of the cut.
    const voice = readWavMono(owner.voiceFile)!;
    expect(voice).toHaveLength(videoLengthOf(owner.timing, FORMATS.short3).samples);
    for (const scene of owner.timing.scenes) {
      const middle = Math.round(((scene.start + scene.end) / 2) * SAMPLE_RATE);
      let peak = 0;
      for (let i = middle - 2400; i < middle + 2400; i++) peak = Math.max(peak, Math.abs(voice[i]!));
      expect(peak).toBeGreaterThan(0.1);
    }
    // Made again, from the stretch kept in .cache/tempo, it is the same track.
    const again = await narrated(channelAt(0.94, 1.05, 1), 'again');
    expect(fs.readFileSync(again.voiceFile).equals(fs.readFileSync(owner.voiceFile))).toBe(true);
  }, 180_000);

  it('plays a take with no silence before its ending at the voice\'s tempo throughout, and says why', async () => {
    // The same take, its voice running on through the pause before the next scene.
    const before = script.scenes[ending - 1]!;
    const samples = readWavMono(take.audioFile)!;
    for (let i = Math.round(take.alignment.ends[before.end - 1]! * SAMPLE_RATE); i < Math.round(take.alignment.starts[script.scenes[ending]!.start]! * SAMPLE_RATE); i++) {
      samples[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
    }
    const runOn: TtsTake = {...take, audioFile: path.join(tmp, 'run-on', 'take.wav')};
    writeWav(runOn.audioFile, [samples]);
    const result = await narrate({
      storyboard: short3,
      language: 'en',
      config: channelAt(0.94, 1.05, 1),
      outputFile: path.join(tmp, 'run-on', 'voice.wav'),
      cacheDir: path.join(tmp, 'never-recorded'),
      tempoCacheDir: path.join(tmp, 'tempo-cache'),
      cachedOnly: true,
      service: {...service, findCachedTake: () => runOn},
    });
    expect(result.stats).toMatchObject({voiceTempo: 1.05});
    expect(result.stats).not.toHaveProperty('endingTempo');
    expect(result.warnings).toEqual([
      `The ending is played at the voice's tempo of 1.05, not at its own of 1: the take is not silent anywhere in the pause before scene ${ending + 1} of ${script.scenes.length}, where the ending starts ` +
        '(-50 dBFS or quieter within 20 ms either side), so the two tempos cannot be joined there without cutting a sound. Recording the narration again, which costs credits, may give a take that pauses there.',
    ]);
    const played = await playNarration(runOn, script, {tempo: 1.05, ending: {tempo: 1, scene: ending}}, path.join(tmp, 'tempo-cache'));
    expect(played.samples).toEqual((await playTake(runOn, 1.05, path.join(tmp, 'tempo-cache'))).samples);
  }, 120_000);

  it('leaves a voice played at one tempo as it was, and a 59-second Short, which has no ending', async () => {
    const one = await narrated(channelAt(0.94, 1.05), 'one');
    const same = await narrated(channelAt(0.94, 1.05, 1.05), 'same');
    expect(one.stats).not.toHaveProperty('endingTempo');
    expect(same.stats).not.toHaveProperty('endingTempo');
    expect(JSON.stringify(same.timing)).toBe(JSON.stringify(one.timing));
    expect(fs.readFileSync(same.voiceFile).equals(fs.readFileSync(one.voiceFile))).toBe(true);
  }, 120_000);
});

describe.skipIf(!hasRubberband)('a take whose alignment lags the pause before its ending', () => {
  /**
   * Video 3's take of 14 December 2026 around the break before its ending (tests/fixtures/tts/late-ending.json): the
   * last sentence of its recap and its next scene, the alignment ElevenLabs returned for them (140 s earlier than in
   * the take), where the voice is heard, and where it is silent between them, with no sample over -50 dBFS. The
   * alignment puts "message." at 5.64 to 6.12 s and "Order" from 6.16 s, but the voice is silent from 5.696 to 6.076 s,
   * so the gap the alignment leaves between them is inside "Order". The take is made again as a tone where the voice
   * is heard.
   */
  const LATE = JSON.parse(fs.readFileSync('tests/fixtures/tts/late-ending.json', 'utf8')) as {text: string; heard: [number, number]; silent: [number, number]; alignment: Alignment};
  const [recap, next] = LATE.text.split('\n\n') as [string, string];
  const script = buildNarrationScript({topicId: 'late-ending', scenes: [{id: 'recap', narration: {en: recap}}, {id: 'next', narration: {en: next}}]}, 'en');
  const tone = (track: Float32Array, from: number, to: number): void => {
    for (let i = Math.round(from * SAMPLE_RATE); i < Math.round(to * SAMPLE_RATE); i++) track[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
  };
  const recorded = new Float32Array(Math.round((LATE.heard[1] + 0.3) * SAMPLE_RATE));
  tone(recorded, LATE.heard[0], LATE.silent[0]);
  tone(recorded, LATE.silent[1], LATE.heard[1]);
  const take: TtsTake = {audioFile: path.join(tmp, 'late', 'take.wav'), alignment: LATE.alignment, creditsCharged: null, requestId: null, cached: true};
  writeWav(take.audioFile, [recorded]);
  const playing = {tempo: 1.05, ending: {tempo: 1, scene: 1}};

  it('is cut where the voice is silent, not in the gap the alignment leaves, and its pieces meet in silence once played', async () => {
    expect(script.text).toBe(LATE.text);
    // The recap ends on "message.", and the next scene starts after the break with "Order".
    const dot = Array.from(recap).length - 1;
    expect(LATE.alignment.characters.slice(dot - 7, dot + 4).join('')).toBe('message.\n\nO');
    // The alignment's gap, from the end of the last letter of "message" to the start of "Order", is all sound.
    const gap = {from: LATE.alignment.ends[dot - 1]!, to: LATE.alignment.starts[dot + 3]!};
    expect(gap).toEqual({from: 6.08, to: 6.16});
    // The take as the video decodes it.
    const decoded = await decodeTake(take.audioFile);
    expect(silentStretches(decoded, gap.from, gap.to)).toEqual([]);
    const cut = endingCut(script, LATE.alignment, decoded, 1)!;
    expect(cut).toBeGreaterThan(LATE.silent[0] + 0.02);
    expect(cut).toBeLessThan(LATE.silent[1] - 0.02);
    expect(peakAround(decoded, cut)).toBeLessThanOrEqual(SPLICE_QUIET_DB);
    // Played a twentieth faster up to it and as recorded after it: where the pieces meet, nothing is heard within 20 ms,
    // and the voice after it is the recording itself, never faded.
    const played = await playNarration(take, script, playing, path.join(tmp, 'tempo-cache'));
    expect(played.warning).toBeUndefined();
    expect(played.ending!.cut.recorded).toBe(cut);
    const join = Math.round(played.ending!.cut.played * SAMPLE_RATE);
    expect(peakAround(played.samples, played.ending!.cut.played)).toBeLessThanOrEqual(SPLICE_QUIET_DB);
    const [from, back] = [Math.round(cut * SAMPLE_RATE), Math.round(LATE.silent[1] * SAMPLE_RATE)];
    expect(Array.from(played.samples.subarray(join + back - from, join + back - from + 4800))).toEqual(Array.from(decoded.subarray(back, back + 4800)));
  }, 60_000);

  it("is played at the voice's tempo throughout, and says why, when the voice never pauses there", async () => {
    const runOn = recorded.slice();
    tone(runOn, LATE.silent[0], LATE.silent[1]);
    expect(endingCut(script, LATE.alignment, runOn, 1)).toBeNull();
    const file = path.join(tmp, 'late', 'run-on.wav');
    writeWav(file, [runOn]);
    const played = await playNarration({...take, audioFile: file}, script, playing, path.join(tmp, 'tempo-cache'));
    expect(played.ending).toBeUndefined();
    expect(played.warning).toMatch(/^The ending is played at the voice's tempo of 1\.05, not at its own of 1: the take is not silent anywhere in the pause before scene 2 of 2, where the ending starts/);
    expect(played.samples).toEqual((await playTake({...take, audioFile: file}, 1.05, path.join(tmp, 'tempo-cache'))).samples);
    expect(played.alignment).toEqual(playedAlignment(LATE.alignment, 1.05));
  }, 60_000);
});

describe('the saved timing of a preview of a 3-minute Short', () => {
  const file = path.join(tmp, 'timing.json');
  const save = (storyboard: typeof short3 | typeof sample59, voiceTempo?: number, endingTempo?: number): void => {
    const timing = {language: 'en' as const, source: 'tts' as const, scenes: storyboard.scenes.map(() => ({start: 0, end: 1, cueTimes: {}, words: []}))};
    const saved: SavedTiming = {timing, narrationSha256: narrationFingerprint(storyboard, 'en'), takeKey: 'take-a', ...(voiceTempo !== undefined ? {voiceTempo} : {}), ...(endingTempo !== undefined ? {endingTempo} : {})};
    fs.writeFileSync(file, JSON.stringify(saved));
  };

  it('is kept only while its ending is played at the tempo it was measured at; a 59-second one has no ending to tell', () => {
    const MEASURED = 'Measured from the recorded voice take of this narration.';
    save(short3, 1.05, 1);
    expect(previewTiming(short3, 'en', file, {takeKey: 'take-a', pace: {pace: 0.987, ending: 0.94}, voiceTempo: 1.05, endingTempo: 1}).reason).toBe(MEASURED);
    expect(previewTiming(short3, 'en', file, {takeKey: 'take-a', pace: 0.987, voiceTempo: 1.05}).reason).toBe(
      'Estimated from the length of the text at the pace of its voice (0.987): the saved timing is of the take with its ending played at a tempo of 1, and its ending is played at 1.05 now (produce it again with --cached, which is free, to preview with its timing).',
    );
    save(short3, 1.05);
    expect(previewTiming(short3, 'en', file, {takeKey: 'take-a', pace: {pace: 0.987, ending: 0.94}, voiceTempo: 1.05, endingTempo: 1}).reason).toMatch(
      /^Estimated from the length of the text at the pace of its voice \(0\.987, 0\.94 in its ending\): the saved timing is of the take with its ending played at a tempo of 1\.05, and its ending is played at 1 now/,
    );
    // A 59-second Short has no ending: an ending tempo set for the voice changes nothing of it.
    save(sample59, 1.05);
    expect(previewTiming(sample59, 'en', file, {takeKey: 'take-a', pace: {pace: 0.987, ending: 0.94}, voiceTempo: 1.05, endingTempo: 1}).reason).toBe(MEASURED);
  });
});

describe('the report of a 3-minute Short whose ending is played at a tempo of its own', () => {
  it('records both tempos, in report.json and timing.json, and a 59-second Short or a voice played at one tempo records none for its ending', async () => {
    const project = scratchProject();
    try {
      project.config.audio.music = 'none';
      project.writeStoryboard(sampleStoryboard());
      fs.mkdirSync(PATHS.shorts3, {recursive: true});
      // Long enough for the budget of the owner's voice for its 13 scenes, which a preview without a voice is held to: the
      // voice as measured on 20 December 2026, 0.98 as recorded, budgeted by how its takes played (21 December).
      const long = structuredClone(short3);
      for (const index of [1, 2, 3, 5, 6, 7, 8, 9, 10]) long.scenes[index]!.narration.en = `${long.scenes[index]!.narration.en.slice(0, -1)}${' and so on'.repeat(2)} too.`;
      fs.writeFileSync(storyboardPath(TOPIC, 'short3'), `${JSON.stringify(long, null, 2)}\n`);
      const owner = channelAt(0.98, 1.05, 1);
      owner.audio.music = 'none';
      project.writeConfig(owner);
      const {stages} = fakeStages();
      // What narrate reports of a take played at 1.05 with its ending at 1.
      const played: typeof stages = {...stages, narrate: async (options) => ({...(await stages.narrate(options)), stats: {...NARRATION_STATS, voiceTempo: 1.05, endingTempo: 1}})};
      const reportOf = async (voice: 'cached' | 'silent', format: 'short3' | 'short59', withStages: typeof stages = played): Promise<ProduceReport> => {
        await produceShort({topicId: TOPIC, language: 'en', config: owner, voice, ...(format === 'short3' ? {format} : {})}, withStages);
        return JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en', voice === 'silent' ? 'preview' : 'final', format === 'short3' ? 'short3' : undefined).report, 'utf8')) as ProduceReport;
      };
      const report = await reportOf('cached', 'short3');
      expect(report).toMatchObject({voiceTempo: 1.05, endingTempo: 1});
      expect(report.narration).toMatchObject({voiceTempo: 1.05, endingTempo: 1});
      const saved = JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en', 'final', 'short3').timing, 'utf8')) as SavedTiming;
      expect(saved).toMatchObject({voiceTempo: 1.05, endingTempo: 1});
      // A preview without a voice says the tempos its estimate assumed: the ending's too, for a 3-minute Short only.
      expect(await reportOf('silent', 'short3', stages)).toMatchObject({voiceTempo: 1.05, endingTempo: 1});
      expect(await reportOf('silent', 'short59', stages)).not.toHaveProperty('endingTempo');
      // A take played at one tempo throughout records none.
      const whole = await reportOf('cached', 'short3', stages);
      expect(whole).not.toHaveProperty('endingTempo');
      expect(JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en', 'final', 'short3').timing, 'utf8'))).not.toHaveProperty('endingTempo');
    } finally {
      project.remove();
    }
  });
});

describe('a take whose scene before its ending ends on a short word after a long pause', () => {
  // "That shared plug is [long pause] MCP." and then, after a pause shorter than the long one, the next scene. The cut
  // goes in the pause between the two scenes, after the last word, so that "MCP." is played at the voice's tempo with
  // the rest of its scene, never in the pause before it, which would put it in the ending.
  const script = buildNarrationScript({topicId: 'short-last-word', scenes: [{id: 'recap', narration: {en: 'That shared plug is [long pause] MCP.'}}, {id: 'next', narration: {en: 'Order forty two came back.'}}]}, 'en');
  const characters = Array.from(script.text);
  const tag = script.text.indexOf('[long pause]');
  const starts: number[] = [];
  const ends: number[] = [];
  const sounds: boolean[] = [];
  let clock = 0.2;
  characters.forEach((char, index) => {
    const inTag = index >= tag && index < tag + '[long pause]'.length;
    const length = inTag ? 0.01 : char === '\n' ? (characters[index - 1] === '\n' ? 0 : 0.35) : 1 / 15;
    starts.push(clock);
    clock += length + (index === tag + '[long pause]'.length ? 1.1 : 0);
    ends.push(clock);
    sounds.push(!inTag && /\S/u.test(char));
  });
  const samples = new Float32Array(Math.round((clock + 0.4) * SAMPLE_RATE));
  sounds.forEach((on, index) => {
    if (!on) return;
    for (let i = Math.round(starts[index]! * SAMPLE_RATE); i < Math.round(ends[index]! * SAMPLE_RATE); i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
  });
  const alignment: Alignment = {characters, starts, ends};

  it('is cut after the last word, in the pause between the scenes', () => {
    const mcp = script.text.indexOf('MCP.');
    const order = script.text.indexOf('Order');
    // The pause before "MCP." is the longer, and starts within 0.6 s of the end of its last letter.
    expect(starts[mcp]! - ends[mcp - 2]!).toBeGreaterThan(starts[order]! - ends[order - 3]!);
    expect(ends[mcp + 2]! - 0.6).toBeLessThan(starts[mcp]!);
    const cut = endingCut(script, alignment, samples, 1)!;
    expect(cut).toBeGreaterThan(ends[mcp + 3]!);
    expect(cut).toBeLessThan(starts[order]!);
    expect(peakAround(samples, cut)).toBeLessThanOrEqual(SPLICE_QUIET_DB);
  });
});
