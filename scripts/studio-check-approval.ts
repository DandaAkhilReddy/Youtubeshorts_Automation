/**
 * Checks the studio's weekly Paperclip approval before anyone acts on it.
 *
 * The owner decides from Paperclip's approval card, which shows the payload's title, summary,
 * recommended action, next action and risks; every other field only appears as raw JSON behind
 * "See full request". So an approval counts only when its title and summary state everything its
 * payload says: the week, the topics in day order, the owner's own slot and the credit budget.
 * With --expect-* options it also compares the approval with what the caller is about to do.
 *
 *   curl -sf -H "Authorization: Bearer $PAPERCLIP_API_KEY" "$PAPERCLIP_API_URL/api/approvals/APPROVAL_ID" \
 *     | npx tsx scripts/studio-check-approval.ts --topics id1,id2,... --owner-slot 2026-12-13/en --credits 17000
 *
 * --draft checks a request before it is sent (the status is not looked at). Prints "ok: ..." and
 * exits 0, or prints one problem per line and exits 1.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

export type Expected = {week?: string; topics?: string[]; ownerSlot?: string; credits?: number};

const LANGUAGES = ['en', 'hi', 'te'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A number as it may be written on the card: 19000, 19,000 or 19 000. */
function mentionsNumber(text: string, value: number): boolean {
  const plain = String(value);
  const grouped = value.toLocaleString('en-US');
  return [plain, grouped, grouped.replace(/,/g, ' ')].some((form) => new RegExp(String.raw`(^|[^\d,])${form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\d,])`).test(text));
}

function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** The problems with an approval; none means the studio may act on it. */
export function checkWeekApproval(approval: unknown, options: {draft?: boolean; expected?: Expected} = {}): string[] {
  const problems: string[] = [];
  if (!isRecord(approval) || !isRecord(approval.payload)) return ['this is not a Paperclip approval: no payload'];
  if (approval.type !== 'request_board_approval') problems.push(`the approval is of type "${String(approval.type)}", not request_board_approval`);
  if (!options.draft && approval.status !== 'approved') problems.push(`the approval is "${String(approval.status ?? 'without a status')}", not approved by the owner`);

  const payload = approval.payload;
  const title = typeof payload.title === 'string' ? payload.title : '';
  const summary = typeof payload.summary === 'string' ? payload.summary : '';
  const card = `${title}\n${summary}`;

  const week = payload.weekStarting;
  if (typeof week !== 'string' || !DATE.test(week)) problems.push('weekStarting is not a date such as 2026-12-07');
  else if (!card.includes(week)) problems.push(`the card does not say which week: ${week} is not in its title or summary`);

  const topics = payload.topics;
  if (!Array.isArray(topics) || topics.length === 0 || topics.length > 7 || !topics.every((topic) => typeof topic === 'string' && /^[a-z0-9-]+$/.test(topic))) {
    problems.push('topics is not a list of one to seven topic ids');
  } else if (new Set(topics).size !== topics.length) {
    problems.push('topics names a topic twice');
  } else {
    const positions = topics.map((topic) => card.search(new RegExp(String.raw`(^|[^a-z0-9-])${topic}($|[^a-z0-9-])`)));
    const missing = topics.filter((_, index) => positions[index]! < 0);
    if (missing.length > 0) problems.push(`the card does not name these topics: ${missing.join(', ')}`);
    else if (positions.some((position, index) => index > 0 && position < positions[index - 1]!)) {
      problems.push('the card names the topics in another order than the payload; the order is the order of the days');
    }
  }

  const slot = payload.ownerSlot;
  let slotText: string | null = null;
  if (slot !== null && slot !== undefined) {
    if (!isRecord(slot) || typeof slot.day !== 'string' || !DATE.test(slot.day) || typeof slot.language !== 'string' || !LANGUAGES.includes(slot.language)) {
      problems.push('ownerSlot is neither null nor {"day": "YYYY-MM-DD", "language": "en", "hi" or "te"}');
    } else {
      slotText = `${slot.day}/${slot.language}`;
      if (typeof week === 'string' && DATE.test(week) && (slot.day < week || slot.day > addDays(week, 6))) problems.push(`the owner slot ${slotText} is not in the week starting ${week}`);
      if (!card.includes(slotText)) problems.push(`the card does not show the owner slot as ${slotText}`);
    }
  } else if (!/no owner video/i.test(card)) {
    problems.push('ownerSlot is empty and the card does not say "no owner video"');
  }

  const budget = payload.creditBudget;
  const estimate = payload.estimatedCredits;
  if (typeof budget !== 'number' || !Number.isInteger(budget) || budget <= 0) problems.push('creditBudget is not a whole number of credits');
  else {
    if (!mentionsNumber(card, budget)) problems.push(`the card does not show the credit budget ${budget}`);
    if (typeof estimate !== 'number' || estimate < 0) problems.push('estimatedCredits is missing');
    else if (estimate > budget) problems.push(`the estimate of ${estimate} credits is above the budget of ${budget}`);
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

function main(argv: string[]): number {
  const options: {draft: boolean; expected: Expected} = {draft: false, expected: {}};
  let file: string | null = null;
  for (let at = 0; at < argv.length; at++) {
    const arg = argv[at]!;
    const value = (): string => {
      const next = argv[++at];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === '--draft') options.draft = true;
    else if (arg === '--week') options.expected.week = value();
    else if (arg === '--topics') options.expected.topics = value().split(',').map((topic) => topic.trim()).filter(Boolean);
    else if (arg === '--owner-slot') options.expected.ownerSlot = value();
    else if (arg === '--credits') options.expected.credits = Number(value());
    else if (!arg.startsWith('--')) file = arg;
    else throw new Error(`unknown option ${arg}`);
  }
  const text = fs.readFileSync(file ?? 0, 'utf8');
  let approval: unknown;
  try {
    approval = JSON.parse(text);
  } catch {
    console.log('the input is not JSON: pass the answer of GET /api/approvals/APPROVAL_ID');
    return 1;
  }
  const problems = checkWeekApproval(approval, options);
  if (problems.length > 0) {
    for (const problem of problems) console.log(problem);
    return 1;
  }
  const payload = (approval as {payload: Record<string, unknown>}).payload;
  console.log(`ok: week ${String(payload.weekStarting)}, topics ${(payload.topics as string[]).join(', ')}, budget ${String(payload.creditBudget)} credits${options.draft ? ' (draft)' : ''}`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
