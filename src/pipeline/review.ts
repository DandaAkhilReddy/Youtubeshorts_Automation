/**
 * The owner's weekend review, from a terminal or through Claude: see the week,
 * approve videos, skip videos. Approving and skipping move the files in
 * storage exactly as the owner would on a phone, so both ways of deciding mean
 * the same thing, and the publish job only ever looks at the folders.
 */
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {isPosted, listWeeks, loadAllManifests, type Manifest, type Slot, type SlotStatus} from '../schedule/manifest';
import {reviewWeek, selectSlots} from '../schedule/plan';
import {reservationFor, type Schedule} from '../schedule/settings';
import {PUBLISH_EVERY_HOURS, formatWeekStatus, ownersSlots, reconcile, slotLabel, statusText, weekView, type OwnersSlot} from '../schedule/state';
import {isDate, parseWeek, todayIn} from '../schedule/time';
import {openStorage, signInAge} from '../storage/index';
import type {Storage} from '../storage/types';
import type {Config} from './config';
import {loadCurriculum, loadLedger, loadOwnVideos, saveOwnVideos, type OwnVideo} from './topics';
import {moveSlotFiles, openWeek, saveWeek, scanWeek} from './weekStore';

export type ReviewDeps = {
  openStorage: (config: Config) => Storage;
  env: NodeJS.ProcessEnv;
};

export type ReviewOptions = {
  config: Config;
  /** "2026-W49"; by default the week being reviewed (the coming one from the last three days of a week). */
  week: string | null;
  now?: () => Date;
  log?: (line: string) => void;
  deps?: Partial<ReviewDeps>;
};

function setup(options: ReviewOptions) {
  const now = (options.now ?? (() => new Date()))();
  const deps: ReviewDeps = {openStorage: (cfg) => openStorage(cfg, {env: deps.env}), env: process.env, ...options.deps};
  const week = options.week ?? reviewWeek(now, options.config.schedule);
  parseWeek(week);
  const log = options.log ?? (() => undefined);
  return {now, deps, week, log};
}

const noPlan = (week: string): string => {
  const weeks = listWeeks();
  return `There is no plan for week ${week}. ${weeks.length > 0 ? `Weeks with a plan: ${weeks.join(', ')}.` : 'No week has a plan yet: the weekly job (npm run yts -- week produce) makes one.'}`;
};

export type WeekStatus = {
  week: string;
  manifest: Manifest | null;
  text: string;
  warnings: string[];
  /** The slots of the week kept free for the owner's own videos, as README.txt lists them, with what became of a video uploaded there before. */
  reserved: OwnersSlot[];
};

/** The week as storage shows it now. Changes nothing. When storage cannot be read, the last recorded state, saying so. */
export async function weekStatus(options: ReviewOptions): Promise<WeekStatus> {
  const {now, deps, week, log} = setup(options);
  const warnings: string[] = [];
  let storage: Storage | null = null;
  try {
    storage = deps.openStorage(options.config);
  } catch (error) {
    warnings.push(`Could not open the storage, so this is the last recorded state: ${(error as Error).message.split('\n')[0]}`);
  }
  let manifest: Manifest | null;
  try {
    manifest = await openWeek(week, storage, log);
    if (manifest && storage) {
      const result = reconcile(manifest, {seen: await scanWeek(storage, week), ledger: loadLedger(), now, minLeadMinutes: options.config.schedule.minLeadMinutes, reserved: options.config.schedule.reserved});
      manifest = result.manifest;
      warnings.push(...result.warnings);
    }
  } catch (error) {
    warnings.push(`Could not read the storage, so this is the last recorded state: ${(error as Error).message.split('\n')[0]}`);
    manifest = await openWeek(week, null, log);
  }
  const age = signInAge(options.config, deps.env, now);
  if (age?.message) warnings.push(age.message);
  if (!manifest) return {week, manifest: null, text: noPlan(week), warnings, reserved: []};
  const reserved = ownersSlots(manifest, weekView(options.config), now);
  const waiting = manifest.slots.filter((slot) => slot.status === 'review').length;
  const text = [
    formatWeekStatus(manifest, now, weekView(options.config)),
    '',
    waiting > 0
      ? `${waiting} video${waiting === 1 ? '' : 's'} wait${waiting === 1 ? 's' : ''} for a decision. Approve: npm run yts -- week approve <ids|day|language|topic|all> --week ${week}. Skip: ... week skip ... Or move the .mp4 files in ${storage?.where ?? 'storage'}/${week}.`
      : 'Nothing waits for a decision.',
    ...warnings.map((warning) => `warning: ${warning}`),
  ].join('\n');
  return {week, manifest, text, warnings, reserved};
}

