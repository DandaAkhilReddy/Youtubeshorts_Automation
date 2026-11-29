/**
 * What has become of each video of a week, worked out again on every run from
 * three things that cannot disagree with themselves:
 *  - the folder its .mp4 is in (the owner's decision, made on a phone)
 *  - the ledger (what is on YouTube)
 *  - the clock (a video whose time has come and gone is no longer posted)
 *
 * Pure functions: the runs that touch storage and YouTube hand in what they
 * saw and get back the manifest as it should now read.
 */
import {LANGUAGE_INFO} from '../core/languages';
import type {Ledger, Publication} from '../pipeline/topics';
import {FOLDERS, IN_STORAGE, isPosted, slotFile, sortSlots, type Folder, type Manifest, type Slot, type SlotStatus} from './manifest';
import type {Quota, Schedule} from './settings';
import {longDay, quotaDay, shortDay, zonedParts} from './time';

/** Where each file of a week was seen: file name to the folders it is in. */
export type Seen = Map<string, Folder[]>;

export function seenFromListing(listing: Partial<Record<Folder, readonly string[]>>): Seen {
  const seen: Seen = new Map();
  for (const folder of FOLDERS) {
    for (const name of listing[folder] ?? []) seen.set(name, [...(seen.get(name) ?? []), folder]);
  }
  return seen;
}

/** How long after its time a scheduled video is first checked on YouTube. */
export const CHECK_AFTER_MS = 15 * 60_000;
/** How long after its time a video is still checked. */
export const CHECK_FOR_MS = 7 * 86_400_000;

export const slotLabel = (slot: Pick<Slot, 'date' | 'time' | 'language' | 'title'>): string =>
  `${shortDay(slot.date)} ${slot.time} ${slot.language.toUpperCase()} ${slot.title}`;

/** The decision the folders show for a made video, or null when they show none. */
export function folderDecision(slot: Slot, seen: Seen): {status: SlotStatus; warning: string | null} {
  const folders = seen.get(slotFile(slot, 'mp4')) ?? [];
  // A copy in Skipped wins over a copy in Approved: when the folders disagree, nothing is posted.
  if (folders.includes('Skipped')) {
    const warning = folders.includes('Approved') ? `${slotFile(slot, 'mp4')} is in both Approved and Skipped, so it is treated as skipped. Delete the copy you do not mean.` : null;
    return {status: 'skipped', warning};
  }
  if (folders.includes('Approved')) return {status: 'approved', warning: null};
  if (folders.includes('Review')) return {status: 'review', warning: null};
  if (folders.includes('Posted')) {
    return {status: 'skipped', warning: `${slotFile(slot, 'mp4')} is in Posted, but it was never uploaded: Posted is where the publish job puts what it uploaded. Move it to Approved to have it posted.`};
  }
  return {status: 'skipped', warning: `${slotFile(slot, 'mp4')} is in none of the week's folders (deleted?), so it is not posted.`};
}

export type ReconcileInput = {
  /** What storage showed, or null when storage was not looked at (then folder decisions are kept as they were). */
  seen: Seen | null;
  ledger: Ledger;
  now: Date;
  minLeadMinutes: number;
};

export type ReconcileResult = {manifest: Manifest; changes: string[]; warnings: string[]};

const publicationOf = (ledger: Ledger, slot: Slot): Publication | undefined =>
  ledger.published.find((entry) => entry.topicId === slot.topicId && entry.language === slot.language);

