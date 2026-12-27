/**
 * One recorder at a time: in a Claude Code cloud session, `produce` records no new 3-minute take while the branch's
 * content/recorder.json says the owner's computer records (src/tts/recorder.ts). The command line is run for real, in
 * a throwaway copy of the channel with its own origin, and with no voice key at all, so that nothing can be spent.
 */
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {loadConfig} from '../../src/pipeline/config';
import {PATHS, ROOT, projectPaths} from '../../src/pipeline/paths';
import {inCloudSession, refuseCloudRecording, type Git} from '../../src/tts/recorder';

const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const IN_PROJECT = pathToFileURL(path.join(import.meta.dirname, '..', 'cliProject.ts')).href;
const CLOUD = {CLAUDE_CODE_REMOTE: 'true'};
const TOPIC = 'mcp-json-rpc';

const original = {...PATHS};
let base: string;
let root: string;

const git = (...args: string[]): string => execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});

/** Writes the throwaway channel's settings: the real ones, with the switch on `branch`, or on no branch at all. */
function writeConfig(branch: string | null): void {
  const {recorder: _recorder, ...config} = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'channel.json'), 'utf8')) as Record<string, unknown>;
  fs.mkdirSync(path.join(root, 'config'), {recursive: true});
  fs.writeFileSync(path.join(root, 'config', 'channel.json'), JSON.stringify(branch === null ? config : {...config, recorder: {branch}}));
}

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'recorder-test-'));
  root = path.join(base, 'channel');
  const origin = path.join(base, 'origin.git');
  writeConfig('work');
  for (const file of ['content/lessons.json', `content/shorts3/${TOPIC}.json`]) fs.cpSync(path.join(ROOT, file), path.join(root, file));
  fs.writeFileSync(path.join(root, 'content', 'recorder.json'), '{"recorder":"computer"}\n');
  Object.assign(PATHS, projectPaths(root));

  execFileSync('git', ['init', '--bare', '-q', '-b', 'work', origin]);
  git('init', '-q', '-b', 'work');
  // The machine running the tests may sign commits or run hooks: the throwaway repository does neither.
  for (const [key, value] of [
    ['user.name', 'Test'],
    ['user.email', 'test@localhost'],
    ['commit.gpgsign', 'false'],
    ['core.hooksPath', path.join(base, 'no-hooks')],
    ['core.autocrlf', 'false'],
  ]) git('config', key!, value!);
  git('remote', 'add', 'origin', origin);
  git('add', '-A');
  git('commit', '-q', '-m', 'the channel');
  git('push', '-q', '-u', 'origin', 'work');
});
afterEach(() => {
  Object.assign(PATHS, original);
  fs.rmSync(base, {recursive: true, force: true});
});

/**
 * `npm run yts -- <args>` in the throwaway channel, as a cloud session, with no voice key: whatever a test finds, the
 * voice service cannot be called.
 */
function yts(...args: string[]): {status: number | null; output: string} {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^https?_proxy$/i.test(key)));
  const run = spawnSync(process.execPath, ['--import', TSX, '--import', IN_PROJECT, path.join(ROOT, 'src', 'cli.ts'), ...args], {
    cwd: root,
    env: {...env, ...CLOUD, ELEVENLABS_API_KEY: '', YTS_TEST_PROJECT: root},
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (run.error) throw run.error;
  return {status: run.status, output: `${run.stdout}${run.stderr}`};
}

const recorderOnOrigin = (who: 'cloud' | 'computer' | null): void => {
  const file = path.join(root, 'content', 'recorder.json');
  if (who === null) fs.rmSync(file);
  else fs.writeFileSync(file, `{"recorder":"${who}"}\n`);
  git('commit', '-q', '-a', '-m', `recorder ${who}`);
  git('push', '-q', 'origin', 'work');
};

describe('the recorder switch in a cloud session', () => {
  it('knows a cloud session by what Claude Code sets there', () => {
    expect(inCloudSession({CLAUDE_CODE_REMOTE: 'true'})).toBe(true);
    expect(inCloudSession({ELEVENLABS_API_KEY: 'proxy-injected'})).toBe(true);
    expect(inCloudSession({ELEVENLABS_API_KEY: 'a-key-in-.env'})).toBe(false);
  });

  it('asks nothing on a computer of its own', async () => {
    const none: Git = async () => {
      throw new Error('nothing should run');
    };
    await expect(refuseCloudRecording({env: {}, git: none})).resolves.toBeUndefined();
  });

  it('records nothing while the branch on origin says the computer records, whatever the checkout says', async () => {
    fs.writeFileSync(path.join(root, 'content', 'recorder.json'), '{"recorder":"cloud"}\n');
    await expect(refuseCloudRecording({env: CLOUD})).rejects.toThrow(/Nothing was recorded: content\/recorder\.json on origin\/work says "computer"/);
  });

  it('records when origin says the cloud records, or has no switch', async () => {
    recorderOnOrigin('cloud');
    await expect(refuseCloudRecording({env: CLOUD})).resolves.toBeUndefined();
    recorderOnOrigin(null);
    await expect(refuseCloudRecording({env: CLOUD})).resolves.toBeUndefined();
  });

  it('records nothing when origin cannot be asked', async () => {
    git('remote', 'set-url', 'origin', path.join(root, 'no-such-repository'));
    await expect(refuseCloudRecording({env: CLOUD})).rejects.toThrow(/could not be read \(git fetch/);
  });

  it('records nothing when git cannot be started, or the settings name no branch', async () => {
    const missing: Git = async () => ({code: 1, stdout: '', stderr: 'spawn git ENOENT'});
    await expect(refuseCloudRecording({env: CLOUD, git: missing})).rejects.toThrow(/could not be read \(git fetch: spawn git ENOENT/);
    writeConfig(null);
    await expect(refuseCloudRecording({env: CLOUD})).rejects.toThrow(/config\/channel\.json does not say which branch/);
  });

  it('is asked by produce before a new 3-minute take', () => {
    const run = yts('produce', TOPIC, '--format', 'short3', '-l', 'en');
    expect(run.output).toContain('says "computer"');
    expect(run.status).toBe(1);
  });

  it('is not passed by a voiced produce dressed as a silent one', () => {
    const run = yts('produce', TOPIC, '--format', 'short3', '--concurrency', '--silent', '-l', 'en');
    expect(run.output).toContain('"--silent" is not a number of frames');
    expect(run.status).not.toBe(0);
  });
});

describe('the committed switch', () => {
  it('has a branch to be read from', () => {
    expect(loadConfig(path.join(ROOT, 'config', 'channel.json')).recorder?.branch).toBeTruthy();
  });
});
