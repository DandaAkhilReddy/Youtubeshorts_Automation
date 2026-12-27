/**
 * Calls to Microsoft Graph with the retry rules Microsoft documents:
 *  - 429 and 503 (throttling, "server too busy"): wait as long as Retry-After
 *    says, or back off exponentially when it says nothing
 *  - other 5xx and dropped connections: back off and try again
 *  - 401: the access token ran out; get a new one once and try again
 * Everything else is an answer, handed back to the caller.
 *
 * Nothing here prints a token: errors carry Graph's error code and message,
 * scrubbed of every secret the sign-in holds.
 */
import {redact, retryAfterMs, SETUP_DOC, type FetchLike, type TokenProvider} from './auth';
import {StorageError} from './types';

export const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

export type GraphDeps = {
  fetch: FetchLike;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
};

const MAX_ATTEMPTS = 6;
const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000];
/** A server that asks for a longer pause than this is waited for this long, then asked again. */
const MAX_WAIT_MS = 120_000;
const REQUEST_TIMEOUT_MS = 90_000;

export const backoff = (attempt: number): number => BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]!;

export type SendOptions = {
  body?: BodyInit;
  headers?: Record<string, string>;
  /** "manual" hands back a redirect instead of following it (downloads). */
  redirect?: 'follow' | 'manual';
  timeoutMs?: number;
};

type GraphErrorBody = {error?: {code?: string; message?: string; innerError?: {code?: string}}};

/** What Graph's error codes mean for the owner. */
function advice(code: string | null, status: number): string | null {
  switch (code) {
    case 'accessDenied':
    case 'Authorization_RequestDenied':
      return `The sign-in has no permission to change these files. A delegated sign-in needs Files.ReadWrite; app-only needs Files.ReadWrite.All (or Sites.Selected with a grant on the site). See ${SETUP_DOC}.`;
    case 'quotaLimitReached':
    case 'insufficientStorage':
      return 'The OneDrive is full. Empty its recycle bin or delete old weeks (the Posted folders of past weeks are safe to delete).';
    case 'InvalidAuthenticationToken':
      return 'Graph did not accept the access token. Run the job again; if it repeats, sign in again.';
    case 'activityLimitReached':
      return 'OneDrive is throttling this app. Run the job again in an hour.';
    default:
      break;
  }
  if (status === 403) return `The sign-in may not do this. See ${SETUP_DOC}.`;
  if (status === 507) return 'The OneDrive is full.';
  return null;
}

export class GraphError extends StorageError {
  readonly code: string | null;

  constructor(message: string, details: {code: string | null; status: number}) {
    super(message, {reason: details.code ?? `http-${details.status}`, status: details.status});
    this.name = 'GraphError';
    this.code = details.code;
  }
}

export class Graph {
  constructor(
    readonly tokens: TokenProvider,
    private readonly deps: GraphDeps,
    private readonly base: string = GRAPH_BASE,
  ) {}

  private url(pathOrUrl: string): string {
    return pathOrUrl.startsWith('https://') ? pathOrUrl : `${this.base}${pathOrUrl}`;
  }

  /** Scrub a text of every secret of the sign-in. */
  scrub(text: string): string {
    return redact(text, this.tokens.secrets());
  }

  /**
   * One call, with authentication and the retries above. Returns the final
   * response, whatever its status, except that a failure to connect at all
   * after every attempt is thrown.
   */
  async send(method: string, pathOrUrl: string, options: SendOptions = {}): Promise<Response> {
    const url = this.url(pathOrUrl);
    let renewed = false;
    let lastProblem = '';
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const headers: Record<string, string> = {...options.headers, Authorization: `Bearer ${await this.tokens.token()}`};
      let response: Response;
      try {
        response = await this.deps.fetch(url, {
          method,
          headers,
          body: options.body,
          redirect: options.redirect ?? 'follow',
          signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        lastProblem = this.scrub(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
        if (attempt < MAX_ATTEMPTS) await this.deps.sleep(backoff(attempt));
        continue;
      }
      if (response.status === 401 && !renewed) {
        renewed = true;
        this.tokens.invalidate();
        attempt--;
        continue;
      }
      if ((response.status === 429 || response.status === 503 || response.status >= 500) && attempt < MAX_ATTEMPTS) {
        lastProblem = `HTTP ${response.status}`;
        const asked = response.status === 429 || response.status === 503 ? retryAfterMs(response, this.deps.now()) : null;
        await response.arrayBuffer().catch(() => undefined);
        await this.deps.sleep(Math.min(asked ?? backoff(attempt), MAX_WAIT_MS));
        continue;
      }
      return response;
    }
    throw new StorageError(`Could not reach OneDrive (${method} ${this.describePath(url)}: ${lastProblem}). This looks temporary: run the job again later.`, {reason: 'graph-unreachable'});
  }

  /** The path part of a Graph URL, for messages: never the query, which can carry tokens. */
  private describePath(url: string): string {
    try {
      return decodeURIComponent(new URL(url).pathname.replace(/^\/v1\.0/, ''));
    } catch {
      return 'Graph';
    }
  }

  /** The error to throw for a response that is not what was wanted. */
  async failure(response: Response, action: string): Promise<GraphError> {
    let body: GraphErrorBody = {};
    try {
      body = (await response.json()) as GraphErrorBody;
    } catch {
      // Not JSON.
    }
    const code = body.error?.code ?? null;
    const message = this.scrub(body.error?.message ?? response.statusText ?? '').slice(0, 300);
    const hint = advice(code, response.status);
    return new GraphError(`Could not ${action} in OneDrive (${response.status}${code ? ` ${code}` : ''}): ${message}${hint ? `\n  ${hint}` : ''}`, {code, status: response.status});
  }

  /** A call that must succeed with JSON (or nothing). `allow` lists statuses handed back as null instead of thrown. */
  async json<T>(method: string, pathOrUrl: string, action: string, body?: unknown, allow: readonly number[] = []): Promise<{status: number; data: T | null}> {
    const response = await this.send(method, pathOrUrl, body === undefined ? {} : {body: JSON.stringify(body), headers: {'Content-Type': 'application/json'}});
    if (allow.includes(response.status)) {
      await response.arrayBuffer().catch(() => undefined);
      return {status: response.status, data: null};
    }
    if (!response.ok) throw await this.failure(response, action);
    if (response.status === 204) return {status: 204, data: null};
    return {status: response.status, data: (await response.json()) as T};
  }
}