export type Decision = 'approve' | 'skip';

export type DecisionResult = {
  week: string;
  changed: Array<{slotId: string; label: string; from: SlotStatus; to: SlotStatus}>;
  unchanged: Array<{slotId: string; label: string; why: string}>;
  notes: string[];
  manifest: Manifest;
  text: string;
};

/** Why a slot cannot take this decision, or null when it can. */
function refusal(slot: Slot, decision: Decision, now: Date, schedule: Pick<Schedule, 'minLeadMinutes' | 'reserved'>): string | null {
  const reservation = reservationFor(schedule, slot.date, slot.index, slot.language);
  if (isPosted(slot.status)) {
    // Until its time the folder decides, also for a video on YouTube: the publish job takes it off its schedule, or puts it back.
    // In a slot kept free for the owner it only comes off: the publish job takes such a video off whatever its folder says.
    const lead = schedule.minLeadMinutes * 60_000;
    if (slot.status === 'scheduled' && decision === 'skip' && Date.parse(slot.publishAt) > now.getTime()) return null;
    if (slot.status === 'withdrawn' && decision === 'approve' && reservation) {
      return `the slot is kept free for ${reservation.note} (schedule.reserved in config/channel.json): a video taken off its schedule there is not scheduled again while it is`;
    }
    if (slot.status === 'withdrawn' && decision === 'approve' && Date.parse(slot.publishAt) - lead > now.getTime()) return null;
    if (slot.status === 'withdrawn' && decision === 'skip') return 'already taken off its schedule; it stays private on YouTube';
    if (slot.status === 'scheduled' && decision === 'approve' && reservation && Date.parse(slot.publishAt) > now.getTime()) {
      return `already on YouTube (${slot.url}), and its slot is kept free for ${reservation.note} (schedule.reserved in config/channel.json): the next publish run takes it off its schedule, whatever its folder`;
    }
    if (slot.status === 'scheduled' && decision === 'approve') return `already on YouTube: ${slot.url}`;
    return `already on YouTube (${slot.url}) and its time has passed; only YouTube Studio can change it now`;
  }
  if (reservation || slot.status === 'reserved') return `the slot is kept free for ${reservation?.note ?? 'your own video'} (schedule.reserved in config/channel.json); nothing is posted there`;
  const at = Date.parse(slot.publishAt);
  if (at <= now.getTime()) return slot.status === 'missed' ? 'its time has passed; it was not posted' : 'its time has passed';
  // A video closer to its time than an upload needs is missed already, also before the time itself.
  if (slot.status === 'missed' || (decision === 'approve' && at - schedule.minLeadMinutes * 60_000 <= now.getTime())) {
    return `its time is less than ${schedule.minLeadMinutes} minutes away, too close for an upload to finish before it (schedule.minLeadMinutes); it will not be posted`;
  }
  if (decision === 'approve' && (slot.status === 'planned' || slot.status === 'failed')) return `it has not been made yet (${statusText(slot.status)})`;
  if (decision === 'approve' && slot.status === 'approved') return 'already approved';
  if (decision === 'skip' && slot.status === 'skipped') return 'already skipped';
  return null;
}

