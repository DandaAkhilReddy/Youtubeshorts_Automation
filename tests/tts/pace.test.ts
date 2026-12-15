/**
 * A voice's own pace: measured for free from the takes in the cache, and used
 * wherever a narration is budgeted or estimated before it is voiced, never
 * against one already voiced, whose take says whether it fits. Takes are files
 * written by the test; the voice service is never called.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, afterEach, beforeEach, describe, expect, it} from 'vitest';
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../../src/core/languages';
import {codePointLength, parseNarration} from '../../src/core/narration';
import {storyboardSchema, type Storyboard} from '../../src/core/storyboard';
import {ESTIMATED_PAUSE_S, estimateSpeechSeconds, estimateTiming} from '../../src/core/timing';
import {checkStoryboard} from '../../src/core/validate';
import {narrationBudget} from '../../src/llm/budget';
import {reviewStoryboard} from '../../src/llm/review';
import {configSchema, type Config} from '../../src/pipeline/config';
import {publishShort} from '../../src/pipeline/daily';
import {inspectStoryboard, storyboardStatus} from '../../src/pipeline/inspect';
import {PATHS} from '../../src/pipeline/paths';
import {produceShort} from '../../src/pipeline/produce';
import {saveLedger} from '../../src/pipeline/topics';
import type {TtsRequest} from '../../src/tts/elevenlabs';
import {describePaces, measurePaces, takeSpeech} from '../../src/tts/pace';
import {narrationPace, narratorFor, paceOf, voiceTempoOf} from '../../src/tts/persona';
import {buildNarrationScript} from '../../src/tts/take';
import {lintStoryboard} from '../../src/video/lint';
import {TOPIC, fakeStages, sampleStoryboard, scratchProject, takeFolderName, testConfig, type ScratchProject} from '../pipeline/project';
import {fakeYoutube} from '../youtube/fake';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-pace-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

const sample = (): Storyboard => storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

/** The channel the tests are written for, with a voice section of the test's own: fixed voices, no personas, no rotation. */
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
const withVoice = (voice: Record<string, unknown>): Config => configSchema.parse({...base, voice: {...base.voice, ...voice}});

/**
 * Leave a take in the cache as a paid run would have: its request and an alignment in which every character of the
 * narration takes the time a voice at `pace` gives it, and each scene break `pause` seconds.
 */
function recordTake(cacheDir: string, storyboard: Storyboard, language: Language, voiceId: string, pace: number, pause = ESTIMATED_PAUSE_S, settings: Partial<TtsRequest> = {}): string {
  const script = buildNarrationScript(storyboard, language);
  const perChar = 1 / (LANGUAGE_INFO[language].charsPerSecond * pace);
  const characters = Array.from(script.text);
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0.2;
  let index = 0;
  for (const scene of script.scenes) {
    for (; index < scene.start; index++) {
      // The scene break: its two characters share the pause.
      starts.push(at);
      at += pause / 2;
      ends.push(at);
    }
    for (; index < scene.end; index++) {
      starts.push(at);
      at += perChar;
      ends.push(at);
    }
  }
  const request: TtsRequest = {text: script.text, voiceId, modelId: base.voice.model, language, stability: 0.5, similarityBoost: 0.75, seed: 59, ...settings};
  const folder = fs.mkdtempSync(path.join(cacheDir, 'take-'));
  fs.writeFileSync(path.join(folder, 'take.mp3'), 'audio');
  fs.writeFileSync(path.join(folder, 'alignment.json'), JSON.stringify({characters, starts, ends}));
  fs.writeFileSync(path.join(folder, 'request.json'), JSON.stringify(request));
  return folder;
}

/** Every file under a folder with its size and time, to show that a measurement changes nothing. */
const listing = (dir: string): string[] =>
  fs.readdirSync(dir, {recursive: true, withFileTypes: true}).map((entry) => {
    const full = path.join(entry.parentPath, entry.name);
    const stat = fs.statSync(full);
    return `${path.relative(dir, full)} ${stat.size} ${stat.mtimeMs}`;
  });

