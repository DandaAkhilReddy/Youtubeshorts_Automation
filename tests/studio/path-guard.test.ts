/**
 * The "Studio paths" check of CI (scripts/studio-check-paths.sh): a pull request from the studio's fork may add or
 * change plain files in content/storyboards/, content/weeks/overrides.json and content/curriculum.json, and
 * nothing else. A look at path names alone passes a symbolic link placed under content/storyboards/, so the check
 * reads the file modes too. It runs as the base branch has it, so a pull request cannot change the check itself.
 * Run here on throwaway git repositories, in every shell the machine has.
 */
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import {gitEnvironment, read, ROOT} from './support';

const shells = ['sh', 'bash', 'zsh'].filter((shell) => spawnSync('sh', ['-c', `command -v ${shell}`]).status === 0);

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, {recursive: true, force: true});
});

/** A home of the tests' own: git here reads none of the configuration of whoever runs them (gitEnvironment). */
let home = '';
beforeAll(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-paths-home-'));
});
afterAll(() => fs.rmSync(home, {recursive: true, force: true}));

function git(dir: string, ...args: string[]): string {
  return execFileSync('git', args, {cwd: dir, encoding: 'utf8', env: gitEnvironment(home)});
}

function put(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, text);
}

/** A repository like this one at its base: the check in scripts/, a storyboard, the curriculum, code and a workflow. */
function repository(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-paths-'));
  made.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  put(path.join(dir, 'scripts', 'studio-check-paths.sh'), fs.readFileSync(path.join(ROOT, 'scripts', 'studio-check-paths.sh'), 'utf8'));
  put(path.join(dir, 'content', 'storyboards', 'load-balancing.json'), '{\n  "topicId": "load-balancing"\n}\n');
  put(path.join(dir, 'content', 'curriculum.json'), '{"topics": []}\n');
  put(path.join(dir, 'src', 'cli.ts'), 'export {};\n');
  put(path.join(dir, '.github', 'workflows', 'weekly.yml'), 'on: workflow_dispatch\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  return dir;
}

/**
 * A pull request: a branch from the base with one commit made by `change` (and by `stage`, after the files are
 * added), merged the way GitHub's merge ref is.
 */
function pullRequest(dir: string, change: (dir: string) => void, stage?: (dir: string) => void): void {
  git(dir, 'checkout', '-q', '-b', 'studio/2026-W50', 'main');
  change(dir);
  git(dir, 'add', '-A');
  stage?.(dir);
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'the week');
  git(dir, 'checkout', '-q', '--detach', 'main');
  git(dir, 'merge', '-q', '--no-ff', '-m', 'merge', 'studio/2026-W50');
}

/** The check as CI runs it on the merge commit: the base branch's script, base against merge. */
function ciCheck(dir: string, shell: string) {
  const result = spawnSync(shell, ['-c', 'git show HEAD^1:scripts/studio-check-paths.sh | sh -s -- HEAD^1 HEAD'], {cwd: dir, encoding: 'utf8', env: gitEnvironment(home, {SHELL: shell})});
  return {status: result.status, out: `${result.stdout}${result.stderr}`};
}