/**
 * Approve or skip the videos the selectors name: a slot id, a date, a weekday,
 * a language, a topic id, "all", or several joined with "/". Moves their files
 * to Approved or Skipped and records the week.
 */
export async function decideSlots(options: ReviewOptions & {selectors: readonly string[]; decision: Decision}): Promise<DecisionResult> {
  const {now, deps, week, log} = setup(options);
  const storage = deps.openStorage(options.config);
  const opened = await openWeek(week, storage, log);
  if (!opened) throw new Error(noPlan(week));
  const seen = await scanWeek(storage, week);
  let manifest = reconcile(opened, {seen, ledger: loadLedger(), now, minLeadMinutes: options.config.schedule.minLeadMinutes, reserved: options.config.schedule.reserved}).manifest;
  const chosen = selectSlots(manifest, options.selectors);
  const target = options.decision === 'approve' ? 'Approved' : 'Skipped';
  const result: DecisionResult = {week, changed: [], unchanged: [], notes: [], manifest, text: ''};

  for (const slot of chosen) {
    const label = slotLabel(slot);
    const why = refusal(slot, options.decision, now, options.config.schedule);
    if (why !== null) {
      result.unchanged.push({slotId: slot.id, label, why});
      continue;
    }
    // A video on YouTube keeps its status: the publish job takes it off its schedule, or puts it back, from the folder.
    const to: SlotStatus = isPosted(slot.status) ? slot.status : options.decision === 'approve' ? 'approved' : 'skipped';
    // A video not made yet has no files: skipping it just means it will not be made.
    if (slot.status !== 'planned' && slot.status !== 'failed') {
      for (const problem of await moveSlotFiles(storage, slot, week, seen, target)) result.notes.push(problem);
    }
    const updated: Slot = {...slot, status: to, approvedAt: to === 'approved' ? now.toISOString() : isPosted(to) ? slot.approvedAt : null};
    manifest = {...manifest, slots: manifest.slots.map((entry) => (entry.id === slot.id ? updated : entry))};
    result.changed.push({slotId: slot.id, label, from: slot.status, to});
    const hours = (Date.parse(slot.publishAt) - now.getTime()) / 3_600_000;
    const schedule = options.config.schedule;
    if (hours < PUBLISH_EVERY_HOURS + 1 && (to === 'approved' || isPosted(slot.status))) {
      result.notes.push(
        `${label} goes out in ${hours < 1 ? 'less than an hour' : `about ${Math.floor(hours)} hours`}; the publish job may not run before then. ` +
          `Run "Publish approved Shorts" on GitHub now (Actions tab > Publish approved Shorts > Run workflow): it waits for any run in progress, so nothing is posted twice. ` +
          `It has to start uploading at least ${schedule.minLeadMinutes} minutes before the video's time.`,
      );
    }
    if (isPosted(slot.status)) {
      const kept = reservationFor(schedule, slot.date, slot.index, slot.language);
      result.notes.push(
        options.decision === 'skip'
          ? `${label} is on YouTube already: its files are in Skipped now, and the next publish run takes it off its schedule (it stays private there)${kept ? `, as it does for any video in a slot kept free for ${kept.note}` : ''}.`
          : `${label} was taken off its schedule: its files are in Approved now, and the next publish run schedules it again for its time.`,
      );
    }
  }

  const age = signInAge(options.config, deps.env, now);
  // Storage only: the decision is the folders, and the publish job records it in the repository. README.txt lists the
  // slots kept free on the channels the weeks are made for, as week status does.
  await saveWeek(manifest, storage, {now, log, readme: true, notes: age?.message ? [age.message] : [], repository: false, view: weekView(options.config)});
  result.manifest = manifest;
  const verb = options.decision === 'approve' ? 'Approved' : 'Skipped';
  result.text = [
    result.changed.length > 0 ? `${verb} ${result.changed.length}:` : `Nothing was ${verb.toLowerCase()}.`,
    ...result.changed.map((entry) => `  ${entry.label}  [${entry.slotId}]`),
    ...(result.unchanged.length > 0 ? ['Left as they were:', ...result.unchanged.map((entry) => `  ${entry.label}: ${entry.why}`)] : []),
    ...result.notes.map((text) => `note: ${text}`),
    options.decision === 'approve' && result.changed.length > 0 ? 'Approved videos are uploaded by the publish job up to a day and a half ahead, private, and YouTube makes each public at its time.' : '',
  ]
    .filter((line) => line !== '')
    .join('\n');
  return result;
}

