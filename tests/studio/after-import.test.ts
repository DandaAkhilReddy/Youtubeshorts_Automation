/**
 * What Paperclip does not take from a company package, made after the import by
 * scripts/studio-after-import.ts:
 *
 * - The import keeps each agent's monthly limit on the agent but creates no budget policy, and
 *   only budget policies stop an agent (Paperclip server/src/services/company-portability.ts,
 *   requestHire without initialBudgetPolicyUserId; modules/agent-lifecycle/adapters/records.ts).
 * - Every imported agent gets agents:configure, skills:create and skills:suggest-changes, and
 *   canCreateSkills: false denies nothing; only a company skill policy does (doc/CLI.md,
 *   doc/company-skill-policy.md). A policy that only says "deny by default" still lets an agent
 *   holding skills:create or skills:suggest-changes through (company-skill-policy.ts,
 *   hasLegacyBroadMutationGrant), so the rule has to name the agents.
 *
 * The fake Paperclip below answers the routes the script uses the way the server does.
 */
import {spawn} from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import {beforeAll, describe, expect, it} from 'vitest';
import {ROOT} from './support';

const COMPANY = '11111111-1111-4111-8111-111111111111';
const SKILL_ACTIONS = ['skills.create', 'skills.import', 'skills.install', 'skills.edit', 'skills.update', 'skills.test', 'skills.reset', 'skills.remove'];
const DEFAULT_GRANTS = ['agents:read', 'agents:configure', 'agents:suggest-changes', 'skills:create', 'skills:suggest-changes', 'tools:use', 'tasks:assign'];

type Rule = {id: string; priority: number; effect: 'allow' | 'deny'; subject: {type: string}; actions: string[]};
type Policy = {schemaVersion: 1; revision: number; materialized: boolean; defaultEffect: 'allow' | 'deny'; rules: Rule[]};
type Agent = {id: string; name: string; status: string; budgetMonthlyCents: number};

