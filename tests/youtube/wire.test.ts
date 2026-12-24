/**
 * Runs the real @googleapis/youtube and google-auth-library code against a
 * stand-in for `fetch`, so no socket is ever opened. This is what shows that
 * the request really leaves in the shape the fake-client tests assume, that
 * the library does not retry behind our back, and that the errors it throws
 * are read correctly.
 */
import fs from 'node:fs';
import {Readable} from 'node:stream';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {YoutubeError} from '../../src/youtube/errors';
import {createYoutubeClient, uploadShort, whoAmI} from '../../src/youtube/upload';
import {CHANNEL, NEW_VIDEO_ID, NOW, SRT_TEXT, VIDEO_BYTES, baseRequest, fixtureFiles} from './fake';

const CREDENTIALS = {clientId: 'client-id.apps.googleusercontent.com', clientSecret: 'client-secret-value', refreshToken: 'refresh-token-value'};

type Seen = {method: string; url: URL; headers: Headers; body: Buffer};
type Answer = {status: number; body: unknown} | Error;
type Route = (seen: Seen) => Answer | undefined;

const json = (status: number, body: unknown): Answer => ({status, body});
const apiFailure = (status: number, reason: string, message = reason): Answer =>
  json(status, {error: {code: status, message, errors: [{message, domain: 'youtube.video', reason}]}});

async function bodyOf(body: unknown): Promise<Buffer> {
  if (body === undefined || body === null) return Buffer.alloc(0);
  if (typeof body === 'string') return Buffer.from(body);
  if (body instanceof URLSearchParams) return Buffer.from(body.toString());
  if (body instanceof Readable) {
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(Buffer.from(chunk as Uint8Array | string));
    return Buffer.concat(chunks);
  }
  throw new Error(`the stand-in fetch does not understand a body of type ${Object.prototype.toString.call(body)}`);
}

function parseMultipart(seen: Seen): Array<{type: string; content: Buffer}> {
  const boundary = /boundary=(.+)$/.exec(seen.headers.get('content-type') ?? '')?.[1];
  if (!boundary) throw new Error('not a multipart request');
  const raw = seen.body.toString('latin1');
  return raw
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => {
      const split = part.indexOf('\r\n\r\n');
      const type = /content-type: (.+)/i.exec(part.slice(0, split))?.[1]?.trim() ?? '';
      return {type, content: Buffer.from(part.slice(split + 4).replace(/\r\n$/, ''), 'latin1')};
    });
}

/** A world in which YouTube behaves, unless `routes` say otherwise for a request. */
function world(...routes: Route[]) {
  const seen: Seen[] = [];
  let insertedBody: {snippet?: Record<string, unknown>; status?: Record<string, unknown>} = {};

  const defaults: Route = (request) => {
    const {host, pathname} = request.url;
    if (host === 'oauth2.googleapis.com' && pathname === '/token') {
      return json(200, {access_token: 'access-token-1', expires_in: 3599, token_type: 'Bearer', scope: 'https://www.googleapis.com/auth/youtube.force-ssl'});
    }
    if (host !== 'youtube.googleapis.com') return undefined;
    if (request.method === 'GET' && pathname === '/youtube/v3/channels') {
      return json(200, {items: [{id: CHANNEL.id, snippet: {title: CHANNEL.title}, contentDetails: {relatedPlaylists: {uploads: CHANNEL.uploads}}}]});
    }
    if (request.method === 'GET' && pathname === '/youtube/v3/playlistItems') return json(200, {items: []});
    if (request.method === 'POST' && pathname === '/upload/youtube/v3/videos') {
      insertedBody = JSON.parse(parseMultipart(request)[0]!.content.toString('utf8'));
      return json(200, {kind: 'youtube#video', id: NEW_VIDEO_ID});
    }
    if (request.method === 'GET' && pathname === '/youtube/v3/videos') {
      return json(200, {items: [{id: NEW_VIDEO_ID, snippet: insertedBody.snippet, status: {...insertedBody.status, uploadStatus: 'processed'}}]});
    }
    if (request.method === 'POST' && pathname === '/upload/youtube/v3/captions') return json(200, {id: 'caption001'});
    if (request.method === 'POST' && pathname === '/youtube/v3/playlistItems') return json(200, {id: 'item001'});
    return undefined;
  };

  const fetchImplementation = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request: Seen = {
      method: (init?.method ?? 'GET').toUpperCase(),
      url: new URL(String(input)),
      headers: new Headers(init?.headers),
      body: await bodyOf(init?.body),
    };
    seen.push(request);
    let answer: Answer | undefined;
    for (const route of [...routes, defaults]) {
      answer = route(request);
      if (answer !== undefined) break;
    }
    if (answer === undefined) throw new Error(`the test did not expect ${request.method} ${request.url.href}`);
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer.body), {status: answer.status, headers: {'content-type': 'application/json; charset=UTF-8'}});
  }) as typeof fetch;

  const sleeps: number[] = [];
  const deps = {
    client: createYoutubeClient(CREDENTIALS, {fetchImplementation}),
    sleep: async (ms: number): Promise<void> => {
      sleeps.push(ms);
    },
    now: () => NOW,
  };
  const to = (method: string, pathname: string): Seen[] => seen.filter((request) => request.method === method && request.url.pathname === pathname);
  return {seen, sleeps, deps, to};
}

