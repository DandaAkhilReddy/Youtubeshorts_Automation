/**
 * Weekly production: plan the coming week, make every video in it, and put
 * each one in storage for the owner to review.
 *
 *   plan -> per topic: storyboard (written by the model when missing) ->
 *   checks -> per language: voice -> render -> verify -> <week>/Review/
 *
 * The manifest is saved after every video, in the repository and next to the
 * videos, so a run that stops halfway (the runner's time limit, a lost
 * connection) is continued by the next one, which makes only what is missing.
 * Storage is reached before anything is paid for: a run that could not deliver
 * its videos does not buy their voice-overs.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {isPosted, loadAllManifests, loadOverrides, slotFile, type Manifest, type Slot} from '../schedule/manifest';
import {comingWeek, parseDays, planWeek} from '../schedule/plan';
import {reconcile, slotLabel, type Seen} from '../schedule/state';
import {parseWeek, zonedIso} from '../schedule/time';
import {openStorage, signInAge} from '../storage/index';
import {StorageError, type Storage} from '../storage/types';
import type {Config} from './config';
import {ensureStoryboard, produceWithFit, type MakeOptions, type Writer} from './daily';
import {outputPaths, storyboardPath} from './paths';
import {loadStoryboard, produceShort, sha256File, type ProduceReport} from './produce';
import {loadCurriculum, loadLedger, type Topic} from './topics';
import {openWeek, removeSlotFiles, saveWeek, scanWeek, weekFolder} from './weekStore';

/** Everything the weekly run reaches outside the project for. Tests replace it. */
export type WeeklyDeps = {
  produceShort: typeof produceShort;
  writer: () => Promise<Writer>;
  openStorage: (config: Config) => Storage;
  env: NodeJS.ProcessEnv;
};

export type WeeklyOptions = {
  config: Config;
  /** "2026-W50", or null for the week after this one. */
  week: string | null;
  /** Which days: empty for all, a number for the first so many, or weekdays and dates ("mon-wed,sat"). */
  days?: string;
  /** Topic ids to make first, before content/weeks/overrides.json and the curriculum. */
  topics: readonly string[];
  languages: readonly Language[];
  /** Make the videos but put nothing in storage and record nothing. */
  dryRun: boolean;
  /** "silent" makes free previews without a voice; it is always a dry run. */
  voice: 'tts' | 'silent';
  /** Let the model write a missing storyboard, add a missing language and tighten a script that runs long. */
  writeStoryboard: boolean;
  log: (line: string) => void;
  now?: () => Date;
  deps?: Partial<WeeklyDeps>;
};

export type WeeklyFailure = {slotId: string | null; topicId: string | null; stage: 'plan' | 'storage' | 'storyboard' | 'produce' | 'store'; message: string};

export type WeeklySummary = {
  week: string;
  /** Videos the week holds. */
  slots: number;
  /** Videos this run added to the plan. */
  added: number;
  /** Slot ids made in this run (with a dry run, made and kept in out/ only). */
  produced: string[];
  /** Slot ids put in storage in this run. */
  stored: string[];
  failures: WeeklyFailure[];
  notes: string[];
};

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** How many times a topic's videos are gone over in one run (see the passes in runWeekly). */
const MAX_PASSES = 3;

/** What the owner sees next to each video: when it goes out, where, and with which words. */
export function sidecar(slot: Slot, manifest: Manifest, config: Config): string {
  return `${JSON.stringify(
    {
      slot: slot.id,
      week: manifest.week,
      publishAt: zonedIso(Date.parse(slot.publishAt), manifest.timezone),
      publishAtUtc: slot.publishAt,
      language: slot.language,
      languageName: LANGUAGE_INFO[slot.language].name,
      channel: config.youtube.channels[slot.language].handle,
      topicId: slot.topicId,
      episode: slot.episode,
      title: slot.metadata?.title ?? null,
      description: slot.metadata?.description ?? null,
      tags: slot.metadata?.tags ?? [],
      videoSha256: slot.videoSha256,
      storyboardSha256: slot.storyboardSha256,
      template: slot.template,
      producedAt: slot.producedAt,
      howToApprove: 'Move the .mp4 to the Approved folder to have it posted at publishAt, or to Skipped to never post it. Its .srt and .json follow it.',
    },
    null,
    2,
  )}\n`;
}

