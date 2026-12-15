/**
 * Planning a week: which topic goes out on which day, in which languages, at
 * what time, and under which file names. Pure functions of the curriculum,
 * the ledger, the other weeks and the clock, so the plan can be tested and
 * shown before anything is made.
 */
import {LANGUAGES, isLanguage, type Language} from '../core/languages';
import {episodeNumber, isCovered, type Curriculum, type Ledger, type ManualPost, type OwnVideo, type Topic} from '../pipeline/topics';
import {isPosted, publishDays, sortSlots, type Manifest, type Slot} from './manifest';
import {dayTimes, reservationFor, type Schedule} from './settings';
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

/** A day and the video's number that day as text that sorts in the order they come: "2026-12-07#1". */
const dayOrder = (date: LocalDate, index: number): string => `${date}#${index}`;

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
    storyboardLanguageSha256: null,
    template: null,
    burnCaptions: false,
    cast: null,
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
 * the topic back, so a week the owner did not get to leaves no hole in the
 * series, and so does a slot kept free for the owner's own video.
 */
export function holdsTopic(slot: Slot, now: Date): 'posted' | 'pending' | 'skipped' | null {
  if (isPosted(slot.status)) return 'posted';
  if (slot.status === 'skipped') return 'skipped';
  if (slot.status === 'missed' || slot.status === 'reserved') return null;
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
  /** Topic ids to place first, in this order. In a week planned already they take a day the owner skipped. */
  overrides: readonly string[];
  /** Videos the owner posted on a topic themselves (content/own-videos.json): that topic is done in that language, as if published. */
  ownVideos?: readonly OwnVideo[];
  /** Videos of the series handed to the owner to upload by hand (content/manual-posts.json): published in their language, as the ledger's are. */
  manualPosts?: readonly ManualPost[];
  now: Date;
};

export type Plan = {
  manifest: Manifest;
  added: Slot[];
  notes: string[];
  /** Days and channels left empty because every topic is published or planned there. */
  unfilled: Array<{date: LocalDate; index: number; languages: Language[]}>;
  /** Per language of the run, how many topics of the curriculum are still free for later weeks. */
  topicsLeft: Partial<Record<Language, number>>;
};

const languageNames = (languages: readonly Language[]): string => languages.join(', ');

type Candidate = {topic: Topic; kind: 'sticky' | 'carried' | 'override' | 'curriculum'};

/**
 * Plan a week: give every channel one topic per video of the day.
 *
 * Normally a topic goes out on one day in every language. Each channel is
 * filled on its own, though, and keeps the order of the curriculum: a topic
 * that one channel still lacks while the series has given it a day on another
 * (its video there was missed or failed, or that day was kept free for the
 * owner) takes that channel's next day, while the other channels go on with the
 * next topic. That carried topic also comes before the topics the owner listed
 * for the week, on that channel only; the listed topics follow it in their
 * order. So no channel is left without a video and none loses a topic: a
 * channel falls one more topic behind the others for every slot it misses or
 * keeps free. Viewers never see it, as each language is a channel of its own.
 */
