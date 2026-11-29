/**
 * What OneDrive needs that a local folder does not: signing in and staying
 * signed in, the rules of upload sessions, throttling, paging, and never
 * letting a secret into a message. Everything runs against the fake Graph.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {loadConfig, type Config} from '../../src/pipeline/config';
import {redact} from '../../src/storage/auth';
import {openStorage, signInAge} from '../../src/storage/index';
import {FRAGMENT_UNIT, driveBase, nextExpectedByte} from '../../src/storage/onedrive';
import {StorageError, type Storage} from '../../src/storage/types';
import {CLIENT_ID, CLIENT_SECRET, GITHUB_JWT, GITHUB_REQUEST_TOKEN, GITHUB_REQUEST_URL, REFRESH_TOKEN, TENANT_ID, fakeGraph, type FakeGraph} from './fakeGraph';

const DELEGATED_ENV = {ONEDRIVE_CLIENT_ID: CLIENT_ID, ONEDRIVE_REFRESH_TOKEN: REFRESH_TOKEN};

let dir: string;
let graph: FakeGraph;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-onedrive-'));
  graph = fakeGraph();
});
afterEach(() => fs.rmSync(dir, {recursive: true, force: true}));

const shipped = loadConfig();
const config = (onedrive: Partial<Config['storage']['onedrive']> = {}): Config => ({...shipped, storage: {...shipped.storage, backend: 'onedrive', onedrive: {...shipped.storage.onedrive, ...onedrive}}});

const open = (env: NodeJS.ProcessEnv = DELEGATED_ENV, settings: Partial<Config['storage']['onedrive']> = {}): Storage =>
  openStorage(config(settings), {env, fetch: graph.fetch, sleep: graph.sleep, now: graph.now});

const video = (size: number): string => {
  const file = path.join(dir, `video-${size}.mp4`);
  if (!fs.existsSync(file)) {
    const bytes = Buffer.alloc(size);
    for (let index = 0; index < size; index++) bytes[index] = index % 253;
    fs.writeFileSync(file, bytes);
  }
  return file;
};

const fragments = () => graph.calls.filter((call) => call.url.startsWith('https://upload.fake') && call.method === 'PUT');
const caught = async (promise: Promise<unknown>): Promise<StorageError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof StorageError) return error;
    throw error;
  }
  throw new Error('expected a StorageError');
};

describe('upload sessions', () => {
  it('sends a video in 5 MiB fragments of whole 320 KiB units, in order, without the token, and checks the size it got', async () => {
    const size = 12 * 1024 * 1024 + 12_345;
    await open().upload(video(size), '2026-W49/Review', '2026-12-01 Tue 1 EN Caching.mp4');
    const sent = fragments();
    expect(sent.map((call) => call.contentRange)).toEqual([`bytes 0-5242879/${size}`, `bytes 5242880-10485759/${size}`, `bytes 10485760-${size - 1}/${size}`]);
    expect(sent.slice(0, -1).every((call) => call.bytes % FRAGMENT_UNIT === 0)).toBe(true);
    expect(sent.every((call) => call.auth === null)).toBe(true);
    expect(graph.calls.filter((call) => call.url.startsWith('https://graph.microsoft.com')).every((call) => call.auth?.startsWith('Bearer fake-access-'))).toBe(true);
    expect(graph.file('YouTube Shorts/2026-W49/Review/2026-12-01 Tue 1 EN Caching.mp4')?.length).toBe(size);
  });

  it('sends a fragment that failed again, from the byte the session asks for', async () => {
    graph.fault({method: 'PUT', url: 'https://upload.fake', status: 500});
    const size = 11 * 1024 * 1024;
    await open().upload(video(size), 'w/Review', 'v.mp4');
    expect(graph.file('YouTube Shorts/w/Review/v.mp4')!.equals(fs.readFileSync(video(size)))).toBe(true);
    // The session was asked where to go on, and the first fragment was sent twice.
    expect(graph.calls.some((call) => call.url.startsWith('https://upload.fake') && call.method === 'GET')).toBe(true);
    expect(fragments().map((call) => call.contentRange?.split(' ')[1]?.split('/')[0])).toEqual(['0-5242879', '0-5242879', '5242880-10485759', '10485760-11534335']);
  });

  it('does not send a fragment twice when the server got it but the answer was lost', async () => {
    graph.fault({method: 'PUT', url: 'https://upload.fake', dropAfter: true});
    const size = 11 * 1024 * 1024;
    await open().upload(video(size), 'w/Review', 'v.mp4');
    expect(fragments().map((call) => call.contentRange?.split(' ')[1]?.split('/')[0])).toEqual(['0-5242879', '5242880-10485759', '10485760-11534335']);
    expect(graph.file('YouTube Shorts/w/Review/v.mp4')!.length).toBe(size);
  });

  it('starts over with a new session when the session is gone', async () => {
    graph.fault({method: 'PUT', url: 'https://upload.fake', status: 404, body: {error: {code: 'itemNotFound', message: 'The upload session was not found.'}}});
    const size = 6 * 1024 * 1024;
    await open().upload(video(size), 'w/Review', 'v.mp4');
    expect(graph.calls.filter((call) => call.url.endsWith(':/createUploadSession'))).toHaveLength(2);
    expect(graph.file('YouTube Shorts/w/Review/v.mp4')!.length).toBe(size);
  });

  it('waits as long as OneDrive asks when it throttles a fragment', async () => {
    graph.fault({method: 'PUT', url: 'https://upload.fake', status: 429, retryAfter: '7', body: {error: {code: 'activityLimitReached', message: 'throttled'}}});
    await open().upload(video(6 * 1024 * 1024), 'w/Review', 'v.mp4');
    expect(graph.sleeps).toContain(7_000);
  });

  it('gives up on a fragment that keeps failing, and says to run again', async () => {
    graph.fault({method: 'PUT', url: 'https://upload.fake', status: 500, times: 50});
    const error = await caught(open().upload(video(6 * 1024 * 1024), 'w/Review', 'v.mp4'));
    expect(error.reason).toBe('upload-failed');
    expect(error.message).toMatch(/Run the job again/);
    // The half-sent session is cancelled.
    expect(graph.calls.some((call) => call.url.startsWith('https://upload.fake') && call.method === 'DELETE')).toBe(true);
  });

  it('puts a small file up in one request', async () => {
    await open().writeText('w', 'README.txt', 'hello');
    expect(graph.calls.filter((call) => call.url.endsWith(':/content') && call.method === 'PUT')).toHaveLength(1);
    expect(fragments()).toEqual([]);
  });
});

describe('Graph calls', () => {
  it('waits for Retry-After on a throttled call, and backs off on a server error', async () => {
    graph.fault({method: 'GET', url: '/root:/', status: 429, retryAfter: '3', body: {error: {code: 'activityLimitReached', message: 'slow down'}}});
    graph.fault({method: 'GET', url: '/root:/', status: 503});
    await open().list('w/Review');
    expect(graph.sleeps.slice(0, 2)).toEqual([3_000, 2_000]);
  });

  it('gets a new access token when the old one expires, and refreshes with the newest refresh token', async () => {
    const storage = open();
    await storage.writeText('w', 'a.txt', 'a');
    graph.advance(2 * 3_600_000);
    await storage.writeText('w', 'b.txt', 'b');
    expect(graph.tokenForms.map((form) => form.get('refresh_token'))).toEqual([REFRESH_TOKEN, 'M.C123_BAY.0.U.-rotated-1']);
    expect(graph.tokenForms.every((form) => form.get('scope') === 'Files.ReadWrite offline_access' && form.get('client_secret') === null)).toBe(true);
    // The old refresh token keeps working: Microsoft does not revoke it when it is used.
    expect(graph.refreshTokens.get(REFRESH_TOKEN)).toBe('valid');
  });

  it('asks for a new token once when Graph refuses the one it has', async () => {
    const storage = open();
    await storage.writeText('w', 'a.txt', 'a');
    graph.accessTokens.clear();
    await storage.writeText('w', 'b.txt', 'b');
    expect(graph.tokenForms).toHaveLength(2);
  });

  it('reads a folder of many pages to the end', async () => {
    for (let index = 0; index < 450; index++) graph.put(`YouTube Shorts/w/Review/f-${String(index).padStart(3, '0')}.json`, '{}');
    const files = await open().list('w/Review');
    expect(files).toHaveLength(450);
    expect(graph.calls.filter((call) => call.url.includes('/children')).length).toBe(3);
  });

  it('downloads through the redirect without sending the token there', async () => {
    graph.put('YouTube Shorts/w/Approved/v.mp4', Buffer.from('the video'));
    await open().download('w/Approved', 'v.mp4', path.join(dir, 'v.mp4'));
    expect(fs.readFileSync(path.join(dir, 'v.mp4'), 'utf8')).toBe('the video');
    expect(graph.calls.find((call) => call.url.startsWith('https://download.fake'))!.auth).toBeNull();
  });

  it('finds a folder another run made first instead of making a second one', async () => {
    const storage = open();
    await storage.check();
    // Between the look-up and the create, someone else made it.
    graph.fault({method: 'GET', url: '/root:/YouTube%20Shorts/w', status: 404, body: {error: {code: 'itemNotFound', message: 'not found'}}});
    graph.put('YouTube Shorts/w/placeholder.txt', 'x');
    await storage.writeText('w', 'a.txt', 'a');
    expect(graph.tree().filter((entry) => entry.startsWith('YouTube Shorts/w'))).toEqual(['YouTube Shorts/w/', 'YouTube Shorts/w/a.txt', 'YouTube Shorts/w/placeholder.txt']);
  });

  it('makes a nested root folder level by level', async () => {
    const storage = openStorage({...config(), storage: {...config().storage, root: 'Apps/YouTube Shorts'}}, {env: DELEGATED_ENV, fetch: graph.fetch, sleep: graph.sleep, now: graph.now});
    expect(await storage.check()).toMatch(/^OneDrive of Test Owner \(personal, signed in with a delegated sign-in \(ONEDRIVE_REFRESH_TOKEN\)\): folder "Apps\/YouTube Shorts" is ready, 4\.0 GB free\.$/);
    expect(graph.tree()).toEqual(['Apps/', 'Apps/YouTube Shorts/']);
  });

  it('says what an access problem means', async () => {
    graph.fault({method: 'GET', url: '/root:/', status: 403, body: {error: {code: 'accessDenied', message: 'Access denied'}}});
    const error = await caught(open().list('w'));
    expect(error.message).toMatch(/\(403 accessDenied\): Access denied\n {2}The sign-in has no permission/);
  });
});

describe('signing in', () => {
  it('says which secrets are missing and where they come from', async () => {
    const error = await caught(Promise.resolve().then(() => open({ONEDRIVE_CLIENT_ID: CLIENT_ID})));
    expect(error.reason).toBe('missing-secrets');
    expect(error.message).toMatch(/ONEDRIVE_REFRESH_TOKEN is not set/);
    expect(error.message).toMatch(/npx tsx scripts\/onedrive-auth\.ts/);
  });

  it('stops with the steps to sign in again when the stored sign-in has expired, without showing the token', async () => {
    graph.refreshTokens.set(REFRESH_TOKEN, 'expired');
    const error = await caught(open().list('w'));
    expect(error.reason).toBe('sign-in-expired');
    expect(error.message).toMatch(/invalid_grant AADSTS700082/);
    expect(error.message).toMatch(/90 days after the sign-in that made it/);
    expect(error.message).toMatch(/npx tsx scripts\/onedrive-auth\.ts/);
    expect(error.message).toMatch(/replace the ONEDRIVE_REFRESH_TOKEN secret/);
    expect(error.message).toMatch(/Nothing was posted or deleted/);
    expect(error.message).not.toContain(REFRESH_TOKEN);
  });

  it('says so when a password change cancelled the sign-in', async () => {
    graph.refreshTokens.set(REFRESH_TOKEN, 'revoked');
    const error = await caught(open().list('w'));
    expect(error.reason).toBe('sign-in-revoked');
    expect(error.message).toMatch(/password of the Microsoft account was changed/);
  });

  it('names the setting when the app id is unknown', async () => {
    const error = await caught(open({...DELEGATED_ENV, ONEDRIVE_CLIENT_ID: 'not-the-app'}).list('w'));
    expect(error.reason).toBe('unknown-app');
    expect(error.message).toMatch(/ONEDRIVE_CLIENT_ID/);
  });

  it('tries the sign-in service again when it is down for a moment', async () => {
    graph.fault({url: '/oauth2/v2.0/token', status: 503});
    graph.fault({url: '/oauth2/v2.0/token', drop: true});
    await open().list('w');
    expect(graph.tokenForms).toHaveLength(1);
    expect(graph.sleeps.slice(0, 2)).toEqual([2_000, 8_000]);
  });

  describe('as the app itself', () => {
    const appEnv = {ONEDRIVE_CLIENT_ID: CLIENT_ID, ONEDRIVE_TENANT_ID: TENANT_ID};

    it('signs in with a client secret and uses the drive it is told to', async () => {
      const storage = open({...appEnv, ONEDRIVE_CLIENT_SECRET: CLIENT_SECRET}, {auth: 'app', drive: 'users/owner@example.com'});
      await storage.writeText('w', 'a.txt', 'a');
      expect(graph.tokenForms[0]!.get('grant_type')).toBe('client_credentials');
      expect(graph.tokenForms[0]!.get('scope')).toBe('https://graph.microsoft.com/.default');
      expect(graph.calls.some((call) => call.url.startsWith('https://login.microsoftonline.com/99999999-8888-7777-6666-555555555555/'))).toBe(true);
      expect(graph.calls.some((call) => call.url.includes('/users/owner%40example.com/drive/'))).toBe(true);
    });

    it('signs in with GitHub\'s token when there is no secret, and asks GitHub for Microsoft\'s audience', async () => {
      const storage = open({...appEnv, ACTIONS_ID_TOKEN_REQUEST_URL: GITHUB_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN: GITHUB_REQUEST_TOKEN, ONEDRIVE_DRIVE: 'drives/b!abc'}, {auth: 'app'});
      await storage.writeText('w', 'a.txt', 'a');
      expect(graph.tokenForms[0]!.get('client_assertion')).toBe(GITHUB_JWT);
      expect(graph.calls[0]!.url).toBe(`${GITHUB_REQUEST_URL}&audience=api%3A%2F%2FAzureADTokenExchange`);
      expect(graph.calls.some((call) => call.url.includes('/drives/b!abc/'))).toBe(true);
    });

    it('explains a federated credential that does not match this workflow', async () => {
      const storage = open({...appEnv, ACTIONS_ID_TOKEN_REQUEST_URL: GITHUB_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'another-request-token'}, {auth: 'app', drive: 'users/x'});
      const error = await caught(storage.list('w'));
      expect(error.reason).toBe('github-oidc-refused');
      expect(error.message).toMatch(/id-token: write/);
    });

    it('explains a wrong client secret', async () => {
      const error = await caught(open({...appEnv, ONEDRIVE_CLIENT_SECRET: 'wrong'}, {auth: 'app', drive: 'users/x'}).list('w'));
      expect(error.reason).toBe('bad-client-secret');
    });

    it('refuses the "me" drive and a multi-tenant authority, before calling anything', async () => {
      expect(() => open({...appEnv, ONEDRIVE_CLIENT_SECRET: CLIENT_SECRET}, {auth: 'app'})).toThrow(/has no "me" drive/);
      expect(() => open({ONEDRIVE_CLIENT_ID: CLIENT_ID, ONEDRIVE_CLIENT_SECRET: CLIENT_SECRET}, {auth: 'app', drive: 'users/x'})).toThrow(/ONEDRIVE_TENANT_ID is not set/);
      expect(() => open(appEnv, {auth: 'app', drive: 'users/x'})).toThrow(/ONEDRIVE_CLIENT_SECRET is not set/);
      expect(graph.calls).toEqual([]);
    });
  });
});

describe('keeping secrets out of messages', () => {
  it('removes every secret it holds from an error, whatever Graph put in it', async () => {
    const storage = open();
    await storage.writeText('w', 'a.txt', 'a');
    graph.fault({method: 'GET', url: '/root:/', status: 400, body: {error: {code: 'invalidRequest', message: `bad token fake-access-1 and ${REFRESH_TOKEN}`}}});
    const error = await caught(storage.list('another'));
    expect(error.message).not.toContain('fake-access-1');
    expect(error.message).not.toContain(REFRESH_TOKEN);
    expect(error.message).toContain('[removed]');
  });

  it('removes tokens by their shape too', () => {
    expect(redact(`Authorization: Bearer abc.def and ${GITHUB_JWT}`)).toBe('Authorization: Bearer [removed] and [removed]');
  });
});

describe('the stored sign-in\'s age', () => {
  const now = new Date('2027-02-20T06:00:00Z');
  it('warns from two weeks before the 90 days are up, and not before', () => {
    expect(signInAge(config(), {ONEDRIVE_SIGNED_IN: '2026-11-29'}, now)).toMatchObject({expiresOn: '2027-02-26', daysLeft: 6});
    expect(signInAge(config(), {ONEDRIVE_SIGNED_IN: '2026-11-29'}, now)!.message).toMatch(/runs out around Friday 26 February 2027, in 6 days/);
    expect(signInAge(config(), {ONEDRIVE_SIGNED_IN: '2027-01-15'}, now)!.message).toBeNull();
    expect(signInAge(config(), {ONEDRIVE_SIGNED_IN: '2026-10-01'}, now)!.message).toMatch(/has probably run out/);
  });
  it('says nothing when the date is not recorded or the sign-in is not a stored one', () => {
    expect(signInAge(config(), {}, now)).toBeNull();
    expect(signInAge(config({auth: 'app'}), {ONEDRIVE_SIGNED_IN: '2026-11-29'}, now)).toBeNull();
    expect(signInAge({...config(), storage: {...config().storage, backend: 'local'}}, {ONEDRIVE_SIGNED_IN: '2026-11-29'}, now)).toBeNull();
  });
});

describe('helpers', () => {
  it('turns a drive setting into its API path', () => {
    expect(driveBase('me')).toBe('/me/drive');
    expect(driveBase('users/owner@example.com')).toBe('/users/owner%40example.com/drive');
    expect(driveBase('sites/contoso.sharepoint.com,1,2')).toBe('/sites/contoso.sharepoint.com%2C1%2C2/drive');
    expect(driveBase('drives/b!x')).toBe('/drives/b!x');
  });
  it('reads where an upload session wants to go on', () => {
    expect(nextExpectedByte(['26-'])).toBe(26);
    expect(nextExpectedByte(['12345-55232', '77829-99375'])).toBe(12345);
    expect(nextExpectedByte([])).toBeNull();
    expect(nextExpectedByte(undefined)).toBeNull();
  });
});
