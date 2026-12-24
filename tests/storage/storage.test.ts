/**
 * The same expectations for both storage backends: the local folder and
 * OneDrive (against the fake Graph). Everything above the storage interface is
 * tested on the local folder, so the two have to behave alike.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {delegatedTokens} from '../../src/storage/auth';
import {Graph} from '../../src/storage/graph';
import {LocalStorage} from '../../src/storage/local';
import {FRAGMENT_UNIT, OneDriveStorage} from '../../src/storage/onedrive';
import type {Storage} from '../../src/storage/types';
import {CLIENT_ID, REFRESH_TOKEN, fakeGraph} from './fakeGraph';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-storage-'));
});
afterEach(() => fs.rmSync(dir, {recursive: true, force: true}));

const backends: Array<[string, () => Storage]> = [
  ['local folder', () => new LocalStorage(path.join(dir, 'remote', 'YouTube Shorts'))],
  [
    'OneDrive',
    () => {
      const graph = fakeGraph({pageSize: 3});
      const deps = {fetch: graph.fetch, sleep: graph.sleep, now: graph.now};
      // Small fragments and a small single-request limit, so a test file of a few hundred KiB goes through an upload session.
      return new OneDriveStorage(new Graph(delegatedTokens({tenant: 'common', clientId: CLIENT_ID, refreshToken: REFRESH_TOKEN}, deps), deps), {
        drive: 'me',
        root: 'YouTube Shorts',
        fetch: graph.fetch,
        sleep: graph.sleep,
        fragmentSize: FRAGMENT_UNIT,
        simpleUploadLimit: 100_000,
      });
    },
  ],
];

const localFile = (name: string, content: Buffer | string): string => {
  const file = path.join(dir, 'local', name);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, content);
  return file;
};

/** 3.5 fragments of 320 KiB, with a pattern, so a misplaced or missing fragment changes the bytes. */
const LARGE = Buffer.from(Array.from({length: Math.floor(FRAGMENT_UNIT * 3.5)}, (_, index) => (index * 7 + Math.floor(index / 1000)) % 251));

describe.each(backends)('%s', (_name, open) => {
  it('lists nothing in a folder that does not exist', async () => {
    expect(await open().list('2026-W49/Review')).toEqual([]);
  });

  it('makes the root folder on check and says so', async () => {
    const storage = open();
    expect(await storage.check()).toMatch(/ready/);
    expect(await storage.list('')).toEqual([]);
  });

  it('uploads into folders it makes, and replaces a file of the same name instead of adding a second', async () => {
    const storage = open();
    await storage.upload(localFile('a.srt', 'first'), '2026-W49/Review', '2026-12-01 Tue 1 EN Caching.srt');
    await storage.upload(localFile('b.srt', 'second, longer'), '2026-W49/Review', '2026-12-01 Tue 1 EN Caching.srt');
    expect(await storage.list('2026-W49/Review')).toEqual([{name: '2026-12-01 Tue 1 EN Caching.srt', size: 14}]);
    expect(await storage.readText('2026-W49/Review', '2026-12-01 Tue 1 EN Caching.srt')).toBe('second, longer');
  });

  it('moves a large file up and down intact', async () => {
    const storage = open();
    const stored = await storage.upload(localFile('video.mp4', LARGE), '2026-W49/Review', 'video.mp4');
    expect(stored.size).toBe(LARGE.length);
    const back = path.join(dir, 'back', 'video.mp4');
    await storage.download('2026-W49/Review', 'video.mp4', back);
    expect(fs.readFileSync(back).equals(LARGE)).toBe(true);
  });

  it('writes and reads text, and reads nothing from a file that is not there', async () => {
    const storage = open();
    await storage.writeText('2026-W49', 'README.txt', 'Hindi: हिन्दी, Telugu: తెలుగు');
    expect(await storage.readText('2026-W49', 'README.txt')).toBe('Hindi: हिन्दी, Telugu: తెలుగు');
    expect(await storage.readText('2026-W49', 'week.json')).toBeNull();
  });

  it('says whether a file is there right now, and that a folder is not a file', async () => {
    const storage = open();
    expect(await storage.exists('2026-W49/Approved', 'a.mp4')).toBe(false);
    await storage.writeText('2026-W49/Approved', 'a.mp4', 'x');
    expect(await storage.exists('2026-W49/Approved', 'a.mp4')).toBe(true);
    expect(await storage.exists('2026-W49', 'Approved')).toBe(false);
    await storage.move('2026-W49/Approved', 'a.mp4', '2026-W49/Skipped');
    expect(await storage.exists('2026-W49/Approved', 'a.mp4')).toBe(false);
    expect(await storage.exists('2026-W49/Skipped', 'a.mp4')).toBe(true);
  });

  it('refuses to download a file that is not there', async () => {
    await expect(open().download('2026-W49/Approved', 'nothing.mp4', path.join(dir, 'x.mp4'))).rejects.toThrow(/nothing\.mp4/);
  });

  it('moves a file between folders, and leaves both when the target already has one of that name', async () => {
    const storage = open();
    await storage.writeText('2026-W49/Review', 'one.json', '{"n":1}');
    expect(await storage.move('2026-W49/Review', 'one.json', '2026-W49/Approved')).toBe('moved');
    expect(await storage.list('2026-W49/Review')).toEqual([]);
    expect((await storage.list('2026-W49/Approved')).map((file) => file.name)).toEqual(['one.json']);
    expect(await storage.move('2026-W49/Review', 'one.json', '2026-W49/Approved')).toBe('missing');
    await storage.writeText('2026-W49/Review', 'one.json', '{"n":2}');
    expect(await storage.move('2026-W49/Review', 'one.json', '2026-W49/Approved')).toBe('exists');
    expect(await storage.readText('2026-W49/Approved', 'one.json')).toBe('{"n":1}');
    expect(await storage.readText('2026-W49/Review', 'one.json')).toBe('{"n":2}');
  });

  it('removes a file, once', async () => {
    const storage = open();
    await storage.writeText('2026-W49/Review', 'old.mp4', 'x');
    expect(await storage.remove('2026-W49/Review', 'old.mp4')).toBe(true);
    expect(await storage.remove('2026-W49/Review', 'old.mp4')).toBe(false);
  });

  it('lists every file of a folder that holds more than a page, and no folders', async () => {
    const storage = open();
    for (let index = 0; index < 8; index++) await storage.writeText('2026-W49/Review', `file-${index}.json`, String(index));
    await storage.writeText('2026-W49/Review/nested', 'inside.json', 'x');
    expect((await storage.list('2026-W49/Review')).map((file) => file.name)).toEqual(Array.from({length: 8}, (_, index) => `file-${index}.json`));
  });

  it('refuses a path that climbs out of the root', async () => {
    await expect(open().list('../elsewhere')).rejects.toThrow(/not a path inside the storage folder/);
  });
});
