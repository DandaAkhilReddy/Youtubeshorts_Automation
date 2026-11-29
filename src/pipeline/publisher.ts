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
 *  - the ledger is read before every upload and written right after it, so a
 *    crash cannot cause a second upload, and the uploader also looks for the
 *    same title on the channel first
 *  - a file that is not byte for byte the one made, a storyboard changed since,
 *    or a video that fails verification is refused
 *  - a scheduled upload needs the channel id in config/channel.json, which the
 *    uploader compares with the token's channel
 *  - quota is counted before each upload; when it runs out the run stops and
 *    the next one carries on
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {formatReport, verifyShort} from '../render/verify';
import {POSTED, isPosted, listWeeks, slotFile, type Manifest, type Slot} from '../schedule/manifest';
import {currentWeek} from '../schedule/plan';
import {dueForCheck, dueForUpload, quotaToday, reconcile, slotLabel, type Seen} from '../schedule/state';
import {addDays, formatWeek, isoWeekOf, isoWeekMonday} from '../schedule/time';
import {openStorage, signInAge} from '../storage/index';
import type {Storage} from '../storage/types';
import {credentialsFromEnv} from '../youtube/credentials';
import {YoutubeError} from '../youtube/errors';
import type {UploadDeps} from '../youtube/upload';
import {heldPrivateAdvice, readVisibility} from '../youtube/visibility';
import type {Config} from './config';
import {uploadFailureMessage} from './daily';
import {storyboardPath} from './paths';
import {sha256File} from './produce';
import {loadLedger, saveLedger, type Ledger, type Publication} from './topics';
import {moveSlotFiles, openWeek, saveWeek, scanWeek, weekFolder} from './weekStore';

export type PublisherDeps = {
  openStorage: (config: Config) => Storage;
  verifyShort: typeof verifyShort;
  /** Where the YouTube and OneDrive credentials are read from. */
  env: NodeJS.ProcessEnv;
  /** Passed to the uploader and the visibility check: a stand-in YouTube client, its clock and waits. */
  youtube: UploadDeps;
  readVisibility: typeof readVisibility;
};

export type PublishRunOptions = {
  config: Config;
  /** Say what would be uploaded, and change nothing. */
  dryRun: boolean;
  log: (line: string) => void;
  now?: () => Date;
  deps?: Partial<PublisherDeps>;
};

export type PublishFailure = {slotId: string | null; stage: 'storage' | 'verify' | 'upload' | 'check' | 'record'; message: string};

export type PublishRunSummary = {
  weeks: string[];
  uploaded: Array<{slotId: string; url: string}>;
  /** Slot ids that would be uploaded (dry run) or were due. */
  due: string[];
  checked: Array<{slotId: string; status: string}>;
  missed: string[];
  failures: PublishFailure[];
  /** Why uploading stopped early for quota, or null. */
  quotaStopped: string | null;
  notes: string[];
};

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The weeks a run looks at: the one before (for videos whose time just passed), this one and the next. */
export function weeksAround(now: Date, config: Config): string[] {
  const current = currentWeek(now, config.schedule);
  const monday = isoWeekMonday(current);
  return [formatWeek(isoWeekOf(addDays(monday, -7))), current, formatWeek(isoWeekOf(addDays(monday, 7)))];
}

