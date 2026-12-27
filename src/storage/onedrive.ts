/**
 * The week folders in OneDrive (personal or for Business) or a SharePoint
 * library, through Microsoft Graph v1.0. The calls follow Microsoft's
 * documentation as read on 2026-11-29:
 *
 *  - items are found by path (GET /drive/root:/a/b) and then addressed by id
 *  - folders are created one level at a time with conflictBehavior "fail", so an
 *    existing folder is never replaced or duplicated as "Review 1"; a 409 means
 *    another run made it first, and it is looked up again
 *  - small files go up in one PUT (Graph takes up to 250 MB that way, this uses
 *    it below 4 MiB); videos go through an upload session in fragments that are
 *    multiples of 320 KiB, sent in order, without the Authorization header (the
 *    session URL is pre-authenticated, and a token there can earn a 401). A
 *    fragment that fails is sent again from the byte the session says it
 *    expects next; a session that is gone (404) is started over
 *  - a folder's children come in pages; @odata.nextLink is followed to the end
 *  - a move is a PATCH of parentReference
 *  - a download follows the 302 to a pre-authenticated URL, again without the token
 */
import fs from 'node:fs';
import path from 'node:path';
import type {FetchLike} from './auth';
import {backoff, Graph, GraphError} from './graph';
import {pathSegments, StorageError, type MoveResult, type Storage, type StoredFile} from './types';

/** 320 KiB: every fragment of an upload session but the last must be a multiple of this. */
export const FRAGMENT_UNIT = 327_680;
/** 5 MiB fragments, inside Microsoft's recommended 5 to 10 MiB. */
export const DEFAULT_FRAGMENT = 16 * FRAGMENT_UNIT;
/** Files up to this size go up in a single request. */
export const SIMPLE_UPLOAD_LIMIT = 4 * 1024 * 1024;
const FRAGMENT_TIMEOUT_MS = 10 * 60_000;
const MAX_FRAGMENT_FAILURES = 6;
const MAX_SESSIONS = 3;

type DriveItem = {
  id: string;
  name: string;
  size?: number;
  file?: Record<string, unknown>;
  folder?: {childCount?: number};
  parentReference?: {id?: string; driveId?: string};
};
type Page = {value?: DriveItem[]; '@odata.nextLink'?: string};
type Drive = {driveType?: string; owner?: {user?: {displayName?: string}; group?: {displayName?: string}}; quota?: {remaining?: number; total?: number}};
type SessionStatus = {nextExpectedRanges?: string[]; expirationDateTime?: string};

/** The first byte a session still wants, from nextExpectedRanges ("26-" or "12345-55232"). */
export function nextExpectedByte(ranges: readonly string[] | undefined): number | null {
  const first = ranges?.[0];
  if (first === undefined) return null;
  const start = Number(first.split('-')[0]);
  return Number.isInteger(start) && start >= 0 ? start : null;
}

class SessionGone extends Error {}

export type OneDriveOptions = {
  /** "me", "users/<id or upn>", "drives/<id>" or "sites/<id>". */
  drive: string;
  /** The folder that holds the weeks, "YouTube Shorts". */
  root: string;
  /** For the upload-session URLs and downloads, which go without the Graph token. */
  fetch: FetchLike;
  sleep: (ms: number) => Promise<void>;
  fragmentSize?: number;
  simpleUploadLimit?: number;
};

/** The API path of a drive: /me/drive, /users/x/drive, /sites/x/drive, /drives/x. */
export function driveBase(drive: string): string {
  if (drive === 'me') return '/me/drive';
  if (drive.startsWith('users/') || drive.startsWith('sites/')) return `/${drive.split('/').map(encodeURIComponent).join('/')}/drive`;
  if (drive.startsWith('drives/')) return `/drives/${encodeURIComponent(drive.slice('drives/'.length))}`;
  throw new StorageError(`storage.onedrive.drive "${drive}" is not "me", "users/<user>", "drives/<drive id>" or "sites/<site id>"`, {reason: 'bad-drive'});
}

const encodePath = (segments: readonly string[]): string => segments.map(encodeURIComponent).join('/');

export class OneDriveStorage implements Storage {
  readonly kind = 'onedrive' as const;
  readonly where: string;
  private readonly base: string;
  private readonly rootSegments: string[];
  private readonly fragment: number;
  private readonly simpleLimit: number;
  /** Folder ids by path relative to the root ("" is the root folder itself). */
  private readonly folders = new Map<string, string>();

