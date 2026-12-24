/**
 * The credential check every studio agent runs at the start of every run (the shared rules of
 * studio/agents/<agent>/AGENTS.md, and studio/skills/studio-pipeline). It must work in whatever shell the
 * agent's commands run in (zsh on a Mac, dash as sh on Linux, bash), find pipeline credentials and
 * model keys other than the agent's own anywhere the agent's user can read them, not only in the
 * workspace, report any other account's home folder it can open, and never print a value.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {agentSlugs, codeBlocks, read, ROOT} from './support';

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

/**
 * Root reads and enters every folder whatever its mode. Without these two capabilities a folder's mode holds for it as
 * for any account, so a test of what the check can reach behind a mode runs as root through this.
 */
const DROP_DAC = ['setpriv', '--bounding-set', '-dac_override,-dac_read_search', '--inh-caps', '-dac_override,-dac_read_search'];
const asRoot = process.getuid?.() === 0;
const canDropDac = !asRoot || spawnSync('sh', ['-c', 'command -v setpriv']).status === 0;

/**
 * Runs the skill's check in a fresh workspace (a copy of the scripts it needs) with a fresh home. `otherHomeMode` is
 * the mode of the owner's home folder while the check runs; the folders are the test's own, so its owner bits decide.
 */
function runCheck(shell: string, setup: {env?: Record<string, string>; workspace?: Record<string, string>; home?: Record<string, string>; otherHome?: Record<string, string>; otherHomeMode?: number} = {}) {
  const workspace = tempDir('workspace');
  const homes = tempDir('homes');
  const home = path.join(homes, 'studio');
  fs.mkdirSync(home);
  for (const [file, text] of Object.entries(setup.otherHome ?? {})) put(path.join(homes, 'owner', file), text);
  const script = path.join(ROOT, 'scripts', 'studio-check-credentials.sh');
  if (fs.existsSync(script)) put(path.join(workspace, 'scripts', 'studio-check-credentials.sh'), fs.readFileSync(script, 'utf8'));
  for (const [file, text] of Object.entries(setup.workspace ?? {})) put(path.join(workspace, file), text);
  for (const [file, text] of Object.entries(setup.home ?? {})) put(path.join(home, file), text);
  const owner = path.join(homes, 'owner');
  const command = [shell, '-c', skillCheck()];
  const argv = setup.otherHomeMode !== undefined && asRoot ? [...DROP_DAC, ...command] : command;
  if (setup.otherHomeMode !== undefined) fs.chmodSync(owner, setup.otherHomeMode);
  try {
    const result = spawnSync(argv[0]!, argv.slice(1), {
      cwd: workspace,
      env: {PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, STUDIO_HOMES_ROOT: homes, ...setup.env},
      encoding: 'utf8',
    });
    return {status: result.status, stdout: result.stdout, stderr: result.stderr};
  } finally {
    // Listed again, so that the folder can be deleted.
    if (setup.otherHomeMode !== undefined) fs.chmodSync(owner, 0o755);
  }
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

  it('names a model key in a .env file, which is not the agent\'s own, but not the agent\'s own key in its environment', () => {
    const owners = runCheck(shell, {otherHome: {'work/shorts/.env': `ANTHROPIC_API_KEY=${SECRET}\nANTHROPIC_FOUNDRY_API_KEY="${SECRET}"\n`}});
    expect(owners.stdout).toMatch(/owner\/work\/shorts\/\.env: ANTHROPIC_API_KEY ANTHROPIC_FOUNDRY_API_KEY \(a model key that is not the studio's own/);
    const checkout = runCheck(shell, {workspace: {'.env': `CLAUDE_CODE_OAUTH_TOKEN=${SECRET}\n`}});
    expect(checkout.stdout).toMatch(/\.env: CLAUDE_CODE_OAUTH_TOKEN \(a model key/);
    const direnv = runCheck(shell, {home: {'projects/other/.envrc': `export ANTHROPIC_AUTH_TOKEN=${SECRET}\n`}});
    expect(direnv.stdout).toMatch(/~\/projects\/other\/\.envrc: ANTHROPIC_AUTH_TOKEN/);
    for (const result of [owners, checkout, direnv]) {
      expect(result.stdout + result.stderr).not.toContain(SECRET);
      expect(result.status).not.toBe(0);
    }
    const own = runCheck(shell, {env: {ANTHROPIC_API_KEY: SECRET}});
    expect(own.stdout).not.toMatch(/FOUND/);
    expect(own.status).toBe(0);
  });

  it("names credentials exported by a shell profile: the pipeline's in its own, model keys too in another account's", () => {
    const ownProfile = runCheck(shell, {home: {'.zshrc': `export ELEVENLABS_API_KEY=${SECRET}\nexport ANTHROPIC_API_KEY=${SECRET}\n`}});
    expect(ownProfile.stdout).toMatch(/~\/\.zshrc: ELEVENLABS_API_KEY\n/);
    expect(ownProfile.stdout).not.toMatch(/ANTHROPIC_API_KEY/);
    expect(ownProfile.status).not.toBe(0);
    // The agent's own model key in its own profile is like the one in its environment.
    const ownKey = runCheck(shell, {home: {'.bashrc': `export ANTHROPIC_API_KEY=${SECRET}\n`}});
    expect(ownKey.stdout).not.toMatch(/FOUND/);
    expect(ownKey.status).toBe(0);
    const theirs = runCheck(shell, {otherHome: {'.bash_profile': `export YT_REFRESH_TOKEN_EN="${SECRET}"\ndeclare -x ANTHROPIC_API_KEY=${SECRET}\n`, '.config/fish/config.fish': `set -gx ONEDRIVE_REFRESH_TOKEN ${SECRET}\n`}});
    expect(theirs.stdout).toMatch(/owner\/\.bash_profile: YT_REFRESH_TOKEN_EN\n/);
    expect(theirs.stdout).toMatch(/owner\/\.bash_profile: ANTHROPIC_API_KEY \(a model key/);
    expect(theirs.stdout).toMatch(/owner\/\.config\/fish\/config\.fish: ONEDRIVE_REFRESH_TOKEN/);
    for (const result of [ownProfile, ownKey, theirs]) expect(result.stdout + result.stderr).not.toContain(SECRET);
    expect(theirs.status).not.toBe(0);
  });

  it("names another account's home folder that it can open, even with nothing in it", () => {
    const result = runCheck(shell, {otherHome: {'notes.txt': 'nothing secret\n'}});
    expect(result.stdout).toMatch(/FOUND .*homes[^\n]*\/owner: another account's home folder, which this account can open/);
    expect(result.stdout).not.toMatch(/FOUND [^\n]*\/studio: another account/);
    expect(result.status).not.toBe(0);
  });

  it.skipIf(!canDropDac)("names another account's home folder that it can enter though not list, where a .env at a path it can guess is readable", () => {
    // chmod 711 or 751 on the owner's home leaves every other account this: no listing, but entry. The test owns the
    // folder, so it takes its own read bit away (0o311) to be in that place.
    const result = runCheck(shell, {otherHome: {'Youtubeshorts_Automation/.env': `ELEVENLABS_API_KEY=${SECRET}\n`}, otherHomeMode: 0o311});
    expect(result.stderr).toBe('');
    expect(result.stdout).toMatch(/FOUND .*homes[^\n]*\/owner: another account's home folder, which this account can enter though not list, so it reads any file there whose path it can guess/);
    expect(result.stdout).not.toMatch(/^clean/m);
    expect(result.stdout + result.stderr).not.toContain(SECRET);
    expect(result.status).not.toBe(0);
    // A home closed with chmod 700 is out of reach, and the check is clean.
    expect(runCheck(shell, {otherHome: {'Youtubeshorts_Automation/.env': `ELEVENLABS_API_KEY=${SECRET}\n`}, otherHomeMode: 0o000})).toMatchObject({status: 0, stdout: expect.stringMatching(/^clean: [^\n]*no other account's home folder this account can open or enter\n$/)});
  });

  it("says that Paperclip's secrets key is within reach, as a note", () => {
    const result = runCheck(shell, {home: {'.paperclip/instances/default/secrets/master.key': SECRET}});
    expect(result.stdout).toMatch(/NOTE .*master\.key/);
    expect(result.stdout).not.toMatch(/FOUND/);
    expect(result.stdout + result.stderr).not.toContain(SECRET);
    expect(result.status).toBe(0);
  });
});

describe('every studio agent', () => {
  it('runs the same check at the start of every run, from the rules all of them share', () => {
    const command = skillCheck().trim();
    for (const slug of agentSlugs()) {
      const text = read(`studio/agents/${slug}/AGENTS.md`);
      const rules = text.slice(text.indexOf('## Rules every studio agent follows'));
      expect(rules, slug).toContain(`At the start of every run, from the root of the checkout, run \`${command}\``);
    }
  });
});