/** Whether anything in these weeks could need storage or YouTube now; when not, the run touches neither. */
function hasWork(manifests: readonly Manifest[], now: Date, config: Config, ledger: Ledger): boolean {
  const ahead = now.getTime() + config.schedule.uploadAheadHours * 3_600_000;
  const inLedger = (slot: Slot): boolean => ledger.published.some((entry) => entry.topicId === slot.topicId && entry.language === slot.language);
  return manifests.some((manifest) =>
    manifest.slots.some((slot) => {
      const at = Date.parse(slot.publishAt);
      // Waiting for the owner or for its upload, or its time has come (it is then marked missed).
      if ((slot.status === 'review' || slot.status === 'approved') && at <= ahead) return true;
      if (slot.status === 'planned' || slot.status === 'failed') return at <= now.getTime();
      if (isPosted(slot.status)) return dueForCheck({...manifest, slots: [slot]}, now).length > 0 || !inLedger(slot);
      // Skipped or missed, but on YouTube after all (uploaded by hand): the week is told.
      return inLedger(slot);
    }),
  );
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
    ...options.deps,
  };
  const youtube: UploadDeps = {now: clock, ...deps.youtube};
  const summary: PublishRunSummary = {weeks: [], uploaded: [], due: [], checked: [], missed: [], failures: [], quotaStopped: null, notes: []};
  const fail = (failure: PublishFailure): void => {
    summary.failures.push(failure);
    log(`${failure.slotId ? `[${failure.slotId}] ` : ''}FAILED ${failure.stage}: ${failure.message}`);
  };
  const note = (text: string): void => {
    summary.notes.push(text);
    log(text);
  };

  if (config.mode !== 'review') {
    fail({slotId: null, stage: 'upload', message: 'config/channel.json has "mode": "auto": the daily job uploads, and there are no approved weeks to publish. Set "mode" to "review" to publish weeks.'});
    return summary;
  }

  const known = new Set(listWeeks());
  const weeks = weeksAround(now, config).filter((week) => known.has(week));
  summary.weeks = weeks;
  const planned = weeks.map((week) => openWeek(week, null, log));
  const repoManifests = (await Promise.all(planned)).filter((manifest): manifest is Manifest => manifest !== null);
  if (repoManifests.length === 0 || !hasWork(repoManifests, now, config, loadLedger())) {
    log(`Nothing to publish or check now (weeks looked at: ${weeksAround(now, config).join(', ')}${weeks.length === 0 ? '; none of them has a plan' : ''}).`);
    return summary;
  }

  let storage: Storage;
  try {
    storage = deps.openStorage(config);
    log(await storage.check());
  } catch (error) {
    fail({slotId: null, stage: 'storage', message: `${message(error)}\n  Nothing was uploaded.`});
    return summary;
  }
  const age = signInAge(config, deps.env, now);
  if (age?.message) note(`warning: ${age.message}`);

  // Every week as storage shows it now: the owner's moves on the phone, and anything a lost commit missed.
  const manifests = new Map<string, Manifest>();
  const seenByWeek = new Map<string, Seen>();
  try {
    for (const week of weeks) {
      const opened = await openWeek(week, storage, log);
      if (!opened) continue;
      const seen = await scanWeek(storage, week);
      const result = reconcile(opened, {seen, ledger: loadLedger(), now, minLeadMinutes: config.schedule.minLeadMinutes});
      for (const change of result.changes) log(change);
      for (const warning of result.warnings) log(`warning: ${warning}`);
      manifests.set(week, result.manifest);
      seenByWeek.set(week, seen);
      summary.missed.push(...result.manifest.slots.filter((slot) => slot.status === 'missed' && opened.slots.find((before) => before.id === slot.id)?.status !== 'missed').map((slot) => slot.id));
    }
  } catch (error) {
    fail({slotId: null, stage: 'storage', message: `${message(error)}\n  Nothing was uploaded.`});
    return summary;
  }

  const update = (week: string, slot: Slot): void => {
    const manifest = manifests.get(week)!;
    manifests.set(week, {...manifest, slots: manifest.slots.map((entry) => (entry.id === slot.id ? slot : entry))});
  };
  const saveAll = async (readme: boolean): Promise<void> => {
    if (dryRun) return;
    for (const manifest of manifests.values()) await saveWeek(manifest, storage, {now: clock(), log, readme, notes: age?.message ? [age.message] : []});
  };

  // A video the weeks record as uploaded must be in the ledger, or a later run could take it for unposted.
  if (!dryRun) {
    const ledger = loadLedger();
    const missing: Publication[] = [];
    for (const manifest of manifests.values()) {
      for (const slot of manifest.slots) {
        if (!POSTED.includes(slot.status) || slot.videoId === null) continue;
        if (ledger.published.some((entry) => entry.topicId === slot.topicId && entry.language === slot.language)) continue;
        missing.push({topicId: slot.topicId, language: slot.language, videoId: slot.videoId, url: slot.url ?? `https://www.youtube.com/shorts/${slot.videoId}`, channelId: slot.channelId, privacyStatus: 'private', publishedAt: slot.uploadedAt ?? now.toISOString()});
      }
    }
    if (missing.length > 0) {
      saveLedger({published: [...ledger.published, ...missing]});
      note(`Added ${missing.length} upload${missing.length === 1 ? '' : 's'} that the weeks record and the ledger did not: ${missing.map((entry) => entry.url).join(', ')}`);
    }
  }
  // A video on YouTube whose files are still in Approved or Review (a run stopped right after its upload) goes to Posted.
  if (!dryRun) {
    for (const [week, manifest] of manifests) {
      const seen = seenByWeek.get(week)!;
      for (const slot of manifest.slots) {
        if (!isPosted(slot.status)) continue;
        const where = seen.get(slotFile(slot, 'mp4')) ?? [];
        if (where.length === 0 || where.every((folder) => folder === 'Posted')) continue;
        try {
          for (const problem of await moveSlotFiles(storage, slot, week, seen, 'Posted')) log(`warning: ${problem}`);
        } catch (error) {
          log(`warning: could not move the files of ${slotLabel(slot)} to Posted: ${message(error).split('\n')[0]}`);
        }
      }
    }
  }
  await saveAll(false);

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
        if (!state?.found) {
          update(week, {...slot, status: 'removed', checkedAt});
          note(`warning: ${slotLabel(slot)}: ${slot.url} is no longer on YouTube (deleted or removed). It is not uploaded again; the ledger keeps it.`);
        } else if (state.privacyStatus === 'public') {
          update(week, {...slot, status: 'public', checkedAt});
        } else {
          const first = slot.status !== 'held-private';
          update(week, {...slot, status: 'held-private', checkedAt});
          if (first) fail({slotId: slot.id, stage: 'check', message: `${slotLabel(slot)}: ${heldPrivateAdvice(slot.url ?? slot.videoId!)}${state.privacyStatus === 'unlisted' ? ' (It is unlisted, not private.)' : ''}`});
          else note(`warning: ${slotLabel(slot)}: ${slot.url} is still ${state.privacyStatus} after its time (reported before).`);
        }
        summary.checked.push({slotId: slot.id, status: manifests.get(week)!.slots.find((entry) => entry.id === slot.id)!.status});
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
    return summary;
  }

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
      const quota = quotaToday(loadLedger(), clock(), config.quota, checks);
      if (!quota.canUpload) {
        summary.quotaStopped = quota.reason;
        note(`Stopping: ${quota.reason}. The YouTube quota resets at midnight Pacific Time; the next run uploads the rest.`);
        break;
      }

      // Refused before anything is downloaded or sent.
      const channel = config.youtube.channels[language];
      const refuse = (text: string): void => {
        update(week, {...slot, lastError: text});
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
        refuse(`it was made without a voice-over (a preview), and a preview is never uploaded. Run the weekly job for ${week} again to make it with the voice.`);
        continue;
      }
      const storyboardNow = fs.existsSync(storyboardPath(slot.topicId)) ? sha256File(storyboardPath(slot.topicId)) : null;
      if (storyboardNow !== slot.storyboardSha256) {
        refuse(`its storyboard changed after the video was made, so the video no longer matches it. Run the weekly job for ${week} again: it makes the video again and puts it in Review for your approval.`);
        continue;
      }
      if (slot.template !== null && slot.template !== config.brand.template) {
        refuse(`it is drawn in the "${slot.template}" template and the channel now uses "${config.brand.template}". Run the weekly job for ${week} again to make it again.`);
        continue;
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
        refuse(`the file fails verification and is not uploaded:\n${formatReport(report)}`);
        continue;
      }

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
            containsSyntheticMedia: config.youtube.containsSyntheticMedia,
            notifySubscribers: config.youtube.notifySubscribers,
            captionsFile: fs.existsSync(captions) ? captions : null,
            playlistId: channel.playlistId,
            expectedChannelId: channel.channelId,
          },
          credentials,
          youtube,
        );
      } catch (error) {
        update(week, {...slot, lastError: message(error)});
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
      const ledger = loadLedger();
      const publication: Publication = {topicId: slot.topicId, language, videoId: result.videoId, url: result.url, channelId: result.channelId, privacyStatus: result.privacyStatus, publishedAt: clock().toISOString()};
      ledger.published.push(publication);
      saveLedger(ledger);
      const posted: Slot = {...slot, status: 'scheduled', videoId: result.videoId, url: result.url, channelId: result.channelId, uploadedAt: publication.publishedAt, lastError: null};
      update(week, posted);
      summary.uploaded.push({slotId: slot.id, url: result.url});
      log(`[${slot.id}] uploaded ${result.url} to "${result.channelTitle}", private until ${slot.publishAt}`);
      for (const warning of result.warnings) log(`[${slot.id}] upload warning: ${warning}`);
      // Recorded next to the videos too, so a run whose commit is lost is caught up from storage.
      await saveWeek(manifests.get(week)!, storage, {now: clock(), log});
      try {
        for (const problem of await moveSlotFiles(storage, posted, week, seen, 'Posted')) log(`warning: ${problem}`);
      } catch (error) {
        log(`warning: ${label} is uploaded and recorded, but its files could not be moved to Posted: ${message(error).split('\n')[0]}`);
      }
    }
  } finally {
    fs.rmSync(scratch, {recursive: true, force: true});
  }

  await saveAll(true);
  log(`Done: ${summary.uploaded.length} uploaded, ${summary.checked.length} checked, ${summary.missed.length} missed, ${summary.failures.length} failed.`);
  return summary;
}