export function planWeek(input: PlanInput): Plan {
  const {week, schedule, curriculum, ledger, now} = input;
  const languages = LANGUAGES.filter((language) => input.languages.includes(language));
  const dates = [...(input.dates ?? weekDates(week, schedule.weekStartsOn))].sort();
  const allDates = weekDates(week, schedule.weekStartsOn);
  const notes: string[] = [];
  let existing = [...(input.existing?.slots ?? [])];
  const replaced = [...(input.existing?.replaced ?? [])];
  const byId = new Map(curriculum.topics.map((topic) => [topic.id, topic]));

  for (const date of dates) {
    if (!allDates.includes(date)) throw new Error(`${date} is not in week ${week} (${allDates[0]} to ${allDates[6]})`);
  }
  for (const id of input.overrides) {
    if (!byId.has(id)) throw new Error(`The topic "${id}" asked for in week ${week} is not in content/curriculum.json. Check the spelling, or add the topic to the curriculum first.`);
  }

  // Who holds each topic and language elsewhere, and the earliest day the series gave each topic on some channel (posted
  // there, by the publish job or by the owner's hand, waiting for its time or for the owner, or skipped by the owner; the
  // owner's own videos are not the series').
  const holders = new Map<string, Array<'posted' | 'pending' | 'skipped'>>();
  const shownAt = new Map<string, string>();
  const show = (topicId: string, at: string): void => {
    const known = shownAt.get(topicId);
    if (known === undefined || at < known) shownAt.set(topicId, at);
  };
  const handed = input.manualPosts ?? [];
  for (const entry of [...ledger.published, ...handed]) show(entry.topicId, '');
  for (const manifest of input.otherWeeks) {
    if (manifest.week === week) continue;
    for (const slot of [...manifest.slots, ...manifest.replaced]) {
      const held = holdsTopic(slot, now);
      if (held === null) continue;
      show(slot.topicId, dayOrder(slot.date, slot.index));
      const key = `${slot.topicId}/${slot.language}`;
      holders.set(key, [...(holders.get(key) ?? []), held]);
    }
  }
  for (const slot of [...existing, ...replaced]) if (holdsTopic(slot, now) !== null) show(slot.topicId, dayOrder(slot.date, slot.index));
  const inThisWeek = new Set([...existing, ...replaced].map((slot) => `${slot.topicId}/${slot.language}`));
  const own = input.ownVideos ?? [];
  /** Languages this topic can still be planned in. An override may take back a topic that was skipped or missed elsewhere, never one that is posted (handed over included) or pending, or that the owner covered with a video of their own. */
  const freeLanguages = (topicId: string, override: boolean): Language[] =>
    languages.filter((language) => {
      const key = `${topicId}/${language}`;
      if (isCovered(ledger, own, topicId, language, handed) || inThisWeek.has(key)) return false;
      const held = holders.get(key) ?? [];
      return override ? !held.some((kind) => kind === 'posted' || kind === 'pending') : held.length === 0;
    });

  const added: Slot[] = [];
  const tooSoon = (date: LocalDate, index: number, language: Language): boolean => {
    const time = dayTimes(schedule, language)[index - 1]!;
    return zonedTimeToUtc(date, time, schedule.timezone).getTime() - now.getTime() < PLAN_LEAD_MS;
  };
  const at = (date: LocalDate, index: number, language: Language): Slot | undefined =>
    existing.find((slot) => slot.date === date && slot.index === index && slot.language === language);

  const overrides: Candidate[] = [...new Set(input.overrides)].map((id) => ({topic: byId.get(id)!, kind: 'override'}));
  const curriculumCandidates: Candidate[] = curriculum.topics.map((topic) => ({topic, kind: 'curriculum'}));
  const placedOverrides = new Map<string, Language[]>();
  const unfilled: Plan['unfilled'] = [];
  const exhausted = new Set<Language>();

  for (const date of dates) {
    for (let index = 1; index <= schedule.perChannelPerDay; index++) {
      // The channels with no video at this time yet, and those whose video the owner skipped (only the owner's own topics take those).
      const open: Language[] = [];
      const skipped: Language[] = [];
      let waiting = 0;
      for (const language of languages) {
        if (reservationFor(schedule, date, index, language)) continue;
        const there = at(date, index, language);
        if (there && there.status !== 'skipped') continue;
        if (tooSoon(date, index, language)) continue;
        if (there) skipped.push(language);
        else open.push(language);
        waiting++;
      }
      const freeHere = languages.filter((language) => !reservationFor(schedule, date, index, language) && !at(date, index, language));
      if (waiting === 0) {
        if (freeHere.length > 0 && existing.every((slot) => slot.date !== date || slot.index !== index)) {
          notes.push(`${shortDay(date)}${schedule.perChannelPerDay > 1 ? ` video ${index}` : ''}: its time is too close or has passed; nothing is planned for it.`);
        }
        continue;
      }

      // The topics already at this time first, so a channel added later gets the same topic as the others; then a topic a
      // channel lacks (below), then the owner's, then the curriculum.
      const sticky: Candidate[] = [];
      for (const slot of existing.filter((entry) => entry.date === date && entry.index === index && entry.status !== 'skipped')) {
        const topic = byId.get(slot.topicId);
        if (!topic) {
          if (!notes.some((note) => note.includes(`"${slot.topicId}" is no longer in the curriculum`))) {
            notes.push(`${shortDay(date)}: the topic "${slot.topicId}" is no longer in the curriculum; its slots are left as they are.`);
          }
          continue;
        }
        if (!sticky.some((candidate) => candidate.topic.id === topic.id)) sticky.push({topic, kind: 'sticky'});
      }

      // A topic the series gave an earlier day on another channel, which a channel still lacks (missed or failed there, or
      // its day kept free for the owner), comes before the owner's list on that channel only: that channel keeps the order
      // of the curriculum, and the list follows. Without a list the curriculum order alone gives each channel the earliest
      // topic it lacks.
      const here = dayOrder(date, index);
      const carried: Candidate[] =
        overrides.length > 0 ? curriculumCandidates.filter(({topic}) => (shownAt.get(topic.id) ?? here) < here).map(({topic}) => ({topic, kind: 'carried'})) : [];

      for (const candidate of [...sticky, ...carried, ...overrides, ...curriculumCandidates]) {
        const pool = candidate.kind === 'override' ? [...open, ...skipped] : open;
        if (pool.length === 0) {
          if (candidate.kind === 'curriculum') break;
          continue;
        }
        const free = freeLanguages(candidate.topic.id, candidate.kind === 'sticky' || candidate.kind === 'override').filter((language) => pool.includes(language));
        if (free.length === 0) continue;
        for (const language of free) {
          const old = at(date, index, language);
          if (old) {
            // A skipped video's day given to the owner's topic: the skip is kept on record, so its topic stays out of later weeks.
            existing = existing.filter((slot) => slot !== old);
            replaced.push(old);
            skipped.splice(skipped.indexOf(language), 1);
          } else {
            open.splice(open.indexOf(language), 1);
          }
          added.push(newSlot({date, index, language, topic: candidate.topic, episode: episodeNumber(curriculum, candidate.topic.id), schedule}));
          inThisWeek.add(`${candidate.topic.id}/${language}`);
          show(candidate.topic.id, here);
        }
        if (candidate.kind === 'sticky') notes.push(`${shortDay(date)}: added ${languageNames(free)} to "${candidate.topic.title}".`);
        if (candidate.kind === 'override') {
          placedOverrides.set(candidate.topic.id, [...(placedOverrides.get(candidate.topic.id) ?? []), ...free]);
          const taken = replaced.filter((slot) => slot.date === date && slot.index === index && free.includes(slot.language));
          if (taken.length > 0) notes.push(`${shortDay(date)}: "${candidate.topic.title}" takes the place of the skipped "${taken[0]!.title}" in ${languageNames(taken.map((slot) => slot.language))}.`);
        }
      }

      if (open.length > 0) {
        unfilled.push({date, index, languages: [...open]});
        const fresh = open.filter((language) => !exhausted.has(language));
        if (fresh.length > 0) {
          notes.push(`Every topic in content/curriculum.json is published or planned in ${languageNames(fresh)}: ${shortDay(date)} and the days after it have nothing to make there. Add topics to the curriculum.`);
          for (const language of fresh) exhausted.add(language);
        }
      }
    }
  }

  for (const {topic} of overrides) {
    const placed = placedOverrides.get(topic.id) ?? [];
    const stillFree = freeLanguages(topic.id, true);
    const skippedHere = existing.filter((slot) => slot.topicId === topic.id && slot.status === 'skipped').map((slot) => slot.language);
    const inWeek = languages.some((language) => inThisWeek.has(`${topic.id}/${language}`));
    if (stillFree.length > 0 && placed.length > 0) {
      // Out on another channel this week, so a channel that lacks it shows it on its next days, in order: nothing to do.
      notes.push(
        `"${topic.id}" goes out in ${languageNames(stillFree)} in a later week: ${stillFree.length === 1 ? 'that channel has' : 'those channels have'} fewer free days this week than the list has topics (a day kept free for you, or a topic ${stillFree.length === 1 ? 'it' : 'they'} lacked shown first), and the rest of the list follows there on the next days, in order.`,
      );
    } else if (stillFree.length > 0) {
      notes.push(
        `"${topic.id}" was asked for, but week ${week} has no free day for it in ${languageNames(stillFree)}: every day there has a video that is made, planned or on YouTube, or is too close. ` +
          'Skip a day\'s video (npm run yts -- week skip <day>) and run the weekly job again to put it there, or list it for a later week.',
      );
    } else if (placed.length === 0 && skippedHere.length > 0) {
      notes.push(`"${topic.id}" was asked for, but it is in week ${week} already and was skipped in ${languageNames(skippedHere)}. To have that video posted after all, move its .mp4 back to Approved.`);
    } else if (placed.length === 0 && !inWeek) {
      notes.push(`"${topic.id}" was asked for, but it is already published or planned in ${languageNames(languages)}; it was left out.`);
    }
  }

  const topicsLeft: Plan['topicsLeft'] = {};
  for (const language of languages) topicsLeft[language] = curriculum.topics.filter((topic) => freeLanguages(topic.id, false).includes(language)).length;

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
    replaced: sortSlots(replaced),
  };
  return {manifest, added, notes, unfilled, topicsLeft};
}

