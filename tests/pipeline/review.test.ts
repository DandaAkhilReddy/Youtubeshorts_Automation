/**
 * Approving and skipping from a terminal or through Claude: the same moves the
 * owner makes on a phone, on the local storage backend.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {Config} from '../../src/pipeline/config';
import {decideSlots, recordOwnVideo, weekStatus} from '../../src/pipeline/review';
import {loadOwnVideos, saveLedger} from '../../src/pipeline/topics';
import {loadManifest} from '../../src/schedule/manifest';
import {scratchProject, type ScratchProject} from './project';
import {WEEK, filesIn, makeWeek, moveByHand, storageRoot, weekConfig} from './weekFixture';

/** Saturday 28 November, 12:00 in Kolkata: the owner reviews week 49. */
const SATURDAY = new Date('2026-11-28T06:30:00Z');

let project: ScratchProject;
let config: Config;

beforeEach(() => {
  project = scratchProject();
  config = weekConfig(project.config, 'UC_channel');
  makeWeek(config, [
    {topicId: 'load-balancing', date: '2026-11-30', language: 'en', folder: 'Review'},
    {topicId: 'load-balancing', date: '2026-11-30', language: 'hi', folder: 'Review'},
    {topicId: 'caching', date: '2026-12-01', language: 'en', folder: 'Review'},
    {topicId: 'caching', date: '2026-12-01', language: 'hi', folder: null, patch: {status: 'planned', videoSha256: null, metadata: null}},
  ]);
});
afterEach(() => project.remove());

const decide = (decision: 'approve' | 'skip', selectors: string[], at = SATURDAY) => decideSlots({config, week: null, decision, selectors, now: () => at, deps: {env: {}}});

describe('weekStatus', () => {
  it('shows the week being reviewed as the folders have it, and changes nothing', async () => {
    moveByHand('2026-11-30 Mon 1 EN Load Balancing.mp4', 'Review', 'Approved');
    const status = await weekStatus({config, week: null, now: () => SATURDAY, deps: {env: {}}});
    expect(status.week).toBe(WEEK);
    expect(status.text).toMatch(/20:30 EN {2}Load Balancing +approved +\[2026-11-30-1-en\]/);
    expect(status.text).toMatch(/2 videos wait for a decision/);
    // Only shown, not recorded.
    expect(loadManifest(WEEK)!.slots.find((slot) => slot.id === '2026-11-30-1-en')!.status).toBe('review');
  });

  it('says which weeks have a plan when the one asked for has none', async () => {
    const status = await weekStatus({config, week: '2026-W50', now: () => SATURDAY, deps: {env: {}}});
    expect(status.manifest).toBeNull();
    expect(status.text).toBe('There is no plan for week 2026-W50. Weeks with a plan: 2026-W49.');
  });

  it('shows the last recorded state, and says so, when storage cannot be opened', async () => {
    const status = await weekStatus({config: {...config, storage: {...config.storage, backend: 'onedrive'}}, week: WEEK, now: () => SATURDAY, deps: {env: {}}});
    expect(status.manifest).not.toBeNull();
    expect(status.text).toMatch(/warning: Could not open the storage, so this is the last recorded state: Cannot open OneDrive: ONEDRIVE_CLIENT_ID, ONEDRIVE_REFRESH_TOKEN are not set/);
  });
});

