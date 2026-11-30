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

export type ScratchProject = {
  root: string;
  /**
   * The committed configuration, to adjust per test, with burned-in captions and YouTube's synthetic content
   * setting off whatever the owner chose: the tests are written for a channel without them, and a test about them
   * turns them on itself. Also written to the project's config/channel.json.
   */
  config: Config;
  writeConfig(config: Config): void;
  writeStoryboard(storyboard: Storyboard): void;
  /** Put PATHS back and delete the folder. */
  remove(): void;
};

export function scratchProject(): ScratchProject {
  const original = {...PATHS};
  const config = configSchema.parse(JSON.parse(fs.readFileSync(original.config, 'utf8')));
  // brand.burnCaptions is the owner's switch: turning it on must not change what the tests of the pipeline find.
  config.brand.burnCaptions = false;
  // So is youtube.containsSyntheticMedia, which the channel narrated in the owner's clone has on: the tests of the
  // clone label show that a voice marked as a clone is labelled whatever this setting says, so it starts off.
  config.youtube.containsSyntheticMedia = false;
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
