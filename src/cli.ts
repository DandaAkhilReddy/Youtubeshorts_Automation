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
import {CAST_DESIGN_IDS, TEMPLATE_IDS, type CastDesignId, type TemplateId} from './core/brand';
import {FORMAT_IDS, VIDEO_FORMAT_IDS, isFormatId, isVideoFormatId, type FormatId, type VideoFormatId} from './core/format';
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
const parseCast = (value: string): CastDesignId => {
  const found = CAST_DESIGN_IDS.find((id) => id === value);
  if (!found) throw new InvalidArgumentError(`Unknown cast design "${value}". Use one of: ${CAST_DESIGN_IDS.join(', ')}`);
  return found;
};
/** What --cast says wherever a command takes it. */
const CAST_HELP = `draw the channel's cast in this design, whatever the channel says: ${CAST_DESIGN_IDS.join(', ')}. A 3-minute Short only (--format short3); with --captions, they are written on a band the cast stands behind; the frames go to templates/<template>-cast-<design>/`;
const parseFormat = (value: string): FormatId => {
  if (!isFormatId(value)) throw new InvalidArgumentError(`Unknown format "${value}". Use one of: ${FORMAT_IDS.join(', ')}`);
  return value;
};
const parseTopics = (value: string): string[] => value.split(',').map((part) => part.trim()).filter(Boolean);
const parseVideoFormat = (value: string): VideoFormatId => {
  if (!isVideoFormatId(value)) throw new InvalidArgumentError(`Unknown format "${value}". Use one of: ${VIDEO_FORMAT_IDS.join(', ')}`);
  return value;
};
/** What --format says wherever a command takes it: the 59-second storyboard of a topic unless the 3-minute one is asked for. */
const FORMAT_HELP = 'which of a topic\'s storyboards: short59 (content/storyboards, the default) or short3, the 3-minute Short (content/shorts3)';
const parseFrames = (value: string): number[] => value.split(',').map((part) => {
  const frame = Number(part);
  if (!Number.isInteger(frame) || frame < 0) throw new InvalidArgumentError(`"${part}" is not a frame number`);
  return frame;
});
const parseFrameCount = (value: string): number => {
  const frames = Number(value);
  if (!Number.isInteger(frames) || frames <= 0) throw new InvalidArgumentError(`"${value}" is not a number of frames`);
  return frames;
};
/** A whole number: commander hands the next argument to this option whatever it is, so `--concurrency --silent` must not pass. */
const parseConcurrency = (value: string): number => {
  const frames = Number(value);
  if (!Number.isInteger(frames) || frames <= 0) throw new InvalidArgumentError(`"${value}" is not a number of frames rendered in parallel`);
  return frames;
};

const program = new Command();
program.name('yts').description('59-second system design Shorts: storyboard, voice, animation, upload').showHelpAfterError();

