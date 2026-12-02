import fs from 'node:fs';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import type {YoutubeCredentials} from '../../src/youtube/credentials';
import {YoutubeError} from '../../src/youtube/errors';
import {uploadShort, whoAmI, type UploadRequest} from '../../src/youtube/upload';
import {
  CHANNEL,
  NEW_VIDEO_ID,
  SRT_TEXT,
  VIDEO_BYTES,
  apiError,
  baseRequest,
  failWith,
  fakeYoutube,
  fixtureFiles,
  networkError,
  tokenError,
} from './fake';

// Never used: every test injects the fake client. Present because the signature requires it.
const CREDENTIALS: YoutubeCredentials = {clientId: 'unused-id', clientSecret: 'unused-secret', refreshToken: 'unused-token'};

let files: ReturnType<typeof fixtureFiles>;
beforeAll(() => {
  files = fixtureFiles();
});
afterAll(() => {
  fs.rmSync(files.dir, {recursive: true, force: true});
});

const request = (overrides: Partial<UploadRequest> = {}): UploadRequest => ({...baseRequest(files), ...overrides});

/** Run an upload that must fail, and hand back the error. */
async function failure(run: Promise<unknown>): Promise<YoutubeError> {
  try {
    await run;
  } catch (error) {
    expect(error).toBeInstanceOf(YoutubeError);
    return error as YoutubeError;
  }
  throw new Error('expected the upload to fail, but it succeeded');
}

describe('uploadShort: a normal upload', () => {
  it('sends exactly the documented insert request and reports the result', async () => {
    const yt = fakeYoutube();
    const result = await uploadShort(request({captionsFile: files.captions, playlistId: 'PL_telugu'}), CREDENTIALS, yt.deps);

    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
    const [params, options] = yt.client.videos.insert.mock.calls[0]!;
    const {media, ...rest} = params;
    expect(rest).toEqual({
      part: ['snippet', 'status', 'paidProductPlacementDetails'],
      notifySubscribers: true,
      requestBody: {
        snippet: {
          title: 'Load Balancing 59 seconds లో అర్థం చేసుకోండి',
          description: 'ఒక్క server ఎందుకు సరిపోదు.\n\nEpisode 1\n#systemdesign #telugu',
          tags: ['load balancing', 'system design telugu'],
          categoryId: '27',
          defaultLanguage: 'te',
          defaultAudioLanguage: 'te',
        },
        status: {privacyStatus: 'private', selfDeclaredMadeForKids: false, containsSyntheticMedia: false},
        paidProductPlacementDetails: {hasPaidProductPlacement: false},
      },
    });
    expect(media.mimeType).toBe('video/mp4');
    expect(yt.state.videoBodies).toEqual([VIDEO_BYTES]);
    // The library's own retries are off, so the retry rules in this module are the only ones.
    expect(options).toEqual({retry: false, timeout: 600_000});

    expect(result).toEqual({
      videoId: NEW_VIDEO_ID,
      url: `https://www.youtube.com/shorts/${NEW_VIDEO_ID}`,
      channelId: CHANNEL.id,
      channelTitle: CHANNEL.title,
      privacyStatus: 'private',
      uploadStatus: 'processed',
      captionsUploaded: true,
      addedToPlaylist: true,
      warnings: [],
    });
    expect(yt.state.order).toEqual(['channels.list', 'playlistItems.list', 'videos.insert', 'videos.list', 'captions.insert', 'playlistItems.insert']);
    expect(yt.sleeps).toEqual([]);
  });

  it('checks the channel with mine=true and reads the video back by id', async () => {
    const yt = fakeYoutube();
    await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.channels.list).toHaveBeenCalledWith({part: ['snippet', 'contentDetails'], mine: true}, {retry: false, timeout: 60_000});
    expect(yt.client.videos.list).toHaveBeenCalledWith({part: ['snippet', 'status', 'processingDetails'], id: [NEW_VIDEO_ID]}, {retry: false, timeout: 60_000});
    expect(yt.client.captions.insert).not.toHaveBeenCalled();
    expect(yt.client.playlistItems.insert).not.toHaveBeenCalled();
  });

  it('sends the captions as a timed file in the language of the video, and the playlist item', async () => {
    const yt = fakeYoutube();
    await uploadShort(request({captionsFile: files.captions, playlistId: ' PL_telugu '}), CREDENTIALS, yt.deps);

    const [captionParams] = yt.client.captions.insert.mock.calls[0]!;
    expect(captionParams.part).toEqual(['snippet']);
    expect(captionParams.requestBody).toEqual({snippet: {videoId: NEW_VIDEO_ID, language: 'te', name: '', isDraft: false}});
    expect(captionParams.media.mimeType).toBe('application/octet-stream');
    expect(yt.state.captionBodies.map(String)).toEqual([SRT_TEXT]);

    expect(yt.client.playlistItems.insert).toHaveBeenCalledWith(
      {part: ['snippet'], requestBody: {snippet: {playlistId: 'PL_telugu', resourceId: {kind: 'youtube#video', videoId: NEW_VIDEO_ID}}}},
      {retry: false, timeout: 60_000},
    );
  });

  it('passes each setting through: language, public, no notification, synthetic media, schedule', async () => {
    const yt = fakeYoutube();
    await uploadShort(
      request({language: 'hi', privacyStatus: 'public', notifySubscribers: false, containsSyntheticMedia: true, categoryId: '28', expectedChannelId: CHANNEL.id}),
      CREDENTIALS,
      yt.deps,
    );
    const [params] = yt.client.videos.insert.mock.calls[0]!;
    expect(params.notifySubscribers).toBe(false);
    expect(params.requestBody.snippet).toMatchObject({categoryId: '28', defaultLanguage: 'hi', defaultAudioLanguage: 'hi'});
    expect(params.requestBody.status).toEqual({privacyStatus: 'public', selfDeclaredMadeForKids: false, containsSyntheticMedia: true});

    const scheduled = fakeYoutube();
    const result = await uploadShort(request({publishAt: '2026-12-01T19:00:00+05:30'}), CREDENTIALS, scheduled.deps);
    expect(scheduled.client.videos.insert.mock.calls[0]![0].requestBody.status).toEqual({
      privacyStatus: 'private',
      publishAt: '2026-12-01T13:30:00.000Z',
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: false,
    });
    expect(result.warnings).toEqual([]);
  });
});

