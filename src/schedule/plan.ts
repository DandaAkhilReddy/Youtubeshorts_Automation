/**
 * Planning a week: which topic goes out on which day, in which languages, at
 * what time, and under which file names. Pure functions of the curriculum,
 * the ledger, the other weeks and the clock, so the plan can be tested and
 * shown before anything is made.
 */
import {LANGUAGES, isLanguage, type Language} from '../core/languages';
import {episodeNumber, isPublished, type Curriculum, type Ledger, type Topic} from '../pipeline/topics';
import {isPosted, sortSlots, type Manifest, type Slot} from './manifest';
import {dayTimes, type Schedule} from './settings';
import {WEEKDAYS, WEEKDAY_SHORT, addDays, daysBetween, isDate, shortDay, todayIn, weekDates, weekLabel, weekStartOf, weekdayShort, zonedTimeToUtc, type LocalDate} from './time';

/** A slot is only planned when its time is at least this far away: enough to make it and for the owner to look at it. */
export const PLAN_LEAD_MS = 3 * 3_600_000;

/** The week that contains today, on the owner's clocks. */
export const currentWeek = (now: Date, schedule: Pick<Schedule, 'timezone' | 'weekStartsOn'>): string =>
  weekLabel(weekStartOf(todayIn(schedule.timezone, now), schedule.weekStartsOn), schedule.weekStartsOn);

/** The week after the current one: what Friday's production makes. */
export const comingWeek = (now: Date, schedule: Pick<Schedule, 'timezone' | 'weekStartsOn'>): string =>
  weekLabel(addDays(weekStartOf(todayIn(schedule.timezone, now), schedule.weekStartsOn), 7), schedule.weekStartsOn);

/**
 * The week the owner is most likely asking about: in the last three days of a
 * week (the weekend review) the coming one, otherwise the current one.
 */
export function reviewWeek(now: Date, schedule: Pick<Schedule, 'timezone' | 'weekStartsOn'>): string {
  const today = todayIn(schedule.timezone, now);
  const intoWeek = daysBetween(weekStartOf(today, schedule.weekStartsOn), today);
  return intoWeek >= 4 ? comingWeek(now, schedule) : currentWeek(now, schedule);
}

export const slotId = (date: LocalDate, index: number, language: Language): string => `${date}-${index}-${language}`;

/**
 * A title as a file name that OneDrive, SharePoint, Windows and a phone all
 * accept: the characters they refuse become spaces.
 */
