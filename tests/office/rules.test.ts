/** What the office account may do: its permission rules, what its code can reach, and that the files stay public-safe. */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {ROOT} from '../../src/pipeline/paths';

type Settings = {env?: Record<string, string>; permissions: {defaultMode: string; disableBypassPermissionsMode: string; disableAutoMode: string; allow: string[]; ask: string[]; deny: string[]}};
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');
const settings = JSON.parse(read('office/templates/claude-settings.office.json')) as Settings;

/** Claude Code's matching of a shell rule, near enough: `*` is any text, the rest is literal. */
const matches = (rule: string, command: string): boolean => {
  const found = /^Bash\((.*)\)$/.exec(rule);
  if (!found) return false;
  return new RegExp(`^${found[1]!.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's').test(command);
};

/** Deny beats ask, ask beats allow; a command no rule matches prompts. */
const decide = (command: string): 'deny' | 'ask' | 'allow' | 'prompt' => {
  for (const kind of ['deny', 'ask', 'allow'] as const) if (settings.permissions[kind].some((rule) => matches(rule, command))) return kind;
  return 'prompt';
};

/** Claude Code's matching of a file rule, near enough: `**` is any path, `*` any name, the rest is literal. */
const matchesFile = (rule: string, file: string): boolean => {
  const found = /^Edit\((.*)\)$/.exec(rule);
  if (!found) return false;
  const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = found[1]!
    .split('**')
    .map((part) => part.split('*').map(literal).join('[^/]*'))
    .join('.*');
  return new RegExp(`^${pattern}$`).test(file);
};

/** What writing a file with the Edit or Write tool comes to, by the same order of the rules. */
const decideEdit = (file: string): 'deny' | 'ask' | 'allow' | 'prompt' => {
  for (const kind of ['deny', 'ask', 'allow'] as const) if (settings.permissions[kind].some((rule) => matchesFile(rule, file))) return kind;
  return 'prompt';
};

describe('the office account', () => {
  it('keeps prompts on and cannot be switched out of them', () => {
    expect(settings.permissions).toMatchObject({defaultMode: 'default', disableBypassPermissionsMode: 'disable', disableAutoMode: 'disable'});
  });

  it('denies publishing, the week, pushing, cleaning and the owner-only office commands', () => {
    for (const command of [
      'npm run yts -- publish',
      'npm run yts -- upload out/x.mp4',
      'npm run yts -- daily',
      'npm run daily',
      'npm run yts -- week produce',
      'npm run yts -- week approve 1',
      'npm run yts -- week skip 1',
      'npm run yts -- own what-is-mcp -l en --video x',
      'node --import tsx src/cli.ts publish',
      'git push origin office',
      'git -C /x push',
      'git clean -fdx',
      'npm run office -- record --day 2',
      'npm --prefix ~/Akhilreddydanda/channel run office -- record --day 2',
      'node --import tsx scripts/office.ts record --day 2',
      'npm run office -- recorder computer',
      'npm run office -- seed',
      'npm run office -- ledger --day 2 --write',
    ]) expect(decide(command), command).toBe('deny');
  });

  it('cannot start a cloud task or another Claude, which could spend, and runs commands in Git Bash, which its rules cover', () => {
    expect(settings.permissions.deny).toContain('RemoteTrigger');
    expect(decide('claude -p "/schedule"')).toBe('deny');
    expect(settings.env).toEqual({CLAUDE_CODE_USE_POWERSHELL_TOOL: '0'});
    const desk = JSON.parse(read('office/templates/publish-desk/settings.json')) as Settings;
    expect(desk.permissions.deny).toEqual(expect.arrayContaining(['RemoteTrigger', 'Bash', 'PowerShell']));
  });

  it('lets an agent write mail and memory only where an agent of the office does, never as the owner or the app', () => {
    // The app takes the name of the folder an outbox is in for the sender, whether or not it is an agent's. Mail from
    // "human" or "scheduler" is an order of the owner to the boss, so no agent may write there, or make a new sender.
    const hive = '~/Akhilreddydanda/office/hive';
    const agents = Object.keys((JSON.parse(read('office/templates/registry.json').replaceAll('"__NOW_MS__"', '0')) as {agents: Record<string, unknown>}).agents);
    expect(agents).toHaveLength(7);
    for (const id of agents) {
      expect(decideEdit(`${hive}/agents/${id}/outbox/reply.json`), id).toBe('allow');
      expect(decideEdit(`${hive}/agents/${id}/memory.md`), id).toBe('allow');
      expect(decideEdit(`${hive}/agents/${id}/handoff.md`), id).toBe('allow');
    }
    for (const sender of ['human', 'scheduler', 'system', 'heartbeat', 'temps', 'slack', 'webhook', 'mission']) {
      expect(decideEdit(`${hive}/agents/${sender}/outbox/order.json`), sender).toBe('deny');
      expect(decideEdit(`${hive}/agents/${sender}/memory.md`), sender).toBe('deny');
    }
    // A folder nobody has yet is no sender without the owner's OK in that agent's window.
    expect(decideEdit(`${hive}/agents/owner/outbox/order.json`)).toBe('prompt');
    expect(decideEdit(`${hive}/agents/worker-1/outbox/order.json`)).toBe('prompt');
    // No rule lets a file tool into every agent's folder at once.
    const wide = settings.permissions.allow.filter((rule) => /^Edit\(.*\/hive\/agents\/[^/)]*\*/.test(rule));
    expect(wide).toEqual([]);
    // The app's own files, the office's settings and the list of the rules the seed wrote stay out of reach.
    for (const file of [`${hive}/registry.json`, '~/Akhilreddydanda/office/roster.json', '~/.claude/settings.json', '~/.claude/akhilreddydanda-office-rules.json', '~/Akhilreddydanda/channel/content/recorder.json']) {
      expect(decideEdit(file), file).toBe('deny');
    }
    expect(decideEdit(`${hive}/tasks.json`)).toBe('allow');
  });

  it('can have what its Claude sign-in reaches locked by a file only administrators change', () => {
    // The stronger rules setup offers (Setup-Owner.ps1 -InstallOfficeLocks). They bind every account of the PC, so they
    // hold nothing the office's own settings do not hold already, and nothing that lets an agent do more.
    const office = settings as unknown as Record<string, unknown>;
    const locks = JSON.parse(read('office/templates/managed-settings.locks.json')) as Record<string, unknown> & {permissions: {deny: string[]; allow?: unknown; ask?: unknown}};
    expect(Object.keys(locks).sort()).toEqual(['disableAutoMode', 'disableClaudeAiConnectors', 'isolatePeerMachines', 'permissions']);
    expect(locks).toMatchObject({disableClaudeAiConnectors: true, disableAutoMode: 'disable', isolatePeerMachines: true});
    expect(office).toMatchObject({disableClaudeAiConnectors: true, isolatePeerMachines: true});
    expect(settings.permissions.disableAutoMode).toBe('disable');
    expect(Object.keys(locks.permissions)).toEqual(['deny']);
    expect(locks.permissions.deny).toEqual(['RemoteTrigger', 'Bash(claude *)', 'PowerShell(claude *)']);
    for (const rule of locks.permissions.deny) expect(settings.permissions.deny, rule).toContain(rule);
    // The first rule, no bypass mode, is the file they go beside.
    expect(JSON.parse(read('office/templates/managed-settings.json'))).toEqual({permissions: {disableBypassPermissionsMode: 'disable'}});
  });

  it('asks before recording, the balance, deleting or downloading', () => {
    expect(decide('npm run yts -- produce what-is-mcp --format short3 -l en')).toBe('prompt');
    expect(decide('npm run yts -- produce what-is-mcp --format short3 --cached -l en')).toBe('prompt');
    expect(decide('npm run yts -- credits')).toBe('prompt');
    expect(decide('curl https://example.com')).toBe('ask');
    expect(decide('rm -rf out')).toBe('ask');
  });

  it('lets the free daily work run without asking', () => {
    for (const command of [
      'npm run office -- next',
      'npm --prefix ~/Akhilreddydanda/channel run office -- sync',
      'npm --prefix ~/Akhilreddydanda/channel run office -- next',
      'npm run office -- handoff --day 2',
      'npm run office -- guard --day 2',
      'npm run yts -- validate --format short3 mcp-json-rpc',
      'npm run yts -- stills mcp-json-rpc --format short3 -l te --sheet',
      'npm run yts -- produce mcp-json-rpc --format short3 --silent -l en',
      'npm run yts -- lesson mcp-on-the-wire --silent -l en -f 60,900',
      'npx vitest run tests/board tests/pipeline/lessons-plan.test.ts --maxWorkers=2',
    ]) expect(decide(command), command).toBe('allow');
  });
});

/** Every file the office's commands load, following their imports (type imports load nothing). */
function loaded(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/^import type [^;]+;$/gm, '');
    for (const [, target] of source.matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) {
      const resolved = path.posix.join(path.posix.dirname(file), target!);
      const found = [`${resolved}.ts`, `${resolved}.tsx`, path.posix.join(resolved, 'index.ts')].find((candidate) => fs.existsSync(path.join(ROOT, candidate)));
      if (found) queue.push(found);
    }
  }
  return seen;
}

describe('the office code', () => {
  const sources = fs.readdirSync(path.join(ROOT, 'src', 'office')).map((name) => `src/office/${name}`);

  it('cannot record or publish by itself: it loads neither the voice client nor the uploader', () => {
    const all = loaded([...sources, 'scripts/office.ts']);
    expect(all.has('src/office/record.ts')).toBe(true);
    for (const file of ['src/tts/elevenlabs.ts', 'src/tts/narrate.ts', 'src/pipeline/produce.ts', 'src/youtube/upload.ts', 'src/youtube/publish.ts']) expect([...all], file).not.toContain(file);
  });

  it('holds no personal paths or addresses', () => {
    const files = ['scripts/office.ts', ...sources, ...(fs.readdirSync(path.join(ROOT, 'office'), {recursive: true}) as string[]).map((name) => `office/${name.replace(/\\/g, '/')}`)];
    for (const file of files) {
      if (fs.statSync(path.join(ROOT, file)).isDirectory()) continue;
      const text = read(file);
      expect(text, file).not.toMatch(/[A-Za-z]:[\\/]Users[\\/](?!Public\b)\w/);
      expect(text, file).not.toMatch(/\/(?:home|Users)\/(?!Public\b|you\b)[a-z]\w*\//);
      expect(text.replace(/\b(office|test)@localhost\b/g, ''), file).not.toMatch(/[\w.+-]+@[\w-]+\.\w{2,}/);
    }
  });
});