describe('uploadShort: fails closed before anything is sent', () => {
  const refused = async (overrides: Record<string, unknown>): Promise<YoutubeError> => {
    const yt = fakeYoutube();
    const error = await failure(uploadShort({...request(), ...overrides} as UploadRequest, CREDENTIALS, yt.deps));
    expect(error.reason).toBe('invalid-request');
    expect(error.message).toContain('Nothing was sent to YouTube');
    // Not even the channel lookup: a bad request must not cost quota.
    expect(yt.state.order).toEqual([]);
    return error;
  };

  it('refuses a missing privacy status, because YouTube would publish the video', async () => {
    const error = await refused({privacyStatus: undefined});
    expect(error.message).toContain('privacyStatus is missing');
    expect(error.message).toContain('public');
    expect(error.message).toContain('config/channel.json');
  });

  it('refuses an unknown privacy status instead of guessing', async () => {
    for (const value of ['Public', 'PRIVATE', '', 'draft', null, true]) {
      const error = await refused({privacyStatus: value});
      expect(error.message).toContain('privacyStatus');
    }
  });

  it('refuses missing explicit flags', async () => {
    expect((await refused({containsSyntheticMedia: undefined})).message).toContain('containsSyntheticMedia');
    expect((await refused({clonedVoice: undefined})).message).toContain('clonedVoice must be true or false');
    expect((await refused({notifySubscribers: undefined})).message).toContain('notifySubscribers');
    expect((await refused({categoryId: 'Education'})).message).toContain('categoryId');
  });

  it("refuses a video narrated in a cloned voice whose request leaves out YouTube's synthetic content label", async () => {
    const error = await refused({clonedVoice: true, containsSyntheticMedia: false});
    expect(error.message).toContain('narrated in a clone of a real person\'s voice ("clone": true in config/channel.json)');
    expect(error.message).toContain('the request must say containsSyntheticMedia true, whatever youtube.containsSyntheticMedia says');
    // With the label, it goes up.
    const yt = fakeYoutube();
    await uploadShort(request({clonedVoice: true, containsSyntheticMedia: true}), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert.mock.calls[0]![0].requestBody.status).toMatchObject({containsSyntheticMedia: true});
  });

  it('refuses a schedule that would publish immediately or cannot work', async () => {
    expect((await refused({publishAt: '2026-11-28T07:59:59Z'})).message).toContain('in the past');
    expect((await refused({publishAt: '2026-12-01T13:30:00Z', privacyStatus: 'public'})).message).toContain('only works together with privacyStatus "private"');
    expect((await refused({publishAt: 'tomorrow morning'})).message).toContain('not a date');
  });

  it('refuses metadata YouTube would reject, and a missing or empty file', async () => {
    const meta = request().metadata;
    expect((await refused({metadata: {...meta, title: ''}})).message).toContain('title is empty');
    expect((await refused({metadata: {...meta, title: 'x'.repeat(101)}})).message).toContain('101 characters');
    expect((await refused({metadata: {...meta, description: 'క'.repeat(1667)}})).message).toContain('5001 bytes');
    expect((await refused({metadata: {...meta, description: 'a <b> c'}})).message).toContain('description contains');
    expect((await refused({file: `${files.dir}/missing.mp4`})).message).toContain('does not exist');
    expect((await refused({file: files.empty})).message).toContain('is empty');
  });

  it('lists every problem at once', async () => {
    const error = await refused({privacyStatus: undefined, notifySubscribers: undefined, file: files.empty});
    expect(error.message.split('\n  - ')).toHaveLength(4);
  });
});

