/**
 * The Shorts pipeline as an MCP server (stdio).
 *
 * Every stage is a tool, so an agent can run the whole workflow: pick a topic,
 * read the authoring guide, write and validate a storyboard, look at preview
 * frames, produce the video, verify it and upload it.
 *
 *   npm run mcp          (or point an MCP client at: npx tsx src/mcp/server.ts)
 *
 * stdout carries the protocol, so nothing in this process may print to it;
 * diagnostics go to stderr.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import {ensureProxyAwareNode} from '../bootstrap';
import {TOTAL_FRAMES} from '../core/constants';
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../core/languages';
import {formatIssues, storyboardJsonSchema} from '../core/validate';
import {TEMPLATE_IDS} from '../core/brand';
import {castOf, loadConfig} from '../pipeline/config';
import {formatInspection, inspectStoryboard, missingLanguagesNote, publishedNarrations, storyboardStatus} from '../pipeline/inspect';
import {waitingContext, withWaitingVideos} from '../pipeline/madeFrom';
import {PATHS, outputPaths, storyboardPath} from '../pipeline/paths';
import {episodeNumber, handedOver, isCovered, isPublished, loadCurriculum, loadLedger, loadManualPosts, loadOwnVideos, nextTopic} from '../pipeline/topics';
import {withPersonaProblems} from '../tts/persona';

/** The stages that take a browser, minutes, credits or a YouTube account. Each is loaded when first used; tests pass stand-ins. */
export type ServerDeps = {
  produceShort: typeof import('../pipeline/produce').produceShort;
  publishShort: typeof import('../pipeline/daily').publishShort;
  renderStills: typeof import('../render/render').renderStills;
  verifyShort: typeof import('../render/verify').verifyShort;
  /** The storage the week tools read and move files in (OneDrive or the local folder, as config/channel.json says). */
  openStorage: typeof import('../storage/index').openStorage;
};

type ToolResult = {content: Array<{type: 'text'; text: string} | {type: 'image'; data: string; mimeType: string}>; isError?: boolean};

const text = (value: unknown): ToolResult => ({
  content: [{type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2)}],
});

/** Run a tool body; a thrown error becomes a tool error the model can read and act on, not a protocol failure. */
const guarded = async (body: () => Promise<ToolResult>): Promise<ToolResult> => {
  try {
    return await body();
  } catch (error) {
    return {content: [{type: 'text', text: error instanceof Error ? error.message : String(error)}], isError: true};
  }
};

const language = z.enum(LANGUAGES).describe('en (English), hi (Hindi) or te (Telugu)');
const topicId = z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/).describe('Topic id from the curriculum, e.g. "load-balancing"');
const relative = (file: string): string => path.relative(PATHS.root, file);
const failed = (message: string): ToolResult => ({...text(message), isError: true});

/** A storyboard's state as every tool reports it. */
const inspectionResult = (inspection: ReturnType<typeof inspectStoryboard>) => ({
  valid: inspection.ok,
  issues: inspection.issues,
  missingLanguages: inspection.missingLanguages,
  readyForDaily: inspection.readyForDaily,
});

/** The storyboard columns of a topic row: enough to see why the daily job could not make it. */
const topicStoryboard = (id: string, languages: readonly Language[]) => {
  const status = storyboardStatus(id, languages);
  return {hasStoryboard: status.hasStoryboard, storyboardValid: status.valid, missingLanguages: status.missingLanguages, readyForDaily: status.readyForDaily};
};

