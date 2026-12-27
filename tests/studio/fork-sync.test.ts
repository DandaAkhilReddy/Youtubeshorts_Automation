/**
 * The week's branch on the studio's fork (studio/skills/github-workflows): it must start from this repository's
 * default branch as it is now, or the week's pull request conflicts with the weeks before it. So the snippet the
 * skill gives the CEO and the Judge brings the fork level first, and creates nothing when it could not: a sync
 * GitHub refuses (commits of the fork's own, workflow files the token may not write) or a fork left behind.
 * Run here with a stand-in `gh` that answers as GitHub would; nothing reaches GitHub.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {codeBlocks, read} from './support';

/** The block of the skill that makes sure the week's branch exists, as written there. */
function branchSnippet(): string {
  const blocks = codeBlocks(read('studio/skills/github-workflows/SKILL.md'), 'bash').filter((block) => block.includes('merge-upstream'));
  expect(blocks).toHaveLength(1);
  return blocks[0]!;
}

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, {recursive: true, force: true});
});

/**
 * A stand-in for `gh api`: the fork "studio-org/fork" of "owner/repo", whose week branch does not exist yet. It logs
 * every call, with the token it was given, and answers from the environment.
 */
const FAKE_GH = String.raw`#!/bin/sh
echo "$GH_TOKEN $*" >> "$GH_LOG"
case "$*" in
  *"--method POST repos/studio-org/fork/merge-upstream"*)
    if [ "$SYNC" = refuse ]; then echo 'gh: refusing to allow a Personal Access Token to create or update workflow .github/workflows/weekly.yml without workflow scope (HTTP 422)' >&2; exit 1; fi
    echo "fast-forward: Successfully fetched and fast-forwarded from upstream owner:main."; exit 0 ;;
  *"--method POST repos/studio-org/fork/git/refs"*) echo refs/heads/studio/2026-W50; exit 0 ;;
  *"repos/studio-org/fork/branches/studio/"*) echo 'gh: Branch not found (HTTP 404)' >&2; exit 1 ;;
  *"repos/studio-org/fork/git/ref/heads/main"*) echo "$FORK_SHA"; exit 0 ;;
  *"repos/owner/repo/git/ref/heads/main"*) echo "$UPSTREAM_SHA"; exit 0 ;;
  *"repos/studio-org/fork"*|*"repos/owner/repo"*) echo main; exit 0 ;;
esac
echo "gh: unexpected call: $*" >&2
exit 2
`;

/**
 * Runs the block as an agent does (pasted into its shell), or as the owner's one-time try in docs/PAPERCLIP.md does:
 * saved as try.sh with the week "try-1" and run with sh from the owner's terminal, which must stay open when it stops.
 */
function run(github: {sync: 'ok' | 'refuse'; forkSha: string; upstreamSha: string}, how: 'pasted' | 'saved' = 'pasted') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-fork-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.writeFileSync(path.join(dir, 'bin', 'gh'), FAKE_GH, {mode: 0o755});
  const log = path.join(dir, 'gh.log');
  fs.writeFileSync(log, '');
  const [first, ...rest] = branchSnippet().split('\n');
  expect(first).toMatch(/^WEEK="/);
  fs.writeFileSync(path.join(dir, 'try.sh'), ['WEEK="try-1"', ...rest].join('\n'));
  const command = how === 'pasted' ? ['bash', '-c', branchSnippet()] : ['sh', '-c', 'sh try.sh; echo "the terminal is still open after status $?"'];
  const result = spawnSync(command[0]!, command.slice(1), {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: `${path.join(dir, 'bin')}:${process.env.PATH ?? '/usr/bin:/bin'}`,
      GH_TOKEN: 'studio-read',
      GH_REPO: 'owner/repo',
      GH_FORK_TOKEN: 'studio-fork',
      GH_FORK_REPO: 'studio-org/fork',
      GH_LOG: log,
      SYNC: github.sync,
      FORK_SHA: github.forkSha,
      UPSTREAM_SHA: github.upstreamSha,
    },
  });
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
  return {status: result.status, out: `${result.stdout}${result.stderr}`, calls, created: calls.some((call) => call.includes('git/refs'))};
}

describe("the week's branch on the fork", () => {
  it('is created from the fork once it is level with this repository, with the fork token only for the fork', () => {
    const ok = run({sync: 'ok', forkSha: 'c0ffee', upstreamSha: 'c0ffee'});
    expect(ok.status, ok.out).toBe(0);
    expect(ok.created).toBe(true);
    expect(ok.calls.find((call) => call.includes('git/refs'))).toMatch(/^studio-fork .*-f ref=refs\/heads\/studio\/2026-W50 -f sha=c0ffee/);
    // This repository is only read, with the read token; the fork token is never sent to it.
    for (const call of ok.calls.filter((entry) => entry.includes('repos/owner/repo'))) expect(call).toMatch(/^studio-read /);
    for (const call of ok.calls.filter((entry) => entry.startsWith('studio-fork '))) expect(call).toContain('repos/studio-org/fork');
  });

  it('is not created when GitHub refuses to sync the fork, and the owner is told', () => {
    const refused = run({sync: 'refuse', forkSha: 'old000', upstreamSha: 'c0ffee'});
    expect(refused.status).not.toBe(0);
    expect(refused.created).toBe(false);
    expect(refused.out).toMatch(/STOP: the fork could not be synced/);
  });

  it('is not created on a fork that is still behind this repository after the sync', () => {
    const behind = run({sync: 'ok', forkSha: 'old000', upstreamSha: 'c0ffee'});
    expect(behind.status).not.toBe(0);
    expect(behind.created).toBe(false);
    expect(behind.out).toMatch(/STOP: the fork's main \(old000\) is not owner\/repo's main \(c0ffee\)/);
  });

  it("stops only its own shell in the owner's one-time try, which saves it as a file and runs it with sh", () => {
    for (const github of [{sync: 'refuse' as const, forkSha: 'old000', upstreamSha: 'c0ffee'}, {sync: 'ok' as const, forkSha: 'old000', upstreamSha: 'c0ffee'}]) {
      const tried = run(github, 'saved');
      expect(tried.out).toMatch(/STOP: /);
      expect(tried.created).toBe(false);
      expect(tried.out).toMatch(/the terminal is still open after status 1\n/);
    }
    const ok = run({sync: 'ok', forkSha: 'c0ffee', upstreamSha: 'c0ffee'}, 'saved');
    expect(ok.created).toBe(true);
    expect(ok.calls.find((call) => call.includes('git/refs'))).toMatch(/-f ref=refs\/heads\/studio\/try-1 -f sha=c0ffee/);
    expect(ok.out).toMatch(/the terminal is still open after status 0\n/);
  });
});
