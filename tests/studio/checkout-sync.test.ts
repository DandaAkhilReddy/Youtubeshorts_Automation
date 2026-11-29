/**
 * Bringing the agents' shared checkout up to date (scripts/studio-sync-checkout.sh). The studio's
 * storyboards reach GitHub as a pull request the owner merges, while the same files are still
 * saved, uncommitted, in the shared checkout; a plain "git pull" then refuses to update. The
 * script takes a local file GitHub now has byte for byte as up to date, leaves every other change
 * alone, and signs git in with GH_TOKEN through the GitHub CLI, which git does not do by itself.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {ROOT} from './support';

const SCRIPT = path.join(ROOT, 'scripts', 'studio-sync-checkout.sh');

let base = '';
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-sync-'));
});
afterEach(() => {
  fs.rmSync(base, {recursive: true, force: true});
});

const gitEnv = {
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1',
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, {cwd, encoding: 'utf8', env: {...process.env, ...gitEnv, HOME: base}});
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, text);
}

/**
 * GitHub (a bare repository), the owner's side that merges, and the agents' shared checkout, in
 * which the Writer saved two storyboards (one new, one changed) and someone keeps an unrelated note.
 */
function setUp(): {shared: string; owner: string} {
  const origin = path.join(base, 'origin.git');
  const owner = path.join(base, 'owner');
  const shared = path.join(base, 'shared');
  git(base, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
  git(base, 'clone', '--quiet', origin, owner);
  write(path.join(owner, 'content/storyboards/a.json'), '{"v": 1}\n');
  write(path.join(owner, 'content/ledger.json'), '{"published": []}\n');
  git(owner, 'add', '.');
  git(owner, 'commit', '--quiet', '-m', 'start');
  git(owner, 'push', '--quiet', 'origin', 'HEAD:main');
  git(base, 'clone', '--quiet', origin, shared);

  write(path.join(shared, 'content/storyboards/a.json'), '{"v": 2}\n');
  write(path.join(shared, 'content/storyboards/b.json'), '{"new": true}\n');
  write(path.join(shared, 'notes.txt'), 'local work\n');

  // The week's pull request is merged on GitHub with exactly those files, and a workflow records a run.
  write(path.join(owner, 'content/storyboards/a.json'), '{"v": 2}\n');
  write(path.join(owner, 'content/storyboards/b.json'), '{"new": true}\n');
  write(path.join(owner, 'content/ledger.json'), '{"published": ["a"]}\n');
  git(owner, 'add', '.');
  git(owner, 'commit', '--quiet', '-m', 'merge the week');
  git(owner, 'push', '--quiet', 'origin', 'HEAD:main');
  return {shared, owner};
}

function sync(cwd: string, env: Record<string, string> = {}) {
  return spawnSync('sh', [SCRIPT], {cwd, encoding: 'utf8', env: {...process.env, ...gitEnv, HOME: base, GH_TOKEN: '', ...env}});
}

describe('bringing the shared checkout up to date', () => {
  it('is something a plain pull cannot do once the week is merged', () => {
    const {shared} = setUp();
    const pull = spawnSync('git', ['pull', '--ff-only'], {cwd: shared, encoding: 'utf8', env: {...process.env, ...gitEnv, HOME: base}});
    expect(pull.status).not.toBe(0);
    expect(pull.stderr).toMatch(/overwritten/);
  });

  it('takes files GitHub has byte for byte as up to date and keeps everything else', () => {
    const {shared, owner} = setUp();
    const result = sync(shared);
    expect(result.stderr).toBe('');
    expect(result.stdout).toMatch(/up to date with origin\/main/);
    expect(result.status).toBe(0);
    expect(git(shared, 'rev-parse', 'HEAD')).toBe(git(owner, 'rev-parse', 'HEAD'));
    expect(fs.readFileSync(path.join(shared, 'content/ledger.json'), 'utf8')).toBe('{"published": ["a"]}\n');
    expect(fs.readFileSync(path.join(shared, 'notes.txt'), 'utf8')).toBe('local work\n');
    expect(git(shared, 'status', '--porcelain')).toBe('?? notes.txt');
  });

  it('stops without touching a local change that differs from GitHub', () => {
    const {shared} = setUp();
    write(path.join(shared, 'content/storyboards/a.json'), '{"v": 3}\n');
    const before = git(shared, 'rev-parse', 'HEAD');
    const result = sync(shared);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toMatch(/a\.json/);
    expect(fs.readFileSync(path.join(shared, 'content/storyboards/a.json'), 'utf8')).toBe('{"v": 3}\n');
    expect(git(shared, 'rev-parse', 'HEAD')).toBe(before);
  });

  it('signs git in through the GitHub CLI when the agent has GH_TOKEN', () => {
    const {shared} = setUp();
    const bin = path.join(base, 'bin');
    const log = path.join(base, 'git-calls.log');
    const realGit = spawnSync('sh', ['-c', 'command -v git'], {encoding: 'utf8'}).stdout.trim();
    write(path.join(bin, 'git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${realGit}' "$@"\n`);
    write(path.join(bin, 'gh'), '#!/bin/sh\nexit 0\n');
    fs.chmodSync(path.join(bin, 'git'), 0o755);
    fs.chmodSync(path.join(bin, 'gh'), 0o755);
    const result = sync(shared, {PATH: `${bin}:${process.env.PATH ?? ''}`, GH_TOKEN: 'read-only-token'});
    expect(result.status).toBe(0);
    const fetches = fs.readFileSync(log, 'utf8').split('\n').filter((line) => / fetch /.test(` ${line} `));
    expect(fetches.length).toBeGreaterThan(0);
    for (const line of fetches) expect(line).toContain('credential.helper=!gh auth git-credential');
  });
});