export function safeTitle(title: string): string {
  const cleaned = title
    .normalize('NFC')
    .replace(/[\\/:*?"<>|#%\u0000-\u001f]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.\s]+$/u, '');
  return cleaned.length > 0 ? cleaned.slice(0, 80).trim() : 'Untitled';
}

/** "2026-12-01 Tue 1 EN Load Balancing": sorts by date on a phone and says what it is. */
export const baseName = (date: LocalDate, index: number, language: Language, title: string): string =>
  `${date} ${weekdayShort(date)} ${index} ${language.toUpperCase()} ${safeTitle(title)}`;

export function newSlot(input: {date: LocalDate; index: number; language: Language; topic: Topic; episode: number | null; schedule: Schedule}): Slot {
  const {date, index, language, topic, episode, schedule} = input;
  const time = dayTimes(schedule, language)[index - 1];
  if (time === undefined) throw new Error(`schedule.publishAt.${language} has no time for video ${index} of the day`);
  return {
    id: slotId(date, index, language),
    date,
    index,
    time,
    publishAt: zonedTimeToUtc(date, time, schedule.timezone).toISOString(),
    language,
    topicId: topic.id,
    title: topic.title,
    episode,
    baseName: baseName(date, index, language, topic.title),
    status: 'planned',
    metadata: null,
    videoSha256: null,
    storyboardSha256: null,
    template: null,
    narrated: false,
    hasCaptions: false,
    producedAt: null,
    attempts: 0,
    lastError: null,
    approvedAt: null,
    videoId: null,
    url: null,
    channelId: null,
    uploadedAt: null,
    checkedAt: null,
  };
}

/**
 * Whether a slot of another week still holds its topic. A posted video holds
 * it for good, and so does a skip: the owner said no, and only the owner's own
 * list brings the topic back. A video waiting for its time or for the owner
 * holds it too. A slot whose time passed without a post or a decision gives
 * the topic back, so a week the owner did not get to leaves no hole in the series.
 */
export function holdsTopic(slot: Slot, now: Date): 'posted' | 'pending' | 'skipped' | null {
  if (isPosted(slot.status)) return 'posted';
  if (slot.status === 'skipped') return 'skipped';
  if (slot.status === 'missed') return null;
  if (Date.parse(slot.publishAt) <= now.getTime()) return null;
  return 'pending';
}

export type PlanInput = {
  week: string;
  schedule: Schedule;
  languages: readonly Language[];
  curriculum: Curriculum;
  ledger: Ledger;
  /** The manifests of every other week, to leave out what is planned there. */
  otherWeeks: readonly Manifest[];
  /** What this week already holds, or null for a new week. */
  existing: Manifest | null;
  /** The days to fill; all seven when left out. */
  dates?: readonly LocalDate[];
  /** Topic ids to place first, in this order. */
  overrides: readonly string[];
  now: Date;
};

export type Plan = {manifest: Manifest; added: Slot[]; notes: string[]};

const languageNames = (languages: readonly Language[]): string => languages.join(', ');

export function planWeek(input: PlanInput): Plan {
  const {week, schedule, curriculum, ledger, now} = input;
  const languages = LANGUAGES.filter((language) => input.languages.includes(language));
  const dates = [...(input.dates ?? weekDates(week, schedule.weekStartsOn))].sort();
  const allDates = weekDates(week, schedule.weekStartsOn);
  const notes: string[] = [];
  const existing = input.existing?.slots ?? [];
  const byId = new Map(curriculum.topics.map((topic) => [topic.id, topic]));

  for (const date of dates) {
    if (!allDates.includes(date)) throw new Error(`${date} is not in week ${week} (${allDates[0]} to ${allDates[6]})`);
  }
  for (const id of input.overrides) {
    if (!byId.has(id)) throw new Error(`The topic "${id}" asked for in week ${week} is not in content/curriculum.json. Check the spelling, or add the topic to the curriculum first.`);
  }

  // Who holds each topic and language elsewhere.
  const holders = new Map<string, Array<'posted' | 'pending' | 'skipped'>>();
  for (const manifest of input.otherWeeks) {
    if (manifest.week === week) continue;
    for (const slot of manifest.slots) {
      const held = holdsTopic(slot, now);
      if (held === null) continue;
      const key = `${slot.topicId}/${slot.language}`;
      holders.set(key, [...(holders.get(key) ?? []), held]);
    }
  }
  const inThisWeek = new Set(existing.map((slot) => `${slot.topicId}/${slot.language}`));
  /** Languages this topic can still be planned in. An override may take back a topic that was skipped or missed elsewhere, never one that is posted or pending. */
  const freeLanguages = (topicId: string, override: boolean): Language[] =>
    languages.filter((language) => {
      const key = `${topicId}/${language}`;
      if (isPublished(ledger, topicId, language) || inThisWeek.has(key)) return false;
      const held = holders.get(key) ?? [];
      return override ? !held.some((kind) => kind === 'posted' || kind === 'pending') : held.length === 0;
    });

  const added: Slot[] = [];
  const tooSoon = (date: LocalDate, index: number, language: Language): boolean => {
    const time = dayTimes(schedule, language)[index - 1]!;
    return zonedTimeToUtc(date, time, schedule.timezone).getTime() - now.getTime() < PLAN_LEAD_MS;
  };
  const place = (topic: Topic, date: LocalDate, index: number, wanted: readonly Language[]): Language[] => {
    const placed: Language[] = [];
    for (const language of wanted) {
      if (tooSoon(date, index, language)) continue;
      added.push(newSlot({date, index, language, topic, episode: episodeNumber(curriculum, topic.id), schedule}));
      inThisWeek.add(`${topic.id}/${language}`);
      placed.push(language);
    }
    return placed;
  };

  // Positions already given a topic: add the languages of this run that they lack.
  for (const date of dates) {
    for (let index = 1; index <= schedule.perChannelPerDay; index++) {
      const there = existing.filter((slot) => slot.date === date && slot.index === index);
      if (there.length === 0) continue;
      const topic = byId.get(there[0]!.topicId);
      if (!topic) {
        notes.push(`${shortDay(date)}: the topic "${there[0]!.topicId}" is no longer in the curriculum; its slots are left as they are.`);
        continue;
      }
      const missing = freeLanguages(topic.id, true).filter((language) => !there.some((slot) => slot.language === language));
      const placed = place(topic, date, index, missing);
      if (placed.length > 0) notes.push(`${shortDay(date)}: added ${languageNames(placed)} to "${topic.title}".`);
    }
  }

  // Free positions, in order, take the next topics: the owner's list first, then the curriculum.
  const positions: Array<{date: LocalDate; index: number}> = [];
  for (const date of dates) {
    for (let index = 1; index <= schedule.perChannelPerDay; index++) {
      if (existing.some((slot) => slot.date === date && slot.index === index)) continue;
      if (languages.every((language) => tooSoon(date, index, language))) {
        notes.push(`${shortDay(date)}${schedule.perChannelPerDay > 1 ? ` video ${index}` : ''}: its time is too close or has passed; nothing is planned for it.`);
        continue;
      }
      positions.push({date, index});
    }
  }

  const candidates: Array<{topic: Topic; override: boolean}> = [
    ...input.overrides.map((id) => ({topic: byId.get(id)!, override: true})),
    ...curriculum.topics.map((topic) => ({topic, override: false})),
  ];
  for (const id of new Set(input.overrides)) {
    if (freeLanguages(id, true).length === 0 && !existing.some((slot) => slot.topicId === id)) {
      notes.push(`"${id}" was asked for, but it is already published or planned in ${languageNames(languages)}; it was left out.`);
    }
  }
  // A topic goes out on one day in every language, so one that this week already holds is not placed a second time.
  const used = new Set(existing.map((slot) => slot.topicId));
  for (const position of positions) {
    let placed = false;
    for (const {topic, override} of candidates) {
      if (used.has(topic.id)) continue;
      const free = freeLanguages(topic.id, override);
      if (free.length === 0) continue;
      // A topic whose languages are all too close at this position stays available for a later one.
      if (place(topic, position.date, position.index, free).length === 0) continue;
      used.add(topic.id);
      placed = true;
      break;
    }
    if (!placed) {
      notes.push(`Every topic in content/curriculum.json is published or planned in ${languageNames(languages)}: ${shortDay(position.date)} and the days after it have nothing to make. Add topics to the curriculum.`);
      break;
    }
  }

  const stamp = now.toISOString();
  const manifest: Manifest = {
    version: 1,
    week,
    timezone: schedule.timezone,
    weekStartsOn: schedule.weekStartsOn,
    firstDay: allDates[0]!,
    lastDay: allDates[6]!,
    createdAt: input.existing?.createdAt ?? stamp,
    updatedAt: stamp,
    slots: sortSlots([...existing, ...added]),
  };
  return {manifest, added, notes};
}

// ---------------------------------------------------------------------------
// Naming days and slots on the command line
// ---------------------------------------------------------------------------

const WEEKDAY_NAMES = new Map<string, number>([
  ...WEEKDAYS.map((name, index) => [name, index] as const),
  ...WEEKDAY_SHORT.map((name, index) => [name.toLowerCase(), index] as const),
]);

/**
 * The dates of a week that a "days" option names: empty for all seven, a
 * number for the first so many, or a list of weekdays and dates, with ranges
 * ("mon-wed,sat", "2026-12-01").
 */
export function parseDays(spec: string | undefined, week: string, schedule: Schedule): LocalDate[] {
  const dates = weekDates(week, schedule.weekStartsOn);
  const text = (spec ?? '').trim().toLowerCase();
  if (text === '' || text === 'all') return dates;
  if (/^\d+$/.test(text)) {
    const count = Number(text);
    if (count < 1 || count > 7) throw new Error(`days "${spec}": a number of days is 1 to 7`);
    return dates.slice(0, count);
  }
  const position = (item: string): number => {
    const named = WEEKDAY_NAMES.get(item);
    if (named !== undefined) {
      const found = dates.findIndex((date) => weekdayShort(date).toLowerCase() === WEEKDAY_SHORT[named]!.toLowerCase());
      return found;
    }
    if (isDate(item)) {
      const found = dates.indexOf(item);
      if (found < 0) throw new Error(`days "${spec}": ${item} is not in week ${week} (${dates[0]} to ${dates[6]})`);
      return found;
    }
    throw new Error(`days "${spec}": "${item}" is not a weekday (mon, tue, ...) or a date (YYYY-MM-DD)`);
  };
  const chosen = new Set<number>();
  for (const part of text.split(',').map((item) => item.trim()).filter(Boolean)) {
    const range = /^([a-z]+)-([a-z]+)$/.exec(part);
    if (range) {
      const [from, to] = [position(range[1]!), position(range[2]!)];
      if (to < from) throw new Error(`days "${spec}": the range ${part} runs backwards through the week`);
      for (let index = from; index <= to; index++) chosen.add(index);
    } else {
      chosen.add(position(part));
    }
  }
  return [...chosen].sort((a, b) => a - b).map((index) => dates[index]!);
}

/**
 * The slots that a list of selectors names. A selector is "all", a slot id
 * ("2026-12-01-1-en"), a date, a weekday ("tue"), a language ("hi"), a topic
 * id, or several of these joined with "/" to mean all of them at once
 * ("tue/en", "load-balancing/hi").
 */
export function selectSlots(manifest: Manifest, selectors: readonly string[]): Slot[] {
  if (selectors.length === 0) throw new Error('Name the videos: a slot id, a date, a weekday, a language, a topic id, or "all".');
  const chosen = new Set<string>();
  for (const selector of selectors) {
    const parts = selector.trim().toLowerCase().split('/').filter(Boolean);
    const matching = manifest.slots.filter((slot) =>
      parts.every((part) => {
        if (part === 'all') return true;
        if (part === slot.id) return true;
        if (isDate(part)) return slot.date === part;
        const weekday = WEEKDAY_NAMES.get(part);
        if (weekday !== undefined) return weekdayShort(slot.date).toLowerCase() === WEEKDAY_SHORT[weekday]!.toLowerCase();
        if (isLanguage(part)) return slot.language === part;
        return slot.topicId === part;
      }),
    );
    if (matching.length === 0) {
      const known = parts.every((part) => part === 'all' || isDate(part) || WEEKDAY_NAMES.has(part) || isLanguage(part) || manifest.slots.some((slot) => slot.id === part || slot.topicId === part));
      throw new Error(
        `"${selector}" ${known ? 'names no video of' : 'is not a slot, day, language or topic of'} week ${manifest.week}. ` +
          `Its videos: ${manifest.slots.map((slot) => slot.id).join(', ') || 'none'}.`,
      );
    }
    for (const slot of matching) chosen.add(slot.id);
  }
  return manifest.slots.filter((slot) => chosen.has(slot.id));
}
