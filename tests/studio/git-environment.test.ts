/**
 * The git of the studio tests that work on throwaway repositories (gitEnvironment in ./support) reads
 * none of the git setup of whoever runs the tests. Before, a developer's global configuration that
 * signs every commit with a helper the test cannot reach (as in a sandbox without network) made every
 * commit of those tests fail with "failed to write commit object", although the scripts they test were
 * fine. Each case shows the failure with the caller's environment, then the helper's commit.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {gitEnvironment} from './support';

let base = '';
let home = '';
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-git-env-'));
  home = fs.mkdtempSync(path.join(base, 'home-'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(base, {recursive: true, force: true});
});

/** Every commit signed with an ssh key through a program that always fails: a signer out of reach. */
const SIGNING: ReadonlyArray<readonly [string, string]> = [
  ['commit.gpgsign', 'true'],
  ['gpg.format', 'ssh'],
  ['gpg.ssh.program', '/bin/false'],
  ['user.signingkey', '/nonexistent/signing-key.pub'],
];
const SIGNING_FILE = '[commit]\n\tgpgsign = true\n[gpg]\n\tformat = ssh\n[gpg "ssh"]\n\tprogram = /bin/false\n[user]\n\tsigningkey = /nonexistent/signing-key.pub\n';

/** The environment the tests gave git before: the caller's, with an author. */
const callers = (): NodeJS.ProcessEnv => ({...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid'});

/** A new repository in `base` with one commit made in `env`: how the commit ended, and the repository. */
function commitIn(env: NodeJS.ProcessEnv): {status: number | null; stderr: string; repo: string} {
  const repo = fs.mkdtempSync(path.join(base, 'repo-'));
  const run = (...args: string[]) => spawnSync('git', args, {cwd: repo, encoding: 'utf8', env});
  expect(run('init', '-q', '-b', 'main').status).toBe(0);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  expect(run('add', 'a.txt').status).toBe(0);
  const commit = run('commit', '-q', '-m', 'one');
  return {status: commit.status, stderr: commit.stderr, repo};
}

describe('git in the throwaway repositories of the studio tests', () => {
  it("commits whatever the developer's global configuration in HOME says", () => {
    const developer = fs.mkdtempSync(path.join(base, 'developer-'));
    fs.writeFileSync(path.join(developer, '.gitconfig'), SIGNING_FILE);
    vi.stubEnv('HOME', developer);
    vi.stubEnv('XDG_CONFIG_HOME', undefined);
    vi.stubEnv('GIT_CONFIG_GLOBAL', undefined);
    const before = commitIn(callers());
    expect(before.stderr).toMatch(/failed to write commit object/);
    expect(before.status).not.toBe(0);
    expect(commitIn(gitEnvironment(home)).status).toBe(0);
  });

  it('commits whatever configuration the environment names (GIT_CONFIG_GLOBAL) or hands down (git -c)', () => {
    const file = path.join(base, 'signing.gitconfig');
    fs.writeFileSync(file, SIGNING_FILE);
    vi.stubEnv('GIT_CONFIG_GLOBAL', file);
    expect(commitIn(callers()).stderr).toMatch(/failed to write commit object/);
    expect(commitIn(gitEnvironment(home)).status).toBe(0);

    vi.stubEnv('GIT_CONFIG_GLOBAL', os.devNull);
    vi.stubEnv('GIT_CONFIG_COUNT', String(SIGNING.length));
    SIGNING.forEach(([key, value], index) => {
      vi.stubEnv(`GIT_CONFIG_KEY_${index}`, key);
      vi.stubEnv(`GIT_CONFIG_VALUE_${index}`, value);
    });
    expect(commitIn(callers()).stderr).toMatch(/failed to write commit object/);
    expect(commitIn(gitEnvironment(home)).status).toBe(0);
  });

  it("works in its own repository, not in the caller's, while a git hook runs (GIT_DIR)", () => {
    const elsewhere = path.join(base, 'elsewhere.git');
    expect(spawnSync('git', ['init', '-q', '--bare', elsewhere], {encoding: 'utf8', env: gitEnvironment(home)}).status).toBe(0);
    vi.stubEnv('GIT_DIR', elsewhere);
    const {status, repo} = commitIn(gitEnvironment(home));
    expect(status).toBe(0);
    expect(spawnSync('git', ['rev-parse', '--verify', '-q', 'HEAD'], {cwd: repo, encoding: 'utf8', env: gitEnvironment(home)}).status).toBe(0);
    expect(spawnSync('git', ['--git-dir', elsewhere, 'rev-parse', '--verify', '-q', 'HEAD'], {encoding: 'utf8', env: gitEnvironment(home)}).status).not.toBe(0);
  });
});
