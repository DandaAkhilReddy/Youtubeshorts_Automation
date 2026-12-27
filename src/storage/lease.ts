/**
 * One publish run at a time, wherever it runs. GitHub queues its own runs (the
 * workflows share a concurrency group), but a publish started on the owner's
 * computer shares nothing with them except the storage, so the lease lives
 * there.
 *
 * Each run writes a file of its own into the lease folder, named after the
 * moment it expires and the run, then lists the folder. When any other run's
 * file has not expired, it removes its own file and stands back. Two runs that
 * start together may both stand back, but never both go ahead: whichever lists
 * second sees the file of the other. A file whose time is up was left by a run
 * that stopped without tidying up; it is ignored and removed. Nothing is ever
 * replaced, so no run can take over a lease another run still holds, and a run
 * whose own lease ran out (a sleeping computer) does not get it back.
 */
import crypto from 'node:crypto';
import type {Storage} from './types';

/** The folder of the lease files, next to the week folders. */
export const LEASE_FOLDER = '.publish-lock';
/** How long a lease lasts without being renewed. A run renews it before every upload. */
export const LEASE_MS = 30 * 60_000;

export type LeaseHolder = {runId: string; expiresAt: string};

export type Lease = {
  readonly runId: string;
  /** When the lease runs out unless renewed. */
  expiresAt(): number;
  /** Write a later expiry before a long step: the new file goes in before the old one goes. Refused once the lease has run out. */
  renew(now: number): Promise<void>;
  /** Remove this run's file. */
  release(): Promise<void>;
};

export type LeaseRefused = {heldBy: LeaseHolder[]};

/** "20261129T084100Z": an instant as part of a file name. */
const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

/** The expiry and run of a lease file, or null for a file that is not one. */
export function parseLeaseName(name: string): {expiresAt: number; runId: string} | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z-([A-Za-z0-9._-]+)\.lock$/.exec(name);
  if (!match) return null;
  const expiresAt = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`);
  return Number.isNaN(expiresAt) ? null : {expiresAt, runId: match[7]!};
}

/** This run's name for the lease: the GitHub run and attempt, or a random one on a computer. */
export function leaseRunId(env: NodeJS.ProcessEnv): string {
  const run = (env.GITHUB_RUN_ID ?? '').trim();
  if (/^\d+$/.test(run)) return `github-${run}-${/^\d+$/.test(env.GITHUB_RUN_ATTEMPT ?? '') ? env.GITHUB_RUN_ATTEMPT : '1'}`;
  return `local-${crypto.randomUUID().slice(0, 8)}`;
}

export async function acquireLease(storage: Storage, options: {runId: string; now: () => number; ttlMs?: number}): Promise<Lease | LeaseRefused> {
  const ttl = options.ttlMs ?? LEASE_MS;
  const runId = options.runId.replace(/[^A-Za-z0-9._-]/g, '-');
  const write = async (at: number): Promise<{name: string; expiresAt: number}> => {
    const expiresAt = at + ttl;
    const name = `${stamp(expiresAt)}-${runId}.lock`;
    await storage.writeText(LEASE_FOLDER, name, `${JSON.stringify({runId, expiresAt: new Date(expiresAt).toISOString()})}\n`);
    return {name, expiresAt};
  };

  let mine = await write(options.now());
  const now = options.now();
  let files;
  try {
    files = await storage.list(LEASE_FOLDER);
  } catch (error) {
    // Not knowing who else holds it, this run does not hold it either, and leaves nothing behind that would block the next one.
    await storage.remove(LEASE_FOLDER, mine.name).catch(() => false);
    throw error;
  }
  const others = files
    .map((file) => ({file: file.name, lease: parseLeaseName(file.name)}))
    .filter((entry): entry is {file: string; lease: {expiresAt: number; runId: string}} => entry.lease !== null && entry.lease.runId !== runId);
  for (const stale of others.filter((entry) => entry.lease.expiresAt <= now)) await storage.remove(LEASE_FOLDER, stale.file).catch(() => false);
  const live = others.filter((entry) => entry.lease.expiresAt > now);
  if (live.length > 0) {
    await storage.remove(LEASE_FOLDER, mine.name).catch(() => false);
    return {heldBy: live.map((entry) => ({runId: entry.lease.runId, expiresAt: new Date(entry.lease.expiresAt).toISOString()}))};
  }
  return {
    runId,
    expiresAt: () => mine.expiresAt,
    async renew(at: number): Promise<void> {
      // Once it has run out, another run may have taken over, worked and gone: what this run knows of the weeks may be old.
      if (at >= mine.expiresAt) throw new Error(`this run's lease ran out at ${new Date(mine.expiresAt).toISOString()}, and another run may have worked since`);
      const old = mine;
      mine = await write(at);
      if (old.name !== mine.name) await storage.remove(LEASE_FOLDER, old.name).catch(() => false);
    },
    async release(): Promise<void> {
      await storage.remove(LEASE_FOLDER, mine.name).catch(() => false);
    },
  };
}
