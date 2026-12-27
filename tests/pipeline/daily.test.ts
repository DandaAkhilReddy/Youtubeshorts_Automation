/**
 * The daily run, with stand-ins for everything that costs something: the
 * writer, the voice, the render and YouTube. What matters here is the order:
 * nothing is paid for on behalf of a language that cannot be finished.
 */
import fs from 'node:fs';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {Language} from '../../src/core/languages';
import {storyboardLanguages} from '../../src/core/validate';
import {runDaily, type DailyDeps, type DailyOptions, type Writer} from '../../src/pipeline/daily';
import {PATHS, storyboardPath} from '../../src/pipeline/paths';
import {loadStoryboard, produceShort} from '../../src/pipeline/produce';
import {loadLedger, saveLedger, saveOwnVideos} from '../../src/pipeline/topics';
import {buildVideoMetadata, checkVideoMetadata} from '../../src/youtube/metadata';
import {CHANNEL, NEW_VIDEO_ID, fakeYoutube} from '../youtube/fake';
import {TOPIC, fakeStages, onlyLanguages, sampleStoryboard, scratchProject, type ScratchProject} from './project';

// The real check, wrapped so that one test can make it object to a title. A storyboard that passes validation
// never fails it, so the path that turns its objection into a skipped language cannot be reached otherwise.
vi.mock('../../src/youtube/metadata', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/youtube/metadata')>();
  return {...actual, checkVideoMetadata: vi.fn(actual.checkVideoMetadata)};
});
const {checkVideoMetadata: realCheckVideoMetadata} = await vi.importActual<typeof import('../../src/youtube/metadata')>('../../src/youtube/metadata');

const CLIENT = {YT_CLIENT_ID: 'client-id', YT_CLIENT_SECRET: 'client-secret'};
const ALL_TOKENS = {...CLIENT, YT_REFRESH_TOKEN_EN: 'token-en', YT_REFRESH_TOKEN_HI: 'token-hi', YT_REFRESH_TOKEN_TE: 'token-te'};

let project: ScratchProject;
let youtube: ReturnType<typeof fakeYoutube>;
let produced: ReturnType<typeof fakeStages>;
let lines: string[];
/** What the writer was asked for, as "<function> <languages>". */
let written: string[];

const writer: Writer = {
  generateStoryboard: async (input) => {
    written.push(`generateStoryboard ${input.languages.join(',')}`);
    return {storyboard: onlyLanguages(sampleStoryboard(), input.languages), attempts: 1, warnings: []};
  },
  addNarrationLanguages: async (input) => {
    written.push(`addNarrationLanguages ${input.languages.join(',')}`);
    return {storyboard: onlyLanguages(sampleStoryboard(), [...storyboardLanguages(input.storyboard), ...input.languages]), attempts: 1, warnings: []};
  },
  shortenNarration: async () => {
    throw new Error('not expected in these tests');
  },
};

beforeEach(() => {
  project = scratchProject();
  project.config.audio.music = 'none';
  // The daily job is the unreviewed mode; the committed config reviews every video first.
  project.config.mode = 'auto';
  project.writeStoryboard(sampleStoryboard());
  youtube = fakeYoutube();
  produced = fakeStages();
  lines = [];
  written = [];
});
afterEach(() => {
  vi.mocked(checkVideoMetadata).mockImplementation(realCheckVideoMetadata);
  project.remove();
});

function daily(overrides: Partial<DailyOptions> & {env?: NodeJS.ProcessEnv; deps?: Partial<DailyDeps>} = {}) {
  const {env, deps, ...options} = overrides;
  return runDaily({
    config: project.config,
    topicId: null,
    languages: project.config.languages,
    upload: true,
    writeStoryboard: true,
    log: (line) => lines.push(line),
    ...options,
    deps: {
      produceShort: (produceOptions) => produceShort(produceOptions, produced.stages),
      verifyShort: produced.stages.verifyShort,
      env: env ?? ALL_TOKENS,
      youtube: youtube.deps,
      writer: async () => writer,
      ...deps,
    },
  });
}

const voiced = (): string[] => produced.calls.filter((call) => call.startsWith('narrate'));
const firstLine = (pattern: RegExp): number => lines.findIndex((line) => pattern.test(line));