export function reconcile(manifest: Manifest, input: ReconcileInput): ReconcileResult {
  const {seen, ledger, now} = input;
  const changes: string[] = [];
  const warnings: string[] = [];
  const lead = input.minLeadMinutes * 60_000;

  const slots = manifest.slots.map((original): Slot => {
    let slot = original;
    const set = (patch: Partial<Slot>, why: string): void => {
      const before = slot.status;
      slot = {...slot, ...patch};
      changes.push(`${slotLabel(slot)}: ${before === slot.status ? why : `${before} -> ${slot.status} (${why})`}`);
    };

    // The ledger first: a topic and language on YouTube is never uploaded again, whatever the folders say.
    const publication = publicationOf(ledger, slot);
    if (publication) {
      if (slot.videoId === null) {
        set(
          {status: isPosted(slot.status) ? slot.status : 'scheduled', videoId: publication.videoId, url: publication.url, channelId: publication.channelId, uploadedAt: publication.publishedAt},
          `the ledger records it on YouTube: ${publication.url}`,
        );
      } else if (slot.videoId !== publication.videoId) {
        warnings.push(`${slotLabel(slot)}: this week uploaded ${slot.url}, but the ledger records ${publication.url} for ${slot.topicId} in ${LANGUAGE_INFO[slot.language].name}. One of them is a second copy; check both channels.`);
      } else if (!isPosted(slot.status)) {
        set({status: 'scheduled'}, 'the ledger records it on YouTube');
      }
      return slot;
    }
    if (isPosted(slot.status)) {
      warnings.push(`${slotLabel(slot)}: uploaded as ${slot.url}, but the ledger does not list it. The publish job adds it back.`);
      return slot;
    }
    if (slot.status === 'missed') return slot;

    // Only a video that was made has files to look for: one skipped before it was made has none.
    if (seen !== null && IN_STORAGE.includes(slot.status) && slot.videoSha256 !== null) {
      const decision = folderDecision(slot, seen);
      if (decision.warning) warnings.push(`${slotLabel(slot)}: ${decision.warning}`);
      if (decision.status !== slot.status) {
        set({status: decision.status, approvedAt: decision.status === 'approved' ? (slot.approvedAt ?? now.toISOString()) : slot.approvedAt}, `moved to ${decision.status === 'approved' ? 'Approved' : decision.status === 'review' ? 'Review' : 'Skipped'}`);
      }
    }

    if (slot.status !== 'skipped' && Date.parse(slot.publishAt) - lead <= now.getTime()) {
      const why =
        slot.status === 'review'
          ? 'it was still in Review at its time'
          : slot.status === 'approved'
            ? `it was approved but not uploaded in time${slot.lastError ? `: ${slot.lastError.split('\n')[0]}` : ''}`
            : 'it was not made in time';
      set({status: 'missed'}, why);
    }
    return slot;
  });

  return {manifest: {...manifest, slots}, changes, warnings};
}

/** Approved videos whose time is close enough to upload them now, earliest first. */
export function dueForUpload(manifest: Manifest, now: Date, schedule: Pick<Schedule, 'uploadAheadHours' | 'minLeadMinutes'>): Slot[] {
  const from = now.getTime() + schedule.minLeadMinutes * 60_000;
  const to = now.getTime() + schedule.uploadAheadHours * 3_600_000;
  return manifest.slots
    .filter((slot) => slot.status === 'approved' && Date.parse(slot.publishAt) > from && Date.parse(slot.publishAt) <= to)
    .sort((a, b) => a.publishAt.localeCompare(b.publishAt));
}

/** Uploaded videos whose time has passed, to be checked on YouTube: did they go public? */
export function dueForCheck(manifest: Manifest, now: Date): Slot[] {
  return manifest.slots.filter((slot) => {
    if (slot.videoId === null || (slot.status !== 'scheduled' && slot.status !== 'held-private')) return false;
    const at = Date.parse(slot.publishAt);
    return at + CHECK_AFTER_MS <= now.getTime() && at + CHECK_FOR_MS > now.getTime();
  });
}

export type QuotaState = {uploadsUsed: number; uploadsLeft: number; unitsUsed: number; unitsLeft: number; canUpload: boolean; reason: string | null};

/**
 * The YouTube quota left today (Pacific Time), estimated from the ledger: every
 * upload of the day is in it the moment it succeeds, whichever run made it.
 * `checks` counts the read calls this run made on top.
 */
export function quotaToday(ledger: Ledger, now: Date, quota: Quota, checks = 0): QuotaState {
  const today = quotaDay(now);
  const uploadsUsed = ledger.published.filter((entry) => {
    const at = Date.parse(entry.publishedAt);
    return !Number.isNaN(at) && quotaDay(at) === today;
  }).length;
  const unitsUsed = uploadsUsed * quota.unitsPerVideo + checks * quota.unitsPerCheck;
  const uploadsLeft = Math.max(0, quota.uploadsPerDay - uploadsUsed);
  const unitsLeft = Math.max(0, quota.unitsPerDay - unitsUsed);
  const reason =
    uploadsLeft < 1
      ? `${uploadsUsed} videos were uploaded today (Pacific Time) and the project's upload allowance is ${quota.uploadsPerDay} a day`
      : unitsLeft < quota.unitsPerVideo
        ? `about ${unitsUsed} of the project's ${quota.unitsPerDay} daily quota units are used, and one video takes about ${quota.unitsPerVideo}`
        : null;
  return {uploadsUsed, uploadsLeft, unitsUsed, unitsLeft, canUpload: reason === null, reason};
}

