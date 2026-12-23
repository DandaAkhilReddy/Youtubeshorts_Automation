/**
 * `npm run office -- seed` (Setup-Office.ps1): writes Munder Difflin's own files from office/templates, so the office
 * opens with the team already in it and no wizard, and merges the permission settings into the office account's
 * Claude Code settings. Run it with the app closed. Nothing of the owner's is thrown away: the app's settings are
 * merged and backed up first, missions, cards and agents that are there are kept as they are, and the task board, the
 * board and every memory file are written only when missing.
 *
 * Three things follow the repository on every run, so that a change there reaches an office that has run:
 *   - each card's standing brief (`goal`), from office/agents/<id>.md: the app sends it at every session start, so a
 *     card that kept its first brief would contradict the file its Rules name. A card the app holds as restorable is
 *     updated where it is; an agent the owner removed in the app (archived) is not added again;
 *   - the permission rules: the ones the seed wrote are listed beside the settings (`seededRulesFile`), and one the
 *     template no longer has is taken out again. Rules the owner added are not listed and stay;
 *   - the boss's name and face, as follows.
 *
 * The boss's name and face are `boss` in office/office.json. The boss is the app's orchestrator (id `god`), and the
 * app has no card of his to seed: at every start it builds his card from his entry in
 * hive/registry.json (the app's src/renderer/src/hooks/useHive.ts reads `agents.god.name` there, and its
 * src/shared/godIdentity.ts calls him Michael only when that is empty), and its screens name him from that card or
 * from the same entry. So the registry is where he is named, in a new office and in one that has run. His face is
 * written beside his name (`character`): the app as its authors ship it draws its boss with its own boss face whatever
 * that says; built with office/patches/drpunch-avatar.patch, as setup builds it, it reads the face from there, and that
 * patch adds his own (`drpunch`).
 *
 * File formats: Munder Difflin 0.6.1 at commit 979d1cfbf935fe99e962d1cb1165cf6c83fe5693 (src/main/config.ts,
 * src/main/roster.ts, src/main/hive.ts, src/shared/weeklySchedule.ts). The app reads JSON without a byte order mark.
 */
import fs from 'node:fs';
import path from 'node:path';
import {officeDir as repoOfficeDir, loadOfficeSettings, type OfficeSettings} from './project';

type Json = Record<string, unknown>;

export type SeedOptions = {
  /** The app's harnessHome: the office. */
  officeDir: string;
  /** The office's clone of the channel. */
  channelDir: string;
  /** %APPDATA%\munder-difflin\config.json */
  appConfig: string;
  /** The office account's ~/.claude/settings.json */
  claudeSettings: string;
  publicDir: string;
  now: Date;
  log: (line: string) => void;
};

const forward = (file: string): string => file.replace(/\\/g, '/');

/** A path as Claude Code's permission rules write one that starts at the root: //c/Users/... */
export function rulePath(file: string): string {
  const normal = forward(file).replace(/\/+$/, '');
  const drive = /^([A-Za-z]):\/(.*)$/.exec(normal);
  if (drive) return `//${drive[1]!.toLowerCase()}/${drive[2]}`;
  if (normal.startsWith('/')) return `/${normal}`;
  throw new Error(`"${file}" is not a full path.`);
}

/** Fill the __PLACEHOLDERS__ of a template; in JSON, "__NOW_MS__" becomes a number and every value is escaped. */
export function fill(template: string, values: Readonly<Record<string, string>>, json: boolean): string {
  let text = json ? template.replaceAll('"__NOW_MS__"', values.NOW_MS ?? '0') : template;
  text = text.replace(/__([A-Z_]+)__/g, (whole, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`The template has ${whole}, which nothing fills.`);
    return json ? JSON.stringify(value).slice(1, -1) : value;
  });
  return text;
}

