/**
 * Command line for the Shorts pipeline.
 *
 *   npm run yts -- <command> [options]
 *
 * Heavy modules are imported inside each command so that `--help` and the cheap
 * commands start instantly.
 */
import fs from 'node:fs';
import path from 'node:path';
import {Command, InvalidArgumentError} from 'commander';
import {ensureProxyAwareNode} from './bootstrap';
import {LANGUAGES, isLanguage, type Language} from './core/languages';

ensureProxyAwareNode();
if (fs.existsSync('.env')) process.loadEnvFile('.env');

const parseLanguage = (value: string): Language => {
  if (!isLanguage(value)) throw new InvalidArgumentError(`Use one of: ${LANGUAGES.join(', ')}`);
  return value;
};
const collectLanguages = (value: string, previous: Language[]): Language[] => [...previous, ...value.split(',').map(parseLanguage)];
const parseFrames = (value: string): number[] => value.split(',').map((part) => {
  const frame = Number(part);
  if (!Number.isInteger(frame) || frame < 0) throw new InvalidArgumentError(`"${part}" is not a frame number`);
  return frame;
});

const program = new Command();
program.name('yts').description('59-second system design Shorts: storyboard, voice, animation, upload').showHelpAfterError();

program
  .command('validate')
  .description('Check storyboards for schema errors, broken references, missing cues and narration length')
  .argument('[topic...]', 'topic ids (default: every storyboard in content/storyboards)')
  .action(async (topics: string[]) => {
    const {formatIssues, validateStoryboard} = await import('./core/validate');
    const {PATHS, storyboardPath} = await import('./pipeline/paths');
    const ids = topics.length > 0 ? topics : fs.readdirSync(PATHS.storyboards).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    let failed = 0;
    for (const id of ids) {
      const file = storyboardPath(id);
      if (!fs.existsSync(file)) {
        console.log(`FAIL ${id}: no storyboard at ${path.relative(process.cwd(), file)}`);
        failed++;
        continue;
      }
      const result = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')));
      console.log(`${result.ok ? 'ok  ' : 'FAIL'} ${id}`);
      if (result.issues.length > 0) console.log(formatIssues(result.issues).replace(/^/gm, '     '));
      if (!result.ok) failed++;
    }
    if (failed > 0) process.exitCode = 1;
  });

program
  .command('stills')
  .description('Render preview frames of a storyboard (free: uses estimated timing unless a voice take exists)')
  .argument('<topic>', 'topic id')
  .option('-l, --language <code>', 'en, hi or te', parseLanguage, 'en')
  .option('-f, --frames <list>', 'comma-separated frame numbers (default: the middle of each scene)', parseFrames)
  .action(async (topic: string, options: {language: Language; frames?: number[]}) => {
    const {loadConfig, brandFor} = await import('./pipeline/config');
    const {loadStoryboard} = await import('./pipeline/produce');
    const {outputPaths} = await import('./pipeline/paths');
    const {estimateTiming} = await import('./core/timing');
    const {resolveStoryboard} = await import('./core/resolve');
    const {renderStills} = await import('./render/render');
    const config = loadConfig();
    const {storyboard} = loadStoryboard(topic);
    const out = outputPaths(topic, options.language);
    // Prefer real voice timing when this topic has already been voiced.
    const saved = fs.existsSync(out.timing) ? (JSON.parse(fs.readFileSync(out.timing, 'utf8')) as {timing: import('./core/timing').VoiceTiming}).timing : null;
    const timing = saved && saved.scenes.length === storyboard.scenes.length ? saved : estimateTiming(storyboard, options.language);
    const props = resolveStoryboard(storyboard, timing, {brand: brandFor(config, options.language), episode: 1});
    for (const scene of props.scenes) {
      const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
      console.log(`${scene.id} (${scene.visual.type}): frames ${scene.from}-${scene.from + scene.durationInFrames - 1}, steps at ${steps.map((s) => scene.from + s.frame).join(', ') || 'none'}`);
    }
    const frames = options.frames ?? props.scenes.map((scene) => scene.from + Math.floor(scene.durationInFrames / 2));
    const files = await renderStills(props, frames, out.stills);
    console.log(`Timing: ${timing.source}`);
    for (const file of files) console.log(path.relative(process.cwd(), file));
  });

