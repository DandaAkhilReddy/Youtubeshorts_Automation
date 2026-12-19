/**
 * The unattended daily run:
 *
 *   next topic -> can each language be uploaded? -> storyboard (written by the
 *   model if missing or incomplete) -> for each language:
 *   voice -> render -> verify -> upload -> record in the ledger
 *
 * Everything that can stop a language from being finished is checked before
 * anything is paid for: a run that cannot upload does not buy a voice-over, and
 * it does not ask the model for a storyboard nobody will use today.
 *
 * One language failing never stops the others, and every upload is recorded the
 * moment it succeeds, so a crash halfway through cannot cause a double post.
 */
import fs from 'node:fs';
import path from 'node:path';
import {FORMATS, FORMAT_IDS, burnsCaptions, castDrawnIn, formatFor} from '../core/format';
import {DEFAULT_BRAND, type CaptionSetting, type CastSetting, type TemplateId} from '../core/brand';
import {IDEAL_VOICE_S} from '../core/constants';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {storyboardSchema, type Storyboard} from '../core/storyboard';
import {NarrationTooLongError} from '../core/timing';
import {storyboardLanguages, type VoicedOf} from '../core/validate';
import {verifyShort, formatReport} from '../render/verify';
import {personaOf, publishDayOf, speaksInClone, todayFor, type PublishDay} from '../tts/persona';
import type {YoutubeCredentials} from '../youtube/credentials';
import type {UploadDeps} from '../youtube/upload';
import {castOf, type Config} from './config';
import {currentStoryboard, matchesStoryboard} from './madeFrom';
import {voicedWith} from './inspect';
import {PATHS, outputPaths, storyboardPath} from './paths';
import {loadStoryboard, produceShort, sha256File, voicedAlready, type ProduceReport, type ProduceResult} from './produce';
import {episodeNumber, handedOver, isPublished, loadCurriculum, loadLedger, loadManualPosts, loadOwnVideos, nextTopic, saveLedger, type Curriculum, type Publication, type Topic} from './topics';

/** How many times a script that runs long is sent back to be tightened before giving up. */
const MAX_SHORTEN_ROUNDS = 2;

/** The curriculum, or null while the repository has none yet. */
export function loadCurriculumIfPresent(): Curriculum | null {
  return fs.existsSync(PATHS.curriculum) ? loadCurriculum() : null;
}

const saveStoryboard = (storyboard: Storyboard): void => {
  fs.mkdirSync(PATHS.storyboards, {recursive: true});
  fs.writeFileSync(storyboardPath(storyboard.topicId), `${JSON.stringify(storyboard, null, 2)}\n`);
};

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const languageName = (language: Language): string => LANGUAGE_INFO[language].name;
const relative = (file: string): string => path.relative(PATHS.root, file);

// ---------------------------------------------------------------------------
// Publishing one video
// ---------------------------------------------------------------------------

export type PublishOptions = {
  topicId: string;
  language: Language;
  config: Config;
  privacyStatus: 'private' | 'unlisted' | 'public';
  /** Injected in tests. */
  now?: () => Date;
};

/** What publishing reaches outside the project for. Tests replace all of it. */
export type PublishDeps = {
  verifyShort: typeof verifyShort;
  /** Where the YouTube credentials are read from. */
  env: NodeJS.ProcessEnv;
  /** Passed to the uploader: a stand-in YouTube client, and its clock and waits. */
  youtube: UploadDeps;
};

export type Published = {
  publication: Publication;
  /** What the uploader wants the owner to know: which channel the video went to, captions that failed, an earlier upload it found. */
  warnings: string[];
};