describe('uploadShort: the token must belong to the expected channel', () => {
  it('refuses to upload to a different channel', async () => {
    const yt = fakeYoutube();
    const error = await failure(uploadShort(request({expectedChannelId: 'UC_hindi_0002'}), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('channel-mismatch');
    expect(error.message).toContain(CHANNEL.id);
    expect(error.message).toContain(CHANNEL.title);
    expect(error.message).toContain('UC_hindi_0002');
    expect(error.message).toContain('YT_REFRESH_TOKEN_TE');
    expect(error.message).toContain('scripts/youtube-auth.ts --language te');
    expect(yt.state.order).toEqual(['channels.list']);
    expect(yt.client.videos.insert).not.toHaveBeenCalled();
  });

  it('uploads a private video with a warning when no channel id is configured yet', async () => {
    for (const expectedChannelId of [undefined, null, '', '  ']) {
      const yt = fakeYoutube();
      const result = await uploadShort(request({expectedChannelId}), CREDENTIALS, yt.deps);
      expect(result.videoId).toBe(NEW_VIDEO_ID);
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toContain('youtube.channels.te.channelId');
      expect(result.warnings[0]).toContain(CHANNEL.id);
    }
  });

  it('refuses anything viewers could see when no channel id is configured to compare with', async () => {
    const visible: Array<[Partial<UploadRequest>, string]> = [
      [{privacyStatus: 'public'}, 'as a public video'],
      [{privacyStatus: 'unlisted'}, 'as an unlisted video'],
      [{privacyStatus: 'private', publishAt: '2026-12-01T13:30:00Z'}, 'as a scheduled video'],
    ];
    for (const [overrides, phrase] of visible) {
      for (const expectedChannelId of [undefined, null, ' ']) {
        const yt = fakeYoutube();
        const error = await failure(uploadShort(request({...overrides, expectedChannelId}), CREDENTIALS, yt.deps));
        expect(error.reason).toBe('channel-unconfirmed');
        expect(error.message).toContain(phrase);
        expect(error.message).toContain('Nothing was uploaded');
        // It names the channel the token really belongs to, so the owner can copy the id.
        expect(error.message).toContain(`set youtube.channels.te.channelId to "${CHANNEL.id}"`);
        expect(error.message).toContain(CHANNEL.title);
        expect(error.message).toContain('YT_REFRESH_TOKEN_TE');
        expect(yt.state.order).toEqual(['channels.list']);
      }
    }
  });

  it('fails when the video that comes back belongs to another channel', async () => {
    const yt = fakeYoutube();
    yt.client.videos.list.mockResolvedValue({
      data: {items: [{id: NEW_VIDEO_ID, snippet: {channelId: 'UC_hindi_0002', defaultAudioLanguage: 'te'}, status: {uploadStatus: 'processed', privacyStatus: 'private'}}]},
    });
    const error = await failure(uploadShort(request({captionsFile: files.captions, playlistId: 'PL_telugu'}), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('channel-mismatch');
    expect(error.videoId).toBe(NEW_VIDEO_ID);
    expect(error.message).toContain('UC_hindi_0002');
    expect(error.message).toContain(CHANNEL.id);
    expect(yt.client.captions.insert).not.toHaveBeenCalled();
    expect(yt.client.playlistItems.insert).not.toHaveBeenCalled();
  });

  it('stops when the account has no channel', async () => {
    const yt = fakeYoutube();
    yt.client.channels.list.mockResolvedValueOnce({data: {items: []}});
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('no-channel');
    expect(yt.client.videos.insert).not.toHaveBeenCalled();
  });

  it('whoAmI reports the channel of the credentials', async () => {
    const yt = fakeYoutube();
    expect(await whoAmI(CREDENTIALS, yt.deps)).toEqual({channelId: CHANNEL.id, channelTitle: CHANNEL.title});
    expect(yt.state.order).toEqual(['channels.list']);
  });
});

describe('uploadShort: reads the video back', () => {
  it('fails loudly when YouTube stored a different privacy than requested', async () => {
    const yt = fakeYoutube();
    yt.state.status = {privacyStatus: 'public'};
    const error = await failure(uploadShort(request({captionsFile: files.captions, playlistId: 'PL_telugu'}), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('privacy-mismatch');
    expect(error.videoId).toBe(NEW_VIDEO_ID);
    expect(error.message).toContain('PUBLIC instead of private');
    expect(error.message).toContain('immediately');
    expect(error.message).toContain(`https://studio.youtube.com/video/${NEW_VIDEO_ID}/edit`);
    expect(yt.client.captions.insert).not.toHaveBeenCalled();
    expect(yt.client.playlistItems.insert).not.toHaveBeenCalled();
  });

  it('fails when a public upload was held private', async () => {
    const yt = fakeYoutube();
    yt.state.status = {privacyStatus: 'private'};
    const error = await failure(uploadShort(request({privacyStatus: 'public'}), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('privacy-mismatch');
    expect(error.message).toContain('PRIVATE instead of public');
    expect(error.message).toContain('not visible to anyone');
  });

  it('fails when YouTube rejected the video', async () => {
    const yt = fakeYoutube();
    yt.state.status = {uploadStatus: 'rejected', rejectionReason: 'duplicate'};
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('rejected-duplicate');
    expect(error.videoId).toBe(NEW_VIDEO_ID);
    expect(error.message).toContain('already on the channel');
  });

  it('fails when processing failed', async () => {
    const yt = fakeYoutube();
    yt.state.status = {uploadStatus: 'failed', failureReason: 'invalidFile'};
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('failed-invalidFile');
    expect(error.message).toContain('render the video again');
  });

  it('catches a rejection that only shows up while YouTube processes the video', async () => {
    const yt = fakeYoutube();
    const processing = {...yt.readBack(), status: {uploadStatus: 'uploaded', privacyStatus: 'private'}};
    const rejected = {...yt.readBack(), status: {uploadStatus: 'rejected', privacyStatus: 'private', rejectionReason: 'length'}};
    yt.client.videos.list
      .mockResolvedValueOnce({data: {items: [processing]}})
      .mockResolvedValueOnce({data: {items: [processing]}})
      .mockResolvedValueOnce({data: {items: [rejected]}});
    const error = await failure(uploadShort(request({captionsFile: files.captions}), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('rejected-length');
    expect(yt.sleeps).toEqual([10_000, 10_000]);
    expect(yt.client.captions.insert).not.toHaveBeenCalled();
  });

  it('reports the upload as still processing after a minute instead of waiting forever', async () => {
    const yt = fakeYoutube();
    yt.state.status = {uploadStatus: 'uploaded'};
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(result.uploadStatus).toBe('uploaded');
    expect(result.privacyStatus).toBe('private');
    expect(yt.sleeps).toEqual([10_000, 10_000, 10_000, 10_000, 10_000, 10_000]);
    expect(yt.client.videos.list).toHaveBeenCalledTimes(7);
  });

  it('waits for a new video to become readable, then fails if it never does', async () => {
    const slow = fakeYoutube();
    slow.client.videos.list.mockResolvedValueOnce({data: {items: []}}).mockResolvedValueOnce({data: {}});
    expect((await uploadShort(request(), CREDENTIALS, slow.deps)).videoId).toBe(NEW_VIDEO_ID);
    expect(slow.sleeps).toEqual([3_000, 3_000]);

    const never = fakeYoutube();
    never.client.videos.list.mockResolvedValue({data: {items: []}});
    const error = await failure(uploadShort(request(), CREDENTIALS, never.deps));
    expect(error.reason).toBe('unverified');
    expect(error.videoId).toBe(NEW_VIDEO_ID);
    expect(never.client.videos.list).toHaveBeenCalledTimes(4);
  });

  it('fails, naming the video, when the read-back itself is refused', async () => {
    const yt = fakeYoutube();
    yt.client.videos.list.mockRejectedValue(apiError(403, 'quotaExceeded'));
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('unverified');
    expect(error.videoId).toBe(NEW_VIDEO_ID);
    expect(error.message).toContain('could not be read back to confirm its privacy');
    expect(error.message).toContain(`https://studio.youtube.com/video/${NEW_VIDEO_ID}/edit`);
  });

  it('warns when the schedule or the spoken language did not stick', async () => {
    const yt = fakeYoutube();
    yt.client.videos.list.mockResolvedValue({
      data: {items: [{id: NEW_VIDEO_ID, snippet: {defaultLanguage: 'te'}, status: {uploadStatus: 'processed', privacyStatus: 'private', madeForKids: true}}]},
    });
    const result = await uploadShort(request({publishAt: '2026-12-01T13:30:00Z'}), CREDENTIALS, yt.deps);
    expect(result.warnings).toHaveLength(3);
    expect(result.warnings[0]).toContain('did not confirm the scheduled publish time');
    expect(result.warnings[1]).toContain('did not record Telugu as the spoken language');
    expect(result.warnings[2]).toContain('made for kids');
  });

  it('warns when YouTube stored a different publish time than the one requested', async () => {
    const yt = fakeYoutube();
    yt.state.status = {publishAt: '2026-12-02T13:30:00Z'};
    const result = await uploadShort(request({publishAt: '2026-12-01T13:30:00Z'}), CREDENTIALS, yt.deps);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('2026-12-02T13:30:00Z, not for 2026-12-01T13:30:00Z');

    // The same instant written differently is not a difference.
    const same = fakeYoutube();
    same.state.status = {publishAt: '2026-12-01T13:30:00.0Z'};
    expect((await uploadShort(request({publishAt: '2026-12-01T19:00:00+05:30'}), CREDENTIALS, same.deps)).warnings).toEqual([]);
  });

  it('does not raise the alarm when a short schedule ran out during the upload', async () => {
    const yt = fakeYoutube();
    yt.state.status = {privacyStatus: 'public'};
    // The clock: 08:00 when the request is checked, 08:20 by the time the video is read back.
    const times = [new Date('2026-11-28T08:00:00Z')];
    const now = (): Date => times.shift() ?? new Date('2026-11-28T08:20:00Z');
    const result = await uploadShort(request({publishAt: '2026-11-28T08:15:00Z'}), CREDENTIALS, {...yt.deps, now});
    expect(result.privacyStatus).toBe('public');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('passed while the video was uploading');
  });

  it('still fails when a scheduled video is public before its time', async () => {
    const yt = fakeYoutube();
    yt.state.status = {privacyStatus: 'public'};
    const error = await failure(uploadShort(request({publishAt: '2026-12-01T13:30:00Z'}), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('privacy-mismatch');
  });
});

describe('uploadShort: captions and playlist are best effort', () => {
  it('turns a captions failure into a warning and still adds the playlist item', async () => {
    const yt = fakeYoutube();
    yt.client.captions.insert.mockImplementationOnce(failWith(apiError(403, 'quotaExceeded')));
    const result = await uploadShort(request({captionsFile: files.captions, playlistId: 'PL_telugu'}), CREDENTIALS, yt.deps);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
    expect(result.captionsUploaded).toBe(false);
    expect(result.addedToPlaylist).toBe(true);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('The captions were not added; the video itself is fine.');
    expect(result.warnings[0]).toContain('quotaExceeded');
    expect(result.warnings[0]).toContain('midnight Pacific Time');
    expect(result.warnings[0]).toContain(files.captions);
    expect(result.warnings[0]).not.toContain('\n');
  });

  it('turns a playlist failure into a warning', async () => {
    const yt = fakeYoutube();
    yt.client.playlistItems.insert.mockRejectedValueOnce(apiError(404, 'playlistNotFound'));
    const result = await uploadShort(request({captionsFile: files.captions, playlistId: 'PL_wrong'}), CREDENTIALS, yt.deps);
    expect(result.captionsUploaded).toBe(true);
    expect(result.addedToPlaylist).toBe(false);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('was not added to the playlist PL_wrong');
    expect(result.warnings[0]).toContain('youtube.channels.te.playlistId');
  });

  it('warns about a missing captions file without calling the API', async () => {
    const yt = fakeYoutube();
    const result = await uploadShort(request({captionsFile: `${files.dir}/missing.srt`}), CREDENTIALS, yt.deps);
    expect(result.captionsUploaded).toBe(false);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('missing or empty');
    expect(yt.client.captions.insert).not.toHaveBeenCalled();
  });

  it('says so when it cannot tell whether the captions went through, and does not send them twice', async () => {
    const yt = fakeYoutube();
    yt.client.captions.insert.mockImplementationOnce(failWith(networkError('ECONNRESET')));
    const result = await uploadShort(request({captionsFile: files.captions}), CREDENTIALS, yt.deps);
    expect(yt.client.captions.insert).toHaveBeenCalledTimes(1);
    expect(result.captionsUploaded).toBe(false);
    expect(result.warnings[0]).toContain('The captions may not have been added');
  });

  it('gives up on the playlist after three attempts and still reports the upload', async () => {
    const yt = fakeYoutube();
    yt.client.playlistItems.insert.mockRejectedValue(apiError(429, 'rateLimitExceeded'));
    const result = await uploadShort(request({playlistId: 'PL_telugu'}), CREDENTIALS, yt.deps);
    expect(yt.client.playlistItems.insert).toHaveBeenCalledTimes(3);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
    expect(result.addedToPlaylist).toBe(false);
    expect(result.warnings).toHaveLength(1);
  });

  it('retries captions when YouTube says it is busy', async () => {
    const yt = fakeYoutube();
    yt.client.captions.insert.mockImplementationOnce(failWith(apiError(503, 'backendError')));
    const result = await uploadShort(request({captionsFile: files.captions}), CREDENTIALS, yt.deps);
    expect(yt.client.captions.insert).toHaveBeenCalledTimes(2);
    expect(result.captionsUploaded).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(yt.sleeps).toEqual([5_000]);
  });
});

describe('uploadShort: retry rules for the video insert', () => {
  it('retries when YouTube turned the request away with 429, with a fresh file stream each time', async () => {
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementationOnce(failWith(apiError(429, 'rateLimitExceeded'))).mockImplementationOnce(failWith(apiError(429, 'rateLimitExceeded')));
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(3);
    expect(yt.sleeps).toEqual([5_000, 30_000]);
    // Turned away before any work was done: no need to look on the channel in between.
    expect(yt.state.order.filter((call) => call === 'playlistItems.list')).toHaveLength(1);
    const streams = yt.client.videos.insert.mock.calls.map(([params]) => params.media.body);
    expect(new Set(streams).size).toBe(3);
    expect(yt.state.videoBodies).toEqual([VIDEO_BYTES]);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('needed 3 attempts');
  });

  it('retries when the request never left the machine', async () => {
    for (const code of ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED']) {
      const yt = fakeYoutube();
      yt.client.videos.insert.mockImplementationOnce(failWith(networkError(code)));
      const result = await uploadShort(request(), CREDENTIALS, yt.deps);
      expect(yt.client.videos.insert).toHaveBeenCalledTimes(2);
      expect(result.videoId).toBe(NEW_VIDEO_ID);
    }
  });

  it('retries when only the token refresh failed temporarily', async () => {
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementationOnce(failWith(tokenError(503, null)));
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(2);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
  });

  it('after a 503, looks on the channel before it sends the file again', async () => {
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementationOnce(failWith(apiError(503, 'backendError')));
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(2);
    expect(yt.sleeps).toEqual([20_000]);
    // The failed attempt is a mock that does not record itself: the second look at the uploads list sits between the two inserts.
    expect(yt.state.order).toEqual(['channels.list', 'playlistItems.list', 'playlistItems.list', 'videos.insert', 'videos.list']);
    expect(yt.state.videoBodies).toEqual([VIDEO_BYTES]);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('needed 2 attempts');
  });

  it('does not send the file again after a 503 that did create the video', async () => {
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementationOnce(async (params) => {
      (params.media.body as fs.ReadStream).destroy();
      yt.state.inserted = params;
      yt.state.uploads = [{videoId: NEW_VIDEO_ID, title: request().metadata.title}];
      throw apiError(503, 'backendError');
    });
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('It was not uploaded a second time');
  });

  it('does not send the file again after a 503 when it cannot look on the channel', async () => {
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementationOnce(failWith(apiError(503, 'backendError')));
    yt.client.playlistItems.list.mockResolvedValueOnce({data: {items: []}}).mockRejectedValue(apiError(403, 'quotaExceeded'));
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
    expect(error.reason).toBe('upload-outcome-unknown');
    expect(error.outcomeUnknown).toBe(true);
    expect(error.status).toBe(503);
  });

  it('gives up after three attempts, because each one spends an upload call', async () => {
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementation(failWith(apiError(503, 'backendError', 'Backend Error')));
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(3);
    // It looked on the channel after every one of them, the last included.
    expect(yt.sleeps).toEqual([20_000, 20_000, 20_000]);
    expect(yt.state.order.filter((call) => call === 'playlistItems.list')).toHaveLength(4);
    expect(error.status).toBe(503);
    expect(error.outcomeUnknown).toBe(false);
    expect(error.message).toContain('Could not upload the Telugu video (503 backendError): Backend Error');
    expect(error.message).toContain('Run the job again later');
  });

  it.each([
    ['a dropped connection', () => networkError('ECONNRESET')],
    ['a timeout', () => networkError('ETIMEDOUT')],
    ['a broken pipe', () => networkError('EPIPE')],
    ['an error with no code at all', () => new Error('socket hang up')],
    ['HTTP 500', () => apiError(500, 'backendError')],
    ['HTTP 502', () => apiError(502, 'badGateway')],
    ['HTTP 504', () => apiError(504, 'gatewayTimeout')],
  ])('does not send the video again after %s, because it may already exist', async (_name, make) => {
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementationOnce(failWith(make()));
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
    expect(error.reason).toBe('upload-outcome-unknown');
    expect(error.outcomeUnknown).toBe(true);
    expect(error.message).toContain('It was not sent again');
    expect(error.message).toContain('Run the job again in a few minutes');
    // It waited, then looked on the channel for the video before giving up.
    expect(yt.sleeps).toEqual([20_000]);
    expect(yt.state.order).toEqual(['channels.list', 'playlistItems.list', 'playlistItems.list']);
  });

  it('continues with the video when the connection dropped but YouTube had received it', async () => {
    const yt = fakeYoutube();
    const title = request().metadata.title;
    yt.client.videos.insert.mockImplementationOnce(async (params) => {
      (params.media.body as fs.ReadStream).destroy();
      yt.state.inserted = params;
      yt.state.uploads = [{videoId: NEW_VIDEO_ID, title}];
      throw networkError('ECONNRESET');
    });
    const result = await uploadShort(request({captionsFile: files.captions, playlistId: 'PL_telugu'}), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
    expect(result.captionsUploaded).toBe(true);
    expect(result.addedToPlaylist).toBe(true);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('It was not uploaded a second time');
  });

  it('still checks privacy strictly on a video recovered after a dropped connection', async () => {
    const yt = fakeYoutube();
    yt.state.status = {privacyStatus: 'public'};
    yt.client.videos.insert.mockImplementationOnce(async (params) => {
      (params.media.body as fs.ReadStream).destroy();
      yt.state.uploads = [{videoId: NEW_VIDEO_ID, title: request().metadata.title}];
      throw networkError('ECONNRESET');
    });
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('privacy-mismatch');
  });

  it('does not retry a refusal, and says what to do about each documented reason', async () => {
    const cases: Array<[Error, string, string[]]> = [
      [apiError(403, 'quotaExceeded'), 'quotaExceeded', ['midnight Pacific Time', '100 upload calls']],
      [apiError(400, 'uploadLimitExceeded'), 'uploadLimitExceeded', ['daily upload limit', 'Wait 24 hours', 'separate from API quota']],
      [apiError(400, 'invalidTitle'), 'invalidTitle', ['1 to 100 characters']],
      [apiError(400, 'invalidDescription'), 'invalidDescription', ['5000 bytes']],
      [apiError(400, 'invalidTags'), 'invalidTags', ['500 characters']],
      [apiError(400, 'invalidPublishAt'), 'invalidPublishAt', ['future time']],
      [apiError(400, 'invalidCategoryId'), 'invalidCategoryId', ['youtube.categoryId', 'config/channel.json']],
      [apiError(403, 'forbiddenPrivacySetting'), 'forbiddenPrivacySetting', ['youtube.privacyStatus']],
      [apiError(401, 'youtubeSignupRequired'), 'youtubeSignupRequired', ['no YouTube channel', 'scripts/youtube-auth.ts --language te']],
      [apiError(403, 'accessNotConfigured'), 'accessNotConfigured', ['YouTube Data API v3 is not enabled', 'docs/YOUTUBE_SETUP.md']],
      [apiError(403, 'insufficientPermissions'), 'insufficientPermissions', ['YT_REFRESH_TOKEN_TE', 'scripts/youtube-auth.ts --language te']],
      [tokenError(400, 'invalid_grant'), 'invalid_grant', ['no longer works', 'scripts/youtube-auth.ts --language te', 'YT_REFRESH_TOKEN_TE', 'When a token dies']],
      [tokenError(401, 'invalid_client', 'The OAuth client was not found.'), 'invalid_client', ['YT_CLIENT_ID', 'YT_CLIENT_SECRET', 'six months']],
    ];
    for (const [thrown, reason, phrases] of cases) {
      const yt = fakeYoutube();
      yt.client.videos.insert.mockImplementationOnce(failWith(thrown));
      const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
      expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
      expect(yt.sleeps).toEqual([]);
      expect(error.reason).toBe(reason);
      expect(error.outcomeUnknown).toBe(false);
      for (const phrase of phrases) expect(error.message).toContain(phrase);
    }
  });

  it('removes anything shaped like a Google credential from the text it repeats', async () => {
    const leaky = [
      'Invalid Credentials for Bearer ya29.a0AfH6SMBxSECRETxSECRET-abc_123',
      'token 1//0gSECRETrefresh-token_value was revoked',
      'client secret GOCSPX-SECRETsecretSECRET is wrong',
    ];
    for (const message of leaky) {
      const yt = fakeYoutube();
      yt.client.videos.insert.mockImplementationOnce(failWith(apiError(400, 'badRequest', message)));
      const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
      expect(error.message).not.toMatch(/SECRET/);
      expect(error.message).toContain('[removed]');
    }
    // A plain sentence about tokens is left alone.
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementationOnce(failWith(apiError(400, 'badRequest', 'The request is missing a valid API key.')));
    expect((await failure(uploadShort(request(), CREDENTIALS, yt.deps))).message).toContain('The request is missing a valid API key.');
  });

  it('keeps the request, its headers and the original error out of what it throws', async () => {
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementationOnce(failWith(apiError(403, 'quotaExceeded')));
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(error.cause).toBeUndefined();
    expect(JSON.stringify({...error, message: error.message, stack: error.stack})).not.toContain('SECRET-ACCESS-TOKEN');
  });

  it('fails without a second insert when YouTube answers success with no video id', async () => {
    const yt = fakeYoutube();
    yt.client.videos.insert.mockImplementationOnce(async (params) => {
      (params.media.body as fs.ReadStream).destroy();
      return {data: {}};
    });
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('no-video-id');
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
  });
});

describe('uploadShort: retry rules for reads', () => {
  it('retries the channel lookup and the read-back on anything temporary', async () => {
    const yt = fakeYoutube();
    yt.client.channels.list.mockRejectedValueOnce(apiError(500, 'backendError')).mockRejectedValueOnce(networkError('ECONNRESET'));
    yt.client.videos.list.mockRejectedValueOnce(networkError('ETIMEDOUT'));
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
    expect(yt.client.channels.list).toHaveBeenCalledTimes(3);
    expect(yt.client.videos.list).toHaveBeenCalledTimes(2);
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
    expect(yt.sleeps).toEqual([1_000, 4_000, 1_000]);
  });

  it('stops after four attempts and does not upload', async () => {
    const yt = fakeYoutube();
    yt.client.channels.list.mockRejectedValue(apiError(503, 'backendError'));
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(yt.client.channels.list).toHaveBeenCalledTimes(4);
    expect(yt.sleeps).toEqual([1_000, 4_000, 15_000]);
    expect(error.message).toContain('find out which YouTube channel this token belongs to');
    expect(yt.client.videos.insert).not.toHaveBeenCalled();
  });

  it('does not retry a dead refresh token, and never reaches the insert', async () => {
    const yt = fakeYoutube();
    yt.client.channels.list.mockRejectedValue(tokenError(400, 'invalid_grant'));
    const error = await failure(uploadShort(request(), CREDENTIALS, yt.deps));
    expect(yt.client.channels.list).toHaveBeenCalledTimes(1);
    expect(error.reason).toBe('invalid_grant');
    expect(error.message).toContain('YT_REFRESH_TOKEN_TE');
    expect(yt.client.videos.insert).not.toHaveBeenCalled();
  });
});

describe('uploadShort: never uploads the same Short twice', () => {
  const title = (): string => request().metadata.title;

  it('reports the existing video instead of uploading when the title is already on the channel', async () => {
    const yt = fakeYoutube();
    yt.state.uploads = [
      {videoId: 'older0001', title: 'Caching 59 seconds లో'},
      {videoId: 'existing01', title: ` ${title()} `},
    ];
    yt.client.videos.list.mockResolvedValue({
      data: {items: [{id: 'existing01', snippet: {defaultAudioLanguage: 'te'}, status: {uploadStatus: 'processed', privacyStatus: 'private'}}]},
    });
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).not.toHaveBeenCalled();
    expect(yt.client.playlistItems.list).toHaveBeenCalledWith({part: ['snippet'], playlistId: CHANNEL.uploads, maxResults: 50}, {retry: false, timeout: 60_000});
    expect(result.videoId).toBe('existing01');
    expect(result.url).toBe('https://www.youtube.com/shorts/existing01');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('already on the channel');
    expect(result.warnings[0]).toContain('nothing was uploaded');
  });

  it('does not take a same-titled video in another language for this one', async () => {
    // One channel shared by two languages, and a title that is the same in both.
    const yt = fakeYoutube();
    yt.state.uploads = [{videoId: 'hindi0001', title: title()}];
    yt.client.videos.list.mockResolvedValueOnce({data: {items: [{id: 'hindi0001', snippet: {defaultLanguage: 'hi'}}]}});
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.list).toHaveBeenNthCalledWith(1, {part: ['snippet'], id: ['hindi0001']}, {retry: false, timeout: 60_000});
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
    expect(result.warnings).toEqual([]);
  });

  it('picks the upload in its own language when both are on the channel', async () => {
    const yt = fakeYoutube();
    yt.state.uploads = [
      {videoId: 'hindi0001', title: title()},
      {videoId: 'telugu001', title: title()},
    ];
    yt.client.videos.list.mockResolvedValueOnce({
      data: {items: [{id: 'hindi0001', snippet: {defaultLanguage: 'hi'}}, {id: 'telugu001', snippet: {defaultLanguage: 'te-IN'}}]},
    });
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).not.toHaveBeenCalled();
    expect(result.warnings[0]).toContain('https://www.youtube.com/shorts/telugu001');
  });

  it('treats a title match as the same video when its language cannot be read', async () => {
    const yt = fakeYoutube();
    yt.state.uploads = [{videoId: 'existing01', title: title()}];
    yt.client.videos.list.mockRejectedValueOnce(apiError(400, 'badRequest')).mockResolvedValue({
      data: {items: [{id: 'existing01', snippet: {defaultAudioLanguage: 'te'}, status: {uploadStatus: 'processed', privacyStatus: 'private'}}]},
    });
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).not.toHaveBeenCalled();
    expect(result.videoId).toBe('existing01');
  });

  it('finishes what an earlier run left undone, without duplicating captions or playlist entries', async () => {
    const missing = fakeYoutube();
    missing.state.uploads = [{videoId: NEW_VIDEO_ID, title: title()}];
    const completed = await uploadShort(request({captionsFile: files.captions, playlistId: 'PL_telugu'}), CREDENTIALS, missing.deps);
    expect(completed.captionsUploaded).toBe(true);
    expect(completed.addedToPlaylist).toBe(true);
    expect(missing.client.captions.insert).toHaveBeenCalledTimes(1);
    expect(missing.client.playlistItems.insert).toHaveBeenCalledTimes(1);
    expect(missing.client.playlistItems.list).toHaveBeenLastCalledWith({part: ['id'], playlistId: 'PL_telugu', videoId: NEW_VIDEO_ID, maxResults: 1}, {retry: false, timeout: 60_000});

    const present = fakeYoutube();
    present.state.uploads = [{videoId: NEW_VIDEO_ID, title: title()}];
    present.client.captions.list.mockResolvedValue({
      data: {items: [{snippet: {language: 'te', trackKind: 'standard'}}]},
    });
    present.client.playlistItems.list.mockImplementation(async (params) =>
      params.playlistId === CHANNEL.uploads
        ? {data: {items: [{snippet: {title: title(), resourceId: {videoId: NEW_VIDEO_ID}}}]}}
        : {data: {items: [{id: 'item001'}]}},
    );
    const untouched = await uploadShort(request({captionsFile: files.captions, playlistId: 'PL_telugu'}), CREDENTIALS, present.deps);
    expect(untouched.captionsUploaded).toBe(true);
    expect(untouched.addedToPlaylist).toBe(true);
    expect(present.client.captions.insert).not.toHaveBeenCalled();
    expect(present.client.playlistItems.insert).not.toHaveBeenCalled();
  });

  it("does not mistake YouTube's automatic captions for the uploaded track", async () => {
    const yt = fakeYoutube();
    yt.state.uploads = [{videoId: NEW_VIDEO_ID, title: title()}];
    yt.client.captions.list.mockResolvedValue({data: {items: [{snippet: {language: 'te', trackKind: 'asr'}}, {snippet: {language: 'en', trackKind: 'standard'}}]}});
    await uploadShort(request({captionsFile: files.captions}), CREDENTIALS, yt.deps);
    expect(yt.client.captions.insert).toHaveBeenCalledTimes(1);
  });

  it('leaves an existing video as it is when its privacy differs, with a warning', async () => {
    const yt = fakeYoutube();
    yt.state.uploads = [{videoId: NEW_VIDEO_ID, title: title()}];
    yt.state.status = {privacyStatus: 'public'};
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(result.privacyStatus).toBe('public');
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[1]).toContain('existing video is public, not private');
  });

  it('uploads normally to a channel that has no uploads list yet', async () => {
    const yt = fakeYoutube();
    yt.client.playlistItems.list.mockRejectedValueOnce(apiError(404, 'playlistNotFound'));
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
    expect(result.warnings).toEqual([]);
  });

  it('uploads with a warning when the check itself is refused', async () => {
    const yt = fakeYoutube();
    yt.client.playlistItems.list.mockRejectedValueOnce(apiError(403, 'forbidden', 'Forbidden'));
    const result = await uploadShort(request(), CREDENTIALS, yt.deps);
    expect(yt.client.videos.insert).toHaveBeenCalledTimes(1);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('Could not check the channel for an earlier upload');
  });
});
