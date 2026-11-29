/**
 * The credential check every studio agent runs first (studio/skills/studio-pipeline). It must
 * work in whatever shell the agent's commands run in (zsh on a Mac, dash as sh on Linux, bash),
 * find pipeline credentials anywhere the agent's user can read them, not only in the workspace,
 * and never print a value.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {codeBlocks, read, ROOT} from './support';

const SECRET = 'do-not-print-1f2e3d';

const shells = ['sh', 'bash', 'zsh'].filter((shell) => spawnSync('sh', ['-c', `command -v ${shell}`]).status === 0);

/** The command the skill tells every agent to run, as written there. */
function skillCheck(): string {
  const text = read('studio/skills/studio-pipeline/SKILL.md');
  const block = [...codeBlocks(text, 'sh'), ...codeBlocks(text, 'bash')].find((code) => /studio-check-credentials|ELEVENLABS_API_KEY/.test(code));
  if (!block) throw new Error('studio-pipeline/SKILL.md has no credential check block');
  return block;
}

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, {recursive: true, force: true});
});

function tempDir(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `studio-${name}-`));
  made.push(dir);
  return dir;
}

function put(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, text);
}

/** Runs the skill's check in a fresh workspace (a copy of the scripts it needs) with a fresh home. */
function runCheck(shell: string, setup: {env?: Record<string, string>; workspace?: Record<string, string>; home?: Record<string, string>; otherHome?: Record<string, string>} = {}) {
  const workspace = tempDir('workspace');
  const homes = tempDir('homes');
  const home = path.join(homes, 'studio');
  fs.mkdirSync(home);
  for (const [file, text] of Object.entries(setup.otherHome ?? {})) put(path.join(homes, 'owner', file), text);
  const script = path.join(ROOT, 'scripts', 'studio-check-credentials.sh');
  if (fs.existsSync(script)) put(path.join(workspace, 'scripts', 'studio-check-credentials.sh'), fs.readFileSync(script, 'utf8'));
  for (const [file, text] of Object.entries(setup.workspace ?? {})) put(path.join(workspace, file), text);
  for (const [file, text] of Object.entries(setup.home ?? {})) put(path.join(home, file), text);
  const result = spawnSync(shell, ['-c', skillCheck()], {
    cwd: workspace,
    env: {PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, STUDIO_HOMES_ROOT: homes, ...setup.env},
    encoding: 'utf8',
  });
  return {status: result.status, stdout: result.stdout, stderr: result.stderr};
}

describe.each(shells)('the credential check in %s', (shell) => {
  it('passes a clean machine', () => {
    const result = runCheck(shell);
    expect(result.stderr).toBe('');
    expect(result.stdout).not.toMatch(/FOUND/);
    expect(result.status).toBe(0);
  });

  it('names a pipeline credential in the environment without printing it', () => {
    const result = runCheck(shell, {env: {ELEVENLABS_API_KEY: SECRET}});
    expect(result.stderr).toBe('');
    expect(result.stdout).toMatch(/ELEVENLABS_API_KEY/);
    expect(result.stdout + result.stderr).not.toContain(SECRET);
    expect(result.status).not.toBe(0);
  });

  it('names a filled .env in the workspace', () => {
    const result = runCheck(shell, {workspace: {'.env': `# local\nYT_REFRESH_TOKEN_EN=${SECRET}\nELEVENLABS_API_KEY=\n`}});
    expect(result.stdout).toMatch(/YT_REFRESH_TOKEN_EN/);
    expect(result.stdout).not.toMatch(/ELEVENLABS_API_KEY/);
    expect(result.stdout + result.stderr).not.toContain(SECRET);
    expect(result.status).not.toBe(0);
  });

  it("finds the owner's working copy .env elsewhere in the home folder", () => {
    const result = runCheck(shell, {home: {'projects/shorts/.env': `ELEVENLABS_API_KEY=${SECRET}\nexport ONEDRIVE_REFRESH_TOKEN="${SECRET}"\n`}});
    expect(result.stdout).toMatch(/~\/projects\/shorts\/\.env/);
    expect(result.stdout).toMatch(/ELEVENLABS_API_KEY/);
    expect(result.stdout).toMatch(/ONEDRIVE_REFRESH_TOKEN/);
    expect(result.stdout + result.stderr).not.toContain(SECRET);
    expect(result.status).not.toBe(0);
  });

  it("finds a .env it can read in the owner's own home folder", () => {
    const result = runCheck(shell, {otherHome: {'work/shorts/.env': `YT_CLIENT_SECRET=${SECRET}\n`}});
    expect(result.stdout).toMatch(/owner\/work\/shorts\/\.env: YT_CLIENT_SECRET/);
    expect(result.stdout + result.stderr).not.toContain(SECRET);
    expect(result.status).not.toBe(0);
  });

  it('ignores an example file with empty values', () => {
    const result = runCheck(shell, {workspace: {'.env.example': 'ELEVENLABS_API_KEY=\nYT_CLIENT_SECRET=\n'}});
    expect(result.stdout).not.toMatch(/FOUND/);
    expect(result.status).toBe(0);
  });

  it('finds a GitHub login, stored git passwords and a Paperclip board login', () => {
    const result = runCheck(shell, {
      home: {
        '.config/gh/hosts.yml': `github.com:\n    oauth_token: ${SECRET}\n    user: someone\n`,
        '.git-credentials': `https://someone:${SECRET}@github.com\n`,
        '.paperclip/auth.json': JSON.stringify({version: 1, credentials: {'http://localhost:3100': {token: SECRET}}}),
      },
    });
    expect(result.stdout).toMatch(/hosts\.yml/);
    expect(result.stdout).toMatch(/\.git-credentials/);
    expect(result.stdout).toMatch(/auth\.json/);
    expect(result.stdout + result.stderr).not.toContain(SECRET);
    expect(result.status).not.toBe(0);
  });

  it("says that Paperclip's secrets key is within reach, as a note", () => {
    const result = runCheck(shell, {home: {'.paperclip/instances/default/secrets/master.key': SECRET}});
    expect(result.stdout).toMatch(/NOTE .*master\.key/);
    expect(result.stdout).not.toMatch(/FOUND/);
    expect(result.stdout + result.stderr).not.toContain(SECRET);
    expect(result.status).toBe(0);
  });
});
