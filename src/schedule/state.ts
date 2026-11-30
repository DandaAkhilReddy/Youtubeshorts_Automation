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
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../core/languages';
import type {Ledger, Publication} from '../pipeline/topics';
import {FOLDERS, IN_STORAGE, isPosted, slotFile, sortSlots, type Folder, type Manifest, type Slot, type SlotStatus} from './manifest';
import {reservationFor, reservedCells, type Quota, type ReservedCell, type Schedule} from './settings';
import {longDay, quotaDay, shortDay, weekDates, zonedIso, zonedParts} from './time';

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
  /** The slots kept free for the owner (schedule.reserved); none when left out. */
  reserved?: Schedule['reserved'];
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

    // A slot kept free for the owner's own video is never made or posted, whatever was made for it before the reservation.
    const reservation = reservationFor({reserved: input.reserved ?? []}, slot.date, slot.index, slot.language);
    if (reservation && slot.status !== 'skipped') {
      if (slot.status !== 'reserved') set({status: 'reserved'}, `kept free for ${reservation.note}`);
      return slot;
    }
    if (!reservation && slot.status === 'reserved') {
      // The reservation was taken away: the slot is what its files say again.
      set({status: slot.videoSha256 === null ? 'planned' : 'review'}, 'no longer kept free for the owner');
    }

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
export function dueForUpload(manifest: Manifest, now: Date, schedule: Pick<Schedule, 'uploadAheadHours' | 'minLeadMinutes'> & Partial<Pick<Schedule, 'reserved'>>): Slot[] {
  const from = now.getTime() + schedule.minLeadMinutes * 60_000;
  const to = now.getTime() + schedule.uploadAheadHours * 3_600_000;
  return manifest.slots
    .filter((slot) => slot.status === 'approved' && Date.parse(slot.publishAt) > from && Date.parse(slot.publishAt) <= to)
    .filter((slot) => reservationFor({reserved: schedule.reserved ?? []}, slot.date, slot.index, slot.language) === null)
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

/** Whether the owner has taken a video out of Approved: its .mp4 is in Skipped, or back in Review and nowhere else that counts. */
export function movedOutOfApproved(folders: readonly Folder[]): boolean {
  if (folders.includes('Skipped')) return true;
  return folders.includes('Review') && !folders.includes('Approved') && !folders.includes('Posted');
}

/** A change to an uploaded video's schedule, and why: the owner moved its .mp4, or its slot is kept free for the owner. */
export type ScheduleChange = {slot: Slot; change: 'withdraw' | 'reschedule'; because: 'folder' | 'reserved'};

/**
 * Uploaded videos whose folder says otherwise before their time. The folder is
 * the owner's decision until a video goes public, also after its upload: one
 * moved to Skipped (or back to Review) is taken off YouTube's schedule, and one
 * taken off and then moved back to Approved is scheduled again.
 *
 * A slot kept free for the owner's own video posts nothing, as nothing approved
 * there is uploaded: a video uploaded before its slot was kept free is taken
 * off its schedule whatever its folder says, and is not scheduled again while
 * the slot is kept free.
 */
export function scheduleChanges(manifest: Manifest, seen: Seen, now: Date, schedule: Pick<Schedule, 'minLeadMinutes'> & Partial<Pick<Schedule, 'reserved'>>): ScheduleChange[] {
  const changes: ScheduleChange[] = [];
  for (const slot of manifest.slots) {
    if (slot.videoId === null) continue;
    const kept = reservationFor({reserved: schedule.reserved ?? []}, slot.date, slot.index, slot.language) !== null;
    const at = Date.parse(slot.publishAt);
    const folders = seen.get(slotFile(slot, 'mp4')) ?? [];
    if (slot.status === 'scheduled' && at > now.getTime() && (kept || movedOutOfApproved(folders))) changes.push({slot, change: 'withdraw', because: kept ? 'reserved' : 'folder'});
    if (!kept && slot.status === 'withdrawn' && at - schedule.minLeadMinutes * 60_000 > now.getTime() && folders.includes('Approved') && !folders.includes('Skipped')) {
      changes.push({slot, change: 'reschedule', because: 'folder'});
    }
  }
  return changes;
}

/**
 * Uploaded videos still set to go public whose .mp4 is in none of the week's
 * folders before their time: deleted, or moved out of the week. A deletion is
 * not a decision the publish job takes from the folders, as it can be tidying
 * up as well as a change of mind, so nothing changes on YouTube: the run says
 * so once, with the time and where to change it. The same holds when the file
 * goes during the upload. A slot kept free for the owner is left out: its
 * video comes off the schedule whatever its files do.
 */
export function deletedBeforeTime(manifest: Manifest, seen: Seen, now: Date, schedule: Partial<Pick<Schedule, 'reserved'>> = {}): Slot[] {
  return manifest.slots.filter(
    (slot) =>
      slot.status === 'scheduled' &&
      slot.videoId !== null &&
      Date.parse(slot.publishAt) > now.getTime() &&
      reservationFor({reserved: schedule.reserved ?? []}, slot.date, slot.index, slot.language) === null &&
      (seen.get(slotFile(slot, 'mp4')) ?? []).length === 0,
  );
}

export type QuotaState = {uploadsUsed: number; uploadsLeft: number; unitsUsed: number; unitsLeft: number; canUpload: boolean; reason: string | null};

/**
 * The YouTube quota left today (Pacific Time), estimated from the ledger: every
 * upload of the day is in it the moment it succeeds, whichever run made it.
 * `checks` counts the read calls this run made on top.
 */
export function quotaToday(ledger: Ledger, now: Date, quota: Quota, checks = 0, extraUnits = 0): QuotaState {
  const today = quotaDay(now);
  const uploadsUsed = ledger.published.filter((entry) => {
    const at = Date.parse(entry.publishedAt);
    return !Number.isNaN(at) && quotaDay(at) === today;
  }).length;
  const unitsUsed = uploadsUsed * quota.unitsPerVideo + checks * quota.unitsPerCheck + extraUnits;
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
  reserved: 'not posted: the slot is kept free for your own video',
  scheduled: 'on YouTube, goes public at its time',
  withdrawn: 'taken off its schedule; private on YouTube',
  public: 'public',
  'held-private': 'STILL PRIVATE after its time',
  removed: 'no longer on YouTube',
  missed: 'missed its time, not posted',
};

export const statusText = (status: SlotStatus): string => STATUS_TEXT[status];

/** How often the publish job runs (.github/workflows/publish.yml): a decision closer to a video's time than this may come too late. */
export const PUBLISH_EVERY_HOURS = 6;

function counts(manifest: Manifest): string {
  const tally = new Map<SlotStatus, number>();
  for (const slot of manifest.slots) tally.set(slot.status, (tally.get(slot.status) ?? 0) + 1);
  return [...tally.entries()].map(([status, count]) => `${count} ${statusText(status)}`).join(', ') || 'no videos';
}

/**
 * What a week shows beyond its record: the slots kept free for the owner, and when its videos are uploaded.
 * `languages` are the channels the weeks are made for (config/channel.json): a slot kept free on a channel the
 * series does not publish in, such as Hindi while there is an English channel alone, is no slot of the week.
 * Required, so that a schedule alone, which keeps slots free in languages the series may not publish in, is no view.
 */
export type WeekView = Pick<Schedule, 'reserved' | 'publishAt' | 'perChannelPerDay' | 'uploadAheadHours'> & {languages: readonly Language[]};

/** The week view of a config: its schedule, and the channels it publishes in. */
export const weekView = (config: {schedule: Schedule; languages: readonly Language[]}): WeekView => ({...config.schedule, languages: config.languages});

/** The slots of a week kept free for the owner that have no video in the record (a reservation made before the week was planned). */
export function freeReservedCells(manifest: Manifest, view: WeekView | undefined): ReservedCell[] {
  if (!view) return [];
  const dates = weekDates(manifest.week, manifest.weekStartsOn);
  return reservedCells(view, dates).filter(
    (cell) => view.languages.includes(cell.language) && !manifest.slots.some((slot) => slot.date === cell.date && slot.index === cell.index && slot.language === cell.language),
  );
}

const reservedNote = (manifest: Manifest, view: WeekView | undefined, slot: Pick<Slot, 'date' | 'index' | 'language'>): string | null =>
  view ? (reservationFor(view, slot.date, slot.index, slot.language)?.note ?? null) : null;

/** What became of the video of the series in a slot that was kept free for the owner after the week was planned. */
function heldBefore(slot: Slot, now: Date): string {
  if (isPosted(slot.status)) {
    const what = slot.status === 'scheduled' && Date.parse(slot.publishAt) > now.getTime() ? "the next publish run takes it off YouTube's schedule" : statusText(slot.status);
    return `a video of the series was uploaded here before the slot was kept free; ${what}`;
  }
  if (slot.status === 'skipped') return 'a video of the series planned here before the slot was kept free is skipped; it is not posted';
  if (slot.status === 'missed') return 'a video of the series planned here missed its time; it was not posted';
  return slot.videoSha256 !== null
    ? 'a video of the series was made here before the slot was kept free; it is not posted'
    : 'a video of the series was planned here before the slot was kept free; it is not made';
}

/**
 * A slot's state in words. A slot kept free for the owner says what for, whatever became of the video of the series
 * planned, made, skipped, missed or uploaded there before, as README.txt's list of the owner's slots does.
 */
function slotStatusText(manifest: Manifest, view: WeekView | undefined, slot: Slot, now: Date): string {
  const note = reservedNote(manifest, view, slot);
  if (slot.status === 'reserved') return note ? `not posted: the slot is kept free for ${note}` : statusText(slot.status);
  if (note === null) return statusText(slot.status);
  const what =
    slot.status === 'scheduled' && Date.parse(slot.publishAt) > now.getTime()
      ? ": the next publish run takes it off YouTube's schedule"
      : isPosted(slot.status) || slot.status === 'skipped' || slot.status === 'missed'
        ? ''
        : '; it is not posted';
  return `${statusText(slot.status)} (the slot is kept free for ${note}${what})`;
}

/**
 * A slot of a week kept free for the owner's own video. `status` is that of the
 * video of the series the week holds there, planned, made, skipped or uploaded
 * before the slot was kept free, and `holds` says in words what became of it;
 * both are null for a slot the week has no video in.
 */
export type OwnersSlot = {id: string; date: string; time: string; language: Language; note: string; status: SlotStatus | null; holds: string | null};

/**
 * The slots of a week kept free for the owner's own videos: those the week has
 * no video in (kept free before it was planned), and those holding a video
 * planned, made, skipped or even uploaded before the slot was kept free, each
 * with its state. For README.txt, `week status` and the week_status tool alike.
 */
export function ownersSlots(manifest: Manifest, view: WeekView | undefined, now: Date): OwnersSlot[] {
  const free = freeReservedCells(manifest, view).map(({id, date, time, language, note}): OwnersSlot => ({id, date, time, language, note, status: null, holds: null}));
  const held = manifest.slots
    .filter((slot) => slot.status === 'reserved' || reservedNote(manifest, view, slot) !== null)
    .map(
      (slot): OwnersSlot => ({
        id: slot.id,
        date: slot.date,
        time: slot.time,
        language: slot.language,
        note: reservedNote(manifest, view, slot) ?? 'your own video',
        status: slot.status,
        holds: heldBefore(slot, now),
      }),
    );
  return [...free, ...held].sort(byLocalTime);
}

/** Local date and time, then language: the order a week reads in. */
const byLocalTime = (a: {date: string; time: string; language: Language}, b: {date: string; time: string; language: Language}): number =>
  a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || LANGUAGES.indexOf(a.language) - LANGUAGES.indexOf(b.language);

/** One line per video, grouped by day, for the CLI and the MCP tool. */
export function formatWeekStatus(manifest: Manifest, now: Date, view?: WeekView): string {
  const free = freeReservedCells(manifest, view);
  // Every slot kept free counts, also one that holds a video of the series made, skipped or uploaded there before.
  const kept = ownersSlots(manifest, view, now).length;
  const lines = [
    `Week ${manifest.week}: ${longDay(manifest.firstDay)} to ${longDay(manifest.lastDay)}, times in ${manifest.timezone}.`,
    `${manifest.slots.length} videos: ${counts(manifest)}.${kept > 0 ? ` ${kept} slot${kept === 1 ? '' : 's'} kept free for your own video${kept === 1 ? '' : 's'}.` : ''}`,
  ];
  type Row = {date: string; time: string; language: Language; text: string};
  const rows: Row[] = sortSlots(manifest.slots).map((slot) => {
    const extra = slot.url ? `  ${slot.url}` : slot.lastError && (slot.status === 'failed' || slot.status === 'approved') ? `  (${slot.lastError.split('\n')[0]})` : '';
    return {date: slot.date, time: slot.time, language: slot.language, text: `  ${slot.time} ${slot.language.toUpperCase()}  ${slot.title.padEnd(28)} ${slotStatusText(manifest, view, slot, now)}${extra}   [${slot.id}]`};
  });
  for (const cell of free) {
    rows.push({date: cell.date, time: cell.time, language: cell.language, text: `  ${cell.time} ${cell.language.toUpperCase()}  ${'(yours)'.padEnd(28)} kept free for ${cell.note}; nothing is made or posted   [${cell.id}]`});
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || LANGUAGES.indexOf(a.language as Language) - LANGUAGES.indexOf(b.language as Language));
  let day = '';
  for (const row of rows) {
    if (row.date !== day) {
      day = row.date;
      lines.push('', shortDay(day));
    }
    lines.push(row.text);
  }
  const {date, time} = zonedParts(now, manifest.timezone);
  lines.push('', `As of ${date} ${time}.`);
  return lines.join('\n');
}

/** "Sun 29 Nov 07:00": when the first video of a week can be uploaded, in the week's own time. */
function firstUploadTime(manifest: Manifest, view: WeekView | undefined): string | null {
  const first = sortSlots(manifest.slots)[0];
  if (!first || !view) return null;
  const from = Date.parse(first.publishAt) - view.uploadAheadHours * 3_600_000;
  const local = zonedIso(from, manifest.timezone);
  return `${shortDay(local.slice(0, 10))} ${local.slice(11, 16)}`;
}

/**
 * The README.txt of a week's folder: written for someone reading it on a phone
 * in the OneDrive app, between two videos.
 */
export function weekReadme(manifest: Manifest, now: Date, extra: readonly string[] = [], view?: WeekView): string {
  const {date, time} = zonedParts(now, manifest.timezone);
  const free = freeReservedCells(manifest, view);
  const ahead = view?.uploadAheadHours ?? 36;
  const first = firstUploadTime(manifest, view);
  const rows = [
    ...manifest.slots.map((slot) => ({...slot, text: `${shortDay(slot.date)} ${slot.time}  ${slot.language.toUpperCase()}  ${slot.title}  -  ${slotStatusText(manifest, view, slot, now)}`})),
    ...free.map((cell) => ({...cell, text: `${shortDay(cell.date)} ${cell.time}  ${cell.language.toUpperCase()}  (yours)  -  kept free for ${cell.note}`})),
  ].sort(byLocalTime);
  const owners = ownersSlots(manifest, view, now);
  return [
    `YouTube Shorts, week ${manifest.week}`,
    `${longDay(manifest.firstDay)} to ${longDay(manifest.lastDay)}`,
    `Times are ${manifest.timezone} time.`,
    '',
    'HOW TO APPROVE',
    '1. Open the Review folder and watch the videos.',
    '2. Move each video you want posted to the Approved folder, and each one you do not want to Skipped.',
    '   Moving the .mp4 is enough: the publish job moves its .srt and .json after it.',
    `3. That is all. The publish job uploads each approved video up to ${ahead} hours before its time, private and scheduled,`,
    `   and YouTube makes it public at its time.${first ? ` This week's first videos can go up from ${first}.` : ''}`,
    '',
    'Anything still in Review when its time comes is NOT posted. Nothing in Skipped is ever posted.',
    `Changed your mind after a video was uploaded (it is in Posted)? Move it to Skipped before its time: the next publish run`,
    `takes it off YouTube's schedule and it stays private there. The job runs every ${PUBLISH_EVERY_HOURS} hours, so when its time is closer than that,`,
    'also set it to Private in YouTube Studio. After its time it is public: only YouTube Studio can take it down.',
    'Deleting the .mp4 of an uploaded video does not take it off the schedule (deleting can also be tidying up): the next',
    'publish run before its time fails once and names it, with its time and the YouTube Studio link. Move it to Skipped instead.',
    'Approving less than a day before the time? Run "Publish approved Shorts" on GitHub (Actions tab) so it is not missed.',
    ...(owners.length > 0
      ? ['', 'KEPT FREE FOR YOUR OWN VIDEOS (nothing is made or posted in these slots)', ...owners.map((cell) => `${shortDay(cell.date)} ${cell.time}  ${cell.language.toUpperCase()}  ${cell.note}${cell.holds ? `: ${cell.holds}` : ''}`)]
      : []),
    ...(extra.length > 0 ? ['', ...extra] : []),
    '',
    'THE WEEK',
    ...(rows.length > 0 ? rows.map((row) => row.text) : ['(nothing planned)']),
    '',
    `Updated ${date} ${time}.`,
    '',
  ].join('\n');
}
