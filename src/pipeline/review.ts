/**
 * The owner's weekend review, from a terminal or through Claude: see the week,
 * approve videos, skip videos. Approving and skipping move the files in
 * storage exactly as the owner would on a phone, so both ways of deciding mean
 * the same thing, and the publish job only ever looks at the folders.
 */
import {isPosted, listWeeks, type Manifest, type Slot, type SlotStatus} from '../schedule/manifest';
import {reviewWeek, selectSlots} from '../schedule/plan';
import {formatWeekStatus, reconcile, slotLabel, statusText} from '../schedule/state';
import {parseWeek} from '../schedule/time';
import {openStorage, signInAge} from '../storage/index';
import type {Storage} from '../storage/types';
import type {Config} from './config';
import {loadLedger} from './topics';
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

/** Runs less often than this apart, so a video approved closer than this to its time may need the publish job run by hand. */
const PUBLISH_EVERY_HOURS = 6;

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

export type WeekStatus = {week: string; manifest: Manifest | null; text: string; warnings: string[]};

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
      const result = reconcile(manifest, {seen: await scanWeek(storage, week), ledger: loadLedger(), now, minLeadMinutes: options.config.schedule.minLeadMinutes});
      manifest = result.manifest;
      warnings.push(...result.warnings);
    }
  } catch (error) {
    warnings.push(`Could not read the storage, so this is the last recorded state: ${(error as Error).message.split('\n')[0]}`);
    manifest = await openWeek(week, null, log);
  }
  const age = signInAge(options.config, deps.env, now);
  if (age?.message) warnings.push(age.message);
  if (!manifest) return {week, manifest: null, text: noPlan(week), warnings};
  const waiting = manifest.slots.filter((slot) => slot.status === 'review').length;
  const text = [
    formatWeekStatus(manifest, now),
    '',
    waiting > 0
      ? `${waiting} video${waiting === 1 ? '' : 's'} wait${waiting === 1 ? 's' : ''} for a decision. Approve: npm run yts -- week approve <ids|day|language|topic|all> --week ${week}. Skip: ... week skip ... Or move the .mp4 files in ${storage?.where ?? 'storage'}/${week}.`
      : 'Nothing waits for a decision.',
    ...warnings.map((warning) => `warning: ${warning}`),
  ].join('\n');
  return {week, manifest, text, warnings};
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
function refusal(slot: Slot, decision: Decision, now: Date): string | null {
  if (isPosted(slot.status)) {
    return decision === 'approve'
      ? `already on YouTube: ${slot.url}`
      : `already on YouTube (${slot.url}), private until ${slot.publishAt}. To stop it, open it in YouTube Studio and set it to Private, or delete it, before then.`;
  }
  if (slot.status === 'missed') return 'its time has passed; it was not posted';
  if (Date.parse(slot.publishAt) <= now.getTime()) return 'its time has passed';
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
  let manifest = reconcile(opened, {seen, ledger: loadLedger(), now, minLeadMinutes: options.config.schedule.minLeadMinutes}).manifest;
  const chosen = selectSlots(manifest, options.selectors);
  const target = options.decision === 'approve' ? 'Approved' : 'Skipped';
  const result: DecisionResult = {week, changed: [], unchanged: [], notes: [], manifest, text: ''};

  for (const slot of chosen) {
    const label = slotLabel(slot);
    const why = refusal(slot, options.decision, now);
    if (why !== null) {
      result.unchanged.push({slotId: slot.id, label, why});
      continue;
    }
    const to: SlotStatus = options.decision === 'approve' ? 'approved' : 'skipped';
    // A video not made yet has no files: skipping it just means it will not be made.
    if (slot.status !== 'planned' && slot.status !== 'failed') {
      for (const problem of await moveSlotFiles(storage, slot, week, seen, target)) result.notes.push(problem);
    }
    const updated: Slot = {...slot, status: to, approvedAt: to === 'approved' ? now.toISOString() : null};
    manifest = {...manifest, slots: manifest.slots.map((entry) => (entry.id === slot.id ? updated : entry))};
    result.changed.push({slotId: slot.id, label, from: slot.status, to});
    const hours = (Date.parse(slot.publishAt) - now.getTime()) / 3_600_000;
    if (to === 'approved' && hours < PUBLISH_EVERY_HOURS + 1) {
      result.notes.push(`${label} goes out in ${hours < 1 ? 'less than an hour' : `about ${Math.floor(hours)} hours`}; the publish job may not run before then. Run "Publish approved Shorts" on GitHub now (Actions tab), or: npm run yts -- publish`);
    }
  }

  const age = signInAge(options.config, deps.env, now);
  // Storage only: the decision is the folders, and the publish job records it in the repository.
  await saveWeek(manifest, storage, {now, log, readme: true, notes: age?.message ? [age.message] : [], repository: false});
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