/**
 * Why the video in the output folder may not be uploaded, or null when it may.
 *
 * A file at the right path proves nothing: it can be left over from before the
 * storyboard was corrected, or from a run that failed after writing it. Only a
 * video whose report says it was made with a voice, passed verification, and
 * came from the storyboard as it is now (its pictures, and this language's
 * narration, narrator and YouTube text: another language's script may have
 * changed since), is the finished video of this topic.
 *
 * Given the template the channel uses, a video drawn in another one is refused
 * too: it is from before the owner chose the look of the channel. So is one
 * made with burned-in captions when the channel has them off, and the other
 * way round, given `burnCaptions`: the caption track is uploaded with every
 * video, so burned-in captions the owner turned off would show the narration
 * twice. And given the channel's cast (`cast`: its `brand.cast`, null for none),
 * a video whose cast is not the one its format draws for the channel now
 * (`castDrawnIn`) is refused as well: the cast's lane and its shorter stage are
 * part of how the video is drawn.
 */
export function unpublishableReason(topicId: string, language: Language, template?: TemplateId, burnCaptions?: CaptionSetting, cast?: CastSetting | null): string | null {
  const out = outputPaths(topicId, language);
  const otherFormat = otherFormatReason(topicId, language);
  if (otherFormat !== null) return otherFormat;
  if (!fs.existsSync(out.video)) return 'there is no finished video';
  let report: Partial<ProduceReport>;
  try {
    report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as Partial<ProduceReport>;
  } catch {
    return `${relative(out.video)} has no readable ${path.basename(out.report)} next to it, so nothing shows that a complete produce run made it`;
  }
  if (report.verify?.ok !== true) return 'the run that made the video did not pass verification';
  if (report.narration === null || report.narration === undefined) return 'the video was made without a voice-over';
  if (typeof report.storyboardSha256 !== 'string' || typeof report.videoSha256 !== 'string') {
    return `${relative(out.report)} does not record which storyboard and which file it describes`;
  }
  // What this language's video is made from: the shared pictures and its own narration, so another language's script may change.
  if (!matchesStoryboard(report, currentStoryboard(topicId), language)) {
    return 'the storyboard changed after the video was made, so the video no longer matches its title, description and narration';
  }
  if (report.videoSha256 !== sha256File(out.video)) return `${relative(out.video)} is not the file the last produce run wrote`;
  const drawnIn = report.template ?? DEFAULT_BRAND.template;
  if (template !== undefined && drawnIn !== template) {
    return `the video is drawn in the "${drawnIn}" template and the channel now uses "${template}"`;
  }
  // A report that does not say was written before captions could be burned in, so the video has none.
  const burned = report.burnCaptions ?? false;
  // What the channel burns in a video of this one's format now: "cast" burns them only where the cast is drawn.
  const wantedCaptions = burnCaptions === undefined ? undefined : burnsCaptions({burnCaptions, ...(cast ? {cast} : {})}, report.format);
  if (wantedCaptions !== undefined && burned !== wantedCaptions) {
    const setting = burnCaptions === 'cast' ? '"cast", in the videos that draw the cast only' : String(burnCaptions);
    return burned
      ? `the video has the narration burned in as captions, and the channel has them off now (brand.burnCaptions is ${setting})`
      : `the video has no burned-in captions, and the channel burns them in now (brand.burnCaptions is ${setting})`;
  }
  if (cast !== undefined) {
    // A report that does not say was written before there was a cast, so the video has none.
    const drawn = report.cast ?? null;
    const wanted = castDrawnIn(cast === null ? {} : {cast}, report.format);
    if (drawn !== wanted) return castMismatch(drawn, wanted);
  }
  return null;
}

/** Why a video drawn with the cast `drawn` (a design, or null for none) is not the one the channel draws now (`wanted`). */
export function castMismatch(drawn: string | null, wanted: string | null): string {
  if (drawn === null) return `the video is drawn without the cast, and the channel draws it in the "${wanted}" design now (brand.cast)`;
  if (wanted === null) return `the video is drawn with the cast in the "${drawn}" design, and the channel draws no cast in it now (brand.cast)`;
  return `the video draws the cast in the "${drawn}" design and the channel now uses "${wanted}" (brand.cast)`;
}

