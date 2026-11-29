/**
 * Signing in to Microsoft Graph without a browser, with plain HTTPS.
 *
 * Three ways, chosen by config and by which secrets exist:
 *  - delegated: a refresh token from a one-time device-code sign-in
 *    (scripts/onedrive-auth.ts). Works for a personal OneDrive and a work one.
 *    The app is a public client: there is no secret.
 *  - app with a client secret: the app signs in as itself to a tenant the owner
 *    controls (OneDrive for Business or SharePoint).
 *  - app with GitHub's OIDC token: the same, with no secret at all, through a
 *    federated credential that trusts this repository's workflow.
 *
 * What a stored refresh token can and cannot do (Microsoft identity platform
 * docs, read 2026-11-29): it lives 90 days. Every refresh hands back a new one
 * and the old one keeps working, but only until its own 90 days are up. A
 * GitHub secret is never replaced by the newer tokens, so the stored one runs
 * out about 90 days after the sign-in that made it, however often it is used,
 * and earlier if the password changes or access is revoked. The run then stops
 * with the steps to sign in again; nothing is posted or deleted.
 */
import {StorageError} from './types';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type AuthDeps = {
  fetch: FetchLike;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

export type TokenProvider = {
  /** How this provider signs in, for logs. Never contains a secret. */
  readonly describe: string;
  readonly mode: 'delegated' | 'app';
  /** A valid access token for Graph, fetched or refreshed when needed. */
  token(): Promise<string>;
  /** Forget the access token (Graph refused it), so the next call gets a new one. */
  invalidate(): void;
  /** Every secret value this provider holds, to scrub from any text that might be logged. */
  secrets(): string[];
};

export const LOGIN_HOST = 'https://login.microsoftonline.com';
/** Least privilege for the owner's own files, plus a refresh token. */
export const DELEGATED_SCOPES = 'Files.ReadWrite offline_access';
export const APP_SCOPE = 'https://graph.microsoft.com/.default';
export const SETUP_DOC = 'docs/ONEDRIVE_SETUP.md';
export const RENEW_COMMAND = 'npx tsx scripts/onedrive-auth.ts';
/** How long Microsoft lets a refresh token live. */
export const REFRESH_TOKEN_DAYS = 90;

/** Refresh an access token this long before Microsoft says it expires. */
const EXPIRY_MARGIN_MS = 5 * 60_000;
const TOKEN_ATTEMPTS = 3;
const TOKEN_BACKOFF_MS = [2_000, 8_000];

type TokenReply = {access_token?: string; expires_in?: number | string; refresh_token?: string};
type ErrorReply = {error?: string; error_description?: string; error_codes?: number[]};

/** Remove secrets, and anything shaped like a token, from text that may reach a log. */
export function redact(text: string, secrets: readonly string[] = []): string {
  let clean = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 8) clean = clean.split(secret).join('[removed]');
  }
  return clean.replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g, '[removed]').replace(/(?<=\b(?:Bearer|bearer) )\S+/g, '[removed]');
}

/** The AADSTS number of an error, from its codes or its description. */
export function aadstsCode(reply: ErrorReply): number | null {
  const fromList = Array.isArray(reply.error_codes) && typeof reply.error_codes[0] === 'number' ? reply.error_codes[0] : null;
  if (fromList !== null) return fromList;
  const match = /AADSTS(\d+)/.exec(reply.error_description ?? '');
  return match ? Number(match[1]) : null;
}

export type SignInContext = {mode: 'delegated' | 'app-secret' | 'app-github'; clientId: string; tenant: string};

const renewDelegated = (why: string): string =>
  `${why}\n  Sign in again on your own computer: ${RENEW_COMMAND}\n  Then replace the ONEDRIVE_REFRESH_TOKEN secret with the new token, and set the ONEDRIVE_SIGNED_IN variable to the date it prints. ` +
  `Nothing was posted or deleted. See "Renewing the sign-in" in ${SETUP_DOC}.`;

