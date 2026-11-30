/**
 * A stand-in for the YouTube client that records every call and behaves like a
 * small channel: it has an uploads list, remembers the last inserted video and
 * reads it back with the status that was requested unless a test says otherwise.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {youtube_v3} from '@googleapis/youtube';
import {vi} from 'vitest';
import type {UploadRequest, YoutubeApi} from '../../src/youtube/upload';

export const CHANNEL = {id: 'UC_telugu_0001', title: 'System Design Telugu', uploads: 'UU_telugu_0001'};
export const NEW_VIDEO_ID = 'newVideo001';
export const NOW = new Date('2026-11-28T08:00:00Z');

export const VIDEO_BYTES = Buffer.from('not really an mp4, but the uploader must send exactly these bytes');
export const SRT_TEXT = '1\n00:00:00,300 --> 00:00:02,000\nఒక్క server సరిపోదు.\n';

export function fixtureFiles(): {dir: string; video: string; captions: string; empty: string} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-upload-test-'));
  const video = path.join(dir, 'load-balancing-te.mp4');
  const captions = path.join(dir, 'load-balancing-te.srt');
  const empty = path.join(dir, 'empty.mp4');
  fs.writeFileSync(video, VIDEO_BYTES);
  fs.writeFileSync(captions, SRT_TEXT);
  fs.writeFileSync(empty, '');
  return {dir, video, captions, empty};
}

export const baseRequest = (files: {video: string}): UploadRequest => ({
  file: files.video,
  language: 'te',
  metadata: {
    title: 'Load Balancing 59 seconds లో అర్థం చేసుకోండి',
    description: 'ఒక్క server ఎందుకు సరిపోదు.\n\nEpisode 1\n#systemdesign #telugu',
    tags: ['load balancing', 'system design telugu'],
  },
  privacyStatus: 'private',
  categoryId: '27',
  containsSyntheticMedia: false,
  clonedVoice: false,
  notifySubscribers: true,
  expectedChannelId: CHANNEL.id,
});

/** An error shaped like the ones the Google client throws for an API error response. */
export function apiError(status: number, reason: string, message = `${reason} happened`): Error {
  return Object.assign(new Error(message), {
    status,
    config: {url: 'https://youtube.googleapis.com/youtube/v3/videos', headers: {authorization: 'Bearer ya29.SECRET-ACCESS-TOKEN'}},
    response: {
      status,
      data: {error: {code: status, message, errors: [{message, domain: 'youtube.quota', reason}]}},
    },
  });
}

/** A failure with no HTTP response at all. */
export function networkError(code: string): Error {
  return Object.assign(new Error(`request to https://youtube.googleapis.com/upload/youtube/v3/videos failed, reason: ${code}`), {
    code,
    config: {url: 'https://youtube.googleapis.com/upload/youtube/v3/videos'},
  });
}

/** A failure of the access-token refresh, which happens before the API request is sent. */
export function tokenError(status: number, oauth: string | null, description = 'Token has been expired or revoked.'): Error {
  return Object.assign(new Error(oauth ?? 'token endpoint unavailable'), {
    status,
    config: {url: 'https://oauth2.googleapis.com/token'},
    response: {status, data: oauth === null ? '<html>Service Unavailable</html>' : {error: oauth, error_description: description}},
  });
}

async function drain(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

/** A mock implementation that fails the way a real call would: without leaving the file stream open. */
export const failWith =
  (error: Error) =>
  async (params: {media?: {body: NodeJS.ReadableStream}}): Promise<never> => {
    (params.media?.body as fs.ReadStream | undefined)?.destroy();
    throw error;
  };

export function fakeYoutube() {
  const state = {
    /** What the channel's uploads list returns, newest first. */
    uploads: [] as Array<{videoId: string; title: string}>,
    /** Overrides for the status of the video that is read back. */
    status: {} as youtube_v3.Schema$VideoStatus,
    inserted: null as Parameters<YoutubeApi['videos']['insert']>[0] | null,
    videoBodies: [] as Buffer[],
    captionBodies: [] as Buffer[],
    /** Every call in order, as "resource.method". */
    order: [] as string[],
  };

  const readBack = (): youtube_v3.Schema$Video => ({
    id: NEW_VIDEO_ID,
    snippet: {...(state.inserted?.requestBody.snippet ?? {defaultAudioLanguage: 'te'}), channelId: CHANNEL.id},
    status: {
      uploadStatus: 'processed',
      privacyStatus: state.inserted?.requestBody.status?.privacyStatus ?? 'private',
      publishAt: state.inserted?.requestBody.status?.publishAt,
      madeForKids: false,
      ...state.status,
    },
    processingDetails: {processingStatus: 'succeeded'},
  });

  const client = {
    channels: {
      list: vi.fn<YoutubeApi['channels']['list']>(async () => {
        state.order.push('channels.list');
        return {
          data: {
            items: [{id: CHANNEL.id, snippet: {title: CHANNEL.title}, contentDetails: {relatedPlaylists: {uploads: CHANNEL.uploads}}}],
          },
        };
      }),
    },
    videos: {
      insert: vi.fn<YoutubeApi['videos']['insert']>(async (params) => {
        state.order.push('videos.insert');
        state.videoBodies.push(await drain(params.media.body));
        state.inserted = params;
        return {data: {id: NEW_VIDEO_ID}};
      }),
      list: vi.fn<YoutubeApi['videos']['list']>(async () => {
        state.order.push('videos.list');
        return {data: {items: [readBack()]}};
      }),
    },
    captions: {
      insert: vi.fn<YoutubeApi['captions']['insert']>(async (params) => {
        state.order.push('captions.insert');
        state.captionBodies.push(await drain(params.media.body));
        return {data: {id: 'caption001'}};
      }),
      list: vi.fn<YoutubeApi['captions']['list']>(async () => {
        state.order.push('captions.list');
        return {data: {items: []}};
      }),
    },
    playlistItems: {
      insert: vi.fn<YoutubeApi['playlistItems']['insert']>(async () => {
        state.order.push('playlistItems.insert');
        return {data: {id: 'item001'}};
      }),
      list: vi.fn<YoutubeApi['playlistItems']['list']>(async (params) => {
        state.order.push('playlistItems.list');
        if (params.playlistId !== CHANNEL.uploads) return {data: {items: []}};
        return {
          data: {
            items: state.uploads.map((upload) => ({snippet: {title: upload.title, resourceId: {kind: 'youtube#video', videoId: upload.videoId}}})),
          },
        };
      }),
    },
  } satisfies YoutubeApi;

  const sleeps: number[] = [];
  const sleep = async (ms: number): Promise<void> => {
    sleeps.push(ms);
  };

  return {client, state, sleeps, deps: {client, sleep, now: () => NOW}, readBack};
}
