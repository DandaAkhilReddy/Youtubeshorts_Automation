/**
 * The one-time browser consent that produces a refresh token for one channel.
 *
 * It uses the flow Google recommends for a script on a desktop: the browser is
 * sent back to a port on 127.0.0.1 that this process listens on, and PKCE ties
 * the returned code to this process. That is also why it cannot run in a cloud
 * session or in CI: the browser and the listener must be on the same computer.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {CodeChallengeMethod, OAuth2Client} from 'google-auth-library';

/**
 * The single scope the pipeline needs. Uploading alone would work with
 * youtube.upload, but captions require force-ssl, and force-ssl also covers
 * uploads and playlists, so one scope keeps the consent screen to one line.
 */
export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';

export class ConsentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConsentError';
  }
}

/** The OAuth client methods the flow uses; `OAuth2Client` satisfies it. */
export type ConsentClient = {
  generateCodeVerifierAsync(): Promise<{codeVerifier: string; codeChallenge?: string}>;
  generateAuthUrl(options: {
    access_type: string;
    prompt: string;
    scope: string[];
    state: string;
    redirect_uri: string;
    code_challenge: string;
    code_challenge_method: CodeChallengeMethod;
  }): string;
  getToken(options: {code: string; codeVerifier: string; redirect_uri: string}): Promise<{
    tokens: {refresh_token?: string | null; scope?: string};
  }>;
};

export type ConsentOptions = {
  clientId: string;
  clientSecret: string;
  /** Called once with the URL the owner must open in the browser. */
  onUrl: (url: string) => void;
  /** 0 lets the system pick a free port; a Desktop client accepts any loopback port. */
  port?: number;
  timeoutMs?: number;
  client?: ConsentClient;
};

const page = (heading: string, text: string): string =>
  `<!doctype html><meta charset="utf-8"><title>${heading}</title>` +
  `<body style="font:16px system-ui;margin:15vh auto;max-width:32em;padding:0 1em"><h1 style="font-size:1.4em">${heading}</h1><p>${text}</p></body>`;

export type Loopback = {
  redirectUri: string;
  /** Resolves with the authorization code, or rejects if consent was refused or timed out. */
  code: Promise<string>;
  close: () => void;
};

/** Listen on 127.0.0.1 for the redirect that carries `state`. */
export async function listenForRedirect(options: {state: string; port?: number; timeoutMs?: number}): Promise<Loopback> {
  let settle: {resolve: (code: string) => void; reject: (error: Error) => void};
  const code = new Promise<string>((resolve, reject) => {
    settle = {resolve, reject};
  });
  // The caller may await `code` only after printing the URL; a rejection
  // before that must not count as unhandled.
  code.catch(() => undefined);

  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const send = (status: number, heading: string, text: string): void => {
      response.writeHead(status, {'content-type': 'text/html; charset=utf-8', connection: 'close'});
      response.end(page(heading, text));
    };
    if (url.pathname !== '/') {
      response.writeHead(404, {connection: 'close'}).end();
      return;
    }
    // Anything on this computer can call the port; only the redirect that
    // carries our random state belongs to the consent we started.
    if (url.searchParams.get('state') !== options.state) {
      send(400, 'Not the expected request', 'Go back to the terminal and open the link it printed.');
      return;
    }
    const failure = url.searchParams.get('error');
    const received = url.searchParams.get('code');
    if (failure !== null || received === null) {
      send(400, 'Access was not granted', 'Nothing was changed. You can close this tab and run the command again.');
      settle.reject(
        new ConsentError(
          failure === 'access_denied'
            ? 'Access was denied on the consent screen. Run the command again and choose "Allow".'
            : `Google returned an error instead of a code: ${failure ?? 'no code in the redirect'}. Run the command again.`,
        ),
      );
      return;
    }
    send(200, 'Connected', 'You can close this tab and go back to the terminal.');
    settle.resolve(received);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      reject(
        new ConsentError(
          error.code === 'EADDRINUSE'
            ? `Port ${options.port} is already in use. Run the command again without --port.`
            : `Could not listen on 127.0.0.1: ${error.message}`,
        ),
      );
    });
    // Bound to the loopback address only, so nothing else on the network can reach it.
    server.listen(options.port ?? 0, '127.0.0.1', resolve);
  });

  const timeoutMs = options.timeoutMs ?? 10 * 60_000;
  const timer = setTimeout(() => {
    settle.reject(new ConsentError(`No answer from the browser after ${Math.round(timeoutMs / 60_000)} minutes. Run the command again and finish the consent screen.`));
  }, timeoutMs);

  const close = (): void => {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  };
  code.then(close, close);

  return {redirectUri: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, code, close};
}

/** Run the whole consent and return the refresh token. Nothing is written anywhere. */
export async function runConsent(options: ConsentOptions): Promise<{refreshToken: string; scope: string}> {
  const client: ConsentClient =
    options.client ?? new OAuth2Client({clientId: options.clientId, clientSecret: options.clientSecret});

  const state = crypto.randomBytes(24).toString('base64url');
  const {codeVerifier, codeChallenge} = await client.generateCodeVerifierAsync();
  if (!codeChallenge) throw new ConsentError('Could not create the PKCE challenge. Update Node.js to version 22 or newer and try again.');

  const loopback = await listenForRedirect({state, port: options.port, timeoutMs: options.timeoutMs});
  try {
    options.onUrl(
      client.generateAuthUrl({
        // offline + consent together are what make Google return a refresh
        // token every time, not only on the very first consent.
        // select_account makes Google ask which account and channel to use on
        // every run. Without it the second and third run can silently reuse
        // the channel that was picked for the first language.
        access_type: 'offline',
        prompt: 'consent select_account',
        scope: [YOUTUBE_SCOPE],
        state,
        redirect_uri: loopback.redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: CodeChallengeMethod.S256,
      }),
    );
    const code = await loopback.code;
    const {tokens} = await client.getToken({code, codeVerifier, redirect_uri: loopback.redirectUri});

    const scope = tokens.scope ?? '';
    if (!scope.split(/\s+/).includes(YOUTUBE_SCOPE)) {
      throw new ConsentError(
        'Google returned a token without the YouTube permission. Run the command again and leave the permission ticked on the consent screen.',
      );
    }
    if (!tokens.refresh_token) {
      throw new ConsentError(
        'Google did not return a refresh token. Remove the app at https://myaccount.google.com/connections and run the command again.',
      );
    }
    return {refreshToken: tokens.refresh_token, scope};
  } finally {
    loopback.close();
  }
}
