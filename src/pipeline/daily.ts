/**
 * The unattended daily run:
 *
 *   next topic -> storyboard (written by the model if missing) -> for each language:
 *   voice -> render -> verify -> upload -> record in the ledger
 *
 * One language failing never stops the others, and every upload is recorded the
 * moment it succeeds, so a crash halfway through cannot cause a double post.
 */
import fs from 'node:fs';
import {IDEAL_VOICE_S} from '../core/constants';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import type {Storyboard} from '../core/storyboard';
import {NarrationTooLongError} from '../core/timing';
import {verifyShort, formatReport} from '../render/verify';
import type {Config} from './config';
import {PATHS, outputPaths, storyboardPath} from './paths';
import {loadStoryboard, produceShort, type ProduceResult} from './produce';
import {episodeNumber, isPublished, loadCurriculum, loadLedger, nextTopic, saveLedger, type Curriculum, type Publication, type Topic} from './topics';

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

export type PublishOptions = {
  topicId: string;
  language: Language;
  config: Config;
  privacyStatus: 'private' | 'unlisted' | 'public';
  /** Injected in tests. */
  now?: () => Date;
};

/**
 * Upload an already-produced video and record it. Re-verifies the file first:
 * nothing reaches YouTube that is not exactly 59 seconds.
 */
