/**
 * A voice's tempo: how much faster than it was recorded its takes are played (`tempo` in config/channel.json), with
 * its pitch kept. The take, its request and the key it is kept under never change with it; the take is stretched
 * after it is recorded (src/audio/stretch.ts), every time of its alignment is divided by the tempo (src/tts/played.ts),
 * and everything that estimates a narration before it is voiced goes by the pace as heard, the pace times the tempo.
 * A tempo of 1 leaves everything as it was. Takes are generated tones with a made-up alignment, as in long-take.test.ts;
 * the voice service is never called.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {applyTempo, assembleVoice, decodeTake} from '../../src/audio/assemble';
import {readWavMono, writeWav} from '../../src/audio/pcm';
import {stretchedLength} from '../../src/audio/stretch';
import {SAMPLE_RATE} from '../../src/core/constants';
import {FORMATS} from '../../src/core/format';
import {storyboardSchema, storyboardV2Schema, type Storyboard} from '../../src/core/storyboard';
import {estimateSpeechSeconds, playedPace, recordedPace, videoLengthOf} from '../../src/core/timing';
import {checkStoryboard} from '../../src/core/validate';
import {narrationBudget} from '../../src/llm/budget';
import {configSchema, type Config} from '../../src/pipeline/config';
import {inspectStoryboard, narrationFingerprint, previewTiming, type SavedTiming, type VoiceOptions} from '../../src/pipeline/inspect';
import {outputPaths} from '../../src/pipeline/paths';
import {produceShort, type ProduceReport} from '../../src/pipeline/produce';
import type {Alignment, TtsTake} from '../../src/tts/cache';
import {narrate, narrationTakeKey, type VoiceService} from '../../src/tts/narrate';
import {describePaces} from '../../src/tts/pace';
import {TEMPO_RANGE, describePersonas, narrationPace, narrationTempo, narratorFor, paceOf, topicNarrators, voiceTempoOf} from '../../src/tts/persona';
import {playTake, playedAlignment} from '../../src/tts/played';
import {buildNarrationScript, timingFromAlignment} from '../../src/tts/take';
import {NARRATION_STATS, TOPIC, fakeStages, sampleStoryboard, scratchProject, testConfig} from '../pipeline/project';

const hasRubberband = spawnSync('ffmpeg', ['-hide_banner', '-h', 'filter=rubberband']).stdout?.toString().includes('rubberband AVOptions') ?? false;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-tempo-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

const short3 = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
const sample59 = (): Storyboard => storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

/** The channel the tests are written for, its English voice given a pace and, when asked, a tempo. */
function channelAt(pace: number | undefined, tempo: number | undefined): Config {
  const config = testConfig();
  config.voice.voices.en = {...config.voice.voices.en, ...(pace !== undefined ? {pace} : {}), ...(tempo !== undefined ? {tempo} : {})};
  return configSchema.parse(config);
}