/**
 * Why the video of a topic cannot be uploaded because of its format, or null when its format is no reason. Upload
 * knows the 59-second Short only: it reads the 59-second storyboard for the title and description, numbers the
 * video in the 59-second series and holds the file to exactly 59.000 s. So a video its report says was made in
 * another format is refused, wherever it lies, and so is a topic whose only finished video is a 3-minute Short:
 * producing "again" there would make, and pay for, a 59-second video nobody asked for.
 */
export function otherFormatReason(topicId: string, language: Language): string | null {
  const byHand = 'Upload does not know that format yet (it would check, title and number it as a 59-second Short), so the owner uploads these by hand for now';
  const out = outputPaths(topicId, language);
  try {
    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as Partial<ProduceReport>;
    if (report.format !== undefined && report.format !== 'short59') {
      return `${relative(out.report)} says the video next to it is a ${formatFor(report.format)?.name ?? `"${String(report.format)}" video`}, not a 59-second Short. ${byHand}`;
    }
  } catch {
    // No report to read: the checks after this one say so.
  }
  if (fs.existsSync(out.video)) return null;
  for (const format of FORMAT_IDS) {
    if (format === 'short59') continue;
    const other = outputPaths(topicId, language, 'final', format);
    if (fs.existsSync(other.video)) return `the finished video of this topic is a ${FORMATS[format].name} (${relative(other.video)}). ${byHand}`;
  }
  return null;
}

/**
 * Whether a video is narrated in a clone of a real person's voice, so that it is uploaded with YouTube's altered or
 * synthetic content label whatever youtube.containsSyntheticMedia says: as the run that made it recorded
 * (`recorded`, from a voice marked "clone": true then), or because the voice its storyboard's narrator speaks with
 * is marked so now, which covers a voice marked after its videos were made.
 */
export function narratedInClone(config: Config, topicId: string, language: Language, recorded: boolean | undefined): boolean {
  if (recorded === true) return true;
  try {
    const parsed = storyboardSchema.safeParse(JSON.parse(fs.readFileSync(storyboardPath(topicId), 'utf8')));
    return parsed.success && speaksInClone(config, parsed.data, language);
  } catch {
    // No storyboard to read: the uploader refuses such a video before this matters.
    return false;
  }
}

/** What the run that made the video in the output folder recorded about a cloned voice, if its report says. */
function recordedClone(topicId: string, language: Language): boolean | undefined {
  try {
    const report = JSON.parse(fs.readFileSync(outputPaths(topicId, language).report, 'utf8')) as Partial<ProduceReport>;
    return report.narration?.clonedVoice;
  } catch {
    return undefined;
  }
}

/**
 * Upload an already-produced video and record it. Only the narrated video made
 * from the current storyboard is accepted, and the file is verified again
 * first: nothing reaches YouTube that is not exactly 59 seconds. A video
 * narrated in a cloned voice goes up with the synthetic content label.
 */