describe('runDaily', () => {
  it('uploads nothing in review mode, before anything is made, and says what to do instead', async () => {
    project.config.mode = 'review';
    const summary = await daily();
    expect(produced.calls).toEqual([]);
    expect(youtube.state.order).toEqual([]);
    expect(summary.failures).toHaveLength(1);
    expect(summary.failures[0]!.message).toMatch(/"mode": "review"/);
    expect(summary.failures[0]!.message).toMatch(/--no-upload/);
    // Making the videos without uploading them is still allowed.
    const made = await daily({upload: false, env: {}});
    expect(made.failures).toEqual([]);
    expect(made.produced).toHaveLength(3);
  });

  it('produces, uploads and records every language', async () => {
    const summary = await daily();
    expect(summary.failures).toEqual([]);
    expect(summary.produced.map((entry) => entry.language)).toEqual(['en', 'hi', 'te']);
    expect(loadLedger().published.map((entry) => `${entry.language}:${entry.videoId}`)).toEqual([`en:${NEW_VIDEO_ID}`, `hi:${NEW_VIDEO_ID}`, `te:${NEW_VIDEO_ID}`]);
    expect(written).toEqual([]);
  });

  it("uploads a video narrated in a voice marked as a clone with YouTube's synthetic content label, whatever the config says", async () => {
    project.config.voice.voices.hi = {...project.config.voice.voices.hi, clone: true};
    expect(project.config.youtube.containsSyntheticMedia).toBe(false);
    const summary = await daily();
    expect(summary.failures).toEqual([]);
    const labels = youtube.client.videos.insert.mock.calls.map(([params]) => [params.requestBody.snippet?.defaultLanguage, params.requestBody.status?.containsSyntheticMedia]);
    expect(labels).toEqual([
      ['en', false],
      ['hi', true],
      ['te', false],
    ]);
  });

  it('says in the log which channel each language uploads to, before and after the upload', async () => {
    await daily({languages: ['hi']});
    expect(lines).toContain(`[hi] uploads go to "${CHANNEL.title}" (${CHANNEL.id})`);
    // The uploader's own warning: config names no channel, so the video went wherever the token led.
    const warning = lines.find((line) => line.startsWith('[hi] upload warning: '));
    expect(warning).toContain('youtube.channels.hi.channelId is not set');
    expect(warning).toContain(CHANNEL.id);
  });

  describe('before anything is paid for', () => {
    it('skips a language whose refresh token is missing, without recording its voice, and carries on with the others', async () => {
      const summary = await daily({env: {...CLIENT, YT_REFRESH_TOKEN_EN: 'token-en', YT_REFRESH_TOKEN_TE: 'token-te'}});

      expect(voiced()).toEqual(['narrate en', 'narrate te']);
      expect(summary.failures).toHaveLength(1);
      expect(summary.failures[0]).toMatchObject({language: 'hi', stage: 'upload'});
      expect(summary.failures[0]!.message).toContain('YT_REFRESH_TOKEN_HI');
      expect(summary.failures[0]!.message).toContain('no voice credits were spent');
      expect(summary.published.map((entry) => entry.language)).toEqual(['en', 'te']);
      // The refusal comes before the first voice stage of any language.
      expect(firstLine(/^\[hi\] FAILED upload/)).toBeGreaterThanOrEqual(0);
      expect(firstLine(/^\[hi\] FAILED upload/)).toBeLessThan(firstLine(/^\[en\] voice$/));
    });

    it('neither writes a storyboard nor records a voice when no language can be uploaded', async () => {
      fs.rmSync(storyboardPath(TOPIC));
      const summary = await daily({env: {}});

      expect(written).toEqual([]);
      expect(produced.calls).toEqual([]);
      expect(fs.existsSync(storyboardPath(TOPIC))).toBe(false);
      expect(summary.failures.map((failure) => `${failure.language}:${failure.stage}`)).toEqual(['en:upload', 'hi:upload', 'te:upload']);
      expect(youtube.state.order).toEqual([]);
    });

    it('refuses a scheduled upload to a channel the config does not name, and says which channel the token belongs to', async () => {
      project.config.youtube.publishAfterHours = 6;
      const summary = await daily({languages: ['hi']});

      expect(produced.calls).toEqual([]);
      expect(summary.failures).toHaveLength(1);
      expect(summary.failures[0]!.stage).toBe('upload');
      expect(summary.failures[0]!.message).toContain('youtube.channels.hi.channelId is not set');
      expect(summary.failures[0]!.message).toContain('a scheduled upload');
      expect(summary.failures[0]!.message).toContain(`"${CHANNEL.title}" (${CHANNEL.id})`);
      // Asking who the token belongs to is the only call that was made.
      expect(youtube.state.order).toEqual(['channels.list']);
    });

    it('refuses a public upload to a channel the config does not name', async () => {
      project.config.youtube.privacyStatus = 'public';
      const summary = await daily({languages: ['en']});
      expect(produced.calls).toEqual([]);
      expect(summary.failures[0]!.message).toContain('a public upload');
    });

    it('lets a scheduled upload through when the token belongs to the configured channel', async () => {
      project.config.youtube.publishAfterHours = 6;
      project.config.youtube.channels.hi.channelId = CHANNEL.id;
      const summary = await daily({languages: ['hi']});
      expect(summary.failures).toEqual([]);
      expect(summary.published).toHaveLength(1);
    });

    it('refuses a token that belongs to another channel than the configured one', async () => {
      project.config.youtube.channels.hi.channelId = 'UC_hindi_0001';
      const summary = await daily({languages: ['en', 'hi']});

      expect(voiced()).toEqual(['narrate en']);
      expect(summary.failures).toHaveLength(1);
      expect(summary.failures[0]).toMatchObject({language: 'hi', stage: 'upload'});
      expect(summary.failures[0]!.message).toContain(`belongs to the channel "${CHANNEL.title}" (${CHANNEL.id})`);
      expect(summary.failures[0]!.message).toContain('expects UC_hindi_0001');
    });

    it('refuses a token that no longer works', async () => {
      const summary = await daily({
        languages: ['te'],
        deps: {
          whoAmI: async () => {
            throw new Error('The refresh token for the Telugu channel has expired or was revoked (invalid_grant).');
          },
        },
      });
      expect(produced.calls).toEqual([]);
      expect(summary.failures[0]).toMatchObject({language: 'te', stage: 'upload'});
      expect(summary.failures[0]!.message).toContain('expired or was revoked');
    });

    it('skips a language whose title or description YouTube would refuse, once the storyboard is there and before its voice is recorded', async () => {
      const hindi = buildVideoMetadata(sampleStoryboard(), 'hi', {episode: 1});
      vi.mocked(checkVideoMetadata).mockImplementation((metadata) => (metadata.title === hindi.title ? ['the title is longer than 100 characters'] : realCheckVideoMetadata(metadata)));

      const summary = await daily();

      expect(voiced()).toEqual(['narrate en', 'narrate te']);
      expect(summary.failures).toHaveLength(1);
      expect(summary.failures[0]).toMatchObject({language: 'hi', stage: 'upload'});
      expect(summary.failures[0]!.message).toContain('the title is longer than 100 characters');
      expect(summary.published.map((entry) => entry.language)).toEqual(['en', 'te']);
      expect(firstLine(/^\[hi\] FAILED upload/)).toBeLessThan(firstLine(/^\[en\] voice$/));
    });

    it('does not ask about languages that are already published', async () => {
      saveLedger({published: [{topicId: TOPIC, language: 'en', videoId: 'old', url: 'https://www.youtube.com/shorts/old', channelId: CHANNEL.id, privacyStatus: 'private', publishedAt: '2026-11-27T12:00:00.000Z'}]});
      // No English token: it is not needed, because English is done.
      const summary = await daily({env: {...CLIENT, YT_REFRESH_TOKEN_HI: 'token-hi', YT_REFRESH_TOKEN_TE: 'token-te'}});
      expect(summary.failures).toEqual([]);
      expect(voiced()).toEqual(['narrate hi', 'narrate te']);
      expect(lines).toContain('[en] already published; skipping');
    });

    it('does not make a language the owner covered with a video of their own', async () => {
      saveOwnVideos([{topicId: TOPIC, language: 'en', date: '2026-11-29', url: null}]);
      const summary = await daily({env: {...CLIENT, YT_REFRESH_TOKEN_HI: 'token-hi', YT_REFRESH_TOKEN_TE: 'token-te'}});
      expect(summary.failures).toEqual([]);
      expect(voiced()).toEqual(['narrate hi', 'narrate te']);
      expect(lines).toContain('[en] you posted your own video of it (2026-11-29, content/own-videos.json); skipping');
    });

    it('does not make a language handed over to be uploaded by hand, and goes on with the next topic once every language is', async () => {
      const handOver = (languages: Language[]) =>
        fs.writeFileSync(PATHS.manualPosts, JSON.stringify({posts: languages.map((language) => ({date: '2026-11-30', topicId: TOPIC, language, episode: 1, title: 'Load Balancing explained in 59 seconds'}))}));
      handOver(['en']);
      const summary = await daily({env: {...CLIENT, YT_REFRESH_TOKEN_HI: 'token-hi', YT_REFRESH_TOKEN_TE: 'token-te'}});
      expect(summary.failures).toEqual([]);
      expect(voiced()).toEqual(['narrate hi', 'narrate te']);
      expect(lines).toContain('[en] handed over on 2026-11-30 to be uploaded by hand (content/manual-posts.json); skipping');

      handOver(['en', 'hi', 'te']);
      expect((await daily({writeStoryboard: false})).topicId).toBe('caching');
    });

    it('checks nothing about YouTube when the run does not upload', async () => {
      const summary = await daily({upload: false, env: {}});
      expect(summary.failures).toEqual([]);
      expect(summary.produced).toHaveLength(3);
      expect(youtube.state.order).toEqual([]);
      expect(loadLedger().published).toEqual([]);
    });
  });

  describe('a storyboard that lacks a language', () => {
    beforeEach(() => project.writeStoryboard(onlyLanguages(sampleStoryboard(), ['en'])));

    it('stops at the storyboard, naming the languages, when writing is disabled: no language is voiced or uploaded alone', async () => {
      const summary = await daily({writeStoryboard: false});

      expect(produced.calls).toEqual([]);
      expect(summary.published).toEqual([]);
      expect(summary.failures).toHaveLength(1);
      expect(summary.failures[0]).toMatchObject({language: null, stage: 'storyboard'});
      expect(summary.failures[0]!.message).toMatch(/no Hindi, Telugu narration \(narration\.hi, narration\.te\)/);
    });

    it('has the writer add the missing languages when writing is allowed, then makes them', async () => {
      const summary = await daily();

      expect(written).toEqual(['addNarrationLanguages hi,te']);
      expect(storyboardLanguages(loadStoryboard(TOPIC, project.config.languages).storyboard)).toEqual(['en', 'hi', 'te']);
      expect(summary.failures).toEqual([]);
      expect(voiced()).toEqual(['narrate en', 'narrate hi', 'narrate te']);
    });

    it('makes the languages it has when the run is limited to them, and notes what is missing', async () => {
      const summary = await daily({languages: ['en'], writeStoryboard: false});
      expect(summary.failures).toEqual([]);
      expect(voiced()).toEqual(['narrate en']);
      expect(lines.join('\n')).toMatch(/no Hindi, Telugu narration yet/);
    });

    it('adds every language the channel lacks, not only the ones of this run', async () => {
      await daily({languages: ['en', 'hi']});
      expect(written).toEqual(['addNarrationLanguages hi,te']);
    });
  });

  it('writes a new storyboard for every configured language, even when the run makes only one', async () => {
    fs.rmSync(storyboardPath(TOPIC));
    const only: Language[] = ['en'];
    const summary = await daily({languages: only});

    expect(written).toEqual(['generateStoryboard en,hi,te']);
    expect(storyboardLanguages(loadStoryboard(TOPIC, project.config.languages).storyboard)).toEqual(['en', 'hi', 'te']);
    expect(summary.failures).toEqual([]);
    expect(voiced()).toEqual(['narrate en']);
  });

  it('shows the id of a video that reached YouTube when the upload is then reported as failed', async () => {
    // YouTube stores the video as public although private was asked for: the uploader fails, and the video exists.
    youtube.state.status = {privacyStatus: 'public'};
    const summary = await daily({languages: ['te']});

    expect(summary.published).toEqual([]);
    expect(summary.failures[0]).toMatchObject({language: 'te', stage: 'upload'});
    expect(summary.failures[0]!.message).toContain(`id ${NEW_VIDEO_ID}`);
    expect(lines.join('\n')).toContain(`https://www.youtube.com/shorts/${NEW_VIDEO_ID}`);
    expect(loadLedger().published).toEqual([]);
  });
});

