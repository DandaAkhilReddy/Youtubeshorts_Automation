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
import {SAMPLE_RATE} from '../../src/core/constants';
import {FORMATS} from '../../src/core/format';
import {storyboardSchema, storyboardV2Schema, type Storyboard} from '../../src/core/storyboard';
import {estimateSpeechSeconds, playedPace, recordedPace, videoLengthOf} from '../../src/core/timing';
import {checkStoryboard} from '../../src/core/validate';
import {narrationBudget} from '../../src/llm/budget';
import {configSchema, type Config} from '../../src/pipeline/config';
import {inspectStoryboard, narrationFingerprint, previewTiming, type SavedTiming} from '../../src/pipeline/inspect';
import {outputPaths} from '../../src/pipeline/paths';
import {produceShort, type ProduceReport} from '../../src/pipeline/produce';
import type {Alignment, TtsTake} from '../../src/tts/cache';
import {narrate, narrationTakeKey, type VoiceService} from '../../src/tts/narrate';
import {describePaces} from '../../src/tts/pace';
import {TEMPO_RANGE, describePersonas, narrationPace, narrationTempo, narratorFor, paceOf, topicNarrators, voiceTempoOf} from '../../src/tts/persona';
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