describe('measuring a voice from its takes', () => {
  it('counts the spoken characters and the seconds of speech the way the validator estimates them', () => {
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'speech-'));
    const folder = recordTake(cacheDir, sample(), 'en', 'voice-a', 1);
    const request = JSON.parse(fs.readFileSync(path.join(folder, 'request.json'), 'utf8')) as TtsRequest;
    const speech = takeSpeech(request.text, JSON.parse(fs.readFileSync(path.join(folder, 'alignment.json'), 'utf8')))!;
    const spoken = sample().scenes.reduce((sum, scene) => sum + codePointLength(parseNarration(scene.narration.en).text), 0);
    expect(speech.characters).toBe(spoken);
    expect(speech.scenes).toBe(sample().scenes.length);
    // The estimate of this narration at the language's own rate is the length of a take spoken at that rate, less the
    // closing full stop, which is not speech.
    expect(Math.abs(speech.seconds - estimateSpeechSeconds(sample(), 'en'))).toBeLessThan(0.1);
  });

  it('gives each voice its pace against the language, by model and settings, and reads only', () => {
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'paces-'));
    recordTake(cacheDir, sample(), 'en', 'voice-even', 1);
    recordTake(cacheDir, sample(), 'en', 'voice-slow', 0.9);
    // A second take of the same voice counts with the first; one with other settings is measured apart.
    recordTake(cacheDir, sample(), 'hi', 'voice-slow', 0.9);
    recordTake(cacheDir, sample(), 'en', 'voice-slow', 0.9, ESTIMATED_PAUSE_S, {stability: 0.35});
    // Longer pauses between scenes than the estimate allows make a voice slower too.
    recordTake(cacheDir, sample(), 'te', 'voice-pauses', 1, ESTIMATED_PAUSE_S + 1);
    // Not takes this pipeline recorded: left out.
    fs.mkdirSync(path.join(cacheDir, 'empty'));
    const broken = recordTake(cacheDir, sample(), 'en', 'voice-broken', 1);
    fs.writeFileSync(path.join(broken, 'alignment.json'), JSON.stringify({characters: ['a'], starts: [], ends: []}));
    fs.writeFileSync(path.join(cacheDir, 'stray.txt'), 'x');

    const before = listing(cacheDir);
    const measured = measurePaces(cacheDir);
    expect(listing(cacheDir)).toEqual(before);

    const pace = (voiceId: string, language: Language, stability = 0.5): number | undefined =>
      measured.find((found) => found.voiceId === voiceId && found.language === language && found.settings.stability === stability)?.pace;
    expect(measured).toHaveLength(5);
    expect(pace('voice-even', 'en')).toBeCloseTo(1, 2);
    expect(pace('voice-slow', 'en')).toBeCloseTo(0.9, 2);
    expect(pace('voice-slow', 'en', 0.35)).toBeCloseTo(0.9, 2);
    expect(pace('voice-slow', 'hi')).toBeCloseTo(0.9, 2);
    expect(pace('voice-pauses', 'te')).toBeLessThan(0.95);
    expect(measured.find((found) => found.voiceId === 'voice-broken')).toBeUndefined();
    // English first, the slowest first within a language.
    expect(measured.map((found) => found.language)).toEqual(['en', 'en', 'en', 'hi', 'te']);
    expect(measured[0]!.pace).toBeLessThan(measured[2]!.pace);
    expect(measurePaces(path.join(tmp, 'no-such-cache'))).toEqual([]);
  });

  it('says in words where each voice is used and what to write, for yts pace', () => {
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'words-'));
    recordTake(cacheDir, sample(), 'en', 'voice-default-en', 0.9);
    recordTake(cacheDir, sample(), 'en', 'voice-roast-en', 1.1);
    recordTake(cacheDir, sample(), 'en', 'voice-unused', 1);
    const config = withVoice({personas: [{id: 'roast', name: 'The Roaster', tone: 'roast', voices: {en: {id: 'voice-roast-en', name: 'Gravel', pace: 1.1}, hi: {}}}]});
    const lines = describePaces(measurePaces(cacheDir), config, '.cache/tts');
    expect(lines[0]).toMatch(/^Paces measured from the takes in \.cache\/tts \(free: read from disk, nothing is sent or written\)\.$/);
    const said = lines.join('\n');
    expect(said).toMatch(/en {2}voice-default-en {2}eleven_v4, stability 0\.5, similarityBoost 0\.75: 1 take, \d+ characters in [\d.]+ s of speech, 14\.2 a second against the English rate of 15\.8: pace 0\.90\n {4}used in config\/channel\.json as voice\.voices\.en "Mark" \(no pace set, so 1\)/);
    expect(said).toMatch(/voice-roast-en .*pace 1\.10\n {4}used in config\/channel\.json as persona "roast", voices\.en \(pace 1\.1\)/);
    expect(said).toMatch(/voice-unused .*pace 1\.00\n {4}not used in config\/channel\.json/);
    expect(said).toContain('"pace": 0.95');
    expect(describePaces([], config, '.cache/tts')).toEqual([expect.stringMatching(/^No recorded takes in \.cache\/tts to measure/)]);
  });
});