describe('decideSlots', () => {
  it('approves by moving the files to Approved, the same as a move on the phone', async () => {
    const result = await decide('approve', ['mon']);
    expect(result.changed.map((entry) => `${entry.slotId} ${entry.from}->${entry.to}`)).toEqual(['2026-11-30-1-hi review->approved', '2026-11-30-1-en review->approved']);
    expect(filesIn('Approved')).toHaveLength(6);
    expect(filesIn('Review')).toHaveLength(3);
    expect(result.manifest.slots.filter((slot) => slot.status === 'approved').map((slot) => slot.approvedAt)).toEqual([SATURDAY.toISOString(), SATURDAY.toISOString()]);
    expect(result.text).toMatch(/^Approved 2:/);
    // Recorded in storage, not in the checkout, where it would collide with the workflows' commits.
    expect(loadManifest(WEEK)!.slots.every((slot) => slot.status !== 'approved')).toBe(true);
    const stored = JSON.parse(fs.readFileSync(path.join(storageRoot(), WEEK, 'week.json'), 'utf8')) as {slots: Array<{status: string}>};
    expect(stored.slots.filter((slot) => slot.status === 'approved')).toHaveLength(2);
  });

  it('skips by moving to Skipped, can take a skip back, and skipping something not made yet keeps it from being made', async () => {
    const skipped = await decide('skip', ['caching']);
    expect(filesIn('Skipped')).toHaveLength(3);
    expect(skipped.manifest.slots.find((slot) => slot.id === '2026-12-01-1-hi')!.status).toBe('skipped');
    const back = await decide('approve', ['2026-12-01-1-en']);
    expect(back.changed).toHaveLength(1);
    expect(filesIn('Approved')).toHaveLength(3);
    expect(filesIn('Skipped')).toEqual([]);
  });

  it('remembers a skip of a video not made yet, which has no file to show it', async () => {
    await decide('skip', ['2026-12-01-1-hi']);
    const status = await weekStatus({config, week: null, now: () => SATURDAY, deps: {env: {}}});
    expect(status.manifest!.slots.find((slot) => slot.id === '2026-12-01-1-hi')!.status).toBe('skipped');
  });

  it('brings along the captions and record of a video whose .mp4 alone was moved', async () => {
    moveByHand('2026-11-30 Mon 1 HI Load Balancing.mp4', 'Review', 'Skipped');
    await decide('approve', ['2026-11-30-1-hi']);
    expect(filesIn('Approved')).toEqual(['2026-11-30 Mon 1 HI Load Balancing.json', '2026-11-30 Mon 1 HI Load Balancing.mp4', '2026-11-30 Mon 1 HI Load Balancing.srt']);
  });

  it('leaves alone, and says why, what cannot take the decision', async () => {
    saveLedger({published: [{topicId: 'load-balancing', language: 'en', videoId: 'v1', url: 'https://www.youtube.com/shorts/v1', channelId: 'UC_channel', privacyStatus: 'private', publishedAt: '2026-11-28T06:00:00.000Z'}]});
    const approve = await decide('approve', ['all']);
    expect(approve.unchanged.map((entry) => `${entry.slotId}: ${entry.why}`)).toEqual(['2026-11-30-1-en: already on YouTube: https://www.youtube.com/shorts/v1', '2026-12-01-1-hi: it has not been made yet (not made yet)']);
    const late = await decide('skip', ['2026-11-30-1-en'], new Date('2026-11-30T16:00:00Z'));
    expect(late.unchanged[0]!.why).toBe('already on YouTube (https://www.youtube.com/shorts/v1) and its time has passed; only YouTube Studio can change it now');
  });

  it('skips a video already on YouTube before its time, as a move on the phone would, for the publish job to take off its schedule', async () => {
    saveLedger({published: [{topicId: 'load-balancing', language: 'en', videoId: 'v1', url: 'https://www.youtube.com/shorts/v1', channelId: 'UC_channel', privacyStatus: 'private', publishedAt: '2026-11-28T06:00:00.000Z'}]});
    const skip = await decide('skip', ['2026-11-30-1-en']);
    expect(skip.changed).toEqual([expect.objectContaining({slotId: '2026-11-30-1-en', from: 'scheduled', to: 'scheduled'})]);
    expect(filesIn('Skipped')).toEqual(['2026-11-30 Mon 1 EN Load Balancing.json', '2026-11-30 Mon 1 EN Load Balancing.mp4', '2026-11-30 Mon 1 EN Load Balancing.srt']);
    expect(skip.notes.join('\n')).toMatch(/is on YouTube already: its files are in Skipped now, and the next publish run takes it off its schedule/);
  });

  it('refuses an approval too close to the video\'s time for its upload to finish', async () => {
    // Monday 18:45 in Kolkata: Hindi goes out at 19:00, closer than the 20 minutes an upload needs.
    const result = await decide('approve', ['2026-11-30-1-hi'], new Date('2026-11-30T13:15:00Z'));
    expect(result.changed).toEqual([]);
    expect(result.unchanged[0]!.why).toMatch(/^its time is less than 20 minutes away, too close for an upload to finish before it/);
    expect(filesIn('Approved')).toEqual([]);
  });

  it('refuses to decide about a slot kept free for the owner, and week status names it', async () => {
    config.schedule.reserved = [{weekday: 'monday', languages: ['hi'], note: 'live video'}, {weekday: 'sunday', languages: ['en'], note: 'on-camera video'}];
    const result = await decide('approve', ['2026-11-30-1-hi']);
    expect(result.changed).toEqual([]);
    expect(result.unchanged[0]!.why).toMatch(/^the slot is kept free for live video/);
    const status = await weekStatus({config, week: null, now: () => SATURDAY, deps: {env: {}}});
    expect(status.text).toMatch(/19:00 HI {2}Load Balancing +not posted: the slot is kept free for live video/);
    // Both of them: the one the week has no video in, and the one whose video was made before it was kept free, with its state.
    expect(status.reserved).toEqual([
      {id: '2026-11-30-1-hi', date: '2026-11-30', time: '19:00', language: 'hi', note: 'live video', status: 'reserved', holds: 'a video of the series was made here before the slot was kept free; it is not posted'},
      {id: '2026-12-06-1-en', date: '2026-12-06', time: '20:30', language: 'en', note: 'on-camera video', status: null, holds: null},
    ]);
  });

  it('skips a video on YouTube in a slot later kept free, and refuses to put one taken off there back on the schedule', async () => {
    saveLedger({published: [{topicId: 'load-balancing', language: 'en', videoId: 'v1', url: 'https://www.youtube.com/shorts/v1', channelId: 'UC_channel', privacyStatus: 'private', publishedAt: '2026-11-28T06:00:00.000Z'}]});
    config.schedule.reserved = [{weekday: 'monday', languages: ['en'], note: 'on-camera video'}];
    // Approving it says what the publish job does with it.
    const approveFirst = await decide('approve', ['2026-11-30-1-en']);
    expect(approveFirst.unchanged[0]!.why).toBe(
      'already on YouTube (https://www.youtube.com/shorts/v1), and its slot is kept free for on-camera video (schedule.reserved in config/channel.json): the next publish run takes it off its schedule, whatever its folder',
    );
    const skip = await decide('skip', ['2026-11-30-1-en']);
    expect(skip.changed).toEqual([expect.objectContaining({slotId: '2026-11-30-1-en', from: 'scheduled', to: 'scheduled'})]);
    expect(skip.notes.join('\n')).toMatch(/is on YouTube already: its files are in Skipped now, and the next publish run takes it off its schedule \(it stays private there\), as it does for any video in a slot kept free for on-camera video\./);
    const status = await weekStatus({config, week: null, now: () => SATURDAY, deps: {env: {}}});
    expect(status.reserved).toEqual([
      expect.objectContaining({id: '2026-11-30-1-en', holds: "a video of the series was uploaded here before the slot was kept free; the next publish run takes it off YouTube's schedule"}),
    ]);
    // Once the publish job has taken it off, it stays off while the slot is kept free.
    const record = JSON.parse(fs.readFileSync(path.join(storageRoot(), WEEK, 'week.json'), 'utf8')) as {slots: Array<{id: string; status: string}>};
    fs.writeFileSync(path.join(storageRoot(), WEEK, 'week.json'), JSON.stringify({...record, slots: record.slots.map((slot) => (slot.id === '2026-11-30-1-en' ? {...slot, status: 'withdrawn'} : slot))}));
    const approve = await decide('approve', ['2026-11-30-1-en']);
    expect(approve.changed).toEqual([]);
    expect(approve.unchanged[0]!.why).toBe('the slot is kept free for on-camera video (schedule.reserved in config/channel.json): a video taken off its schedule there is not scheduled again while it is');
  });

  it('writes README.txt for the channels the weeks are made for: with English alone, no Hindi or Telugu slot is kept free in it', async () => {
    // English is the only channel, and Sunday is kept free in every language, as config/channel.json may have it from before.
    config.languages = ['en'];
    config.schedule.reserved = [{weekday: 'sunday', languages: ['en', 'hi', 'te'], note: 'on-camera video'}];
    fs.rmSync(storageRoot(), {recursive: true, force: true});
    makeWeek(config, [
      {topicId: 'load-balancing', date: '2026-11-30', language: 'en', folder: 'Review'},
      {topicId: 'caching', date: '2026-12-01', language: 'en', folder: 'Review'},
    ]);
    const readme = (): string => fs.readFileSync(path.join(storageRoot(), WEEK, 'README.txt'), 'utf8');
    expect((await weekStatus({config, week: null, now: () => SATURDAY, deps: {env: {}}})).reserved.map((slot) => slot.id)).toEqual(['2026-12-06-1-en']);
    // week approve and week skip, and the approve_slots and skip_slots tools, which decide the same way.
    await decide('approve', ['2026-11-30-1-en']);
    expect(readme()).toContain('KEPT FREE FOR YOUR OWN VIDEOS (nothing is made or posted in these slots)\nSun 6 Dec 20:30  EN  on-camera video\n');
    expect(readme()).toContain('Sun 6 Dec 20:30  EN  (yours)  -  kept free for on-camera video');
    expect(readme()).not.toMatch(/ (HI|TE) /);
    await decide('skip', ['2026-12-01-1-en']);
    expect(readme()).toContain('Tue 1 Dec 20:30  EN  Caching  -  skipped');
    expect(readme()).not.toMatch(/ (HI|TE) /);
  });

  it('refuses a video whose time has passed', async () => {
    const result = await decide('approve', ['2026-11-30-1-hi'], new Date('2026-11-30T14:00:00Z'));
    expect(result.changed).toEqual([]);
    expect(result.unchanged[0]!.why).toMatch(/its time has passed/);
  });

  it('says to run the publish job by hand when a video is approved close to its time', async () => {
    // Monday 16:00 in Kolkata: Hindi goes out at 19:00.
    const result = await decide('approve', ['2026-11-30-1-hi'], new Date('2026-11-30T10:30:00Z'));
    expect(result.notes[0]).toMatch(/goes out in about 3 hours; the publish job may not run before then\. Run "Publish approved Shorts" on GitHub now \(Actions tab > Publish approved Shorts > Run workflow\)/);
    expect(result.notes[0]).not.toMatch(/npm run yts -- publish/);
  });

  it('names the videos of the week when a selector matches none', async () => {
    await expect(decide('approve', ['fri/te'])).rejects.toThrow(/"fri\/te" names no video of week 2026-W49\. Its videos: 2026-11-30-1-hi, 2026-11-30-1-en, 2026-12-01-1-hi, 2026-12-01-1-en/);
  });
});