/** Answer the nth and later matching requests normally, the first `times` with `answer`. */
const first = (times: number, method: string, pathname: string, answer: () => Answer): Route => {
  let count = 0;
  return (request) => (request.method === method && request.url.pathname === pathname && count++ < times ? answer() : undefined);
};

const fetchFailed = (code: string): Error =>
  Object.assign(new TypeError('fetch failed'), {cause: Object.assign(new Error(`connect ${code}`), {code})});

let files: ReturnType<typeof fixtureFiles>;
beforeAll(() => {
  files = fixtureFiles();
});
afterAll(() => {
  fs.rmSync(files.dir, {recursive: true, force: true});
});

async function failure(run: Promise<unknown>): Promise<YoutubeError> {
  try {
    await run;
  } catch (error) {
    expect(error).toBeInstanceOf(YoutubeError);
    return error as YoutubeError;
  }
  throw new Error('expected a failure');
}

describe('the real client library, with fetch replaced', () => {
  it('uploads with one multipart POST that carries every explicit field', async () => {
    const yt = world();
    const result = await uploadShort({...baseRequest(files), captionsFile: files.captions, playlistId: 'PL_telugu'}, CREDENTIALS, yt.deps);
    expect(result).toMatchObject({videoId: NEW_VIDEO_ID, privacyStatus: 'private', uploadStatus: 'processed', captionsUploaded: true, addedToPlaylist: true, warnings: []});

    const inserts = yt.to('POST', '/upload/youtube/v3/videos');
    expect(inserts).toHaveLength(1);
    const insert = inserts[0]!;
    expect(insert.url.origin).toBe('https://youtube.googleapis.com');
    expect(insert.url.searchParams.getAll('part')).toEqual(['snippet', 'status', 'paidProductPlacementDetails']);
    expect(insert.url.searchParams.get('notifySubscribers')).toBe('true');
    expect(insert.url.searchParams.get('uploadType')).toBe('multipart');
    expect(insert.headers.get('authorization')).toBe('Bearer access-token-1');
    expect(insert.headers.get('content-type')).toMatch(/^multipart\/related; boundary=/);

    const [resource, media] = parseMultipart(insert);
    expect(resource!.type).toBe('application/json');
    expect(JSON.parse(resource!.content.toString('utf8'))).toEqual({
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
    });
    expect(media!.type).toBe('video/mp4');
    expect(media!.content.equals(VIDEO_BYTES)).toBe(true);
  });

  it('talks only to youtube.googleapis.com and oauth2.googleapis.com, and refreshes the token once', async () => {
    const yt = world();
    await uploadShort({...baseRequest(files), captionsFile: files.captions, playlistId: 'PL_telugu'}, CREDENTIALS, yt.deps);
    expect([...new Set(yt.seen.map((request) => request.url.host))].sort()).toEqual(['oauth2.googleapis.com', 'youtube.googleapis.com']);

    const refreshes = yt.to('POST', '/token');
    expect(refreshes).toHaveLength(1);
    const form = new URLSearchParams(refreshes[0]!.body.toString());
    expect(Object.fromEntries(form)).toEqual({
      grant_type: 'refresh_token',
      refresh_token: CREDENTIALS.refreshToken,
      client_id: CREDENTIALS.clientId,
      client_secret: CREDENTIALS.clientSecret,
    });

    expect(yt.seen.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'POST /token',
      'GET /youtube/v3/channels',
      'GET /youtube/v3/playlistItems',
      'POST /upload/youtube/v3/videos',
      'GET /youtube/v3/videos',
      'POST /upload/youtube/v3/captions',
      'POST /youtube/v3/playlistItems',
    ]);
  });

  it('sends the channel lookup, the read-back, the captions and the playlist item as documented', async () => {
    const yt = world();
    await uploadShort({...baseRequest(files), captionsFile: files.captions, playlistId: 'PL_telugu'}, CREDENTIALS, yt.deps);

    const channels = yt.to('GET', '/youtube/v3/channels')[0]!;
    expect(channels.url.searchParams.get('mine')).toBe('true');
    expect(channels.url.searchParams.getAll('part')).toEqual(['snippet', 'contentDetails']);

    const readBack = yt.to('GET', '/youtube/v3/videos')[0]!;
    expect(readBack.url.searchParams.getAll('id')).toEqual([NEW_VIDEO_ID]);
    expect(readBack.url.searchParams.getAll('part')).toEqual(['snippet', 'status', 'processingDetails']);

    const captions = yt.to('POST', '/upload/youtube/v3/captions')[0]!;
    expect(captions.url.searchParams.get('uploadType')).toBe('multipart');
    expect(captions.url.searchParams.has('sync')).toBe(false);
    const [track, file] = parseMultipart(captions);
    expect(JSON.parse(track!.content.toString('utf8'))).toEqual({snippet: {videoId: NEW_VIDEO_ID, language: 'te', name: '', isDraft: false}});
    expect(file!.content.toString('utf8')).toBe(SRT_TEXT);

    const item = yt.to('POST', '/youtube/v3/playlistItems')[0]!;
    expect(JSON.parse(item.body.toString('utf8'))).toEqual({snippet: {playlistId: 'PL_telugu', resourceId: {kind: 'youtube#video', videoId: NEW_VIDEO_ID}}});
  });

  it('whoAmI costs one call', async () => {
    const yt = world();
    expect(await whoAmI(CREDENTIALS, yt.deps)).toEqual({channelId: CHANNEL.id, channelTitle: CHANNEL.title});
    expect(yt.to('GET', '/youtube/v3/channels')).toHaveLength(1);
  });

  it('reads a real quota error, and the library does not re-send the insert on its own', async () => {
    const yt = world(first(Infinity, 'POST', '/upload/youtube/v3/videos', () => apiFailure(403, 'quotaExceeded', 'The request cannot be completed because you have exceeded your <a href="/youtube/v3/getting-started#quota">quota</a>.')));
    const error = await failure(uploadShort(baseRequest(files), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('quotaExceeded');
    expect(error.status).toBe(403);
    expect(error.message).toContain('Could not upload the Telugu video (403 quotaExceeded): The request cannot be completed because you have exceeded your quota.');
    expect(error.message).toContain('midnight Pacific Time');
    expect(yt.to('POST', '/upload/youtube/v3/videos')).toHaveLength(1);
  });

  it('reads the channel upload cap as its own case', async () => {
    const yt = world(first(Infinity, 'POST', '/upload/youtube/v3/videos', () => apiFailure(400, 'uploadLimitExceeded', 'The user has exceeded the number of videos they may upload.')));
    const error = await failure(uploadShort(baseRequest(files), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('uploadLimitExceeded');
    expect(error.message).toContain('Wait 24 hours');
    expect(yt.to('POST', '/upload/youtube/v3/videos')).toHaveLength(1);
  });

  it('retries a 503 itself, after looking on the channel, sending the whole file again each time', async () => {
    const yt = world(first(2, 'POST', '/upload/youtube/v3/videos', () => apiFailure(503, 'backendError', 'Backend Error')));
    const result = await uploadShort(baseRequest(files), CREDENTIALS, yt.deps);
    const inserts = yt.to('POST', '/upload/youtube/v3/videos');
    expect(inserts).toHaveLength(3);
    for (const insert of inserts) expect(parseMultipart(insert)[1]!.content.equals(VIDEO_BYTES)).toBe(true);
    expect(yt.sleeps).toEqual([20_000, 20_000]);
    expect(yt.to('GET', '/youtube/v3/playlistItems')).toHaveLength(3);
    expect(result.warnings[0]).toContain('needed 3 attempts');
  });

  it('recognises a dead refresh token from the real token error and sends nothing to YouTube', async () => {
    const yt = world((request) => (request.url.host === 'oauth2.googleapis.com' ? json(400, {error: 'invalid_grant', error_description: 'Token has been expired or revoked.'}) : undefined));
    const error = await failure(uploadShort(baseRequest(files), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('invalid_grant');
    expect(error.message).toContain('Token has been expired or revoked.');
    expect(error.message).toContain('npx tsx scripts/youtube-auth.ts --language te');
    expect(error.message).toContain('YT_REFRESH_TOKEN_TE');
    expect(yt.seen.every((request) => request.url.host === 'oauth2.googleapis.com')).toBe(true);
    expect(yt.sleeps).toEqual([]);
  });

  it('recognises a deleted or mistyped OAuth client', async () => {
    const yt = world((request) => (request.url.host === 'oauth2.googleapis.com' ? json(401, {error: 'invalid_client', error_description: 'The OAuth client was not found.'}) : undefined));
    const error = await failure(whoAmI(CREDENTIALS, yt.deps));
    expect(error.reason).toBe('invalid_client');
    expect(error.message).toContain('YT_CLIENT_SECRET');
  });

  it('does not re-send the video when the connection drops mid-upload', async () => {
    const yt = world(first(Infinity, 'POST', '/upload/youtube/v3/videos', () => fetchFailed('ECONNRESET')));
    const error = await failure(uploadShort(baseRequest(files), CREDENTIALS, yt.deps));
    expect(error.reason).toBe('upload-outcome-unknown');
    expect(yt.to('POST', '/upload/youtube/v3/videos')).toHaveLength(1);
    expect(yt.to('GET', '/youtube/v3/playlistItems')).toHaveLength(2);
  });

  it('does re-send when the name lookup failed, since nothing left the machine', async () => {
    const yt = world(first(1, 'POST', '/upload/youtube/v3/videos', () => fetchFailed('ENOTFOUND')));
    const result = await uploadShort(baseRequest(files), CREDENTIALS, yt.deps);
    expect(result.videoId).toBe(NEW_VIDEO_ID);
    expect(yt.to('POST', '/upload/youtube/v3/videos')).toHaveLength(2);
  });

  it('retries reads by its own schedule only: four attempts, not four times the library default', async () => {
    const yt = world(first(Infinity, 'GET', '/youtube/v3/channels', () => apiFailure(500, 'backendError', 'Backend Error')));
    const error = await failure(uploadShort(baseRequest(files), CREDENTIALS, yt.deps));
    expect(error.status).toBe(500);
    expect(yt.to('GET', '/youtube/v3/channels')).toHaveLength(4);
    expect(yt.to('POST', '/upload/youtube/v3/videos')).toHaveLength(0);
  });

  it('never puts the token, the client secret or the access token in an error', async () => {
    const routes: Route[] = [
      first(Infinity, 'POST', '/upload/youtube/v3/videos', () => apiFailure(403, 'quotaExceeded')),
      (request) => (request.url.host === 'oauth2.googleapis.com' ? json(400, {error: 'invalid_grant', error_description: 'Bad Request'}) : undefined),
      first(Infinity, 'GET', '/youtube/v3/channels', () => fetchFailed('ECONNRESET')),
    ];
    for (const route of routes) {
      const yt = world(route);
      const error = await failure(uploadShort(baseRequest(files), CREDENTIALS, yt.deps));
      const everything = `${error.message}\n${error.stack}\n${JSON.stringify(error)}`;
      for (const secret of [CREDENTIALS.refreshToken, CREDENTIALS.clientSecret, 'access-token-1']) expect(everything).not.toContain(secret);
      expect(error.cause).toBeUndefined();
    }
  });
});