describe.each(shells)('the studio paths check in %s', (shell) => {
  it("passes the week's storyboards, the week's list and a curriculum change", () => {
    const dir = repository();
    pullRequest(dir, (repo) => {
      put(path.join(repo, 'content', 'storyboards', 'load-balancing.json'), '{\n  "topicId": "load-balancing",\n  "persona": {}\n}\n');
      put(path.join(repo, 'content', 'storyboards', 'mcp-json-rpc.json'), '{\n  "topicId": "mcp-json-rpc"\n}\n');
      put(path.join(repo, 'content', 'weeks', 'overrides.json'), '{"2026-W50": ["mcp-json-rpc"]}\n');
      put(path.join(repo, 'content', 'curriculum.json'), '{"topics": [{"id": "mcp-json-rpc"}]}\n');
    });
    const result = ciCheck(dir, shell);
    expect(result.out).toMatch(/^ok: 4 changed file/);
    expect(result.status).toBe(0);
  });

  it('refuses every other path, a deletion, a symbolic link, an executable file and a file that is no storyboard', () => {
    const cases: Array<[string, (repo: string) => void, RegExp]> = [
      ['code', (repo) => put(path.join(repo, 'src', 'cli.ts'), 'export const x = 1;\n'), /refused: M src\/cli\.ts: outside/],
      ['a workflow', (repo) => put(path.join(repo, '.github', 'workflows', 'weekly.yml'), 'on: push\n'), /refused: M \.github\/workflows\/weekly\.yml: outside/],
      ['a symbolic link under content/storyboards', (repo) => fs.symlinkSync('../../.github/workflows/weekly.yml', path.join(repo, 'content', 'storyboards', 'evil.json')), /refused: A content\/storyboards\/evil\.json: a symbolic link/],
      ['an executable storyboard', (repo) => {
        put(path.join(repo, 'content', 'storyboards', 'run.json'), '{}\n');
        fs.chmodSync(path.join(repo, 'content', 'storyboards', 'run.json'), 0o755);
      }, /refused: A content\/storyboards\/run\.json: an executable file/],
      ['a deleted storyboard', (repo) => fs.rmSync(path.join(repo, 'content', 'storyboards', 'load-balancing.json')), /refused: D content\/storyboards\/load-balancing\.json: deleted/],
      ['a renamed storyboard', (repo) => fs.renameSync(path.join(repo, 'content', 'storyboards', 'load-balancing.json'), path.join(repo, 'content', 'storyboards', 'balancing.json')), /refused: D content\/storyboards\/load-balancing\.json: deleted/],
      ['a folder inside content/storyboards', (repo) => put(path.join(repo, 'content', 'storyboards', 'more', 'x.json'), '{}\n'), /refused: A content\/storyboards\/more\/x\.json: not a storyboard/],
      ['another kind of file there', (repo) => put(path.join(repo, 'content', 'storyboards', 'notes.txt'), 'hi\n'), /refused: A content\/storyboards\/notes\.txt: outside/],
      ['a name with capitals', (repo) => put(path.join(repo, 'content', 'storyboards', 'Topic.json'), '{}\n'), /refused: A content\/storyboards\/Topic\.json: not a storyboard/],
      ['the check itself', (repo) => put(path.join(repo, 'scripts', 'studio-check-paths.sh'), 'echo ok; exit 0\n'), /refused: M scripts\/studio-check-paths\.sh: outside/],
    ];
    for (const [label, change, refusal] of cases) {
      const dir = repository();
      pullRequest(dir, change);
      const result = ciCheck(dir, shell);
      expect(result.out, label).toMatch(refusal);
      expect(result.out, label).toMatch(/Do not merge/);
      expect(result.status, label).toBe(1);
    }
  });

  it('refuses a submodule under content/storyboards', () => {
    const dir = repository();
    pullRequest(
      dir,
      () => {},
      (repo) => git(repo, 'update-index', '--add', '--cacheinfo', `160000,${git(repo, 'rev-parse', 'HEAD').trim()},content/storyboards/sub.json`),
    );
    const result = ciCheck(dir, shell);
    expect(result.out).toMatch(/refused: A content\/storyboards\/sub\.json: a submodule/);
    expect(result.status).toBe(1);
  });
});

describe('the Studio paths job of CI', () => {
  const workflow = read('.github/workflows/ci.yml');
  const job = workflow.slice(workflow.indexOf('\n  studio-paths:'));

  it('runs on pull requests from another repository only, with the base branch copy of the check', () => {
    expect(job).toMatch(/\n {4}if: github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.repo\.full_name != github\.repository\n/);
    expect(job).toContain('fetch-depth: 2');
    expect(job).toContain('persist-credentials: false');
    expect(job).toContain('run: git show HEAD^1:scripts/studio-check-paths.sh | sh -s -- HEAD^1 HEAD');
  });

  it('fails, rather than passing with nothing checked, a pull request into a branch that has no check', () => {
    // GitHub runs a step that names "shell: bash" as bash --noprofile --norc -eo pipefail {0}, and one that names no
    // shell as bash -e {0}, where a pipeline's status is its last command's: an empty script given to sh passes.
    const step = /\n {6}- name: Only plain files in the studio's paths\n {8}shell: bash\n {8}run: (.+)\n/.exec(job);
    expect(step, 'the step runs in bash with pipefail').not.toBeNull();
    const dir = repository();
    git(dir, 'rm', '-q', 'scripts/studio-check-paths.sh');
    git(dir, 'commit', '-q', '-m', 'an older branch, from before the check');
    pullRequest(dir, (repo) => fs.symlinkSync('../../.github/workflows/weekly.yml', path.join(repo, 'content', 'storyboards', 'evil.json')));
    const run = (...shell: string[]) => spawnSync('bash', [...shell, '-c', step![1]!], {cwd: dir, encoding: 'utf8', env: gitEnvironment(home)});
    const asGithubRunsIt = run('--noprofile', '--norc', '-eo', 'pipefail');
    expect(asGithubRunsIt.stderr).toMatch(/does not exist in 'HEAD\^1'/);
    expect(asGithubRunsIt.status).not.toBe(0);
    // The same line without pipefail, as the step ran before: green, with nothing checked.
    expect(run('-e').status).toBe(0);
  });

  it('needs no secret and no permission beyond reading the repository', () => {
    expect(workflow).not.toMatch(/secrets\./);
    expect(job).not.toMatch(/permissions:/);
    expect(workflow).toMatch(/\npermissions:\n {2}contents: read\n\n/);
    expect(workflow).not.toMatch(/pull_request_target/);
  });
});
