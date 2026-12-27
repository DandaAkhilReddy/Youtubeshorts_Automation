/**
 * Publishing approved videos, with the real uploader against the stand-in
 * YouTube client and the local storage backend. What matters: only Approved is
 * posted, nothing is posted twice, a file that is not the one made is refused,
 * quota is respected, and a video that did not go public is reported loudly.
 */
import fs from 'node:fs';
import path from 'node:path';
import type {youtube_v3} from '@googleapis/youtube';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {Config} from '../../src/pipeline/config';
import {storyboardPath} from '../../src/pipeline/paths';
import {runPublish, type PublishRunOptions} from '../../src/pipeline/publisher';
import {loadLedger, saveLedger, type Publication} from '../../src/pipeline/topics';
import {loadManifest, manifestPath, saveManifest, serializeManifest} from '../../src/schedule/manifest';
import {LEASE_FOLDER} from '../../src/storage/lease';
import {LocalStorage} from '../../src/storage/local';
import {StorageError, type Storage} from '../../src/storage/types';
import type {ScheduleApi} from '../../src/youtube/visibility';
import {CHANNEL, NEW_VIDEO_ID, apiError, fakeYoutube} from '../youtube/fake';
import {fakeStages, sampleStoryboard, scratchProject, type ScratchProject} from './project';
import {WEEK, filesIn, folderPath, makeWeek, moveByHand, storageRoot, weekConfig} from './weekFixture';

/** Sunday 29 November, 12:11 in Kolkata: Monday's videos are 31 to 33 hours away, Tuesday's more than two days. */
const SUNDAY = new Date('2026-11-29T06:41:00Z');
const ENV = {YT_CLIENT_ID: 'id', YT_CLIENT_SECRET: 'secret', YT_REFRESH_TOKEN_EN: 'en', YT_REFRESH_TOKEN_HI: 'hi', YT_REFRESH_TOKEN_TE: 'te'};

let project: ScratchProject;
let config: Config;
let youtube: ReturnType<typeof fakeYoutube>;
let lines: string[];
let verified: string[];

/** What videos.update was sent, in order. */
let updates: youtube_v3.Schema$VideoStatus[];

/** The stand-in channel, also able to change a video's schedule the way videos.update does. */
function withScheduling(fake: ReturnType<typeof fakeYoutube>) {
  const update = vi.fn<ScheduleApi['videos']['update']>(async (params) => {
    const sent = params.requestBody.status ?? {};
    updates.push(sent);
    fake.state.status = {...fake.state.status, privacyStatus: sent.privacyStatus ?? undefined, publishAt: sent.publishAt ?? undefined};
    return {data: {id: params.requestBody.id, status: fake.readBack().status}};
  });
  Object.assign(fake.client.videos, {update});
  return update;
}

