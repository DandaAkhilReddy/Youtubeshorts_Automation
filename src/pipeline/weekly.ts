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
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../core/languages';
import {storyboardSchema, type Storyboard} from '../core/storyboard';
import {storyboardLanguages} from '../core/validate';
import {isPosted, loadAllManifests, loadOverrides, publishDays, slotFile, type Manifest, type Slot} from '../schedule/manifest';
import {FORECAST_WEEKS, comingWeek, forecastDays, parseDays, planWeek} from '../schedule/plan';
import {reservationFor, reservedCells} from '../schedule/settings';
import {reconcile, slotLabel, weekView, type Seen} from '../schedule/state';
import {longDay, parseWeek, shortDay, weekDates, zonedIso} from '../schedule/time';
import {openStorage, signInAge} from '../storage/index';
import {StorageError, type Storage} from '../storage/types';
import {PersonaError, castPersona, storyboardNarrator} from '../tts/persona';
import type {YoutubeCredentials} from '../youtube/credentials';
import {channelBurnsCaptions, slotCast, type Config} from './config';
import {ensureStoryboard, produceWithFit, type MakeOptions, type Writer} from './daily';
import {currentStoryboard, matchesStoryboard, type StoryboardVersion} from './madeFrom';
import {outputPaths, storyboardPath} from './paths';
import {loadStoryboard, produceShort, voicedAlready, type ProduceReport} from './produce';
import {loadCurriculum, loadLedger, loadManualPosts, loadOwnVideos, type ManualPost, type OwnVideo, type Topic} from './topics';
import {openWeek, removeSlotFiles, saveWeek, scanWeek, tidyCompanions, weekFolder} from './weekStore';

/** Everything the weekly run reaches outside the project for. Tests replace it. */
export type WeeklyDeps = {
  produceShort: typeof produceShort;
  writer: () => Promise<Writer>;
  openStorage: (config: Config) => Storage;
  /** Asks YouTube which channel a token belongs to (one quota unit), before anything is paid for. */
  whoAmI: (credentials: YoutubeCredentials) => Promise<{channelId: string; channelTitle: string}>;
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
  /**
   * Let the model write a missing storyboard, add a missing language and tighten a script that runs long. Left out:
   * yes in a voiced run, no in a rehearsal (voice "silent"), which is free and leaves nothing behind.
   */
  writeStoryboard?: boolean;
  /** Start no new video after this many minutes, so the run ends cleanly before a hard time limit; the next run makes the rest. */
  stopAfterMinutes?: number;
  log: (line: string) => void;
  now?: () => Date;
  deps?: Partial<WeeklyDeps>;
};