export async function publishShort(options: PublishOptions, deps: Partial<PublishDeps> = {}): Promise<Published> {
  const {topicId, language, config, privacyStatus} = options;
  const now = options.now ?? deps.youtube?.now ?? (() => new Date());
  const out = outputPaths(topicId, language);
  // Before anything else: a video in a format upload does not know is not helped by producing it again.
  const otherFormat = otherFormatReason(topicId, language);
  if (otherFormat !== null) throw new Error(`Refusing to upload "${topicId}" in ${languageName(language)}: ${otherFormat}. Nothing was sent.`);
  const reason = unpublishableReason(topicId, language, config.brand.template, config.brand.burnCaptions, castOf(config) ?? null);
  if (reason !== null) {
    throw new Error(
      `Refusing to upload "${topicId}" in ${languageName(language)}: ${reason}.\n` +
        `  Produce it again: npm run yts -- produce ${topicId} -l ${language}   (add --cached to reuse the recorded voice take, which is free while the narration is unchanged)`,
    );
  }
  const report = await (deps.verifyShort ?? verifyShort)(out.video, {deep: true});
  if (!report.ok) throw new Error(`Refusing to upload a video that fails verification:\n${formatReport(report)}`);

  const {buildVideoMetadata} = await import('../youtube/metadata');
  const {credentialsFromEnv} = await import('../youtube/credentials');
  const {uploadShort} = await import('../youtube/upload');

  const curriculum = loadCurriculumIfPresent();
  // The video was made from this language's narration as it stands (checked above): its take, not an estimate, says it fits.
  const {storyboard} = loadStoryboard(topicId, config.languages, {voiced: voicedWith(language)});
  const channel = config.youtube.channels[language];
  const schedule = privacyStatus === 'private' && config.youtube.publishAfterHours !== null;
  const clonedVoice = narratedInClone(config, topicId, language, recordedClone(topicId, language));
  const result = await uploadShort(
    {
      file: out.video,
      language,
      metadata: buildVideoMetadata(storyboard, language, {episode: curriculum ? episodeNumber(curriculum, topicId) : null}),
      privacyStatus,
      publishAt: schedule ? new Date(now().getTime() + config.youtube.publishAfterHours! * 3_600_000).toISOString() : null,
      categoryId: config.youtube.categoryId,
      // A clone of a real person's voice needs YouTube's altered or synthetic content label, whatever the config says.
      containsSyntheticMedia: config.youtube.containsSyntheticMedia || clonedVoice,
      clonedVoice,
      notifySubscribers: config.youtube.notifySubscribers,
      captionsFile: config.youtube.uploadCaptions && fs.existsSync(out.captions) ? out.captions : null,
      playlistId: channel.playlistId,
      expectedChannelId: channel.channelId,
    },
    credentialsFromEnv(language, deps.env),
    deps.youtube,
  );

  const publication: Publication = {
    topicId,
    language,
    videoId: result.videoId,
    url: result.url,
    channelId: result.channelId,
    privacyStatus: result.privacyStatus,
    publishedAt: now().toISOString(),
  };
  // Read the ledger again right before writing: another language may have been recorded meanwhile.
  const ledger = loadLedger();
  ledger.published.push(publication);
  saveLedger(ledger);
  const labelled = clonedVoice && !config.youtube.containsSyntheticMedia
    ? ['The narration is in a voice marked as a clone ("clone": true in config/channel.json), so the video went up with YouTube\'s altered or synthetic content label, although youtube.containsSyntheticMedia is false.']
    : [];
  return {publication, warnings: [...labelled, ...result.warnings]};
}

/**
 * The message of a failed upload, for a log. When the failure left a video on
 * YouTube, its id and address are added: that video exists whatever the ledger
 * says, and the owner has to look at it.
 */
export function uploadFailureMessage(error: unknown): string {
  const videoId = error instanceof Error ? (error as {videoId?: unknown}).videoId : null;
  if (typeof videoId !== 'string' || videoId.length === 0) return message(error);
  return `${message(error)}\n  A video exists on YouTube from this attempt and is not in the ledger: id ${videoId}, https://www.youtube.com/shorts/${videoId}`;
}

// ---------------------------------------------------------------------------
// Can this language be uploaded at all?
// ---------------------------------------------------------------------------

export type UploadCheckDeps = {
  env: NodeJS.ProcessEnv;
  /** Asks YouTube which channel a token belongs to (one quota unit). */
  whoAmI: (credentials: YoutubeCredentials) => Promise<{channelId: string; channelTitle: string}>;
};

/**
 * Find out, without uploading anything, whether an upload in this language
 * would be turned away for a reason that will still be there tomorrow: missing
 * secrets, a token that no longer works or belongs to another channel, or a
 * configuration the uploader refuses. Returns the channel the video would go
 * to and throws with what to fix otherwise.
 *
 * The channel rules repeat the uploader's own, which stay the ones that count:
 * a video that viewers can see, now or on a schedule, is only sent to a channel
 * that config/channel.json names.
 */