describe('the takes of a persona that speaks with the default voice at settings of its own', () => {
  // The roast follows the default English voice with a stability of its own, which makes it speak slower: its takes
  // are measured apart from the default narrator's, and are its own, not the default voice's.
  const roast = (en: Record<string, unknown>): Config =>
    withVoice({personas: [{id: 'roast', name: 'The Roaster', tone: 'roast', voices: {en}}, {id: 'plain', name: 'Plain', tone: 'teacher', voices: {en: {}}}]});
  const measured = (): ReturnType<typeof measurePaces> => {
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'persona-settings-'));
    recordTake(cacheDir, sample(), 'en', 'voice-default-en', 1.01);
    recordTake(cacheDir, sample(), 'en', 'voice-default-en', 0.91, ESTIMATED_PAUSE_S, {stability: 0.35});
    // Recorded before the shared stability changed: no narration is recorded that way any more.
    recordTake(cacheDir, sample(), 'en', 'voice-default-en', 0.97, ESTIMATED_PAUSE_S, {stability: 0.6});
    return measurePaces(cacheDir);
  };
  const block = (lines: string[], stability: number): string => {
    const at = lines.findIndex((line) => line.startsWith('en  voice-default-en ') && line.includes(`stability ${stability},`));
    return `${lines[at]}\n${lines[at + 1]}`;
  };

  it('are said to be the persona\'s, and the default narrator\'s takes the default voice\'s, by yts pace', () => {
    const lines = describePaces(measured(), roast({stability: 0.35}), '.cache/tts');
    expect(block(lines, 0.5)).toMatch(/pace 1\.01\n {4}used in config\/channel\.json as voice\.voices\.en "Mark" \(no pace set, so 1\); persona "plain", voices\.en, which follows voice\.voices\.en$/);
    expect(block(lines, 0.35)).toMatch(/pace 0\.91\n {4}used in config\/channel\.json as persona "roast", voices\.en, the default voice with settings of its own \(no pace of its own, so voice\.voices\.en's 1\)$/);
    expect(block(lines, 0.6)).toMatch(/pace 0\.97\n {4}not used in config\/channel\.json with this model and these settings: the takes are from before they changed$/);
    expect(lines.join('\n')).toContain("A persona's voice without an id takes a pace of its own when it has settings of its own");
  });

  it('can carry that pace and still follow the default voice, while one with the default settings has the default pace', () => {
    const config = roast({stability: 0.35, pace: 0.91});
    expect(narratorFor(config, 'roast', 'en')).toMatchObject({voice: {id: 'voice-default-en'}, pace: 0.91, settings: {stability: 0.35}});
    expect(narratorFor(config, 'plain', 'en').pace).toBe(1);
    expect(narratorFor(config, 'default', 'en').pace).toBe(1);
    expect(block(describePaces(measured(), config, '.cache/tts'), 0.35)).toMatch(/used in config\/channel\.json as persona "roast", voices\.en, the default voice with settings of its own \(pace 0\.91\)$/);
    // Settings that only repeat the shared ones record the default voice's own takes: its pace is set on it.
    const repeated = configSchema.safeParse({...base, voice: {...base.voice, personas: [{id: 'roast', name: 'R', tone: 'roast', voices: {en: {stability: 0.5, pace: 0.91}}}]}});
    expect(repeated.success ? [] : repeated.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)).toEqual([
      expect.stringMatching(/^voice\.personas\.0\.voices\.en\.pace: its settings are the shared ones under voice, so this is voice\.voices\.en as it is/),
    ]);
  });
});

