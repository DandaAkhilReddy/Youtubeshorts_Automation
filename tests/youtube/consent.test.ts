import crypto from 'node:crypto';
import http from 'node:http';
import {OAuth2Client} from 'google-auth-library';
import {describe, expect, it} from 'vitest';
import {ConsentError, YOUTUBE_SCOPE, listenForRedirect, runConsent, type ConsentClient} from '../../src/youtube/consent';

/** A plain local GET, the way a browser follows the redirect. Only ever talks to 127.0.0.1. */
function get(url: string): Promise<{status: number; body: string}> {
  return new Promise((resolve, reject) => {
    http
      .get(url, {agent: false}, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (body += chunk));
        response.on('end', () => resolve({status: response.statusCode ?? 0, body}));
      })
      .on('error', reject);
  });
}

describe('listenForRedirect', () => {
  it('listens on the loopback address and hands back the code that carries our state', async () => {
    const loopback = await listenForRedirect({state: 'expected-state'});
    expect(loopback.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const page = await get(`${loopback.redirectUri}/?state=expected-state&code=4%2Fthe-code&scope=x`);
    expect(page.status).toBe(200);
    expect(page.body).toContain('close this tab');
    expect(await loopback.code).toBe('4/the-code');
    // Once the code has arrived the port is released.
    await expect(get(`${loopback.redirectUri}/`)).rejects.toThrow(/ECONNREFUSED/);
  });

  it('ignores requests that do not carry the state, and keeps waiting', async () => {
    const loopback = await listenForRedirect({state: 'expected-state'});
    expect((await get(`${loopback.redirectUri}/?state=forged&code=stolen`)).status).toBe(400);
    expect((await get(`${loopback.redirectUri}/?code=no-state`)).status).toBe(400);
    expect((await get(`${loopback.redirectUri}/favicon.ico`)).status).toBe(404);
    await get(`${loopback.redirectUri}/?state=expected-state&code=real`);
    expect(await loopback.code).toBe('real');
  });

  it('reports a refusal on the consent screen', async () => {
    const loopback = await listenForRedirect({state: 's'});
    const page = await get(`${loopback.redirectUri}/?state=s&error=access_denied`);
    expect(page.status).toBe(400);
    await expect(loopback.code).rejects.toThrow(ConsentError);
    await expect(loopback.code).rejects.toThrow(/Access was denied/);
  });

  it('gives up after the timeout and says to run the command again', async () => {
    const loopback = await listenForRedirect({state: 's', timeoutMs: 30});
    await expect(loopback.code).rejects.toThrow(/Run the command again/);
    await expect(get(`${loopback.redirectUri}/`)).rejects.toThrow(/ECONNREFUSED/);
  });

  it('explains a busy port', async () => {
    const first = await listenForRedirect({state: 's'});
    const port = Number(new URL(first.redirectUri).port);
    await expect(listenForRedirect({state: 's', port})).rejects.toThrow(`Port ${port} is already in use`);
    first.close();
  });
});

describe('runConsent', () => {
  type Recorded = {url?: URL; verifier?: string; exchange?: {code: string; codeVerifier: string; redirect_uri: string}};

  /** Real URL building and PKCE from google-auth-library; only the token exchange is replaced. */
  function client(tokens: {refresh_token?: string | null; scope?: string}, recorded: Recorded): ConsentClient {
    const real = new OAuth2Client({clientId: 'the-client-id.apps.googleusercontent.com', clientSecret: 'the-client-secret'});
    return {
      generateCodeVerifierAsync: async () => {
        const result = await real.generateCodeVerifierAsync();
        recorded.verifier = result.codeVerifier;
        return result;
      },
      generateAuthUrl: (options) => real.generateAuthUrl(options),
      getToken: async (options) => {
        recorded.exchange = options;
        return {tokens};
      },
    };
  }

  /** Plays the browser: opens the consent URL's redirect with a code. */
  const approve = (recorded: Recorded) => (url: string) => {
    recorded.url = new URL(url);
    const redirect = recorded.url.searchParams.get('redirect_uri')!;
    const state = recorded.url.searchParams.get('state')!;
    void get(`${redirect}/?state=${encodeURIComponent(state)}&code=granted-code`);
  };

  it('asks for one scope with PKCE on a loopback redirect, then exchanges the code', async () => {
    const recorded: Recorded = {};
    const result = await runConsent({
      clientId: 'the-client-id.apps.googleusercontent.com',
      clientSecret: 'the-client-secret',
      client: client({refresh_token: '1//refresh', scope: YOUTUBE_SCOPE}, recorded),
      onUrl: approve(recorded),
    });
    expect(result).toEqual({refreshToken: '1//refresh', scope: YOUTUBE_SCOPE});

    const url = recorded.url!;
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const query = Object.fromEntries(url.searchParams);
    expect(query).toMatchObject({
      client_id: 'the-client-id.apps.googleusercontent.com',
      response_type: 'code',
      access_type: 'offline',
      // The account chooser is forced so that each run can be pointed at a different channel.
      prompt: 'consent select_account',
      scope: 'https://www.googleapis.com/auth/youtube.force-ssl',
      code_challenge_method: 'S256',
    });
    expect(query.redirect_uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(query.state!.length).toBeGreaterThanOrEqual(32);
    expect(query.code_challenge).toBe(crypto.createHash('sha256').update(recorded.verifier!).digest('base64url'));
    // The secret and the verifier never travel through the browser.
    expect(url.href).not.toContain('the-client-secret');
    expect(url.href).not.toContain(recorded.verifier!);

    expect(recorded.exchange).toEqual({code: 'granted-code', codeVerifier: recorded.verifier, redirect_uri: query.redirect_uri});
  });

  it('uses a fresh state for every run', async () => {
    const states = new Set<string>();
    for (let run = 0; run < 3; run++) {
      const recorded: Recorded = {};
      await runConsent({clientId: 'a', clientSecret: 'b', client: client({refresh_token: 't', scope: YOUTUBE_SCOPE}, recorded), onUrl: approve(recorded)});
      states.add(recorded.url!.searchParams.get('state')!);
    }
    expect(states.size).toBe(3);
  });

  it('refuses a token that lacks the YouTube permission', async () => {
    const recorded: Recorded = {};
    await expect(
      runConsent({clientId: 'a', clientSecret: 'b', client: client({refresh_token: 't', scope: 'openid'}, recorded), onUrl: approve(recorded)}),
    ).rejects.toThrow(/without the YouTube permission/);
  });

  it('explains what to do when Google returns no refresh token', async () => {
    const recorded: Recorded = {};
    await expect(
      runConsent({clientId: 'a', clientSecret: 'b', client: client({refresh_token: null, scope: YOUTUBE_SCOPE}, recorded), onUrl: approve(recorded)}),
    ).rejects.toThrow(/did not return a refresh token/);
  });

  it('releases the port when the exchange fails', async () => {
    const recorded: Recorded = {};
    const failing: ConsentClient = {
      ...client({}, recorded),
      getToken: async () => {
        throw new Error('invalid_client');
      },
    };
    await expect(runConsent({clientId: 'a', clientSecret: 'b', client: failing, onUrl: approve(recorded)})).rejects.toThrow('invalid_client');
    const redirect = recorded.url!.searchParams.get('redirect_uri')!;
    await expect(get(`${redirect}/`)).rejects.toThrow(/ECONNREFUSED/);
  });
});