  constructor(
    private readonly graph: Graph,
    private readonly options: OneDriveOptions,
  ) {
    this.base = driveBase(options.drive);
    this.rootSegments = pathSegments(options.root);
    this.where = `OneDrive "${options.root}"`;
    this.fragment = options.fragmentSize ?? DEFAULT_FRAGMENT;
    if (this.fragment % FRAGMENT_UNIT !== 0) throw new Error(`The fragment size must be a multiple of 320 KiB (${FRAGMENT_UNIT} bytes)`);
    this.simpleLimit = options.simpleUploadLimit ?? SIMPLE_UPLOAD_LIMIT;
  }

  private byPath(relative: string): string {
    return `${this.base}/root:/${encodePath([...this.rootSegments, ...pathSegments(relative)])}`;
  }

  private async item(relative: string): Promise<DriveItem | null> {
    const {data} = await this.graph.json<DriveItem>('GET', this.byPath(relative), `look up "${relative || this.options.root}"`, undefined, [404]);
    return data;
  }

  /** The id of a folder, made (with every folder above it) when `create` is set; null when it does not exist and is not to be made. */
  private async folderId(relative: string, create: boolean): Promise<string | null> {
    const key = pathSegments(relative).join('/');
    const known = this.folders.get(key);
    if (known) return known;
    const found = await this.item(key);
    if (found) {
      if (!found.folder) throw new StorageError(`"${[...this.rootSegments, key].filter(Boolean).join('/')}" in OneDrive is a file, not a folder. Rename or move it.`, {reason: 'not-a-folder'});
      this.folders.set(key, found.id);
      return found.id;
    }
    if (!create) return null;
    // The root folder itself, perhaps nested ("Apps/YouTube Shorts"): each level is made under the drive's root.
    if (key === '') return this.ensureRootPath();
    const segments = key.split('/');
    const parentId = (await this.folderId(segments.slice(0, -1).join('/'), true))!;
    const id = await this.createFolder(parentId, segments.at(-1)!, key);
    this.folders.set(key, id);
    return id;
  }

  private async ensureRootPath(): Promise<string> {
    const {data: driveRoot} = await this.graph.json<DriveItem>('GET', `${this.base}/root`, 'open the drive');
    let parentId = driveRoot!.id;
    for (let depth = 1; depth <= this.rootSegments.length; depth++) {
      const here = this.rootSegments.slice(0, depth);
      const {data} = await this.graph.json<DriveItem>('GET', `${this.base}/root:/${encodePath(here)}`, `look up "${here.join('/')}"`, undefined, [404]);
      parentId = data ? data.id : await this.createFolder(parentId, here.at(-1)!, here.join('/'));
    }
    this.folders.set('', parentId);
    return parentId;
  }

