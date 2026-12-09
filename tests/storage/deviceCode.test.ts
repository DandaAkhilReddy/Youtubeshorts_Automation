/**
 * The one-time device-code sign-in behind scripts/onedrive-auth.ts, against the
 * fake sign-in service.
 */
import {beforeEach, describe, expect, it} from 'vitest';
import {deviceCodeSignIn, type DevicePrompt} from '../../src/storage/deviceCode';
import {StorageError} from '../../src/storage/types';
import {CLIENT_ID, fakeGraph, type FakeGraph} from './fakeGraph';

let graph: FakeGraph;
let prompts: DevicePrompt[];
beforeEach(() => {
  graph = fakeGraph();
  prompts = [];
});

const signIn = (clientId = CLIENT_ID) => deviceCodeSignIn({tenant: 'common', clientId, onPrompt: (prompt) => prompts.push(prompt)}, {fetch: graph.fetch, sleep: graph.sleep, now: graph.now});

describe('deviceCodeSignIn', () => {
  it('shows the code, waits while the owner signs in, and returns a refresh token', async () => {
    const result = await signIn();
    expect(prompts).toEqual([expect.objectContaining({userCode: 'ABCD-EFGH', verificationUri: 'https://microsoft.com/devicelogin', expiresInSeconds: 900})]);
    expect(result.refreshToken).toMatch(/^M\.C123_BAY\.0\.U\.-rotated-/);
    // Asked every 5 seconds, as the service said, until the third answer.
    expect(graph.sleeps).toEqual([5_000, 5_000, 5_000]);
    const start = graph.calls.find((call) => call.url.endsWith('/devicecode'))!;
    expect(start.url).toBe('https://login.microsoftonline.com/common/oauth2/v2.0/devicecode');
    expect(graph.tokenForms.every((form) => form.get('client_secret') === null && form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:device_code')).toBe(true);
  });

  it('waits longer when told to slow down', async () => {
    graph.fault({url: '/oauth2/v2.0/token', status: 400, body: {error: 'slow_down', error_description: 'AADSTS70016: slow down'}});
    await signIn();
    expect(graph.sleeps.slice(0, 2)).toEqual([5_000, 10_000]);
  });

  it('says so when the owner declines', async () => {
    graph.device.outcome = 'decline';
    await expect(signIn()).rejects.toThrow(/declined on the Microsoft page/);
  });

  it('says so when the code expires', async () => {
    graph.device.outcome = 'expire';
    await expect(signIn()).rejects.toThrow(/code expired before the sign-in was finished/);
  });

  it('explains an app id the service does not know, before any waiting', async () => {
    const error = await signIn('not-this-app').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StorageError);
    expect((error as StorageError).reason).toBe('unknown-app');
    expect(prompts).toEqual([]);
  });
});
