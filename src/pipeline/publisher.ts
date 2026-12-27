/**
 * Publishing what the owner approved, at its time.
 *
 * Run a few times a day. For every video whose .mp4 is in Approved and whose
 * time is within the next day and a half: download it, check it is the file
 * that was made (its hash) and that it still passes the 59-second gate, upload
 * it to its language's channel as private with that time as status.publishAt
 * (YouTube then publishes it by itself), with captions and the playlist,
 * record it in the ledger the moment the upload succeeds, and move it to
 * Posted. Afterwards, look at videos whose time has passed and say loudly if
 * one did not go public.
 *
 * What keeps it from posting the wrong thing:
 *  - only Approved counts; Review at the slot's time means missed, never posted
 *  - the folder stays the owner's decision until a video's time: one moved out
 *    of Approved after its upload (to Skipped, or back to Review) is taken off
 *    YouTube's schedule, also when the move happens during the upload
 *  - one publish run at a time, wherever it runs: a lease in storage, and the
 *    weeks are read again once it is held, so a run that waited for another
 *    one works from what that one recorded
 *  - the ledger is read before every upload and written right after it, also
 *    when the upload reached YouTube but ended in an error, so no crash or
 *    error can cause a second upload; the uploader also looks for the same
 *    title on the channel first
 *  - a file that is not byte for byte the one made, a storyboard changed since
 *    in what that language's video shows or says, or a video that fails
 *    verification is refused
 *  - a scheduled upload needs the channel id in config/channel.json, which the
 *    uploader compares with the token's channel
 *  - nothing is posted in a slot kept free for the owner (schedule.reserved):
 *    nothing is uploaded there, and a video uploaded before the slot was kept
 *    free is taken off its schedule before its time; one that went public
 *    there all the same fails the run once
 *  - deleting an uploaded video's .mp4 is not a decision (it can be tidying
 *    up): the video stays on the schedule, and the run fails once to say so
 *  - quota is counted before each upload; when it runs out the run stops and
 *    the next one carries on
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {FORMATS, longestLength} from '../core/format';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {formatReport, verifyShort} from '../render/verify';
import {POSTED, isPosted, listWeeks, slotFile, type Folder, type Manifest, type Slot} from '../schedule/manifest';
import {currentWeek} from '../schedule/plan';
import {reservationFor} from '../schedule/settings';
import {deletedBeforeTime, dueForCheck, dueForUpload, movedOutOfApproved, quotaToday, reconcile, scheduleChanges, slotLabel, weekView, type Seen} from '../schedule/state';
import {addDays, formatWeek, isoWeekOf, isoWeekMonday, zonedIso} from '../schedule/time';
import {openStorage, signInAge} from '../storage/index';
import {acquireLease, leaseRunId, type Lease} from '../storage/lease';
import {StorageError, type Storage} from '../storage/types';
import {credentialsFromEnv} from '../youtube/credentials';
import {YoutubeError} from '../youtube/errors';
import {shortUrl, type UploadDeps} from '../youtube/upload';
import {SCHEDULE_CHANGE_UNITS, heldPrivateAdvice, readVisibility, setPublishTime, type ScheduleApi} from '../youtube/visibility';
import {channelBurnsCaptions, type Config} from './config';
import {narratedInClone, uploadFailureMessage} from './daily';
import {currentStoryboard, matchesStoryboard} from './madeFrom';
import {sha256File} from './produce';
import {loadLedger, saveLedger, type Ledger, type Publication} from './topics';
import {moveSlotFiles, openWeek, saveWeek, scanWeek, tidyCompanions, weekFolder} from './weekStore';

export type PublisherDeps = {
  openStorage: (config: Config) => Storage;
  verifyShort: typeof verifyShort;
  /** Where the YouTube and OneDrive credentials are read from, and the GitHub run that names the lease. */
  env: NodeJS.ProcessEnv;
  /** Passed to the uploader and the visibility check: a stand-in YouTube client, its clock and waits. */
  youtube: UploadDeps;
  readVisibility: typeof readVisibility;
  setPublishTime: typeof setPublishTime;
};

export type PublishRunOptions = {
  config: Config;
  /** Say what would be uploaded, and change nothing. */
  dryRun: boolean;
  log: (line: string) => void;
  now?: () => Date;
  deps?: Partial<PublisherDeps>;
};

export type PublishFailure = {slotId: string | null; stage: 'storage' | 'verify' | 'upload' | 'schedule' | 'check' | 'record'; message: string};

export type PublishRunSummary = {
  weeks: string[];
  uploaded: Array<{slotId: string; url: string}>;
  /** Slot ids that would be uploaded (dry run) or were due. */
  due: string[];
  checked: Array<{slotId: string; status: string}>;
  /** Uploaded videos taken off their schedule because the owner moved them out of Approved before their time. */
  withdrawn: string[];
  /** Videos taken off their schedule and put back on it because the owner moved them back to Approved. */
  rescheduled: string[];
  missed: string[];
  failures: PublishFailure[];
  /** Why uploading stopped early for quota, or null. */
  quotaStopped: string | null;
  notes: string[];
};

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const studioUrl = (videoId: string): string => `https://studio.youtube.com/video/${videoId}/edit`;

