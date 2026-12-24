/**
 * A throwaway project folder for tests of the pipeline, and stand-ins for the
 * stages that need a browser, ffmpeg or a paid voice.
 *
 * The pipeline finds every file through PATHS. Pointing PATHS at an empty
 * folder gives a test its own content/, out/ and caches, so it can produce,
 * publish and record without reading or writing the real repository. Each test
 * file gets its own copy of the module, so the redirection ends with the file.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeAll} from 'vitest';
import type {Language} from '../../src/core/languages';
import {storyboardSchema, type Storyboard} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {configSchema, type Config} from '../../src/pipeline/config';
import {PATHS, ROOT, projectPaths, storyboardPath} from '../../src/pipeline/paths';
import type {ProduceStages} from '../../src/pipeline/produce';
import type {Curriculum} from '../../src/pipeline/topics';
import type {VerifyReport} from '../../src/render/verify';
import type {NarrationResult} from '../../src/tts/narrate';

export const TOPIC = 'load-balancing';

const topic = (id: string, title: string) => ({
  id,
  title,
  kicker: 'Scaling',
  summary: 'A topic.',
  keyPoints: ['one', 'two', 'three'],
  visualHint: 'boxes and arrows',
  visuals: ['diagram' as const],
});

export const CURRICULUM: Curriculum = {series: 'Test series', topics: [topic(TOPIC, 'Load Balancing'), topic('caching', 'Caching')]};

/** The committed sample storyboard, which has all three languages. */
export const sampleStoryboard = (): Storyboard => storyboardSchema.parse(JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'storyboards', `${TOPIC}.json`), 'utf8')));

/** The same storyboard with only some of its languages, as an author who has not translated yet would save it. */
export function onlyLanguages(storyboard: Storyboard, languages: readonly Language[]): Storyboard {
  const pick = <T>(record: Partial<Record<Language, T>>): Partial<Record<Language, T>> => Object.fromEntries(languages.filter((language) => record[language] !== undefined).map((language) => [language, record[language]]));
  return storyboardSchema.parse({
    ...storyboard,
    scenes: storyboard.scenes.map((scene) => ({...scene, narration: pick(scene.narration)})),
    youtube: pick(storyboard.youtube),
  });
}

const NO_CHANNEL = {channelId: null, playlistId: null, handle: null};

/**
 * The channel the tests are written for, whatever config/channel.json says today: all three languages, each with a
 * stock voice that is not a clone and has no measured pace, the `roast` persona speaking with those voices and no
 * rotation picking it, burned-in captions and the synthetic content label off, review mode. config/channel.json is
 * the owner's to change (one language, their own cloned voice, a pace, a rotation, captions), and none of that may
 * change what a test finds: a test about one of these settings sets it on its own copy, and the few tests of the
 * committed file itself read that file.
 */
const TEST_CHANNEL = {
  brand: {seriesName: 'SYSTEM DESIGN · 59s', endCard: 'One concept a day. Follow.', accent: 'cyan', burnCaptions: false, template: 'sketch', watermark: 'Akhilreddydanda'},
  languages: ['en', 'hi', 'te'],
  voice: {
    model: 'eleven_v4',
    stability: 0.5,
    similarityBoost: 0.75,
    seed: 59,
    voices: {en: {id: 'voice-default-en', name: 'Mark'}, hi: {id: 'voice-default-hi', name: 'Bunty'}, te: {id: 'voice-default-te', name: 'Srinu'}},
    personas: [
      {
        id: 'roast',
        name: 'The Roaster',
        tone: 'roast',
        style: 'A tired, funny staff engineer in a code review: deadpan, quick, a little smug about having seen this outage before. A short jab wherever the picture earns one, then the proper explanation.',
        voices: {en: {}, hi: {}, te: {}},
      },
    ],
  },
  audio: {music: 'pad', musicGainDb: -16, targetLufs: -14},
  youtube: {
    privacyStatus: 'private',
    publishAfterHours: null,
    categoryId: '27',
    containsSyntheticMedia: false,
    notifySubscribers: true,
    uploadCaptions: true,
    channels: {en: NO_CHANNEL, hi: NO_CHANNEL, te: NO_CHANNEL},
  },
  llm: {provider: 'anthropic', model: 'test-model', effort: 'high'},
  mode: 'review',
  schedule: {timezone: 'Asia/Kolkata', weekStartsOn: 'monday', perChannelPerDay: 1, publishAt: {en: '20:30', hi: '19:00', te: '19:30'}, autoApprove: false, uploadAheadHours: 36, minLeadMinutes: 20, reserved: []},
  storage: {backend: 'onedrive', root: 'YouTube Shorts', localDir: 'out/storage', onedrive: {auth: 'delegated', tenant: 'consumers', drive: 'me'}},
  quota: {unitsPerDay: 10000, uploadsPerDay: 100, unitsPerVideo: 460, unitsPerCheck: 1},
};

/** A fresh copy of the channel the tests are written for (TEST_CHANNEL), to change as a test needs. */
export const testConfig = (): Config => configSchema.parse(structuredClone(TEST_CHANNEL));

