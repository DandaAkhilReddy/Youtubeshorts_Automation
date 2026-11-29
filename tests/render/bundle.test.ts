/**
 * Where the Remotion bundle lives and when it is rebuilt. The bundler itself is
 * replaced by a function that writes one small file, so nothing here takes long.
 */
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createBundleStore, sourceFingerprint, type BundleStore} from '../../src/render/render';

const HOLD_BUNDLE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'hold-bundle.ts');
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let scratch: string;
let temp: string;
let sources: string;
let stores: BundleStore[];

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-bundletest-'));
  temp = path.join(scratch, 'tmp');
  sources = path.join(scratch, 'src');
  fs.mkdirSync(temp);
  fs.mkdirSync(path.join(sources, 'scenes'), {recursive: true});
  fs.writeFileSync(path.join(sources, 'Short.tsx'), 'export const a = 1;');
  fs.writeFileSync(path.join(sources, 'scenes', 'Diagram.tsx'), 'export const b = 2;');
  stores = [];
});

afterEach(() => {
  for (const store of stores) store.dispose();
  fs.rmSync(scratch, {recursive: true, force: true});
});

/** Rewrite a source file the way an editor does, with a modification time later than any before it. */
let clock = Date.now();
function edit(file: string, content: string): void {
  fs.writeFileSync(file, content);
  clock += 2000;
  fs.utimesSync(file, clock / 1000, clock / 1000);
}

/** A store whose "bundler" records what it was asked to build. */
function fakeStore(build?: (outDir: string) => Promise<void>) {
  const builds: string[] = [];
  const store = createBundleStore({
    build: async (outDir) => {
      builds.push(outDir);
      if (build) await build(outDir);
      fs.mkdirSync(outDir, {recursive: true});
      fs.writeFileSync(path.join(outDir, 'bundle.js'), fs.readFileSync(path.join(sources, 'Short.tsx')));
    },
    sources: [sources],
    tempDir: temp,
  });
  stores.push(store);
  return {store, builds, where: () => store.use(async (serveUrl) => serveUrl)};
}

const tempEntries = (): string[] => fs.readdirSync(temp);

describe('sourceFingerprint', () => {
  it('is stable while nothing changes', () => {
    expect(sourceFingerprint([sources])).toBe(sourceFingerprint([sources]));
  });

  it('changes when a file is edited, added, removed or renamed, at any depth', () => {
    let last = sourceFingerprint([sources]);
    const changed = (): void => {
      const next = sourceFingerprint([sources]);
      expect(next).not.toBe(last);
      last = next;
    };
    edit(path.join(sources, 'scenes', 'Diagram.tsx'), 'export const b = 3;');
    changed();
    fs.writeFileSync(path.join(sources, 'scenes', 'Ring.tsx'), 'export const c = 1;');
    changed();
    fs.renameSync(path.join(sources, 'scenes', 'Ring.tsx'), path.join(sources, 'scenes', 'Log.tsx'));
    changed();
    fs.rmSync(path.join(sources, 'scenes', 'Log.tsx'));
    changed();
  });

  it('ignores a folder that does not exist', () => {
    expect(sourceFingerprint([sources, path.join(scratch, 'absent')])).toBe(sourceFingerprint([sources]));
  });
});