describe('who narrates', () => {
  it("has the writer cast the narrators for today on the channels' clock, the day the run's videos go out", async () => {
    const days: string[] = [];
    const recording: Writer = {
      ...writer,
      generateStoryboard: async (input) => {
        days.push(`generate ${input.day}`);
        return writer.generateStoryboard(input);
      },
      addNarrationLanguages: async (input) => {
        days.push(`add ${input.day}`);
        return writer.addNarrationLanguages(input);
      },
    };
    // No personas and no rotation, whatever the committed config has: "today" is then counted in India, where the channels publish.
    const {personas: _personas, rotation: _rotation, ...voice} = project.config.voice;
    project.config.voice = voice;
    project.writeConfig(project.config);
    // 20:00 UTC on Saturday 5 December is already Sunday 6 December in India.
    vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-12-05T20:00:00Z')});
    try {
      fs.rmSync(storyboardPath(TOPIC));
      await daily({languages: ['en'], upload: false, deps: {writer: async () => recording}});
      project.writeStoryboard(onlyLanguages(sampleStoryboard(), ['en']));
      await daily({languages: ['en', 'hi'], upload: false, deps: {writer: async () => recording}});
    } finally {
      vi.useRealTimers();
    }
    expect(days).toEqual(['generate 2026-12-06', 'add 2026-12-06']);
    expect(lines.join('\n')).toContain('narrated by en default, hi default, te default (cast for 2026-12-06)');
    expect(lines.join('\n')).toContain('narrated by hi default, te default (cast for 2026-12-06)');
  });
});
