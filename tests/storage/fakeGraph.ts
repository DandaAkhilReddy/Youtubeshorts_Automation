/**
 * A stand-in for Microsoft Graph and the Microsoft sign-in service that behaves
 * like a small OneDrive: folders and files by id and by path, children in
 * pages, upload sessions that insist on 320 KiB fragments in order, downloads
 * through a redirect, access tokens that expire on a fake clock, refresh tokens
 * that rotate the way Microsoft documents (a new one on every refresh, the old
 * one still valid), and faults a test can inject: throttling with Retry-After,
 * server errors, connections that drop before or after the server acted.
 *
 * It is a `fetch`, so the real code runs unchanged against it and nothing
 * leaves the machine.
 */
import type {FetchLike} from '../../src/storage/auth';

export const CLIENT_ID = '11111111-2222-3333-4444-555555555555';
export const TENANT_ID = '99999999-8888-7777-6666-555555555555';
export const REFRESH_TOKEN = 'M.C123_BAY.0.U.-FAKE-refresh-token-0001';
export const CLIENT_SECRET = 'fake~client~secret~0001';
export const GITHUB_REQUEST_URL = 'https://pipelines.fake/oidc/token?api-version=2.0';
export const GITHUB_REQUEST_TOKEN = 'gh-request-token-0001';
export const GITHUB_JWT = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJyZXBvOm93bmVyL3JlcG86cmVmOnJlZnMvaGVhZHMvbWFpbiJ9.c2lnbmF0dXJl';

type Item = {id: string; name: string; parentId: string | null; folder: boolean; content: Buffer};
type Session = {id: string; parentId: string; name: string; total: number | null; data: Buffer[]; received: number; conflict: string};

export type Call = {method: string; url: string; auth: string | null; contentRange: string | null; bytes: number};