describe('createBundleStore', () => {
  it('builds once and reuses the bundle while the sources are unchanged', async () => {
    const {builds, where} = fakeStore();
    const first = await where();
    expect(await where()).toBe(first);
    expect(builds).toEqual([first]);
    expect(fs.existsSync(path.join(first, 'bundle.js'))).toBe(true);
  });

  it('shares one build between renders that start together', async () => {
    const {builds, where} = fakeStore(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const [a, b] = await Promise.all([where(), where()]);
    expect(a).toBe(b);
    expect(builds).toHaveLength(1);
  });

  it('keeps its bundles in a directory named after this process, inside the temp directory it was given', async () => {
    const {where} = fakeStore();
    const dir = await where();
    expect(tempEntries()).toHaveLength(1);
    expect(tempEntries()[0]).toMatch(new RegExp(`^yts-bundle-${process.pid}-`));
    expect(path.dirname(dir)).toBe(path.join(temp, tempEntries()[0]!));
  });

  it('gives two stores separate directories', async () => {
    const a = await fakeStore().where();
    const b = await fakeStore().where();
    expect(path.dirname(a)).not.toBe(path.dirname(b));
  });

  it('builds a fresh bundle after a source file is edited, and removes the old one', async () => {
    const {builds, where} = fakeStore();
    const before = await where();
    edit(path.join(sources, 'Short.tsx'), 'export const a = 2;');
    const after = await where();
    expect(after).not.toBe(before);
    expect(builds).toEqual([before, after]);
    expect(fs.readFileSync(path.join(after, 'bundle.js'), 'utf8')).toBe('export const a = 2;');
    expect(fs.existsSync(before)).toBe(false);
  });

  it('keeps a replaced bundle on disk until the render using it has finished', async () => {
    const {store, where} = fakeStore();
    let finish!: () => void;
    let before = '';
    const started = new Promise<void>((resolve) => {
      void store.use(async (serveUrl) => {
        before = serveUrl;
        resolve();
        await new Promise<void>((done) => (finish = done));
      });
    });
    await started;

    edit(path.join(sources, 'Short.tsx'), 'export const a = 2;');
    const after = await where();
    expect(after).not.toBe(before);
    expect(fs.existsSync(path.join(before, 'bundle.js'))).toBe(true);

    finish();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fs.existsSync(before)).toBe(false);
    expect(fs.existsSync(path.join(after, 'bundle.js'))).toBe(true);
  });

  it('rebuilds when a file changes while the bundle is being built', async () => {
    const {builds, where} = fakeStore(async () => {
      if (builds.length === 1) edit(path.join(sources, 'Short.tsx'), 'export const a = 5;');
    });
    await where();
    await where();
    expect(builds).toHaveLength(2);
  });

  it('does not keep a failed build: the next render tries again', async () => {
    let fail = true;
    const {builds, where} = fakeStore(async () => {
      if (fail) throw new Error('Module not found');
    });
    await expect(where()).rejects.toThrow('Module not found');
    expect(fs.existsSync(builds[0]!)).toBe(false);
    fail = false;
    const dir = await where();
    expect(builds).toHaveLength(2);
    expect(fs.existsSync(path.join(dir, 'bundle.js'))).toBe(true);
  });

  it.each([
    ['the bundle', (bundle: string): string => bundle],
    ['the whole directory of the process', (bundle: string): string => path.dirname(bundle)],
  ])('builds again when something else has removed %s', async (_what, target) => {
    const {builds, where} = fakeStore();
    const first = await where();
    // What a temp directory clean-up does to a process that has been up for days.
    fs.rmSync(target(first), {recursive: true});
    const second = await where();
    expect(builds).toHaveLength(2);
    expect(fs.existsSync(path.join(second, 'bundle.js'))).toBe(true);
    expect(await where()).toBe(second);
    expect(tempEntries()).toHaveLength(1);
  });

  it('removes everything on dispose', async () => {
    const {store, where} = fakeStore();
    await where();
    store.dispose();
    expect(tempEntries()).toEqual([]);
  });

  describe('directories left by other processes', () => {
    const leftBy = (pid: number, ageMinutes: number): string => {
      const dir = path.join(temp, `yts-bundle-${pid}-AbCdEf`);
      fs.mkdirSync(path.join(dir, '1'), {recursive: true});
      fs.writeFileSync(path.join(dir, '1', 'bundle.js'), '// old');
      const when = (Date.now() - ageMinutes * 60_000) / 1000;
      fs.utimesSync(dir, when, when);
      return dir;
    };
    /** A pid that belonged to a process which has just ended. */
    const deadPid = async (): Promise<number> => {
      const child = spawn(process.execPath, ['-e', '']);
      await new Promise((resolve) => child.on('close', resolve));
      return child.pid!;
    };

    it('removes an old directory whose process is gone', async () => {
      const abandoned = leftBy(await deadPid(), 120);
      await fakeStore().where();
      expect(fs.existsSync(abandoned)).toBe(false);
    });

    it('leaves the directory of a process that is still running, however old', async () => {
      const inUse = leftBy(process.ppid, 600);
      await fakeStore().where();
      expect(fs.existsSync(path.join(inUse, '1', 'bundle.js'))).toBe(true);
    });

    it('leaves a recent directory even when its process cannot be seen', async () => {
      const recent = leftBy(await deadPid(), 5);
      await fakeStore().where();
      expect(fs.existsSync(path.join(recent, '1', 'bundle.js'))).toBe(true);
    });

    it('still builds when an abandoned directory cannot be removed', async () => {
      // Another user's directory in a shared temp directory: looking is allowed, deleting is not.
      const stuck = leftBy(await deadPid(), 120);
      const rmSync = fs.rmSync;
      const refused = vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
        if (target === stuck) throw Object.assign(new Error(`EACCES: permission denied, rmdir '${stuck}'`), {code: 'EACCES'});
        rmSync(target, options);
      });
      try {
        const dir = await fakeStore().where();
        expect(refused).toHaveBeenCalledWith(stuck, expect.anything());
        expect(fs.existsSync(path.join(dir, 'bundle.js'))).toBe(true);
        expect(fs.existsSync(stuck)).toBe(true);
      } finally {
        refused.mockRestore();
      }
    });

    it('leaves anything that is not a bundle directory', async () => {
      const other = path.join(temp, 'remotion-webpack-bundle-xyz');
      fs.mkdirSync(other);
      await fakeStore().where();
      expect(fs.existsSync(other)).toBe(true);
    });
  });
});