export async function publishShort(options: PublishOptions): Promise<Publication> {
  const {topicId, language, config, privacyStatus} = options;
  const now = options.now ?? (() => new Date());
  const out = outputPaths(topicId, language);
  if (!fs.existsSync(out.video)) {
    throw new Error(`No finished video for "${topicId}" in ${LANGUAGE_INFO[language].name}. Run: npm run yts -- produce ${topicId} -l ${language}`);
  }
  const report = await verifyShort(out.video, {deep: true});
  if (!report.ok) throw new Error(`Refusing to upload a video that fails verification:\n${formatReport(report)}`);

  const {buildVideoMetadata} = await import('../youtube/metadata');
  const {credentialsFromEnv} = await import('../youtube/credentials');
  const {uploadShort} = await import('../youtube/upload');

  const curriculum = loadCurriculumIfPresent();
  const {storyboard} = loadStoryboard(topicId);
  const channel = config.youtube.channels[language];
  const schedule = privacyStatus === 'private' && config.youtube.publishAfterHours !== null;
  const result = await uploadShort(
    {
      file: out.video,
      language,
      metadata: buildVideoMetadata(storyboard, language, {episode: curriculum ? episodeNumber(curriculum, topicId) : null}),
      privacyStatus,
      publishAt: schedule ? new Date(now().getTime() + config.youtube.publishAfterHours! * 3_600_000).toISOString() : null,
      categoryId: config.youtube.categoryId,
      containsSyntheticMedia: config.youtube.containsSyntheticMedia,
      notifySubscribers: config.youtube.notifySubscribers,
      captionsFile: config.youtube.uploadCaptions && fs.existsSync(out.captions) ? out.captions : null,
      playlistId: channel.playlistId,
      expectedChannelId: channel.channelId,
    },
    credentialsFromEnv(language),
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
  return publication;
}

export type DailyOptions = {
  config: Config;
  /** Make this topic instead of the next unpublished one. */
  topicId: string | null;
  languages: readonly Language[];
  /** False produces and verifies the videos without sending them anywhere. */
  upload: boolean;
  /** Allow the model to write a missing storyboard and to tighten a script that runs long. */
  writeStoryboard: boolean;
  log: (line: string) => void;
};

export type DailyFailure = {language: Language | null; stage: 'topic' | 'storyboard' | 'produce' | 'upload'; message: string};

export type DailySummary = {
  topicId: string | null;
  produced: Array<Pick<ProduceResult, 'language' | 'video'>>;
  published: Publication[];
  failures: DailyFailure[];
};

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function ensureStoryboard(topic: Topic, options: DailyOptions, recentTitles: string[]): Promise<void> {
  if (fs.existsSync(storyboardPath(topic.id))) return;
  if (!options.writeStoryboard) {
    throw new Error(`There is no storyboard for "${topic.id}" and writing one was disabled. Add content/storyboards/${topic.id}.json or drop --no-write.`);
  }
  options.log(`Writing the storyboard for "${topic.id}" with ${options.config.llm.model}`);
  const {generateStoryboard} = await import('../llm/generate');
  const {storyboard, attempts, warnings} = await generateStoryboard({topic, languages: [...options.languages], config: options.config, recentTitles});
  saveStoryboard(storyboard);
  options.log(`Storyboard written in ${attempts} attempt${attempts === 1 ? '' : 's'}`);
  for (const warning of warnings) options.log(`  note: ${warning}`);
}

/** Produce one language, asking for a tighter script when the recorded narration runs long. */
async function produceWithFit(topic: Topic, language: Language, options: DailyOptions, episode: number | null): Promise<ProduceResult> {
  for (let round = 0; ; round++) {
    try {
      return await produceShort({topicId: topic.id, language, config: options.config, episode, voice: 'tts', onStage: (stage) => options.log(`[${language}] ${stage}`)});
    } catch (error) {
      if (!(error instanceof NarrationTooLongError) || !options.writeStoryboard || round >= MAX_SHORTEN_ROUNDS) throw error;
      options.log(`[${language}] narration ran ${error.speechSeconds.toFixed(1)} s; asking for a shorter script (round ${round + 1})`);
      const {shortenNarration} = await import('../llm/generate');
      const {storyboard} = loadStoryboard(topic.id);
      saveStoryboard(await shortenNarration({storyboard, language, actualSeconds: error.speechSeconds, targetSeconds: IDEAL_VOICE_S, config: options.config}));
    }
  }
}

export async function runDaily(options: DailyOptions): Promise<DailySummary> {
  const summary: DailySummary = {topicId: null, produced: [], published: [], failures: []};
  const curriculum = loadCurriculum();
  const ledger = loadLedger();

  const topic = options.topicId ? curriculum.topics.find((t) => t.id === options.topicId) : nextTopic(curriculum, ledger, options.languages);
  if (!topic) {
    const why = options.topicId ? `"${options.topicId}" is not in content/curriculum.json` : 'every topic is already published in every language; add topics to content/curriculum.json';
    options.log(`Nothing to make: ${why}`);
    if (options.topicId) summary.failures.push({language: null, stage: 'topic', message: why});
    return summary;
  }
  summary.topicId = topic.id;
  const episode = episodeNumber(curriculum, topic.id);
  options.log(`Topic #${episode}: ${topic.title} (${topic.id})`);

  try {
    const recentTitles = ledger.published.slice(-30).map((entry) => curriculum.topics.find((t) => t.id === entry.topicId)?.title).filter((title): title is string => title !== undefined);
    await ensureStoryboard(topic, options, [...new Set(recentTitles)]);
  } catch (error) {
    summary.failures.push({language: null, stage: 'storyboard', message: message(error)});
    options.log(`FAILED storyboard: ${message(error)}`);
    return summary;
  }

  for (const language of options.languages) {
    if (options.upload && isPublished(loadLedger(), topic.id, language)) {
      options.log(`[${language}] already published; skipping`);
      continue;
    }
    let produced: ProduceResult;
    try {
      produced = await produceWithFit(topic, language, options, episode);
      summary.produced.push({language, video: produced.video});
      for (const warning of produced.warnings) options.log(`[${language}] warning: ${warning}`);
      options.log(`[${language}] verified: ${produced.verify.durationSeconds.toFixed(3)} s, ${produced.verify.frames} frames -> ${produced.video}`);
    } catch (error) {
      summary.failures.push({language, stage: 'produce', message: message(error)});
      options.log(`[${language}] FAILED produce: ${message(error)}`);
      continue;
    }
    if (!options.upload) continue;
    try {
      const publication = await publishShort({topicId: topic.id, language, config: options.config, privacyStatus: options.config.youtube.privacyStatus});
      summary.published.push(publication);
      options.log(`[${language}] uploaded ${publication.url} (${publication.privacyStatus})`);
    } catch (error) {
      summary.failures.push({language, stage: 'upload', message: message(error)});
      options.log(`[${language}] FAILED upload: ${message(error)}`);
    }
  }

  options.log(`Done: ${summary.produced.length} produced, ${summary.published.length} uploaded, ${summary.failures.length} failed`);
  return summary;
}