program
  .command('validate')
  .description('Check storyboards for schema errors, broken references, layout that does not fit, missing cues, narration length and missing languages')
  .argument('[topic...]', 'topic ids (default: every storyboard in content/storyboards, or with --format short3, in content/shorts3)')
  .option('--format <format>', FORMAT_HELP, parseFormat, 'short59')
  .action(async (topics: string[], options: {format: FormatId}) => {
    const {formatIssues} = await import('./core/validate');
    const {LANGUAGE_INFO} = await import('./core/languages');
    const {loadConfig} = await import('./pipeline/config');
    const {inspectStoryboard, missingLanguagesNote, publishedNarrations, voicedNarrations} = await import('./pipeline/inspect');
    const {waitingContext, withWaitingVideos} = await import('./pipeline/madeFrom');
    const {storyboardDir, storyboardPath} = await import('./pipeline/paths');
    const {withPersonaProblems} = await import('./tts/persona');
    const config = loadConfig();
    // A narration whose video is out (published or handed over) was voiced: its take, not a pace written since, says it
    // fits, unless it is too long even at its language's rate, as one edited since may be (voicedNarrations).
    const published = publishedNarrations();
    const waiting = waitingContext(config.schedule);
    // The 3-minute Shorts have a folder of their own, which is not there until the first one is written.
    const folder = storyboardDir(options.format);
    const ids = topics.length > 0 ? topics : fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort() : [];
    if (ids.length === 0) console.log(`No storyboards in ${path.relative(process.cwd(), folder)}.`);
    let failed = 0;
    let incomplete = 0;
    for (const id of ids) {
      const file = storyboardPath(id, options.format);
      if (!fs.existsSync(file)) {
        console.log(`FAIL ${id}: no storyboard at ${path.relative(process.cwd(), file)}`);
        failed++;
        continue;
      }
      // With its narrators checked against the config: a persona it cannot voice would stop that language's voice-over. And
      // against the videos made from it that are still to go out: one it no longer matches would be refused.
      const bytes = fs.readFileSync(file);
      if (options.format !== 'short59') {
        // The weekly schedule and its waiting videos are of the 59-second Shorts: a 3-minute storyboard is held to its narrators only.
        // A narration recorded already, as the take it would be recorded as now, is voiced too, as produce and stills
        // count it (voicedAlready): its take, not the estimate, says how long its video plays, and making it again is free.
        const {voicedAlready} = await import('./pipeline/produce');
        const recorded = voicedAlready([], 'silent', config);
        const voiced: typeof published = (storyboard, language) => voicedNarrations(published)(storyboard, language) || recorded(storyboard, language);
        const result = withPersonaProblems(inspectStoryboard(JSON.parse(bytes.toString('utf8')), config.languages, {voiced, format: options.format}), config, published);
        console.log(`${result.ok ? 'ok  ' : 'FAIL'} ${id}`);
        if (result.issues.length > 0) console.log(formatIssues(result.issues).replace(/^/gm, '     '));
        if (result.missingLanguages.length > 0) console.log(`     NOTE no ${result.missingLanguages.map((language) => LANGUAGE_INFO[language].name).join(', ')} narration: only the languages it has can be produced.`);
        if (!result.ok) failed++;
        continue;
      }
      const inspection = inspectStoryboard(JSON.parse(bytes.toString('utf8')), config.languages, {voiced: voicedNarrations(published)});
      const result = withWaitingVideos(withPersonaProblems(inspection, config, published), waiting, bytes);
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
  .option('--captions', 'draw them with burned-in captions, whatever the channel says')
  .option('--cast <design>', CAST_HELP, parseCast)
  .option('--format <format>', FORMAT_HELP, parseFormat, 'short59')
  .option('--sheet', 'draw contact sheets instead: the frames tiled 4 by 3 to a picture, each with its scene, its cue and its frame number, in out/<topic>/<lang>/sheets. Without --frames, one frame 12 frames after every cue')
  .action(async (topic: string, options: {language: Language; frames?: number[]; template?: TemplateId; captions?: boolean; cast?: CastDesignId; format: FormatId; sheet?: boolean}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {stills} = await import('./pipeline/stills');
    const {renderSheets, renderStills} = await import('./render/render');
    const {episodeOf} = await import('./pipeline/topics');
    // The same number `produce` writes in the circle, so a preview frame shows what the video will: the topic's place in
    // the series of its format. The options go over as they are.
    const files = await stills(topic, options, loadConfig(), episodeOf(topic, options.format), {renderStills, renderSheets, log: (line) => console.log(line)});
    for (const file of files) console.log(path.relative(process.cwd(), file));
  });

program
  .command('produce')
  .description('Make the finished 59-second video for a topic: voice, animation, mix, verification')
  .argument('<topic>', 'topic id')
  .option('-l, --language <code>', 'language to produce; repeat or comma-separate (default: all in config)', collectLanguages, [])
  .option('--silent', 'skip the voice-over: free, for checking visuals only. Writes a preview to out/<topic>/<lang>/preview/ and leaves the narrated video alone')
  .option('--cached', 'reuse the voice take already recorded for this narration and fail if there is none: free, for re-rendering')
  .option('--concurrency <n>', 'frames rendered in parallel', parseConcurrency)
  .option('--format <format>', `${FORMAT_HELP}. A 3-minute Short is as long as its narration (150 to 179 s) and lands in out/<topic>/<lang>/short3/`, parseFormat, 'short59')
  .option('--cast <design>', `${CAST_HELP}. A sample, made with --silent or --cached only, which is never uploaded`, parseCast)
  .action(async (topic: string, options: {language: Language[]; silent?: boolean; cached?: boolean; concurrency?: number; format: FormatId; cast?: CastDesignId}) => {
    if (options.silent && options.cached) throw new Error('Use either --silent or --cached, not both');
    // A sample never pays for a voice: the cast is seen with the recorded take or without a voice.
    if (options.cast !== undefined && !options.silent && !options.cached) throw new Error('A sample with the cast never pays for a voice-over: add --silent, or --cached to use the recorded take.');
    const {loadConfig} = await import('./pipeline/config');
    const {produceShort} = await import('./pipeline/produce');
    const {episodeOf} = await import('./pipeline/topics');
    const {formatReport} = await import('./render/verify');
    const config = loadConfig();
    // A 59-second Short is numbered by the curriculum, a 3-minute one by the lessons: each series counts from 1.
    const episode = episodeOf(topic, options.format);
    const languages = options.language.length > 0 ? options.language : config.languages;
    const voice = options.silent ? 'silent' : options.cached ? 'cached' : 'tts';
    // One language failing must not leave the others unmade: each is attempted, and the outcome of every one is listed at the end.
    const outcomes: string[] = [];
    let failures = 0;
    for (const language of languages) {
      const started = Date.now();
      let lastPercent = -10;
      try {
        // One recorder at a time (content/recorder.json), asked right before each new recording (src/office/recorder.ts).
        if (voice === 'tts' && options.format === 'short3') await (await import('./office/recorder')).refuseCloudRecording();
        const result = await produceShort({
          topicId: topic,
          language,
          config,
          episode,
          voice,
          // Named only when it is not the 59-second Short, which is made as it always was.
          ...(options.format !== 'short59' ? {format: options.format} : {}),
          // The cast is a sample in the channel's own template.
          ...(options.cast !== undefined ? {sample: config.brand.template, cast: options.cast} : {}),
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
            `[${language}] voice ${n.voice} (${n.model}): ${n.characters} chars, ${n.voiceTempo !== undefined || n.endingTempo !== undefined ? `played at tempo ${n.voiceTempo ?? 1}${n.endingTempo !== undefined ? `, its ending at ${n.endingTempo}` : ''} (pitch kept), ` : ''}${n.rawSpeechSeconds.toFixed(1)} s of speech, ` +
              // The timeline's own speed-up comes on top of the voice's tempo, and is told apart from it when there is one.
              `${n.charsPerSecond.toFixed(1)} chars/s, ${n.voiceTempo !== undefined || n.endingTempo !== undefined ? 'fitted' : 'tempo'} x${n.tempo.toFixed(3)}, ends at ${n.voiceEndSeconds.toFixed(1)} s, ` +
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
  .option('--captions', 'burn captions into the samples, to see them before switching them on; they go to templates/<name>-captions/')
  .option('--concurrency <n>', 'frames rendered in parallel', parseConcurrency)
  .action(async (topic: string, options: {language: Language; only?: TemplateId[]; silent?: boolean; captions?: boolean; concurrency?: number}) => {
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
          captions: options.captions === true,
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
    if (options.captions) console.log(`These have burned-in captions. To have them in every video, set "burnCaptions" under "brand" to true (it is ${config.brand.burnCaptions}).`);
  });

program
  .command('verify')
  .description('Check that a video file is exactly 59.000 s, 1080x1920, 30 fps with a full audio track')
  .argument('<file>', 'path to an MP4')
  .option('--quick', 'skip decoding the whole file and measuring loudness')
  .option('--format <format>', 'the format the file is held to: short59 (the default), short3, a 3-minute Short of 150 to 179 s, or lesson, the 1920x1080 long video of a day', parseVideoFormat, 'short59')
  .option('--frames <n>', 'with --format short3 or lesson: the frames planned for this video, which it must have exactly; left out, "frames" of the report.json beside the file', parseFrameCount)
  .action(async (file: string, options: {quick?: boolean; format: VideoFormatId; frames?: number}) => {
    // Said rather than ignored: a 59-second Short is held to its own 1770 frames whatever is asked.
    if (options.format === 'short59' && options.frames !== undefined) throw new Error('--frames goes with --format short3. A 59-second Short always has 1770 frames. A lesson takes it too, with --format lesson.');
    const {formatReport, plannedFramesBeside, verifyShort} = await import('./render/verify');
    // A 3-minute Short is as long as its narration, so only its run knows its frames: asked for none, they are read
    // from the run's record beside the file, and when there is none it is said that the count was not held to a plan.
    const recorded = options.format !== 'short59' && options.frames === undefined ? plannedFramesBeside(file, options.format) : null;
    const frames = options.frames ?? recorded ?? undefined;
    const report = await verifyShort(file, options.format === 'short59' ? {deep: !options.quick} : {deep: !options.quick, format: options.format, ...(frames !== undefined ? {frames} : {})});
    console.log(formatReport(report));
    if (recorded !== null) console.log(`Held to the ${recorded} frames planned in the report.json beside it.`);
    else if (options.format !== 'short59' && frames === undefined) console.log('The number of frames was NOT checked against a plan: there is no report.json of this format beside the file. Pass --frames <n>.');
    if (!report.ok) process.exitCode = 1;
  });

program
  .command('lesson')
  .description(
    'Make the long widescreen video (1920x1080) of a lesson (content/lessons.json): its 3-minute Shorts as chapters, cut from the takes they were recorded with, ' +
      'into out/lessons/<lesson>/ with its captions, post text, thumbnail and report. Free: it never records a voice, and refuses before rendering anything when a chapter has no take for its words',
  )
  .argument('<lesson>', 'lesson id from content/lessons.json')
  .option('-l, --language <code>', 'en, hi or te', parseLanguage, 'en')
  .option('--silent', 'a free preview without a voice, timed from the text, in out/lessons/<lesson>/preview/')
  .option('--topics <ids>', "make it of these 3-minute Shorts instead of the lesson's own, in this order: topic ids, or storyboard files such as tests/fixtures/shorts3/load-balancing.json. To try a lesson before all of its storyboards exist; a voiced one lands in out/lessons/<lesson>/trial/", parseTopics)
  .option('-f, --frames <list>', 'only draw these frames of it as pictures, into its stills folder (free; no sound, no video)', parseFrames)
  .option('--concurrency <n>', 'frames rendered in parallel', parseConcurrency)
  .action(async (lessonId: string, options: {language: Language; silent?: boolean; topics?: string[]; frames?: number[]; concurrency?: number}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {produceLesson} = await import('./pipeline/lesson');
    const {formatReport} = await import('./render/verify');
    const started = Date.now();
    let lastPercent = -10;
    const result = await produceLesson({
      lessonId,
      language: options.language,
      config: loadConfig(),
      voice: options.silent ? 'silent' : 'cached',
      ...(options.topics ? {topics: options.topics} : {}),
      ...(options.frames ? {frames: options.frames} : {}),
      concurrency: options.concurrency ?? null,
      onStage: (stage) => console.log(`[lesson] ${stage}`),
      onRenderProgress: (fraction) => {
        const percent = Math.floor(fraction * 100);
        if (percent >= lastPercent + 10) {
          lastPercent = percent;
          console.log(`[lesson] render ${percent}%`);
        }
      },
    });
    for (const chapter of result.plan.chapters) {
      console.log(
        `[lesson] chapter ${chapter.number} ${chapter.topicId}: frames ${chapter.from}-${chapter.from + chapter.durationInFrames - 1}` +
          `${chapter.card ? ` after its card at ${chapter.card.from}` : ''}${chapter.dropped.length > 0 ? `, leaves out ${chapter.dropped.join(', ')}` : ''}`,
      );
    }
    for (const warning of result.warnings) console.log(`[lesson] warning: ${warning}`);
    for (const file of result.stills) console.log(path.relative(process.cwd(), file));
    console.log(path.relative(process.cwd(), result.thumbnail));
    if (result.report) {
      console.log(formatReport(result.report.verify));
      if (result.report.mix) console.log(`[lesson] mix ${result.report.mix.integratedLufs} LUFS, true peak ${result.report.mix.truePeakDb} dBFS (${result.report.mix.normalization})`);
      console.log(`[lesson] ${result.plan.length.frames} frames, ${result.plan.length.seconds.toFixed(1)} s, done in ${((Date.now() - started) / 1000).toFixed(0)} s`);
      for (const file of [result.video, result.captions, result.post]) if (file) console.log(path.relative(process.cwd(), file));
      if (options.silent) console.log('A preview without a voice: not for upload.');
    }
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
  .command('pace')
  .description("Measure how fast each voice speaks from the takes in .cache/tts, to give a voice its own pace (free: reads files only, sends nothing)")
  .option('--cache <dir>', 'the take cache to read (default: .cache/tts)')
  .action(async (options: {cache?: string}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {PATHS} = await import('./pipeline/paths');
    const {describePaces, measurePaces} = await import('./tts/pace');
    const dir = path.resolve(options.cache ?? PATHS.ttsCache);
    const inside = path.relative(process.cwd(), dir);
    for (const line of describePaces(measurePaces(dir), loadConfig(), inside && !inside.startsWith('..') ? inside : dir)) console.log(line);
  });

program
  .command('personas')
  .description('Show the narrator personas, their voices, the rotation, and who narrates a topic on a day (free: reads the config and the curriculum only)')
  .option('--topic <id>', 'who narrates this topic, in each language')
  .option('--day <YYYY-MM-DD>', 'the day the video is published (default: today in the rotation time zone)')
  .action(async (options: {topic?: string; day?: string}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {loadCurriculum, loadLedger, loadManualPosts, loadOwnVideos, isCovered, episodeNumber} = await import('./pipeline/topics');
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
        console.log(
          'problem' in narrator
            ? `  ${language}  cannot be voiced: ${narrator.problem}`
            : `  ${language}  ${narrator.name}, ${narrator.tone} tone, voice ${narrator.voice}${narrator.pace === 1 ? '' : `, pace ${narrator.pace}`}${narrator.tempo === 1 ? '' : ` (played at tempo ${narrator.tempo})`}`,
        );
      }
      console.log(
        personaField
          ? `In its storyboard: "persona": ${JSON.stringify(personaField)}, and each narration in its narrator's tone (guide section 10).`
          : 'In its storyboard: no "persona" field; every narration in the teacher tone (guide section 10).',
      );
      return;
    }
    const ledger = loadLedger();
    const own = loadOwnVideos();
    const handed = loadManualPosts();
    const upcoming = curriculum.topics.filter((topic) => config.languages.some((language) => !isCovered(ledger, own, topic.id, language, handed))).slice(0, 6);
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
    const {handedOver, isPublished, loadCurriculum, loadLedger, loadManualPosts, loadOwnVideos, nextTopic} = await import('./pipeline/topics');
    const {missingLanguagesNote, storyboardStatus} = await import('./pipeline/inspect');
    const config = loadConfig();
    const curriculum = loadCurriculum();
    const ledger = loadLedger();
    const own = loadOwnVideos();
    const handed = loadManualPosts();
    if (options.next) {
      const topic = nextTopic(curriculum, ledger, config.languages, own, handed);
      console.log(topic ? `${topic.id}: ${topic.title} (${topic.kicker})\n${topic.summary}` : 'Every topic is published in every language.');
      if (topic) {
        const status = storyboardStatus(topic.id, config.languages);
        const state = !status.hasStoryboard ? 'none yet' : status.valid ? (missingLanguagesNote(status.missingLanguages) ?? 'ready') : 'has errors; run validate';
        console.log(`Storyboard: ${state}`);
      }
      return;
    }
    const ownVideo = (topicId: string, language: Language): boolean => own.some((video) => video.topicId === topicId && video.language === language);
    if (own.length > 0) console.log('A language in capitals is your own video of the topic (content/own-videos.json).');
    if (handed.length > 0) console.log('A video handed over to be uploaded by hand (content/manual-posts.json) counts as published.');
    curriculum.topics.forEach((topic, index) => {
      const published = config.languages
        .map((language) => (isPublished(ledger, topic.id, language) || handedOver(handed, topic.id, language) ? language : ownVideo(topic.id, language) ? language.toUpperCase() : '--'))
        .join(' ');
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

// ---------------------------------------------------------------------------
// The weekly schedule: make a week on Friday, review it at the weekend, publish each video at its time.
// ---------------------------------------------------------------------------

/** In GitHub Actions, a line the run's summary page shows as an error or a warning. */
const annotate = (kind: 'error' | 'warning', text: string): void => {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  console.log(`::${kind}::${text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);
};

const week = program.command('week').description('The weekly schedule: plan, make, review and approve a week of Shorts (see docs/WEEKLY_REVIEW.md)');

week
  .command('plan')
  .description('Show which topic goes out when in a week, without making anything (free)')
  .option('-w, --week <week>', 'ISO week, for example 2026-W50 (default: the coming week)')
  .option('--days <days>', 'which days: a number (the first so many), or weekdays and dates such as "mon-wed,sat" (default: all)')
  .option('--topics <ids>', 'topic ids to place first, comma-separated', parseTopics, [])
  .option('-l, --language <code>', 'limit to these languages; repeat or comma-separate', collectLanguages, [])
  .action(async (options: {week?: string; days?: string; topics: string[]; language: Language[]}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {loadCurriculum, loadLedger, loadManualPosts, loadOwnVideos} = await import('./pipeline/topics');
    const {loadAllManifests, loadManifest, loadOverrides} = await import('./schedule/manifest');
    const {comingWeek, parseDays, planWeek} = await import('./schedule/plan');
    const {formatWeekStatus, weekView} = await import('./schedule/state');
    const config = loadConfig();
    const now = new Date();
    const label = options.week ?? comingWeek(now, config.schedule);
    const languages = options.language.length > 0 ? options.language : config.languages;
    const plan = planWeek({
      week: label,
      schedule: config.schedule,
      languages,
      curriculum: loadCurriculum(),
      ledger: loadLedger(),
      otherWeeks: loadAllManifests().filter((other) => other.week !== label),
      existing: loadManifest(label),
      dates: parseDays(options.days, label, config.schedule),
      overrides: [...new Set([...options.topics, ...loadOverrides(label)])],
      ownVideos: loadOwnVideos(),
      manualPosts: loadManualPosts(),
      now,
    });
    console.log(formatWeekStatus(plan.manifest, now, weekView({schedule: config.schedule, languages})));
    for (const note of plan.notes) console.log(`note: ${note}`);
    console.log(`${plan.added.length} of these would be new. Nothing was made or saved; "week produce" makes them.`);
  });

week
  .command('produce')
  .description('Make the week: plan it, write missing storyboards, voice and render every video, verify it and put it in storage for review. SPENDS ElevenLabs credits (about 850 per video) unless --silent')
  .option('-w, --week <week>', 'ISO week, for example 2026-W50 (default: the coming week)')
  .option('--days <days>', 'which days: a number (the first so many), or weekdays and dates such as "mon-wed,sat" (default: all)')
  .option('--topics <ids>', 'topic ids to make first, comma-separated', parseTopics, [])
  .option('-l, --language <code>', 'limit to these languages; repeat or comma-separate', collectLanguages, [])
  .option('--dry-run', 'make the videos but put nothing in storage and record nothing')
  .option('--silent', 'free previews without a voice; always a dry run, and writes no missing storyboard unless --write')
  .option('--write', 'let the model write a missing storyboard, also in a rehearsal (costs model requests and saves the file)')
  .option('--no-write', 'do not let the model write a missing storyboard; fail instead')
  .option('--stop-after <minutes>', 'start no new video after this many minutes, so the run ends cleanly before a time limit; the next run makes the rest', (value: string) => {
    const minutes = Number(value);
    if (!Number.isFinite(minutes) || minutes <= 0) throw new Error(`--stop-after "${value}": give a number of minutes, for example 200`);
    return minutes;
  })
  .action(async (options: {week?: string; days?: string; topics: string[]; language: Language[]; dryRun?: boolean; silent?: boolean; write?: boolean; stopAfter?: number}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {runWeekly} = await import('./pipeline/weekly');
    const config = loadConfig();
    const summary = await runWeekly({
      config,
      week: options.week ?? null,
      days: options.days,
      topics: options.topics,
      languages: options.language.length > 0 ? options.language : config.languages,
      dryRun: options.dryRun === true,
      voice: options.silent ? 'silent' : 'tts',
      writeStoryboard: options.write,
      stopAfterMinutes: options.stopAfter,
      log: (line) => console.log(line),
    });
    for (const note of summary.notes) annotate('warning', note);
    if (summary.stoppedEarly) annotate('warning', `The run stopped at its time limit; ${summary.week} is not complete. The next run (the Saturday one, or Weekly Shorts started by hand) makes the rest.`);
    for (const failure of summary.failures) annotate('error', `${failure.slotId ?? failure.topicId ?? summary.week} ${failure.stage}: ${failure.message}`);
    if (summary.failures.length > 0) process.exitCode = 1;
  });

week
  .command('status')
  .description('Show a week: every video, its time, and whether it waits for you, is approved, skipped or on YouTube')
  .option('-w, --week <week>', 'ISO week (default: the coming week from Friday on, otherwise the current one)')
  .action(async (options: {week?: string}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {weekStatus} = await import('./pipeline/review');
    console.log((await weekStatus({config: loadConfig(), week: options.week ?? null})).text);
  });

for (const decision of ['approve', 'skip'] as const) {
  week
    .command(decision)
    .description(
      decision === 'approve'
        ? 'Approve videos: moves them to Approved, from where the publish job uploads each one ahead of its time. Approving decides that it is posted.'
        : 'Skip videos: moves them to Skipped; they are never posted. A video already uploaded is taken off its schedule by the next publish run, until its time',
    )
    .argument('<videos...>', 'slot ids (2026-12-01-1-en), days (tue, 2026-12-01), languages (hi), topic ids, or "all"; join with "/" for both (tue/en)')
    .option('-w, --week <week>', 'ISO week (default: the coming week from Friday on, otherwise the current one)')
    .action(async (videos: string[], options: {week?: string}) => {
      const {loadConfig} = await import('./pipeline/config');
      const {decideSlots} = await import('./pipeline/review');
      const result = await decideSlots({config: loadConfig(), week: options.week ?? null, selectors: videos, decision, log: (line) => console.log(line)});
      console.log(result.text);
      console.log(`(Recorded next to the videos in storage. The repository's copy, content/weeks/${result.week}.json, is brought up to date by the next publish run; nothing needs committing.)`);
    });
}

program
  .command('own')
  .description(
    'Record that you posted a video of your own on a topic in one language, such as your on-camera Sunday video, so the weekly and daily jobs never make that topic for that channel, also in a week without a list of topics. ' +
      'Writes content/own-videos.json, which you commit; changes nothing on YouTube or in storage',
  )
  .argument('<topic>', 'topic id from content/curriculum.json')
  .requiredOption('-l, --language <code>', 'the channel you posted it on: en, hi or te', parseLanguage)
  .option('--video <url>', 'the address of your video, kept with the record')
  .option('--date <YYYY-MM-DD>', "the day it went out (default: today, on the channels' clock)")
  .action(async (topicId: string, options: {language: Language; video?: string; date?: string}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {recordOwnVideo} = await import('./pipeline/review');
    console.log(recordOwnVideo({config: loadConfig(), topicId, language: options.language, url: options.video ?? null, date: options.date ?? null}).text);
  });

program
  .command('publish')
  .description('Upload the approved videos that are due, private and scheduled for their times, take off their schedule the ones moved out of Approved, and check that earlier ones went public. PUBLISHES to YouTube. Prefer the "Publish approved Shorts" workflow; a run here takes the same lease, so two runs never upload at once')
  .option('--dry-run', 'say what would be uploaded, and change nothing')
  .action(async (options: {dryRun?: boolean}) => {
    const {loadConfig} = await import('./pipeline/config');
    const {runPublish} = await import('./pipeline/publisher');
    const summary = await runPublish({config: loadConfig(), dryRun: options.dryRun === true, log: (line) => console.log(line)});
    for (const note of summary.notes) if (note.startsWith('warning: ') || note.startsWith('Stopping: ')) annotate('warning', note.replace(/^warning: /, ''));
    for (const failure of summary.failures) annotate('error', `${failure.slotId ?? 'publish'} ${failure.stage}: ${failure.message}`);
    if (summary.failures.length > 0) process.exitCode = 1;
  });

program
  .command('storage')
  .description('Check that the storage in config/channel.json (OneDrive or a local folder) can be reached and written, and make its root folder')
  .action(async () => {
    const {loadConfig} = await import('./pipeline/config');
    const {openStorage, signInAge} = await import('./storage/index');
    const config = loadConfig();
    console.log(await openStorage(config).check());
    const age = signInAge(config, process.env, new Date());
    if (age) console.log(age.message ?? `The stored sign-in of ${age.signedIn} lasts until about ${age.expiresOn}.`);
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