export async function checkUploadReady(
  language: Language,
  config: Config,
  privacyStatus: PublishOptions['privacyStatus'],
  deps: UploadCheckDeps,
): Promise<{channelId: string; channelTitle: string}> {
  const {credentialsFromEnv, REFRESH_TOKEN_ENV} = await import('../youtube/credentials');
  const credentials = credentialsFromEnv(language, deps.env);
  const channel = await deps.whoAmI(credentials);
  const name = languageName(language);
  const token = REFRESH_TOKEN_ENV[language];
  const expected = config.youtube.channels[language].channelId?.trim();

  if (expected && expected !== channel.channelId) {
    throw new Error(
      `The ${token} token belongs to the channel "${channel.channelTitle}" (${channel.channelId}), but config/channel.json expects ${expected} for ${name}.\n` +
        `  The token was probably stored under the wrong secret name, or the wrong channel was picked on the consent screen. Run: npx tsx scripts/youtube-auth.ts --language ${language}`,
    );
  }
  const scheduled = privacyStatus === 'private' && config.youtube.publishAfterHours !== null;
  if (!expected && (privacyStatus !== 'private' || scheduled)) {
    const visibility = scheduled ? 'a scheduled' : `${privacyStatus === 'unlisted' ? 'an' : 'a'} ${privacyStatus}`;
    throw new Error(
      `youtube.channels.${language}.channelId is not set in config/channel.json, and ${visibility} upload is refused without it: nothing confirms that the ${token} token belongs to the ${name} channel.\n` +
        `  The token belongs to "${channel.channelTitle}" (${channel.channelId}). If that is the ${name} channel, set youtube.channels.${language}.channelId to "${channel.channelId}".`,
    );
  }
  return channel;
}

// ---------------------------------------------------------------------------
// The daily run
// ---------------------------------------------------------------------------

/** The script writer, as much of it as the daily run uses. */
export type Writer = Pick<typeof import('../llm/generate'), 'generateStoryboard' | 'addNarrationLanguages' | 'shortenNarration'>;

/** Everything the daily run does that costs time, money or quota. Tests replace it. */
export type DailyDeps = PublishDeps &
  UploadCheckDeps & {
    produceShort: typeof produceShort;
    writer: () => Promise<Writer>;
  };

export type DailyOptions = {
  config: Config;
  /** Make this topic instead of the next unpublished one. */
  topicId: string | null;
  languages: readonly Language[];
  /** False produces and verifies the videos without sending them anywhere. */
  upload: boolean;
  /** Allow the model to write a missing storyboard, add a missing language and tighten a script that runs long. */
  writeStoryboard: boolean;
  log: (line: string) => void;
  /** Injected in tests. */
  deps?: Partial<DailyDeps>;
};

export type DailyFailure = {language: Language | null; stage: 'topic' | 'storyboard' | 'produce' | 'upload'; message: string};

/** What writing a storyboard and producing a video need from a run's options; the weekly run shares them. */
export type MakeOptions = Pick<DailyOptions, 'config' | 'writeStoryboard' | 'log'> & {
  /** A free rehearsal (week produce --silent), which writes nothing unless told to: said when a storyboard is missing. */
  rehearsal?: boolean;
};

/** In a rehearsal, how to have the model write what is missing after all. */
const WRITE_IN_REHEARSAL = 'add --write to have the model write it (that costs model requests and saves the file)';

export type DailySummary = {
  topicId: string | null;
  produced: Array<Pick<ProduceResult, 'language' | 'video'>>;
  published: Publication[];
  failures: DailyFailure[];
};

/** Who narrates each language of a storyboard, for the log: "en roast, hi roast, te default". */
const narratorsLine = (storyboard: Storyboard, languages: readonly Language[]): string =>
  languages.map((language) => `${language} ${personaOf(storyboard, language)}`).join(', ');