export type OwnVideoResult = {video: OwnVideo; notes: string[]; text: string};

/**
 * Record that the owner posted a video of their own on a topic in one language,
 * such as the on-camera Sunday video on that Sunday's topic: the
 * weekly and daily jobs then never make that topic for that channel, also in a
 * week without a list of topics (content/own-videos.json, which the owner
 * commits). Nothing on YouTube or in storage changes. A video of the series on
 * the same topic in that language that is still to go out is named, for the
 * owner to skip.
 */
export function recordOwnVideo(input: {config: Config; topicId: string; language: Language; url: string | null; date: string | null; now?: Date}): OwnVideoResult {
  const {config, topicId, language} = input;
  const now = input.now ?? new Date();
  const name = LANGUAGE_INFO[language].name;
  if (!loadCurriculum().topics.some((topic) => topic.id === topicId)) {
    throw new Error(`"${topicId}" is not in content/curriculum.json. npm run yts -- topics lists the topics.`);
  }
  if (!config.languages.includes(language)) throw new Error(`${name} is not a language of the channels (languages in config/channel.json: ${config.languages.join(', ')}).`);
  const date = input.date ?? todayIn(config.schedule.timezone, now);
  if (!isDate(date)) throw new Error(`"${date}" is not a day: give it as YYYY-MM-DD.`);
  const own = loadOwnVideos();
  const known = own.find((video) => video.topicId === topicId && video.language === language);
  if (known) throw new Error(`Your own ${name} video of "${topicId}" is recorded already (${known.date}${known.url ? `, ${known.url}` : ''}). Nothing changed.`);
  const posted = loadLedger().published.find((entry) => entry.topicId === topicId && entry.language === language);
  if (posted) {
    throw new Error(`The series posted its own ${name} video of "${topicId}" already (${posted.url}), so the schedule will not make it again anyway. If yours went out too, the channel has the topic twice: take one down in YouTube Studio. Nothing was recorded.`);
  }

  // A video of the series on the same topic and channel that is still to go out would be a second one: the owner skips it.
  const notes: string[] = [];
  for (const manifest of loadAllManifests()) {
    for (const slot of manifest.slots) {
      if (slot.topicId !== topicId || slot.language !== language || Date.parse(slot.publishAt) <= now.getTime()) continue;
      if (slot.status === 'skipped' || slot.status === 'missed' || slot.status === 'reserved' || slot.status === 'withdrawn' || slot.status === 'removed') continue;
      const skip = `npm run yts -- week skip ${slot.id} --week ${manifest.week}`;
      notes.push(
        isPosted(slot.status)
          ? `${slotLabel(slot)} [${slot.id}] is the series' video of the same topic, on YouTube and set to go public at its time. Skip it, and the next publish run takes it off its schedule: ${skip}`
          : `${slotLabel(slot)} [${slot.id}] is the series' video of the same topic, still to go out (${statusText(slot.status)}). Skip it so it is not posted as well: ${skip}`,
      );
    }
  }
  const video: OwnVideo = {topicId, language, date, url: input.url};
  saveOwnVideos([...own, video]);
  const text = [
    `Recorded your own ${name} video of "${topicId}" (${date}${input.url ? `, ${input.url}` : ''}). The weekly and daily jobs make that topic for the other channels only.`,
    'Commit content/own-videos.json and push it, so the workflows see it before their next run.',
    ...notes.map((note) => `note: ${note}`),
  ].join('\n');
  return {video, notes, text};
}
