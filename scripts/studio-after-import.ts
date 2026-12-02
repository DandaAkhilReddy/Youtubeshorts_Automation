/**
 * Makes the Paperclip settings that a company package cannot carry, once, after
 * `npx paperclipai company import ./studio`. The owner runs it as a board user:
 *
 *   npx paperclipai token board create --name studio-setup --ttl-days 1     # prints a board key
 *   PAPERCLIP_API_BASE=http://localhost:3100 PAPERCLIP_BOARD_KEY=<that key> \
 *     npx tsx scripts/studio-after-import.ts --company <company id> [--company-budget 600]
 *   npx paperclipai token board revoke <the key's id>
 *
 * It does four things, and nothing else; running it again is harmless:
 *
 * 1. Saves each agent's monthly limit as a budget Paperclip enforces. The import keeps the
 *    numbers from studio/.paperclip.yaml on the agents but creates no budget policy, and only a
 *    budget policy pauses an agent (Paperclip: server/src/services/company-portability.ts,
 *    server/src/modules/agent-lifecycle/adapters/records.ts, server/src/services/budgets.ts).
 * 2. Sets the company's monthly budget (default $600).
 * 3. Adds a company skill policy rule that refuses every skill change by an agent. Paperclip
 *    lets every agent create and edit company skills unless a policy says otherwise, and a
 *    policy that only denies by default still lets through any agent holding skills:create or
 *    skills:suggest-changes, which every imported agent does; a rule naming the agents comes
 *    first (Paperclip: doc/company-skill-policy.md, server/src/services/company-skill-policy.ts).
 * 4. Removes agents:configure, skills:create and skills:suggest-changes from every agent.
 *    Paperclip grants them to each imported agent; agents:configure lets an agent change any
 *    other agent's configuration and instructions (Paperclip: server/src/lib/agent-permissions.ts).
 *
 * These are Paperclip's own guards, enforced by its API. docs/PAPERCLIP.md ("What actually
 * protects you") says why they are not the only stops.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

export type PaperclipApi = (method: 'GET' | 'PUT' | 'PATCH', path: string, body?: unknown) => Promise<unknown>;

type Agent = {id: string; name: string; status: string; budgetMonthlyCents: number};
type SkillRule = {id: string; priority: number; effect: 'allow' | 'deny'; subject: {type: 'all_agents'}; actions: string[]};
type SkillPolicy = {revision: number; materialized: boolean; defaultEffect: 'allow' | 'deny'; rules: Array<Record<string, unknown>>};

export const STUDIO_SKILL_RULE: SkillRule = {
  id: 'studio-agents-never-change-skills',
  priority: -1_000_000,
  effect: 'deny',
  subject: {type: 'all_agents'},
  actions: ['skills.create', 'skills.import', 'skills.install', 'skills.edit', 'skills.update', 'skills.test', 'skills.reset', 'skills.remove'],
};

export const REMOVED_GRANTS = ['agents:configure', 'skills:create', 'skills:suggest-changes'] as const;

const INACTIVE = new Set(['terminated', 'pending_approval']);

export async function applyStudioGuardrails(
  api: PaperclipApi,
  options: {companyId: string; companyBudgetCents: number; log?: (line: string) => void},
): Promise<{agents: number; problems: string[]}> {
  const log = options.log ?? ((line: string) => console.log(line));
  const company = encodeURIComponent(options.companyId);
  const problems: string[] = [];
  const attempt = async (what: string, action: () => Promise<unknown>): Promise<boolean> => {
    try {
      await action();
      return true;
    } catch (error) {
      problems.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  };

  const agents = ((await api('GET', `/api/companies/${company}/agents`)) as Agent[]).filter((agent) => !INACTIVE.has(agent.status));
  log(`${agents.length} agents in the company`);

  for (const agent of agents) {
    if (!(agent.budgetMonthlyCents > 0)) continue;
    if (await attempt(`the monthly limit of ${agent.name}`, () => api('PATCH', `/api/agents/${encodeURIComponent(agent.id)}/budgets`, {budgetMonthlyCents: agent.budgetMonthlyCents}))) {
      log(`limit saved: ${agent.name}, $${(agent.budgetMonthlyCents / 100).toFixed(2)} a month`);
    }
  }
  if (await attempt('the company budget', () => api('PATCH', `/api/companies/${company}/budgets`, {budgetMonthlyCents: options.companyBudgetCents}))) {
    log(`company budget saved: $${(options.companyBudgetCents / 100).toFixed(2)} a month`);
  }

  await attempt('the skill policy', async () => {
    const current = (await api('GET', `/api/companies/${company}/skill-policy`)) as SkillPolicy;
    const rules = [STUDIO_SKILL_RULE, ...current.rules.filter((rule) => rule.id !== STUDIO_SKILL_RULE.id)];
    await api('PUT', `/api/companies/${company}/skill-policy`, {
      schemaVersion: 1,
      defaultEffect: current.materialized ? current.defaultEffect : 'allow',
      rules,
      expectedRevision: current.revision,
    });
    log('skill policy saved: agents cannot create, import, install, edit, update, test, reset or remove skills');
  });

  for (const agent of agents) {
    let removed = 0;
    for (const permissionKey of REMOVED_GRANTS) {
      if (await attempt(`removing ${permissionKey} from ${agent.name}`, () => api('PATCH', `/api/agents/${encodeURIComponent(agent.id)}/permission-grants`, {permissionKey, enabled: false}))) removed++;
    }
    if (removed === REMOVED_GRANTS.length) log(`grants removed: ${agent.name}`);
  }

  await attempt('reading back the budgets', async () => {
    const overview = (await api('GET', `/api/companies/${company}/budgets/overview`)) as {policies: Array<{scopeType: string; scopeId: string; amount: number; isActive: boolean}>};
    const active = new Map(overview.policies.filter((policy) => policy.isActive).map((policy) => [`${policy.scopeType}:${policy.scopeId}`, policy.amount]));
    for (const agent of agents) {
      if (agent.budgetMonthlyCents > 0 && active.get(`agent:${agent.id}`) !== agent.budgetMonthlyCents) problems.push(`${agent.name} has no enforced monthly limit of ${agent.budgetMonthlyCents} cents`);
    }
    if (active.get(`company:${options.companyId}`) !== options.companyBudgetCents) problems.push('the company has no enforced monthly budget');
  });

  return {agents: agents.length, problems};
}

/** Paperclip's REST API with a board key. */
export function httpApi(base: string, key: string | undefined): PaperclipApi {
  const root = base.replace(/\/+$/, '');
  return async (method, path, body) => {
    const response = await fetch(`${root}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        ...(key ? {authorization: `Bearer ${key}`} : {}),
        ...(body === undefined ? {} : {'content-type': 'application/json'}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text.slice(0, 300)}`);
    return text ? (JSON.parse(text) as unknown) : null;
  };
}