const readJson = (file: string): Json => {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  try {
    return JSON.parse(text) as Json;
  } catch (error) {
    throw new Error(`${file} is not valid JSON (${(error as Error).message}). Fix or move it first; nothing was written.`);
  }
};

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const object = (value: unknown): Json => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
const union = (...values: unknown[]): unknown[] => [...new Set(values.flatMap(list))];

/**
 * Whether two JSON texts hold the same values in the same order. A text that cannot be read is never the same, and one
 * that starts with a byte order mark cannot be read: the app could not read it either, so it is written again.
 */
const sameJson = (one: string, other: string): boolean => {
  try {
    return JSON.stringify(JSON.parse(one)) === JSON.stringify(JSON.parse(other));
  } catch {
    return false;
  }
};

/** The app's orchestrator, the office's boss. The app fixes his id. */
export const BOSS_ID = 'god';

/** The boss's entry in the registry: what is there stays, and his name and face are office.json's. */
const bossEntry = (entry: Json, boss: OfficeSettings['boss']): Json => ({...entry, name: boss.name, character: boss.character});

export function missionsOf(settings: OfficeSettings, now: Date): Json[] {
  return settings.missions.map((mission) => ({
    id: mission.id,
    label: mission.label,
    intervalMs: 86_400_000,
    weekly: {days: [0, 1, 2, 3, 4, 5, 6], minute: mission.minute},
    to: BOSS_ID,
    enabled: true,
    // Fired "now", so the first launch does not run every mission at once.
    lastFiredAt: now.getTime(),
    body: mission.body,
  }));
}

/** The app's settings: the office's keys win, the owner's other keys and missions stay. */
export function mergeAppConfig(existing: Json, ours: Json): Json {
  const theirs = list(existing.missions) as Json[];
  const added = (list(ours.missions) as Json[]).filter((mission) => !theirs.some((old) => old.id === mission.id));
  return {
    ...existing,
    ...ours,
    registeredRepos: union(ours.registeredRepos, existing.registeredRepos),
    recentHives: union(ours.recentHives, existing.recentHives),
    mcpDefaults: {...object(existing.mcpDefaults), ...object(ours.mcpDefaults)},
    missions: [...theirs, ...added],
  };
}

const RULE_KINDS = ['allow', 'ask', 'deny'] as const;
type RuleKind = (typeof RULE_KINDS)[number];

/** Where the seed keeps the list of the permission rules it wrote: beside the Claude Code settings they are in. */
export const seededRulesFile = (claudeSettings: string): string => path.join(path.dirname(claudeSettings), 'drpunch-office-rules.json');

/** The rules an earlier seed wrote (`seededBefore`) that the office's rules no longer have. */
const droppedRules = (seededBefore: Json, want: Json, kind: RuleKind): unknown[] => list(seededBefore[kind]).filter((rule) => !list(want[kind]).includes(rule));

/**
 * Claude Code settings: the office's rules are added, its modes and environment variables win, everything else stays.
 * A rule an earlier seed wrote and the template no longer has is taken out; a rule the owner added is not touched.
 */
export function mergeClaudeSettings(existing: Json, ours: Json, seededBefore: Json = {}): Json {
  const was = object(existing.permissions);
  const want = object(ours.permissions);
  const rules = (kind: RuleKind): unknown[] => {
    const dropped = droppedRules(seededBefore, want, kind);
    return union(
      list(was[kind]).filter((rule) => !dropped.includes(rule)),
      want[kind],
    );
  };
  return {
    ...existing,
    ...ours,
    env: {...object(existing.env), ...object(ours.env)},
    disabledMcpjsonServers: union(existing.disabledMcpjsonServers, ours.disabledMcpjsonServers),
    permissions: {
      ...was,
      ...want,
      allow: rules('allow'),
      ask: rules('ask'),
      deny: rules('deny'),
      additionalDirectories: union(was.additionalDirectories, want.additionalDirectories),
    },
  };
}