/** What a refusal from the sign-in service means, and what the owner does about it. */
export function signInError(reply: ErrorReply, status: number, context: SignInContext): StorageError {
  const code = aadstsCode(reply);
  const label = [reply.error, code !== null ? `AADSTS${code}` : null].filter(Boolean).join(' ');
  const first = (reply.error_description ?? '').split(/\r?\n/)[0]!.replace(/\s*Trace ID:.*$/i, '').trim();
  const said = first ? ` Microsoft said: ${redact(first).slice(0, 300)}` : '';
  const head = `Could not sign in to OneDrive (${label || `HTTP ${status}`}).`;
  const fail = (text: string, reason: string): StorageError => new StorageError(`${head} ${text}${said ? `\n ${said}` : ''}`, {reason, status});
  const appSecret = context.mode === 'app-secret';

  switch (code) {
    case 700082:
      return fail(renewDelegated(`The stored sign-in has expired. Microsoft ends a refresh token ${REFRESH_TOKEN_DAYS} days after the sign-in that made it, and the one stored as a secret is never replaced by the newer ones.`), 'sign-in-expired');
    case 50173:
    case 50133:
      return fail(renewDelegated('The stored sign-in was cancelled because the password of the Microsoft account was changed.'), 'sign-in-revoked');
    case 70008:
    case 70043:
    case 700084:
      return fail(renewDelegated('The stored sign-in has expired or a sign-in-frequency rule of the tenant asks for a new one.'), 'sign-in-expired');
    case 50076:
    case 50079:
    case 50158:
    case 50072:
      return fail(renewDelegated('The account now needs an extra verification step (multi-factor) that only an interactive sign-in can do.'), 'sign-in-interaction');
    case 65001:
    case 65004:
      return fail(renewDelegated('The permission to use your files (Files.ReadWrite) has not been granted, or was declined.'), 'consent-missing');
    case 7000218:
      return fail(
        `The app registration does not allow public client flows, which the device-code sign-in and its refresh token need.\n  Run: az ad app update --id ${context.clientId} --is-fallback-public-client true   (${SETUP_DOC}, step 2)`,
        'public-client-disabled',
      );
    case 700016:
      return fail(`The app ${context.clientId} is not known in the "${context.tenant}" directory. Check ONEDRIVE_CLIENT_ID${context.mode === 'delegated' ? '' : ' and ONEDRIVE_TENANT_ID'} (${SETUP_DOC}).`, 'unknown-app');
    case 90002:
      return fail(`There is no directory "${context.tenant}". Check ONEDRIVE_TENANT_ID or storage.onedrive.tenant in config/channel.json.`, 'unknown-tenant');
    case 50020:
    case 500200:
      return fail(
        `This kind of account cannot sign in to the app. A personal Microsoft account needs an app registered for "personal Microsoft accounts and work accounts" (${SETUP_DOC}, step 2).`,
        'wrong-account-type',
      );
    case 7000215:
      return fail(`ONEDRIVE_CLIENT_SECRET is not a valid secret of the app ${context.clientId}. Create a new one (${SETUP_DOC}, app-only) and replace the secret.`, 'bad-client-secret');
    case 7000222:
      return fail(`The client secret of the app ${context.clientId} has expired. Create a new one: az ad app credential reset --id ${context.clientId} --append --years 1, and replace ONEDRIVE_CLIENT_SECRET.`, 'client-secret-expired');
    case 70021:
    case 700211:
    case 700212:
    case 700213:
    case 700024:
      return fail(
        `Microsoft did not accept GitHub's sign-in for this workflow. The app's federated credential must trust issuer https://token.actions.githubusercontent.com, ` +
          `audience api://AzureADTokenExchange, and the subject of this run (repo:<owner>/<repo>:ref:refs/heads/<default branch>) (${SETUP_DOC}, app-only).`,
        'federation-refused',
      );
    default:
      break;
  }
  if (reply.error === 'invalid_grant' && context.mode === 'delegated') {
    return fail(renewDelegated('Microsoft no longer accepts the stored sign-in (it expired, was revoked, or belongs to another app).'), 'sign-in-refused');
  }
  if (reply.error === 'invalid_client' || reply.error === 'unauthorized_client') {
    return fail(appSecret ? `Check ONEDRIVE_CLIENT_ID and ONEDRIVE_CLIENT_SECRET (${SETUP_DOC}).` : `Check ONEDRIVE_CLIENT_ID and the app registration (${SETUP_DOC}).`, 'bad-client');
  }
  if (reply.error === 'interaction_required' || reply.error === 'consent_required') {
    return fail(renewDelegated('Microsoft wants you to sign in again in a browser.'), 'sign-in-interaction');
  }
  return fail(`See ${SETUP_DOC}.`, reply.error ?? `http-${status}`);
}