program
  .command('produce')
  .description('Make the finished 59-second video for a topic: voice, animation, mix, verification')
  .argument('<topic>', 'topic id')
  .option('-l, --language <code>', 'language to produce; repeat or comma-separate (default: all in config)', collectLanguages, [])
  .option('--silent', 'skip the voice-over: free, for checking visuals and timing only')
  .option('--cached', 'reuse the voice take already recorded for this narration and fail if there is none: free, for re-rendering')
  .option('--concurrency <n>', 'frames rendered in parallel', Number)
  .action(async (topic: string, options: {language: Language[]; silent?: boolean; cached?: boolean; concurrency?: number}) => {
    if (options.silent && options.cached) throw new Error('Use either --silent or --cached, not both');
    const {loadConfig} = await import('./pipeline/config');
    const {produceShort} = await import('./pipeline/produce');
    const {loadCurriculumIfPresent} = await import('./pipeline/daily');
    const {episodeNumber} = await import('./pipeline/topics');
    const {formatReport} = await import('./render/verify');
    const config = loadConfig();
    const curriculum = loadCurriculumIfPresent();
    const languages = options.language.length > 0 ? options.language : config.languages;
    for (const language of languages) {
      const started = Date.now();
      let lastPercent = -10;
      const result = await produceShort({
        topicId: topic,
        language,
        config,
        episode: curriculum ? episodeNumber(curriculum, topic) : null,
        voice: options.silent ? 'silent' : options.cached ? 'cached' : 'tts',
        concurrency: options.concurrency ?? null,
        onStage: (stage) => console.log(`[${language}] ${stage}`),
        onRenderProgress: (fraction) => {
          const percent = Math.floor(fraction * 100);
          if (percent >= lastPercent + 10) {
            lastPercent = percent;
            console.log(`[${language}] render ${percent}%`);
          }
        },
      });
      console.log(formatReport(result.verify));
      if (result.narration) {
        const n = result.narration;
        console.log(
          `[${language}] voice ${n.voice} (${n.model}): ${n.characters} chars, ${n.rawSpeechSeconds.toFixed(1)} s of speech, ` +
            `${n.charsPerSecond.toFixed(1)} chars/s, tempo x${n.tempo.toFixed(3)}, ends at ${n.voiceEndSeconds.toFixed(1)} s, ` +
            `${n.cached ? 'cached take (0 credits)' : `${n.creditsCharged ?? '?'} credits`}`,
        );
      }
      if (result.mix) console.log(`[${language}] mix ${result.mix.integratedLufs} LUFS, true peak ${result.mix.truePeakDb} dBFS (${result.mix.normalization})`);
      for (const warning of result.warnings) console.log(`[${language}] warning: ${warning}`);
      console.log(`[${language}] done in ${((Date.now() - started) / 1000).toFixed(0)} s -> ${path.relative(process.cwd(), result.video)}`);
    }
  });

program
  .command('verify')
  .description('Check that a video file is exactly 59.000 s, 1080x1920, 30 fps with a full audio track')
  .argument('<file>', 'path to an MP4')
  .option('--quick', 'skip decoding the whole file and measuring loudness')
  .action(async (file: string, options: {quick?: boolean}) => {
    const {formatReport, verifyShort} = await import('./render/verify');
    const report = await verifyShort(file, {deep: !options.quick});
    console.log(formatReport(report));
    if (!report.ok) process.exitCode = 1;
  });

program
  .command('credits')
  .description('Show how many ElevenLabs credits are left this period')
  .action(async () => {
    const {creditStatus} = await import('./tts/elevenlabs');
    const status = await creditStatus();
    console.log(`ElevenLabs plan "${status.tier}": ${status.remaining} of ${status.limit} credits left (${status.used} used)`);
  });

