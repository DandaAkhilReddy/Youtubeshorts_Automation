/**
 * Publishing approved videos, with the real uploader against the stand-in
 * YouTube client and the local storage backend. What matters: only Approved is
 * posted, nothing is posted twice, a file that is not the one made is refused,
 * quota is respected, and a video that did not go public is reported loudly.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {Config} from '../../src/pipeline/config';
import {storyboardPath} from '../../src/pipeline/paths';
import {runPublish, type PublishRunOptions} from '../../src/pipeline/publisher';
import {loadLedger, saveLedger, type Publication} from '../../src/pipeline/topics';
import {loadManifest, saveManifest} from '../../src/schedule/manifest';
import {CHANNEL, NEW_VIDEO_ID, apiError, fakeYoutube} from '../youtube/fake';
import {fakeStages, sampleStoryboard, scratchProject, type ScratchProject} from './project';
import {WEEK, filesIn, folderPath, makeWeek, moveByHand, weekConfig} from './weekFixture';

/** Sunday 29 November, 12:11 in Kolkata: Monday's videos are 31 to 33 hours away, Tuesday's more than two days. */
const SUNDAY = new Date('2026-11-29T06:41:00Z');
const ENV = {YT_CLIENT_ID: 'id', YT_CLIENT_SECRET: 'secret', YT_REFRESH_TOKEN_EN: 'en', YT_REFRESH_TOKEN_HI: 'hi', YT_REFRESH_TOKEN_TE: 'te'};

let project: ScratchProject;
let config: Config;
let youtube: ReturnType<typeof fakeYoutube>;
let lines: string[];
let verified: string[];

beforeEach(() => {
  project = scratchProject();
  config = weekConfig(project.config, CHANNEL.id);
  youtube = fakeYoutube();
  lines = [];
  verified = [];
});
afterEach(() => project.remove());

const MONDAY = '2026-11-30';
const TUESDAY = '2026-12-01';