// ---------------------------------------------------------------------------
// The weeks after: when a channel that runs behind shows a topic
// ---------------------------------------------------------------------------

/** How many weeks after the one being made are planned ahead to find a topic's day: half a year. */
export const FORECAST_WEEKS = 26;

export type ForecastInput = {
  /** The week being made, as planned. */
  manifest: Manifest;
  schedule: Schedule;
  /** Every language the channels publish in: a later Friday run plans them all. */
  languages: readonly Language[];
  curriculum: Curriculum;
  ledger: Ledger;
  /** The records of the other weeks. */
  otherWeeks: readonly Manifest[];
  /** The topics listed for a later week (content/weeks/overrides.json). */
  overridesFor: (week: string) => readonly string[];
  ownVideos?: readonly OwnVideo[];
  manualPosts?: readonly ManualPost[];
  now: Date;
  /** How many weeks to plan ahead at most; FORECAST_WEEKS by default. */
  weeks?: number;
};

/**
 * The days the coming weeks will most likely give a topic in the languages that
 * no week gives it yet: the weeks after `manifest`'s planned ahead, in memory,
 * as their Friday runs would plan them if everything planned so far goes out.
 *
 * A channel that runs behind the others, because it keeps a day free for the
 * owner or missed a video, shows a topic in a later week than they do, and
 * falls further behind every week it keeps a day free. A narration is cast for
 * the day its video is published, and is written when the topic first goes out
 * on any channel; this is the day it will be published on the channel that is
 * behind. The answer can still change: a later list of topics, a missed or
 * skipped video.
 *
 * Returns a lookup that plans only as many weeks ahead as it is asked to, once
 * for every topic of a run. A language that no week within `weeks` would give
 * the topic (a topic skipped there, or past the end of the curriculum) is left
 * out.
 */