/**
 * For a test file whose code reads config/channel.json itself: the checks of a storyboard take the channel's pace
 * and stage from it when no caller names them (src/pipeline/inspect.ts), and the script writer runs them. While the
 * file's tests run, that file, and only it, is the channel the tests are written for (`testConfig`). Nothing is
 * published on it either: the same checks count a narration whose video is out as voiced (`publishedNarrations`), and
 * content/ledger.json and content/manual-posts.json grow with every video the owner posts.
 */
export function useTestChannel(): void {
  let restore = (): void => {};
  beforeAll(() => {
    const original = {config: PATHS.config, ledger: PATHS.ledger, manualPosts: PATHS.manualPosts};
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-channel-'));
    const file = path.join(dir, 'channel.json');
    fs.writeFileSync(file, JSON.stringify(testConfig()));
    Object.assign(PATHS, {config: file, ledger: path.join(dir, 'ledger.json'), manualPosts: path.join(dir, 'manual-posts.json')});
    restore = () => {
      Object.assign(PATHS, original);
      fs.rmSync(dir, {recursive: true, force: true});
    };
  });
  afterAll(() => restore());
}

export type ScratchProject = {
  root: string;
  /**
   * The channel the tests are written for (`testConfig`), to adjust per test, whatever config/channel.json says:
   * a test about a setting the owner may change sets it itself. Also written to the project's config/channel.json.
   */
  config: Config;
  writeConfig(config: Config): void;
  writeStoryboard(storyboard: Storyboard): void;
  /** Put PATHS back and delete the folder. */
  remove(): void;
};

export function scratchProject(): ScratchProject {
  const original = {...PATHS};
  const config = testConfig();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-project-'));
  Object.assign(PATHS, projectPaths(root));
  fs.mkdirSync(PATHS.storyboards, {recursive: true});
  fs.writeFileSync(PATHS.curriculum, JSON.stringify(CURRICULUM));
  const writeConfig = (next: Config): void => {
    fs.mkdirSync(path.dirname(PATHS.config), {recursive: true});
    fs.writeFileSync(PATHS.config, JSON.stringify(next));
  };
  writeConfig(config);
  return {
    root,
    config,
    writeConfig,
    writeStoryboard: (storyboard) => fs.writeFileSync(storyboardPath(storyboard.topicId), `${JSON.stringify(storyboard, null, 2)}\n`),
    remove: () => {
      Object.assign(PATHS, original);
      fs.rmSync(root, {recursive: true, force: true});
    },
  };
}

const PASSING: Omit<VerifyReport, 'file'> = {ok: true, checks: [], durationSeconds: 59, frames: 1770, integratedLufs: -14, truePeakDb: -1.5};

export const NARRATION_STATS: NarrationResult['stats'] = {
  voice: 'Test voice',
  model: 'test-model',
  characters: 800,
  creditsCharged: null,
  cached: true,
  rawSpeechSeconds: 52,
  charsPerSecond: 15.4,
  tempo: 1,
  extraGapSeconds: 0.6,
  voiceEndSeconds: 54,
};

/**
 * Stages that write small files where the real ones would and report success,
 * with a record of which ran. The voice "recording" is the estimated timing
 * relabelled as a take.
 */
export function fakeStages(): {stages: ProduceStages; calls: string[]} {
  const calls: string[] = [];
  let renders = 0;
  const stages: ProduceStages = {
    checkMusic: async () => {
      calls.push('music');
    },
    narrate: async (options) => {
      calls.push(`narrate ${options.language}`);
      fs.writeFileSync(options.outputFile, 'voice');
      return {voiceFile: options.outputFile, timing: {...estimateTiming(options.storyboard, options.language), source: 'tts'}, stats: NARRATION_STATS, warnings: []};
    },
    mixTrack: async (options) => {
      calls.push('mix');
      fs.writeFileSync(options.output, 'mix');
      return {integratedLufs: -14, truePeakDb: -1.5, normalization: 'linear', samples: 2_832_000};
    },
    renderShort: async (_props, output) => {
      calls.push('render');
      // Different bytes on every run, as a real render of a changed storyboard would be.
      fs.writeFileSync(output, `frames of render ${++renders}`);
    },
    muxShort: async (video, audio, output) => {
      calls.push('mux');
      fs.writeFileSync(output, Buffer.concat([fs.readFileSync(video), fs.readFileSync(audio)]));
    },
    verifyShort: async (file) => {
      calls.push('verify');
      return {...PASSING, file};
    },
  };
  return {stages, calls};
}

/**
 * The folder name the take cache uses for a request. Repeated here on purpose:
 * takes on disk were paid for, so a change to how they are found should have
 * to be made twice.
 */
export function takeFolderName(request: {text: string; voiceId: string; modelId: string; language: Language; stability: number; similarityBoost: number; seed: number}): string {
  const key = [1, request.text, request.voiceId, request.modelId, request.language, request.stability, request.similarityBoost, request.seed];
  return crypto.createHash('sha256').update(JSON.stringify(key)).digest('hex').slice(0, 24);
}

/** Every file under a folder with its content hash, to show that a run left it alone. */
export function snapshot(dir: string, skip: (relative: string) => boolean = () => false): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, {withFileTypes: true})) {
      const full = path.join(current, entry.name);
      const relative = path.relative(dir, full);
      if (skip(relative)) continue;
      if (entry.isDirectory()) walk(full);
      else files[relative] = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    }
  };
  walk(dir);
  return files;
}