  private async createFolder(parentId: string, name: string, label: string): Promise<string> {
    // "fail", never "replace" (which would empty an existing folder) or "rename" (which would make "Review 1").
    const {status, data} = await this.graph.json<DriveItem>(
      'POST',
      `${this.base}/items/${encodeURIComponent(parentId)}/children`,
      `create the folder "${label}"`,
      {name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail'},
      [409],
    );
    if (status !== 409 && data) return data.id;
    // Someone made it between the look-up and the create.
    const {data: children} = await this.graph.json<Page>('GET', `${this.base}/items/${encodeURIComponent(parentId)}/children?$select=id,name,folder&$top=200`, `look up "${label}"`);
    const existing = children?.value?.find((child) => child.name.toLowerCase() === name.toLowerCase() && child.folder);
    if (!existing) throw new StorageError(`OneDrive says "${label}" exists but it cannot be found. Run the job again.`, {reason: 'folder-conflict'});
    return existing.id;
  }

  async check(): Promise<string> {
    const {data: drive} = await this.graph.json<Drive>('GET', this.base, 'open the drive');
    await this.folderId('', true);
    const owner = drive?.owner?.user?.displayName ?? drive?.owner?.group?.displayName ?? 'unknown owner';
    const free = typeof drive?.quota?.remaining === 'number' ? `, ${(drive.quota.remaining / 1024 ** 3).toFixed(1)} GB free` : '';
    return `OneDrive of ${owner} (${drive?.driveType ?? 'unknown type'}, signed in with ${this.graph.tokens.describe}): folder "${this.options.root}" is ready${free}.`;
  }

  async list(folder: string): Promise<StoredFile[]> {
    const id = await this.folderId(folder, false);
    if (id === null) return [];
    const files: StoredFile[] = [];
    let next: string | undefined = `${this.base}/items/${encodeURIComponent(id)}/children?$select=id,name,size,file,folder&$top=200`;
    while (next) {
      const {data}: {data: Page | null} = await this.graph.json<Page>('GET', next, `list "${folder}"`);
      for (const child of data?.value ?? []) {
        if (child.file) files.push({name: child.name, size: child.size ?? 0});
      }
      next = data?.['@odata.nextLink'];
    }
    return files.sort((a, b) => a.name.localeCompare(b.name));
  }

  async upload(localFile: string, folder: string, name: string): Promise<StoredFile> {
    const parentId = (await this.folderId(folder, true))!;
    const size = fs.statSync(localFile).size;
    if (size <= this.simpleLimit) return this.putSmall(parentId, name, fs.readFileSync(localFile), folder);
    return this.putLarge(parentId, name, localFile, size, folder);
  }

  private async putSmall(parentId: string, name: string, bytes: Uint8Array<ArrayBuffer>, folder: string): Promise<StoredFile> {
    // A PUT to a name replaces the file of that name: uploading the same file twice leaves one.
    const response = await this.graph.send('PUT', `${this.base}/items/${encodeURIComponent(parentId)}:/${encodeURIComponent(name)}:/content`, {
      body: bytes,
      headers: {'Content-Type': name.endsWith('.json') ? 'application/json' : name.endsWith('.txt') || name.endsWith('.srt') ? 'text/plain' : 'application/octet-stream'},
    });
    if (!response.ok) throw await this.graph.failure(response, `upload "${folder}/${name}"`);
    const item = (await response.json()) as DriveItem;
    return {name: item.name ?? name, size: item.size ?? bytes.length};
  }

  private async putLarge(parentId: string, name: string, localFile: string, size: number, folder: string): Promise<StoredFile> {
    for (let session = 1; ; session++) {
      const {data} = await this.graph.json<{uploadUrl?: string}>(
        'POST',
        `${this.base}/items/${encodeURIComponent(parentId)}:/${encodeURIComponent(name)}:/createUploadSession`,
        `start uploading "${folder}/${name}"`,
        {item: {'@microsoft.graph.conflictBehavior': 'replace', name}},
      );
      const uploadUrl = data?.uploadUrl;
      if (!uploadUrl) throw new StorageError(`OneDrive did not give an upload address for "${folder}/${name}". Run the job again.`, {reason: 'no-upload-url'});
      try {
        const item = await this.sendFragments(uploadUrl, localFile, size, `${folder}/${name}`);
        if (item.size !== undefined && item.size !== size) {
          throw new StorageError(`OneDrive stored ${item.size} bytes of "${folder}/${name}", not ${size}. Run the job again.`, {reason: 'size-mismatch'});
        }
        return {name: item.name ?? name, size};
      } catch (error) {
        if (error instanceof SessionGone && session < MAX_SESSIONS) continue;
        // Best effort: let OneDrive drop the bytes it holds for a session that will not finish.
        await this.options.fetch(uploadUrl, {method: 'DELETE', signal: AbortSignal.timeout(30_000)}).catch(() => undefined);
        if (error instanceof SessionGone) {
          throw new StorageError(`OneDrive lost the upload of "${folder}/${name}" ${MAX_SESSIONS} times. Run the job again.`, {reason: 'upload-session-lost'});
        }
        throw error;
      }
    }
  }

  private async sessionStatus(uploadUrl: string): Promise<SessionStatus> {
    for (let attempt = 1; ; attempt++) {
      let response: Response | null = null;
      try {
        response = await this.options.fetch(uploadUrl, {method: 'GET', signal: AbortSignal.timeout(60_000)});
      } catch {
        response = null;
      }
      if (response?.status === 404) throw new SessionGone();
      if (response?.ok) return (await response.json()) as SessionStatus;
      if (attempt >= MAX_FRAGMENT_FAILURES) throw new StorageError('OneDrive does not answer about an upload in progress. Run the job again.', {reason: 'upload-status-unreachable'});
      await this.options.sleep(backoff(attempt));
    }
  }

  /** Send the file in fragments; returns the finished item. */
  private async sendFragments(uploadUrl: string, localFile: string, size: number, label: string): Promise<DriveItem> {
    const handle = fs.openSync(localFile, 'r');
    try {
      let offset = 0;
      let failures = 0;
      for (;;) {
        const length = Math.min(this.fragment, size - offset);
        const end = offset + length - 1;
        const bytes = Buffer.alloc(length);
        fs.readSync(handle, bytes, 0, length, offset);
        let response: Response | null = null;
        try {
          // No Authorization header here: the upload URL carries its own permission.
          response = await this.options.fetch(uploadUrl, {
            method: 'PUT',
            headers: {'Content-Range': `bytes ${offset}-${end}/${size}`},
            body: bytes,
            signal: AbortSignal.timeout(FRAGMENT_TIMEOUT_MS),
          });
        } catch {
          // The connection dropped: OneDrive ignores every byte of a fragment it did not receive whole.
          response = null;
        }
        if (response && (response.status === 200 || response.status === 201)) return (await response.json()) as DriveItem;
        if (response?.status === 202) {
          failures = 0;
          const status = (await response.json()) as SessionStatus;
          offset = nextExpectedByte(status.nextExpectedRanges) ?? end + 1;
          continue;
        }
        if (response?.status === 404) throw new SessionGone();
        if (response && response.status >= 400 && response.status < 500 && ![408, 416, 429].includes(response.status)) {
          throw await this.graph.failure(response, `upload "${label}"`);
        }
        failures++;
        if (failures > MAX_FRAGMENT_FAILURES) {
          throw new StorageError(`Uploading "${label}" kept failing (${response ? `HTTP ${response.status}` : 'connection dropped'}). Run the job again; it starts the file over.`, {reason: 'upload-failed'});
        }
        const asked = response && (response.status === 429 || response.status === 503) ? Number(response.headers.get('retry-after')) * 1000 : NaN;
        await response?.arrayBuffer().catch(() => undefined);
        await this.options.sleep(Number.isFinite(asked) && asked > 0 ? Math.min(asked, 120_000) : backoff(failures));
        // Ask the session which bytes it has, and carry on from there (a 416 means it had this fragment already).
        const status = await this.sessionStatus(uploadUrl);
        const expected = nextExpectedByte(status.nextExpectedRanges);
        if (expected === null) {
          // Nothing more expected: the last fragment arrived although its answer did not.
          const done = await this.item(label);
          if (done && done.size === size) return done;
          throw new SessionGone();
        }
        offset = expected;
      }
    } finally {
      fs.closeSync(handle);
    }
  }

  async writeText(folder: string, name: string, text: string): Promise<void> {
    const parentId = (await this.folderId(folder, true))!;
    await this.putSmall(parentId, name, Buffer.from(text, 'utf8'), folder);
  }

  private async content(item: DriveItem, label: string): Promise<Buffer> {
    const response = await this.graph.send('GET', `${this.base}/items/${encodeURIComponent(item.id)}/content`, {redirect: 'manual'});
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.arrayBuffer().catch(() => undefined);
      if (!location) throw new StorageError(`OneDrive sent "${label}" elsewhere without saying where. Run the job again.`, {reason: 'no-download-url'});
      for (let attempt = 1; ; attempt++) {
        let download: Response | null = null;
        try {
          // A pre-authenticated address: the Graph token is not sent there.
          download = await this.options.fetch(location, {method: 'GET', signal: AbortSignal.timeout(FRAGMENT_TIMEOUT_MS)});
        } catch {
          download = null;
        }
        if (download?.ok) return Buffer.from(await download.arrayBuffer());
        if (attempt >= 4) throw new StorageError(`Could not download "${label}" from OneDrive (${download ? `HTTP ${download.status}` : 'connection dropped'}). Run the job again.`, {reason: 'download-failed'});
        await this.options.sleep(backoff(attempt));
      }
    }
    throw await this.graph.failure(response, `download "${label}"`);
  }