/** The day narrators were cast for, for the log: "2026-12-06", or "2026-12-01 (hi, te), 2026-12-02 (en)" when the languages go out on different days. */
function castForLine(day: PublishDay, languages: readonly Language[]): string {
  const byDay = new Map<string, Language[]>();
  for (const language of languages) {
    const date = publishDayOf(day, language);
    byDay.set(date, [...(byDay.get(date) ?? []), language]);
  }
  if (byDay.size <= 1) return [...byDay.keys()][0] ?? publishDayOf(day, 'en');
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, spoken]) => `${date} (${spoken.join(', ')})`)
    .join(', ');
}

/**
 * Make sure the topic has a storyboard with narration for every language of this run.
 *
 * A storyboard that is written here is written for every language the channel
 * publishes in, whichever of them this run makes: one that lacks a language can
 * never be finished by a later run, and the series would stop at this topic.
 * `day` is the day its videos are published, YYYY-MM-DD, for every language or
 * per language: the narrator of each language written is cast for its day.
 * `voiced` is what the run counts as voiced already (`voicedAlready` in
 * src/pipeline/produce.ts), so the storyboard is checked here as produce will
 * check it: a narration with a recorded take by that take, not by the estimate.
 */
export async function ensureStoryboard(
  topic: Topic,
  options: MakeOptions,
  languages: readonly Language[],
  writer: DailyDeps['writer'],
  recentTitles: string[],
  day: PublishDay,
  voiced?: VoicedOf,
): Promise<void> {
  const {config} = options;
  if (!fs.existsSync(storyboardPath(topic.id))) {
    if (!options.writeStoryboard) {
      throw new Error(
        options.rehearsal
          ? `There is no storyboard for "${topic.id}", and a rehearsal (--silent) does not write one. Add content/storyboards/${topic.id}.json, or ${WRITE_IN_REHEARSAL}.`
          : `There is no storyboard for "${topic.id}" and writing one was disabled. Add content/storyboards/${topic.id}.json or drop --no-write.`,
      );
    }
    options.log(`Writing the storyboard for "${topic.id}" with ${config.llm.model}`);
    const {generateStoryboard} = await writer();
    const {storyboard, attempts, warnings} = await generateStoryboard({topic, languages: [...config.languages], config, recentTitles, day});
    saveStoryboard(storyboard);
    options.log(`Storyboard written in ${attempts} attempt${attempts === 1 ? '' : 's'}`);
    options.log(`  narrated by ${narratorsLine(storyboard, config.languages)} (cast for ${castForLine(day, config.languages)})`);
    for (const warning of warnings) options.log(`  note: ${warning}`);
  }

  const {storyboard, missingLanguages} = loadStoryboard(topic.id, config.languages, voiced ? {voiced} : {});
  const present = storyboardLanguages(storyboard);
  const needed = languages.filter((language) => !present.includes(language));
  if (needed.length === 0) {
    if (missingLanguages.length > 0) options.log(`  note: the storyboard has no ${missingLanguages.map(languageName).join(', ')} narration yet; this run does not need it`);
    return;
  }
  const names = needed.map(languageName).join(', ');
  if (!options.writeStoryboard) {
    throw new Error(
      `The storyboard for "${topic.id}" has no ${names} narration (${needed.map((language) => `narration.${language}`).join(', ')}), and ${options.rehearsal ? 'a rehearsal (--silent) does not write it' : 'writing was disabled'}. ` +
        `Add it to content/storyboards/${topic.id}.json with a youtube block for each language, or ${options.rehearsal ? WRITE_IN_REHEARSAL : 'drop --no-write'}.`,
    );
  }
  // While the writer is at it, every language the channel lacks is added, not only the ones of this run.
  const toAdd = [...new Set([...needed, ...missingLanguages])];
  options.log(`Adding ${toAdd.map(languageName).join(', ')} narration to the storyboard for "${topic.id}" with ${config.llm.model}`);
  const {addNarrationLanguages} = await writer();
  const added = await addNarrationLanguages({topic, storyboard, languages: toAdd, config, recentTitles, day});
  saveStoryboard(added.storyboard);
  options.log(`  narrated by ${narratorsLine(added.storyboard, toAdd)} (cast for ${castForLine(day, toAdd)})`);
  for (const warning of added.warnings) options.log(`  note: ${warning}`);
}