// ---------------------------------------------------------------------------
// What the owner reads
// ---------------------------------------------------------------------------

const STATUS_TEXT: Record<SlotStatus, string> = {
  planned: 'not made yet',
  failed: 'making it failed',
  review: 'in Review',
  approved: 'approved',
  skipped: 'skipped',
  scheduled: 'on YouTube, goes public at its time',
  public: 'public',
  'held-private': 'STILL PRIVATE after its time',
  removed: 'no longer on YouTube',
  missed: 'missed its time, not posted',
};

export const statusText = (status: SlotStatus): string => STATUS_TEXT[status];

function counts(manifest: Manifest): string {
  const tally = new Map<SlotStatus, number>();
  for (const slot of manifest.slots) tally.set(slot.status, (tally.get(slot.status) ?? 0) + 1);
  return [...tally.entries()].map(([status, count]) => `${count} ${statusText(status)}`).join(', ') || 'no videos';
}

/** One line per video, grouped by day, for the CLI and the MCP tool. */
export function formatWeekStatus(manifest: Manifest, now: Date): string {
  const lines = [`Week ${manifest.week}: ${longDay(manifest.firstDay)} to ${longDay(manifest.lastDay)}, times in ${manifest.timezone}.`, `${manifest.slots.length} videos: ${counts(manifest)}.`];
  let day = '';
  for (const slot of sortSlots(manifest.slots)) {
    if (slot.date !== day) {
      day = slot.date;
      lines.push('', shortDay(day));
    }
    const extra = slot.url ? `  ${slot.url}` : slot.lastError && (slot.status === 'failed' || slot.status === 'approved') ? `  (${slot.lastError.split('\n')[0]})` : '';
    lines.push(`  ${slot.time} ${slot.language.toUpperCase()}  ${slot.title.padEnd(28)} ${statusText(slot.status)}${extra}   [${slot.id}]`);
  }
  const {date, time} = zonedParts(now, manifest.timezone);
  lines.push('', `As of ${date} ${time}.`);
  return lines.join('\n');
}

/**
 * The README.txt of a week's folder: written for someone reading it on a phone
 * in the OneDrive app, between two videos.
 */
export function weekReadme(manifest: Manifest, now: Date, extra: readonly string[] = []): string {
  const {date, time} = zonedParts(now, manifest.timezone);
  const rows = sortSlots(manifest.slots).map((slot) => `${shortDay(slot.date)} ${slot.time}  ${slot.language.toUpperCase()}  ${slot.title}  -  ${statusText(slot.status)}`);
  return [
    `YouTube Shorts, week ${manifest.week}`,
    `${longDay(manifest.firstDay)} to ${longDay(manifest.lastDay)}`,
    `Times are ${manifest.timezone} time.`,
    '',
    'HOW TO APPROVE',
    '1. Open the Review folder and watch the videos.',
    '2. Move each video you want posted to the Approved folder, and each one you do not want to Skipped.',
    '   Moving the .mp4 is enough: its .srt and .json follow it on the next run.',
    '3. That is all. The publish job uploads approved videos to YouTube up to a day and a half ahead,',
    '   private and scheduled, and YouTube makes each one public at its time.',
    '',
    'Anything still in Review when its time comes is NOT posted. Nothing in Skipped is ever posted.',
    'Approving less than a day before the time? Run "Publish approved Shorts" on GitHub (Actions tab) so it is not missed.',
    'Changed your mind about a video in Posted? It is already on YouTube: open it in YouTube Studio and set it to Private before its time.',
    ...(extra.length > 0 ? ['', ...extra] : []),
    '',
    'THE WEEK',
    ...(rows.length > 0 ? rows : ['(nothing planned)']),
    '',
    `Updated ${date} ${time}.`,
    '',
  ].join('\n');
}