export function forecastDays(input: ForecastInput): (topicId: string, languages: readonly Language[]) => Partial<Record<Language, LocalDate>> {
  const limit = input.weeks ?? FORECAST_WEEKS;
  const ahead: Manifest[] = [];
  let ended = false;
  const planNext = (): boolean => {
    if (ended || ahead.length >= limit) return false;
    const last = ahead.at(-1) ?? input.manifest;
    const week = weekLabel(addDays(weekDates(last.week, input.schedule.weekStartsOn)[0]!, 7), input.schedule.weekStartsOn);
    try {
      const plan = planWeek({
        week,
        schedule: input.schedule,
        languages: input.languages,
        curriculum: input.curriculum,
        ledger: input.ledger,
        otherWeeks: [input.manifest, ...input.otherWeeks.filter((other) => other.week !== week), ...ahead],
        existing: input.otherWeeks.find((other) => other.week === week) ?? null,
        overrides: input.overridesFor(week),
        ownVideos: input.ownVideos,
        manualPosts: input.manualPosts,
        now: input.now,
      });
      ahead.push(plan.manifest);
      // Nothing new, and no topic left on any channel: the curriculum has run out.
      if (plan.added.length === 0 && Object.values(plan.topicsLeft).every((left) => left === 0)) ended = true;
      return true;
    } catch {
      // A later week its own run could not plan either (a listed topic left the curriculum); that run says why.
      ended = true;
      return false;
    }
  };
  return (topicId, languages) => {
    const found: Partial<Record<Language, LocalDate>> = {};
    for (let index = 0; languages.some((language) => found[language] === undefined); index++) {
      if (index >= ahead.length && !planNext()) break;
      const days = publishDays(topicId, [ahead[index]!]);
      for (const language of languages) found[language] ??= days[language];
    }
    for (const language of languages) if (found[language] === undefined) delete found[language];
    return found;
  };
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
