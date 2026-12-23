import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {loadOfficeSettings} from '../../src/office/project';
import {briefName, fill, mergeClaudeSettings, rulePath, seedOffice, seededRulesFile, type SeedOptions} from '../../src/office/seed';
import {ROOT} from '../../src/pipeline/paths';

let base: string;
let options: SeedOptions;
const read = (file: string): string => fs.readFileSync(file, 'utf8');
const json = <T>(file: string): T => JSON.parse(read(file)) as T;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'office-seed-'));
  options = {
    officeDir: path.join(base, 'office'),
    channelDir: path.join(base, 'channel'),
    appConfig: path.join(base, 'appdata', 'munder-difflin', 'config.json'),
    claudeSettings: path.join(base, 'claude', 'settings.json'),
    publicDir: path.join(base, 'public'),
    now: new Date('2026-12-23T12:00:00Z'),
    log: () => {},
  };
});
afterEach(() => fs.rmSync(base, {recursive: true, force: true}));

type Card = {id: string; goal: string; command: string; ptyId: string; character: string; accent: string; cwd: string};
type Agent = {id: string; name: string; character?: string; cwd: string; sleeping?: boolean; isGod?: boolean; sessionId?: string};

describe('seeding the office', () => {
  it('writes the app files with the team asleep, prompts on and nothing left to fill', () => {
    const {written} = seedOffice(options);
    const office = (file: string) => path.join(options.officeDir, file);

    const config = json<{autoMode: boolean; orchestratorMaySpawn: boolean; godCommand: string; harnessHome: string; missions: Array<{lastFiredAt: number; to: string; weekly: {minute: number}}>; mcpDefaults: Record<string, {enabled: boolean}>}>(options.appConfig);
    expect(config.autoMode).toBe(false);
    expect(config.orchestratorMaySpawn).toBe(false);
    expect(config.godCommand).toContain('--permission-mode default');
    expect(config.harnessHome).toBe(options.officeDir.replace(/\\/g, '/'));
    expect(config.missions.map((mission) => mission.weekly.minute)).toEqual([547, 787, 1147]);
    expect(config.missions.every((mission) => mission.lastFiredAt === options.now.getTime() && mission.to === 'god')).toBe(true);
    expect(Object.values(config.mcpDefaults).every((server) => !server.enabled)).toBe(true);

    const roster = json<{agents: Card[]}>(office('roster.json')).agents;
    expect(roster.map((card) => card.id)).toEqual(['story', 'telugu', 'facts', 'visual', 'producer', 'captions']);
    for (const card of roster) {
      expect(card.ptyId).toBe(`pty-${card.id}`);
      expect(card.command).toContain('--permission-mode default');
      expect(card.goal).toContain('# ');
      expect(card.id.startsWith('worker-')).toBe(false);
    }

    const registry = json<{godId: string; agents: Record<string, Agent>}>(office('hive/registry.json'));
    expect(registry.godId).toBe('god');
    expect(Object.keys(registry.agents).sort()).toEqual(['captions', 'facts', 'god', 'producer', 'story', 'telugu', 'visual']);
    expect(roster.every((card) => registry.agents[card.id]!.sleeping === true)).toBe(true);

    expect(read(office('hive/agents/god/memory.md'))).toContain('## \u{1F4CF} Rules (never moved)');
    expect(read(office('hive/agents/god/memory.md'))).toContain('office/agents/drpunch.md');
    expect(json<{ticket: {prefix: string}}>(office('hive/tasks.json')).ticket.prefix).toBe('DRP');

    for (const file of written) {
      expect(read(file), file).not.toMatch(/__[A-Z_]+__/);
      expect(read(file).charCodeAt(0), file).not.toBe(0xfeff);
    }
  });

  it('keeps what is there: settings are merged and backed up, and a second run writes nothing', () => {
    fs.mkdirSync(path.dirname(options.claudeSettings), {recursive: true});
    fs.writeFileSync(options.claudeSettings, JSON.stringify({theme: 'dark', env: {EDITOR: 'code'}, permissions: {allow: ['Bash(ls)']}}));
    fs.mkdirSync(path.dirname(options.appConfig), {recursive: true});
    fs.writeFileSync(options.appConfig, JSON.stringify({autoMode: true, theme: 'light', missions: [{id: 'open', label: 'mine', weekly: {minute: 600}}]}));
    seedOffice(options);
    const claude = json<{theme: string; env: Record<string, string>; permissions: {allow: string[]; deny: string[]; defaultMode: string}}>(options.claudeSettings);
    expect(claude.theme).toBe('dark');
    expect(claude.env).toEqual({EDITOR: 'code', CLAUDE_CODE_USE_POWERSHELL_TOOL: '0'});
    expect(claude.permissions.allow).toContain('Bash(ls)');
    expect(claude.permissions.defaultMode).toBe('default');
    expect(claude.permissions.deny).toContain('Bash(*yts*publish*)');
    const app = json<{autoMode: boolean; theme: string; missions: Array<{id: string; label: string}>}>(options.appConfig);
    expect(app.autoMode).toBe(false);
    expect(app.theme).toBe('light');
    expect(app.missions.map((mission) => `${mission.id}:${mission.label}`)).toEqual(['open:mine', 'check:Midday check', 'wrap:Wrap up']);
    expect(fs.readdirSync(path.dirname(options.appConfig)).some((name) => name.startsWith('config.json.bak-'))).toBe(true);

    fs.writeFileSync(path.join(options.officeDir, 'hive', 'board.md'), '# the team wrote this\n');
    const again = seedOffice({...options, now: new Date('2026-12-25T12:00:00Z')});
    expect(again.written).toEqual([]);
    expect(read(path.join(options.officeDir, 'hive', 'board.md'))).toBe('# the team wrote this\n');
  });

  it('gives a card the brief as the repository has it now, where the app holds the card, and leaves a removed agent removed', () => {
    seedOffice(options);
    const rosterFile = path.join(options.officeDir, 'roster.json');
    const registryFile = path.join(options.officeDir, 'hive', 'registry.json');
    const brief = (id: string): string => read(path.join(ROOT, 'office', 'agents', `${id}.md`)).trim();
    // As the app leaves the files after it ran: a sleeping worker's card is held as restorable, one the owner removed
    // as archived, and a card that is there still says the brief it was first given.
    const roster = json<{agents: Card[]; restorable: Card[]; archived: Card[]}>(rosterFile);
    const card = (id: string): Card => roster.agents.find((each) => each.id === id)!;
    roster.restorable = [{...card('telugu'), goal: 'the brief of last week'}];
    roster.archived = [card('facts')];
    roster.agents = roster.agents.filter((each) => each.id !== 'telugu' && each.id !== 'facts');
    card('story').goal = 'the brief of last week';
    card('visual').accent = 'lemon';
    fs.writeFileSync(rosterFile, JSON.stringify(roster));
    const registry = json<{agents: Record<string, Agent>}>(registryFile);
    delete registry.agents.facts;
    fs.writeFileSync(registryFile, JSON.stringify(registry));

    const lines: string[] = [];
    const again = seedOffice({...options, now: new Date('2026-12-25T12:00:00Z'), log: (line) => lines.push(line)});
    expect(again.written).toEqual([rosterFile]);
    const after = json<{agents: Card[]; restorable: Card[]; archived: Card[]}>(rosterFile);
    expect(after.agents.map((each) => each.id)).toEqual(['story', 'visual', 'producer', 'captions']);
    expect(after.agents.find((each) => each.id === 'story')!.goal).toBe(brief('story'));
    // What the owner changed on a card stays.
    expect(after.agents.find((each) => each.id === 'visual')!.accent).toBe('lemon');
    expect(after.restorable.map((each) => [each.id, each.goal])).toEqual([['telugu', brief('telugu')]]);
    expect(after.archived.map((each) => each.id)).toEqual(['facts']);
    expect(Object.keys(json<{agents: Record<string, Agent>}>(registryFile).agents)).not.toContain('facts');
    expect(lines.join('\n')).toContain('The brief of "story" changed');
    expect(lines.join('\n')).toContain('The brief of "telugu" changed');
    expect(lines.join('\n')).toContain('"facts" was removed from the office in the app: it is not added again.');
    expect(seedOffice({...options, now: new Date('2026-12-26T12:00:00Z')}).written).toEqual([]);
  });

  it('takes out a rule it wrote once the office no longer has it, and never a rule of the owner', () => {
    const rules = (): {allow: string[]; ask: string[]; deny: string[]} => json<{permissions: {allow: string[]; ask: string[]; deny: string[]}}>(options.claudeSettings).permissions;
    const listed = (): {about: string; allow: string[]; ask: string[]; deny: string[]} => json(seededRulesFile(options.claudeSettings));
    fs.mkdirSync(path.dirname(options.claudeSettings), {recursive: true});
    fs.writeFileSync(options.claudeSettings, JSON.stringify({permissions: {allow: ['Bash(ls)'], deny: ['Bash(sudo *)']}}));
    seedOffice(options);
    // The list is of the office's rules alone, as the template has them.
    const template = (JSON.parse(read(path.join(ROOT, 'office', 'templates', 'claude-settings.office.json')).replaceAll('__PUBLIC_RULE__', rulePath(options.publicDir)).replaceAll('__CHANNEL__', options.channelDir.replace(/\\/g, '/'))) as {permissions: {allow: string[]; ask: string[]; deny: string[]}}).permissions;
    expect(listed()).toMatchObject({allow: template.allow, ask: template.ask, deny: template.deny});
    expect(listed().allow).not.toContain('Bash(ls)');
    expect(rules().allow).toEqual(expect.arrayContaining(['Bash(ls)', ...template.allow]));

    // An office seeded from an earlier version of the rules: it wrote one for every agent's outbox at once.
    const old = 'Edit(~/DrPunch/office/hive/agents/*/outbox/**)';
    const settings = json<{permissions: {allow: string[]}}>(options.claudeSettings);
    settings.permissions.allow.push(old);
    fs.writeFileSync(options.claudeSettings, JSON.stringify(settings));
    fs.writeFileSync(seededRulesFile(options.claudeSettings), JSON.stringify({...listed(), allow: [...listed().allow, old]}));
    const lines: string[] = [];
    seedOffice({...options, now: new Date('2026-12-25T12:00:00Z'), log: (line) => lines.push(line)});
    expect(rules().allow).not.toContain(old);
    expect(rules().allow).toContain('Bash(ls)');
    expect(rules().deny).toContain('Bash(sudo *)');
    expect(listed().allow).not.toContain(old);
    expect(lines.join('\n')).toContain(`because the office's rules no longer have them: ${old}`);

    // Without the list, a rule that only looks like an old one of the office's is the owner's, and stays.
    expect(mergeClaudeSettings({permissions: {allow: [old]}}, {permissions: {allow: ['Bash(x)']}})).toMatchObject({permissions: {allow: [old, 'Bash(x)']}});
    expect(mergeClaudeSettings({permissions: {allow: [old, 'Bash(ls)']}}, {permissions: {allow: ['Bash(x)']}}, {allow: [old, 'Bash(x)']})).toMatchObject({permissions: {allow: ['Bash(ls)', 'Bash(x)']}});
  });

  it('writes nothing when a settings file cannot be read', () => {
    fs.mkdirSync(path.dirname(options.claudeSettings), {recursive: true});
    fs.writeFileSync(options.claudeSettings, '{"permissions": ');
    expect(() => seedOffice(options)).toThrow(/not valid JSON/);
    expect(fs.existsSync(options.appConfig)).toBe(false);
    expect(fs.existsSync(options.officeDir)).toBe(false);
  });

  it('writes Windows paths the way the app and the permission rules read them', () => {
    expect(rulePath('C:\\Users\\Public\\DrPunch')).toBe('//c/Users/Public/DrPunch');
    expect(rulePath('/srv/shared/')).toBe('//srv/shared');
    expect(() => rulePath('relative')).toThrow();
    expect(fill('{"a": "__OFFICE__", "b": "__NOW_MS__"}', {OFFICE: 'C:/x "y"', NOW_MS: '5'}, true)).toBe('{"a": "C:/x \\"y\\"", "b": 5}');
    expect(() => fill('__MISSING__', {}, false)).toThrow(/__MISSING__/);
  });
});

