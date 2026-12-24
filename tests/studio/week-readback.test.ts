/**
 * The CEO's read-back of the week's branch (studio/skills/weekly-planning, section 7), which the Producer's readiness
 * check relies on. GitHub's compare list names only the files the week changes, so a storyboard that passed the Judge
 * unchanged is not in it; the read-back finds every topic's storyboard with the contents API instead, against the
 * checkout's own file, and reads everything at one commit, the one the owner is then asked to merge.
 * Run here with a stand-in `gh` that answers as GitHub would; nothing reaches GitHub.
 */
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {codeBlocks, read} from './support';

/** The block of the skill that reads the week's branch back, as written there. */
function readBack(): string {
  const blocks = codeBlocks(read('studio/skills/weekly-planning/SKILL.md'), 'bash').filter((block) => block.includes('HEAD_SHA='));
  expect(blocks).toHaveLength(1);
  return blocks[0]!;
}

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, {recursive: true, force: true});
});

const HEAD = 'c0ffee0000000000000000000000000000000001';

/**
 * The fork "studio-org/fork" with studio/2026-W50 at HEAD. The week changed one storyboard and added overrides.json;
 * the files on the branch at HEAD are those under $BRANCH_FILES. Every call is logged with the token it was given.
 */
const FAKE_GH = String.raw`#!/bin/sh
echo "$GH_TOKEN $*" >> "$GH_LOG"
case "$*" in
  *"repos/studio-org/fork/branches/studio/2026-W50 --jq .commit.sha"*) echo "$HEAD_SHA_ON_GITHUB"; exit 0 ;;
  *"repos/studio-org/fork/compare/main...$HEAD_SHA_ON_GITHUB"*) printf 'added content/weeks/overrides.json\nmodified content/storyboards/mcp-json-rpc.json\n'; exit 0 ;;
  *"repos/studio-org/fork/contents/"*"?ref=$HEAD_SHA_ON_GITHUB"*)
    file="$(printf '%s' "$*" | sed -E 's#.*repos/studio-org/fork/contents/([^?]*)\?ref=.*#\1#')"
    if [ ! -f "$BRANCH_FILES/$file" ]; then echo 'gh: Not Found (HTTP 404)' >&2; exit 1; fi
    case "$*" in
      *"--jq .sha"*) git hash-object "$BRANCH_FILES/$file" ;;
      *) cat "$BRANCH_FILES/$file" ;;
    esac
    exit 0 ;;
  *"repos/studio-org/fork --jq .default_branch"*) echo main; exit 0 ;;
esac
echo "gh: unexpected call: $*" >&2
exit 2
`;

function put(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, text);
}

function run(setup: {branch: Record<string, string>; checkout: Record<string, string>; topics: string}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-readback-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.writeFileSync(path.join(dir, 'bin', 'gh'), FAKE_GH, {mode: 0o755});
  for (const [file, text] of Object.entries(setup.branch)) put(path.join(dir, 'branch', file), text);
  for (const [file, text] of Object.entries(setup.checkout)) put(path.join(dir, 'checkout', file), text);
  fs.mkdirSync(path.join(dir, 'checkout'), {recursive: true});
  const log = path.join(dir, 'gh.log');
  fs.writeFileSync(log, '');
  const script = readBack().replace(/^TOPICS=.*$/m, `TOPICS="${setup.topics}"`);
  const result = spawnSync('bash', ['-c', script], {
    cwd: path.join(dir, 'checkout'),
    encoding: 'utf8',
    env: {
      PATH: `${path.join(dir, 'bin')}:${process.env.PATH ?? '/usr/bin:/bin'}`,
      GH_TOKEN: 'studio-read',
      GH_REPO: 'owner/repo',
      GH_FORK_TOKEN: 'studio-fork',
      GH_FORK_REPO: 'studio-org/fork',
      GH_LOG: log,
      HEAD_SHA_ON_GITHUB: HEAD,
      BRANCH_FILES: path.join(dir, 'branch'),
    },
  });
  return {status: result.status, out: result.stdout, err: result.stderr, calls: fs.readFileSync(log, 'utf8').trim().split('\n')};
}

const blob = (text: string): string => execFileSync('git', ['hash-object', '--stdin'], {input: text, encoding: 'utf8'}).trim();

describe("the CEO's read-back of the week's branch", () => {
  const unchanged = '{\n  "topicId": "mcp-tool-call-flow"\n}\n';
  const changed = '{\n  "topicId": "mcp-json-rpc",\n  "persona": {"en": "roast"}\n}\n';

  it('finds the storyboard of a topic the week did not change, which the compare list leaves out', () => {
    const result = run({
      branch: {'content/storyboards/mcp-tool-call-flow.json': unchanged, 'content/storyboards/mcp-json-rpc.json': changed, 'content/weeks/overrides.json': '{"2026-W50": ["mcp-json-rpc"]}\n'},
      checkout: {'content/storyboards/mcp-tool-call-flow.json': unchanged, 'content/storyboards/mcp-json-rpc.json': changed},
      topics: 'mcp-tool-call-flow mcp-json-rpc',
    });
    expect(result.status, result.err).toBe(0);
    expect(result.out).toContain(`head ${HEAD}`);
    // The compare list names only what the week changed...
    expect(result.out).toContain('modified content/storyboards/mcp-json-rpc.json');
    expect(result.out).not.toMatch(/^\w+ content\/storyboards\/mcp-tool-call-flow\.json$/m);
    // ...and the storyboard lines show both topics on the branch, as the checkout has them.
    expect(result.out).toContain(`storyboard mcp-tool-call-flow branch=${blob(unchanged)} checkout=${blob(unchanged)}`);
    expect(result.out).toContain(`storyboard mcp-json-rpc branch=${blob(changed)} checkout=${blob(changed)}`);
    expect(result.out).toContain('{"2026-W50": ["mcp-json-rpc"]}');
  });

  it('shows a storyboard missing from the branch, or another version than the checkout holds', () => {
    const result = run({
      branch: {'content/storyboards/mcp-json-rpc.json': changed},
      checkout: {'content/storyboards/mcp-json-rpc.json': `${changed}\n`, 'content/storyboards/mcp-transports.json': unchanged},
      topics: 'mcp-json-rpc mcp-transports',
    });
    expect(result.out).toContain(`storyboard mcp-json-rpc branch=${blob(changed)} checkout=${blob(`${changed}\n`)}`);
    expect(result.out).toContain(`storyboard mcp-transports branch=none checkout=${blob(unchanged)}`);
  });

  it('reads everything at the head commit, with the fork token, from the fork only', () => {
    const result = run({branch: {'content/storyboards/mcp-json-rpc.json': changed, 'content/weeks/overrides.json': '{}\n'}, checkout: {'content/storyboards/mcp-json-rpc.json': changed}, topics: 'mcp-json-rpc'});
    expect(result.status, result.err).toBe(0);
    for (const call of result.calls) {
      expect(call).toMatch(/^studio-fork api "?repos\/studio-org\/fork/);
      if (call.includes('/contents/')) expect(call).toContain(`?ref=${HEAD}`);
      if (call.includes('/compare/')) expect(call).toContain(`...${HEAD}`);
    }
  });
});