async function main(argv: string[]): Promise<number> {
  let companyId = '';
  let companyBudgetCents = 60_000;
  for (let at = 0; at < argv.length; at++) {
    if (argv[at] === '--company') companyId = argv[++at] ?? '';
    else if (argv[at] === '--company-budget') companyBudgetCents = Math.round(Number(argv[++at]) * 100);
    else {
      console.log(`unknown argument ${argv[at]}`);
      return 2;
    }
  }
  if (!companyId || !Number.isInteger(companyBudgetCents) || companyBudgetCents <= 0) {
    console.log('usage: npx tsx scripts/studio-after-import.ts --company <company id> [--company-budget <dollars, default 600>]');
    console.log('with PAPERCLIP_API_BASE (default http://localhost:3100) and PAPERCLIP_BOARD_KEY (a board key from "npx paperclipai token board create")');
    return 2;
  }
  const api = httpApi(process.env.PAPERCLIP_API_BASE || 'http://localhost:3100', process.env.PAPERCLIP_BOARD_KEY || undefined);
  const {problems} = await applyStudioGuardrails(api, {companyId, companyBudgetCents});
  if (problems.length > 0) {
    console.log('Not done:');
    for (const problem of problems) console.log(`  ${problem}`);
    return 1;
  }
  console.log('Done. Revoke the board key now: npx paperclipai token board revoke <its id>');
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.log(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}