describe('a process that built a bundle', () => {
  type Ended = {code: number | null; signal: NodeJS.Signals | null; bundle: string; stderr: string};

  /** Start the fixture, wait until it reports its bundle, optionally signal it, and wait for it to end. */
  function run(ending: 'return' | 'exit' | 'wait', signal?: NodeJS.Signals): Promise<Ended> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--import', 'tsx', HOLD_BUNDLE, temp, sources, ending], {cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe']});
      let stdout = '';
      let stderr = '';
      let bundle = '';
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
        const reported = /^bundle (.+) (present|missing)$/m.exec(stdout);
        if (!reported || bundle) return;
        bundle = reported[1]!;
        // The process itself says whether the bundle was on disk while it used it.
        if (reported[2] !== 'present') reject(new Error(`no bundle at ${bundle}`));
        if (signal) child.kill(signal);
      });
      child.on('error', reject);
      child.on('close', (code, endSignal) => resolve({code, signal: endSignal, bundle, stderr}));
    });
  }

  it('leaves nothing behind when it returns', async () => {
    const ended = await run('return');
    expect(ended.stderr).toBe('');
    expect(ended.code).toBe(0);
    expect(ended.bundle).toContain(temp);
    expect(tempEntries()).toEqual([]);
  });

  it('leaves nothing behind when it calls process.exit', async () => {
    const ended = await run('exit');
    expect(ended.code).toBe(3);
    expect(ended.bundle).toContain(temp);
    expect(tempEntries()).toEqual([]);
  });

  it.each(['SIGTERM', 'SIGINT', 'SIGHUP'] as const)('leaves nothing behind when it is stopped with %s, and still dies of the signal', async (signal) => {
    const ended = await run('wait', signal);
    expect(ended.bundle).toContain(temp);
    expect(ended.signal).toBe(signal);
    expect(ended.code).toBeNull();
    expect(tempEntries()).toEqual([]);
  });
});