  async readText(folder: string, name: string): Promise<string | null> {
    const label = [folder, name].filter(Boolean).join('/');
    const found = await this.item(label);
    if (!found) return null;
    return (await this.content(found, label)).toString('utf8');
  }

  async exists(folder: string, name: string): Promise<boolean> {
    const found = await this.item(`${folder}/${name}`);
    return found !== null && found.file !== undefined;
  }

  async download(folder: string, name: string, localFile: string): Promise<void> {
    const label = `${folder}/${name}`;
    const found = await this.item(label);
    if (!found) throw new StorageError(`There is no "${label}" in ${this.where}.`, {reason: 'not-found'});
    const bytes = await this.content(found, label);
    if (found.size !== undefined && bytes.length !== found.size) {
      throw new StorageError(`The download of "${label}" stopped at ${bytes.length} of ${found.size} bytes. Run the job again.`, {reason: 'download-incomplete'});
    }
    fs.mkdirSync(path.dirname(localFile), {recursive: true});
    fs.writeFileSync(localFile, bytes);
  }

  async move(folder: string, name: string, toFolder: string): Promise<MoveResult> {
    const found = await this.item(`${folder}/${name}`);
    if (!found) return 'missing';
    const targetId = (await this.folderId(toFolder, true))!;
    if (found.parentReference?.id === targetId) return 'moved';
    const {status} = await this.graph.json<DriveItem>('PATCH', `${this.base}/items/${encodeURIComponent(found.id)}`, `move "${folder}/${name}" to "${toFolder}"`, {parentReference: {id: targetId}}, [409]);
    return status === 409 ? 'exists' : 'moved';
  }

  async remove(folder: string, name: string): Promise<boolean> {
    const found = await this.item(`${folder}/${name}`);
    if (!found) return false;
    const {status} = await this.graph.json<null>('DELETE', `${this.base}/items/${encodeURIComponent(found.id)}`, `delete "${folder}/${name}"`, undefined, [404]);
    return status !== 404;
  }
}

export {GraphError};