function fakePaperclip(agents: Agent[], options: {refuseBudgetFor?: string; policy?: Partial<Policy>} = {}) {
  const budgets = new Map<string, number>();
  const grants = new Map(agents.map((agent) => [agent.id, new Set(DEFAULT_GRANTS)]));
  let policy: Policy = {schemaVersion: 1, revision: 0, materialized: false, defaultEffect: 'allow', rules: [], ...options.policy};
  const calls: string[] = [];
  const fail = (status: number, error: string) => ({status, body: {error}});

  function handle(method: string, url: string, body: unknown): {status: number; body: unknown} {
    calls.push(`${method} ${url}`);
    const agentRoute = /^\/api\/agents\/([^/]+)\/(budgets|permission-grants)$/.exec(url);
    if (method === 'GET' && url === `/api/companies/${COMPANY}/agents`) return {status: 200, body: agents};
    if (method === 'PATCH' && agentRoute?.[2] === 'budgets') {
      const agent = agents.find((entry) => entry.id === agentRoute[1]);
      if (!agent) return fail(404, 'Agent not found');
      if (agent.name === options.refuseBudgetFor) return fail(403, 'Board access required');
      const {budgetMonthlyCents} = body as {budgetMonthlyCents: number};
      if (!Number.isInteger(budgetMonthlyCents) || budgetMonthlyCents < 0 || Object.keys(body as object).length !== 1) return fail(400, 'Validation error');
      budgets.set(`agent:${agent.id}`, budgetMonthlyCents);
      return {status: 200, body: agent};
    }
    if (method === 'PATCH' && url === `/api/companies/${COMPANY}/budgets`) {
      budgets.set(`company:${COMPANY}`, (body as {budgetMonthlyCents: number}).budgetMonthlyCents);
      return {status: 200, body: {id: COMPANY}};
    }
    if (method === 'GET' && url === `/api/companies/${COMPANY}/budgets/overview`) {
      const policies = [...budgets].map(([key, amount]) => {
        const [scopeType, scopeId] = key.split(':');
        return {scopeType, scopeId, amount, isActive: amount > 0, windowKind: 'calendar_month_utc'};
      });
      return {status: 200, body: {companyId: COMPANY, policies, activeIncidents: []}};
    }
    if (method === 'GET' && url === `/api/companies/${COMPANY}/skill-policy`) return {status: 200, body: policy};
    if (method === 'PUT' && url === `/api/companies/${COMPANY}/skill-policy`) {
      const next = body as Record<string, unknown>;
      const keys = Object.keys(next).sort().join(',');
      if (keys !== 'defaultEffect,expectedRevision,rules,schemaVersion') return fail(422, `unexpected keys ${keys}`);
      if (next.expectedRevision !== policy.revision) return fail(409, 'Skill policy revision changed');
      const rules = next.rules as Rule[];
      for (const rule of rules) {
        if (Object.keys(rule).sort().join(',') !== 'actions,effect,id,priority,subject') return fail(422, 'unexpected rule keys');
        if (!rule.actions.every((action) => SKILL_ACTIONS.includes(action)) || rule.priority < -1_000_000 || rule.priority > 1_000_000) return fail(422, 'bad rule');
      }
      if (new Set(rules.map((rule) => rule.id)).size !== rules.length) return fail(422, 'Rule IDs must be unique');
      policy = {schemaVersion: 1, revision: policy.revision + 1, materialized: true, defaultEffect: next.defaultEffect as Policy['defaultEffect'], rules};
      return {status: 200, body: policy};
    }
    if (method === 'PATCH' && agentRoute?.[2] === 'permission-grants') {
      const {permissionKey, enabled} = body as {permissionKey: string; enabled: boolean};
      if (Object.keys(body as object).sort().join(',') !== 'enabled,permissionKey') return fail(400, 'Validation error');
      const held = grants.get(agentRoute[1]!);
      if (!held) return fail(404, 'Agent not found');
      if (enabled) held.add(permissionKey);
      else held.delete(permissionKey);
      return {status: 200, body: {agentId: agentRoute[1], permissionKey, enabled}};
    }
    return fail(404, `no route ${method} ${url}`);
  }

  const api = async (method: string, url: string, body?: unknown): Promise<unknown> => {
    const answer = handle(method, url, body);
    if (answer.status >= 300) throw new Error(`${method} ${url}: ${answer.status} ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  return {api, handle, budgets, grants, calls, policy: () => policy};
}

/** Paperclip's decision for a skill change (company-skill-policy.ts, evaluate), for one principal. */
function allowed(policy: Policy, principal: {type: 'agent' | 'board'; grants: Set<string>}, action: string): boolean {
  if (!policy.materialized) return true;
  const rule = [...policy.rules]
    .sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id))
    .find((entry) => entry.actions.includes(action) && entry.subject.type === 'all_agents' && principal.type === 'agent');
  if (rule) return rule.effect === 'allow';
  if (policy.defaultEffect === 'deny' && (principal.grants.has('skills:create') || principal.grants.has('skills:suggest-changes'))) return true;
  return policy.defaultEffect === 'allow';
}

const studioAgents = (): Agent[] => [
  {id: 'a0000000-0000-4000-8000-000000000001', name: 'CEO', status: 'idle', budgetMonthlyCents: 5000},
  {id: 'a0000000-0000-4000-8000-000000000002', name: 'Writer', status: 'paused', budgetMonthlyCents: 12000},
  {id: 'a0000000-0000-4000-8000-000000000003', name: 'Community', status: 'idle', budgetMonthlyCents: 1000},
  {id: 'a0000000-0000-4000-8000-000000000004', name: 'Gone', status: 'terminated', budgetMonthlyCents: 500},
];

describe('a deny-by-default skill policy on its own', () => {
  it('still lets every imported agent change skills, because each holds skills:create', () => {
    const naive: Policy = {schemaVersion: 1, revision: 1, materialized: true, defaultEffect: 'deny', rules: []};
    expect(allowed(naive, {type: 'agent', grants: new Set(DEFAULT_GRANTS)}, 'skills.edit')).toBe(true);
  });
});

describe('the settings made after the import', () => {
  type Script = typeof import('../../scripts/studio-after-import');
  let applyStudioGuardrails: Script['applyStudioGuardrails'];
  let STUDIO_SKILL_RULE: Script['STUDIO_SKILL_RULE'];
  let REMOVED_GRANTS: Script['REMOVED_GRANTS'];
  beforeAll(async () => {
    ({applyStudioGuardrails, STUDIO_SKILL_RULE, REMOVED_GRANTS} = await import('../../scripts/studio-after-import'));
  });

  it('saves every working agent its limit as an enforced budget, and the company budget', async () => {
    const paperclip = fakePaperclip(studioAgents());
    const result = await applyStudioGuardrails(paperclip.api, {companyId: COMPANY, companyBudgetCents: 60000, log: () => {}});
    expect(result.problems).toEqual([]);
    expect(paperclip.budgets.get('agent:a0000000-0000-4000-8000-000000000001')).toBe(5000);
    expect(paperclip.budgets.get('agent:a0000000-0000-4000-8000-000000000002')).toBe(12000);
    expect(paperclip.budgets.get('agent:a0000000-0000-4000-8000-000000000003')).toBe(1000);
    expect(paperclip.budgets.has('agent:a0000000-0000-4000-8000-000000000004')).toBe(false);
    expect(paperclip.budgets.get(`company:${COMPANY}`)).toBe(60000);
  });

  it('makes Paperclip refuse every skill change by an agent, but not by the owner', async () => {
    const paperclip = fakePaperclip(studioAgents());
    await applyStudioGuardrails(paperclip.api, {companyId: COMPANY, companyBudgetCents: 60000, log: () => {}});
    const policy = paperclip.policy();
    expect(policy.rules).toContainEqual(STUDIO_SKILL_RULE);
    for (const action of SKILL_ACTIONS) {
      expect(allowed(policy, {type: 'agent', grants: new Set(DEFAULT_GRANTS)}, action), action).toBe(false);
      expect(allowed(policy, {type: 'board', grants: new Set()}, action), action).toBe(true);
    }
  });

  it('removes the grants that let an agent reconfigure other agents or write skills, and only those', async () => {
    const paperclip = fakePaperclip(studioAgents());
    await applyStudioGuardrails(paperclip.api, {companyId: COMPANY, companyBudgetCents: 60000, log: () => {}});
    expect(REMOVED_GRANTS).toEqual(expect.arrayContaining(['agents:configure', 'skills:create', 'skills:suggest-changes']));
    for (const agent of studioAgents().filter((entry) => entry.status !== 'terminated')) {
      const held = paperclip.grants.get(agent.id)!;
      for (const key of REMOVED_GRANTS) expect(held.has(key), `${agent.name} ${key}`).toBe(false);
      expect(held.has('tasks:assign'), agent.name).toBe(true);
    }
  });

  it('keeps the owner\'s own skill rules and can be run again', async () => {
    const own: Rule = {id: 'owner-rule', priority: 10, effect: 'allow', subject: {type: 'all_agents'}, actions: ['skills.test']};
    const paperclip = fakePaperclip(studioAgents(), {policy: {revision: 3, materialized: true, rules: [own]}});
    await applyStudioGuardrails(paperclip.api, {companyId: COMPANY, companyBudgetCents: 60000, log: () => {}});
    await applyStudioGuardrails(paperclip.api, {companyId: COMPANY, companyBudgetCents: 60000, log: () => {}});
    const policy = paperclip.policy();
    expect(policy.revision).toBe(5);
    expect(policy.rules.filter((rule) => rule.id === STUDIO_SKILL_RULE.id)).toHaveLength(1);
    expect(policy.rules).toContainEqual(own);
    expect(allowed(policy, {type: 'agent', grants: new Set()}, 'skills.test')).toBe(false);
  });

  it('reports an agent whose limit could not be saved', async () => {
    const paperclip = fakePaperclip(studioAgents(), {refuseBudgetFor: 'Writer'});
    const result = await applyStudioGuardrails(paperclip.api, {companyId: COMPANY, companyBudgetCents: 60000, log: () => {}});
    expect(result.problems.join('\n')).toMatch(/Writer/);
  });

  it('runs from the command line against Paperclip with a board key', async () => {
    const paperclip = fakePaperclip(studioAgents());
    const seen: string[] = [];
    const server = http.createServer((request, response) => {
      let raw = '';
      request.on('data', (chunk: Buffer) => (raw += chunk.toString()));
      request.on('end', () => {
        seen.push(`${request.headers.authorization} ${request.headers['content-type'] ?? ''}`);
        const answer = paperclip.handle(request.method ?? 'GET', request.url ?? '/', raw ? JSON.parse(raw) : undefined);
        response.writeHead(answer.status, {'content-type': 'application/json'});
        response.end(JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const {port} = server.address() as {port: number};
    try {
      const child = spawn(process.execPath, ['--import', 'tsx', path.join(ROOT, 'scripts', 'studio-after-import.ts'), '--company', COMPANY], {
        cwd: ROOT,
        env: {...process.env, PAPERCLIP_API_BASE: `http://127.0.0.1:${port}`, PAPERCLIP_BOARD_KEY: 'board-key-for-test'},
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
      const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
      expect(stderr).toBe('');
      expect(code).toBe(0);
      expect(stdout).not.toContain('board-key-for-test');
      expect(stdout).toMatch(/3 agents/);
      expect(seen.every((line) => line.startsWith('Bearer board-key-for-test'))).toBe(true);
      expect(paperclip.budgets.get(`company:${COMPANY}`)).toBe(60000);
    } finally {
      server.close();
    }
  });
});
