/**
 * Checks the studio's weekly Paperclip approval before anyone acts on it.
 *
 * The owner decides from Paperclip's approval card, which shows the payload's title, summary,
 * recommended action, next action and risks; every other field only appears as raw JSON behind
 * "See full request". So an approval counts only when its title and summary state everything its
 * payload says: the week, the topics in day order, the owner's own slot, the credit budget and,
 * when the channels do not show the same topic every day, each channel's own topics. A channel that
 * keeps a slot free for the owner's own video runs behind the others: it keeps curriculum order and
 * falls one more topic behind for every slot kept free, so its topics are not theirs.
 *
 * It also counts only when that is what the weekly job will make. The script plans the week from
 * the checkout with the weekly planner itself, as `npm run yts -- week plan --week <week> --topics
 * <the approved topics>` prints it, with the approved topics as the week's whole list (as
 * content/weeks/overrides.json has them once the owner merged the week), and compares. With
 * --topics, --owner-slot and --credits it also compares the approval with what the caller is about
 * to do.
 *
 *   curl -sf -H "Authorization: Bearer $PAPERCLIP_API_KEY" "$PAPERCLIP_API_URL/api/approvals/APPROVAL_ID" \
 *     | npx tsx scripts/studio-check-approval.ts --topics id1,id2,... --owner-slot 2026-12-13/en --credits 17000
 *
 * --draft checks a request before it is sent (the status is not looked at).
 * --print-plan --week 2026-W50 --topics id1,id2,... prints what the planner makes of those topics in
 * the payload's words (week, weekStarting, topicsByLanguage, ownerSlot), for the CEO's draft.
 * Prints "ok: ..." and exits 0, or prints one problem per line and exits 1.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../src/core/languages';
import {loadConfig} from '../src/pipeline/config';
import {loadCurriculum, loadLedger, loadManualPosts, loadOwnVideos} from '../src/pipeline/topics';
import {loadAllManifests, loadManifest, type Manifest, type SlotStatus} from '../src/schedule/manifest';
import {planWeek} from '../src/schedule/plan';
import {reservedCells, type Schedule} from '../src/schedule/settings';
import {weekDates, weekLabel, weekStartOf} from '../src/schedule/time';

export type Expected = {week?: string; topics?: string[]; ownerSlot?: string; credits?: number};

/** Per channel, the topic of each of the week's videos in order (day by day, then the videos of a day), null where it has none. */
export type TopicsByLanguage = Partial<Record<Language, Array<string | null>>>;

/** What the weekly planner makes of a week: each channel's topics and the slots kept free for the owner ("YYYY-MM-DD/en"). */
export type WeekPlan = {week: string; weekStarting: string; topicsByLanguage: TopicsByLanguage; ownerSlots: string[]; notes: string[]};