export type Fault = {
  method?: string;
  /** A part of the URL that picks the requests to hit. */
  url: string | RegExp;
  /** How many matching requests to hit. */
  times?: number;
  status?: number;
  retryAfter?: string;
  body?: unknown;
  /** Throw as a dropped connection would, before the server does anything. */
  drop?: boolean;
  /** Let the server act, then drop the connection before the answer arrives. */
  dropAfter?: boolean;
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(body === null ? null : JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', ...headers}});
const graphError = (status: number, code: string, message: string): Response => json(status, {error: {code, message}});

export function fakeGraph(options: {pageSize?: number; tokenLifetimeS?: number; driveType?: string} = {}) {
  let clock = Date.parse('2026-11-27T15:37:00Z');
  let counter = 0;
  const nextId = (prefix: string): string => `${prefix}${++counter}`;
  const items = new Map<string, Item>();
  items.set('root', {id: 'root', name: 'root', parentId: null, folder: true, content: Buffer.alloc(0)});
  const accessTokens = new Map<string, number>();
  const refreshTokens = new Map<string, 'valid' | 'expired' | 'revoked'>([[REFRESH_TOKEN, 'valid']]);
  const sessions = new Map<string, Session>();
  const calls: Call[] = [];
  /** The form of every request to the token endpoint, in order. */
  const tokenForms: URLSearchParams[] = [];
  const faults: Array<Required<Pick<Fault, 'times'>> & Fault> = [];
  const sleeps: number[] = [];
  const devices = new Map<string, {polls: number; approveAfter: number; outcome: 'approve' | 'decline' | 'expire'}>();
  const issued = {access: 0, refresh: 0};
  const pageSize = options.pageSize ?? 200;
  const tokenLifetime = options.tokenLifetimeS ?? 3600;
  /** The device-code sign-in the next request starts: approved after this many polls. */
  const device = {approveAfter: 2, outcome: 'approve' as 'approve' | 'decline' | 'expire'};

  const childrenOf = (id: string): Item[] => [...items.values()].filter((item) => item.parentId === id).sort((a, b) => a.name.localeCompare(b.name));
  const childNamed = (parentId: string, name: string): Item | undefined => childrenOf(parentId).find((item) => item.name.toLowerCase() === name.toLowerCase());
  const pathOf = (item: Item): string[] => (item.parentId === null ? [] : [...pathOf(items.get(item.parentId)!), item.name]);
  const resource = (item: Item) => ({
    id: item.id,
    name: item.name,
    size: item.folder ? 0 : item.content.length,
    ...(item.folder ? {folder: {childCount: childrenOf(item.id).length}} : {file: {mimeType: 'application/octet-stream'}}),
    parentReference: {id: item.parentId ?? undefined, driveId: 'drive-1'},
  });

  const issueTokens = (withRefresh: boolean) => {
    const access = `fake-access-${++issued.access}`;
    accessTokens.set(access, clock + tokenLifetime * 1000);
    const reply: Record<string, unknown> = {token_type: 'Bearer', expires_in: tokenLifetime, access_token: access, scope: 'Files.ReadWrite'};
    if (withRefresh) {
      const refresh = `M.C123_BAY.0.U.-rotated-${++issued.refresh}`;
      refreshTokens.set(refresh, 'valid');
      reply.refresh_token = refresh;
    }
    return reply;
  };

  const signInFailure = (status: number, error: string, code: number, text: string): Response =>
    json(status, {error, error_description: `AADSTS${code}: ${text} Trace ID: 0000 Correlation ID: 0000 Timestamp: 2026-11-27`, error_codes: [code]});

  function tokenEndpoint(form: URLSearchParams): Response {
    const grant = form.get('grant_type');
    if (form.get('client_id') !== CLIENT_ID) return signInFailure(400, 'unauthorized_client', 700016, `Application with identifier '${form.get('client_id')}' was not found in the directory.`);
    if (grant === 'refresh_token') {
      const state = refreshTokens.get(form.get('refresh_token') ?? '');
      if (state === 'expired') return signInFailure(400, 'invalid_grant', 700082, 'The refresh token has expired due to inactivity. The token was issued on 2026-08-01 and was inactive for 90.00:00:00.');
      if (state === 'revoked') return signInFailure(400, 'invalid_grant', 50173, 'The provided grant has expired due to it being revoked, a fresh auth token is needed.');
      if (state !== 'valid') return signInFailure(400, 'invalid_grant', 9002313, 'Invalid request. Request is malformed or invalid.');
      return json(200, issueTokens(true));
    }
    if (grant === 'client_credentials') {
      if (form.get('scope') !== 'https://graph.microsoft.com/.default') return signInFailure(400, 'invalid_scope', 1002012, 'The provided value for scope is not valid.');
      if (form.has('client_secret')) {
        return form.get('client_secret') === CLIENT_SECRET ? json(200, issueTokens(false)) : signInFailure(401, 'invalid_client', 7000215, 'Invalid client secret provided.');
      }
      if (form.get('client_assertion_type') === 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer') {
        return form.get('client_assertion') === GITHUB_JWT ? json(200, issueTokens(false)) : signInFailure(400, 'invalid_client', 700213, 'No matching federated identity record found for presented assertion subject.');
      }
      return signInFailure(400, 'invalid_client', 7000218, "The request body must contain the following parameter: 'client_assertion' or 'client_secret'.");
    }
    if (grant === 'urn:ietf:params:oauth:grant-type:device_code') {
      const flow = devices.get(form.get('device_code') ?? '');
      if (!flow) return json(400, {error: 'bad_verification_code', error_description: 'AADSTS70019: unknown device code'});
      flow.polls++;
      if (flow.outcome === 'decline') return json(400, {error: 'authorization_declined', error_description: 'AADSTS70000: The user declined.'});
      if (flow.outcome === 'expire' && flow.polls > flow.approveAfter) return json(400, {error: 'expired_token', error_description: 'AADSTS70020: The provided value for the input parameter device_code is expired.'});
      if (flow.polls <= flow.approveAfter) return json(400, {error: 'authorization_pending', error_description: 'AADSTS70016: OAuth 2.0 device flow error. Authorization is pending.'});
      return json(200, issueTokens(true));
    }
    return json(400, {error: 'unsupported_grant_type'});
  }

  /** Split a Graph path into the drive-relative part: /me/drive, /users/x/drive, /sites/x/drive and /drives/x are all this drive. */
  function driveRelative(pathname: string): string | null {
    const match = /^\/v1\.0(?:\/me\/drive|\/users\/[^/]+\/drive|\/sites\/[^/]+\/drive|\/drives\/[^/]+)(.*)$/.exec(pathname);
    return match ? match[1]! : null;
  }

  function byPath(segments: string[]): Item | undefined {
    let current: Item | undefined = items.get('root');
    for (const segment of segments) {
      if (!current) return undefined;
      current = childNamed(current.id, segment);
    }
    return current;
  }

  async function graph(method: string, url: URL, init: RequestInit, body: Buffer): Promise<Response> {
    const auth = new Headers(init.headers).get('authorization');
    const token = auth?.replace(/^Bearer /, '') ?? '';
    const expiresAt = accessTokens.get(token);
    if (expiresAt === undefined || expiresAt <= clock) return graphError(401, 'InvalidAuthenticationToken', 'Access token has expired or is not yet valid.');

    const rest = driveRelative(url.pathname);
    if (rest === null) return graphError(400, 'invalidRequest', `the fake does not know ${url.pathname}`);
    if (rest === '' && method === 'GET') return json(200, {id: 'drive-1', driveType: options.driveType ?? 'personal', owner: {user: {displayName: 'Test Owner'}}, quota: {total: 5 * 1024 ** 3, remaining: 4 * 1024 ** 3}});
    if (rest === '/root' && method === 'GET') return json(200, resource(items.get('root')!));

    const pathMatch = /^\/root:\/(.+)$/.exec(rest);
    if (pathMatch && method === 'GET') {
      const found = byPath(pathMatch[1]!.split('/').map(decodeURIComponent));
      return found ? json(200, resource(found)) : graphError(404, 'itemNotFound', 'The resource could not be found.');
    }

    const children = /^\/items\/([^/:]+)\/children$/.exec(rest);
    if (children) {
      const parent = items.get(decodeURIComponent(children[1]!));
      if (!parent) return graphError(404, 'itemNotFound', 'The resource could not be found.');
      if (method === 'GET') {
        const top = Math.min(Number(url.searchParams.get('$top') ?? pageSize), pageSize);
        const skip = Number(url.searchParams.get('$skiptoken') ?? 0);
        const all = childrenOf(parent.id);
        const page = all.slice(skip, skip + top);
        const next = skip + top < all.length ? (() => {
          const link = new URL(url.toString());
          link.searchParams.set('$skiptoken', String(skip + top));
          return link.toString();
        })() : undefined;
        return json(200, {value: page.map(resource), ...(next ? {'@odata.nextLink': next} : {})});
      }
      if (method === 'POST') {
        const request = JSON.parse(body.toString('utf8')) as {name: string; folder?: unknown; '@microsoft.graph.conflictBehavior'?: string};
        if (request['@microsoft.graph.conflictBehavior'] !== 'fail') return graphError(400, 'invalidRequest', 'this fake only creates folders with conflictBehavior "fail"');
        if (childNamed(parent.id, request.name)) return graphError(409, 'nameAlreadyExists', 'An item with the same name already exists under the parent');
        const folder: Item = {id: nextId('folder-'), name: request.name, parentId: parent.id, folder: true, content: Buffer.alloc(0)};
        items.set(folder.id, folder);
        return json(201, resource(folder));
      }
    }

    const upload = /^\/items\/([^/:]+):\/([^/:]+):\/(content|createUploadSession)$/.exec(rest);
    if (upload) {
      const parent = items.get(decodeURIComponent(upload[1]!));
      if (!parent?.folder) return graphError(404, 'itemNotFound', 'The parent could not be found.');
      const name = decodeURIComponent(upload[2]!);
      if (upload[3] === 'content' && method === 'PUT') {
        const existing = childNamed(parent.id, name);
        if (existing) {
          existing.content = body;
          return json(200, resource(existing));
        }
        const file: Item = {id: nextId('file-'), name, parentId: parent.id, folder: false, content: body};
        items.set(file.id, file);
        return json(201, resource(file));
      }
      if (upload[3] === 'createUploadSession' && method === 'POST') {
        const request = JSON.parse(body.toString('utf8') || '{}') as {item?: {name?: string; '@microsoft.graph.conflictBehavior'?: string}};
        const session: Session = {id: nextId('session-'), parentId: parent.id, name, total: null, data: [], received: 0, conflict: request.item?.['@microsoft.graph.conflictBehavior'] ?? 'fail'};
        sessions.set(session.id, session);
        return json(200, {uploadUrl: `https://upload.fake/up/${session.id}?sig=SESSION-SECRET`, expirationDateTime: new Date(clock + 3_600_000).toISOString(), nextExpectedRanges: ['0-']});
      }
    }

    const content = /^\/items\/([^/:]+)\/content$/.exec(rest);
    if (content && method === 'GET') {
      const file = items.get(decodeURIComponent(content[1]!));
      if (!file || file.folder) return graphError(404, 'itemNotFound', 'The resource could not be found.');
      return new Response(null, {status: 302, headers: {Location: `https://download.fake/dl/${file.id}?sig=DOWNLOAD-SECRET`}});
    }

    const single = /^\/items\/([^/:]+)$/.exec(rest);
    if (single) {
      const item = items.get(decodeURIComponent(single[1]!));
      if (!item) return graphError(404, 'itemNotFound', 'The resource could not be found.');
      if (method === 'PATCH') {
        const request = JSON.parse(body.toString('utf8')) as {parentReference?: {id?: string}; name?: string};
        const target = items.get(request.parentReference?.id ?? '');
        if (!target?.folder) return graphError(400, 'invalidRequest', 'parentReference.id is not a folder');
        if (childNamed(target.id, item.name) && target.id !== item.parentId) return graphError(409, 'nameAlreadyExists', 'An item with the same name already exists under the parent');
        item.parentId = target.id;
        return json(200, resource(item));
      }
      if (method === 'DELETE') {
        const drop = (id: string): void => {
          for (const child of childrenOf(id)) drop(child.id);
          items.delete(id);
        };
        drop(item.id);
        return new Response(null, {status: 204});
      }
    }
    return graphError(400, 'invalidRequest', `the fake does not handle ${method} ${rest}`);
  }

  function uploadSession(method: string, url: URL, init: RequestInit, body: Buffer): Response {
    if (new Headers(init.headers).has('authorization')) return graphError(401, 'unauthenticated', 'An Authorization header is not accepted on an upload URL.');
    const session = sessions.get(url.pathname.split('/').pop() ?? '');
    if (!session) return graphError(404, 'itemNotFound', 'The upload session no longer exists.');
    if (method === 'GET') return json(200, {expirationDateTime: new Date(clock + 3_600_000).toISOString(), nextExpectedRanges: session.total !== null && session.received >= session.total ? [] : [`${session.received}-`]});
    if (method === 'DELETE') {
      sessions.delete(session.id);
      return new Response(null, {status: 204});
    }
    if (method !== 'PUT') return graphError(405, 'invalidRequest', 'method not allowed');
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(new Headers(init.headers).get('content-range') ?? '');
    if (!range) return graphError(400, 'invalidRange', 'Content-Range is missing or malformed');
    const [start, end, total] = [Number(range[1]), Number(range[2]), Number(range[3])];
    if (session.total !== null && session.total !== total) return graphError(400, 'invalidRange', 'the total size changed between fragments');
    session.total = total;
    if (body.length !== end - start + 1) return graphError(400, 'invalidRange', 'the body length does not match Content-Range');
    const last = end === total - 1;
    if (!last && body.length % 327_680 !== 0) return graphError(400, 'invalidRange', 'a fragment that is not the last must be a multiple of 320 KiB');
    if (start < session.received) return graphError(416, 'invalidRange', 'The requested range has already been received.');
    if (start > session.received) return graphError(416, 'invalidRange', `Expected the fragment to start at ${session.received}.`);
    session.data.push(body);
    session.received = end + 1;
    if (!last) return json(202, {expirationDateTime: new Date(clock + 3_600_000).toISOString(), nextExpectedRanges: [`${session.received}-`]});
    sessions.delete(session.id);
    const existing = childNamed(session.parentId, session.name);
    if (existing && session.conflict === 'fail') return graphError(409, 'nameAlreadyExists', 'Another file exists with the same name as the uploaded session.');
    const contentBytes = Buffer.concat(session.data);
    if (existing) {
      existing.content = contentBytes;
      return json(200, resource(existing));
    }
    const file: Item = {id: nextId('file-'), name: session.name, parentId: session.parentId, folder: false, content: contentBytes};
    items.set(file.id, file);
    return json(201, resource(file));
  }

  const fetchImpl: FetchLike = async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    const body = init.body === undefined || init.body === null ? Buffer.alloc(0) : typeof init.body === 'string' ? Buffer.from(init.body) : Buffer.from(init.body as Uint8Array);
    calls.push({method, url: input, auth: headers.get('authorization'), contentRange: headers.get('content-range'), bytes: body.length});

    const fault = faults.find((entry) => entry.times > 0 && (entry.method === undefined || entry.method === method) && (typeof entry.url === 'string' ? input.includes(entry.url) : entry.url.test(input)));
    if (fault && !fault.dropAfter) {
      fault.times--;
      if (fault.drop) throw Object.assign(new TypeError('fetch failed'), {cause: Object.assign(new Error('socket hang up'), {code: 'ECONNRESET'})});
      return json(fault.status ?? 500, fault.body ?? {error: {code: 'generalException', message: 'An injected failure.'}}, fault.retryAfter ? {'Retry-After': fault.retryAfter} : {});
    }

    let response: Response;
    if (url.origin === 'https://login.microsoftonline.com') {
      if (url.pathname.endsWith('/oauth2/v2.0/token')) {
        const form = new URLSearchParams(body.toString('utf8'));
        tokenForms.push(form);
        response = tokenEndpoint(form);
      }
      else if (url.pathname.endsWith('/oauth2/v2.0/devicecode') && new URLSearchParams(body.toString('utf8')).get('client_id') !== CLIENT_ID) {
        response = signInFailure(400, 'unauthorized_client', 700016, 'Application was not found in the directory.');
      } else if (url.pathname.endsWith('/oauth2/v2.0/devicecode')) {
        const code = nextId('device-code-');
        devices.set(code, {polls: 0, approveAfter: device.approveAfter, outcome: device.outcome});
        response = json(200, {device_code: code, user_code: 'ABCD-EFGH', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 900, interval: 5, message: 'To sign in, use a web browser to open the page https://microsoft.com/devicelogin and enter the code ABCD-EFGH to authenticate.'});
      } else response = json(404, {error: 'not_found'});
    } else if (input.startsWith(GITHUB_REQUEST_URL.split('?')[0]!)) {
      const ok = headers.get('authorization') === `bearer ${GITHUB_REQUEST_TOKEN}` && url.searchParams.get('audience') === 'api://AzureADTokenExchange';
      response = ok ? json(200, {value: GITHUB_JWT}) : json(401, {message: 'unauthorized'});
    } else if (url.origin === 'https://graph.microsoft.com') {
      response = await graph(method, url, init, body);
    } else if (url.origin === 'https://upload.fake') {
      response = uploadSession(method, url, init, body);
    } else if (url.origin === 'https://download.fake') {
      if (headers.has('authorization')) response = json(400, {error: 'a pre-authenticated download does not take a token'});
      else {
        const file = items.get(url.pathname.split('/').pop() ?? '');
        response = file ? new Response(new Uint8Array(file.content), {status: 200}) : json(404, {error: 'gone'});
      }
    } else {
      throw new TypeError(`fetch failed: the fake knows nothing about ${url.origin}`);
    }

    if (fault?.dropAfter) {
      fault.times--;
      throw Object.assign(new TypeError('fetch failed'), {cause: Object.assign(new Error('other side closed'), {code: 'UND_ERR_SOCKET'})});
    }
    return response;
  };

  return {
    fetch: fetchImpl,
    calls,
    tokenForms,
    sleeps,
    sleep: async (ms: number): Promise<void> => {
      sleeps.push(ms);
      clock += ms;
    },
    now: (): number => clock,
    advance: (ms: number): void => {
      clock += ms;
    },
    fault: (entry: Fault): void => {
      faults.push({times: 1, ...entry});
    },
    refreshTokens,
    accessTokens,
    sessions,
    issued,
    device,
    /** The content of a file at a path ("YouTube Shorts/2026-W49/Review/x.mp4"), or undefined. */
    file: (filePath: string): Buffer | undefined => {
      const found = byPath(filePath.split('/'));
      return found && !found.folder ? found.content : undefined;
    },
    /** Every path in the drive, folders ending in "/". */
    tree: (): string[] =>
      [...items.values()]
        .filter((item) => item.parentId !== null)
        .map((item) => `${pathOf(item).join('/')}${item.folder ? '/' : ''}`)
        .sort(),
    /** Put a file into the drive directly, as the owner would from a phone. */
    put: (filePath: string, content: Buffer | string): void => {
      const segments = filePath.split('/');
      let parent = items.get('root')!;
      for (const segment of segments.slice(0, -1)) {
        let next = childNamed(parent.id, segment);
        if (!next) {
          next = {id: nextId('folder-'), name: segment, parentId: parent.id, folder: true, content: Buffer.alloc(0)};
          items.set(next.id, next);
        }
        parent = next;
      }
      const name = segments.at(-1)!;
      const existing = childNamed(parent.id, name);
      if (existing) existing.content = Buffer.from(content);
      else {
        const file: Item = {id: nextId('file-'), name, parentId: parent.id, folder: false, content: Buffer.from(content)};
        items.set(file.id, file);
      }
    },
    /** Move a file as the owner would on a phone. */
    moveByHand: (filePath: string, toFolder: string): void => {
      const found = byPath(filePath.split('/'));
      const target = byPath(toFolder.split('/'));
      if (!found || !target) throw new Error(`fake: cannot move ${filePath} to ${toFolder}`);
      found.parentId = target.id;
    },
  };
}

export type FakeGraph = ReturnType<typeof fakeGraph>;
