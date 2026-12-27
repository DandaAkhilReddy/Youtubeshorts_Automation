/**
 * The request for a take is sent once (src/tts/elevenlabs.ts). The voice service is never called: the client is
 * handed a fetch that answers by itself and counts what it was asked.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ElevenLabsClient} from '@elevenlabs/elevenlabs-js';
import {afterEach, describe, expect, it} from 'vitest';
import {synthesize, TAKE_MAY_BE_BILLED, type TtsRequest} from '../../src/tts/elevenlabs';

const request: TtsRequest = {text: 'One box takes every request.', voiceId: 'voice', modelId: 'model', language: 'en', stability: 0.5, similarityBoost: 0.75, seed: 7};

const dirs: string[] = [];
const cacheDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'take-once-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, {recursive: true, force: true});
});

/** A client that would send a failed request again twice, as the one in use does, over a fetch that answers `answers` in turn. */
function fakeService(answers: (() => Response)[]): {service: ElevenLabsClient; posts: string[]} {
  const posts: string[] = [];
  let asked = 0;
  const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    posts.push(`${init?.method ?? 'GET'} ${String(input instanceof Request ? input.url : input)}`);
    const answer = answers[Math.min(asked, answers.length - 1)]!;
    asked += 1;
    return answer();
  }) as typeof fetch;
  return {service: new ElevenLabsClient({apiKey: 'not-a-key', maxRetries: 2, fetch: fake}), posts};
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', ...headers}});

const recorded = (): Response =>
  json(
    200,
    {audio_base64: Buffer.from('mp3').toString('base64'), alignment: {characters: ['O'], character_start_times_seconds: [0], character_end_times_seconds: [0.1]}},
    {'character-cost': '28', 'request-id': 'req-1'},
  );

describe('the request for a take', () => {
  it('is posted once when the service answers 504, although a second post would have succeeded', async () => {
    const {service, posts} = fakeService([() => json(504, {detail: {status: 'gateway_timeout', message: 'upstream timed out'}}), recorded]);
    const dir = cacheDir();
    await expect(synthesize(request, dir, service)).rejects.toThrow(/ElevenLabs 504/);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatch(/^POST .*\/v1\/text-to-speech\/voice\/with-timestamps/);
    // Nothing was kept, so the next run would ask, and pay, again.
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it.each([408, 500, 502, 503, 504])('says after a %i that the take may be charged and that credits should be checked first', async (status) => {
    const {service, posts} = fakeService([() => json(status, {detail: 'no'})]);
    await expect(synthesize(request, cacheDir(), service)).rejects.toThrow(TAKE_MAY_BE_BILLED);
    expect(posts).toHaveLength(1);
  });

  it.each([401, 402, 404, 429])('does not say so after a %i, which the service answers before it records anything, and still posts once', async (status) => {
    const {service, posts} = fakeService([() => json(status, {detail: 'no'}), recorded]);
    const failure = await synthesize(request, cacheDir(), service).then(
      () => null,
      (error: Error) => error,
    );
    expect(failure?.message).toContain(`ElevenLabs ${status}`);
    expect(failure?.message).not.toContain(TAKE_MAY_BE_BILLED);
    expect(posts).toHaveLength(1);
  });

  it('keeps the take of a request that succeeds, and asks nothing the second time', async () => {
    const {service, posts} = fakeService([recorded]);
    const dir = cacheDir();
    const first = await synthesize(request, dir, service);
    expect(first).toMatchObject({cached: false, creditsCharged: 28, requestId: 'req-1'});
    const second = await synthesize(request, dir, service);
    expect(second.cached).toBe(true);
    expect(posts).toHaveLength(1);
  });
});