/** Monday's topic in three languages, approved; Tuesday's English in Review. */
function standardWeek() {
  return makeWeek(config, [
    {topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'},
    {topicId: 'load-balancing', date: MONDAY, language: 'hi', folder: 'Approved'},
    {topicId: 'load-balancing', date: MONDAY, language: 'te', folder: 'Approved'},
    {topicId: 'caching', date: TUESDAY, language: 'en', folder: 'Review'},
  ]);
}

function publish(overrides: Partial<PublishRunOptions> & {at?: Date} = {}) {
  const {at, ...rest} = overrides;
  return runPublish({
    config,
    dryRun: false,
    log: (line) => lines.push(line),
    now: () => at ?? SUNDAY,
    ...rest,
    deps: {
      env: ENV,
      youtube: {client: youtube.client, sleep: youtube.deps.sleep},
      verifyShort: async (file, options) => {
        verified.push(path.basename(file));
        return fakeStages().stages.verifyShort(file, options);
      },
      ...rest.deps,
    },
  });
}

const inserts = () => youtube.client.videos.insert.mock.calls.map(([params]) => params);

describe('runPublish', () => {
  it('uploads approved videos that are due as private, scheduled for their time, with captions, and records each one', async () => {
    standardWeek();
    const summary = await publish();
    expect(summary.failures).toEqual([]);
    expect(summary.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-hi', '2026-11-30-1-te', '2026-11-30-1-en']);
    expect(inserts().map((params) => params.requestBody.status)).toEqual([
      expect.objectContaining({privacyStatus: 'private', publishAt: '2026-11-30T13:30:00.000Z'}),
      expect.objectContaining({privacyStatus: 'private', publishAt: '2026-11-30T14:00:00.000Z'}),
      expect.objectContaining({privacyStatus: 'private', publishAt: '2026-11-30T15:00:00.000Z'}),
    ]);
    expect(youtube.state.captionBodies).toHaveLength(3);
    expect(verified).toEqual(['2026-11-30 Mon 1 HI Load Balancing.mp4', '2026-11-30 Mon 1 TE Load Balancing.mp4', '2026-11-30 Mon 1 EN Load Balancing.mp4']);

    // In the ledger at once, in Posted, and scheduled in the week's record.
    expect(loadLedger().published.map((entry) => `${entry.topicId}/${entry.language}`)).toEqual(['load-balancing/hi', 'load-balancing/te', 'load-balancing/en']);
    expect(filesIn('Approved')).toEqual([]);
    expect(filesIn('Posted')).toHaveLength(9);
    const manifest = loadManifest(WEEK)!;
    expect(manifest.slots.filter((slot) => slot.status === 'scheduled').map((slot) => slot.videoId)).toEqual([NEW_VIDEO_ID, NEW_VIDEO_ID, NEW_VIDEO_ID]);
    // Tuesday is not due yet, and it is not approved anyway.
    expect(manifest.slots.find((slot) => slot.id === '2026-12-01-1-en')!.status).toBe('review');
  });

  it('posts nothing twice: a second run uploads nothing', async () => {
    standardWeek();
    await publish();
    youtube.client.videos.insert.mockClear();
    const again = await publish({at: new Date('2026-11-29T12:41:00Z')});
    expect(again.uploaded).toEqual([]);
    expect(inserts()).toEqual([]);
    expect(loadLedger().published).toHaveLength(3);
  });

  it('never posts a video left in Review, and marks it missed when its time comes', async () => {
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Review'}]);
    const before = await publish();
    expect(before.uploaded).toEqual([]);
    // Monday 20:20 in Kolkata, ten minutes before its time.
    const at = await publish({at: new Date('2026-11-30T14:50:00Z')});
    expect(at.missed).toEqual(['2026-11-30-1-en']);
    expect(inserts()).toEqual([]);
    expect(loadManifest(WEEK)!.slots[0]!.status).toBe('missed');
    expect(fs.readFileSync(path.join(folderPath('Review', WEEK), '..', 'README.txt'), 'utf8')).toContain('missed its time, not posted');
  });

  it('posts a video the owner approves on the phone by moving only the .mp4, and takes its captions and record along', async () => {
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'hi', folder: 'Review'}]);
    moveByHand('2026-11-30 Mon 1 HI Load Balancing.mp4', 'Review', 'Approved');
    const summary = await publish();
    expect(summary.uploaded).toHaveLength(1);
    expect(youtube.state.captionBodies).toHaveLength(1);
    expect(filesIn('Review')).toEqual([]);
    expect(filesIn('Posted')).toEqual(['2026-11-30 Mon 1 HI Load Balancing.json', '2026-11-30 Mon 1 HI Load Balancing.mp4', '2026-11-30 Mon 1 HI Load Balancing.srt']);
  });

  it('does not upload again after a run that stopped right after an upload, and tidies its files into Posted', async () => {
    standardWeek();
    // The previous run uploaded Hindi and recorded it in the ledger, then stopped before anything else.
    saveLedger({published: [{topicId: 'load-balancing', language: 'hi', videoId: 'earlier', url: 'https://www.youtube.com/shorts/earlier', channelId: CHANNEL.id, privacyStatus: 'private', publishedAt: '2026-11-29T06:00:00.000Z'}]});
    const summary = await publish();
    expect(summary.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-te', '2026-11-30-1-en']);
    expect(loadManifest(WEEK)!.slots.find((slot) => slot.id === '2026-11-30-1-hi')).toMatchObject({status: 'scheduled', videoId: 'earlier'});
    expect(filesIn('Posted')).toContain('2026-11-30 Mon 1 HI Load Balancing.mp4');
  });

  it('finds the video on the channel by its title when the ledger lost it, instead of uploading it again', async () => {
    const week = makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    youtube.state.uploads = [{videoId: 'alreadyThere', title: week.slots[0]!.metadata!.title}];
    const summary = await publish();
    expect(inserts()).toEqual([]);
    expect(summary.uploaded).toEqual([{slotId: '2026-11-30-1-en', url: 'https://www.youtube.com/shorts/alreadyThere'}]);
    expect(loadLedger().published[0]!.videoId).toBe('alreadyThere');
  });

  it('puts an upload the week records back into the ledger', async () => {
    standardWeek();
    await publish();
    saveLedger({published: []});
    await publish({at: new Date('2026-11-29T12:41:00Z')});
    expect(loadLedger().published.map((entry) => entry.language).sort()).toEqual(['en', 'hi', 'te']);
    expect(lines.join('\n')).toMatch(/Added 3 uploads that the weeks record and the ledger did not/);
  });

  describe('refuses', () => {
    it('a file that is not the one that was made', async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      fs.writeFileSync(path.join(folderPath('Approved'), '2026-11-30 Mon 1 EN Load Balancing.mp4'), 'another video');
      const summary = await publish();
      expect(inserts()).toEqual([]);
      expect(summary.failures[0]!.message).toMatch(/is not the file that was made/);
      expect(loadLedger().published).toEqual([]);
    });

    it('a video made without a voice, which the 59-second gate cannot tell from one with', async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved', patch: {narrated: false}}]);
      const summary = await publish();
      expect(inserts()).toEqual([]);
      expect(verified).toEqual([]);
      expect(summary.failures[0]!.message).toMatch(/made without a voice-over \(a preview\), and a preview is never uploaded/);
    });

    it('a video that fails the 59-second gate', async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      const summary = await publish({deps: {verifyShort: async (file) => ({ok: false, file, checks: [{name: 'container duration', ok: false, expected: '59.000 s', actual: '58.900000 s'}], durationSeconds: 58.9, frames: 1767, integratedLufs: null, truePeakDb: null})}});
      expect(inserts()).toEqual([]);
      expect(summary.failures[0]!.message).toMatch(/fails verification[\s\S]*container duration/);
    });

    it('a video whose storyboard changed after it was made', async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      const edited = sampleStoryboard();
      edited.title = 'Load Balancers';
      project.writeStoryboard(edited);
      const summary = await publish();
      expect(inserts()).toEqual([]);
      expect(summary.failures[0]!.message).toMatch(/storyboard changed after the video was made[\s\S]*Run the weekly job for 2026-W49 again/);
      expect(loadManifest(WEEK)!.slots[0]!.lastError).toMatch(/storyboard changed/);
    });

    it('a channel whose id is not configured, without trying its other videos', async () => {
      config.youtube.channels.te.channelId = null;
      makeWeek(config, [
        {topicId: 'load-balancing', date: MONDAY, language: 'te', folder: 'Approved'},
        {topicId: 'caching', date: TUESDAY, language: 'te', folder: 'Approved'},
        {topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'},
      ]);
      const summary = await publish({at: new Date('2026-11-30T06:41:00Z')});
      expect(summary.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-en']);
      expect(summary.failures).toHaveLength(1);
      expect(summary.failures[0]!.message).toMatch(/youtube\.channels\.te\.channelId is not set/);
      expect(lines.join('\n')).toMatch(/\[2026-12-01-1-te\] not uploaded: youtube\.channels\.te\.channelId is not set/);
    });

    it('a language whose YouTube secrets are missing', async () => {
      standardWeek();
      const summary = await publish({deps: {env: {YT_CLIENT_ID: 'id', YT_CLIENT_SECRET: 'secret', YT_REFRESH_TOKEN_EN: 'en'}}});
      expect(summary.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-en']);
      expect(summary.failures.map((failure) => failure.slotId)).toEqual(['2026-11-30-1-hi', '2026-11-30-1-te']);
      expect(summary.failures[0]!.message).toMatch(/YT_REFRESH_TOKEN_HI/);
    });
  });

  describe('quota', () => {
    const uploadsToday = (count: number): Publication[] =>
      Array.from({length: count}, (_, index) => ({topicId: `old-${index}`, language: 'en', videoId: `v${index}`, url: 'u', channelId: CHANNEL.id, privacyStatus: 'private', publishedAt: '2026-11-29T06:00:00.000Z'}));

    it('stops cleanly before an upload the day\'s quota cannot hold, and the next day carries on', async () => {
      standardWeek();
      config.quota.uploadsPerDay = 2;
      saveLedger({published: uploadsToday(1)});
      const summary = await publish();
      expect(summary.uploaded).toHaveLength(1);
      expect(summary.failures).toEqual([]);
      expect(summary.quotaStopped).toMatch(/2 videos were uploaded today \(Pacific Time\)/);
      expect(lines.join('\n')).toMatch(/resets at midnight Pacific Time; the next run uploads the rest/);
      // After midnight Pacific (08:00 UTC), the rest goes up.
      const next = await publish({at: new Date('2026-11-29T08:41:00Z')});
      expect(next.uploaded).toHaveLength(2);
    });

    it('stops when YouTube says the quota is used up, and records what went up before', async () => {
      standardWeek();
      let calls = 0;
      youtube.client.videos.insert.mockImplementation(async (params) => {
        // Read the file to the end, as a real upload would, before answering.
        for await (const _chunk of params.media.body) {
          // drained
        }
        if (++calls === 2) throw apiError(403, 'quotaExceeded');
        youtube.state.inserted = params;
        return {data: {id: `vid${calls}`}};
      });
      const summary = await publish();
      expect(summary.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-hi']);
      expect(summary.quotaStopped).toBe('YouTube answered quotaExceeded');
      expect(calls).toBe(2);
      expect(loadLedger().published).toHaveLength(1);
    });
  });

  describe('after the publish time', () => {
    /** Monday 21:00 in Kolkata: all three of Monday's videos are past their time. */
    const EVENING = new Date('2026-11-30T15:30:00Z');

    it('records the videos that went public', async () => {
      standardWeek();
      await publish();
      youtube.state.status = {privacyStatus: 'public'};
      const summary = await publish({at: EVENING});
      expect(summary.checked.map((entry) => entry.status)).toEqual(['public', 'public', 'public']);
      expect(summary.failures).toEqual([]);
      expect(loadManifest(WEEK)!.slots.filter((slot) => slot.status === 'public')).toHaveLength(3);
    });

    it('fails loudly once, with what to do, when a scheduled video stayed private, and never uploads it again', async () => {
      standardWeek();
      await publish();
      youtube.client.videos.insert.mockClear();
      const summary = await publish({at: EVENING});
      expect(summary.failures.map((failure) => failure.stage)).toEqual(['check', 'check', 'check']);
      expect(summary.failures[0]!.message).toMatch(/still PRIVATE after its publish time[\s\S]*apply for the API compliance audit \(https:\/\/support\.google\.com\/youtube\/contact\/yt_api_form\)/);
      expect(inserts()).toEqual([]);
      // Reported once: the next run only warns.
      const again = await publish({at: new Date('2026-11-30T21:30:00Z')});
      expect(again.failures).toEqual([]);
      expect(lines.join('\n')).toMatch(/is still private after its time \(reported before\)/);
    });

    it('notices a video that is gone from YouTube, and does not upload it again', async () => {
      standardWeek();
      await publish();
      youtube.client.videos.list.mockImplementation(async () => ({data: {items: []}}));
      youtube.client.videos.insert.mockClear();
      const summary = await publish({at: EVENING});
      expect(summary.checked.map((entry) => entry.status)).toEqual(['removed', 'removed', 'removed']);
      expect(inserts()).toEqual([]);
    });
  });

  it('only says what it would upload in a dry run, and changes nothing', async () => {
    standardWeek();
    const before = fs.readFileSync(path.join(path.dirname(storyboardPath('x')), '..', 'weeks', `${WEEK}.json`), 'utf8');
    const summary = await publish({dryRun: true});
    expect(summary.due).toEqual(['2026-11-30-1-hi', '2026-11-30-1-te', '2026-11-30-1-en']);
    expect(inserts()).toEqual([]);
    expect(filesIn('Approved')).toHaveLength(9);
    expect(fs.readFileSync(path.join(path.dirname(storyboardPath('x')), '..', 'weeks', `${WEEK}.json`), 'utf8')).toBe(before);
    expect(lines.join('\n')).toMatch(/would upload Mon 30 Nov 19:00 HI Load Balancing/);
  });

  it('touches neither storage nor YouTube when nothing is due or waiting', async () => {
    const week = standardWeek();
    // Everything is posted, checked and public already.
    saveManifest({...week, slots: week.slots.map((slot) => ({...slot, status: 'skipped' as const}))});
    const summary = await publish({deps: {openStorage: () => {
      throw new Error('storage must not be opened');
    }}});
    expect(summary.failures).toEqual([]);
    expect(lines.join('\n')).toMatch(/Nothing to publish or check now/);
    expect(youtube.state.order).toEqual([]);
  });

  it('refuses to publish weeks in auto mode', async () => {
    standardWeek();
    config.mode = 'auto';
    const summary = await publish();
    expect(summary.failures[0]!.message).toMatch(/"mode": "auto"/);
    expect(inserts()).toEqual([]);
  });
});