/** Produce one language, asking for a tighter script when the recorded narration runs long. */
export async function produceWithFit(
  topic: Topic,
  language: Language,
  options: MakeOptions,
  deps: Pick<DailyDeps, 'produceShort' | 'writer'>,
  episode: number | null,
  voice: 'tts' | 'silent' = 'tts',
): Promise<ProduceResult> {
  for (let round = 0; ; round++) {
    try {
      return await deps.produceShort({topicId: topic.id, language, config: options.config, episode, voice, onStage: (stage) => options.log(`[${language}] ${stage}`)});
    } catch (error) {
      if (!(error instanceof NarrationTooLongError) || !options.writeStoryboard || round >= MAX_SHORTEN_ROUNDS) throw error;
      options.log(`[${language}] narration ran ${error.speechSeconds.toFixed(1)} s; asking for a shorter script (round ${round + 1})`);
      const {shortenNarration} = await deps.writer();
      // The take of this narration ran long, so it is voiced: it is shortened from what it is, whatever the estimate says.
      const {storyboard} = loadStoryboard(topic.id, options.config.languages, {voiced: voicedWith(language)});
      saveStoryboard(await shortenNarration({storyboard, language, actualSeconds: error.speechSeconds, targetSeconds: IDEAL_VOICE_S, config: options.config}));
    }
  }
}

