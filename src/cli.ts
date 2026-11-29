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
import {TEMPLATE_IDS, type TemplateId} from './core/brand';
import {LANGUAGES, isLanguage, type Language} from './core/languages';

ensureProxyAwareNode();
if (fs.existsSync('.env')) process.loadEnvFile('.env');

const parseLanguage = (value: string): Language => {
  if (!isLanguage(value)) throw new InvalidArgumentError(`Use one of: ${LANGUAGES.join(', ')}`);
  return value;
};
const collectLanguages = (value: string, previous: Language[]): Language[] => [...previous, ...value.split(',').map(parseLanguage)];
const parseTemplate = (value: string): TemplateId => {
  const found = TEMPLATE_IDS.find((id) => id === value);
  if (!found) throw new InvalidArgumentError(`Unknown template "${value}". Use one of: ${TEMPLATE_IDS.join(', ')}`);
  return found;
};
const parseTemplates = (value: string): TemplateId[] => value.split(',').map((part) => parseTemplate(part.trim()));
const parseFrames = (value: string): number[] => value.split(',').map((part) => {
  const frame = Number(part);
  if (!Number.isInteger(frame) || frame < 0) throw new InvalidArgumentError(`"${part}" is not a frame number`);
  return frame;
});

const program = new Command();
program.name('yts').description('59-second system design Shorts: storyboard, voice, animation, upload').showHelpAfterError();