export function seedOffice(options: SeedOptions): {written: string[]; kept: string[]} {
  const {log, now} = options;
  const settings = loadOfficeSettings();
  const templates = path.join(repoOfficeDir(), 'templates');
  const values: Record<string, string> = {
    OFFICE: forward(options.officeDir),
    CHANNEL: forward(options.channelDir),
    PUBLIC: forward(options.publicDir),
    PUBLIC_RULE: rulePath(options.publicDir),
    NOW_ISO: now.toISOString(),
    NOW_MS: String(now.getTime()),
    BOSS_NAME: settings.boss.name,
    BOSS_CHARACTER: settings.boss.character,
  };
  const template = (name: string, extra: Record<string, string> = {}): string => fill(fs.readFileSync(path.join(templates, name), 'utf8'), {...values, ...extra}, name.endsWith('.json'));
  const json = (name: string): Json => JSON.parse(template(name)) as Json;
  const written: string[] = [];
  const kept: string[] = [];
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    if (fs.existsSync(file)) {
      const old = fs.readFileSync(file, 'utf8');
      // The app writes its files in its own layout: the same values laid out another way are no change.
      if (old === text || (file.endsWith('.json') && sameJson(old, text))) return void kept.push(file);
      fs.copyFileSync(file, `${file}.bak-${now.toISOString().replace(/[:.]/g, '-')}`);
    }
    fs.writeFileSync(file, text);
    written.push(file);
  };
  const writeNew = (file: string, text: string): void => {
    if (fs.existsSync(file)) return void kept.push(file);
    write(file, text);
  };
  const pretty = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

  // Read everything first: a broken file stops the run before anything is written.
  const appBefore = fs.existsSync(options.appConfig) ? readJson(options.appConfig) : null;
  const claudeBefore = fs.existsSync(options.claudeSettings) ? readJson(options.claudeSettings) : null;
  const registryFile = path.join(options.officeDir, 'hive', 'registry.json');
  const rosterFile = path.join(options.officeDir, 'roster.json');
  const registryBefore = fs.existsSync(registryFile) ? readJson(registryFile) : null;
  const rosterBefore = fs.existsSync(rosterFile) ? readJson(rosterFile) : null;
  // The list of the rules the last seed wrote. One that cannot be read is no list: nothing is taken out, and it is
  // written again below.
  const seededFile = seededRulesFile(options.claudeSettings);
  let seededBefore: Json = {};
  try {
    if (fs.existsSync(seededFile)) seededBefore = readJson(seededFile);
  } catch {
    log(`NOTE: ${seededFile} cannot be read, so no rule of an earlier seed is taken out this time.`);
  }

  const registry = json('registry.json');
  const agents = object(registry.agents);
  const roster = json('roster.json');
  roster.agents = (list(roster.agents) as Json[]).map((card) => ({...card, goal: brief(String(card.id))}));

  const app = {...json('config.json'), missions: missionsOf(settings, now)};
  write(options.appConfig, pretty(appBefore === null ? app : mergeAppConfig(appBefore, app)));

  const claude = json('claude-settings.office.json');
  const ours = object(claude.permissions);
  const merged = claudeBefore === null ? claude : mergeClaudeSettings(claudeBefore, claude, seededBefore);
  for (const kind of RULE_KINDS) {
    const there = list(object(claudeBefore?.permissions)[kind]);
    const dropped = droppedRules(seededBefore, ours, kind).filter((rule) => there.includes(rule));
    if (dropped.length > 0) log(`Taken out of ${options.claudeSettings} (${kind}), because the office's rules no longer have them: ${dropped.join(', ')}`);
  }
  const extra = list(object(merged.permissions).allow).filter((rule) => !list(ours.allow).includes(rule));
  if (extra.length > 0) log(`NOTE: ${options.claudeSettings} already allows ${extra.length} rules of its own, kept: ${extra.join(', ')}`);
  write(options.claudeSettings, pretty(merged));
  write(
    seededFile,
    pretty({
      about: "The permission rules the Dr. Punch office's seed wrote into settings.json beside this file (npm run office -- seed). The next seed takes out of settings.json a rule listed here that the office's rules no longer have. Rules of your own are not listed here and stay.",
      ...Object.fromEntries(RULE_KINDS.map((kind) => [kind, list(ours[kind])])),
    }),
  );

  // The cards the app holds, after a start: a sleeping worker's under `restorable`, and one the owner removed in the
  // app under `archived`. A removed agent is the owner's decision: it is added again neither as a card nor as an agent.
  const cardIds = (cards: unknown): string[] => (list(cards) as Json[]).map((card) => String(object(card).id));
  const held = new Set([...cardIds(rosterBefore?.agents), ...cardIds(rosterBefore?.restorable)]);
  const removed = new Set(cardIds(rosterBefore?.archived).filter((id) => !held.has(id)));

  if (registryBefore === null) write(registryFile, pretty(registry));
  else {
    // The agents that are there stay as they are and where they are, but for the boss's name and face, which are
    // office.json's; the ones that are missing are added.
    const there = object(registryBefore.agents);
    const was = BOSS_ID in there ? object(there[BOSS_ID]) : null;
    const boss = bossEntry(was ?? object(agents[BOSS_ID]), settings.boss);
    if (was !== null && (was.name !== boss.name || was.character !== boss.character)) {
      log(`The boss was ${JSON.stringify(was.name ?? null)} with the face ${JSON.stringify(was.character ?? null)}: now ${JSON.stringify(boss.name)} with ${JSON.stringify(boss.character)}, as office/office.json has him.`);
    }
    const missing = Object.fromEntries(Object.entries(agents).filter(([id]) => !(id in there) && !removed.has(id)));
    write(registryFile, pretty({...registryBefore, agents: {...there, ...missing, [BOSS_ID]: boss}}));
  }

  if (rosterBefore === null) write(rosterFile, pretty(roster));
  else {
    // The cards that are there stay as they are, but for the standing brief of the office's own, which is the
    // repository's: the app sends a card's `goal` at every session start, so one that kept its first brief would
    // contradict the file its Rules name.
    const briefs = new Map((list(roster.agents) as Json[]).map((card) => [String(card.id), String(card.goal)]));
    const refreshed = (cards: unknown): Json[] =>
      (list(cards) as Json[]).map((card) => {
        const id = String(object(card).id);
        const goal = briefs.get(id);
        if (goal === undefined || object(card).goal === goal) return card;
        log(`The brief of "${id}" changed: its card now has office/agents/${briefName(id)}.md as it is.`);
        return {...card, goal};
      });
    const missing = (list(roster.agents) as Json[]).filter((card) => {
      const id = String(card.id);
      if (removed.has(id)) log(`"${id}" was removed from the office in the app: it is not added again. Bring it back in the app if you want it.`);
      return !held.has(id) && !removed.has(id);
    });
    write(rosterFile, pretty({...rosterBefore, agents: [...refreshed(rosterBefore.agents), ...missing], ...('restorable' in rosterBefore ? {restorable: refreshed(rosterBefore.restorable)} : {})}));
  }

  writeNew(path.join(options.officeDir, 'hive', 'tasks.json'), pretty(json('tasks.json')));
  writeNew(path.join(options.officeDir, 'hive', 'board.md'), template('board.md'));
  for (const [id, agent] of Object.entries(agents)) {
    const name = String(object(agent).name);
    writeNew(path.join(options.officeDir, 'hive', 'agents', id, 'memory.md'), template('memory.md', {ID: id, NAME: name, BRIEF: briefName(id)}));
  }
  log(`Seeded ${options.officeDir}: ${written.length} files written, ${kept.length} kept.`);
  return {written, kept};
}

/** The file of an agent's brief in office/agents: its id, but for the boss, whose id the app fixes. */
export const briefName = (id: string): string => (id === BOSS_ID ? 'drpunch' : id);

function brief(id: string): string {
  return fs.readFileSync(path.join(repoOfficeDir(), 'agents', `${briefName(id)}.md`), 'utf8').trim();
}
