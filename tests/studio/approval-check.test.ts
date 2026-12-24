/**
 * The owner decides a week from Paperclip's approval card, which shows the payload's title,
 * summary, recommended action, next action and risks, and hides every other field behind "See
 * full request". So the visible text has to state what the studio then acts on: the week, the
 * topics in day order, each channel's own topics when the channels differ (the one whose Sunday is
 * kept free runs behind the others), the owner's own slot and the credit budget. The skill's example
 * must do that, and the check the CEO and the Producer run must refuse an approval whose card says
 * less, or says something other than what the weekly planner will make of the week.
 */
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {beforeAll, describe, expect, it} from 'vitest';
import {loadConfig} from '../../src/pipeline/config';
import type {Curriculum} from '../../src/pipeline/topics';
import type {Manifest} from '../../src/schedule/manifest';
import {comingWeek, planWeek} from '../../src/schedule/plan';
import {scheduleSchema} from '../../src/schedule/settings';
import {codeBlocks, read, ROOT} from './support';

type Approval = {type: string; status?: string; payload: Record<string, unknown>};
type Check = typeof import('../../scripts/studio-check-approval');
type WeekPlan = import('../../scripts/studio-check-approval').WeekPlan;

/** The approval request the weekly-planning skill shows the CEO. */
function skillExample(): Approval {
  const blocks = codeBlocks(read('studio/skills/weekly-planning/SKILL.md'), 'json').filter((block) => block.includes('request_board_approval'));
  expect(blocks).toHaveLength(1);
  return JSON.parse(blocks[0]!) as Approval;
}

const visible = (payload: Record<string, unknown>): string => [payload.title, payload.summary].filter((part) => typeof part === 'string').join('\n');
const NAMES = {en: 'English', hi: 'Hindi', te: 'Telugu'} as const;
type Code = keyof typeof NAMES;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

let check: Check;
beforeAll(async () => {
  check = await import('../../scripts/studio-check-approval');
});

/**
 * An approval for a planned week, written the way the skill tells the CEO to: the week's list in day
 * order, and a line of each channel's own topics when the channels do not show the same topic every day.
 */
function approvalFor(plan: WeekPlan, topics: string[], options: {perLanguage?: boolean} = {}): Approval {
  const rows = Object.entries(plan.topicsByLanguage) as Array<[Code, Array<string | null>]>;
  const slot = plan.ownerSlots[0] ?? null;
  const ownerSlot = slot ? {day: slot.slice(0, 10), language: slot.slice(11)} : null;
  const ownerAt = slot ? Math.round((Date.parse(`${slot.slice(0, 10)}T00:00:00Z`) - Date.parse(`${plan.weekStarting}T00:00:00Z`)) / 86_400_000) : -1;
  // The channels differ when, on some day, they do not all show the same topic; the owner's own slot does not count.
  const differ = Array.from({length: 7}, (_, at) => new Set(rows.filter(([code, row]) => !(code === ownerSlot?.language && at === ownerAt && row[at] === null)).map(([, row]) => row[at])).size > 1).some(Boolean);
  let lines: string[];
  if (options.perLanguage ?? differ) {
    const groups = new Map<string, Code[]>();
    for (const [language, row] of rows) {
      const key = JSON.stringify(row.filter((topic) => topic !== null));
      groups.set(key, [...(groups.get(key) ?? []), language]);
    }
    lines = [`Week ${plan.week}, starting ${plan.weekStarting}. Each channel in day order:`, ...[...groups].map(([listed, languages]) => `${languages.map((code) => NAMES[code]).join(', ')}: ${(JSON.parse(listed) as string[]).join(', ')}`)];
  } else {
    lines = [`Week ${plan.week}, starting ${plan.weekStarting}, in day order:`, ...topics.map((topic, at) => `${at + 1}. ${WEEKDAYS[at]} ${topic}`)];
  }
  return {
    type: 'request_board_approval',
    status: 'approved',
    payload: {
      title: `Week of ${plan.weekStarting}: ${topics.length} topics, budget 19,000 credits`,
      summary: [...lines, '', ownerSlot ? `Owner slot: ${slot}, your own video.` : 'No owner video this week.', '', 'About 17,000 ElevenLabs credits; budget 19,000 credits.'].join('\n'),
      week: plan.week,
      weekStarting: plan.weekStarting,
      topics,
      topicsByLanguage: plan.topicsByLanguage,
      languages: rows.map(([language]) => language),
      ownerSlot,
      estimatedCredits: 17000,
      creditBudget: 19000,
    },
  };
}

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

  it('shows the channel with the kept Sunday as the weekly job orders it, and lists its topics on a line of its own', () => {
    const {payload} = skillExample();
    const topics = payload.topics as string[];
    const rows = payload.topicsByLanguage as Record<Code, Array<string | null>>;
    const slot = payload.ownerSlot as {day: string; language: Code};
    const curriculum = (JSON.parse(read('content/curriculum.json')) as Curriculum).topics.map((topic) => topic.id);
    // The other channels show the week's list day by day.
    for (const code of (['en', 'hi', 'te'] as const).filter((code) => code !== slot.language)) expect(rows[code]).toEqual(topics);
    // The kept channel runs one topic behind: the topic it still lacks first (the one before the list in the
    // curriculum), then the list in order as far as its days go, and nothing on the owner's day.
    const kept = rows[slot.language];
    expect(kept[0]).toBe(curriculum[curriculum.indexOf(topics[0]!) - 1]);
    expect(kept.slice(1, 6)).toEqual(topics.slice(0, 5));
    expect(kept[6]).toBeNull();
    expect(slot.day).toBe('2026-12-13');
    // And the card says so, one line per channel.
    const summary = String(payload.summary);
    expect(summary).toContain(`${NAMES[slot.language]}: ${kept.filter(Boolean).join(', ')}`);
    expect(summary).toContain(`Hindi, Telugu: ${topics.join(', ')}`);
  });

  it('names only topics that are in the curriculum', () => {
    const ids = new Set((JSON.parse(read('content/curriculum.json')) as Curriculum).topics.map((topic) => topic.id));
    const {payload} = skillExample();
    const named = [...(payload.topics as string[]), ...Object.values(payload.topicsByLanguage as Record<string, Array<string | null>>).flat()];
    for (const topic of named) if (topic !== null) expect(ids, topic).toContain(topic);
  });
});