/** Build the server with every tool registered. Nothing is connected and nothing outside the project is touched until a tool runs. */
export function createServer(deps: Partial<ServerDeps> = {}): McpServer {
  const server = new McpServer({name: 'youtube-shorts', version: '0.1.0'});
  const produceShort: ServerDeps['produceShort'] = async (...args) => (deps.produceShort ?? (await import('../pipeline/produce')).produceShort)(...args);
  const publishShort: ServerDeps['publishShort'] = async (...args) => (deps.publishShort ?? (await import('../pipeline/daily')).publishShort)(...args);
  const renderStills: ServerDeps['renderStills'] = async (...args) => (deps.renderStills ?? (await import('../render/render')).renderStills)(...args);
  const verifyShort: ServerDeps['verifyShort'] = async (...args) => (deps.verifyShort ?? (await import('../render/verify')).verifyShort)(...args);

  server.registerTool(
    'list_topics',
    {
      title: 'List topics',
      description:
        'The curriculum in order, with which languages are already published and the state of each storyboard: whether it exists, is valid, and which configured languages it still lacks (the daily job cannot make a topic until none are missing). Use it to see what to make next.',
      inputSchema: {
        onlyUnpublished: z.boolean().optional().describe("Leave out topics that are published (by the publish job, or handed over to be uploaded by hand: handedOver), or covered by the owner's own video (ownVideo), in every configured language"),
        limit: z.number().int().min(1).max(200).optional().describe('Maximum number of topics to return (default 30)'),
      },
      annotations: {readOnlyHint: true},
    },
    ({onlyUnpublished, limit}) =>
      guarded(async () => {
        const config = loadConfig();
        const curriculum = loadCurriculum();
        const ledger = loadLedger();
        const own = loadOwnVideos();
        const handed = loadManualPosts();
        const rows = curriculum.topics
          .map((topic, index) => ({
            episode: index + 1,
            id: topic.id,
            title: topic.title,
            kicker: topic.kicker,
            published: config.languages.filter((code) => isPublished(ledger, topic.id, code)),
            // Handed to the owner to upload by hand (content/manual-posts.json): published there all the same.
            handedOver: config.languages.filter((code) => handedOver(handed, topic.id, code) !== undefined),
            // Covered by the owner's own video there (content/own-videos.json): the series never makes it for that channel.
            ownVideo: config.languages.filter((code) => own.some((video) => video.topicId === topic.id && video.language === code)),
          }))
          .filter((row) => !onlyUnpublished || config.languages.some((code) => !isCovered(ledger, own, row.id, code, handed)))
          .slice(0, limit ?? 30)
          .map((row) => ({...row, ...topicStoryboard(row.id, config.languages)}));
        return text({series: curriculum.series, total: curriculum.topics.length, languages: config.languages, topics: rows});
      }),
  );

  server.registerTool(
    'next_topic',
    {
      title: 'Next topic',
      description:
        'The next topic that is not yet published in every configured language, with its summary, key points and visual hint, and the state of its storyboard: missing, invalid, lacking some languages, or ready for the daily job. Before writing its storyboard yourself, ask narrators who narrates each language.',
      inputSchema: {},
      annotations: {readOnlyHint: true},
    },
    () =>
      guarded(async () => {
        const config = loadConfig();
        const curriculum = loadCurriculum();
        const topic = nextTopic(curriculum, loadLedger(), config.languages, loadOwnVideos(), loadManualPosts());
        if (!topic) return text('Every topic is published in every language. Add topics to content/curriculum.json.');
        return text({episode: episodeNumber(curriculum, topic.id), ...topicStoryboard(topic.id, config.languages), ...topic});
      }),
  );

  server.registerTool(
    'narrators',
    {
      title: 'Who narrates a topic',
      description:
        "Who narrates each language of a topic and in which tone: the narrator persona the channel's rotation picks for the day the video is published, or the one its storyboard already records for a language it has. Call it before writing a storyboard yourself. Then set the storyboard's persona field to personaField (leave the field out when it is null), and write each narration in its narrator's tone: section 10 of the guide says what each tone does and never does. Each narrator's pace is its voice's as heard, its measured pace times the tempo its takes are played at (tempo): budget its narration at it. Free: reads the config, the curriculum and the storyboard.",
      inputSchema: {
        topicId,
        day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("The day the video is published, YYYY-MM-DD. Default: today in the rotation's time zone"),
      },
      annotations: {readOnlyHint: true},
    },
    ({topicId: id, day}) =>
      guarded(async () => {
        const {storyboardSchema} = await import('../core/storyboard');
        const {rotationInWords, todayFor, topicNarrators, weekdayOf} = await import('../tts/persona');
        const config = loadConfig();
        const curriculum = loadCurriculum();
        if (!curriculum.topics.some((topic) => topic.id === id)) return failed(`"${id}" is not in content/curriculum.json.`);
        const publishedOn = day ?? todayFor(config);
        const weekday = weekdayOf(publishedOn);
        const file = storyboardPath(id);
        const parsed = fs.existsSync(file) ? storyboardSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8'))) : null;
        const storyboard = parsed?.success ? parsed.data : null;
        const {narrators, personaField} = topicNarrators(config, storyboard, {topicId: id, day: publishedOn, episode: episodeNumber(curriculum, id)}, config.languages);
        return text({topicId: id, day: publishedOn, weekday, rotation: rotationInWords(config), storyboardWritten: storyboard !== null, narrators, personaField});
      }),
  );

  server.registerTool(
    'get_storyboard_guide',
    {
      title: 'Storyboard authoring guide',
      description:
        'How to write a storyboard: the visual types, every animation step, cue markers that sync steps to spoken words, layout and pacing rules, per-language style and the JSON schema. Read this before writing or editing a storyboard.',
      inputSchema: {includeSchema: z.boolean().optional().describe('Also return the JSON Schema of the storyboard format')},
      annotations: {readOnlyHint: true},
    },
    ({includeSchema}) =>
      guarded(async () => {
        const {storyboardGuide} = await import('../llm/guide');
        const guide = storyboardGuide();
        return text(includeSchema ? `${guide}\n\n## JSON Schema\n\n${JSON.stringify(storyboardJsonSchema(), null, 2)}` : guide);
      }),
  );

  server.registerTool(
    'get_storyboard',
    {
      title: 'Read a storyboard',
      description: 'The storyboard JSON of a topic, with any validation and layout issues and the configured languages it still lacks.',
      inputSchema: {topicId},
      annotations: {readOnlyHint: true},
    },
    ({topicId: id}) =>
      guarded(async () => {
        const file = storyboardPath(id);
        if (!fs.existsSync(file)) return text(`There is no storyboard for "${id}" yet. Write one with save_storyboard.`);
        const bytes = fs.readFileSync(file);
        const raw: unknown = JSON.parse(bytes.toString('utf8'));
        const config = loadConfig();
        return text({file: relative(file), ...inspectionResult(withWaitingVideos(withPersonaProblems(inspectStoryboard(raw, config.languages), config, publishedNarrations()), waitingContext(config.schedule), bytes)), storyboard: raw});
      }),
  );

  server.registerTool(
    'validate_storyboard',
    {
      title: 'Validate a storyboard',
      description:
        'Check a storyboard without saving it: schema, references between boxes and arrows, whether everything fits where it is drawn, cue markers present in every language, whether each narration fits in 59 seconds, words no tone allows, whether config/channel.json has every narrator persona it names, and whether a video made from an earlier version of it and still to go out (content/weeks) would be refused for it. Returns errors (must fix) and warnings, and lists the configured languages it has no narration for: such a storyboard is valid and can be previewed, but the daily job cannot make it yet.',
      inputSchema: {storyboard: z.record(z.string(), z.unknown()).describe('The complete storyboard object')},
      annotations: {readOnlyHint: true},
    },
    ({storyboard}) =>
      guarded(async () => {
        const config = loadConfig();
        const inspection = withWaitingVideos(withPersonaProblems(inspectStoryboard(storyboard, config.languages), config, publishedNarrations()), waitingContext(config.schedule));
        return text({...inspectionResult(inspection), summary: formatInspection(inspection)});
      }),
  );

  server.registerTool(
    'save_storyboard',
    {
      title: 'Save a storyboard',
      description:
        'Validate a storyboard and, if it has no errors, write it to content/storyboards/<topicId>.json (replacing any existing one). Nothing is saved when there are errors; fix them and call again. A storyboard without narration for every configured language is saved, so you can preview the English first, but the result says which languages are missing: until they are added the daily job cannot make this topic. Saving changes the storyboard, so a video produced before must be produced again before it can be uploaded; a change that a video of the weekly schedule made from it and still to go out no longer matches is refused, as that video would be missed.',
      inputSchema: {storyboard: z.record(z.string(), z.unknown()).describe('The complete storyboard object; its topicId decides the file name')},
      annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true},
    },
    ({storyboard}) =>
      guarded(async () => {
        const config = loadConfig();
        const result = withWaitingVideos(withPersonaProblems(inspectStoryboard(storyboard, config.languages), config, publishedNarrations()), waitingContext(config.schedule));
        if (!result.ok) return failed(`Not saved. Fix these and call again:\n${formatIssues(result.issues)}`);
        const file = storyboardPath(result.storyboard.topicId);
        fs.mkdirSync(path.dirname(file), {recursive: true});
        fs.writeFileSync(file, `${JSON.stringify(result.storyboard, null, 2)}\n`);
        return text({
          saved: relative(file),
          warnings: result.issues,
          missingLanguages: result.missingLanguages,
          readyForDaily: result.readyForDaily,
          ...(result.readyForDaily ? {} : {note: missingLanguagesNote(result.missingLanguages)}),
        });
      }),
  );

  server.registerTool(
    'preview_frames',
    {
      title: 'Preview frames',
      description:
        'Render still frames of a saved storyboard and return them as images, so you can check the diagram before paying for a voice-over. Free. Always shows the storyboard as it is saved now: the timing of the recorded voice take is used only while the narration, its narrator and the voice settings of that narrator are exactly the ones that were recorded, otherwise timing is estimated from text length, and the result says which was used and why. Returns each scene\'s frame range and step frames too.',
      inputSchema: {
        topicId,
        language: language.optional(),
        frames: z.array(z.number().int().min(0).max(TOTAL_FRAMES - 1)).max(6).optional().describe('Frame numbers at 30 fps (0 to 1769). Default: the middle of each scene, up to 6'),
        template: z.enum(TEMPLATE_IDS).optional().describe("Draw the frames in this template instead of the channel's own, to compare looks"),
      },
      annotations: {readOnlyHint: false, idempotentHint: true},
    },
    ({topicId: id, language: code, frames, template}) =>
      guarded(async () => {
        const {loadStoryboard, voicedAlready} = await import('../pipeline/produce');
        const lang: Language = code ?? 'en';
        const config = loadConfig();
        // As previewOf checks it: a narration with a recorded take is held to the take, which a preview is timed by.
        const {storyboard, warnings} = loadStoryboard(id, config.languages, {voiced: voicedAlready([lang], 'silent', config)});
        if (storyboard.scenes.some((scene) => scene.narration[lang] === undefined)) {
          return failed(`The storyboard for "${id}" has no ${LANGUAGE_INFO[lang].name} narration yet, so there is nothing to time a ${LANGUAGE_INFO[lang].name} preview by. Preview a language it has, or add narration.${lang} to every scene.`);
        }
        // Drawn and timed as `stills` draws and times them (src/pipeline/stills.ts).
        const {previewOf} = await import('../pipeline/stills');
        const {props, timing, reason, folder} = previewOf(id, lang, config, {template, episode: 1});
        const wanted = frames ?? props.scenes.slice(0, 6).map((scene) => scene.from + Math.floor(scene.durationInFrames / 2));
        const files = await renderStills(props, wanted, folder, 'preview', 0.5);
        const scenes = props.scenes.map((scene) => ({
          id: scene.id,
          type: scene.visual.type,
          frames: [scene.from, scene.from + scene.durationInFrames - 1],
          steps: (scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps).map((s) => scene.from + s.frame),
        }));
        return {
          content: [
            {type: 'text', text: JSON.stringify({timing: timing.source, timingNote: reason, warnings, scenes, files: files.map(relative)}, null, 2)},
            ...files.map((file) => ({type: 'image' as const, data: fs.readFileSync(file).toString('base64'), mimeType: 'image/png'})),
          ],
        };
      }),
  );

  server.registerTool(
    'write_storyboard',
    {
      title: 'Write a storyboard with the model',
      description:
        'Have the configured Claude model write the storyboard for a curriculum topic in every configured language, validate it and save it. Needs model credentials (see README). An agent that can write the storyboard itself should instead read get_storyboard_guide and call save_storyboard. Nothing is saved that save_storyboard would refuse, such as a change that a made video of the weekly schedule still to go out no longer matches.',
      inputSchema: {
        topicId,
        overwrite: z.boolean().optional().describe('Replace an existing storyboard (default false)'),
        day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("The day the video is published, YYYY-MM-DD: the narrators are cast for it. Default: today in the rotation's time zone"),
      },
      annotations: {readOnlyHint: false, openWorldHint: true},
    },
    ({topicId: id, overwrite, day}) =>
      guarded(async () => {
        const config = loadConfig();
        const {todayFor, weekdayOf} = await import('../tts/persona');
        const publishedOn = day ?? todayFor(config);
        // A day that is not on the calendar is refused before the model is asked anything.
        weekdayOf(publishedOn);
        const topic = loadCurriculum().topics.find((t) => t.id === id);
        if (!topic) return failed(`"${id}" is not in content/curriculum.json.`);
        const file = storyboardPath(id);
        if (fs.existsSync(file) && !overwrite) return failed(`A storyboard for "${id}" already exists. Pass overwrite: true to replace it.`);
        const {generateStoryboard} = await import('../llm/generate');
        const result = await generateStoryboard({topic, languages: config.languages, config, day: publishedOn});
        // Nothing save_storyboard refuses is written here either: above all a change that a made video still to go out no
        // longer matches, which the publish job would refuse, so that video would be missed.
        const bytes = Buffer.from(`${JSON.stringify(result.storyboard, null, 2)}\n`);
        const checked = withWaitingVideos(withPersonaProblems(inspectStoryboard(result.storyboard, config.languages), config, publishedNarrations()), waitingContext(config.schedule), bytes);
        if (!checked.ok) return failed(`Not saved: ${fs.existsSync(file) ? `${relative(file)} is as it was` : 'nothing was written'}. The storyboard the model wrote does not pass the checks save_storyboard makes:\n${formatIssues(checked.issues)}`);
        fs.mkdirSync(path.dirname(file), {recursive: true});
        fs.writeFileSync(file, bytes);
        return text({saved: relative(file), attempts: result.attempts, narrators: result.storyboard.persona ?? {}, castFor: publishedOn, warnings: result.warnings});
      }),
  );

  server.registerTool(
    'voice_credits',
    {
      title: 'Voice credits',
      description: 'How many ElevenLabs credits are left this period. One narration costs roughly one credit per character (about 750 to 900 per video per language).',
      inputSchema: {},
      annotations: {readOnlyHint: true, openWorldHint: true},
    },
    () =>
      guarded(async () => {
        const {creditStatus} = await import('../tts/elevenlabs');
        return text(await creditStatus());
      }),
  );

  server.registerTool(
    'produce_short',
    {
      title: 'Produce a Short',
      description:
        'Make the finished 59-second MP4 for one topic in one language: voice-over, animation synced to it, mix, and verification that the file is exactly 59.000 s at 1080x1920. Takes two to four minutes. With voice "tts" it spends the owner\'s ElevenLabs credits (about one per character of narration, 750 to 900 per video) unless that exact narration was recorded before: when it was not, the call is refused with the cost unless confirmSpend is true, so pass that only when the owner has agreed to the spend. "cached" only ever reuses such a recording and fails if there is none, so it is free. "silent" is free and only for checking visuals: it writes a preview without a voice to out/<topic>/<lang>/preview/, which cannot be uploaded, and leaves the narrated video, its captions and its report untouched. A "tts" or "cached" run replaces the previous video of that topic and language. Does not upload.',
      inputSchema: {
        topicId,
        language,
        voice: z.enum(['tts', 'cached', 'silent']).describe('"tts" for the real voice-over (costs credits unless already recorded), "cached" to re-render with the recording that exists (free, fails if there is none), "silent" for a free preview of the visuals in out/<topic>/<lang>/preview/'),
        confirmSpend: z.boolean().optional().describe('Only for voice "tts" when the narration has not been recorded yet: true confirms that the owner agreed to spend the credits'),
      },
      annotations: {readOnlyHint: false, openWorldHint: true},
    },
    ({topicId: id, language: lang, voice, confirmSpend}) =>
      guarded(async () => {
        const config = loadConfig();
        if (voice === 'tts' && confirmSpend !== true) {
          // Looked up before anything runs: a recording that exists is reused for free, and only a new one needs the owner's word.
          // Checked as produceShort checks it: a recorded narration by its take, one still to be voiced by the estimate.
          const {loadStoryboard, voicedAlready} = await import('../pipeline/produce');
          const {narrationCost} = await import('../tts/narrate');
          const cost = narrationCost(loadStoryboard(id, config.languages, {voiced: voicedAlready([lang], 'tts', config)}).storyboard, lang, config);
          if (!cost.recorded) {
            return failed(
              `Not started: the ${LANGUAGE_INFO[lang].name} narration of "${id}" has not been recorded with the current voice settings, and recording it costs about ${cost.characters} ElevenLabs credits (one per character). ` +
                'Call again with confirmSpend: true once the owner has agreed to that. ' +
                'Free alternatives: preview_frames for still frames, voice "silent" for a full preview without a voice, and voice "cached" to re-render a narration that was recorded before. voice_credits shows what is left.',
            );
          }
        }
        const curriculum = fs.existsSync(PATHS.curriculum) ? loadCurriculum() : null;
        const result = await produceShort({topicId: id, language: lang, config, episode: curriculum ? episodeNumber(curriculum, id) : null, voice});
        return text({
          video: relative(result.video),
          // A run without a voice only ever makes a preview; upload_short does not look at it.
          uploadable: voice !== 'silent',
          captions: result.captions ? relative(result.captions) : null,
          verified: result.verify.ok,
          durationSeconds: result.verify.durationSeconds,
          frames: result.verify.frames,
          loudnessLufs: result.verify.integratedLufs,
          narration: result.narration,
          warnings: result.warnings,
        });
      }),
  );

  server.registerTool(
    'verify_short',
    {
      title: 'Verify a Short',
      description:
        'Check the narrated video of a topic and language: exactly 1770 frames at 30 fps, 1080x1920, every duration exactly 59.000 s, audio present to the end, loudness in range. A video that fails must not be uploaded. Also says whether upload_short would accept it: only a video produced with a voice from the storyboard as it is saved now (its pictures and that language\'s narration, narrator and YouTube text: another language\'s script may have changed), in the template the channel uses and with burned-in captions only if the channel burns them in, is uploadable.',
      inputSchema: {topicId, language},
      annotations: {readOnlyHint: true},
    },
    ({topicId: id, language: lang}) =>
      guarded(async () => {
        const {unpublishableReason} = await import('../pipeline/daily');
        const file = outputPaths(id, lang).video;
        if (!fs.existsSync(file)) return failed(`No narrated video at ${relative(file)}. Run produce_short with voice "tts" or "cached" first; a "silent" run only makes a preview.`);
        const report = await verifyShort(file, {deep: true});
        const config = loadConfig();
        const reason = unpublishableReason(id, lang, config.brand.template, config.brand.burnCaptions, castOf(config) ?? null);
        return {...text({...report, file: relative(file), uploadable: report.ok && reason === null, ...(reason === null ? {} : {notUploadableBecause: reason})}), isError: !report.ok};
      }),
  );

  server.registerTool(
    'upload_short',
    {
      title: 'Upload a Short to YouTube',
      description:
        'Upload a produced and verified video to the YouTube channel of its language, with title, description, tags and captions, and record it in the ledger. This publishes content under the owner\'s name: call it only when the owner has asked for this video to be uploaded, and pass confirm: true. Privacy defaults to the configured status (private unless the owner changed it). Only the narrated video made from the storyboard as it is saved now, drawn in the template the channel uses, is accepted; after editing the storyboard, after the template was changed, or after a produce run that failed, produce it again first. The result carries the uploader\'s warnings, such as which channel the video went to: pass them on to the owner.',
      inputSchema: {
        topicId,
        language,
        privacyStatus: z.enum(['private', 'unlisted', 'public']).optional().describe('Overrides youtube.privacyStatus from config/channel.json'),
        confirm: z.literal(true).describe('Must be true: confirms the owner asked for this upload'),
      },
      annotations: {readOnlyHint: false, destructiveHint: false, openWorldHint: true},
    },
    ({topicId: id, language: lang, privacyStatus}) =>
      guarded(async () => {
        const {uploadFailureMessage} = await import('../pipeline/daily');
        const config = loadConfig();
        try {
          const {publication, warnings} = await publishShort({topicId: id, language: lang, config, privacyStatus: privacyStatus ?? config.youtube.privacyStatus});
          return text({...publication, warnings});
        } catch (error) {
          // Says so when the failed upload left a video on YouTube.
          return failed(uploadFailureMessage(error));
        }
      }),
  );

  // -------------------------------------------------------------------------
  // The weekly review: see a week, approve videos, skip videos. Approving and
  // skipping move the files in storage exactly as the owner would on a phone.
  // -------------------------------------------------------------------------

  const week = z.string().regex(/^\d{4}-W\d{2}$/).optional().describe('ISO week, e.g. "2026-W50". Default: the week being reviewed (the coming one from Friday on, otherwise the current one)');
  const slots = z
    .array(z.string().min(1))
    .min(1)
    .describe('Which videos: slot ids ("2026-12-01-1-en"), days ("tue", "2026-12-01"), languages ("hi"), topic ids, or "all"; join with "/" for both at once ("tue/en")');
  const reviewDeps = async () => ({openStorage: deps.openStorage ?? (await import('../storage/index')).openStorage, env: process.env});
  const slotRows = (manifest: import('../schedule/manifest').Manifest | null, owners: ReadonlyArray<{id: string; note: string}> = []) =>
    (manifest?.slots ?? []).map((slot) => {
      const owner = owners.find((entry) => entry.id === slot.id);
      return {id: slot.id, date: slot.date, time: slot.time, language: slot.language, topicId: slot.topicId, title: slot.title, status: slot.status, ...(slot.url ? {url: slot.url} : {}), ...(owner ? {keptFreeFor: owner.note} : {})};
    });

  server.registerTool(
    'week_status',
    {
      title: 'Week status',
      description:
        "A week of the schedule: every video with its day, local time, language, topic and state (not made yet, in Review waiting for the owner, approved, skipped, on YouTube and scheduled, taken off its schedule, public, missed), and the slots kept free for the owner's own videos (ownersSlots, also marked keptFreeFor in videos; status and holds say what became of a video of the series planned, made, skipped or uploaded in one before it was kept free, and whether it went out: nothing more of it is posted, and one uploaded and still waiting for its time is taken off its schedule by the publish job). Reads the owner's storage (OneDrive) to see where each video is now. Changes nothing.",
      inputSchema: {week},
      annotations: {readOnlyHint: true, openWorldHint: true},
    },
    ({week: label}) =>
      guarded(async () => {
        const {weekStatus} = await import('../pipeline/review');
        const status = await weekStatus({config: loadConfig(), week: label ?? null, deps: await reviewDeps()});
        return text({
          week: status.week,
          summary: status.text,
          warnings: status.warnings,
          videos: slotRows(status.manifest, status.reserved),
          // Slots kept free for the owner's own videos (schedule.reserved), each with the state of a video of the series made there before: nothing is made or posted there, and a video uploaded there before is taken off its schedule.
          ownersSlots: status.reserved,
        });
      }),
  );

  server.registerTool(
    'approve_slots',
    {
      title: 'Approve videos of a week',
      description:
        "Approve videos of a week: moves their files to the week's Approved folder, from where the publish job uploads each one to its channel ahead of its time, scheduled to go public then. Approving decides that a video is posted under the owner's name: call it only when the owner has asked, in this conversation, to approve these videos, and pass confirm: true. Videos left in Review are never posted. Says which videos could not be approved and why (not made yet, already on YouTube, time passed).",
      inputSchema: {week, slots, confirm: z.literal(true).describe('Must be true: confirms the owner asked to approve these videos')},
      annotations: {readOnlyHint: false, destructiveHint: false, openWorldHint: true},
    },
    ({week: label, slots: selectors}) =>
      guarded(async () => {
        const {decideSlots} = await import('../pipeline/review');
        const result = await decideSlots({config: loadConfig(), week: label ?? null, selectors, decision: 'approve', deps: await reviewDeps()});
        return text({week: result.week, summary: result.text, approved: result.changed, leftAsTheyWere: result.unchanged, notes: result.notes});
      }),
  );

  server.registerTool(
    'skip_slots',
    {
      title: 'Skip videos of a week',
      description:
        "Skip videos of a week: moves their files to the week's Skipped folder; a skipped video is never posted (a video not made yet is then not made). A skip can be taken back with approve_slots until the video's time. A video already uploaded and scheduled can be skipped until its time: the next publish run takes it off YouTube's schedule (it stays private there). After its time only YouTube Studio can take it down.",
      inputSchema: {week, slots},
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true},
    },
    ({week: label, slots: selectors}) =>
      guarded(async () => {
        const {decideSlots} = await import('../pipeline/review');
        const result = await decideSlots({config: loadConfig(), week: label ?? null, selectors, decision: 'skip', deps: await reviewDeps()});
        return text({week: result.week, summary: result.text, skipped: result.changed, leftAsTheyWere: result.unchanged, notes: result.notes});
      }),
  );

  return server;
}

/** True when this file is the program being run, not a module imported by a test or another tool. */
function isEntryPoint(): boolean {
  const script = process.argv[1];
  if (!script) return false;
  try {
    return fs.realpathSync(script) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  ensureProxyAwareNode();
  process.chdir(PATHS.root);
  if (fs.existsSync('.env')) process.loadEnvFile('.env');
  await createServer().connect(new StdioServerTransport());
  console.error('youtube-shorts MCP server ready');
}
