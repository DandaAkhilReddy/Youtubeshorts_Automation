/**
 * Changing the schedule of a video that is already on YouTube: taking it off
 * when the owner changed their mind after its upload, and putting it back.
 * Against a stand-in client that keeps one video's status the way YouTube's
 * videos.update does (every field of the part it is sent, except the two
 * declarations).
 */
import type {youtube_v3} from '@googleapis/youtube';
import {describe, expect, it, vi} from 'vitest';
import {setPublishTime, type ScheduleApi} from '../../src/youtube/visibility';
import {apiError, networkError} from './fake';

const CREDENTIALS = {clientId: 'id', clientSecret: 'secret', refreshToken: 'token'};

function channel(start: youtube_v3.Schema$VideoStatus) {
  let status: youtube_v3.Schema$VideoStatus = {...start};
  const updates: youtube_v3.Schema$VideoStatus[] = [];
  const client = {
    videos: {
      list: vi.fn<ScheduleApi['videos']['list']>(async () => ({data: {items: [{id: 'vid1', status}]}})),
      update: vi.fn<ScheduleApi['videos']['update']>(async (params) => {
        const sent = params.requestBody.status ?? {};
        updates.push(sent);
        // Every field of the part is replaced; the two declarations only when sent.
        status = {...sent, selfDeclaredMadeForKids: sent.selfDeclaredMadeForKids ?? status.selfDeclaredMadeForKids, containsSyntheticMedia: sent.containsSyntheticMedia ?? status.containsSyntheticMedia, uploadStatus: status.uploadStatus};
        return {data: {id: 'vid1', status}};
      }),
    },
  };
  return {client, updates, status: () => status};
}

const SCHEDULED: youtube_v3.Schema$VideoStatus = {
  privacyStatus: 'private',
  publishAt: '2026-11-30T15:00:00.000Z',
  embeddable: true,
  license: 'youtube',
  publicStatsViewable: true,
  selfDeclaredMadeForKids: false,
  containsSyntheticMedia: true,
  uploadStatus: 'processed',
};

describe('setPublishTime', () => {
  it('takes a scheduled video off its schedule, keeping it private and every other setting as it was', async () => {
    const youtube = channel(SCHEDULED);
    const result = await setPublishTime(CREDENTIALS, 'vid1', null, 'en', {client: youtube.client, sleep: async () => undefined});
    expect(result).toEqual({privacyStatus: 'private', publishAt: null, changed: true, tooLate: false});
    expect(youtube.updates).toEqual([{privacyStatus: 'private', embeddable: true, license: 'youtube', publicStatsViewable: true}]);
    expect(youtube.status()).toMatchObject({privacyStatus: 'private', containsSyntheticMedia: true, selfDeclaredMadeForKids: false, embeddable: true});
    expect(youtube.status().publishAt).toBeUndefined();
  });

  it('puts a video taken off its schedule back on it', async () => {
    const youtube = channel({...SCHEDULED, publishAt: undefined});
    const result = await setPublishTime(CREDENTIALS, 'vid1', '2026-11-30T15:00:00.000Z', 'en', {client: youtube.client, sleep: async () => undefined});
    expect(result).toMatchObject({publishAt: '2026-11-30T15:00:00.000Z', changed: true});
    expect(youtube.updates[0]).toMatchObject({privacyStatus: 'private', publishAt: '2026-11-30T15:00:00.000Z'});
  });

  it('changes nothing when YouTube already shows it, and says when it is too late because the video is public', async () => {
    const off = channel({...SCHEDULED, publishAt: undefined});
    expect(await setPublishTime(CREDENTIALS, 'vid1', null, 'en', {client: off.client})).toMatchObject({changed: false, tooLate: false});
    const live = channel({...SCHEDULED, privacyStatus: 'public', publishAt: undefined});
    expect(await setPublishTime(CREDENTIALS, 'vid1', null, 'en', {client: live.client})).toMatchObject({changed: false, tooLate: true});
    expect([...off.updates, ...live.updates]).toEqual([]);
  });

  it('reports a change YouTube did not make, with the Studio link to make it by hand', async () => {
    const youtube = channel(SCHEDULED);
    youtube.client.videos.update.mockImplementation(async () => ({data: {id: 'vid1', status: SCHEDULED}}));
    await expect(setPublishTime(CREDENTIALS, 'vid1', null, 'en', {client: youtube.client})).rejects.toThrow(/YouTube did not take the video off its schedule[\s\S]*https:\/\/studio\.youtube\.com\/video\/vid1\/edit/);
  });

  it('does not send a change twice when its outcome is unknown, and sends again one that never left', async () => {
    const dropped = channel(SCHEDULED);
    dropped.client.videos.update.mockRejectedValueOnce(networkError('ECONNRESET'));
    await expect(setPublishTime(CREDENTIALS, 'vid1', null, 'en', {client: dropped.client, sleep: async () => undefined})).rejects.toThrow(/studio\.youtube\.com\/video\/vid1\/edit/);
    expect(dropped.client.videos.update).toHaveBeenCalledTimes(1);

    const refused = channel(SCHEDULED);
    refused.client.videos.update.mockRejectedValueOnce(networkError('ECONNREFUSED'));
    expect(await setPublishTime(CREDENTIALS, 'vid1', null, 'en', {client: refused.client, sleep: async () => undefined})).toMatchObject({changed: true});
    expect(refused.client.videos.update).toHaveBeenCalledTimes(2);
  });

  it('says so when the video is gone', async () => {
    const youtube = channel(SCHEDULED);
    youtube.client.videos.list.mockImplementation(async () => ({data: {items: []}}));
    await expect(setPublishTime(CREDENTIALS, 'vid1', null, 'hi', {client: youtube.client})).rejects.toThrow(/The Hindi video vid1 is not on YouTube any more/);
    const failing = channel(SCHEDULED);
    failing.client.videos.list.mockRejectedValue(apiError(403, 'forbidden'));
    await expect(setPublishTime(CREDENTIALS, 'vid1', null, 'hi', {client: failing.client, sleep: async () => undefined})).rejects.toThrow();
  });
});
