/**
 * One recorder at a time: in a Claude Code cloud session, `produce` records no new 3-minute take while the branch's
 * content/recorder.json says the owner's computer records (src/office/recorder.ts). The command line is run for real, in
 * a throwaway copy of the channel with its own origin, and with no voice key at all, so that nothing can be spent.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {setRecorder} from '../../src/office/publish-branch';
import {inCloudSession, refuseCloudRecording} from '../../src/office/recorder';
import type {Runner} from '../../src/office/run';
import {ROOT} from '../../src/pipeline/paths';
import {officeProject, type OfficeProject} from './project';

const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const IN_PROJECT = pathToFileURL(path.join(import.meta.dirname, '..', 'cliProject.ts')).href;
const CLOUD = {CLAUDE_CODE_REMOTE: 'true'};

let project: OfficeProject;
beforeEach(() => {
  project = officeProject();
});
afterEach(() => project.remove());

/**
 * `npm run yts -- <args>` in the throwaway channel, as a cloud session, with no voice key: whatever a test finds, the
 * voice service cannot be called.
 */
function yts(...args: string[]): {status: number | null; output: string} {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^https?_proxy$/i.test(key)));
  const run = spawnSync(process.execPath, ['--import', TSX, '--import', IN_PROJECT, path.join(ROOT, 'src', 'cli.ts'), ...args], {
    cwd: project.root,
    env: {...env, ...CLOUD, ELEVENLABS_API_KEY: '', YTS_TEST_PROJECT: project.root},
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (run.error) throw run.error;
  return {status: run.status, output: `${run.stdout}${run.stderr}`};
}

const recorderOnOrigin = (who: 'cloud' | 'computer' | null): void => {
  const file = path.join(project.root, 'content', 'recorder.json');
  if (who === null) fs.rmSync(file);
  else fs.writeFileSync(file, `{"recorder":"${who}"}\n`);
  project.git('commit', '-q', '-a', '-m', `recorder ${who}`);
  project.git('push', '-q', 'origin', 'work');
};

describe('the recorder switch in a cloud session', () => {
  it('knows a cloud session by what Claude Code sets there', () => {
    expect(inCloudSession({CLAUDE_CODE_REMOTE: 'true'})).toBe(true);
    expect(inCloudSession({ELEVENLABS_API_KEY: 'proxy-injected'})).toBe(true);
    expect(inCloudSession({ELEVENLABS_API_KEY: 'a-key-in-.env'})).toBe(false);
  });

  it('asks nothing on a computer of its own', async () => {
    const run: Runner = async () => {
      throw new Error('nothing should run');
    };
    await expect(refuseCloudRecording({env: {}, run})).resolves.toBeUndefined();
  });

  it('records nothing while the branch on origin says the computer records, whatever the checkout says', async () => {
    fs.writeFileSync(path.join(project.root, 'content', 'recorder.json'), '{"recorder":"cloud"}\n');
    await expect(refuseCloudRecording({env: CLOUD, run: project.run()})).rejects.toThrow(/Nothing was recorded: content\/recorder\.json on origin\/work says "computer"/);
  });

  it('records when origin says the cloud records, or has no switch', async () => {
    recorderOnOrigin('cloud');
    await expect(refuseCloudRecording({env: CLOUD, run: project.run()})).resolves.toBeUndefined();
    recorderOnOrigin(null);
    await expect(refuseCloudRecording({env: CLOUD, run: project.run()})).resolves.toBeUndefined();
  });

  it('records nothing when origin cannot be asked', async () => {
    project.git('remote', 'set-url', 'origin', path.join(project.root, 'no-such-repository'));
    await expect(refuseCloudRecording({env: CLOUD, run: project.run()})).rejects.toThrow(/could not be read \(git fetch/);
  });

  it('is asked by produce before a new 3-minute take', () => {
    const run = yts('produce', 'mcp-json-rpc', '--format', 'short3', '-l', 'en');
    expect(run.output).toContain('says "computer"');
    expect(run.status).toBe(1);
  });

  it('is not passed by a voiced produce dressed as a silent one, which the office may run without asking', () => {
    const run = yts('produce', 'mcp-json-rpc', '--format', 'short3', '--concurrency', '--silent', '-l', 'en');
    expect(run.output).toContain('"--silent" is not a number of frames');
    expect(run.status).not.toBe(0);
  });
});

/** Set-Recorder.ps1: the owner's switch is a commit pushed from the studio copy. */
describe('the recorder switch, set by the owner', () => {
  const onOrigin = (): string => project.git('show', 'origin/work:content/recorder.json');

  it('is committed and pushed after a yes, and the owner is told what the first push opens', async () => {
    recorderOnOrigin('cloud');
    const asked: string[] = [];
    const said: string[] = [];
    const pushed = await setRecorder({run: project.run(), branch: 'work', mode: 'computer', confirm: async (question) => (asked.push(question), 'yes'), log: (line) => said.push(line)});
    expect(pushed).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/Commit these and push them to work\? The first push opens GitHub's sign-in window/);
    expect(onOrigin()).toContain('"computer"');
    // While this computer records, the cloud needs no voice key.
    expect(said.join('\n')).toContain('taking it out of the cloud environment');
  });

  it('is not on GitHub after a no', async () => {
    recorderOnOrigin('cloud');
    expect(await setRecorder({run: project.run(), branch: 'work', mode: 'computer', confirm: async () => 'n', log: () => {}})).toBe(false);
    expect(onOrigin()).toContain('"cloud"');
    // And this copy says what the branch says again: no change of its own is left behind.
    expect(project.git('status', '--porcelain')).toBe('');
    expect(fs.readFileSync(path.join(project.root, 'content', 'recorder.json'), 'utf8')).toContain('"cloud"');
  });

  it('does not go back to the cloud while Record day works in this copy', async () => {
    const lock = path.join(project.root, '.cache', 'office', 'record.lock');
    fs.mkdirSync(path.dirname(lock), {recursive: true});
    fs.writeFileSync(lock, 'process 1');
    const asked: string[] = [];
    const change = () => setRecorder({run: project.run(), branch: 'work', mode: 'cloud', confirm: async (question) => (asked.push(question), 'yes'), log: () => {}});
    await expect(change()).rejects.toThrow(/Record day is still working in this copy.*del ".*record\.lock"/s);
    expect(asked).toEqual([]);
    expect(onOrigin()).toContain('"computer"');
    fs.rmSync(lock);
    expect(await change()).toBe(true);
    expect(onOrigin()).toContain('"cloud"');
  });

  it('changes nothing while git has no name for the commit, as on a computer where git was only just installed', async () => {
    recorderOnOrigin('cloud');
    const empty = path.join(path.dirname(project.root), 'no-git-settings');
    fs.writeFileSync(empty, '');
    const before = {global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_SYSTEM};
    process.env.GIT_CONFIG_GLOBAL = empty;
    process.env.GIT_CONFIG_SYSTEM = empty;
    project.git('config', '--unset', 'user.email');
    try {
      await expect(setRecorder({run: project.run(), branch: 'work', mode: 'computer', confirm: async () => 'yes', log: () => {}})).rejects.toThrow(/The switch was not changed: git has no name and e-mail address/);
    } finally {
      for (const [key, value] of [['GIT_CONFIG_GLOBAL', before.global], ['GIT_CONFIG_SYSTEM', before.system]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    expect(project.git('status', '--porcelain')).toBe('');
    expect(onOrigin()).toContain('"cloud"');
  });
});