beforeEach(() => {
  project = scratchProject();
  config = weekConfig(project.config, CHANNEL.id);
  youtube = fakeYoutube();
  updates = [];
  withScheduling(youtube);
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

  it("uploads a video narrated in a cloned voice with YouTube's synthetic content label, whatever the config says", async () => {
    makeWeek(config, [
      {topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved', patch: {clonedVoice: true}},
      {topicId: 'load-balancing', date: MONDAY, language: 'hi', folder: 'Approved'},
    ]);
    expect(config.youtube.containsSyntheticMedia).toBe(false);
    const summary = await publish();
    expect(summary.failures).toEqual([]);
    expect(inserts().map((params) => [params.requestBody.snippet?.defaultLanguage, params.requestBody.status?.containsSyntheticMedia])).toEqual([
      ['hi', false],
      ['en', true],
    ]);
    expect(lines).toContain("[2026-11-30-1-en] narrated in a voice marked as a clone, so it goes up with YouTube's altered or synthetic content label.");
  });

  it('labels a video whose voice was marked as a clone after its week was made', async () => {
    // A record from before voices could be marked: the publisher asks the config as it is now.
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'te', folder: 'Approved'}]);
    config.voice.voices.te = {...config.voice.voices.te, clone: true};
    const summary = await publish();
    expect(summary.failures).toEqual([]);
    expect(inserts().map((params) => params.requestBody.status?.containsSyntheticMedia)).toEqual([true]);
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

  it('uploads a video whose storyboard changed since only in another language\'s script', async () => {
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    // A later week tightened the Hindi narration of the same topic.
    const edited = sampleStoryboard();
    edited.scenes[0]!.narration.hi = `${edited.scenes[0]!.narration.hi!} `;
    project.writeStoryboard(edited);
    const summary = await publish();
    expect(summary.failures).toEqual([]);
    expect(summary.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-en']);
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

    it('a file as long as a 3-minute Short, saying that the publish job does not post that format', async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      const summary = await publish({deps: {verifyShort: async (file) => ({ok: false, file, checks: [{name: 'container duration', ok: false, expected: '59.000 s', actual: '167.966667 s'}], durationSeconds: 167.966667, frames: 5039, integratedLufs: null, truePeakDb: null})}});
      expect(inserts()).toEqual([]);
      expect(summary.failures[0]!.message).toMatch(/fails verification[\s\S]*container duration[\s\S]*It is 168\.0 s long\. If it is a 3-minute Short: the publish job posts 59-second Shorts only[\s\S]*the owner uploads those by hand for now/);
      // A file a little off 59 s is a broken 59-second Short, and is not called anything else.
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      const short = await publish({deps: {verifyShort: async (file) => ({ok: false, file, checks: [{name: 'container duration', ok: false, expected: '59.000 s', actual: '58.900000 s'}], durationSeconds: 58.9, frames: 1767, integratedLufs: null, truePeakDb: null})}});
      expect(short.failures[0]!.message).not.toMatch(/3-minute Short/);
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

    it('a video drawn in another template, or with other burned-in captions, than the channel has now', async () => {
      makeWeek(config, [
        {topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved', patch: {template: 'paper'}},
        {topicId: 'load-balancing', date: MONDAY, language: 'hi', folder: 'Approved', patch: {burnCaptions: true}},
        {topicId: 'load-balancing', date: MONDAY, language: 'te', folder: 'Approved'},
      ]);
      const summary = await publish();
      expect(summary.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-te']);
      const why = (slotId: string): string => summary.failures.find((failure) => failure.slotId === slotId)?.message ?? '';
      expect(why('2026-11-30-1-en')).toMatch(/drawn in the "paper" template and the channel now uses "sketch"/);
      expect(why('2026-11-30-1-hi')).toMatch(/made with burned-in captions, and the channel has them off now \(brand\.burnCaptions\)\. Run the weekly job for 2026-W49 again/);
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

  describe('when the owner changes their mind after the upload', () => {
    const MP4 = '2026-11-30 Mon 1 EN Load Balancing.mp4';
    const FILES = ['2026-11-30 Mon 1 EN Load Balancing.json', MP4, '2026-11-30 Mon 1 EN Load Balancing.srt'];
    const uploadMonday = async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      expect((await publish()).uploaded).toHaveLength(1);
      lines = [];
    };

    it('takes a video moved from Posted to Skipped off YouTube\'s schedule before its time, and leaves its files where the owner put them', async () => {
      await uploadMonday();
      moveByHand(MP4, 'Posted', 'Skipped');
      const later = await publish({at: new Date('2026-11-29T12:41:00Z')});
      expect(later.failures).toEqual([]);
      expect(later.withdrawn).toEqual(['2026-11-30-1-en']);
      expect(updates).toEqual([expect.objectContaining({privacyStatus: 'private'})]);
      expect(updates[0]!.publishAt).toBeUndefined();
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('withdrawn');
      expect(lines.join('\n')).toMatch(/you moved it out of Approved, so it was taken off YouTube's schedule\. It stays private there and does not go public at 2026-11-30 20:30/);
      // Its captions and record followed the .mp4; nothing went back to Posted.
      expect(filesIn('Skipped')).toEqual(FILES);
      expect(filesIn('Posted')).toEqual([]);
      // After its time: not uploaded again, not moved back, not reported as a video that failed to go public.
      youtube.client.videos.insert.mockClear();
      const after = await publish({at: new Date('2026-11-30T18:41:00Z')});
      expect(after.failures).toEqual([]);
      expect(inserts()).toEqual([]);
      expect(filesIn('Skipped')).toEqual(FILES);
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('withdrawn');
    });

    it('takes it off just the same when it is moved back to Review', async () => {
      await uploadMonday();
      moveByHand(MP4, 'Posted', 'Review');
      expect((await publish({at: new Date('2026-11-29T12:41:00Z')})).withdrawn).toEqual(['2026-11-30-1-en']);
    });

    it('schedules it again when the owner moves it back to Approved in time, without a second upload', async () => {
      await uploadMonday();
      moveByHand(MP4, 'Posted', 'Skipped');
      await publish({at: new Date('2026-11-29T12:41:00Z')});
      moveByHand(MP4, 'Skipped', 'Approved');
      const again = await publish({at: new Date('2026-11-29T18:41:00Z')});
      expect(again.failures).toEqual([]);
      expect(again.rescheduled).toEqual(['2026-11-30-1-en']);
      expect(updates.at(-1)).toMatchObject({privacyStatus: 'private', publishAt: '2026-11-30T15:00:00.000Z'});
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('scheduled');
      expect(filesIn('Posted')).toEqual(FILES);
      expect(inserts()).toHaveLength(1);
    });

    it('takes a video uploaded before its slot was kept free off its schedule, also when its files stay in Posted, and keeps it off', async () => {
      await uploadMonday();
      // The owner keeps Monday's English slot free for a video of their own after this one went up, and moves nothing.
      config.schedule.reserved = [{weekday: 'monday', languages: ['en'], note: 'on-camera video'}];
      const later = await publish({at: new Date('2026-11-29T12:41:00Z')});
      expect(later.failures).toEqual([]);
      expect(later.withdrawn).toEqual(['2026-11-30-1-en']);
      expect(updates).toEqual([expect.objectContaining({privacyStatus: 'private'})]);
      expect(updates[0]!.publishAt).toBeUndefined();
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('withdrawn');
      expect(lines.join('\n')).toMatch(/the slot is kept free for on-camera video \(schedule\.reserved\), so it was taken off YouTube's schedule\. It stays private there and does not go public at 2026-11-30 20:30/);
      expect(fs.readFileSync(path.join(storageRoot(), WEEK, 'README.txt'), 'utf8')).toContain(
        'KEPT FREE FOR YOUR OWN VIDEOS (nothing is made or posted in these slots)\nMon 30 Nov 20:30  EN  on-camera video: a video of the series was uploaded here before the slot was kept free; taken off its schedule; private on YouTube',
      );
      // Back in Approved while the slot is still kept free: it stays off YouTube's schedule.
      moveByHand(MP4, 'Posted', 'Approved');
      const again = await publish({at: new Date('2026-11-29T18:41:00Z')});
      expect(again.failures).toEqual([]);
      expect(again.rescheduled).toEqual([]);
      expect(updates).toHaveLength(1);
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('withdrawn');
    });

    it('takes it off when the owner keeps its slot free and moves it to Skipped, as week skip promises', async () => {
      await uploadMonday();
      config.schedule.reserved = [{weekday: 'monday', languages: ['en'], note: 'on-camera video'}];
      moveByHand(MP4, 'Posted', 'Skipped');
      const later = await publish({at: new Date('2026-11-29T12:41:00Z')});
      expect(later.failures).toEqual([]);
      expect(later.withdrawn).toEqual(['2026-11-30-1-en']);
      expect(updates).toHaveLength(1);
      // The files of a slot kept free for the owner are left where they are.
      expect(filesIn('Skipped')).toEqual([MP4]);
    });

    it('takes a video off its schedule at once when it is moved out of Approved while it is uploading', async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      const original = youtube.client.videos.insert.getMockImplementation()!;
      youtube.client.videos.insert.mockImplementation(async (params, options) => {
        // The owner, on the phone, at that moment.
        moveByHand(MP4, 'Approved', 'Skipped');
        return original(params, options);
      });
      const run = await publish();
      expect(run.failures).toEqual([]);
      expect(run.uploaded).toHaveLength(1);
      expect(run.withdrawn).toEqual(['2026-11-30-1-en']);
      expect(updates).toHaveLength(1);
      expect(loadLedger().published).toHaveLength(1);
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('withdrawn');
      expect(filesIn('Skipped')).toEqual(FILES);
      expect(filesIn('Posted')).toEqual([]);
      expect(lines.join('\n')).toMatch(/moved out of Approved while it was uploading, so it was taken off YouTube's schedule at once/);
    });

    it('takes it off its schedule also when the upload ended in an error after the video reached YouTube', async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      const original = youtube.client.videos.insert.getMockImplementation()!;
      youtube.client.videos.insert.mockImplementation(async (params, options) => {
        moveByHand(MP4, 'Approved', 'Skipped');
        return original(params, options);
      });
      // Every read of the video fails after the insert: the uploader reports the video id it has.
      youtube.client.videos.list.mockRejectedValue(apiError(500, 'backendError'));
      const setPublishTime = vi.fn(async () => ({privacyStatus: 'private', publishAt: null, changed: true, tooLate: false}));
      const run = await publish({deps: {setPublishTime}});
      expect(run.failures[0]!.message).toMatch(/The video is on YouTube/);
      expect(setPublishTime.mock.calls.map((call: unknown[]) => call.slice(1, 3))).toEqual([[NEW_VIDEO_ID, null]]);
      expect(run.withdrawn).toEqual(['2026-11-30-1-en']);
      expect(loadManifest(WEEK)!.slots[0]).toMatchObject({status: 'withdrawn', videoId: NEW_VIDEO_ID});
      expect(filesIn('Skipped')).toEqual(FILES);
      expect(filesIn('Posted')).toEqual([]);
    });

    it('does not upload a video moved out of Approved while it was being checked', async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      const summary = await publish({
        deps: {
          verifyShort: async (file, options) => {
            moveByHand(MP4, 'Approved', 'Skipped');
            return fakeStages().stages.verifyShort(file, options);
          },
        },
      });
      expect(inserts()).toEqual([]);
      expect(summary.uploaded).toEqual([]);
      expect(loadLedger().published).toEqual([]);
      expect(lines.join('\n')).toMatch(/not uploaded: its \.mp4 left Approved while this run was checking it \(it is in Skipped now\)/);
    });

    it('fails loudly, with its time and the Studio link, when the video cannot be taken off its schedule', async () => {
      await uploadMonday();
      moveByHand(MP4, 'Posted', 'Skipped');
      (youtube.client.videos as unknown as ScheduleApi['videos'] & {update: ReturnType<typeof vi.fn>}).update.mockRejectedValue(apiError(403, 'forbidden'));
      const later = await publish({at: new Date('2026-11-29T12:41:00Z')});
      expect(later.failures.map((failure) => failure.stage)).toEqual(['schedule']);
      expect(later.failures[0]!.message).toMatch(/could not be taken off YouTube's schedule, so it goes public at 2026-11-30 20:30 unless you set it to Private in YouTube Studio: https:\/\/studio\.youtube\.com\/video\/newVideo001\/edit/);
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('scheduled');
    });

    it('leaves a video whose .mp4 was deleted after its upload on its schedule, and fails once to say so with its time and the Studio link', async () => {
      await uploadMonday();
      fs.rmSync(path.join(folderPath('Posted'), MP4));
      const before = await publish({at: new Date('2026-11-29T12:41:00Z')});
      expect(before.withdrawn).toEqual([]);
      expect(updates).toEqual([]);
      expect(before.failures.map((failure) => failure.stage)).toEqual(['schedule']);
      expect(before.failures[0]!.message).toMatch(
        /its \.mp4 is in none of the week's folders \(deleted\?\), but the video is on YouTube and still goes public at 2026-11-30 20:30: deleting its files does not take it off YouTube's schedule\. [\s\S]*put the \.mp4 in Skipped[\s\S]*https:\/\/studio\.youtube\.com\/video\/newVideo001\/edit/,
      );
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('scheduled');
      // Said once: a later run before its time only notes it.
      lines = [];
      expect((await publish({at: new Date('2026-11-29T18:41:00Z')})).failures).toEqual([]);
      expect(lines.join('\n')).toMatch(/its \.mp4 is still in none of the week's folders, and it goes public at 2026-11-30 20:30 \(said before\)/);
      // After its time it is checked like any other upload, and nothing more is said: a file deleted then is tidied away.
      youtube.state.status = {privacyStatus: 'public'};
      expect((await publish({at: new Date('2026-11-30T18:41:00Z')})).failures).toEqual([]);
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('public');
    });

    it('follows the same rule for an .mp4 deleted while its video was uploading', async () => {
      makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
      const original = youtube.client.videos.insert.getMockImplementation()!;
      youtube.client.videos.insert.mockImplementation(async (params, options) => {
        fs.rmSync(path.join(folderPath('Approved'), MP4));
        return original(params, options);
      });
      const run = await publish();
      expect(run.uploaded).toHaveLength(1);
      expect(run.withdrawn).toEqual([]);
      expect(updates).toEqual([]);
      expect(run.failures.map((failure) => failure.stage)).toEqual(['schedule']);
      expect(run.failures[0]!.message).toMatch(/its \.mp4 is in none of the week's folders \(deleted\?\), but the video is on YouTube and still goes public at 2026-11-30 20:30/);
      expect(loadManifest(WEEK)!.slots[0]).toMatchObject({status: 'scheduled', videoId: NEW_VIDEO_ID});
      // Its captions and record go where the uploaded videos are, and the next run does not say it again.
      expect(filesIn('Posted')).toEqual(['2026-11-30 Mon 1 EN Load Balancing.json', '2026-11-30 Mon 1 EN Load Balancing.srt']);
      expect((await publish({at: new Date('2026-11-29T12:41:00Z')})).failures).toEqual([]);
    });

    it('says loudly, once, that a video went public in a slot kept free for the owner after the last run before its time', async () => {
      await uploadMonday();
      config.schedule.reserved = [{weekday: 'monday', languages: ['en'], note: 'on-camera video'}];
      youtube.state.status = {privacyStatus: 'public'};
      const after = await publish({at: new Date('2026-11-30T18:41:00Z')});
      expect(after.failures.map((failure) => failure.stage)).toEqual(['check']);
      expect(after.failures[0]!.message).toMatch(/went public at its time, and its slot is kept free for on-camera video now \(schedule\.reserved\)[\s\S]*If you kept it free before then[\s\S]*https:\/\/studio\.youtube\.com\/video\/newVideo001\/edit/);
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('public');
      expect((await publish({at: new Date('2026-11-30T23:41:00Z')})).failures).toEqual([]);
    });

    it('does not tell a slot kept free only after its video went public from one kept free too late, and says what to do in either case', async () => {
      // Monday's video went public at 20:30 as planned. Only then did the owner keep Mondays free from now on: the
      // next run sees the same week, YouTube and config as if the slot had been kept free just before 20:30.
      await uploadMonday();
      youtube.state.status = {privacyStatus: 'public'};
      config.schedule.reserved = [{weekday: 'monday', languages: ['en'], note: 'on-camera video'}];
      const tuesday = await publish({at: new Date('2026-11-30T18:41:00Z')});
      expect(tuesday.failures.map((failure) => failure.stage)).toEqual(['check']);
      const said = tuesday.failures[0]!.message;
      expect(said).toMatch(/went public at its time, and its slot is kept free for on-camera video now \(schedule\.reserved\)\. If you kept it free only after its time, there is nothing to do\./);
      expect(said).toMatch(/If you kept it free before then[\s\S]*set it to Private or delete it in YouTube Studio: https:\/\/studio\.youtube\.com\/video\/newVideo001\/edit/);
      // It asserts no cause the run cannot know.
      expect(said).not.toMatch(/but its slot is kept free/);
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('public');
      expect((await publish({at: new Date('2026-11-30T23:41:00Z')})).failures).toEqual([]);
    });

    it('keeps the alarm for a video YouTube left private after its time when its slot was kept free afterwards, and says it once', async () => {
      // YouTube did not publish Monday's video (an unaudited API project), and the owner kept Mondays free after its time.
      await uploadMonday();
      config.schedule.reserved = [{weekday: 'monday', languages: ['en'], note: 'on-camera video'}];
      const tuesday = await publish({at: new Date('2026-11-30T18:41:00Z')});
      expect(tuesday.failures.map((failure) => failure.stage)).toEqual(['check']);
      const said = tuesday.failures[0]!.message;
      expect(said).toMatch(/still private on YouTube after its time, and its slot is kept free for on-camera video now \(schedule\.reserved\), so it is left as it is\. If you kept the slot free before its time, there is nothing to do\. If you kept it free only after its time and meant the video to go out: https:\/\/www\.youtube\.com\/shorts\/newVideo001 is still PRIVATE/);
      expect(said).toMatch(/still PRIVATE after its publish time[\s\S]*apply for the API compliance audit/);
      // Recorded as taken off, so later runs neither check it again nor say it again.
      expect(loadManifest(WEEK)!.slots[0]!.status).toBe('withdrawn');
      expect((await publish({at: new Date('2026-11-30T23:41:00Z')})).failures).toEqual([]);
    });

    it('says loudly, once, that a video moved to Skipped too late went public anyway', async () => {
      await uploadMonday();
      moveByHand(MP4, 'Posted', 'Skipped');
      youtube.state.status = {privacyStatus: 'public'};
      const after = await publish({at: new Date('2026-11-30T18:41:00Z')});
      expect(after.failures.map((failure) => failure.stage)).toEqual(['check']);
      expect(after.failures[0]!.message).toMatch(/went public at its time, but its \.mp4 is now in Skipped[\s\S]*https:\/\/studio\.youtube\.com\/video\/newVideo001\/edit/);
      expect(filesIn('Skipped')).toContain(MP4);
      expect((await publish({at: new Date('2026-11-30T23:41:00Z')})).failures).toEqual([]);
    });
  });

  it('lets only one of two publish runs that start together upload, wherever they run', async () => {
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    const elsewhere = fakeYoutube();
    withScheduling(elsewhere);
    const [onGithub, onComputer] = await Promise.all([
      publish({deps: {env: {...ENV, GITHUB_RUN_ID: '42', GITHUB_RUN_ATTEMPT: '1'}}}),
      publish({deps: {youtube: {client: elsewhere.client, sleep: elsewhere.deps.sleep}}}),
    ]);
    const count = () => youtube.client.videos.insert.mock.calls.length + elsewhere.client.videos.insert.mock.calls.length;
    expect(count()).toBeLessThanOrEqual(1);
    for (const run of [onGithub, onComputer]) {
      if (run.uploaded.length === 0) expect(run.failures.map((failure) => failure.message).join('\n')).toMatch(/Another publish run is going \((GitHub run 42|a run on a computer)/);
    }
    // The lease is free again afterwards, and whatever was left goes up once.
    await publish({at: new Date('2026-11-29T06:50:00Z')});
    expect(count()).toBe(1);
    expect(loadLedger().published).toHaveLength(1);
    expect(fs.readdirSync(path.join(storageRoot(), LEASE_FOLDER))).toEqual([]);
  });

  it('reads the weeks again once it holds the lease, so a run that waited for another keeps that run\'s upload', async () => {
    const made = makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    const repoBefore = fs.readFileSync(manifestPath(WEEK), 'utf8');
    const local = (): Storage => new LocalStorage(storageRoot());
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let reach: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => (reach = resolve));
    // Run B, on GitHub: it reads the weeks, then its first write to the lease folder waits until run A has finished.
    const slow = (): Storage => {
      const inner = local();
      let first = true;
      return new Proxy(inner, {
        get(target, property, receiver) {
          if (property === 'writeText') {
            return async (folder: string, name: string, text: string) => {
              if (folder === LEASE_FOLDER && first) {
                first = false;
                reach();
                await gate;
              }
              return target.writeText(folder, name, text);
            };
          }
          const value = Reflect.get(target, property, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    };
    const github = fakeYoutube();
    withScheduling(github);
    const linesB: string[] = [];
    const runB = runPublish({
      config,
      dryRun: false,
      log: (line) => linesB.push(line),
      now: () => new Date('2026-11-29T06:41:30Z'),
      deps: {env: {...ENV, GITHUB_RUN_ID: '900'}, openStorage: slow, youtube: {client: github.client, sleep: github.deps.sleep}, verifyShort: async (file, options) => fakeStages().stages.verifyShort(file, options)},
    });
    await reached;
    // Run A, on the owner's computer, uploads Monday's English video; its ledger and repository copy stay on that computer.
    expect((await publish({deps: {openStorage: local}})).uploaded).toHaveLength(1);
    saveLedger({published: []});
    fs.writeFileSync(manifestPath(WEEK), repoBefore);
    github.state.uploads = [{videoId: NEW_VIDEO_ID, title: made.slots[0]!.metadata!.title}];
    release();
    const b = await runB;
    expect(b.failures).toEqual([]);
    expect(b.uploaded).toEqual([]);
    expect(linesB.join('\n')).not.toMatch(/approved -> skipped|never uploaded/);
    // B records A's upload everywhere it writes: storage, its repository copy and its ledger.
    expect(JSON.parse(fs.readFileSync(path.join(storageRoot(), WEEK, 'week.json'), 'utf8')).slots[0]).toMatchObject({status: 'scheduled', videoId: NEW_VIDEO_ID});
    expect(loadManifest(WEEK)!.slots[0]).toMatchObject({status: 'scheduled', videoId: NEW_VIDEO_ID});
    expect(loadLedger().published.map((entry) => entry.videoId)).toEqual([NEW_VIDEO_ID]);
    // So the owner's skip that follows is honoured.
    moveByHand('2026-11-30 Mon 1 EN Load Balancing.mp4', 'Posted', 'Skipped');
    expect((await publish({at: new Date('2026-11-29T12:41:00Z')})).withdrawn).toEqual(['2026-11-30-1-en']);
  });

  it('refuses to start while another run holds the lease, and says until when', async () => {
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    fs.mkdirSync(path.join(storageRoot(), LEASE_FOLDER), {recursive: true});
    fs.writeFileSync(path.join(storageRoot(), LEASE_FOLDER, '20261129T070000Z-github-77-1.lock'), '{}');
    const summary = await publish();
    expect(inserts()).toEqual([]);
    expect(summary.failures[0]!.message).toMatch(/Another publish run is going \(GitHub run 77, until 12:30 at the latest\), so this one uploaded nothing/);
    // A lease left by a run that died runs out.
    expect((await publish({at: new Date('2026-11-29T07:01:00Z')})).uploaded).toHaveLength(1);
  });

  it('uploads nothing more once its lease has run out, as on a computer that slept', async () => {
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    let time = SUNDAY.getTime();
    const run = await publish({
      now: () => new Date(time),
      deps: {
        verifyShort: async (file, options) => {
          time += 31 * 60_000;
          return fakeStages().stages.verifyShort(file, options);
        },
      },
    });
    expect(inserts()).toEqual([]);
    expect(run.failures[0]!.message).toMatch(/this run's lease ran out while the video was being checked, so it uploads nothing more/);
  });

  it('records an upload that reached YouTube but ended in an error, so it is never uploaded again and is checked at its time', async () => {
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    // Every read of the video fails after the insert: the uploader reports the video id it has.
    youtube.client.videos.list.mockRejectedValue(apiError(500, 'backendError'));
    const run = await publish();
    expect(inserts()).toHaveLength(1);
    expect(run.uploaded).toEqual([]);
    expect(run.failures[0]!.message).toMatch(/The video is on YouTube \(https:\/\/www\.youtube\.com\/shorts\/newVideo001\)\. It is recorded in the ledger, so it is never uploaded again/);
    expect(loadLedger().published).toEqual([expect.objectContaining({topicId: 'load-balancing', language: 'en', videoId: NEW_VIDEO_ID, privacyStatus: 'unknown'})]);
    expect(loadManifest(WEEK)!.slots[0]).toMatchObject({status: 'scheduled', videoId: NEW_VIDEO_ID});
    expect(filesIn('Posted')).toHaveLength(3);
    // After its time it is looked at on YouTube, not marked missed.
    youtube.client.videos.list.mockReset();
    youtube.client.videos.list.mockImplementation(async () => ({data: {items: [youtube.readBack()]}}));
    youtube.state.status = {privacyStatus: 'public'};
    const later = await publish({at: new Date('2026-11-30T18:41:00Z')});
    expect(later.missed).toEqual([]);
    expect(later.checked).toEqual([{slotId: '2026-11-30-1-en', status: 'public'}]);
    expect(inserts()).toHaveLength(1);
  });

  it('reports an upload YouTube rejected after it was scheduled, without the advice meant for a video held private', async () => {
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    await publish();
    youtube.state.status = {uploadStatus: 'rejected', rejectionReason: 'duplicate'};
    const after = await publish({at: new Date('2026-11-30T15:30:00Z')});
    expect(after.failures[0]!.message).toMatch(/YouTube shows the upload as rejected, so it never went out/);
    expect(after.failures[0]!.message).not.toMatch(/compliance audit/);
    expect(loadManifest(WEEK)!.slots[0]!.status).toBe('removed');
  });

  it('publishes a week only storage knows, because the weekly run could not record it in the repository', async () => {
    const made = makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    fs.writeFileSync(path.join(storageRoot(), WEEK, 'week.json'), serializeManifest(made));
    fs.rmSync(manifestPath(WEEK));
    saveManifest({...made, week: '2026-W48', firstDay: '2026-11-23', lastDay: '2026-11-29', slots: []});
    const run = await publish();
    expect(run.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-en']);
    expect(loadManifest(WEEK)!.slots[0]!.status).toBe('scheduled');
  });

  it('publishes a video storage shows made and approved while the repository still has only its plan', async () => {
    const made = makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    fs.writeFileSync(path.join(storageRoot(), WEEK, 'week.json'), serializeManifest(made));
    const plannedOnly = made.slots.map((slot) => ({...slot, status: 'planned' as const, videoSha256: null, metadata: null, storyboardSha256: null, template: null, narrated: false, hasCaptions: false, producedAt: null, attempts: 0}));
    saveManifest({...made, slots: plannedOnly, updatedAt: '2026-11-27T15:40:00.000Z'});
    expect((await publish()).uploaded).toHaveLength(1);
  });

  it('writes nothing when a run changes nothing, so an idle run leaves no commit behind', async () => {
    makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Review'}]);
    await publish();
    const files = [manifestPath(WEEK), path.join(storageRoot(), WEEK, 'week.json'), path.join(storageRoot(), WEEK, 'README.txt')];
    const before = files.map((file) => fs.readFileSync(file, 'utf8'));
    await publish({at: new Date('2026-11-29T12:41:00Z')});
    expect(files.map((file) => fs.readFileSync(file, 'utf8'))).toEqual(before);
  });

  it('never uploads or moves a video in a slot kept free for the owner, and says in README.txt whose it is', async () => {
    makeWeek(config, [
      {topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'},
      {topicId: 'load-balancing', date: MONDAY, language: 'hi', folder: 'Approved'},
    ]);
    config.schedule.reserved = [{weekday: 'monday', languages: ['en'], note: 'on-camera video'}];
    const summary = await publish();
    expect(summary.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-hi']);
    expect(filesIn('Approved')).toEqual(['2026-11-30 Mon 1 EN Load Balancing.json', '2026-11-30 Mon 1 EN Load Balancing.mp4', '2026-11-30 Mon 1 EN Load Balancing.srt']);
    expect(loadManifest(WEEK)!.slots.find((slot) => slot.id === '2026-11-30-1-en')!.status).toBe('reserved');
    expect(fs.readFileSync(path.join(storageRoot(), WEEK, 'README.txt'), 'utf8')).toContain('KEPT FREE FOR YOUR OWN VIDEOS (nothing is made or posted in these slots)\nMon 30 Nov 20:30  EN  on-camera video');
  });

  it('moves the captions and record after an .mp4 the owner moved on the phone', async () => {
    makeWeek(config, [
      {topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'},
      {topicId: 'caching', date: TUESDAY, language: 'en', folder: 'Review'},
    ]);
    moveByHand('2026-12-01 Tue 1 EN Caching.mp4', 'Review', 'Skipped');
    await publish();
    expect(filesIn('Skipped')).toEqual(['2026-12-01 Tue 1 EN Caching.json', '2026-12-01 Tue 1 EN Caching.mp4', '2026-12-01 Tue 1 EN Caching.srt']);
    expect(filesIn('Review')).toEqual([]);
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

  it('touches neither YouTube nor the week\'s record when nothing is due or waiting', async () => {
    const week = standardWeek();
    // Nothing is waiting: everything is skipped.
    saveManifest({...week, slots: week.slots.map((slot) => ({...slot, status: 'skipped' as const}))});
    const recorded = fs.readFileSync(manifestPath(WEEK), 'utf8');
    const summary = await publish();
    expect(summary.failures).toEqual([]);
    expect(lines.join('\n')).toMatch(/Nothing to publish or check now/);
    expect(youtube.state.order).toEqual([]);
    expect(fs.readFileSync(manifestPath(WEEK), 'utf8')).toBe(recorded);
    expect(fs.existsSync(path.join(storageRoot(), WEEK, 'week.json'))).toBe(false);
    expect(fs.existsSync(path.join(storageRoot(), LEASE_FOLDER))).toBe(false);
  });

  it('publishes the first week when only storage has its record and the repository has no week record at all', async () => {
    // The very first weekly run could not push its commit: weekly.yml says the next run picks the week up from storage.
    const made = makeWeek(config, [{topicId: 'load-balancing', date: MONDAY, language: 'en', folder: 'Approved'}]);
    fs.writeFileSync(path.join(storageRoot(), WEEK, 'week.json'), serializeManifest(made));
    fs.rmSync(manifestPath(WEEK));
    expect(fs.readdirSync(path.dirname(manifestPath(WEEK)))).toEqual([]);
    const run = await publish();
    expect(run.failures).toEqual([]);
    expect(run.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-en']);
    // And it is recorded in the repository, for the workflow to commit.
    expect(loadManifest(WEEK)!.slots[0]).toMatchObject({status: 'scheduled', videoId: NEW_VIDEO_ID});
  });

  it('does nothing before the first week is made, quietly when storage is not set up or has no week either', async () => {
    const notSetUp = await publish({
      deps: {
        openStorage: () => {
          throw new StorageError('Cannot open OneDrive: ONEDRIVE_CLIENT_ID, ONEDRIVE_REFRESH_TOKEN are not set (storage.onedrive.auth is "delegated").', {reason: 'missing-secrets'});
        },
      },
    });
    expect(notSetUp.failures).toEqual([]);
    expect(lines.join('\n')).toMatch(/no week has been made yet \(content\/weeks has no week record\), and storage is not set up to look for one: Cannot open OneDrive/);
    lines = [];
    const empty = await publish();
    expect(empty.failures).toEqual([]);
    expect(lines.join('\n')).toMatch(/Nothing to publish or check now \(weeks looked at: .*; none of them has a plan\)/);
    expect(youtube.state.order).toEqual([]);
    // Storage that is set up but cannot be used is said, as it would be with a week record.
    const broken = await publish({
      deps: {
        openStorage: () => {
          throw new StorageError('The OneDrive sign-in has expired.', {reason: 'expired'});
        },
      },
    });
    expect(broken.failures.map((failure) => failure.stage)).toEqual(['storage']);
  });

  it('refuses to publish weeks in auto mode', async () => {
    standardWeek();
    config.mode = 'auto';
    const summary = await publish();
    expect(summary.failures[0]!.message).toMatch(/"mode": "auto"/);
    expect(inserts()).toEqual([]);
  });
});