describe('a voice with a pace of its own', () => {
  const slowEnglish = (): Config => withVoice({voices: {...base.voice.voices, en: {id: 'voice-default-en', name: 'Mark', pace: 0.8}}});

  it('is the pace of every narrator that speaks with it, default or persona, and 1 for a voice without one', () => {
    const config = withVoice({
      voices: {...base.voice.voices, en: {id: 'voice-default-en', name: 'Mark', pace: 0.8}},
      personas: [{id: 'roast', name: 'The Roaster', tone: 'roast', voices: {en: {}, hi: {id: 'voice-roast-hi', name: 'Tez', pace: 1.1}, te: {id: 'voice-roast-te', name: 'Teja'}}}],
    });
    expect(narratorFor(config, 'default', 'en').pace).toBe(0.8);
    // Without an id of its own, a persona's voice is the default one, at the default one's pace.
    expect(narratorFor(config, 'roast', 'en').pace).toBe(0.8);
    expect(narratorFor(config, 'roast', 'hi').pace).toBe(1.1);
    expect(narratorFor(config, 'roast', 'te').pace).toBe(1);
    expect(narrationPace(config, {persona: {hi: 'roast'}}, 'hi')).toBe(1.1);
    expect(narrationPace(config, {}, 'hi')).toBe(1);
    // A persona the config cannot voice is an error of its own; its narration is estimated at the language's rate.
    expect(narrationPace(config, {persona: {en: 'ghost'}}, 'en')).toBe(1);
    expect(paceOf(config)({persona: {en: 'roast'}}, 'en')).toBe(0.8);
  });

  it('is a sane factor, and only on a voice of its own: one without an id follows the default voice', () => {
    const messages = (voice: Record<string, unknown>): string[] => {
      const result = configSchema.safeParse({...base, voice: {...base.voice, ...voice}});
      return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    };
    expect(messages({voices: {...base.voice.voices, en: {id: 'v', name: 'V', pace: 9.5}}})).toEqual([expect.stringMatching(/^voice\.voices\.en\.pace:/)]);
    expect(messages({voices: {...base.voice.voices, en: {id: 'v', name: 'V', pace: 0.1}}})).toEqual([expect.stringMatching(/^voice\.voices\.en\.pace:/)]);
    expect(messages({personas: [{id: 'roast', name: 'R', tone: 'roast', voices: {en: {pace: 0.9}}}]})).toEqual([
      expect.stringMatching(/^voice\.personas\.0\.voices\.en\.pace: leave out the pace too, or give the voice an id/),
    ]);
  });

  it("budgets the writer, and estimates the validator's 59 seconds, at that pace", () => {
    expect(narrationBudget('en', 5, 0.8).target).toBeLessThan(narrationBudget('en', 5).target * 0.81);
    expect(narrationBudget('en', 5, 1)).toEqual(narrationBudget('en', 5));
    const board = sample();
    expect(estimateSpeechSeconds(board, 'en', 0.8)).toBeGreaterThan(estimateSpeechSeconds(board, 'en') * 1.2);
    // The committed sample fits at the language's rate. Read by a voice a fifth slower, the same words run long.
    const length = (issues: ReturnType<typeof checkStoryboard>) => issues.filter((issue) => issue.path === 'narration.en');
    expect(length(checkStoryboard(board))).toEqual([]);
    const slow = length(checkStoryboard(board, {pace: () => 0.8}));
    expect(slow).toEqual([expect.objectContaining({level: 'error', message: expect.stringMatching(/^English narration is estimated at \d+s at the pace of its voice \(0\.8 times the English rate\); at most \d+s fits/)})]);
  });

  it('is what inspectStoryboard, the layout checks and a preview estimate with, for the narrator the storyboard names', () => {
    const board = sample();
    const project = slowEnglish();
    // In a scratch project, so that neither the pace the owner gives a voice nor the videos the owner has posted
    // (whose narrations count as voiced) change anything in this test.
    const scratch = scratchProject();
    try {
      // A caller can name the voice of a config of its own: its pace, with its tempo.
      expect(inspectStoryboard(board, ['en'], {pace: paceOf(project), voiceTempo: voiceTempoOf(project)}).ok).toBe(false);
      // Without one, the channel's pace is read from config/channel.json, as the stage is. A voice at its language's
      // rate, then a slow one.
      expect(inspectStoryboard(board, ['en']).ok).toBe(true);
      expect(reviewStoryboard(board, {languages: ['en']}).findings.filter((finding) => finding.path === 'narration.en')).toEqual([]);
      scratch.writeConfig(project);
      expect(inspectStoryboard(board, ['en']).ok).toBe(false);
    } finally {
      scratch.remove();
    }
    const slow = estimateTiming(board, 'en', 0.8);
    const even = estimateTiming(board, 'en');
    expect(slow.scenes.at(-1)!.end).toBeGreaterThan(even.scenes.at(-1)!.end);
    // The layout checks play the scenes at the times this pace gives: the same storyboard, other moments.
    expect(() => lintStoryboard(board, {pace: () => 0.8})).not.toThrow();
    // And the writer's review sends the same words back as too long for that voice.
    const review = reviewStoryboard(board, {languages: ['en'], pace: () => 0.8});
    expect(review.findings).toContainEqual(expect.objectContaining({severity: 'error', path: 'narration.en', message: expect.stringContaining('at the pace of its voice (0.8 times the English rate)')}));
  });
});