/** One request to the token endpoint, tried again when the service is busy or the network drops. */
export async function requestToken(deps: AuthDeps, tenant: string, form: Record<string, string>, context: SignInContext, secrets: readonly string[]): Promise<TokenReply> {
  const url = `${LOGIN_HOST}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
  let lastProblem = '';
  for (let attempt = 1; attempt <= TOKEN_ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await deps.fetch(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      lastProblem = redact(error instanceof Error ? error.message : String(error), secrets);
      if (attempt < TOKEN_ATTEMPTS) await deps.sleep(TOKEN_BACKOFF_MS[attempt - 1] ?? 8_000);
      continue;
    }
    if (response.ok) {
      const reply = (await response.json()) as TokenReply;
      if (!reply.access_token) throw new StorageError('The Microsoft sign-in service answered without an access token. Run the job again; if it repeats, sign in again.', {reason: 'no-access-token'});
      return reply;
    }
    if (response.status === 429 || response.status >= 500) {
      lastProblem = `HTTP ${response.status}`;
      if (attempt < TOKEN_ATTEMPTS) await deps.sleep(retryAfterMs(response) ?? TOKEN_BACKOFF_MS[attempt - 1] ?? 8_000);
      continue;
    }
    let reply: ErrorReply = {};
    try {
      reply = (await response.json()) as ErrorReply;
    } catch {
      // Not JSON: the status says enough.
    }
    throw signInError(reply, response.status, context);
  }
  throw new StorageError(`Could not reach the Microsoft sign-in service (${lastProblem}). This looks temporary: run the job again later.`, {reason: 'sign-in-unreachable'});
}

/** Retry-After in milliseconds (seconds or an HTTP date), or null when there is none. */
export function retryAfterMs(response: Response, now: number = Date.now()): number | null {
  const value = response.headers.get('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

type Cached = {token: string; expiresAt: number} | null;

/** Shared bookkeeping: hold one access token, get a new one when it runs out, never two at once. */
function cachedProvider(describe: string, mode: 'delegated' | 'app', deps: AuthDeps, fetchToken: () => Promise<TokenReply>, secrets: () => string[]): TokenProvider {
  let cached: Cached = null;
  let pending: Promise<string> | null = null;
  return {
    describe,
    mode,
    async token() {
      if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > deps.now()) return cached.token;
      pending ??= (async () => {
        try {
          const reply = await fetchToken();
          const seconds = Number(reply.expires_in ?? 3600);
          cached = {token: reply.access_token!, expiresAt: deps.now() + (Number.isFinite(seconds) ? seconds : 3600) * 1000};
          return cached.token;
        } finally {
          pending = null;
        }
      })();
      return pending;
    },
    invalidate() {
      cached = null;
    },
    secrets: () => [...secrets(), ...(cached ? [cached.token] : [])],
  };
}

/** A delegated sign-in from a stored refresh token. */
export function delegatedTokens(options: {tenant: string; clientId: string; refreshToken: string}, deps: AuthDeps): TokenProvider {
  const stored = options.refreshToken;
  // Microsoft answers every refresh with a new refresh token. Within this run the newest is used; the stored one is never changed.
  let current = stored;
  const context: SignInContext = {mode: 'delegated', clientId: options.clientId, tenant: options.tenant};
  const secrets = (): string[] => [stored, current];
  return cachedProvider('a delegated sign-in (ONEDRIVE_REFRESH_TOKEN)', 'delegated', deps, async () => {
    const reply = await requestToken(deps, options.tenant, {client_id: options.clientId, grant_type: 'refresh_token', refresh_token: current, scope: DELEGATED_SCOPES}, context, secrets());
    if (reply.refresh_token) current = reply.refresh_token;
    return reply;
  }, secrets);
}

/** The app signing in as itself with a client secret. */
export function clientSecretTokens(options: {tenant: string; clientId: string; clientSecret: string}, deps: AuthDeps): TokenProvider {
  const context: SignInContext = {mode: 'app-secret', clientId: options.clientId, tenant: options.tenant};
  const secrets = (): string[] => [options.clientSecret];
  return cachedProvider('the app with a client secret (ONEDRIVE_CLIENT_SECRET)', 'app', deps, () =>
    requestToken(deps, options.tenant, {client_id: options.clientId, client_secret: options.clientSecret, grant_type: 'client_credentials', scope: APP_SCOPE}, context, secrets()),
  secrets);
}

/** The audience Microsoft expects on a GitHub token it is asked to trust. */
export const FEDERATION_AUDIENCE = 'api://AzureADTokenExchange';

/**
 * The app signing in as itself with the OIDC token GitHub gives a workflow
 * that has `permissions: id-token: write`. No secret is stored anywhere.
 */
export function githubFederatedTokens(options: {tenant: string; clientId: string; requestUrl: string; requestToken: string}, deps: AuthDeps): TokenProvider {
  const context: SignInContext = {mode: 'app-github', clientId: options.clientId, tenant: options.tenant};
  let assertion = '';
  const secrets = (): string[] => [options.requestToken, assertion];
  return cachedProvider("the app with GitHub's sign-in (federated credential)", 'app', deps, async () => {
    // GitHub's token lives a few minutes, so a fresh one is asked for every time.
    const separator = options.requestUrl.includes('?') ? '&' : '?';
    let response: Response;
    try {
      response = await deps.fetch(`${options.requestUrl}${separator}audience=${encodeURIComponent(FEDERATION_AUDIENCE)}`, {
        headers: {Authorization: `bearer ${options.requestToken}`, Accept: 'application/json'},
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw new StorageError(`Could not get a sign-in token from GitHub: ${redact(error instanceof Error ? error.message : String(error), secrets())}`, {reason: 'github-oidc-unreachable'});
    }
    const body = response.ok ? ((await response.json()) as {value?: string}) : {};
    if (!body.value) {
      throw new StorageError(`GitHub did not hand out a sign-in token (HTTP ${response.status}). The workflow needs "permissions: id-token: write".`, {reason: 'github-oidc-refused', status: response.status});
    }
    assertion = body.value;
    return requestToken(
      deps,
      options.tenant,
      {client_id: options.clientId, client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: assertion, grant_type: 'client_credentials', scope: APP_SCOPE},
      context,
      secrets(),
    );
  }, secrets);
}