/**
 * The office's boss is Dr. Punch, the channel's own host, and not the app's Michael. The app has no card of his to
 * seed: at every start it builds one from his entry in hive/registry.json, and every screen names him from that card.
 */
describe('the boss', () => {
  const boss = loadOfficeSettings().boss;
  const registryFile = (): string => path.join(options.officeDir, 'hive', 'registry.json');
  const registry = (): {agents: Record<string, Agent>} => json(registryFile());
  const repo = (file: string): string => read(path.join(ROOT, file));

  it('is Dr. Punch where the app reads his name, with the face office.json gives him', () => {
    seedOffice(options);
    expect(boss.name).toBe('Dr. Punch');
    expect(registry().agents.god).toMatchObject({id: 'god', isGod: true, name: 'Dr. Punch', character: boss.character});
    // A card of ours for him would be thrown away: the app makes his at every start.
    expect(json<{agents: Card[]}>(path.join(options.officeDir, 'roster.json')).agents.some((card) => card.id === 'god')).toBe(false);
    expect(read(path.join(options.officeDir, 'hive', 'agents', 'god', 'memory.md'))).toContain('# Memory — Dr. Punch (god)');
  });

  it('is named again in an office that has run, and nothing else of it changes', () => {
    seedOffice(options);
    // As the app leaves the file after a start: in its own layout, the boss under the name it gives an orchestrator,
    // with no face, and with the session it resumes; a worker it woke.
    const ran = registry();
    ran.agents.god = {id: 'god', name: 'Michael', cwd: ran.agents.god!.cwd, isGod: true, sessionId: 'a-session'};
    ran.agents.story!.sleeping = false;
    fs.writeFileSync(registryFile(), JSON.stringify(ran, null, 2));

    const lines: string[] = [];
    const again = seedOffice({...options, now: new Date('2026-12-25T12:00:00Z'), log: (line) => lines.push(line)});
    expect(again.written).toEqual([registryFile()]);
    expect(registry().agents.god).toEqual({...ran.agents.god, name: 'Dr. Punch', character: boss.character});
    expect(registry().agents.story).toEqual(ran.agents.story);
    expect(Object.keys(registry().agents)).toEqual(Object.keys(ran.agents));
    expect(lines.join('\n')).toContain('The boss was "Michael" with the face null: now "Dr. Punch"');

    // The same values as the app lays them out are no change, so a start of the app does not make the next run write.
    fs.writeFileSync(registryFile(), JSON.stringify(registry(), null, 2));
    expect(seedOffice({...options, now: new Date('2026-12-26T12:00:00Z')}).written).toEqual([]);
  });

  it('has his name and face in one place, office.json, and his own brief', () => {
    const template = repo('office/templates/registry.json');
    expect(template).toContain('"name": "__BOSS_NAME__"');
    expect(template).toContain('"character": "__BOSS_CHARACTER__"');
    expect(briefName('god')).toBe('drpunch');
    const brief = repo('office/agents/drpunch.md');
    expect(brief).toContain('You are Dr. Punch, the host of the channel Doctor Punch');
    expect(brief).toContain('The owner gives the orders.');
    for (const id of ['facts', 'story', 'visual', 'telugu', 'captions', 'producer']) expect(brief, id).toContain(`| \`${id}\` |`);
  });

  it('has a face the app can draw, as has every card', () => {
    // The cast of Munder Difflin at the reviewed commit (its src/renderer/src/scene/office/castRoster.ts). A face of
    // any other name is one a patch in office/patches adds to that cast.
    const cast = ['michael', 'jim', 'pam', 'dwight', 'kevin', 'angela', 'oscar', 'stanley', 'phyllis', 'andy', 'kelly', 'ryan', 'toby', 'creed', 'meredith'];
    const patches = fs.readdirSync(path.join(ROOT, 'office', 'patches')).map((name) => repo(`office/patches/${name}`)).join('\n');
    const drawn = (face: string): boolean => cast.includes(face) || /^preset:\d+$/.test(face) || new RegExp(`^\\+.*\\bname: '${face}'`, 'm').test(patches);
    expect(drawn(boss.character), boss.character).toBe(true);
    for (const card of (JSON.parse(repo('office/templates/roster.json')) as {agents: Card[]}).agents) expect(drawn(card.character), `${card.id}: ${card.character}`).toBe(true);
    expect(drawn('nobody')).toBe(false);

    // The owner asked for Dr. Punch's own face. The app as reviewed draws its boss as michael whatever the registry
    // says, so that is what the seeds say; once a patch gives the app his face, the seeds have to ask for it.
    const own = drawn('drpunch');
    expect(boss.character, own ? 'a patch in office/patches adds the face "drpunch": set boss.character to it in office/office.json' : 'no patch in office/patches adds a Dr. Punch face').toBe(own ? 'drpunch' : 'michael');
  });

  it("is called Dr. Punch in every file of the office: the app's own name for him stays where the seeds explain it", () => {
    const explained = new Set(['office/office.json', 'office/agents/drpunch.md', 'src/office/seed.ts', 'src/office/project.ts']);
    const under = (folder: string): string[] => (fs.readdirSync(path.join(ROOT, folder), {recursive: true}) as string[]).map((name) => `${folder}/${name.replace(/\\/g, '/')}`);
    // The patches are the app's own source, which calls its orchestrator what it likes.
    const files = ['scripts/office.ts', ...under('src/office'), ...under('office').filter((file) => !file.startsWith('office/patches/'))];
    expect(files.length).toBeGreaterThan(30);
    for (const file of files) {
      if (explained.has(file) || fs.statSync(path.join(ROOT, file)).isDirectory()) continue;
      expect(repo(file), file).not.toMatch(/michael/i);
    }
  });
});