/** The weeks a run looks at: the one before (for videos whose time just passed), this one and the next. */
export function weeksAround(now: Date, config: Config): string[] {
  const current = currentWeek(now, config.schedule);
  const monday = isoWeekMonday(current);
  return [formatWeek(isoWeekOf(addDays(monday, -7))), current, formatWeek(isoWeekOf(addDays(monday, 7)))];
}

/** Whether anything in these weeks could need YouTube or a change in storage now; when not, the run ends without either. */
function hasWork(manifests: readonly Manifest[], now: Date, config: Config, ledger: Ledger): boolean {
  const ahead = now.getTime() + config.schedule.uploadAheadHours * 3_600_000;
  const lead = config.schedule.minLeadMinutes * 60_000;
  const inLedger = (slot: Slot): boolean => ledger.published.some((entry) => entry.topicId === slot.topicId && entry.language === slot.language);
  return manifests.some((manifest) =>
    manifest.slots.some((slot) => {
      if (reservationFor(config.schedule, slot.date, slot.index, slot.language) && !isPosted(slot.status)) return false;
      const at = Date.parse(slot.publishAt);
      // Waiting for the owner or for its upload, or its time has come (it is then marked missed).
      if ((slot.status === 'review' || slot.status === 'approved') && at <= ahead) return true;
      if (slot.status === 'planned' || slot.status === 'failed') return at <= now.getTime();
      // Uploaded, but the owner can still take it back before its time, or put back one taken off.
      if (slot.status === 'scheduled' && at > now.getTime()) return true;
      if (slot.status === 'withdrawn') return at - lead > now.getTime() || !inLedger(slot);
      if (isPosted(slot.status)) return dueForCheck({...manifest, slots: [slot]}, now).length > 0 || !inLedger(slot);
      // Skipped or missed, but on YouTube after all (uploaded by hand): the week is told.
      return inLedger(slot);
    }),
  );
}

/** Where a video's .mp4 is right now, looked up one folder at a time instead of trusting the listing made at the start of the run. */
async function foldersNow(storage: Storage, week: string, slot: Slot): Promise<Folder[]> {
  const found: Folder[] = [];
  for (const folder of ['Approved', 'Skipped', 'Review', 'Posted'] as const) {
    if (await storage.exists(weekFolder(week, folder), slotFile(slot, 'mp4'))) found.push(folder);
  }
  return found;
}