/** What config/channel.json says about a voice section, as `path: message` lines. */
function problems(voice: Record<string, unknown>): string[] {
  const config = testConfig();
  const result = configSchema.safeParse({...config, voice: {...config.voice, ...voice}});
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

describe('a tempo in config/channel.json', () => {
  const voices = testConfig().voice.voices;

  it('is a factor from 0.8 to 1.25 on a voice of voice.voices, and 1 when it is left out', () => {
    expect(TEMPO_RANGE).toEqual({min: 0.8, max: 1.25});
    for (const tempo of [0.8, 1, 1.1, 1.25]) expect(problems({voices: {...voices, en: {...voices.en, tempo}}}), `tempo ${tempo}`).toEqual([]);
    for (const tempo of [0.79, 1.26, 2, 0]) expect(problems({voices: {...voices, en: {...voices.en, tempo}}}), `tempo ${tempo}`).toEqual([expect.stringMatching(/^voice\.voices\.en\.tempo:/)]);
    expect(narratorFor(testConfig(), 'default', 'en')).toMatchObject({pace: 1, recordedPace: 1, tempo: 1});
  });

  it("is allowed on a persona's voice, with an id or without, which follows the default voice's when it has none", () => {
    const personas = (en: Record<string, unknown>) => [{id: 'roast', name: 'R', tone: 'roast', voices: {en, hi: {}}}];
    expect(problems({personas: personas({tempo: 1.05})})).toEqual([]);
    expect(problems({personas: personas({id: 'v-roast', name: 'Gravel', tempo: 1.2})})).toEqual([]);
    expect(problems({personas: personas({tempo: 1.3})})).toEqual([expect.stringMatching(/^voice\.personas\.0\.voices\.en\.tempo:/)]);
    const config = configSchema.parse({
      ...testConfig(),
      voice: {
        ...testConfig().voice,
        voices: {...voices, en: {...voices.en, pace: 0.9, tempo: 1.1}},
        personas: [{id: 'roast', name: 'R', tone: 'roast', voices: {en: {}, hi: {tempo: 1.2}, te: {id: 'v-roast-te', name: 'Teja'}}}],
      },
    });
    // Without an id: the default voice, at its pace and its tempo, or at a tempo of its own.
    expect(narratorFor(config, 'roast', 'en')).toMatchObject({voice: {id: voices.en.id}, recordedPace: 0.9, tempo: 1.1, pace: 0.99});
    expect(narratorFor(config, 'roast', 'hi')).toMatchObject({voice: {id: voices.hi.id}, recordedPace: 1, tempo: 1.2, pace: 1.2});
    // With an id of its own and no tempo: played as recorded.
    expect(narratorFor(config, 'roast', 'te')).toMatchObject({voice: {id: 'v-roast-te'}, tempo: 1, pace: 1});
  });

  it('makes the pace a voice is heard at its pace times its tempo, to six decimals: 0.99 for 0.9 at 1.1', () => {
    expect(0.9 * 1.1).not.toBe(0.99);
    expect(playedPace(0.9, 1.1)).toBe(0.99);
    expect(recordedPace(0.99, 1.1)).toBe(0.9);
    // A voice played as recorded keeps its pace exactly, whatever it is.
    for (const pace of [0.9, 0.94, 1, 1.1, 0.1 + 0.2]) expect(playedPace(pace, 1)).toBe(pace);
    const config = channelAt(0.9, 1.1);
    expect(narratorFor(config, 'default', 'en')).toMatchObject({pace: 0.99, recordedPace: 0.9, tempo: 1.1});
    expect(narrationPace(config, {}, 'en')).toBe(0.99);
    expect(narrationTempo(config, {}, 'en')).toBe(1.1);
    expect(paceOf(config)({}, 'en')).toBe(0.99);
    expect(voiceTempoOf(config)({}, 'en')).toBe(1.1);
    // Hindi and Telugu, which have none, are played as recorded.
    expect(narrationTempo(config, {}, 'hi')).toBe(1);
    expect(narrationTempo(config, {}, 'te')).toBe(1);
    // A persona the config cannot voice counts as 1, as for its pace.
    expect(narrationTempo(config, {persona: {en: 'ghost'}}, 'en')).toBe(1);
  });

  it('is said where an author looks: yts personas, the narrators of a topic, yts pace and the writer\'s budget', () => {
    const config = channelAt(0.9, 1.1);
    expect(describePersonas(config)).toContain(`  en  ${config.voice.voices.en.name} (${config.voice.voices.en.id})  pace 0.9, tempo 1.1, so heard at 0.99`);
    const {narrators} = topicNarrators(config, null, {topicId: 'caching', day: '2026-12-15', episode: 2}, ['en', 'hi']);
    expect(narrators.en).toMatchObject({persona: 'default', pace: 0.99, tempo: 1.1});
    expect(narrators.hi).toMatchObject({persona: 'default', pace: 1, tempo: 1});
    // The pace yts pace measures is the pace as recorded: what to write, whatever the tempo.
    const lines = describePaces(
      [{voiceId: config.voice.voices.en.id, language: 'en', modelId: config.voice.model, settings: {stability: config.voice.stability, similarityBoost: config.voice.similarityBoost}, takes: 1, characters: 2300, seconds: 162, charsPerSecond: 14.2, pace: 0.9}],
      config,
      '.cache/tts',
    );
    expect(lines.join('\n')).toMatch(/pace 0\.90\n {4}used in config\/channel\.json as voice\.voices\.en "Mark" \(pace 0\.9, played at tempo 1\.1, so heard at 0\.99\)/);
    expect(lines.join('\n')).toContain('Every take is recorded at speed 1, so this is the pace as recorded');
    // The writer is given the budget of the voice as heard.
    expect(narrationBudget('en', 5, narratorFor(config, 'default', 'en').pace)).toEqual(narrationBudget('en', 5, 0.99));
  });
});

describe('the estimates of a narration, at the pace as heard', () => {
  it('fit a narration a slow voice could not say in 59 seconds once that voice is played faster', () => {
    const board = sample59();
    const slow = channelAt(0.8, undefined);
    const faster = channelAt(0.8, 1.25);
    expect(estimateSpeechSeconds(board, 'en', paceOf(faster)(board, 'en'))).toBe(estimateSpeechSeconds(board, 'en', 1));
    const at = (config: Config) => checkStoryboard(board, {pace: paceOf(config)}).filter((issue) => issue.path === 'narration.en');
    expect(at(slow)).toEqual([expect.objectContaining({level: 'error', message: expect.stringMatching(/at the pace of its voice \(0\.8 times the English rate\); at most \d+s fits/)})]);
    expect(at(faster)).toEqual([]);
  });
});

describe('the saved timing of a preview', () => {
  const storyboard = sample59();
  const file = path.join(tmp, 'timing.json');
  /** A timing measured from the take of this very narration, played at `voiceTempo`: only the tempo is in question. */
  const save = (voiceTempo?: number): void => {
    const timing = {language: 'en' as const, source: 'tts' as const, scenes: storyboard.scenes.map(() => ({start: 0, end: 1, cueTimes: {}, words: []}))};
    const saved: SavedTiming = {timing, narrationSha256: narrationFingerprint(storyboard, 'en'), takeKey: 'take-a', ...(voiceTempo !== undefined ? {voiceTempo} : {})};
    fs.writeFileSync(file, JSON.stringify(saved));
  };

  it('is kept only while the voice is played at the tempo it was measured at', () => {
    save(1.1);
    expect(previewTiming(storyboard, 'en', file, {takeKey: 'take-a', pace: 0.99, voiceTempo: 1.1}).reason).toBe('Measured from the recorded voice take of this narration.');
    expect(previewTiming(storyboard, 'en', file, {takeKey: 'take-a', pace: 0.9, voiceTempo: 1}).reason).toMatch(/played at a tempo of 1\.1, and its voice is played at 1 now \(produce it again with --cached/);
    save();
    expect(previewTiming(storyboard, 'en', file, {takeKey: 'take-a', pace: 1}).reason).toBe('Measured from the recorded voice take of this narration.');
    expect(previewTiming(storyboard, 'en', file, {takeKey: 'take-a', pace: 0.99, voiceTempo: 1.1}).reason).toMatch(/played at a tempo of 1, and its voice is played at 1\.1 now/);
  });
});

describe.skipIf(!hasRubberband)('a take played at its voice\'s tempo', () => {
  const script = buildNarrationScript(short3, 'en');
  const characters = Array.from(script.text);

  /** A take that says the script at 15.5 characters a second (the owner's voice as recorded, 0.98 of the English rate as measured on 20 December 2026), pausing between scenes: a tone while it speaks. */
  const take = ((): TtsTake => {
    const starts: number[] = [];
    const ends: number[] = [];
    let clock = 0.15;
    characters.forEach((char, index) => {
      const length = char === '\n' ? (characters[index - 1] === '\n' ? 0 : 0.45) : 1 / 15.5;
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
  const narrated = (config: Config, name: string, tempoCacheDir = path.join(tmp, 'tempo-cache')) =>
    narrate({storyboard: short3, language: 'en', config, outputFile: path.join(tmp, name, 'voice.wav'), cacheDir: path.join(tmp, 'never-recorded'), tempoCacheDir, cachedOnly: true, service});

  it('has its alignment divided by the tempo, every start and end of it, and its audio exactly its length divided by the tempo', async () => {
    const played = playedAlignment(take.alignment, 1.1);
    expect(played.characters).toBe(take.alignment.characters);
    take.alignment.starts.forEach((start, index) => expect(played.starts[index]).toBe(start / 1.1));
    take.alignment.ends.forEach((end, index) => expect(played.ends[index]).toBe(end / 1.1));
    expect(playedAlignment(take.alignment, 1)).toBe(take.alignment);

    const recorded = await decodeTake(take.audioFile);
    const result = await playTake(take, 1.1, path.join(tmp, 'tempo-cache'));
    expect(result.samples.length).toBe(stretchedLength(recorded.length, 1.1));
    expect(Math.abs(result.samples.length - recorded.length / 1.1)).toBeLessThanOrEqual(1);
    expect(result.alignment.starts).toEqual(played.starts);
  }, 120_000);

  it('is the same voice and timing as before there were tempos at a tempo of 1, said or not, and stretches nothing', async () => {
    // Narration as it was made before there were tempos, step by step: the take decoded, its own alignment, the timeline,
    // the timeline's fit and the track.
    const recorded = await decodeTake(take.audioFile);
    const fitted = timingFromAlignment(script, take.alignment, recorded.length / SAMPLE_RATE, recorded, FORMATS.short3);
    const before = path.join(tmp, 'before', 'voice.wav');
    writeWav(before, [assembleVoice(await applyTempo(recorded, fitted.timeline.tempo), fitted.timeline, videoLengthOf(fitted.timing, FORMATS.short3).samples)]);

    const untouched = path.join(tmp, 'untouched-cache');
    for (const [name, config] of [['unsaid', channelAt(0.9, undefined)], ['said', channelAt(0.9, 1)]] as const) {
      const result = await narrated(config, name, untouched);
      expect(fs.readFileSync(result.voiceFile).equals(fs.readFileSync(before)), name).toBe(true);
      expect(JSON.stringify(result.timing), name).toBe(JSON.stringify(fitted.timing));
      expect(result.stats, name).not.toHaveProperty('voiceTempo');
      expect(result.stats.rawSpeechSeconds, name).toBe(fitted.rawSpeechSeconds);
    }
    expect(fs.existsSync(untouched)).toBe(false);
  }, 120_000);

  it("is timed at its tempo: every cue and word a tenth sooner, as one exact scaling of the take's own times", async () => {
    const asRecorded = await narrated(channelAt(0.9, undefined), 'recorded');
    const faster = await narrated(channelAt(0.9, 1.1), 'faster');
    expect(faster.stats.voiceTempo).toBe(1.1);
    // The request, and so the take and its key, are the same at any tempo: nothing is recorded again.
    expect(narrationTakeKey(short3, 'en', channelAt(0.9, 1.1))).toBe(narrationTakeKey(short3, 'en', channelAt(0.9, undefined)));

    // A 3-minute Short lays its take out as it is spoken, after the lead-in, from where its first cut falls. So each time
    // at 1.1, less the lead-in, is the same time at 1 less the lead-in divided by 1.1, and one shift for the whole take:
    // how far the first cut, found in the stretched audio, is from the first cut of the take divided by 1.1. The cut keeps
    // 0.05 s before the first word at any tempo, and falls on a 5 ms step: the shift is under half a frame, and the voice
    // track is laid by the same plan, so the picture and the sound move by it together.
    const lead = FORMATS.short3.leadInSeconds;
    const shifts: number[] = [];
    asRecorded.timing.scenes.forEach((scene, index) => {
      const other = faster.timing.scenes[index]!;
      scene.words.forEach((word, at) => shifts.push(other.words[at]!.start - lead - (word.start - lead) / 1.1));
      for (const [id, time] of Object.entries(scene.cueTimes)) shifts.push(other.cueTimes[id]! - lead - (time - lead) / 1.1);
    });
    expect(shifts.length).toBeGreaterThan(400);
    expect(Math.max(...shifts) - Math.min(...shifts)).toBeLessThan(1e-9);
    expect(Math.abs(shifts[0]!)).toBeLessThan(1 / 60);

    // The voice track is the video's length to the sample, a tenth shorter, and sounds where each scene is said.
    const voice = readWavMono(faster.voiceFile)!;
    const length = videoLengthOf(faster.timing, FORMATS.short3);
    expect(voice).toHaveLength(length.samples);
    expect(faster.stats.rawSpeechSeconds).toBeCloseTo(asRecorded.stats.rawSpeechSeconds / 1.1, 6);
    expect(faster.timing.scenes.at(-1)!.end - lead).toBeCloseTo((asRecorded.timing.scenes.at(-1)!.end - lead) / 1.1, 1);
    for (const scene of faster.timing.scenes) {
      const middle = Math.round(((scene.start + scene.end) / 2) * SAMPLE_RATE);
      let peak = 0;
      for (let i = middle - 2400; i < middle + 2400; i++) peak = Math.max(peak, Math.abs(voice[i]!));
      expect(peak).toBeGreaterThan(0.1);
    }
    // Made again, from the stretch kept in .cache/tempo, it is the same track.
    const again = await narrated(channelAt(0.9, 1.1), 'again');
    expect(fs.readFileSync(again.voiceFile).equals(fs.readFileSync(faster.voiceFile))).toBe(true);
    expect(JSON.stringify(again.timing)).toBe(JSON.stringify(faster.timing));
  }, 180_000);
});

describe('the report of a video', () => {
  it('records the tempo its voice was played at as voiceTempo, apart from the timeline\'s fit, and nothing for a voice played as recorded', async () => {
    const project = scratchProject();
    try {
      project.writeStoryboard(sampleStoryboard());
      const faster = channelAt(0.9, 1.1);
      project.writeConfig(faster);
      const {stages} = fakeStages();
      // What narrate reports of a take played at 1.1, and of one played as recorded.
      const played: typeof stages = {...stages, narrate: async (options) => ({...(await stages.narrate(options)), stats: {...NARRATION_STATS, voiceTempo: 1.1}})};
      const reportOf = async (voice: 'cached' | 'silent', withStages: typeof stages, config: Config = faster): Promise<ProduceReport> => {
        await produceShort({topicId: TOPIC, language: 'en', config, voice}, withStages);
        return JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en', voice === 'silent' ? 'preview' : 'final').report, 'utf8')) as ProduceReport;
      };
      const report = await reportOf('cached', played);
      expect(report.voiceTempo).toBe(1.1);
      // Named as the take's own record names it, never `tempo`, which beside it is the timeline's fit.
      expect(report).not.toHaveProperty('tempo');
      expect(report.narration).toMatchObject({voiceTempo: 1.1, tempo: NARRATION_STATS.tempo});
      // So is the saved timing, which a preview reuses only at the tempo it names.
      const saved = JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en', 'final').timing, 'utf8')) as SavedTiming & Record<string, unknown>;
      expect(saved.voiceTempo).toBe(1.1);
      expect(saved).not.toHaveProperty('tempo');
      expect(await reportOf('cached', stages)).not.toHaveProperty('voiceTempo');
      expect(JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en', 'final').timing, 'utf8'))).not.toHaveProperty('voiceTempo');
      // A preview without a voice says the tempo its estimate assumed.
      expect((await reportOf('silent', stages)).voiceTempo).toBe(1.1);
      const asRecorded = channelAt(0.9, undefined);
      project.writeConfig(asRecorded);
      expect(await reportOf('silent', stages, asRecorded)).not.toHaveProperty('voiceTempo');
    } finally {
      project.remove();
    }
  });
});

describe('the checks of a 3-minute narration, at the tempo of its voice', () => {
  it("are the channel's when nobody names a pace: inspect reads the tempo with the pace from config/channel.json", () => {
    const project = scratchProject();
    try {
      // The owner's voice as measured on 20 December 2026 (0.98), played at 1.1.
      project.writeConfig(channelAt(0.98, 1.1));
      const inspection = inspectStoryboard(short3, ['en'], {format: 'short3', voiced: () => false});
      // Held to the budget of a voice played at 1.1, its ending too.
      expect(inspection.issues.filter((issue) => issue.path === 'narration.en').map((issue) => issue.message)).toEqual([
        'English narration is 2523 spoken characters; a 3-minute Short of 13 scenes takes 2675 to 2825 from a voice played at a tempo of 1.1. Add about 152.',
      ]);
      // A caller names the voice whole, its pace with its tempo, and is taken at its word: the voice as recorded, or played faster.
      const named = (voice: VoiceOptions) => inspectStoryboard(short3, ['en'], {format: 'short3', voiced: () => false, ...voice}).issues.filter((issue) => issue.path === 'narration.en');
      expect(named({pace: () => 0.98, voiceTempo: () => 1})).toEqual([]);
      expect(named({pace: () => playedPace(0.98, 1.1), voiceTempo: () => 1.1}).map((issue) => issue.message)).toEqual([inspection.issues.find((issue) => issue.path === 'narration.en')!.message]);
      // Never one without the other, which would hold a voice played at 1.1 to the budget of one played as recorded: the
      // compiler refuses both (npm run typecheck), so these are never run.
      const halves = (): unknown => [
        // @ts-expect-error A pace without its tempo.
        inspectStoryboard(short3, ['en'], {format: 'short3', pace: () => 0.99}),
        // @ts-expect-error A tempo without its pace.
        inspectStoryboard(short3, ['en'], {format: 'short3', voiceTempo: () => 1.1}),
      ];
      void halves;
    } finally {
      project.remove();
    }
  });
});
