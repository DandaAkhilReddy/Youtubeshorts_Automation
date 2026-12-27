/**
 * The publish lease: at most one publish run goes ahead, on GitHub or on the
 * owner's computer, and a lease left behind by a run that died runs out.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {LEASE_FOLDER, LEASE_MS, acquireLease, leaseRunId, parseLeaseName, type Lease} from '../../src/storage/lease';
import {LocalStorage} from '../../src/storage/local';

let dir: string;
let storage: LocalStorage;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-lease-'));
  storage = new LocalStorage(dir);
});
afterEach(() => fs.rmSync(dir, {recursive: true, force: true}));

const T0 = Date.parse('2026-11-29T06:41:00Z');
const files = (): string[] => (fs.existsSync(path.join(dir, LEASE_FOLDER)) ? fs.readdirSync(path.join(dir, LEASE_FOLDER)).sort() : []);

describe('acquireLease', () => {
  it('lets one run hold it, refuses a second while it holds it, and frees it on release', async () => {
    const first = (await acquireLease(storage, {runId: 'github-11-1', now: () => T0})) as Lease;
    expect(first.expiresAt()).toBe(T0 + LEASE_MS);
    expect(files()).toEqual(['20261129T071100Z-github-11-1.lock']);
    const second = await acquireLease(storage, {runId: 'local-abc', now: () => T0 + 60_000});
    expect(second).toEqual({heldBy: [{runId: 'github-11-1', expiresAt: '2026-11-29T07:11:00.000Z'}]});
    // The run that stood back leaves nothing behind.
    expect(files()).toEqual(['20261129T071100Z-github-11-1.lock']);
    await first.release();
    expect(files()).toEqual([]);
    expect('heldBy' in (await acquireLease(storage, {runId: 'local-abc', now: () => T0 + 120_000}))).toBe(false);
  });

  it('never lets two runs that start together both go ahead', async () => {
    // Both write their file before either lists the folder: both see the other and stand back.
    const slow: LocalStorage = Object.create(storage);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    slow.list = async (folder) => {
      await gate;
      return storage.list(folder);
    };
    const a = acquireLease(slow, {runId: 'github-1-1', now: () => T0});
    const b = acquireLease(slow, {runId: 'local-x', now: () => T0});
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    const results = await Promise.all([a, b]);
    expect(results.filter((result) => !('heldBy' in result))).toHaveLength(0);
    expect(files()).toEqual([]);
  });

  it('ignores and removes a lease whose run stopped without releasing it', async () => {
    await acquireLease(storage, {runId: 'github-9-1', now: () => T0});
    const later = await acquireLease(storage, {runId: 'github-10-1', now: () => T0 + LEASE_MS + 1});
    expect('heldBy' in later).toBe(false);
    expect(files()).toEqual(['20261129T074100Z-github-10-1.lock']);
  });

  it('renews by writing the later expiry before removing the earlier one', async () => {
    const lease = (await acquireLease(storage, {runId: 'github-5-2', now: () => T0})) as Lease;
    await lease.renew(T0 + 10 * 60_000);
    expect(lease.expiresAt()).toBe(T0 + 10 * 60_000 + LEASE_MS);
    expect(files()).toEqual(['20261129T072100Z-github-5-2.lock']);
    // Another run still sees it held after the first expiry time has passed.
    expect('heldBy' in (await acquireLease(storage, {runId: 'local-y', now: () => T0 + LEASE_MS + 60_000}))).toBe(true);
  });

  it('does not renew a lease that has run out, so a run that slept never works beside the one that took over', async () => {
    const slept = (await acquireLease(storage, {runId: 'local-a', now: () => T0})) as Lease;
    const after = T0 + LEASE_MS + 60_000;
    const other = await acquireLease(storage, {runId: 'github-6-1', now: () => after});
    expect('heldBy' in other).toBe(false);
    await expect(slept.renew(after)).rejects.toThrow(/lease ran out at 2026-11-29T07:11:00\.000Z/);
    await expect(slept.renew(T0 + LEASE_MS)).rejects.toThrow(/ran out/);
    expect(files()).toEqual(['20261129T074200Z-github-6-1.lock']);
  });

  it('holds nothing and leaves nothing behind when the folder cannot be read', async () => {
    const broken: LocalStorage = Object.create(storage);
    broken.list = async () => {
      throw new Error('Could not reach OneDrive');
    };
    await expect(acquireLease(broken, {runId: 'github-3-1', now: () => T0})).rejects.toThrow(/Could not reach OneDrive/);
    expect(files()).toEqual([]);
  });

  it('names a run after its GitHub run, or at random on a computer', () => {
    expect(leaseRunId({GITHUB_RUN_ID: '123456', GITHUB_RUN_ATTEMPT: '2'})).toBe('github-123456-2');
    expect(leaseRunId({})).toMatch(/^local-[0-9a-f]{8}$/);
    expect(parseLeaseName('20261129T071100Z-github-11-1.lock')).toEqual({expiresAt: Date.parse('2026-11-29T07:11:00Z'), runId: 'github-11-1'});
    expect(parseLeaseName('notes.txt')).toBeNull();
  });
});