export async function runPublish(options: PublishRunOptions): Promise<PublishRunSummary> {
  const {config, log, dryRun} = options;
  const clock = options.now ?? (() => new Date());
  const now = clock();
  const deps: PublisherDeps = {
    openStorage: (cfg) => openStorage(cfg, {env: deps.env}),
    verifyShort,
    env: process.env,
    youtube: {},
    readVisibility,
    setPublishTime,
    ...options.deps,
  };
  const youtube: UploadDeps = {now: clock, ...deps.youtube};
  const scheduleDeps = {client: youtube.client as unknown as ScheduleApi | undefined, sleep: youtube.sleep};
  const summary: PublishRunSummary = {weeks: [], uploaded: [], due: [], checked: [], withdrawn: [], rescheduled: [], missed: [], failures: [], quotaStopped: null, notes: []};
  const fail = (failure: PublishFailure): void => {
    summary.failures.push(failure);
    log(`${failure.slotId ? `[${failure.slotId}] ` : ''}FAILED ${failure.stage}: ${failure.message}`);
  };
  const note = (text: string): void => {
    summary.notes.push(text);
    log(text);
  };
  const localTime = (slot: Slot): string => zonedIso(Date.parse(slot.publishAt), config.schedule.timezone).replace('T', ' ').slice(0, 16);
  /** What the run says once about an uploaded video whose .mp4 is in none of the week's folders before its time. */
  const deletedMessage = (slot: Slot): string =>
    `${slotLabel(slot)}: its .mp4 is in none of the week's folders (deleted?), but the video is on YouTube and still goes public at ${localTime(slot)}: deleting its files does not take it off YouTube's schedule. ` +
    `To keep it from going out, put the .mp4 in Skipped (OneDrive keeps deleted files in its recycle bin) before then, or set it to Private in YouTube Studio: ${studioUrl(slot.videoId!)}. If you only tidied up, there is nothing to do.`;

  if (config.mode !== 'review') {
    fail({slotId: null, stage: 'upload', message: 'config/channel.json has "mode": "auto": the daily job uploads, and there are no approved weeks to publish. Set "mode" to "review" to publish weeks.'});
    return summary;
  }

  // Storage is read on every run: the owner decides there, and a week whose commit was lost is only there, the very first
  // week included. Only when the repository has no week record and storage is not set up is there nothing to read.
  let storage: Storage;
  try {
    storage = deps.openStorage(config);
    log(await storage.check());
  } catch (error) {
    if (listWeeks().length === 0 && error instanceof StorageError && error.reason === 'missing-secrets') {
      log(`Nothing to publish: no week has been made yet (content/weeks has no week record), and storage is not set up to look for one: ${message(error).split('\n')[0]}`);
      return summary;
    }
    fail({slotId: null, stage: 'storage', message: `${message(error)}\n  Nothing was uploaded.`});
    return summary;
  }
  const labels = weeksAround(now, config);
  const logged = new Set<string>();
  const logOnce = (line: string): void => {
    if (logged.has(line)) return;
    logged.add(line);
    log(line);
  };
  const readWeeks = async (): Promise<Map<string, Manifest>> => {
    const found = new Map<string, Manifest>();
    for (const week of labels) {
      const manifest = await openWeek(week, storage, logOnce);
      if (manifest) found.set(week, manifest);
    }
    return found;
  };
  // A first look, so that a run with nothing to do ends without the lease, YouTube or a write.
  let opened: Map<string, Manifest>;
  try {
    opened = await readWeeks();
  } catch (error) {
    fail({slotId: null, stage: 'storage', message: `${message(error)}\n  Nothing was uploaded.`});
    return summary;
  }
  summary.weeks = [...opened.keys()];
  if (opened.size === 0 || !hasWork([...opened.values()], now, config, loadLedger())) {
    log(`Nothing to publish or check now (weeks looked at: ${labels.join(', ')}${opened.size === 0 ? '; none of them has a plan' : ''}).`);
    return summary;
  }
  const age = signInAge(config, deps.env, now);
  if (age?.message) note(`warning: ${age.message}`);

  // One publish run at a time, on GitHub or on the owner's computer.
  let lease: Lease | null = null;
  if (!dryRun) {
    try {
      const acquired = await acquireLease(storage, {runId: leaseRunId(deps.env), now: () => clock().getTime()});
      if ('heldBy' in acquired) {
        const holders = acquired.heldBy.map((holder) => `${holder.runId.startsWith('github-') ? `GitHub run ${holder.runId.split('-')[1]}` : 'a run on a computer'}, until ${zonedIso(Date.parse(holder.expiresAt), config.schedule.timezone).slice(11, 16)} at the latest`);
        fail({
          slotId: null,
          stage: 'storage',
          message: `Another publish run is going (${holders.join('; ')}), so this one uploaded nothing: two runs at once could post a video twice. Let that one finish, then run this again if anything is left.`,
        });
        return summary;
      }
      lease = acquired;
    } catch (error) {
      fail({slotId: null, stage: 'storage', message: `${message(error)}\n  Nothing was uploaded.`});
      return summary;
    }
  }

  try {
    // Read again now that no other publish run can write: one that held the lease while this one waited for it may
    // have uploaded a video, and working from the first look would record that video as never uploaded.
    if (lease) {
      try {
        opened = await readWeeks();
      } catch (error) {
        fail({slotId: null, stage: 'storage', message: `${message(error)}\n  Nothing was uploaded.`});
        return summary;
      }
      summary.weeks = [...opened.keys()];
    }
    await publishWeeks(opened);
  } finally {
    if (lease) await lease.release();
  }
  return summary;

  async function publishWeeks(weeks: ReadonlyMap<string, Manifest>): Promise<void> {
    // Every week as storage shows it now: the owner's moves on the phone, and anything a lost commit missed.
    const manifests = new Map<string, Manifest>();
    const seenByWeek = new Map<string, Seen>();
    try {
      for (const [week, before] of weeks) {
        const seen = await scanWeek(storage, week);
        const result = reconcile(before, {seen, ledger: loadLedger(), now, minLeadMinutes: config.schedule.minLeadMinutes, reserved: config.schedule.reserved});
        for (const change of result.changes) log(change);
        for (const warning of result.warnings) log(`warning: ${warning}`);
        manifests.set(week, result.manifest);
        seenByWeek.set(week, seen);
        summary.missed.push(...result.manifest.slots.filter((slot) => slot.status === 'missed' && before.slots.find((entry) => entry.id === slot.id)?.status !== 'missed').map((slot) => slot.id));
      }
    } catch (error) {
      fail({slotId: null, stage: 'storage', message: `${message(error)}\n  Nothing was uploaded.`});
      return;
    }

    const update = (week: string, slot: Slot): void => {
      const manifest = manifests.get(week)!;
      manifests.set(week, {...manifest, slots: manifest.slots.map((entry) => (entry.id === slot.id ? slot : entry))});
    };
    const current = (week: string, id: string): Slot => manifests.get(week)!.slots.find((entry) => entry.id === id)!;
    const saveAll = async (readme: boolean): Promise<void> => {
      if (dryRun) return;
      for (const manifest of manifests.values()) await saveWeek(manifest, storage, {now: clock(), log, readme, notes: age?.message ? [age.message] : [], view: weekView(config)});
    };
    const record = (publication: Publication): void => {
      const ledger = loadLedger();
      ledger.published.push(publication);
      saveLedger(ledger);
    };

    // A video the weeks record as uploaded must be in the ledger, or a later run could take it for unposted.
    if (!dryRun) {
      const ledger = loadLedger();
      const missing: Publication[] = [];
      for (const manifest of manifests.values()) {
        for (const slot of manifest.slots) {
          if (!POSTED.includes(slot.status) || slot.videoId === null) continue;
          if (ledger.published.some((entry) => entry.topicId === slot.topicId && entry.language === slot.language)) continue;
          missing.push({topicId: slot.topicId, language: slot.language, videoId: slot.videoId, url: slot.url ?? shortUrl(slot.videoId), channelId: slot.channelId, privacyStatus: 'private', publishedAt: slot.uploadedAt ?? now.toISOString()});
        }
      }
      if (missing.length > 0) {
        saveLedger({published: [...ledger.published, ...missing]});
        note(`Added ${missing.length} upload${missing.length === 1 ? '' : 's'} that the weeks record and the ledger did not: ${missing.map((entry) => entry.url).join(', ')}`);
      }
    }
    // A video on YouTube whose files are still in Approved (a run stopped right after its upload) goes to Posted.
    // Files the owner moved to Skipped or Review stay there: that is a decision, handled below.
    if (!dryRun) {
      for (const [week, manifest] of manifests) {
        const seen = seenByWeek.get(week)!;
        for (const slot of manifest.slots) {
          if (!isPosted(slot.status) || slot.status === 'withdrawn') continue;
          const where = seen.get(slotFile(slot, 'mp4')) ?? [];
          if (!where.includes('Approved') || movedOutOfApproved(where)) continue;
          try {
            for (const problem of await moveSlotFiles(storage, slot, week, seen, 'Posted')) log(`warning: ${problem}`);
          } catch (error) {
            log(`warning: could not move the files of ${slotLabel(slot)} to Posted: ${message(error).split('\n')[0]}`);
          }
        }
      }
    }
    await saveAll(false);

    // The owner changed their mind after an upload: off YouTube's schedule, or back on it. A slot the owner keeps free posts nothing.
    let extraUnits = 0;
    for (const [week, manifest] of manifests) {
      for (const {slot, change, because} of scheduleChanges(manifest, seenByWeek.get(week)!, now, config.schedule)) {
        const label = slotLabel(slot);
        const kept = because === 'reserved' ? `the slot is kept free for ${reservationFor(config.schedule, slot.date, slot.index, slot.language)?.note ?? "the owner's own video"} (schedule.reserved)` : null;
        if (dryRun) {
          log(`would ${change === 'withdraw' ? 'take off its schedule' : 'schedule again'} ${label} (${slot.url})${kept ? `: ${kept}` : ''}`);
          continue;
        }
        const goal = change === 'withdraw' ? null : slot.publishAt;
        try {
          const result = await deps.setPublishTime(credentialsFromEnv(slot.language, deps.env), slot.videoId!, goal, slot.language, scheduleDeps);
          extraUnits += SCHEDULE_CHANGE_UNITS;
          if (result.tooLate) {
            update(week, {...slot, status: 'public', checkedAt: clock().toISOString()});
            fail({
              slotId: slot.id,
              stage: 'schedule',
              message: `${label}: ${kept ?? 'its .mp4 was moved out of Approved'}, but the video is public already, and ${kept ? 'that' : 'moving files'} does not take it down. Set it to Private or delete it in YouTube Studio: ${studioUrl(slot.videoId!)}`,
            });
          } else if (change === 'withdraw') {
            update(week, {...slot, status: 'withdrawn', lastError: null});
            summary.withdrawn.push(slot.id);
            note(
              kept
                ? `${label}: ${kept}, so it was taken off YouTube's schedule. It stays private there and does not go public at ${localTime(slot)}. To post it after all, take the slot out of schedule.reserved and move its .mp4 to Approved before then.`
                : `${label}: you moved it out of Approved, so it was taken off YouTube's schedule. It stays private there and does not go public at ${localTime(slot)}. Move it back to Approved before then to have it scheduled again.`,
            );
          } else if (result.privacyStatus === 'private' && result.publishAt !== null) {
            const back: Slot = {...slot, status: 'scheduled', lastError: null};
            update(week, back);
            summary.rescheduled.push(slot.id);
            note(`${label}: back in Approved, so it is scheduled again for ${localTime(slot)}.`);
            try {
              for (const problem of await moveSlotFiles(storage, back, week, seenByWeek.get(week)!, 'Posted')) log(`warning: ${problem}`);
            } catch (error) {
              log(`warning: could not move the files of ${label} to Posted: ${message(error).split('\n')[0]}`);
            }
          } else {
            note(`warning: ${label}: back in Approved, but YouTube shows it ${result.privacyStatus ?? 'without a privacy status'}, so it was left as it is. Schedule it in YouTube Studio if you want it out: ${studioUrl(slot.videoId!)}`);
          }
        } catch (error) {
          update(week, {...slot, lastError: message(error)});
          fail({
            slotId: slot.id,
            stage: 'schedule',
            message:
              change === 'withdraw'
                ? `${label}: ${kept ?? 'you moved it out of Approved'}, but it could not be taken off YouTube's schedule, so it goes public at ${localTime(slot)} unless you set it to Private in YouTube Studio: ${studioUrl(slot.videoId!)}\n  ${message(error)}`
                : `${label}: you moved it back to Approved, but it could not be scheduled again; it stays private. Schedule it in YouTube Studio: ${studioUrl(slot.videoId!)}\n  ${message(error)}`,
          });
        }
      }
    }

    // An uploaded video whose .mp4 is in no folder before its time: a deletion is not a decision taken from the folders (it
    // can be tidying up), so it stays on YouTube's schedule, and the run fails once to say so. The upload path does the same.
    for (const [week, manifest] of manifests) {
      for (const slot of deletedBeforeTime(manifest, seenByWeek.get(week)!, now, config.schedule)) {
        const said = deletedMessage(slot);
        if (slot.lastError === said) {
          log(`warning: ${slotLabel(slot)}: its .mp4 is still in none of the week's folders, and it goes public at ${localTime(slot)} (said before).`);
        } else if (dryRun) {
          log(`warning: ${said}`);
        } else {
          update(week, {...slot, lastError: said});
          fail({slotId: slot.id, stage: 'schedule', message: said});
        }
      }
    }

    // Did the videos whose time has passed go public?
    let checks = 0;
    for (const [week, manifest] of manifests) {
      const due = dueForCheck(manifest, now);
      const byLanguage = new Map<Language, Slot[]>();
      for (const slot of due) byLanguage.set(slot.language, [...(byLanguage.get(slot.language) ?? []), slot]);
      for (const [language, slots] of byLanguage) {
        let seen;
        try {
          seen = await deps.readVisibility(credentialsFromEnv(language, deps.env), slots.map((slot) => slot.videoId!), language, youtube);
          checks += Math.ceil(slots.length / 50);
        } catch (error) {
          note(`warning: could not check whether the ${LANGUAGE_INFO[language].name} videos went public: ${message(error).split('\n')[0]}`);
          continue;
        }
        for (const slot of slots) {
          const state = seen.get(slot.videoId!);
          const checkedAt = clock().toISOString();
          const where = seenByWeek.get(week)!.get(slotFile(slot, 'mp4')) ?? [];
          // Not wanted any more, and not taken off its schedule before its time: moved out of Approved, or its slot kept free
          // for the owner, after the last publish run before then (or the change did not go through, which was said then).
          // A slot can also be kept free only after the video's time, as a rule for the weeks to come, and the run cannot
          // tell that from one kept free too late: config/channel.json does not say when it changed. So what it says about
          // such a slot covers both.
          const kept = slot.status === 'scheduled' ? reservationFor(config.schedule, slot.date, slot.index, slot.language) : null;
          const movedOut = slot.status === 'scheduled' && movedOutOfApproved(where);
          const unwanted = kept !== null || movedOut;
          if (!state?.found) {
            update(week, {...slot, status: 'removed', checkedAt});
            note(`warning: ${slotLabel(slot)}: ${slot.url} is no longer on YouTube (deleted or removed). It is not uploaded again; the ledger keeps it.`);
          } else if (state.uploadStatus === 'rejected' || state.uploadStatus === 'failed' || state.uploadStatus === 'deleted') {
            update(week, {...slot, status: 'removed', checkedAt});
            fail({slotId: slot.id, stage: 'check', message: `${slotLabel(slot)}: YouTube shows the upload as ${state.uploadStatus}, so it never went out. It is not uploaded again; see why in YouTube Studio: ${studioUrl(slot.videoId!)}`});
          } else if (state.privacyStatus === 'public') {
            update(week, {...slot, status: 'public', checkedAt});
            if (unwanted) {
              fail({
                slotId: slot.id,
                stage: 'check',
                message: kept
                  ? `${slotLabel(slot)} went public at its time, and its slot is kept free for ${kept.note} now (schedule.reserved). If you kept it free only after its time, there is nothing to do. ` +
                    `If you kept it free before then, no publish run took it off YouTube's schedule in time (the slot was kept free after the last run before its time, or taking it off did not go through), and keeping a slot free does not take a video down: set it to Private or delete it in YouTube Studio: ${studioUrl(slot.videoId!)}`
                  : `${slotLabel(slot)} went public at its time, but its .mp4 is now in ${where.includes('Skipped') ? 'Skipped' : 'Review'}: it was moved there after the last publish run before its time. Moving files does not take a video down: set it to Private or delete it in YouTube Studio: ${studioUrl(slot.videoId!)}`,
              });
            }
          } else if (kept) {
            // Left private, which is what taking it off the schedule would have done, and not checked again. But only a slot
            // kept free before its time explains that (the owner set it to Private by hand, as advised close to its time):
            // one kept free only after it leaves YouTube's failure to publish it, which is said once, as for any video.
            update(week, {...slot, status: 'withdrawn', checkedAt});
            fail({
              slotId: slot.id,
              stage: 'check',
              message:
                `${slotLabel(slot)}: it is still ${state.privacyStatus} on YouTube after its time, and its slot is kept free for ${kept.note} now (schedule.reserved), so it is left as it is. ` +
                `If you kept the slot free before its time, there is nothing to do. If you kept it free only after its time and meant the video to go out: ${heldPrivateAdvice(slot.url ?? slot.videoId!)}`,
            });
          } else if (unwanted) {
            // YouTube did not publish it, and the owner no longer wants it: that is what taking it off the schedule would have done.
            update(week, {...slot, status: 'withdrawn', checkedAt});
            note(`${slotLabel(slot)}: it is still ${state.privacyStatus} on YouTube and you moved it out of Approved, so it is left private.`);
          } else {
            const first = slot.status !== 'held-private';
            update(week, {...slot, status: 'held-private', checkedAt});
            if (first) fail({slotId: slot.id, stage: 'check', message: `${slotLabel(slot)}: ${heldPrivateAdvice(slot.url ?? slot.videoId!)}${state.privacyStatus === 'unlisted' ? ' (It is unlisted, not private.)' : ''}`});
            else note(`warning: ${slotLabel(slot)}: ${slot.url} is still ${state.privacyStatus} after its time (reported before).`);
          }
          summary.checked.push({slotId: slot.id, status: current(week, slot.id).status});
        }
      }
    }

    // Uploads, earliest first across the weeks.
    const due: Array<{week: string; slot: Slot}> = [...manifests].flatMap(([week, manifest]) => dueForUpload(manifest, now, config.schedule).map((slot) => ({week, slot})));
    due.sort((a, b) => a.slot.publishAt.localeCompare(b.slot.publishAt));
    summary.due = due.map(({slot}) => slot.id);
    if (due.length === 0) log('No approved video is due for upload now.');
    if (dryRun) {
      for (const {slot} of due) log(`would upload ${slotLabel(slot)} (${slotFile(slot, 'mp4')}), scheduled for ${slot.publishAt}`);
      return;
    }

    /**
     * What a video's files and its time on YouTube need once it is there and recorded, also when the upload ended in an
     * error: a move out of Approved made while it was uploading still counts, so it is taken off the schedule at once.
     */
    const settleFiles = async (week: string, posted: Slot, label: string, credentials: ReturnType<typeof credentialsFromEnv>): Promise<void> => {
      const seen = seenByWeek.get(week)!;
      const withUploadError = (text: string): string => [posted.lastError, text].filter(Boolean).join('\n');
      let after: Folder[] | null = null;
      try {
        after = await foldersNow(storage, week, posted);
      } catch (error) {
        log(`warning: could not look at the folders of ${label} after its upload; the next run does: ${message(error).split('\n')[0]}`);
      }
      if (after !== null && after.length === 0) {
        // Deleted while it was uploading: the same rule as for a video deleted after its upload. It stays on the schedule,
        // and the run says so once.
        seen.set(slotFile(posted, 'mp4'), after);
        const said = deletedMessage(posted);
        update(week, {...posted, lastError: withUploadError(said)});
        fail({slotId: posted.id, stage: 'schedule', message: said});
        await saveWeek(manifests.get(week)!, storage, {now: clock(), log, view: weekView(config)});
        try {
          for (const problem of await moveSlotFiles(storage, posted, week, seen, 'Posted')) log(`warning: ${problem}`);
        } catch (error) {
          log(`warning: could not move the captions and record of ${label} to Posted: ${message(error).split('\n')[0]}`);
        }
        return;
      }
      if (after !== null && movedOutOfApproved(after)) {
        seen.set(slotFile(posted, 'mp4'), after);
        try {
          const change = await deps.setPublishTime(credentials, posted.videoId!, null, posted.language, scheduleDeps);
          extraUnits += SCHEDULE_CHANGE_UNITS;
          if (change.tooLate) {
            fail({slotId: posted.id, stage: 'schedule', message: `${label}: its .mp4 was moved out of Approved during the upload, but YouTube shows the video public already. Set it to Private or delete it in YouTube Studio: ${studioUrl(posted.videoId!)}`});
          } else {
            update(week, {...posted, status: 'withdrawn'});
            summary.withdrawn.push(posted.id);
            note(`${label}: its .mp4 was moved out of Approved while it was uploading, so it was taken off YouTube's schedule at once. It stays private there; move it back to Approved before ${localTime(posted)} to have it scheduled again.`);
          }
        } catch (error) {
          update(week, {...posted, lastError: withUploadError(message(error))});
          fail({
            slotId: posted.id,
            stage: 'schedule',
            message: `${label}: its .mp4 was moved out of Approved while it was uploading, but it could not be taken off YouTube's schedule, so it goes public at ${localTime(posted)} unless you set it to Private in YouTube Studio: ${studioUrl(posted.videoId!)}\n  ${message(error)}`,
          });
        }
        await saveWeek(manifests.get(week)!, storage, {now: clock(), log, view: weekView(config)});
        return;
      }
      try {
        for (const problem of await moveSlotFiles(storage, posted, week, seen, 'Posted')) log(`warning: ${problem}`);
      } catch (error) {
        log(`warning: ${label} is uploaded and recorded, but its files could not be moved to Posted: ${message(error).split('\n')[0]}`);
      }
    };

    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-publish-'));
    const blockedLanguages = new Map<Language, string>();
    try {
      for (const {week, slot} of due) {
        const label = slotLabel(slot);
        const language = slot.language;
        const name = LANGUAGE_INFO[language].name;
        const blocked = blockedLanguages.get(language);
        if (blocked) {
          log(`[${slot.id}] not uploaded: ${blocked}`);
          continue;
        }
        if (reservationFor(config.schedule, slot.date, slot.index, slot.language)) {
          log(`[${slot.id}] not uploaded: the slot is kept free for the owner's own video (schedule.reserved).`);
          continue;
        }
        const quota = quotaToday(loadLedger(), clock(), config.quota, checks, extraUnits);
        if (!quota.canUpload) {
          summary.quotaStopped = quota.reason;
          note(`Stopping: ${quota.reason}. The YouTube quota resets at midnight Pacific Time; the next run uploads the rest.`);
          break;
        }

        // Refused before anything is downloaded or sent.
        const channel = config.youtube.channels[language];
        const refuse = (text: string): void => {
          update(week, {...current(week, slot.id), lastError: text});
          fail({slotId: slot.id, stage: 'verify', message: `${label}: ${text}`});
        };
        if (!channel.channelId) {
          const why = `youtube.channels.${language}.channelId is not set in config/channel.json, and a scheduled upload is refused without it: nothing would confirm that the token belongs to the ${name} channel.`;
          blockedLanguages.set(language, why);
          refuse(why);
          continue;
        }
        let credentials;
        try {
          credentials = credentialsFromEnv(language, deps.env);
        } catch (error) {
          blockedLanguages.set(language, message(error).split('\n')[0]!);
          refuse(message(error));
          continue;
        }
        if (slot.metadata === null || slot.videoSha256 === null) {
          refuse('the week does not record its title, description or file hash; run the weekly job for this week again to make it.');
          continue;
        }
        // The 59-second gate cannot tell: a preview's background music fills the audio track as a voice would.
        if (!slot.narrated) {
          refuse(`it was made without a voice-over (a preview), and a preview is never uploaded. Run the weekly job for ${week} again: it makes the video again with the voice, into Review for your approval.`);
          continue;
        }
        // What this language's video is made from: the shared pictures and its own narration. Another language's script
        // may change meanwhile, for example when a later week tightens it for a channel that shows the topic later.
        if (!matchesStoryboard(slot, currentStoryboard(slot.topicId), slot.language)) {
          refuse(`its storyboard changed after the video was made, so the video no longer matches it. Run the weekly job for ${week} again: it makes the video again and puts it in Review for your approval.`);
          continue;
        }
        if (slot.template !== null && slot.template !== config.brand.template) {
          refuse(`it is drawn in the "${slot.template}" template and the channel now uses "${config.brand.template}". Run the weekly job for ${week} again to make it again.`);
          continue;
        }
        // Burned-in captions are part of the look: with them on the picture and the caption track uploaded too, the narration would show twice.
        if (slot.burnCaptions !== channelBurnsCaptions(config)) {
          refuse(
            `it was made ${slot.burnCaptions ? 'with' : 'without'} burned-in captions, and the channel has them ${channelBurnsCaptions(config) ? 'on' : 'off'} now (brand.burnCaptions). Run the weekly job for ${week} again to make it again.`,
          );
          continue;
        }

        if (lease) {
          try {
            await lease.renew(clock().getTime());
          } catch (error) {
            fail({slotId: slot.id, stage: 'storage', message: `${label}: could not renew this run's lease in storage, so it uploads nothing more: ${message(error).split('\n')[0]}`});
            break;
          }
        }
        const seen = seenByWeek.get(week)!;
        const video = path.join(scratch, slotFile(slot, 'mp4'));
        const captions = path.join(scratch, slotFile(slot, 'srt'));
        try {
          await storage.download(weekFolder(week, 'Approved'), slotFile(slot, 'mp4'), video);
          const srtFolder = (seen.get(slotFile(slot, 'srt')) ?? [])[0];
          if (slot.hasCaptions && config.youtube.uploadCaptions && srtFolder) await storage.download(weekFolder(week, srtFolder), slotFile(slot, 'srt'), captions);
        } catch (error) {
          fail({slotId: slot.id, stage: 'storage', message: `${label}: ${message(error)}`});
          continue;
        }
        if (sha256File(video) !== slot.videoSha256) {
          refuse(`${slotFile(slot, 'mp4')} in Approved is not the file that was made (its contents differ). It was not uploaded. Put the original back, or run the weekly job for ${week} again to make it again.`);
          continue;
        }
        const report = await deps.verifyShort(video, {deep: true});
        if (!report.ok) {
          // A file far longer than 59 s is most likely a 3-minute Short put in Approved by hand: say what it is.
          const long = report.durationSeconds > longestLength(FORMATS.short59).seconds + 1;
          refuse(
            `the file fails verification and is not uploaded:\n${formatReport(report)}` +
              (long
                ? `\nIt is ${report.durationSeconds.toFixed(1)} s long. If it is a 3-minute Short: the publish job posts 59-second Shorts only and does not know that format yet, so the owner uploads those by hand for now. Take it out of Approved.`
                : ''),
          );
          continue;
        }

        // The owner may have changed their mind while the file was being checked: the folder decides, as it is now.
        let before: Folder[];
        try {
          before = await foldersNow(storage, week, slot);
        } catch (error) {
          fail({slotId: slot.id, stage: 'storage', message: `${label}: could not look at the Approved folder again before the upload, so it was not uploaded: ${message(error).split('\n')[0]}`});
          continue;
        }
        if (!before.includes('Approved') || movedOutOfApproved(before)) {
          seen.set(slotFile(slot, 'mp4'), before);
          log(`[${slot.id}] not uploaded: its .mp4 left Approved while this run was checking it${before.length > 0 ? ` (it is in ${before.join(' and ')} now)` : ''}.`);
          continue;
        }

        // A computer that slept since the renewal has lost the lease: another run may be uploading this very video.
        if (lease && clock().getTime() >= lease.expiresAt()) {
          fail({slotId: slot.id, stage: 'storage', message: `${label}: this run's lease ran out while the video was being checked, so it uploads nothing more. The next run uploads the rest.`});
          break;
        }

        // A clone of a real person's voice needs YouTube's altered or synthetic content label, whatever the config says.
        const clonedVoice = narratedInClone(config, slot.topicId, language, slot.clonedVoice);
        if (clonedVoice && !config.youtube.containsSyntheticMedia) log(`[${slot.id}] narrated in a voice marked as a clone, so it goes up with YouTube's altered or synthetic content label.`);
        let result;
        try {
          const {uploadShort} = await import('../youtube/upload');
          result = await uploadShort(
            {
              file: video,
              language,
              metadata: slot.metadata,
              privacyStatus: 'private',
              publishAt: slot.publishAt,
              categoryId: config.youtube.categoryId,
              containsSyntheticMedia: config.youtube.containsSyntheticMedia || clonedVoice,
              clonedVoice,
              notifySubscribers: config.youtube.notifySubscribers,
              captionsFile: fs.existsSync(captions) ? captions : null,
              playlistId: channel.playlistId,
              expectedChannelId: channel.channelId,
            },
            credentials,
            youtube,
          );
        } catch (error) {
          const videoId = error instanceof YoutubeError ? error.videoId : null;
          if (videoId) {
            // The video reached YouTube whatever the error says: recorded, so it is never uploaded again and its time is checked like any other.
            const url = shortUrl(videoId);
            const uploadedAt = clock().toISOString();
            record({topicId: slot.topicId, language, videoId, url, channelId: error instanceof YoutubeError && error.reason === 'channel-mismatch' ? null : channel.channelId, privacyStatus: 'unknown', publishedAt: uploadedAt});
            const kept: Slot = {...current(week, slot.id), status: 'scheduled', videoId, url, channelId: channel.channelId, uploadedAt, lastError: message(error)};
            update(week, kept);
            fail({
              slotId: slot.id,
              stage: 'upload',
              message: `${label}: ${message(error)}\n  The video is on YouTube (${url}). It is recorded in the ledger, so it is never uploaded again, and after its time the publish job checks whether it went public. Look at it in YouTube Studio now: ${studioUrl(videoId)}`,
            });
            await saveWeek(manifests.get(week)!, storage, {now: clock(), log, view: weekView(config)});
            await settleFiles(week, kept, label, credentials);
            continue;
          }
          update(week, {...current(week, slot.id), lastError: message(error)});
          fail({slotId: slot.id, stage: 'upload', message: `${label}: ${uploadFailureMessage(error)}`});
          if (error instanceof YoutubeError && error.reason === 'quotaExceeded') {
            summary.quotaStopped = 'YouTube answered quotaExceeded';
            note('Stopping: the project\'s YouTube quota is used up for today. It resets at midnight Pacific Time; the next run uploads the rest.');
            break;
          }
          if (error instanceof YoutubeError && error.reason === 'uploadLimitExceeded') blockedLanguages.set(language, `the ${name} channel reached YouTube's daily upload limit; the next run tries again.`);
          continue;
        }

        // The record first: from here on this video exists, whatever happens to the files.
        const publication: Publication = {topicId: slot.topicId, language, videoId: result.videoId, url: result.url, channelId: result.channelId, privacyStatus: result.privacyStatus, publishedAt: clock().toISOString()};
        record(publication);
        const posted: Slot = {...current(week, slot.id), status: 'scheduled', videoId: result.videoId, url: result.url, channelId: result.channelId, uploadedAt: publication.publishedAt, lastError: null};
        update(week, posted);
        summary.uploaded.push({slotId: slot.id, url: result.url});
        log(`[${slot.id}] uploaded ${result.url} to "${result.channelTitle}", private until ${slot.publishAt}`);
        for (const warning of result.warnings) log(`[${slot.id}] upload warning: ${warning}`);
        // Recorded next to the videos too, so a run whose commit is lost is caught up from storage.
        await saveWeek(manifests.get(week)!, storage, {now: clock(), log, view: weekView(config)});

        await settleFiles(week, posted, label, credentials);
      }
    } finally {
      fs.rmSync(scratch, {recursive: true, force: true});
    }

    // The .srt and .json follow an .mp4 the owner moved on the phone.
    for (const [week, manifest] of manifests) {
      try {
        for (const problem of await tidyCompanions(storage, manifest, seenByWeek.get(week)!, config.schedule)) log(`warning: ${problem}`);
      } catch (error) {
        log(`warning: could not move the captions and records of ${week} after their videos: ${message(error).split('\n')[0]}`);
      }
    }

    await saveAll(true);
    log(
      `Done: ${summary.uploaded.length} uploaded, ${summary.withdrawn.length} taken off the schedule, ${summary.rescheduled.length} scheduled again, ${summary.checked.length} checked, ${summary.missed.length} missed, ${summary.failures.length} failed.`,
    );
  }
}