describe('the approval check', () => {
  const approved = (): Approval => ({...skillExample(), status: 'approved'});

  it("accepts the skill's example once the owner approved it", () => {
    expect(check.checkWeekApproval(approved())).toEqual([]);
  });

  it('refuses an approval that is not approved', () => {
    for (const status of ['pending', 'revision_requested', 'rejected', undefined]) {
      expect(check.checkWeekApproval({...approved(), status}).join('\n')).toMatch(/approved/);
    }
  });

  it('checks a draft before it is sent, without the status', () => {
    expect(check.checkWeekApproval(skillExample(), {draft: true})).toEqual([]);
  });

  it('refuses a card that leaves out a topic, the order, the owner slot or the budget', () => {
    const base = approved();
    const summary = String(base.payload.summary);
    const topics = base.payload.topics as string[];
    const cases: Array<[string, Record<string, unknown>, RegExp]> = [
      ['a topic missing from the card', {summary: summary.replaceAll(topics[6]!, 'a topic')}, new RegExp(topics[6]!)],
      ['topics in another order', {topics: [topics[1], topics[0], ...topics.slice(2)]}, /order/],
      ['no owner slot on the card', {summary: summary.replace(/\d{4}-\d{2}-\d{2}\/(en|hi|te)/, 'Sunday')}, /owner/],
      ['another budget on the card', {creditBudget: 25000}, /budget/],
      ['a budget below the estimate', {estimatedCredits: 30000}, /estimate/],
      ['the week not on the card', {weekStarting: '2026-12-14'}, /week/],
      ['no ISO week', {week: undefined}, /ISO week/],
      ['no topics per channel', {topicsByLanguage: undefined}, /topicsByLanguage/],
    ];
    for (const [label, change, problem] of cases) {
      const problems = check.checkWeekApproval({...base, payload: {...base.payload, ...change}});
      expect(problems.join('\n'), label).toMatch(problem);
    }
  });

  it("refuses a card that lists only the days when a channel's topics differ from the others'", () => {
    // The card as the skill wrote it before: the week's list in day order, as if every channel showed it.
    const base = approved();
    const topics = base.payload.topics as string[];
    const dayOrder = [`Week 2026-W50, starting 2026-12-07, in day order:`, ...topics.map((topic, at) => `${at + 1}. ${WEEKDAYS[at]} ${topic}${at === 6 ? ', in Hindi and Telugu' : ''}`), '', 'Owner slot: 2026-12-13/en.', '', 'Budget 19,000 credits.'].join('\n');
    const problems = check.checkWeekApproval({...base, payload: {...base.payload, summary: dayOrder}});
    expect(problems.join('\n')).toMatch(/no line of English's own/);
    expect(problems.join('\n')).toMatch(/no line of Hindi's own/);
  });

  it("refuses a channel's line that is not that channel's topics", () => {
    const base = approved();
    const summary = String(base.payload.summary).replace('English: mcp-tool-call-flow, mcp-json-rpc', 'English: mcp-json-rpc, mcp-tool-call-flow');
    expect(check.checkWeekApproval({...base, payload: {...base.payload, summary}}).join('\n')).toMatch(/line for English lists mcp-json-rpc, mcp-tool-call-flow/);
    const twice = `${String(base.payload.summary)}\nEnglish: mcp-tool-call-flow`;
    expect(check.checkWeekApproval({...base, payload: {...base.payload, summary: twice}}).join('\n')).toMatch(/2 lines for English/);
  });

  it("refuses a video on the owner's own slot, and a list of days that is not the channels' topics", () => {
    const base = approved();
    const rows = base.payload.topicsByLanguage as Record<Code, Array<string | null>>;
    const onTheSlot = {...rows, en: [...rows.en.slice(0, 6), 'mcp-tools-resources-prompts']};
    expect(check.checkWeekApproval({...base, payload: {...base.payload, topicsByLanguage: onTheSlot}}).join('\n')).toMatch(/video on the owner slot 2026-12-13\/en/);
    // Every channel the same, but not the topics the card lists.
    const topics = base.payload.topics as string[];
    const same = {en: [...topics.slice(0, 6), null], hi: [...topics.slice(0, 6), 'agent-loop'], te: [...topics.slice(0, 6), 'agent-loop']};
    expect(check.checkWeekApproval({...base, payload: {...base.payload, topicsByLanguage: same}}).join('\n')).toMatch(/not the topics the card lists/);
  });

  it('compares the approval with what the caller is about to do', () => {
    const {payload} = approved();
    const expected = {week: String(payload.weekStarting), topics: payload.topics as string[], ownerSlot: '2026-12-13/en', credits: 17000};
    expect(check.checkWeekApproval(approved(), {expected})).toEqual([]);
    expect(check.checkWeekApproval(approved(), {expected: {...expected, topics: [...expected.topics].reverse()}}).join('\n')).toMatch(/topics/);
    expect(check.checkWeekApproval(approved(), {expected: {...expected, ownerSlot: '2026-12-13/hi'}}).join('\n')).toMatch(/owner/);
    expect(check.checkWeekApproval(approved(), {expected: {...expected, credits: 19500}}).join('\n')).toMatch(/budget/);
  });

  it("refuses an approval that is not the weekly planner's plan of the week", () => {
    const base = approved();
    const plan: WeekPlan = {week: '2026-W50', weekStarting: '2026-12-07', topicsByLanguage: base.payload.topicsByLanguage as WeekPlan['topicsByLanguage'], ownerSlots: ['2026-12-13/en'], notes: []};
    expect(check.checkWeekApproval(base, {plan})).toEqual([]);
    // The planner gives English the list itself, from Monday: the card would tell the owner something else.
    const topics = base.payload.topics as string[];
    const other: WeekPlan = {...plan, topicsByLanguage: {...plan.topicsByLanguage, en: [...topics.slice(0, 6), null]}};
    expect(check.checkWeekApproval(base, {plan: other}).join('\n')).toMatch(/weekly planner gives English mcp-json-rpc, .*, - this week; topicsByLanguage says mcp-tool-call-flow/);
    // The configuration keeps another slot free, or none.
    expect(check.checkWeekApproval(base, {plan: {...plan, ownerSlots: ['2026-12-13/hi']}}).join('\n')).toMatch(/keeps 2026-12-13\/hi free this week, not 2026-12-13\/en/);
    expect(check.checkWeekApproval(base, {plan: {...plan, ownerSlots: []}}).join('\n')).toMatch(/keeps no slot free/);
    expect(check.checkWeekApproval(base, {plan: {...plan, weekStarting: '2026-12-06'}}).join('\n')).toMatch(/starts on 2026-12-06/);
  });
});

describe('the approval check against the weekly planner', () => {
  // Hindi and Telugu every day; English keeps Sunday free for the owner's own video.
  const schedule = scheduleSchema.parse({reserved: [{weekday: 'sunday', languages: ['en'], note: "owner's on-camera video"}]});
  const curriculum: Curriculum = {
    series: 'Test',
    topics: Array.from({length: 21}, (_, at) => ({
      id: `topic-${String(at + 1).padStart(2, '0')}`,
      title: `Topic ${at + 1}`,
      kicker: 'A kicker',
      summary: 'A summary.',
      keyPoints: ['One', 'Two', 'Three'],
      visualHint: 'A diagram.',
      visuals: ['diagram'],
    })),
  };
  const ids = curriculum.topics.map((topic) => topic.id);
  const languages = ['en', 'hi', 'te'] as const;
  const ledger = {published: []};

  /** Week 50 with its seven topics listed, every video of it on YouTube. */
  function weekBefore(): Manifest {
    const {manifest} = planWeek({week: '2026-W50', schedule, languages, curriculum, ledger, otherWeeks: [], existing: null, overrides: ids.slice(0, 7), now: new Date('2026-12-04T03:43:00Z')});
    for (const slot of manifest.slots) Object.assign(slot, {status: 'scheduled', videoId: `v-${slot.id}`, url: `https://youtube.com/shorts/${slot.id}`});
    return manifest;
  }
  const planOf = (overrides: string[], before: Manifest = weekBefore()): WeekPlan => {
    const result = planWeek({week: '2026-W51', schedule, languages, curriculum, ledger, otherWeeks: [before], existing: null, overrides, now: new Date('2026-12-11T03:43:00Z')});
    return check.weekPlanOf(result.manifest, schedule, languages, result.notes);
  };
  const knownTopics = ids;

  it("reads each channel's topics and the owner's slot from the plan", () => {
    const plan = planOf(ids.slice(7, 14));
    expect(plan.week).toBe('2026-W51');
    expect(plan.weekStarting).toBe('2026-12-14');
    expect(plan.ownerSlots).toEqual(['2026-12-20/en']);
    for (const language of languages) expect(plan.topicsByLanguage[language]).toHaveLength(7);
    expect(plan.topicsByLanguage.en![6]).toBeNull();
    expect(plan.topicsByLanguage.hi).toEqual(ids.slice(7, 14));
  });

  it('accepts an approval that states what the planner makes of the week, and refuses one that does not', () => {
    // A full week listed, as the studio does, and a shorter list that the curriculum completes.
    for (const listed of [ids.slice(7, 14), ids.slice(7, 9)]) {
      const plan = planOf(listed);
      expect(check.checkWeekApproval(approvalFor(plan, listed), {plan, knownTopics}), `listed ${listed.join(', ')}`).toEqual([]);
      // An approval made from another plan: English's topics swapped on two days.
      const en = [...plan.topicsByLanguage.en!];
      [en[0], en[1]] = [en[1]!, en[0]!];
      const wrong = approvalFor({...plan, topicsByLanguage: {...plan.topicsByLanguage, en}}, listed);
      expect(check.checkWeekApproval(wrong, {plan, knownTopics}).join('\n'), `listed ${listed.join(', ')}`).toMatch(/weekly planner gives English/);
    }
  });

  it("refuses a card of days when the planner gives English other topics than Hindi and Telugu", () => {
    // Two topics listed: English then gets the topic it lacks before the curriculum goes on, with any planner.
    const plan = planOf(ids.slice(7, 9));
    const hi = plan.topicsByLanguage.hi!.filter((topic): topic is string => topic !== null);
    expect(plan.topicsByLanguage.en!.filter(Boolean)).not.toEqual(hi.slice(0, 6));
    const days = approvalFor(plan, hi, {perLanguage: false});
    expect(check.checkWeekApproval(days, {plan, knownTopics}).join('\n')).toMatch(/no line of English's own/);
    expect(check.checkWeekApproval(approvalFor(plan, hi, {perLanguage: true}), {plan, knownTopics})).toEqual([]);
  });

  it('takes the six topics of Monday to Saturday, as the skill says, for an English channel alone with its Sunday kept free, and refuses a seventh', () => {
    const english = ['en'] as const;
    const planned = (overrides: string[]) => {
      const result = planWeek({week: '2026-W51', schedule, languages: english, curriculum, ledger, otherWeeks: [], existing: null, overrides, now: new Date('2026-12-11T03:43:00Z')});
      return {plan: check.weekPlanOf(result.manifest, schedule, english, result.notes), notes: result.notes};
    };
    const six = planned(ids.slice(7, 13));
    expect(six.plan.topicsByLanguage).toEqual({en: [...ids.slice(7, 13), null]});
    expect(six.plan.ownerSlots).toEqual(['2026-12-20/en']);
    expect(check.checkWeekApproval(approvalFor(six.plan, ids.slice(7, 13)), {plan: six.plan, knownTopics})).toEqual([]);
    // A seventh topic finds no day: the weekly job leaves it out, and the check refuses the card that names it.
    const seven = planned(ids.slice(7, 14));
    expect(seven.plan.topicsByLanguage).toEqual(six.plan.topicsByLanguage);
    expect(seven.notes.join('\n')).toMatch(new RegExp(`"${ids[13]}" was asked for, but week 2026-W51 has no free day for it in en`));
    expect(check.checkWeekApproval(approvalFor(seven.plan, ids.slice(7, 14)), {plan: seven.plan, knownTopics}).join('\n')).toMatch(/not the topics the card lists/);
  });

  it('refuses an approval whose plan changed before the run: a topic published on one channel meanwhile', () => {
    const before = weekBefore();
    const plan = planOf(ids.slice(7, 14), before);
    const approval = approvalFor(plan, ids.slice(7, 14));
    expect(check.checkWeekApproval(approval, {plan, knownTopics})).toEqual([]);
    // The owner's own Telugu video of the week's first topic is recorded after the approval: Telugu no longer gets it.
    const result = planWeek({week: '2026-W51', schedule, languages, curriculum, ledger, otherWeeks: [before], existing: null, overrides: ids.slice(7, 14), ownVideos: [{topicId: ids[7]!, language: 'te', date: '2026-12-12', url: null}], now: new Date('2026-12-11T03:43:00Z')});
    const changed = check.weekPlanOf(result.manifest, schedule, languages, result.notes);
    expect(check.checkWeekApproval(approval, {plan: changed, knownTopics}).join('\n')).toMatch(/weekly planner gives Telugu/);
  });
});

describe('the approval check from the command line', () => {
  const run = (input: unknown, ...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', path.join(ROOT, 'scripts', 'studio-check-approval.ts'), ...args], {input: input === undefined ? '' : JSON.stringify(input), encoding: 'utf8', cwd: ROOT});

  /** The coming week as the checkout's own planner plans it, with the curriculum's next topics as its list. */
  function comingPlan(): {plan: WeekPlan; topics: string[]} {
    const week = comingWeek(new Date(), loadConfig().schedule);
    const base = check.planFromCheckout(week, []);
    const rows = Object.values(base.topicsByLanguage);
    const topics = Array.from({length: rows[0]!.length}, (_, at) => rows.map((row) => row![at]).find((topic) => topic !== null)).filter((topic): topic is string => typeof topic === 'string');
    return {plan: check.planFromCheckout(week, topics), topics};
  }

  it("prints the planner's plan of a week in the payload's words", () => {
    const week = comingWeek(new Date(), loadConfig().schedule);
    const result = run(undefined, '--print-plan', '--week', week, '--topics', 'what-is-mcp,load-balancing');
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const json = JSON.parse(result.stdout.slice(0, result.stdout.indexOf('\n}') + 2)) as {week: string; topicsByLanguage: Record<string, Array<string | null>>};
    expect(json.week).toBe(week);
    for (const language of loadConfig().languages) expect(json.topicsByLanguage[language]).toHaveLength(7 * loadConfig().schedule.perChannelPerDay);
    expect(result.stdout).toMatch(/^English: Mon /m);
  });

  it("says ok to an approval of what the checkout's planner makes of the week, and refuses another", () => {
    const {plan, topics} = comingPlan();
    const approval = approvalFor(plan, topics);
    const ok = run(approval, '--topics', topics.join(','));
    expect(ok.stderr).toBe('');
    expect(ok.stdout, ok.stdout).toMatch(/^ok/);
    expect(ok.status).toBe(0);
    // The same card for another list of topics than the one the planner was given.
    const swapped = {...approval, payload: {...approval.payload, topics: [topics[1], topics[0], ...topics.slice(2)]}};
    const refused = run(swapped);
    expect(refused.status).toBe(1);
    expect(refused.stdout).toMatch(/weekly planner gives/);
    const pending = run({...approval, status: 'pending'});
    expect(pending.stdout).toMatch(/approved/);
    expect(pending.status).toBe(1);
  });
});