describe('a pace written after a narration was voiced', () => {
  // The owner measures a voice with `yts pace` once its first videos are out, and writes what it says on the voice.
  // The sample's Telugu narration, which fits at the Telugu rate, is estimated at over a minute read a fifth slower.
  const ENV = {YT_CLIENT_ID: 'client-id', YT_CLIENT_SECRET: 'client-secret', YT_REFRESH_TOKEN_TE: 'refresh-token'};
  let project: ScratchProject;
  beforeEach(() => {
    project = scratchProject();
    project.config.audio.music = 'none';
    project.writeConfig(project.config);
    project.writeStoryboard(sampleStoryboard());
  });
  afterEach(() => project.remove());

  const slowTelugu = (): void => {
    project.config.voice.voices.te = {...project.config.voice.voices.te, pace: 0.8};
    project.writeConfig(project.config);
  };
  const produce = (voice: 'tts' | 'cached' | 'silent') => produceShort({topicId: TOPIC, language: 'te', config: project.config, voice}, fakeStages().stages);
  const telugu = (issues: readonly {path: string}[]) => issues.filter((issue) => issue.path === 'narration.te');

  it('still refuses a narration about to be voiced that it makes too long, before anything is recorded', async () => {
    slowTelugu();
    const {stages, calls} = fakeStages();
    await expect(produceShort({topicId: TOPIC, language: 'te', config: project.config, voice: 'tts'}, stages)).rejects.toThrow(
      /Telugu narration is estimated at \d+s at the pace of its voice \(0\.8 times the Telugu rate\); at most \d+s fits\. Cut about/,
    );
    expect(calls).toEqual([]);
    expect(inspectStoryboard(sampleStoryboard(), LANGUAGES).ok).toBe(false);
  });

  it('lets the video made from it be uploaded and made again from its take', async () => {
    await produce('cached');
    slowTelugu();
    const youtube = fakeYoutube();
    const {publication} = await publishShort({topicId: TOPIC, language: 'te', config: project.config, privacyStatus: 'private'}, {verifyShort: fakeStages().stages.verifyShort, env: ENV, youtube: youtube.deps});
    expect(publication).toMatchObject({topicId: TOPIC, language: 'te'});
    // Re-rendered from the recorded take, which says whether it fits: the estimate is only mentioned.
    const again = await produce('cached');
    expect(again.warnings).toContainEqual(expect.stringMatching(/^narration\.te: Telugu narration is estimated at \d+s .*It is voiced already, and its take, not this estimate, says whether it fits/));
  });

  it('lets a narration recorded before it be produced from that take, which costs nothing', async () => {
    const board = sampleStoryboard();
    const voice = project.config.voice;
    const folder = path.join(PATHS.ttsCache, takeFolderName({text: buildNarrationScript(board, 'te').text, voiceId: voice.voices.te.id, modelId: voice.model, language: 'te', stability: voice.stability, similarityBoost: voice.similarityBoost, seed: voice.seed}));
    fs.mkdirSync(folder, {recursive: true});
    fs.writeFileSync(path.join(folder, 'take.mp3'), 'audio');
    fs.writeFileSync(path.join(folder, 'alignment.json'), '{}');
    slowTelugu();
    const {stages, calls} = fakeStages();
    await produceShort({topicId: TOPIC, language: 'te', config: project.config, voice: 'tts'}, stages);
    expect(calls).toContain('narrate te');
  });

  it('only warns in validate about a narration whose video is out, published or handed over to be uploaded by hand', () => {
    slowTelugu();
    project.config.voice.voices.en = {...project.config.voice.voices.en, pace: 0.8};
    project.writeConfig(project.config);
    const findings = () => inspectStoryboard(sampleStoryboard(), LANGUAGES);
    expect(findings().ok).toBe(false);
    saveLedger({published: [{topicId: TOPIC, language: 'te', videoId: 'v1', url: 'https://www.youtube.com/shorts/v1', channelId: null, privacyStatus: 'private', publishedAt: '2026-11-30T14:00:00Z'}]});
    fs.writeFileSync(PATHS.manualPosts, JSON.stringify({posts: [{date: '2026-11-30', topicId: TOPIC, language: 'en', episode: 1, title: 'Load Balancing explained in 59 seconds'}]}));
    const inspection = findings();
    expect(inspection.ok).toBe(true);
    for (const issues of [telugu(inspection.issues), inspection.issues.filter((issue) => issue.path === 'narration.en')]) {
      expect(issues).toEqual([expect.objectContaining({level: 'warning', message: expect.stringMatching(/estimated at \d+s at the pace of its voice \(0\.8 times the .* rate\); at most \d+s fits\. It is voiced already, and its take, not this estimate, says whether it fits: this matters only if it is voiced again\.$/)})]);
    }
    // As validate, the MCP tools and the topic listings see it.
    expect(storyboardStatus(TOPIC, LANGUAGES)).toMatchObject({valid: true});
    // A caller that makes the narration again from nothing names it as still to be voiced.
    expect(telugu(inspectStoryboard(sampleStoryboard(), LANGUAGES, {voiced: () => false}).issues)).toEqual([expect.objectContaining({level: 'error'})]);
  });

  it('still refuses a narration edited after its video went out, when it is too long even at its language\'s own rate', () => {
    // Handed over in English, then every English scene said twice: never voiced like this, and too long at any pace,
    // even at the English rate, which no pace is written for here.
    fs.writeFileSync(PATHS.manualPosts, JSON.stringify({posts: [{date: '2026-11-30', topicId: TOPIC, language: 'en', episode: 1, title: 'Load Balancing explained in 59 seconds'}]}));
    const edited = sampleStoryboard();
    for (const scene of edited.scenes) scene.narration.en = `${scene.narration.en} ${scene.narration.en.replace(/\{[^}]*\}/gu, '')}`;
    project.writeStoryboard(edited);
    const english = (issues: readonly {path: string}[]) => issues.filter((issue) => issue.path === 'narration.en');
    const inspection = inspectStoryboard(edited, LANGUAGES);
    expect(inspection.ok).toBe(false);
    expect(english(inspection.issues)).toEqual([expect.objectContaining({level: 'error', message: expect.stringMatching(/^English narration is estimated at \d+s; at most \d+s fits\. Cut about \d+% of the words\.$/)})]);
    // As validate, the MCP tools, the topic listings and the daily job's choice of topic see it.
    expect(storyboardStatus(TOPIC, LANGUAGES)).toMatchObject({valid: false, readyForDaily: false});
    // Read by a slower voice it is refused the same way: no pace made it too long.
    project.config.voice.voices.en = {...project.config.voice.voices.en, pace: 0.8};
    project.writeConfig(project.config);
    expect(english(inspectStoryboard(edited, LANGUAGES).issues)).toEqual([expect.objectContaining({level: 'error', message: expect.stringMatching(/at the pace of its voice \(0\.8 times the English rate\); at most \d+s fits\. Cut about/)})]);
  });

  it('keeps the videos handed over in the clone\'s voice validating, at its pace and at a slower one measured later', () => {
    // The channel as it runs now: English only, in a clone measured at 0.9, and three videos handed over to be uploaded
    // by hand. Their narrations fit at the English rate; the pace is what makes the estimate of each long.
    const handed = ['load-balancing', 'what-is-mcp', 'mcp-host-client-server'];
    project.config.languages = ['en'];
    project.config.voice.voices.en = {...project.config.voice.voices.en, pace: 0.9, clone: true};
    project.writeConfig(project.config);
    const boards = handed.map((id) => storyboardSchema.parse(JSON.parse(fs.readFileSync(`content/storyboards/${id}.json`, 'utf8'))));
    fs.writeFileSync(PATHS.manualPosts, JSON.stringify({posts: boards.map((board, index) => ({date: '2026-11-30', topicId: board.topicId, language: 'en', episode: index + 1, title: board.youtube.en.title}))}));
    for (const board of boards) {
      expect(estimateSpeechSeconds(board, 'en'), board.topicId).toBeLessThan(57 * 1.07);
      expect(inspectStoryboard(board, ['en']).ok, board.topicId).toBe(true);
    }
    // Measured slower later: each is estimated too long now, and is warned about, not refused, being voiced already.
    project.config.voice.voices.en = {...project.config.voice.voices.en, pace: 0.8};
    project.writeConfig(project.config);
    for (const board of boards) {
      const inspection = inspectStoryboard(board, ['en']);
      expect(inspection.ok, board.topicId).toBe(true);
      expect(inspection.issues.filter((issue) => issue.path === 'narration.en'), board.topicId).toEqual([expect.objectContaining({level: 'warning', message: expect.stringContaining('It is voiced already')})]);
    }
  });
});