/** Why a slot is to be made in this run, or null when it is not. */
function toMake(slot: Slot, storyboardSha: string | null, config: Config, now: Date): 'new' | 'remade' | null {
  if (isPosted(slot.status) || slot.status === 'skipped' || slot.status === 'missed') return null;
  if (Date.parse(slot.publishAt) - config.schedule.minLeadMinutes * 60_000 <= now.getTime()) return null;
  if (slot.status === 'planned' || slot.status === 'failed') return 'new';
  // Made already: again only when the storyboard or the channel's look changed since, because such a video would be refused at upload.
  if (storyboardSha !== null && slot.storyboardSha256 !== storyboardSha) return 'remade';
  if (slot.template !== null && slot.template !== config.brand.template) return 'remade';
  return null;
}

/** The hash produce records for the storyboard file (src/pipeline/produce.ts), or null when there is no file. */
const storyboardSha = (topicId: string): string | null => (fs.existsSync(storyboardPath(topicId)) ? sha256File(storyboardPath(topicId)) : null);

export async function runWeekly(options: WeeklyOptions): Promise<WeeklySummary> {
  const {config, log} = options;
  const now = (options.now ?? (() => new Date()))();
  const deps: WeeklyDeps = {
    produceShort,
    writer: () => import('../llm/generate'),
    openStorage: (cfg) => openStorage(cfg, {env: deps.env}),
    env: process.env,
    ...options.deps,
  };
  const dryRun = options.dryRun || options.voice === 'silent';
  const week = options.week ?? comingWeek(now, config.schedule);
  parseWeek(week);
  const summary: WeeklySummary = {week, slots: 0, added: 0, produced: [], stored: [], failures: [], notes: []};
  const fail = (failure: WeeklyFailure): void => {
    summary.failures.push(failure);
    log(`${failure.slotId ? `[${failure.slotId}] ` : ''}FAILED ${failure.stage}: ${failure.message}`);
  };

  if (config.mode === 'auto' && !dryRun) {
    fail({slotId: null, topicId: null, stage: 'plan', message: 'config/channel.json has "mode": "auto": the daily job posts without review, so there is no week to review. Set "mode" to "review" to make weeks.'});
    return summary;
  }

  // Storage first: nothing is paid for that could not be delivered.
  let storage: Storage | null = null;
  /** What the week's README tells the owner beyond the plan: a sign-in about to run out. */
  const readmeNotes: string[] = [];
  if (!dryRun) {
    try {
      storage = deps.openStorage(config);
      log(await storage.check());
    } catch (error) {
      fail({slotId: null, topicId: null, stage: 'storage', message: `${message(error)}\n  Nothing was made, so no voice credits were spent.`});
      return summary;
    }
    const age = signInAge(config, deps.env, now);
    if (age?.message) {
      summary.notes.push(age.message);
      readmeNotes.push(age.message);
      log(`warning: ${age.message}`);
    }
  }

  const curriculum = loadCurriculum();
  const ledger = loadLedger();
  let manifest: Manifest;
  let seen: Seen | null = null;
  try {
    const existing = await openWeek(week, storage, log);
    const dates = parseDays(options.days, week, config.schedule);
    const overrides = [...new Set([...options.topics, ...loadOverrides(week)])];
    const plan = planWeek({
      week,
      schedule: config.schedule,
      languages: options.languages,
      curriculum,
      ledger,
      otherWeeks: loadAllManifests().filter((other) => other.week !== week),
      existing,
      dates,
      overrides,
      now,
    });
    for (const note of plan.notes) log(`note: ${note}`);
    summary.notes.push(...plan.notes);
    summary.added = plan.added.length;
    manifest = plan.manifest;
    if (storage) {
      seen = await scanWeek(storage, week);
      const reconciled = reconcile(manifest, {seen, ledger, now, minLeadMinutes: config.schedule.minLeadMinutes});
      for (const change of reconciled.changes) log(change);
      for (const warning of reconciled.warnings) log(`warning: ${warning}`);
      manifest = reconciled.manifest;
    }
  } catch (error) {
    fail({slotId: null, topicId: null, stage: error instanceof StorageError ? 'storage' : 'plan', message: message(error)});
    return summary;
  }
  summary.slots = manifest.slots.length;
  log(`Week ${week}: ${manifest.slots.length} videos planned (${summary.added} new in this run)${dryRun ? '; dry run: nothing goes to storage and nothing is recorded' : ''}.`);
  if (!dryRun) await saveWeek(manifest, storage, {now, log});

  const update = (slot: Slot): void => {
    manifest = {...manifest, slots: manifest.slots.map((entry) => (entry.id === slot.id ? slot : entry))};
  };
  const save = async (): Promise<void> => {
    if (!dryRun) await saveWeek(manifest, storage, {now, log});
  };
  const options_: MakeOptions = {config, writeStoryboard: options.writeStoryboard, log};
  const titles = new Map(curriculum.topics.map((topic) => [topic.id, topic.title]));
  const recentTitles = [...new Set([...ledger.published.slice(-30).map((entry) => titles.get(entry.topicId)), ...manifest.slots.map((slot) => slot.title)].filter((title): title is string => title !== undefined))];
  const work = (dir: string): string => fs.mkdtempSync(path.join(dir, 'yts-week-'));
  const scratch = work(os.tmpdir());
  let stopped = false;

  try {
    // One topic at a time, in the order the week happens, so a run that stops leaves the first days complete.
    const topicOrder = [...new Set(manifest.slots.map((slot) => slot.topicId))];
    for (const topicId of topicOrder) {
      if (stopped) break;
      const topic: Topic | undefined = curriculum.topics.find((entry) => entry.id === topicId);
      const candidates = (): Slot[] => manifest.slots.filter((slot) => slot.topicId === topicId && toMake(slot, storyboardSha(topicId), config, now) !== null);
      if (candidates().length === 0) continue;
      if (!topic) {
        for (const slot of candidates()) fail({slotId: slot.id, topicId, stage: 'storyboard', message: `"${topicId}" is no longer in content/curriculum.json`});
        continue;
      }

      // The storyboard: written or completed first, for every language this week still needs, so no video is made from a version about to change.
      const languagesWanted = [...new Set(candidates().map((slot) => slot.language))];
      try {
        await ensureStoryboard(topic, options_, languagesWanted, deps.writer, recentTitles.filter((title) => title !== topic.title));
        const {storyboard} = loadStoryboard(topic.id, config.languages);
        const {buildVideoMetadata, checkVideoMetadata} = await import('../youtube/metadata');
        for (const slot of candidates()) {
          const problems = checkVideoMetadata(buildVideoMetadata(storyboard, slot.language, {episode: slot.episode}));
          if (problems.length > 0) throw new Error(`YouTube would refuse the ${LANGUAGE_INFO[slot.language].name} title or description:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
        }
      } catch (error) {
        for (const slot of candidates()) {
          // A video made before keeps its place (the publish job refuses it while its storyboard differs); one not made yet failed.
          const made = slot.status === 'review' || slot.status === 'approved';
          update({...slot, status: made ? slot.status : 'failed', attempts: slot.attempts + 1, lastError: message(error)});
          fail({slotId: slot.id, topicId, stage: 'storyboard', message: message(error)});
        }
        await save();
        continue;
      }

      // In passes: a script tightened for one language changes the storyboard, which leaves the languages made
      // before it stale (they would be refused at upload). The next pass makes those again.
      const excluded = new Set<string>();
      for (let pass = 1; pass <= MAX_PASSES && !stopped; pass++) {
        const pending = candidates().filter((slot) => !excluded.has(slot.id));
        if (pending.length === 0) break;
        for (const next of pending) {
          if (stopped) break;
          const slot = manifest.slots.find((entry) => entry.id === next.id)!;
          const why = toMake(slot, storyboardSha(topicId), config, now);
          if (why === null) continue;
          log(`${slotLabel(slot)}: ${why === 'remade' ? 'making it again (its storyboard or the channel look changed since; it needs your approval again)' : 'making it'}`);
          let produced: Awaited<ReturnType<typeof produceShort>>;
          try {
            produced = await produceWithFit(topic, slot.language, options_, deps, slot.episode, options.voice);
            for (const warning of produced.warnings) log(`[${slot.language}] warning: ${warning}`);
            summary.produced.push(slot.id);
          } catch (error) {
            excluded.add(slot.id);
            update({...slot, status: why === 'remade' ? slot.status : 'failed', attempts: slot.attempts + 1, lastError: message(error)});
            fail({slotId: slot.id, topicId, stage: 'produce', message: message(error)});
            await save();
            continue;
          }
          if (dryRun || !storage) {
            // Nothing is recorded in a dry run, so a made video cannot be told apart from a stale one: each is made once.
            excluded.add(slot.id);
            log(`[${slot.id}] made (dry run, not stored): ${path.relative(process.cwd(), produced.video)}`);
            continue;
          }

          // The record of the run that made this file sits next to it (report.json in the same folder).
          const report = JSON.parse(fs.readFileSync(path.join(path.dirname(produced.video), path.basename(outputPaths(topic.id, slot.language).report)), 'utf8')) as ProduceReport;
          const {storyboard} = loadStoryboard(topic.id, config.languages);
          const {buildVideoMetadata} = await import('../youtube/metadata');
          const target = config.schedule.autoApprove ? 'Approved' : 'Review';
          const made: Slot = {
            ...slot,
            status: config.schedule.autoApprove ? 'approved' : 'review',
            metadata: buildVideoMetadata(storyboard, slot.language, {episode: slot.episode}),
            videoSha256: report.videoSha256,
            storyboardSha256: report.storyboardSha256,
            template: report.template ?? config.brand.template,
            narrated: report.narration !== null && report.narration !== undefined,
            hasCaptions: produced.captions !== null,
            producedAt: now.toISOString(),
            attempts: slot.attempts + 1,
            lastError: null,
            approvedAt: config.schedule.autoApprove ? now.toISOString() : null,
          };
          try {
            // A video made again replaces the old one wherever it was, so an approval of the old pictures cannot carry over.
            // (A copy in Skipped stays: the owner's no holds until they move it.)
            if (seen) await removeSlotFiles(storage, slot, week, seen, ['Review', 'Approved']);
            const folder = weekFolder(week, target);
            await storage.upload(produced.video, folder, slotFile(made, 'mp4'));
            if (produced.captions) await storage.upload(produced.captions, folder, slotFile(made, 'srt'));
            const json = path.join(scratch, slotFile(made, 'json'));
            fs.writeFileSync(json, sidecar(made, manifest, config));
            await storage.upload(json, folder, slotFile(made, 'json'));
            if (seen) for (const extension of ['mp4', 'srt', 'json'] as const) seen.set(slotFile(made, extension), [target]);
          } catch (error) {
            update({...slot, status: why === 'remade' ? slot.status : 'failed', attempts: slot.attempts + 1, lastError: message(error)});
            fail({slotId: slot.id, topicId, stage: 'store', message: `${message(error)}\n  The run stops here; the next run makes what is missing.`});
            await save();
            stopped = true;
            break;
          }
          update(made);
          summary.stored.push(slot.id);
          log(`[${slot.id}] in ${target}: ${slotFile(made, 'mp4')}`);
          await save();
        }
      }
    }
  } finally {
    fs.rmSync(scratch, {recursive: true, force: true});
  }

  if (!dryRun && storage) await saveWeek(manifest, storage, {now, log, readme: true, notes: readmeNotes});
  const waiting = manifest.slots.filter((slot) => slot.status === 'review').length;
  log(
    storage
      ? `Done: ${summary.produced.length} made, ${summary.stored.length} put in ${storage.where}, ${summary.failures.length} failed. ${waiting} video${waiting === 1 ? '' : 's'} wait in ${week}/Review for your approval.`
      : `Done: ${summary.produced.length} made (dry run: nothing stored or recorded), ${summary.failures.length} failed.`,
  );
  return summary;
}