program
  .command('validate')
  .description('Check storyboards for schema errors, broken references, layout that does not fit, missing cues, narration length and missing languages')
  .argument('[topic...]', 'topic ids (default: every storyboard in content/storyboards)')
  .action(async (topics: string[]) => {
    const {formatIssues} = await import('./core/validate');
    const {loadConfig} = await import('./pipeline/config');
    const {inspectStoryboard, missingLanguagesNote} = await import('./pipeline/inspect');
    const {PATHS, storyboardPath} = await import('./pipeline/paths');
    const {loadLedger} = await import('./pipeline/topics');
    const {withPersonaProblems} = await import('./tts/persona');
    const config = loadConfig();
    const ledger = loadLedger();
    const ids = topics.length > 0 ? topics : fs.readdirSync(PATHS.storyboards).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    let failed = 0;
    let incomplete = 0;
    for (const id of ids) {
      const file = storyboardPath(id);
      if (!fs.existsSync(file)) {
        console.log(`FAIL ${id}: no storyboard at ${path.relative(process.cwd(), file)}`);
        failed++;
        continue;
      }
      // With its narrators checked against the config: a persona it cannot voice would stop that language's voice-over.
      const result = withPersonaProblems(inspectStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')), config.languages), config, ledger);
      console.log(`${result.ok ? 'ok  ' : 'FAIL'} ${id}`);
      if (result.issues.length > 0) console.log(formatIssues(result.issues).replace(/^/gm, '     '));
      // Not an error: an author may still be working in English. But the daily job cannot make this topic yet.
      const missing = missingLanguagesNote(result.missingLanguages);
      if (missing !== null) {
        incomplete++;
        console.log(`     NOTE ${missing}`);
      }
      if (!result.ok) failed++;
    }
    if (incomplete > 0) console.log(`${incomplete} storyboard${incomplete === 1 ? ' is' : 's are'} missing a configured language (${config.languages.join(', ')}) and cannot be made by the daily job yet.`);
    if (failed > 0) process.exitCode = 1;
  });

program
  .command('stills')
  .description('Render preview frames of a storyboard (free: uses the timing of the recorded voice take when the narration still matches it, otherwise an estimate)')
  .argument('<topic>', 'topic id')
  .option('-l, --language <code>', 'en, hi or te', parseLanguage, 'en')
  .option('-f, --frames <list>', 'comma-separated frame numbers (default: the middle of each scene)', parseFrames)
  .option('-t, --template <name>', `draw them in this template instead of the channel's: ${TEMPLATE_IDS.join(', ')}`, parseTemplate)
  .action(async (topic: string, options: {language: Language; frames?: number[]; template?: TemplateId}) => {
    const {loadConfig, brandFor} = await import('./pipeline/config');
    const {loadStoryboard} = await import('./pipeline/produce');
    const {outputPaths} = await import('./pipeline/paths');
    const {previewTiming} = await import('./pipeline/inspect');
    const {resolveStoryboard} = await import('./core/resolve');
    const {renderStills} = await import('./render/render');
    const config = loadConfig();
    const {storyboard, warnings} = loadStoryboard(topic, config.languages);
    for (const warning of warnings) console.log(`warning: ${warning}`);
    const out = outputPaths(topic, options.language);
    const {timing, reason} = previewTiming(storyboard, options.language, out.timing);
    const brand = {...brandFor(config, options.language), ...(options.template ? {template: options.template} : {})};
    const props = resolveStoryboard(storyboard, timing, {brand, episode: 1});
    for (const scene of props.scenes) {
      const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
      console.log(`${scene.id} (${scene.visual.type}): frames ${scene.from}-${scene.from + scene.durationInFrames - 1}, steps at ${steps.map((s) => scene.from + s.frame).join(', ') || 'none'}`);
    }
    const frames = options.frames ?? props.scenes.map((scene) => scene.from + Math.floor(scene.durationInFrames / 2));
    // Frames in another template are kept apart from the ones in the channel's own.
    const folder = options.template ? outputPaths(topic, options.language, {sample: options.template}).stills : out.stills;
    const files = await renderStills(props, frames, folder);
    console.log(`Timing: ${timing.source}. ${reason}`);
    for (const file of files) console.log(path.relative(process.cwd(), file));
  });

program
  .command('produce')
  .description('Make the finished 59-second video for a topic: voice, animation, mix, verification')
  .argument('<topic>', 'topic id')
  .option('-l, --language <code>', 'language to produce; repeat or comma-separate (default: all in config)', collectLanguages, [])
  .option('--silent', 'skip the voice-over: free, for checking visuals only. Writes a preview to out/<topic>/<lang>/preview/ and leaves the narrated video alone')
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
    const voice = options.silent ? 'silent' : options.cached ? 'cached' : 'tts';
    // One language failing must not leave the others unmade: each is attempted, and the outcome of every one is listed at the end.
    const outcomes: string[] = [];
    let failures = 0;
    for (const language of languages) {
      const started = Date.now();
      let lastPercent = -10;
      try {
        const result = await produceShort({
          topicId: topic,
          language,
          config,
          episode: curriculum ? episodeNumber(curriculum, topic) : null,
          voice,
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
        const file = path.relative(process.cwd(), result.video);
        console.log(`[${language}] done in ${((Date.now() - started) / 1000).toFixed(0)} s -> ${file}`);
        outcomes.push(`[${language}] ${voice === 'silent' ? 'preview without a voice, not for upload' : 'ok'}: ${file}`);
      } catch (error) {
        failures++;
        const text = error instanceof Error ? error.message : String(error);
        console.error(`[${language}] FAILED: ${text}`);
        outcomes.push(`[${language}] FAILED: ${text.split('\n')[0]}`);
      }
    }
    if (languages.length > 1 || failures > 0) {
      console.log(`Summary: ${languages.length - failures} of ${languages.length} made`);
      for (const outcome of outcomes) console.log(`  ${outcome}`);
    }
    if (failures > 0) process.exitCode = 1;
  });

program
  .command('templates')
  .description('Render one video in every template, to choose the look of the channel by (free: uses the recorded voice take, or no voice when there is none)')
  .argument('<topic>', 'topic id')
  .option('-l, --language <code>', 'en, hi or te', parseLanguage, 'en')
  .option('--only <names>', `comma-separated templates (default: all): ${TEMPLATE_IDS.join(', ')}`, parseTemplates)
  .option('--silent', 'render without a voice even when a take is recorded')
  .option('--concurrency <n>', 'frames rendered in parallel', Number)
  .action(async (topic: string, options: {language: Language; only?: TemplateId[]; silent?: boolean; concurrency?: number}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {produceShort} = await import('./pipeline/produce');
    const {loadCurriculumIfPresent} = await import('./pipeline/daily');
    const {episodeNumber} = await import('./pipeline/topics');
    const {IncompleteTakeError} = await import('./tts/narrate');
    const {TEMPLATES} = await import('./video/templates');
    const config = loadConfig();
    const curriculum = loadCurriculumIfPresent();
    const made: string[] = [];
    let voice: 'cached' | 'silent' = options.silent ? 'silent' : 'cached';
    for (const template of options.only ?? TEMPLATE_IDS) {
      const started = Date.now();
      const run = (mode: 'cached' | 'silent') =>
        produceShort({
          topicId: topic,
          language: options.language,
          config,
          episode: curriculum ? episodeNumber(curriculum, topic) : null,
          voice: mode,
          sample: template,
          concurrency: options.concurrency ?? null,
        });
      let result;
      try {
        result = await run(voice);
      } catch (error) {
        // No take recorded for this narration: the samples are made without a voice rather than paying for one.
        if (!(error instanceof IncompleteTakeError) || voice === 'silent') throw error;
        console.log(`No recorded voice take for "${topic}" in ${options.language}: rendering the samples without a voice.`);
        voice = 'silent';
        result = await run(voice);
      }
      const file = path.relative(process.cwd(), result.video);
      console.log(`[${template}] ${TEMPLATES[template].title} in ${((Date.now() - started) / 1000).toFixed(0)} s -> ${file}`);
      made.push(`  ${template.padEnd(10)} ${TEMPLATES[template].about}\n             ${file}`);
    }
    console.log(`Samples ${voice === 'cached' ? 'with the recorded voice' : 'without a voice'}; none of them can be uploaded. The channel uses "${config.brand.template}".`);
    for (const line of made) console.log(line);
    console.log('To choose one, set "template" under "brand" in config/channel.json.');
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
  .command('personas')
  .description('Show the narrator personas, their voices, the rotation, and who narrates a topic on a day (free: reads the config and the curriculum only)')
  .option('--topic <id>', 'who narrates this topic, in each language')
  .option('--day <YYYY-MM-DD>', 'the day the video is published (default: today in the rotation time zone)')
  .action(async (options: {topic?: string; day?: string}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {loadCurriculum, loadLedger, isPublished, episodeNumber} = await import('./pipeline/topics');
    const {storyboardPath} = await import('./pipeline/paths');
    const {storyboardSchema} = await import('./core/storyboard');
    const {describePersonas, narratorsOfTopic, todayFor, topicNarrators, weekdayOf} = await import('./tts/persona');
    const config = loadConfig();
    for (const line of describePersonas(config)) console.log(line);
    const curriculum = loadCurriculum();
    const day = options.day ?? todayFor(config);
    weekdayOf(day);
    // A topic whose storyboard is written keeps the narrators it records; the writer casts the others on the day it writes them.
    const written = (topicId: string) => {
      const file = storyboardPath(topicId);
      const parsed = fs.existsSync(file) ? storyboardSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8'))) : null;
      return parsed?.success ? parsed.data : null;
    };
    const narrators = (topicId: string): string => {
      const storyboard = written(topicId);
      const cast = narratorsOfTopic(config, storyboard, {topicId, day, episode: episodeNumber(curriculum, topicId)}, config.languages);
      return `${Object.entries(cast).map(([language, persona]) => `${language} ${persona}`).join(', ')}${storyboard ? '  (storyboard written)' : ''}`;
    };
    if (options.topic) {
      const topicId = options.topic;
      if (!curriculum.topics.some((topic) => topic.id === topicId)) throw new Error(`"${topicId}" is not in content/curriculum.json`);
      console.log(`${topicId} on ${day} (${weekdayOf(day)}): ${narrators(topicId)}`);
      // What someone writing the storyboard by hand needs: the tone of each narration and the field that records it.
      const {narrators: cast, personaField} = topicNarrators(config, written(topicId), {topicId, day, episode: episodeNumber(curriculum, topicId)}, config.languages);
      for (const [language, narrator] of Object.entries(cast)) {
        console.log('problem' in narrator ? `  ${language}  cannot be voiced: ${narrator.problem}` : `  ${language}  ${narrator.name}, ${narrator.tone} tone, voice ${narrator.voice}`);
      }
      console.log(
        personaField
          ? `In its storyboard: "persona": ${JSON.stringify(personaField)}, and each narration in its narrator's tone (guide section 10).`
          : 'In its storyboard: no "persona" field; every narration in the teacher tone (guide section 10).',
      );
      return;
    }
    const ledger = loadLedger();
    const upcoming = curriculum.topics.filter((topic) => config.languages.some((language) => !isPublished(ledger, topic.id, language))).slice(0, 6);
    if (upcoming.length === 0) return;
    console.log(`Who narrates the next topics, for videos published on ${day} (${weekdayOf(day)}):`);
    for (const topic of upcoming) console.log(`  #${episodeNumber(curriculum, topic.id)} ${topic.id}: ${narrators(topic.id)}`);
  });

program
  .command('topics')
  .description('List the curriculum and what has been published')
  .option('--next', 'show only the next topic to make')
  .action(async (options: {next?: boolean}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {isPublished, loadCurriculum, loadLedger, nextTopic} = await import('./pipeline/topics');
    const {missingLanguagesNote, storyboardStatus} = await import('./pipeline/inspect');
    const config = loadConfig();
    const curriculum = loadCurriculum();
    const ledger = loadLedger();
    if (options.next) {
      const topic = nextTopic(curriculum, ledger, config.languages);
      console.log(topic ? `${topic.id}: ${topic.title} (${topic.kicker})\n${topic.summary}` : 'Every topic is published in every language.');
      if (topic) {
        const status = storyboardStatus(topic.id, config.languages);
        const state = !status.hasStoryboard ? 'none yet' : status.valid ? (missingLanguagesNote(status.missingLanguages) ?? 'ready') : 'has errors; run validate';
        console.log(`Storyboard: ${state}`);
      }
      return;
    }
    curriculum.topics.forEach((topic, index) => {
      const published = config.languages.map((language) => (isPublished(ledger, topic.id, language) ? language : '--')).join(' ');
      const status = storyboardStatus(topic.id, config.languages);
      const storyboard = status.hasStoryboard ? 'storyboard' : '          ';
      // A storyboard the daily job cannot make as it is: say what is wrong with it, on the row.
      const blocked = !status.hasStoryboard ? '' : !status.valid ? '  (storyboard has errors)' : status.missingLanguages.length > 0 ? `  (storyboard lacks ${status.missingLanguages.join(', ')})` : '';
      console.log(`${String(index + 1).padStart(3)}  ${published}  ${storyboard}  ${topic.id}: ${topic.title}${blocked}`);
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
    const {publishShort, uploadFailureMessage} = await import('./pipeline/daily');
    if (!options.yes) {
      console.error('Refusing to upload without --yes. Uploading sends the video to YouTube.');
      process.exitCode = 2;
      return;
    }
    const config = loadConfig();
    const privacy = options.privacy ?? config.youtube.privacyStatus;
    if (privacy !== 'private' && privacy !== 'unlisted' && privacy !== 'public') throw new InvalidArgumentError('--privacy must be private, unlisted or public');
    // An upload that is reported as failed can still have left a video on YouTube; the message then carries its id.
    const {publication, warnings} = await publishShort({topicId: topic, language: options.language, config, privacyStatus: privacy}).catch((error: unknown) => {
      throw new Error(uploadFailureMessage(error));
    });
    console.log(`Uploaded ${publication.url} (${publication.privacyStatus}) to channel ${publication.channelId ?? 'unknown'}`);
    for (const warning of warnings) console.log(`warning: ${warning}`);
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