export async function runDaily(options: DailyOptions): Promise<DailySummary> {
  const {config} = options;
  const deps: DailyDeps = {
    produceShort,
    verifyShort,
    env: process.env,
    youtube: {},
    whoAmI: async (credentials) => (await import('../youtube/upload')).whoAmI(credentials, deps.youtube),
    writer: () => import('../llm/generate'),
    ...options.deps,
  };
  const summary: DailySummary = {topicId: null, produced: [], published: [], failures: []};
  const fail = (language: Language | null, stage: DailyFailure['stage'], text: string): void => {
    summary.failures.push({language, stage, message: text});
    options.log(`${language ? `[${language}] ` : ''}FAILED ${stage}: ${text}`);
  };
  const done = (): DailySummary => {
    options.log(`Done: ${summary.produced.length} produced, ${summary.published.length} uploaded, ${summary.failures.length} failed`);
    return summary;
  };
  // In review mode the owner approves every video before it goes out (src/pipeline/publisher.ts); this run would post unreviewed.
  if (options.upload && config.mode === 'review') {
    const why =
      'config/channel.json has "mode": "review": videos are made for the week, approved by you, and published by the publish job at their times. ' +
      'This daily run would upload a video nobody approved, so it uploads nothing in review mode. Use --no-upload to only make the video, or set "mode" to "auto".';
    options.log(why);
    summary.failures.push({language: null, stage: 'upload', message: why});
    return summary;
  }
  const curriculum = loadCurriculum();
  const ledger = loadLedger();
  const ownVideos = loadOwnVideos();
  const manualPosts = loadManualPosts();

  const topic = options.topicId ? curriculum.topics.find((t) => t.id === options.topicId) : nextTopic(curriculum, ledger, options.languages, ownVideos, manualPosts);
  if (!topic) {
    const why = options.topicId ? `"${options.topicId}" is not in content/curriculum.json` : 'every topic is already published in every language; add topics to content/curriculum.json';
    options.log(`Nothing to make: ${why}`);
    if (options.topicId) summary.failures.push({language: null, stage: 'topic', message: why});
    return summary;
  }
  summary.topicId = topic.id;
  const episode = episodeNumber(curriculum, topic.id);
  options.log(`Topic #${episode}: ${topic.title} (${topic.id})`);

  let languages: Language[] = [];
  for (const language of options.languages) {
    const own = ownVideos.find((video) => video.topicId === topic.id && video.language === language);
    const handed = handedOver(manualPosts, topic.id, language);
    if (options.upload && isPublished(ledger, topic.id, language)) options.log(`[${language}] already published; skipping`);
    else if (options.upload && handed) options.log(`[${language}] handed over on ${handed.date} to be uploaded by hand (content/manual-posts.json); skipping`);
    else if (options.upload && own) options.log(`[${language}] you posted your own video of it (${own.date}, content/own-videos.json); skipping`);
    else languages.push(language);
  }

  // Before the writer or the voice is paid for: a language that cannot be uploaded today is not made today.
  if (options.upload) {
    const ready: Language[] = [];
    for (const language of languages) {
      try {
        const channel = await checkUploadReady(language, config, config.youtube.privacyStatus, deps);
        options.log(`[${language}] uploads go to "${channel.channelTitle}" (${channel.channelId})`);
        ready.push(language);
      } catch (error) {
        fail(language, 'upload', `${message(error)}\n  Nothing was produced for ${languageName(language)}, so no voice credits were spent on it.`);
      }
    }
    languages = ready;
  }
  if (languages.length === 0) return done();

  // Checked as produceShort will check it: a narration with a recorded take by that take, not by the estimate.
  const voiced = voicedAlready(languages, 'tts', config);
  try {
    const recentTitles = ledger.published.slice(-30).map((entry) => curriculum.topics.find((t) => t.id === entry.topicId)?.title).filter((title): title is string => title !== undefined);
    // A daily run's videos go out today, on the channels' clock, so that is the day their narrators are cast for.
    await ensureStoryboard(topic, options, languages, deps.writer, [...new Set(recentTitles)], todayFor(config), voiced);
  } catch (error) {
    fail(null, 'storyboard', message(error));
    return summary;
  }

  if (options.upload) {
    // The storyboard's title, description and tags are part of the upload too, and can be checked now that it exists.
    const {buildVideoMetadata, checkVideoMetadata} = await import('../youtube/metadata');
    const {storyboard} = loadStoryboard(topic.id, config.languages, {voiced});
    languages = languages.filter((language) => {
      let problems: string[];
      try {
        problems = checkVideoMetadata(buildVideoMetadata(storyboard, language, {episode}));
      } catch (error) {
        problems = [message(error)];
      }
      if (problems.length === 0) return true;
      fail(language, 'upload', `YouTube would refuse the ${languageName(language)} video, so it was not produced:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
      return false;
    });
  }

  for (const language of languages) {
    let produced: ProduceResult;
    try {
      produced = await produceWithFit(topic, language, options, deps, episode);
      summary.produced.push({language, video: produced.video});
      for (const warning of produced.warnings) options.log(`[${language}] warning: ${warning}`);
      options.log(`[${language}] verified: ${produced.verify.durationSeconds.toFixed(3)} s, ${produced.verify.frames} frames -> ${produced.video}`);
    } catch (error) {
      fail(language, 'produce', message(error));
      continue;
    }
    if (!options.upload) continue;
    try {
      const {publication, warnings} = await publishShort({topicId: topic.id, language, config, privacyStatus: config.youtube.privacyStatus}, deps);
      summary.published.push(publication);
      options.log(`[${language}] uploaded ${publication.url} (${publication.privacyStatus})`);
      for (const warning of warnings) options.log(`[${language}] upload warning: ${warning}`);
    } catch (error) {
      fail(language, 'upload', uploadFailureMessage(error));
    }
  }

  return done();
}
