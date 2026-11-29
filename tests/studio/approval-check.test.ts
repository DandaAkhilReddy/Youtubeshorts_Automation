/**
 * The owner decides a week from Paperclip's approval card, which shows the payload's title,
 * summary, recommended action, next action and risks, and hides every other field behind "See
 * full request". So the visible text has to state what the studio then acts on: the week, the
 * topics in day order, the owner's own slot and the credit budget. The skill's example must do
 * that, and the check the CEO and the Producer run must refuse an approval whose card says less.
 */
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {beforeAll, describe, expect, it} from 'vitest';
import {codeBlocks, read, ROOT} from './support';

type Approval = {type: string; status?: string; payload: Record<string, unknown>};

/** The approval request the weekly-planning skill shows the CEO. */
function skillExample(): Approval {
  const blocks = codeBlocks(read('studio/skills/weekly-planning/SKILL.md'), 'json').filter((block) => block.includes('request_board_approval'));
  expect(blocks).toHaveLength(1);
  return JSON.parse(blocks[0]!) as Approval;
}

const visible = (payload: Record<string, unknown>): string => [payload.title, payload.summary].filter((part) => typeof part === 'string').join('\n');

describe("the skill's example approval", () => {
  it('states on the card the week, every topic in day order, the owner slot and the budget', () => {
    const {payload} = skillExample();
    const text = visible(payload);
    const topics = payload.topics as string[];
    expect(topics.length).toBe(7);
    expect(topics.every((topic) => /^[a-z0-9-]+$/.test(topic))).toBe(true);
    expect(text).toContain(String(payload.weekStarting));
    const positions = topics.map((topic) => text.indexOf(topic));
    expect(positions.every((position) => position >= 0), `topics missing from the card: ${topics.filter((_, i) => positions[i]! < 0).join(', ')}`).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    const slot = payload.ownerSlot as {day: string; language: string};
    expect(text).toContain(`${slot.day}/${slot.language}`);
    expect(text.replace(/(\d),(\d{3})/g, '$1$2')).toContain(String(payload.creditBudget));
  });

  it('names only topics that are in the curriculum', () => {
    const ids = new Set((JSON.parse(read('content/curriculum.json')) as {topics: Array<{id: string}>}).topics.map((topic) => topic.id));
    for (const topic of skillExample().payload.topics as string[]) expect(ids, topic).toContain(topic);
  });
});

describe('the approval check', () => {
  let checkWeekApproval: typeof import('../../scripts/studio-check-approval').checkWeekApproval;
  beforeAll(async () => {
    ({checkWeekApproval} = await import('../../scripts/studio-check-approval'));
  });
  const approved = (): Approval => ({...skillExample(), status: 'approved'});

  it("accepts the skill's example once the owner approved it", () => {
    expect(checkWeekApproval(approved())).toEqual([]);
  });

  it('refuses an approval that is not approved', () => {
    for (const status of ['pending', 'revision_requested', 'rejected', undefined]) {
      expect(checkWeekApproval({...approved(), status}).join('\n')).toMatch(/approved/);
    }
  });

  it('checks a draft before it is sent, without the status', () => {
    expect(checkWeekApproval(skillExample(), {draft: true})).toEqual([]);
  });

  it('refuses a card that leaves out a topic, the order, the owner slot or the budget', () => {
    const base = approved();
    const summary = String(base.payload.summary);
    const topics = base.payload.topics as string[];
    const cases: Array<[string, Record<string, unknown>, RegExp]> = [
      ['a topic missing from the card', {summary: summary.replace(topics[3]!, 'a topic')}, new RegExp(topics[3]!)],
      ['topics in another order', {topics: [topics[1], topics[0], ...topics.slice(2)]}, /order/],
      ['no owner slot on the card', {summary: summary.replace(/\d{4}-\d{2}-\d{2}\/(en|hi|te)/, 'Sunday')}, /owner/],
      ['another budget on the card', {creditBudget: 25000}, /budget/],
      ['a budget below the estimate', {estimatedCredits: 30000}, /estimate/],
      ['the week not on the card', {weekStarting: '2026-12-14'}, /week/],
    ];
    for (const [label, change, problem] of cases) {
      const problems = checkWeekApproval({...base, payload: {...base.payload, ...change}});
      expect(problems.join('\n'), label).toMatch(problem);
    }
  });

  it('compares the approval with what the caller is about to do', () => {
    const {payload} = approved();
    const expected = {week: String(payload.weekStarting), topics: payload.topics as string[], ownerSlot: '2026-12-13/en', credits: 17000};
    expect(checkWeekApproval(approved(), {expected})).toEqual([]);
    expect(checkWeekApproval(approved(), {expected: {...expected, topics: [...expected.topics].reverse()}}).join('\n')).toMatch(/topics/);
    expect(checkWeekApproval(approved(), {expected: {...expected, ownerSlot: '2026-12-13/hi'}}).join('\n')).toMatch(/owner/);
    expect(checkWeekApproval(approved(), {expected: {...expected, credits: 19500}}).join('\n')).toMatch(/budget/);
  });

  it('runs from the command line on an approval read from Paperclip', () => {
    const run = (input: unknown, ...args: string[]) =>
      spawnSync(process.execPath, ['--import', 'tsx', path.join(ROOT, 'scripts', 'studio-check-approval.ts'), ...args], {input: JSON.stringify(input), encoding: 'utf8', cwd: ROOT});
    const ok = run(approved(), '--topics', (approved().payload.topics as string[]).join(','));
    expect(ok.stderr).toBe('');
    expect(ok.stdout).toMatch(/^ok/);
    expect(ok.status).toBe(0);
    const pending = run({...approved(), status: 'pending'});
    expect(pending.stdout).toMatch(/approved/);
    expect(pending.status).toBe(1);
  });
});
