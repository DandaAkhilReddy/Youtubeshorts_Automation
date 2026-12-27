/**
 * The weekly and daily runs and a narration recorded before its voice was measured slower: a run checks the
 * storyboard as produce does, so it makes the video from the recorded take instead of refusing it for an estimate the
 * take has already answered, and still holds a narration it would voice to the estimate. Stand-ins for the voice, the
 * render and YouTube; the local storage backend.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {NarrationTooLongError} from '../../src/core/timing';
import {runDaily, type Writer} from '../../src/pipeline/daily';
import {PATHS} from '../../src/pipeline/paths';
import {produceShort, type ProduceOptions} from '../../src/pipeline/produce';
import {runWeekly} from '../../src/pipeline/weekly';
import {buildNarrationScript} from '../../src/tts/take';
import {fakeStages, sampleStoryboard, scratchProject, takeFolderName, type ScratchProject} from './project';
import {filesIn, weekConfig} from './weekFixture';

/** Friday 27 November 2026, 21:07 in Kolkata: the weekly job's time. Week 49 starts on Monday the 30th. */
const FRIDAY = new Date('2026-11-27T15:37:00Z');
const CHANNEL_ID = 'UC_week_test';

let project: ScratchProject;
let runs: ProduceOptions[];
beforeEach(() => {
  project = scratchProject();
  weekConfig(project.config, CHANNEL_ID);
  project.writeConfig(project.config);
  project.writeStoryboard(sampleStoryboard());
  runs = [];
});
afterEach(() => project.remove());

/** Leave the Telugu narration's take in the cache, as an earlier paid run would have, then measure its voice slower. */
function recordTeluguThenSlowIt(): void {
  const {voice} = project.config;
  const text = buildNarrationScript(sampleStoryboard(), 'te').text;
  const folder = path.join(PATHS.ttsCache, takeFolderName({text, voiceId: voice.voices.te.id, modelId: voice.model, language: 'te', stability: voice.stability, similarityBoost: voice.similarityBoost, seed: voice.seed}));
  fs.mkdirSync(folder, {recursive: true});
  fs.writeFileSync(path.join(folder, 'take.mp3'), 'audio');
  fs.writeFileSync(path.join(folder, 'alignment.json'), JSON.stringify({characters: [], starts: [], ends: []}));
}

const slowTelugu = (): void => {
  project.config.voice.voices.te = {...project.config.voice.voices.te, pace: 0.8};
  project.writeConfig(project.config);
};

const weekly = (voice: 'tts' | 'silent' = 'tts') =>
  runWeekly({
    config: project.config,
    week: null,
    topics: [],
    days: '1',
    languages: ['te'],
    dryRun: false,
    voice,
    writeStoryboard: false,
    log: () => {},
    now: () => FRIDAY,
    deps: {
      produceShort: async (options) => {
        runs.push(options);
        return produceShort(options, fakeStages().stages);
      },
      env: {YT_CLIENT_ID: 'id', YT_CLIENT_SECRET: 'secret', YT_REFRESH_TOKEN_TE: 'te'},
      whoAmI: async () => ({channelId: CHANNEL_ID, channelTitle: 'Test channel'}),
    },
  });

describe('the weekly run and a pace written after a narration was voiced', () => {
  it('makes the video from the recorded take and stores it for review', async () => {
    recordTeluguThenSlowIt();
    slowTelugu();
    const summary = await weekly();
    expect(summary.failures).toEqual([]);
    expect(runs.map((run) => `${run.topicId}/${run.language}/${run.voice}`)).toEqual(['load-balancing/te/tts']);
    expect(summary.stored).toHaveLength(1);
    expect(filesIn('Review').filter((file) => file.endsWith('.mp4'))).toHaveLength(1);
  });

  it('rehearses it for free the same way, without a voice', async () => {
    recordTeluguThenSlowIt();
    slowTelugu();
    const summary = await weekly('silent');
    expect(summary.failures).toEqual([]);
    expect(runs.map((run) => `${run.topicId}/${run.language}/${run.voice}`)).toEqual(['load-balancing/te/silent']);
  });

  it('still holds a narration that would be voiced anew to the estimate, before anything is paid for', async () => {
    slowTelugu();
    const summary = await weekly();
    expect(runs).toEqual([]);
    expect(summary.failures).toEqual([expect.objectContaining({stage: 'storyboard', message: expect.stringMatching(/Telugu narration is estimated at \d+s at the pace of its voice \(0\.8 times the Telugu rate\); at most \d+s fits\. Cut about/)})]);
  });
});

describe('the daily run and a pace written after a narration was voiced', () => {
  const daily = (deps: Parameters<typeof runDaily>[0]['deps'] = {}, writeStoryboard = false) =>
    runDaily({
      config: {...project.config, mode: 'auto'},
      topicId: 'load-balancing',
      languages: ['te'],
      upload: false,
      writeStoryboard,
      log: () => {},
      deps: {
        produceShort: async (options) => {
          runs.push(options);
          return produceShort(options, fakeStages().stages);
        },
        ...deps,
      },
    });

  it('makes the video from the recorded take', async () => {
    recordTeluguThenSlowIt();
    slowTelugu();
    const summary = await daily();
    expect(summary.failures).toEqual([]);
    expect(summary.produced.map((made) => made.language)).toEqual(['te']);
  });

  it('has the writer shorten a narration whose recorded take ran long, as it would one voiced anew', async () => {
    recordTeluguThenSlowIt();
    slowTelugu();
    const shortened: string[] = [];
    const writer = {
      shortenNarration: async (input) => {
        shortened.push(input.language);
        return input.storyboard;
      },
    } as Writer;
    let first = true;
    await daily(
      {
        produceShort: async (options) => {
          runs.push(options);
          if (first) {
            first = false;
            // The recorded take, laid on the timeline, says it runs long.
            throw new NarrationTooLongError(61, 57.2);
          }
          return produceShort(options, fakeStages().stages);
        },
        writer: async () => writer,
      },
      true,
    );
    expect(shortened).toEqual(['te']);
    expect(runs).toHaveLength(2);
  });

  it('still holds a narration it would voice anew to the estimate, before anything is paid for', async () => {
    slowTelugu();
    const summary = await daily();
    expect(runs).toEqual([]);
    expect(summary.failures).toEqual([expect.objectContaining({stage: 'storyboard', message: expect.stringMatching(/Telugu narration is estimated at \d+s at the pace of its voice \(0\.8 times the Telugu rate\); at most \d+s fits\. Cut about/)})]);
  });
});