program
  .command('voices')
  .description('List the voices in your ElevenLabs account, to pick ids for config/channel.json')
  .action(async () => {
    const {listAccountVoices} = await import('./tts/elevenlabs');
    for (const voice of await listAccountVoices()) {
      console.log(`${voice.id}  ${voice.name}  [${[voice.category, voice.language, voice.accent, voice.gender, voice.useCase].filter(Boolean).join(', ')}]`);
    }
  });

program
  .command('topics')
  .description('List the curriculum and what has been published')
  .option('--next', 'show only the next topic to make')
  .action(async (options: {next?: boolean}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {isPublished, loadCurriculum, loadLedger, nextTopic} = await import('./pipeline/topics');
    const {storyboardPath} = await import('./pipeline/paths');
    const config = loadConfig();
    const curriculum = loadCurriculum();
    const ledger = loadLedger();
    if (options.next) {
      const topic = nextTopic(curriculum, ledger, config.languages);
      console.log(topic ? `${topic.id}: ${topic.title} (${topic.kicker})\n${topic.summary}` : 'Every topic is published in every language.');
      return;
    }
    curriculum.topics.forEach((topic, index) => {
      const published = config.languages.map((language) => (isPublished(ledger, topic.id, language) ? language : '--')).join(' ');
      const storyboard = fs.existsSync(storyboardPath(topic.id)) ? 'storyboard' : '          ';
      console.log(`${String(index + 1).padStart(3)}  ${published}  ${storyboard}  ${topic.id}: ${topic.title}`);
    });
  });

program
  .command('upload')
  .description('Upload a produced video to the YouTube channel of its language')
  .argument('<topic>', 'topic id')
  .requiredOption('-l, --language <code>', 'en, hi or te', parseLanguage)
  .option('--privacy <status>', 'private, unlisted or public (default: youtube.privacyStatus in config)')
  .option('--yes', 'required: confirms that you want this video sent to YouTube')
  .action(async (topic: string, options: {language: Language; privacy?: string; yes?: boolean}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {publishShort} = await import('./pipeline/daily');
    if (!options.yes) {
      console.error('Refusing to upload without --yes. Uploading sends the video to YouTube.');
      process.exitCode = 2;
      return;
    }
    const config = loadConfig();
    const privacy = options.privacy ?? config.youtube.privacyStatus;
    if (privacy !== 'private' && privacy !== 'unlisted' && privacy !== 'public') throw new InvalidArgumentError('--privacy must be private, unlisted or public');
    const publication = await publishShort({topicId: topic, language: options.language, config, privacyStatus: privacy});
    console.log(`Uploaded ${publication.url} (${publication.privacyStatus})`);
  });

program
  .command('daily')
  .description("Make and publish today's topic in every configured language")
  .option('--topic <id>', 'make this topic instead of the next unpublished one')
  .option('-l, --language <code>', 'limit to these languages; repeat or comma-separate', collectLanguages, [])
  .option('--no-upload', 'produce and verify the videos but do not upload them')
  .option('--no-write', 'do not let the model write a missing storyboard; fail instead')
  .action(async (options: {topic?: string; language: Language[]; upload: boolean; write: boolean}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {runDaily} = await import('./pipeline/daily');
    const config = loadConfig();
    const summary = await runDaily({
      config,
      topicId: options.topic ?? null,
      languages: options.language.length > 0 ? options.language : config.languages,
      upload: options.upload,
      writeStoryboard: options.write,
      log: (line) => console.log(line),
    });
    if (summary.failures.length > 0) process.exitCode = 1;
  });

program
  .command('guide')
  .description('Print the storyboard authoring guide')
  .action(async () => {
    const {storyboardGuide} = await import('./llm/guide');
    console.log(storyboardGuide());
  });

program.parseAsync().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