describe('recordOwnVideo', () => {
  const own = (topicId: string, language: 'en' | 'hi' | 'te', extra: {url?: string | null; date?: string | null} = {}) =>
    recordOwnVideo({config, topicId, language, url: extra.url ?? null, date: extra.date ?? null, now: SATURDAY});

  it('records the owner\'s own video of a topic, and names the series\' video of it that would go out as well', () => {
    const result = own('load-balancing', 'en', {url: 'https://youtu.be/mine'});
    expect(loadOwnVideos()).toEqual([{topicId: 'load-balancing', language: 'en', date: '2026-11-28', url: 'https://youtu.be/mine'}]);
    expect(result.text).toMatch(/^Recorded your own English video of "load-balancing" \(2026-11-28, https:\/\/youtu\.be\/mine\)\. The weekly and daily jobs make that topic for the other channels only\./);
    expect(result.text).toMatch(/Commit content\/own-videos\.json/);
    expect(result.notes).toEqual([
      'Mon 30 Nov 20:30 EN Load Balancing [2026-11-30-1-en] is the series\' video of the same topic, still to go out (in Review). Skip it so it is not posted as well: npm run yts -- week skip 2026-11-30-1-en --week 2026-W49',
    ]);
    // Changes nothing in the week or in storage.
    expect(loadManifest(WEEK)!.slots.find((slot) => slot.id === '2026-11-30-1-en')!.status).toBe('review');
    expect(filesIn('Review')).toContain('2026-11-30 Mon 1 EN Load Balancing.mp4');
  });

  it('takes the day it is given, and names nothing when the series has no video of the topic to come there', () => {
    expect(own('caching', 'te', {date: '2026-12-06'}).notes).toEqual([]);
    expect(loadOwnVideos()).toEqual([{topicId: 'caching', language: 'te', date: '2026-12-06', url: null}]);
  });

  it('refuses what would not mean the owner covered the topic on that channel, and records nothing', () => {
    own('caching', 'te');
    expect(() => own('caching', 'te')).toThrow('Your own Telugu video of "caching" is recorded already (2026-11-28). Nothing changed.');
    saveLedger({published: [{topicId: 'load-balancing', language: 'hi', videoId: 'v9', url: 'https://www.youtube.com/shorts/v9', channelId: 'UC_channel', privacyStatus: 'public', publishedAt: '2026-11-20T06:00:00.000Z'}]});
    expect(() => own('load-balancing', 'hi')).toThrow(/^The series posted its own Hindi video of "load-balancing" already \(https:\/\/www\.youtube\.com\/shorts\/v9\)/);
    expect(() => own('no-such-topic', 'en')).toThrow(/"no-such-topic" is not in content\/curriculum\.json/);
    expect(() => own('load-balancing', 'te', {date: 'Sunday'})).toThrow('"Sunday" is not a day: give it as YYYY-MM-DD.');
    config.languages = ['en', 'hi'];
    expect(() => own('load-balancing', 'te')).toThrow(/^Telugu is not a language of the channels/);
    expect(loadOwnVideos()).toEqual([{topicId: 'caching', language: 'te', date: '2026-11-28', url: null}]);
  });
});