export type CheckOptions = {
  draft?: boolean;
  expected?: Expected;
  /** The planner's own plan of the approval's week and topics; the approval must say exactly this. */
  plan?: WeekPlan;
  /** Topic ids that may appear on the card (the curriculum), so a line naming one that is not planned is caught. */
  knownTopics?: readonly string[];
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const WEEK = /^\d{4}-W\d{2}$/;
const TOPIC = /^[a-z0-9-]+$/;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** A video in these states does not go out, so its channel has none at that time. */
const NO_VIDEO: readonly SlotStatus[] = ['skipped', 'reserved', 'withdrawn', 'removed', 'missed'];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A number as it may be written on the card: 19000, 19,000 or 19 000. */
function mentionsNumber(text: string, value: number): boolean {
  const plain = String(value);
  const grouped = value.toLocaleString('en-US');
  return [plain, grouped, grouped.replace(/,/g, ' ')].some((form) => new RegExp(String.raw`(^|[^\d,])${escape(form)}($|[^\d,])`).test(text));
}

function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Where a topic id stands in a text as a whole word, or -1. */
const positionOf = (text: string, topic: string): number => {
  const match = new RegExp(String.raw`(^|[^a-z0-9-])${escape(topic)}($|[^a-z0-9-])`).exec(text);
  return match ? match.index + match[1]!.length : -1;
};

// ---------------------------------------------------------------------------
// Each channel's topics, as the card has to state them
// ---------------------------------------------------------------------------

const LANGUAGE_WORDS: Record<string, Language> = {english: 'en', en: 'en', hindi: 'hi', hi: 'hi', telugu: 'te', te: 'te'};
const NAME = '(?:english|hindi|telugu|en|hi|te)';
/** "Hindi, Telugu: id, id, ..." or "English: id, ...": a line that starts with nothing but language names and a colon. */
const CHANNEL_LINE = new RegExp(String.raw`^\s*(?:[-*]\s+)?(${NAME}(?:\s*(?:,|/|&|\band\b)\s*${NAME})*)\s*:(.*)$`, 'i');

/** The card's lines for one channel or more: the languages a line names, and the topics it lists in order. */
function channelLines(summary: string, topics: readonly string[]): Array<{languages: Language[]; topics: string[]}> {
  const lines: Array<{languages: Language[]; topics: string[]}> = [];
  for (const line of summary.split('\n')) {
    const match = CHANNEL_LINE.exec(line);
    if (!match) continue;
    const languages = [...new Set(match[1]!.toLowerCase().match(/[a-z]+/g)!.filter((word) => word in LANGUAGE_WORDS).map((word) => LANGUAGE_WORDS[word]!))];
    const rest = match[2]!;
    const listed = topics
      .map((topic) => ({topic, at: positionOf(rest, topic)}))
      .filter((entry) => entry.at >= 0)
      .sort((a, b) => a.at - b.at)
      .map((entry) => entry.topic);
    lines.push({languages, topics: listed});
  }
  return lines;
}

/** The payload's topicsByLanguage when it is well formed; otherwise the problem goes on the list. */
function readTopicsByLanguage(value: unknown, problems: string[]): TopicsByLanguage | null {
  const shape = 'topicsByLanguage is not {"en": [...], "hi": [...], "te": [...]}: for each channel, the topic id of each video of the week in order, null where it has none';
  if (!isRecord(value)) {
    problems.push(shape);
    return null;
  }
  const entries = Object.entries(value);
  const length = Array.isArray(entries[0]?.[1]) ? (entries[0]![1] as unknown[]).length : 0;
  const wellFormed =
    entries.length > 0 &&
    length > 0 &&
    length % 7 === 0 &&
    entries.every(([language, row]) => (LANGUAGES as readonly string[]).includes(language) && Array.isArray(row) && row.length === length && row.every((topic) => topic === null || (typeof topic === 'string' && TOPIC.test(topic))));
  if (!wellFormed) {
    problems.push(shape);
    return null;
  }
  return value as TopicsByLanguage;
}

const rowsOf = (byLanguage: TopicsByLanguage): Array<[Language, Array<string | null>]> =>
  LANGUAGES.filter((language) => byLanguage[language] !== undefined).map((language) => [language, byLanguage[language]!]);

/**
 * Whether the channels show anything but the same topic at the same time. The owner's own slot,
 * where that channel has no video, does not count; any other gap does.
 */
function channelsDiffer(byLanguage: TopicsByLanguage, weekStarting: string, ownerSlot: {day: string; language: string} | null): boolean {
  const rows = rowsOf(byLanguage);
  const length = rows[0]![1].length;
  const perDay = length / 7;
  for (let at = 0; at < length; at++) {
    const day = addDays(weekStarting, Math.floor(at / perDay));
    const values = rows.filter(([language, row]) => !(row[at] === null && ownerSlot?.day === day && ownerSlot.language === language)).map(([, row]) => row[at]);
    if (new Set(values).size > 1) return true;
  }
  return false;
}

/** "mcp-json-rpc, mcp-tools-list, -, ..." with a dash where the channel has no video. */
const describeRow = (row: ReadonlyArray<string | null>): string => row.map((topic) => topic ?? '-').join(', ');

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

/** The problems with an approval; none means the studio may act on it. */
export function checkWeekApproval(approval: unknown, options: CheckOptions = {}): string[] {
  const problems: string[] = [];
  if (!isRecord(approval) || !isRecord(approval.payload)) return ['this is not a Paperclip approval: no payload'];
  if (approval.type !== 'request_board_approval') problems.push(`the approval is of type "${String(approval.type)}", not request_board_approval`);
  if (!options.draft && approval.status !== 'approved') problems.push(`the approval is "${String(approval.status ?? 'without a status')}", not approved by the owner`);

  const payload = approval.payload;
  const title = typeof payload.title === 'string' ? payload.title : '';
  const summary = typeof payload.summary === 'string' ? payload.summary : '';
  const card = `${title}\n${summary}`;

  if (typeof payload.week !== 'string' || !WEEK.test(payload.week)) problems.push('week is not an ISO week such as 2026-W50');
  const week = payload.weekStarting;
  const weekOk = typeof week === 'string' && DATE.test(week);
  if (!weekOk) problems.push('weekStarting is not a date such as 2026-12-07');
  else if (!card.includes(week)) problems.push(`the card does not say which week: ${week} is not in its title or summary`);

  const topics = payload.topics;
  const topicsOk = Array.isArray(topics) && topics.length > 0 && topics.length <= 7 && topics.every((topic) => typeof topic === 'string' && TOPIC.test(topic)) && new Set(topics).size === topics.length;
  if (!Array.isArray(topics) || topics.length === 0 || topics.length > 7 || !topics.every((topic) => typeof topic === 'string' && TOPIC.test(topic))) {
    problems.push('topics is not a list of one to seven topic ids');
  } else if (new Set(topics).size !== topics.length) {
    problems.push('topics names a topic twice');
  } else {
    const positions = (topics as string[]).map((topic) => positionOf(card, topic));
    const missing = (topics as string[]).filter((_, index) => positions[index]! < 0);
    if (missing.length > 0) problems.push(`the card does not name these topics: ${missing.join(', ')}`);
    else if (positions.some((position, index) => index > 0 && position < positions[index - 1]!)) {
      problems.push('the card names the topics in another order than the payload; the order is the order of the days');
    }
  }

  const slot = payload.ownerSlot;
  let slotText: string | null = null;
  let ownerSlot: {day: string; language: string} | null = null;
  if (slot !== null && slot !== undefined) {
    if (!isRecord(slot) || typeof slot.day !== 'string' || !DATE.test(slot.day) || typeof slot.language !== 'string' || !(LANGUAGES as readonly string[]).includes(slot.language)) {
      problems.push('ownerSlot is neither null nor {"day": "YYYY-MM-DD", "language": "en", "hi" or "te"}');
    } else {
      ownerSlot = {day: slot.day, language: slot.language};
      slotText = `${slot.day}/${slot.language}`;
      if (weekOk && (slot.day < week || slot.day > addDays(week, 6))) problems.push(`the owner slot ${slotText} is not in the week starting ${week}`);
      if (!card.includes(slotText)) problems.push(`the card does not show the owner slot as ${slotText}`);
    }
  } else if (!/no owner video/i.test(card)) {
    problems.push('ownerSlot is empty and the card does not say "no owner video"');
  }

  // Each channel's topics: the card states them, one line per channel, whenever the channels differ.
  const byLanguage = readTopicsByLanguage(payload.topicsByLanguage, problems);
  if (byLanguage && weekOk) {
    const rows = rowsOf(byLanguage);
    const perDay = rows[0]![1].length / 7;
    if (ownerSlot) {
      const row = byLanguage[ownerSlot.language as Language];
      const offset = Math.round((Date.parse(`${ownerSlot.day}T00:00:00Z`) - Date.parse(`${week}T00:00:00Z`)) / 86_400_000);
      if (row && offset >= 0 && offset < 7 && row.slice(offset * perDay, (offset + 1) * perDay).some((topic) => topic !== null)) {
        problems.push(`topicsByLanguage gives ${LANGUAGE_INFO[ownerSlot.language as Language].name} a video on the owner slot ${slotText}`);
      }
    }
    if (channelsDiffer(byLanguage, week, ownerSlot)) {
      const known = [...new Set([...(options.knownTopics ?? []), ...(topicsOk ? (topics as string[]) : []), ...rows.flatMap(([, row]) => row.filter((topic): topic is string => topic !== null))])];
      const lines = channelLines(summary, known);
      for (const [language, row] of rows) {
        const name = LANGUAGE_INFO[language].name;
        const own = lines.filter((line) => line.languages.includes(language));
        const planned = row.filter((topic): topic is string => topic !== null);
        if (own.length !== 1) {
          problems.push(
            own.length === 0
              ? `the channels do not show the same topics, and the summary has no line of ${name}'s own: write each channel's topics in day order on a line of its own, such as "${name}: ${planned.join(', ') || 'no video this week'}"`
              : `the summary has ${own.length} lines for ${name}; write each channel's topics on one line`,
          );
        } else if (JSON.stringify(own[0]!.topics) !== JSON.stringify(planned)) {
          problems.push(`the summary's line for ${name} lists ${own[0]!.topics.join(', ') || 'no topic'}, but ${name} shows ${planned.join(', ') || 'no topic'} this week`);
        }
      }
    } else if (topicsOk) {
      // Every channel shows the same topic each day, so the card's list of topics in day order is each channel's list.
      const days: string[] = [];
      for (let at = 0; at < rows[0]![1].length; at++) {
        const topic = rows.map(([, row]) => row[at]).find((entry) => entry !== null);
        if (topic) days.push(topic);
      }
      if (JSON.stringify(days) !== JSON.stringify(topics)) {
        problems.push(`topicsByLanguage has the channels show ${days.join(', ') || 'nothing'}, not the topics the card lists (${(topics as string[]).join(', ')})`);
      }
    }
  }

  const budget = payload.creditBudget;
  const estimate = payload.estimatedCredits;
  if (typeof budget !== 'number' || !Number.isInteger(budget) || budget <= 0) problems.push('creditBudget is not a whole number of credits');
  else {
    if (!mentionsNumber(card, budget)) problems.push(`the card does not show the credit budget ${budget}`);
    if (typeof estimate !== 'number' || estimate < 0) problems.push('estimatedCredits is missing');
    else if (estimate > budget) problems.push(`the estimate of ${estimate} credits is above the budget of ${budget}`);
  }

  // What the weekly job will make of these topics, from the planner itself.
  const plan = options.plan;
  if (plan) {
    if (weekOk && plan.weekStarting !== week) problems.push(`week ${plan.week} starts on ${plan.weekStarting}, not on ${String(week)}`);
    if (byLanguage) {
      for (const language of LANGUAGES.filter((code) => plan.topicsByLanguage[code] !== undefined || byLanguage[code] !== undefined)) {
        const planned = plan.topicsByLanguage[language];
        const said = byLanguage[language];
        if (JSON.stringify(planned ?? null) !== JSON.stringify(said ?? null)) {
          problems.push(
            `the weekly planner gives ${LANGUAGE_INFO[language].name} ${planned ? describeRow(planned) : 'no video'} this week; topicsByLanguage says ${said ? describeRow(said) : 'nothing'}`,
          );
        }
      }
    }
    if (plan.ownerSlots.length > 1) {
      problems.push(`config/channel.json keeps ${plan.ownerSlots.length} slots free this week (${plan.ownerSlots.join(', ')}), and an approval names one owner slot: ask the owner`);
    } else if ((plan.ownerSlots[0] ?? null) !== slotText) {
      problems.push(
        plan.ownerSlots.length === 0
          ? `config/channel.json keeps no slot free this week (schedule.reserved), so the weekly job would make a video for ${slotText ?? 'every slot'}; the owner sets it`
          : `config/channel.json keeps ${plan.ownerSlots[0]} free this week, not ${slotText ?? 'no slot ("no owner video")'}`,
      );
    }
  }

  const expected = options.expected;
  if (expected) {
    if (expected.week !== undefined && expected.week !== week) problems.push(`the approval is for the week starting ${String(week)}, not ${expected.week}`);
    if (expected.topics !== undefined && JSON.stringify(expected.topics) !== JSON.stringify(topics)) {
      problems.push(`the approved topics are ${Array.isArray(topics) ? topics.join(', ') : 'missing'}, not ${expected.topics.join(', ')}`);
    }
    if (expected.ownerSlot !== undefined && expected.ownerSlot !== (slotText ?? 'none')) problems.push(`the approved owner slot is ${slotText ?? 'none'}, not ${expected.ownerSlot}`);
    if (expected.credits !== undefined && (typeof budget !== 'number' || expected.credits > budget)) {
      problems.push(`${expected.credits} credits are more than the approved budget of ${String(budget)}`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// The planner's plan of a week, from the checkout
// ---------------------------------------------------------------------------

/** A planned week in the payload's words: each channel's topics, video by video, and the slots kept free for the owner. */
export function weekPlanOf(manifest: Manifest, schedule: Pick<Schedule, 'reserved' | 'publishAt' | 'perChannelPerDay'>, languages: readonly Language[], notes: string[] = []): WeekPlan {
  const dates = weekDates(manifest.week, manifest.weekStartsOn);
  const topicsByLanguage: TopicsByLanguage = {};
  for (const language of LANGUAGES.filter((code) => languages.includes(code))) {
    topicsByLanguage[language] = dates.flatMap((date) =>
      Array.from({length: schedule.perChannelPerDay}, (_, at) => {
        const slot = manifest.slots.find((entry) => entry.date === date && entry.index === at + 1 && entry.language === language);
        return slot && !NO_VIDEO.includes(slot.status) ? slot.topicId : null;
      }),
    );
  }
  const ownerSlots = [...new Set(reservedCells(schedule, dates).filter((cell) => languages.includes(cell.language)).map((cell) => `${cell.date}/${cell.language}`))];
  return {week: manifest.week, weekStarting: dates[0]!, topicsByLanguage, ownerSlots, notes};
}

/**
 * The week as the weekly job will plan it once the owner has merged it: the checkout's configuration,
 * curriculum, ledger, week records, the videos handed over to be uploaded by hand and the owner's own
 * videos, with `topics` as the week's list in content/weeks/overrides.json. The same plan
 * `npm run yts -- week plan --week <week> --topics <topics>` prints.
 */
export function planFromCheckout(week: string, topics: readonly string[], now: Date = new Date()): WeekPlan {
  const config = loadConfig();
  const plan = planWeek({
    week,
    schedule: config.schedule,
    languages: config.languages,
    curriculum: loadCurriculum(),
    ledger: loadLedger(),
    otherWeeks: loadAllManifests().filter((other) => other.week !== week),
    existing: loadManifest(week),
    overrides: [...topics],
    ownVideos: loadOwnVideos(),
    manualPosts: loadManualPosts(),
    now,
  });
  return weekPlanOf(plan.manifest, config.schedule, config.languages, plan.notes);
}

/** The week of a "--week" value, an ISO week or any day of it, as its label. */
function weekOf(value: string): string {
  if (WEEK.test(value)) return value;
  if (!DATE.test(value)) throw new Error(`--week "${value}": give an ISO week such as 2026-W50, or a day of it`);
  const start = loadConfig().schedule.weekStartsOn;
  return weekLabel(weekStartOf(value, start), start);
}

/** The planned week, the way a draft's payload writes it, one line per channel. */
function printPlan(plan: WeekPlan): void {
  const ownerSlot = plan.ownerSlots.length === 1 ? {day: plan.ownerSlots[0]!.slice(0, 10), language: plan.ownerSlots[0]!.slice(11)} : null;
  const rows = rowsOf(plan.topicsByLanguage).map(([language, row]) => `    "${language}": [${row.map((topic) => JSON.stringify(topic)).join(', ')}]`);
  console.log(
    [
      '{',
      `  "week": ${JSON.stringify(plan.week)},`,
      `  "weekStarting": ${JSON.stringify(plan.weekStarting)},`,
      '  "topicsByLanguage": {',
      rows.join(',\n'),
      '  },',
      `  "ownerSlot": ${ownerSlot ? `{"day": "${ownerSlot.day}", "language": "${ownerSlot.language}"}` : 'null'}`,
      '}',
    ].join('\n'),
  );
  for (const [language, row] of rowsOf(plan.topicsByLanguage)) {
    const perDay = row.length / 7;
    const days = row.map((topic, at) => `${WEEKDAYS[Math.floor(at / perDay)]} ${topic ?? '-'}`);
    console.log(`${LANGUAGE_INFO[language].name}: ${days.join(', ')}`);
  }
  if (plan.ownerSlots.length > 1) console.log(`note: config/channel.json keeps ${plan.ownerSlots.length} slots free this week (${plan.ownerSlots.join(', ')}); an approval names one`);
  for (const note of plan.notes) console.log(`note: ${note}`);
}

function main(argv: string[]): number {
  const options: {draft: boolean; expected: Expected} = {draft: false, expected: {}};
  let file: string | null = null;
  let print = false;
  let week: string | null = null;
  for (let at = 0; at < argv.length; at++) {
    const arg = argv[at]!;
    const value = (): string => {
      const next = argv[++at];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === '--draft') options.draft = true;
    else if (arg === '--print-plan') print = true;
    else if (arg === '--week') week = value();
    else if (arg === '--topics') options.expected.topics = value().split(',').map((topic) => topic.trim()).filter(Boolean);
    else if (arg === '--owner-slot') options.expected.ownerSlot = value();
    else if (arg === '--credits') options.expected.credits = Number(value());
    else if (!arg.startsWith('--')) file = arg;
    else throw new Error(`unknown option ${arg}`);
  }

  if (print) {
    if (week === null || options.expected.topics === undefined) throw new Error('--print-plan needs --week and --topics');
    printPlan(planFromCheckout(weekOf(week), options.expected.topics));
    return 0;
  }
  if (week !== null) options.expected.week = weekDates(weekOf(week), loadConfig().schedule.weekStartsOn)[0]!;

  const text = fs.readFileSync(file ?? 0, 'utf8');
  let approval: unknown;
  try {
    approval = JSON.parse(text);
  } catch {
    console.log('the input is not JSON: pass the answer of GET /api/approvals/APPROVAL_ID');
    return 1;
  }

  // Plan the approval's week with its topics, as the weekly job will once the owner has merged the week.
  const payload = isRecord(approval) && isRecord(approval.payload) ? approval.payload : {};
  const problems: string[] = [];
  let plan: WeekPlan | undefined;
  const topics = payload.topics;
  if (typeof payload.week === 'string' && WEEK.test(payload.week) && Array.isArray(topics) && topics.length > 0 && topics.every((topic) => typeof topic === 'string' && TOPIC.test(topic))) {
    try {
      plan = planFromCheckout(payload.week, topics as string[]);
    } catch (error) {
      problems.push(`the weekly planner could not plan ${payload.week} with these topics: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    }
  }
  problems.push(...checkWeekApproval(approval, {...options, plan, knownTopics: loadCurriculum().topics.map((topic) => topic.id)}));
  if (problems.length > 0) {
    for (const problem of problems) console.log(problem);
    return 1;
  }
  console.log(`ok: week ${String(payload.weekStarting)}, topics ${(payload.topics as string[]).join(', ')}, budget ${String(payload.creditBudget)} credits${options.draft ? ' (draft)' : ''}, as the weekly planner plans it`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.log(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