describe('measuring a voice from takes recorded with delivery tags', () => {
  /**
   * A take of the sample with tags in two of its scenes, as a paid run would leave it: every spoken character at a pace
   * of 0.94, the letters of a tag in no time, and each pause tag the seconds the estimate gives it, on its letters.
   */
  function recordTagged(cacheDir: string, edges = false): string {
    const storyboard = sample();
    storyboard.scenes[0]!.narration.en = `[curious] ${storyboard.scenes[0]!.narration.en.replace('Then it goes viral.', '[pause] Then it goes viral.')}`;
    storyboard.scenes[1]!.narration.en = `${storyboard.scenes[1]!.narration.en} [long pause]`;
    // A pause before the first word and one after the last, outside the speech a take is measured over.
    if (edges) {
      storyboard.scenes[0]!.narration.en = `[pause] ${storyboard.scenes[0]!.narration.en}`;
      storyboard.scenes.at(-1)!.narration.en = `${storyboard.scenes.at(-1)!.narration.en} [long pause]`;
    }
    const script = buildNarrationScript(storyboard, 'en');
    const perChar = 1 / (LANGUAGE_INFO.en.charsPerSecond * 0.94);
    const characters = Array.from(script.text);
    const starts: number[] = [];
    const ends: number[] = [];
    let at = 0.2;
    for (let index = 0; index < characters.length; ) {
      const tag = characters[index] === '[' ? /^\[([^\]]*)\]/u.exec(characters.slice(index).join('')) : null;
      if (tag) {
        const length = Array.from(tag[0]).length;
        const seconds = {pause: 0.5, 'long pause': 1.1}[tag[1] as 'pause' | 'long pause'] ?? 0;
        for (let i = 0; i < length; i++) {
          starts.push(at);
          at += seconds / length;
          ends.push(at);
        }
        index += length;
        continue;
      }
      const isBreak = characters[index] === '\n';
      starts.push(at);
      at += isBreak ? ESTIMATED_PAUSE_S / 2 : perChar;
      ends.push(at);
      index += 1;
    }
    const request: TtsRequest = {text: script.text, voiceId: 'voice-tagged', modelId: base.voice.model, language: 'en', stability: 0.5, similarityBoost: 0.75, seed: 59};
    const folder = fs.mkdtempSync(path.join(cacheDir, 'take-'));
    fs.writeFileSync(path.join(folder, 'take.mp3'), 'audio');
    fs.writeFileSync(path.join(folder, 'alignment.json'), JSON.stringify({characters, starts, ends}));
    fs.writeFileSync(path.join(folder, 'request.json'), JSON.stringify(request));
    return folder;
  }

  it('counts its spoken characters alone, and takes the pauses its tags were given out of its seconds, as the estimate adds them', () => {
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'tagged-'));
    const folder = recordTagged(cacheDir);
    const request = JSON.parse(fs.readFileSync(path.join(folder, 'request.json'), 'utf8')) as TtsRequest;
    expect(request.text).toContain('[curious] ');
    const speech = takeSpeech(request.text, JSON.parse(fs.readFileSync(path.join(folder, 'alignment.json'), 'utf8')))!;
    const spoken = sample().scenes.reduce((sum, scene) => sum + codePointLength(parseNarration(scene.narration.en).text), 0);
    expect(speech.characters).toBe(spoken);
    expect(speech.pauseSeconds).toBeCloseTo(1.6, 9);
    const [measured] = measurePaces(cacheDir);
    expect(measured!.voiceId).toBe('voice-tagged');
    expect(measured!.pace).toBeCloseTo(0.94, 2);
  });

  it('takes out only the pauses of the tags within its speech: none before its first word or after its last', () => {
    const cacheDir = fs.mkdtempSync(path.join(tmp, 'tagged-edges-'));
    const folder = recordTagged(cacheDir, true);
    const request = JSON.parse(fs.readFileSync(path.join(folder, 'request.json'), 'utf8')) as TtsRequest;
    expect(request.text.startsWith('[pause] [curious] ')).toBe(true);
    expect(request.text.endsWith(' [long pause]')).toBe(true);
    const speech = takeSpeech(request.text, JSON.parse(fs.readFileSync(path.join(folder, 'alignment.json'), 'utf8')))!;
    // The take is measured from its first spoken character to its last letter, which those two pauses are outside.
    expect(speech.pauseSeconds).toBeCloseTo(1.6, 9);
    expect(measurePaces(cacheDir)[0]!.pace).toBeCloseTo(0.94, 2);
  });
});