export type WeeklyFailure = {slotId: string | null; topicId: string | null; stage: 'plan' | 'storage' | 'channel' | 'storyboard' | 'produce' | 'store'; message: string};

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
  /** The run stopped starting videos at its time limit (stopAfterMinutes); the next run makes the rest. */
  stoppedEarly: boolean;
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
      burnCaptions: slot.burnCaptions,
      cast: slot.cast,
      producedAt: slot.producedAt,
      howToApprove: 'Move the .mp4 to the Approved folder to have it posted at publishAt, or to Skipped to never post it. Its .srt and .json follow it.',
    },
    null,
    2,
  )}\n`;
}

/**
 * Whether a made video's storyboard changed since, in what its language's video shows or says (src/pipeline/madeFrom.ts):
 * another language's script tightened or added leaves it as it is. With no storyboard file there is nothing to compare.
 */
const storyboardChanged = (slot: Slot, storyboard: StoryboardVersion | null): boolean => storyboard !== null && !matchesStoryboard(slot, storyboard, slot.language);

/** Why a slot is to be made in this run, or null when it is not. */
function toMake(slot: Slot, storyboard: StoryboardVersion | null, config: Config, now: Date, voice: WeeklyOptions['voice']): 'new' | 'remade' | null {
  if (isPosted(slot.status) || slot.status === 'skipped' || slot.status === 'missed' || slot.status === 'reserved') return null;
  if (reservationFor(config.schedule, slot.date, slot.index, slot.language)) return null;
  if (Date.parse(slot.publishAt) - config.schedule.minLeadMinutes * 60_000 <= now.getTime()) return null;
  if (slot.status === 'planned' || slot.status === 'failed') return 'new';
  // Made already: again only when its storyboard or the channel's look (its template, burned-in captions or cast) changed since, or it has no voice, because the publish job would refuse it.
  if (storyboardChanged(slot, storyboard)) return 'remade';
  if (slot.template !== null && slot.template !== config.brand.template) return 'remade';
  if (slot.burnCaptions !== channelBurnsCaptions(config)) return 'remade';
  if (slot.cast !== slotCast(config)) return 'remade';
  if (!slot.narrated && voice === 'tts') return 'remade';
  return null;
}

/** Why a made video is made again, in words. */
function remadeBecause(slot: Slot, storyboard: StoryboardVersion | null, config: Config): string {
  if (storyboardChanged(slot, storyboard)) return 'its storyboard changed since';
  if (slot.template !== null && slot.template !== config.brand.template) return "the channel's look changed since";
  if (slot.burnCaptions !== channelBurnsCaptions(config)) return channelBurnsCaptions(config) ? 'the channel burns captions in since' : 'the channel stopped burning captions in since';
  if (slot.cast !== slotCast(config)) return "the channel's cast changed since";
  return 'it was made without a voice-over';
}

/** The languages a topic's storyboard file has narration for; none when there is no file, or it cannot be read. */
function narratedLanguages(topicId: string): Language[] {
  const file = storyboardPath(topicId);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = storyboardSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    return parsed.success ? storyboardLanguages(parsed.data) : [];
  } catch {
    return [];
  }
}

/** Weeks of topics left below which the week's README.txt says to add some. */
const TOPICS_WARNING_WEEKS = 3;
/** Days of sign-in left at which the run is marked failed, so that GitHub emails the owner while there is still time to renew. */
const SIGN_IN_FAIL_DAYS = 7;

/**
 * Whether the videos of a language could be published at all: the channel id
 * the publish job requires, the YouTube secrets, and a token that belongs to
 * that channel. Checked before anything is paid for, as the daily job does.
 */
async function checkPublishable(language: Language, config: Config, deps: WeeklyDeps): Promise<string> {
  const name = LANGUAGE_INFO[language].name;
  const expected = config.youtube.channels[language].channelId?.trim();
  if (!expected) {
    throw new Error(`youtube.channels.${language}.channelId is not set in config/channel.json, and the publish job refuses every scheduled upload without it (docs/YOUTUBE_SETUP.md section 8).`);
  }
  const {credentialsFromEnv, REFRESH_TOKEN_ENV} = await import('../youtube/credentials');
  const channel = await deps.whoAmI(credentialsFromEnv(language, deps.env));
  if (channel.channelId !== expected) {
    throw new Error(
      `The ${REFRESH_TOKEN_ENV[language]} token belongs to the channel "${channel.channelTitle}" (${channel.channelId}), but config/channel.json expects ${expected} for ${name}. ` +
        `Run: npx tsx scripts/youtube-auth.ts --language ${language}`,
    );
  }
  return `"${channel.channelTitle}" (${channel.channelId})`;
}

export async function runWeekly(options: WeeklyOptions): Promise<WeeklySummary> {
  const {config, log} = options;
  const clock = options.now ?? (() => new Date());
  const now = clock();
  const deps: WeeklyDeps = {
    produceShort,
    writer: () => import('../llm/generate'),
    openStorage: (cfg) => openStorage(cfg, {env: deps.env}),
    whoAmI: async (credentials) => (await import('../youtube/upload')).whoAmI(credentials),
    env: process.env,
    ...options.deps,
  };
  const deadline = options.stopAfterMinutes !== undefined ? now.getTime() + options.stopAfterMinutes * 60_000 : null;
  const dryRun = options.dryRun || options.voice === 'silent';
  const week = options.week ?? comingWeek(now, config.schedule);
  parseWeek(week);
  const summary: WeeklySummary = {week, slots: 0, added: 0, produced: [], stored: [], failures: [], notes: [], stoppedEarly: false};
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
  let signIn: ReturnType<typeof signInAge> = null;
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
    signIn = signInAge(config, deps.env, now);
    if (signIn?.message) {
      summary.notes.push(signIn.message);
      readmeNotes.push(signIn.message);
      log(`warning: ${signIn.message}`);
    }
  }

  // The languages this run makes: those asked for whose videos could be published. A language that could not be is not paid for.
  let makeLanguages = [...options.languages];
  if (!dryRun) {
    const ready: Language[] = [];
    for (const language of makeLanguages) {
      try {
        log(`[${language}] uploads would go to ${await checkPublishable(language, config, deps)}`);
        ready.push(language);
      } catch (error) {
        fail({slotId: null, topicId: null, stage: 'channel', message: `${LANGUAGE_INFO[language].name}: ${message(error).split('\n')[0]}\n  Nothing is made in ${LANGUAGE_INFO[language].name} until this is fixed, so no voice credits were spent on it.`});
      }
    }
    makeLanguages = ready;
  }

  const curriculum = loadCurriculum();
  const ledger = loadLedger();
  // Topics the owner covered on a channel with a video of their own are done there, as if published, and so are the
  // videos handed to the owner to upload by hand.
  let ownVideos: OwnVideo[] = [];
  let manualPosts: ManualPost[] = [];
  let manifest: Manifest;
  let seen: Seen | null = null;
  let dates: string[];
  /** The records of the other weeks, which plan the days the topics of this one go out on in other weeks. */
  let otherWeeks: Manifest[] = [];
  const reconcileWith = (target: Manifest, scanned: Seen) => {
    const result = reconcile(target, {seen: scanned, ledger, now, minLeadMinutes: config.schedule.minLeadMinutes, reserved: config.schedule.reserved});
    for (const change of result.changes) log(change);
    for (const warning of result.warnings) log(`warning: ${warning}`);
    return result.manifest;
  };
  try {
    let existing = await openWeek(week, storage, log);
    // The owner's decisions first (a day skipped on the phone is free for a topic they list), then the plan.
    if (storage && existing) {
      seen = await scanWeek(storage, week);
      existing = reconcileWith(existing, seen);
    }
    dates = parseDays(options.days, week, config.schedule);
    const overrides = [...new Set([...options.topics, ...loadOverrides(week)])];
    ownVideos = loadOwnVideos();
    manualPosts = loadManualPosts();
    const plan = planWeek({
      week,
      schedule: config.schedule,
      languages: options.languages,
      curriculum,
      ledger,
      otherWeeks: (otherWeeks = loadAllManifests().filter((other) => other.week !== week)),
      existing,
      dates,
      overrides,
      ownVideos,
      manualPosts,
      now,
    });
    for (const note of plan.notes) log(`note: ${note}`);
    summary.notes.push(...plan.notes);
    summary.added = plan.added.length;
    manifest = plan.manifest;
    if (plan.unfilled.length > 0) {
      const days = [...new Set(plan.unfilled.map((cell) => shortDay(cell.date)))];
      const languages = [...new Set(plan.unfilled.flatMap((cell) => cell.languages))];
      fail({
        slotId: null,
        topicId: null,
        stage: 'plan',
        message: `Week ${week} has no video for ${languages.join(', ')} on ${days.join(', ')}: every topic in content/curriculum.json is published or planned there. Add topics to the curriculum and run the weekly job again; the rest of the week is made.`,
      });
    }
    // Several weeks ahead, in the README the owner reads every weekend.
    const reserved = reservedCells(config.schedule, weekDates(week, config.schedule.weekStartsOn));
    const perWeek = (language: string): number => Math.max(1, 7 * config.schedule.perChannelPerDay - reserved.filter((cell) => cell.language === language).length);
    const short = Object.entries(plan.topicsLeft).filter(([language, left]) => left !== undefined && left < TOPICS_WARNING_WEEKS * perWeek(language));
    if (short.length > 0) {
      const weeksLeft = Math.min(...short.map(([language, left]) => Math.floor(left! / perWeek(language))));
      const text = `Topics are running out: content/curriculum.json has ${short.map(([language, left]) => `${left} left for ${language.toUpperCase()}`).join(', ')}, ${weeksLeft === 0 ? 'not enough for another week' : `enough for about ${weeksLeft} more week${weeksLeft === 1 ? '' : 's'}`} after this one. Add topics to the curriculum.`;
      summary.notes.push(text);
      readmeNotes.push(text);
      log(`warning: ${text}`);
    }
    if (storage) {
      seen ??= await scanWeek(storage, week);
      manifest = reconcileWith(manifest, seen);
      for (const problem of await tidyCompanions(storage, manifest, seen, config.schedule)) log(`warning: ${problem}`);
    }
  } catch (error) {
    fail({slotId: null, topicId: null, stage: error instanceof StorageError ? 'storage' : 'plan', message: message(error)});
    return summary;
  }
  summary.slots = manifest.slots.length;
  log(`Week ${week}: ${manifest.slots.length} videos planned (${summary.added} new in this run)${dryRun ? '; dry run: nothing goes to storage and nothing is recorded' : ''}.`);
  if (!dryRun) await saveWeek(manifest, storage, {now, log, view: weekView(config)});

  const update = (slot: Slot): void => {
    manifest = {...manifest, slots: manifest.slots.map((entry) => (entry.id === slot.id ? slot : entry))};
  };
  const save = async (): Promise<void> => {
    if (!dryRun) await saveWeek(manifest, storage, {now, log, view: weekView(config)});
  };
  // A free rehearsal writes no storyboard unless told to: the model's requests cost money, and the file would stay behind.
  const options_: MakeOptions = {config, writeStoryboard: options.writeStoryboard ?? options.voice !== 'silent', rehearsal: options.voice === 'silent', log};
  const titles = new Map(curriculum.topics.map((topic) => [topic.id, topic.title]));
  const recentTitles = [...new Set([...ledger.published.slice(-30).map((entry) => titles.get(entry.topicId)), ...manifest.slots.map((slot) => slot.title)].filter((title): title is string => title !== undefined))];
  const work = (dir: string): string => fs.mkdtempSync(path.join(dir, 'yts-week-'));
  const scratch = work(os.tmpdir());
  let stopped = false;

  try {
    // Only the days and languages this run was asked for (all of them by default); the others wait for another run.
    const inScope = (slot: Slot): boolean => dates.includes(slot.date) && makeLanguages.includes(slot.language);
    const pending = (slot: Slot): boolean => toMake(slot, currentStoryboard(slot.topicId), config, now, options.voice) !== null;
    const unready = options.languages.filter((language) => !makeLanguages.includes(language));
    const elsewhere = manifest.slots.filter((slot) => pending(slot) && !inScope(slot) && !unready.includes(slot.language));
    if (elsewhere.length > 0) {
      log(`${elsewhere.length} more video${elsewhere.length === 1 ? '' : 's'} of week ${week} wait for another run: this one makes only ${dates.length === 7 ? 'every day' : dates.map(shortDay).join(', ')} in ${makeLanguages.join(', ') || 'no language'}.`);
    }

    // When a channel that runs behind shows a topic it lacks in this week: the coming weeks, planned ahead only when asked.
    const ahead = forecastDays({manifest, schedule: config.schedule, languages: config.languages, curriculum, ledger, otherWeeks, overridesFor: loadOverrides, ownVideos, manualPosts, now});

    // One topic at a time, in the order the week happens, so a run that stops leaves the first days complete.
    const topicOrder = [...new Set(manifest.slots.filter(inScope).map((slot) => slot.topicId))];
    for (const topicId of topicOrder) {
      if (stopped) break;
      const topic: Topic | undefined = curriculum.topics.find((entry) => entry.id === topicId);
      const candidates = (): Slot[] => manifest.slots.filter((slot) => slot.topicId === topicId && inScope(slot) && pending(slot));
      if (candidates().length === 0) continue;
      if (!topic) {
        for (const slot of candidates()) fail({slotId: slot.id, topicId, stage: 'storyboard', message: `"${topicId}" is no longer in content/curriculum.json`});
        continue;
      }

      // The storyboard: written or completed first, for every language this week still needs, so no video is made from a version about to change.
      const languagesWanted = [...new Set(candidates().map((slot) => slot.language))];
      // Checked as produceShort will check it: a narration with a recorded take by that take, not by the estimate.
      const voiced = voicedAlready(languagesWanted, options.voice, config);
      let written: Storyboard;
      try {
        // A narration's narrator is cast for the day its video is published (src/tts/persona.ts), as the daily run casts for
        // today. Each channel is planned on its own, so a topic can go out on different days in different languages: each
        // language is cast for the day of its own video, in this week or another. A language whose channel runs behind and
        // has no video of the topic planned yet is cast for the day the coming weeks, planned ahead, give it; only when none
        // within FORECAST_WEEKS would, for the topic's first day in this run. The log says which.
        const firstDay = candidates().map((slot) => slot.date).sort()[0]!;
        const planned = publishDays(topic.id, [manifest, ...otherWeeks]);
        const before = narratedLanguages(topic.id);
        const unplanned = config.languages.filter((language) => planned[language] === undefined && !before.includes(language));
        const forecast = unplanned.length > 0 ? ahead(topic.id, unplanned) : {};
        const days = Object.fromEntries(LANGUAGES.map((language) => [language, planned[language] ?? forecast[language] ?? firstDay])) as Record<Language, string>;
        await ensureStoryboard(topic, options_, languagesWanted, deps.writer, recentTitles.filter((title) => title !== topic.title), days, voiced);
        const {storyboard} = loadStoryboard(topic.id, config.languages, {voiced});
        written = storyboard;
        const fresh = storyboardLanguages(storyboard).filter((language) => !before.includes(language) && planned[language] === undefined);
        const names = (languages: readonly Language[]): string => languages.map((language) => LANGUAGE_INFO[language].name).join(' and ');
        for (const day of [...new Set(fresh.map((language) => forecast[language]).filter((date): date is string => date !== undefined))].sort()) {
          const spoken = fresh.filter((language) => forecast[language] === day);
          log(`note: no ${names(spoken)} video of "${topic.id}" is planned yet; the coming weeks, planned ahead, give it ${longDay(day)}, so its narrator was cast for that day.`);
        }
        const guessed = fresh.filter((language) => forecast[language] === undefined);
        if (guessed.length > 0) {
          log(
            `note: no ${names(guessed)} video of "${topic.id}" is planned yet, nor in the next ${FORECAST_WEEKS} weeks planned ahead, so its narrator was cast for ${longDay(firstDay)}, the topic's first day in this run. ` +
              'The storyboard keeps that narrator.',
          );
        }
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

      // Who narrates each video is recorded in its storyboard, and decides its voice. A video whose narrator the config
      // cannot voice is not made: its voice-over would be refused anyway, and this way nothing is paid for it.
      const excluded = new Set<string>();
      for (const slot of candidates()) {
        try {
          const narrator = storyboardNarrator(config, written, slot.language);
          const rotation = castPersona(config, {topicId, day: slot.date, episode: slot.episode}, slot.language);
          if (rotation !== narrator.persona) {
            log(
              `[${slot.id}] note: its ${LANGUAGE_INFO[slot.language].name} narration is written for "${narrator.persona}", and the rotation picks "${rotation}" for ${longDay(slot.date)}. ` +
                `The storyboard decides; to follow the rotation, change persona.${slot.language} and rewrite that narration in the new narrator's tone.`,
            );
            // The owner watches it with this in mind: the storyboard was written so before the video's day was known, or by hand.
            readmeNotes.push(`${slotLabel(slot)} is narrated by "${narrator.persona}"; the rotation picks "${rotation}" for that day.`);
          }
        } catch (error) {
          if (!(error instanceof PersonaError)) throw error;
          excluded.add(slot.id);
          const made = slot.status === 'review' || slot.status === 'approved';
          update({...slot, status: made ? slot.status : 'failed', attempts: slot.attempts + 1, lastError: message(error)});
          fail({slotId: slot.id, topicId, stage: 'storyboard', message: message(error)});
        }
      }
      if (excluded.size > 0) await save();

      // In passes, so that a video left stale by a change to what it is made from after it was made in this run is
      // made again. A script tightened for one language changes only that language's narration, which leaves the
      // languages made before it as they are (src/pipeline/madeFrom.ts), so normally one pass makes everything.
      for (let pass = 1; pass <= MAX_PASSES && !stopped; pass++) {
        const waiting = candidates().filter((slot) => !excluded.has(slot.id));
        if (waiting.length === 0) break;
        for (const next of waiting) {
          if (stopped) break;
          if (deadline !== null && clock().getTime() >= deadline) {
            stopped = true;
            summary.stoppedEarly = true;
            log(`Stopping: this run has used the ${options.stopAfterMinutes} minutes it was given; the next run makes what is left.`);
            break;
          }
          const slot = manifest.slots.find((entry) => entry.id === next.id)!;
          const why = toMake(slot, currentStoryboard(topicId), config, now, options.voice);
          if (why === null) continue;
          log(`${slotLabel(slot)}: ${why === 'remade' ? `making it again (${remadeBecause(slot, currentStoryboard(topicId), config)}; it needs your approval again)` : 'making it'}`);
          let produced: Awaited<ReturnType<typeof produceShort>>;
          try {
            produced = await produceWithFit(topic, slot.language, options_, deps, slot.episode, options.voice);
            for (const warning of produced.warnings) log(`[${slot.language}] warning: ${warning}`);
            // A voiced run must give a voiced video: one without would only be refused at publish, and making it again would not help.
            if (options.voice === 'tts' && (produced.narration === null || produced.narration === undefined)) {
              throw new Error('the video came out without a voice-over although this run asked for one, so it was not stored (the publish job would refuse it). Check the voice step, then run the weekly job again.');
            }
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
          // The video was just made from this language's narration as it stands.
          const {storyboard} = loadStoryboard(topic.id, config.languages, {voiced: (board, language) => language === slot.language || voiced(board, language)});
          const {buildVideoMetadata} = await import('../youtube/metadata');
          const target = config.schedule.autoApprove ? 'Approved' : 'Review';
          const made: Slot = {
            ...slot,
            status: config.schedule.autoApprove ? 'approved' : 'review',
            metadata: buildVideoMetadata(storyboard, slot.language, {episode: slot.episode}),
            videoSha256: report.videoSha256,
            storyboardSha256: report.storyboardSha256,
            storyboardLanguageSha256: report.storyboardLanguageSha256 ?? null,
            template: report.template ?? config.brand.template,
            // A report that does not say was written before captions could be burned in, so it has none.
            burnCaptions: report.burnCaptions ?? false,
            // A report that does not say was written before there was a cast, so it has none.
            cast: report.cast ?? null,
            // From the run's own result, which the compiler checks, rather than from report.json.
            narrated: produced.narration !== null && produced.narration !== undefined,
            // A clone of a real person's voice: the publisher uploads it with YouTube's synthetic content label.
            clonedVoice: produced.narration?.clonedVoice === true,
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

  if (!dryRun && storage) await saveWeek(manifest, storage, {now, log, readme: true, notes: readmeNotes, view: weekView(config)});
  // GitHub emails only about a failed run, so a sign-in about to run out fails the run while there is still time to renew.
  if (signIn && signIn.daysLeft <= SIGN_IN_FAIL_DAYS) {
    fail({
      slotId: null,
      topicId: null,
      stage: 'storage',
      message: `${signIn.message ?? `The OneDrive sign-in runs out around ${longDay(signIn.expiresOn)}.`}\n  This run is marked failed only so that you hear about it: the week was made as usual.`,
    });
  }
  const waiting = manifest.slots.filter((slot) => slot.status === 'review').length;
  log(
    storage
      ? `Done: ${summary.produced.length} made, ${summary.stored.length} put in ${storage.where}, ${summary.failures.length} failed. ${waiting} video${waiting === 1 ? '' : 's'} wait in ${week}/Review for your approval.`
      : `Done: ${summary.produced.length} made (dry run: nothing stored or recorded), ${summary.failures.length} failed.`,
  );
  return summary;
}
