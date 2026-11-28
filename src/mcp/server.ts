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
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import {ensureProxyAwareNode} from '../bootstrap';
import {TOTAL_FRAMES} from '../core/constants';
import {LANGUAGES, type Language} from '../core/languages';
import {resolveStoryboard} from '../core/resolve';
import {estimateTiming, type VoiceTiming} from '../core/timing';
import {formatIssues, storyboardJsonSchema, validateStoryboard} from '../core/validate';
import {brandFor, loadConfig} from '../pipeline/config';
import {PATHS, outputPaths, storyboardPath} from '../pipeline/paths';
import {episodeNumber, isPublished, loadCurriculum, loadLedger, nextTopic} from '../pipeline/topics';

ensureProxyAwareNode();
process.chdir(PATHS.root);
if (fs.existsSync('.env')) process.loadEnvFile('.env');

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

const server = new McpServer({name: 'youtube-shorts', version: '0.1.0'});

server.registerTool(
  'list_topics',
  {
    title: 'List topics',
    description: 'The curriculum in order, with which languages are already published and whether a storyboard exists. Use it to see what to make next.',
    inputSchema: {
      onlyUnpublished: z.boolean().optional().describe('Leave out topics that are published in every configured language'),
      limit: z.number().int().min(1).max(200).optional().describe('Maximum number of topics to return (default 30)'),
    },
    annotations: {readOnlyHint: true},
  },
  ({onlyUnpublished, limit}) =>
    guarded(async () => {
      const config = loadConfig();
      const curriculum = loadCurriculum();
      const ledger = loadLedger();
      const rows = curriculum.topics
        .map((topic, index) => ({
          episode: index + 1,
          id: topic.id,
          title: topic.title,
          kicker: topic.kicker,
          hasStoryboard: fs.existsSync(storyboardPath(topic.id)),
          published: config.languages.filter((code) => isPublished(ledger, topic.id, code)),
        }))
        .filter((row) => !onlyUnpublished || row.published.length < config.languages.length)
        .slice(0, limit ?? 30);
      return text({series: curriculum.series, total: curriculum.topics.length, topics: rows});
    }),
);

server.registerTool(
  'next_topic',
  {
    title: 'Next topic',
    description: 'The next topic that is not yet published in every configured language, with its summary, key points and visual hint.',
    inputSchema: {},
    annotations: {readOnlyHint: true},
  },
  () =>
    guarded(async () => {
      const config = loadConfig();
      const curriculum = loadCurriculum();
      const topic = nextTopic(curriculum, loadLedger(), config.languages);
      if (!topic) return text('Every topic is published in every language. Add topics to content/curriculum.json.');
      return text({episode: episodeNumber(curriculum, topic.id), hasStoryboard: fs.existsSync(storyboardPath(topic.id)), ...topic});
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
    description: 'The storyboard JSON of a topic, with any validation issues.',
    inputSchema: {topicId},
    annotations: {readOnlyHint: true},
  },
  ({topicId: id}) =>
    guarded(async () => {
      const file = storyboardPath(id);
      if (!fs.existsSync(file)) return text(`There is no storyboard for "${id}" yet. Write one with save_storyboard.`);
      const raw: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      const result = validateStoryboard(raw);
      return text({file: relative(file), valid: result.ok, issues: result.issues, storyboard: raw});
    }),
);

server.registerTool(
  'validate_storyboard',
  {
    title: 'Validate a storyboard',
    description:
      'Check a storyboard without saving it: schema, references between boxes and arrows, cue markers present in every language, and whether each narration fits in 59 seconds. Returns errors (must fix) and warnings.',
    inputSchema: {storyboard: z.record(z.string(), z.unknown()).describe('The complete storyboard object')},
    annotations: {readOnlyHint: true},
  },
  ({storyboard}) =>
    guarded(async () => {
      const result = validateStoryboard(storyboard);
      return text({valid: result.ok, issues: result.issues, summary: result.issues.length > 0 ? formatIssues(result.issues) : 'No issues.'});
    }),
);

server.registerTool(
  'save_storyboard',
  {
    title: 'Save a storyboard',
    description:
      'Validate a storyboard and, if it has no errors, write it to content/storyboards/<topicId>.json (replacing any existing one). Nothing is saved when there are errors; fix them and call again.',
    inputSchema: {storyboard: z.record(z.string(), z.unknown()).describe('The complete storyboard object; its topicId decides the file name')},
    annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true},
  },
  ({storyboard}) =>
    guarded(async () => {
      const result = validateStoryboard(storyboard);
      if (!result.ok) return {...text(`Not saved. Fix these and call again:\n${formatIssues(result.issues)}`), isError: true};
      const file = storyboardPath(result.storyboard.topicId);
      fs.mkdirSync(path.dirname(file), {recursive: true});
      fs.writeFileSync(file, `${JSON.stringify(result.storyboard, null, 2)}\n`);
      return text({saved: relative(file), warnings: result.issues});
    }),
);

server.registerTool(
  'preview_frames',
  {
    title: 'Preview frames',
    description:
      'Render still frames of a saved storyboard and return them as images, so you can check the diagram before paying for a voice-over. Free. Uses real voice timing when the topic has been voiced, otherwise timing estimated from text length. Returns each scene\'s frame range and step frames too.',
    inputSchema: {
      topicId,
      language: language.optional(),
      frames: z.array(z.number().int().min(0).max(TOTAL_FRAMES - 1)).max(6).optional().describe('Frame numbers at 30 fps (0 to 1769). Default: the middle of each scene, up to 6'),
    },
    annotations: {readOnlyHint: false, idempotentHint: true},
  },
  ({topicId: id, language: code, frames}) =>
    guarded(async () => {
      const {loadStoryboard} = await import('../pipeline/produce');
      const {renderStills} = await import('../render/render');
      const lang: Language = code ?? 'en';
      const config = loadConfig();
      const {storyboard} = loadStoryboard(id);
      const out = outputPaths(id, lang);
      const saved = fs.existsSync(out.timing) ? (JSON.parse(fs.readFileSync(out.timing, 'utf8')) as {timing: VoiceTiming}).timing : null;
      const timing = saved && saved.scenes.length === storyboard.scenes.length ? saved : estimateTiming(storyboard, lang);
      const props = resolveStoryboard(storyboard, timing, {brand: brandFor(config, lang), episode: 1});
      const wanted = frames ?? props.scenes.slice(0, 6).map((scene) => scene.from + Math.floor(scene.durationInFrames / 2));
      const files = await renderStills(props, wanted, out.stills, 'preview', 0.5);
      const scenes = props.scenes.map((scene) => ({
        id: scene.id,
        type: scene.visual.type,
        frames: [scene.from, scene.from + scene.durationInFrames - 1],
        steps: (scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps).map((s) => scene.from + s.frame),
      }));
      return {
        content: [
          {type: 'text', text: JSON.stringify({timing: timing.source, scenes, files: files.map(relative)}, null, 2)},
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
      'Have the configured Claude model write the storyboard for a curriculum topic in every configured language, validate it and save it. Needs model credentials (see README). An agent that can write the storyboard itself should instead read get_storyboard_guide and call save_storyboard.',
    inputSchema: {topicId, overwrite: z.boolean().optional().describe('Replace an existing storyboard (default false)')},
    annotations: {readOnlyHint: false, openWorldHint: true},
  },
  ({topicId: id, overwrite}) =>
    guarded(async () => {
      const config = loadConfig();
      const topic = loadCurriculum().topics.find((t) => t.id === id);
      if (!topic) return {...text(`"${id}" is not in content/curriculum.json.`), isError: true};
      const file = storyboardPath(id);
      if (fs.existsSync(file) && !overwrite) return {...text(`A storyboard for "${id}" already exists. Pass overwrite: true to replace it.`), isError: true};
      const {generateStoryboard} = await import('../llm/generate');
      const result = await generateStoryboard({topic, languages: config.languages, config});
      fs.mkdirSync(path.dirname(file), {recursive: true});
      fs.writeFileSync(file, `${JSON.stringify(result.storyboard, null, 2)}\n`);
      return text({saved: relative(file), attempts: result.attempts, warnings: result.warnings});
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
      'Make the finished 59-second MP4 for one topic in one language: voice-over, animation synced to it, mix, and verification that the file is exactly 59.000 s at 1080x1920. Takes two to four minutes. With voice "tts" it spends ElevenLabs credits (about one per character of narration) unless that exact narration was recorded before; "cached" only ever reuses such a recording and fails if there is none, so it is free; "silent" is free and only for checking visuals. Does not upload.',
    inputSchema: {
      topicId,
      language,
      voice: z.enum(['tts', 'cached', 'silent']).describe('"tts" for the real voice-over (costs credits unless already recorded), "cached" to re-render with the recording that exists (free, fails if there is none), "silent" for a free visual check'),
    },
    annotations: {readOnlyHint: false, openWorldHint: true},
  },
  ({topicId: id, language: lang, voice}) =>
    guarded(async () => {
      const {produceShort} = await import('../pipeline/produce');
      const config = loadConfig();
      const curriculum = fs.existsSync(PATHS.curriculum) ? loadCurriculum() : null;
      const result = await produceShort({topicId: id, language: lang, config, episode: curriculum ? episodeNumber(curriculum, id) : null, voice});
      return text({
        video: relative(result.video),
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
    description: 'Check a produced video: exactly 1770 frames at 30 fps, 1080x1920, every duration exactly 59.000 s, audio present to the end, loudness in range. A video that fails must not be uploaded.',
    inputSchema: {topicId, language},
    annotations: {readOnlyHint: true},
  },
  ({topicId: id, language: lang}) =>
    guarded(async () => {
      const {verifyShort} = await import('../render/verify');
      const file = outputPaths(id, lang).video;
      if (!fs.existsSync(file)) return {...text(`No video at ${relative(file)}. Run produce_short first.`), isError: true};
      const report = await verifyShort(file, {deep: true});
      return {...text({...report, file: relative(file)}), isError: !report.ok};
    }),
);

server.registerTool(
  'upload_short',
  {
    title: 'Upload a Short to YouTube',
    description:
      'Upload a produced and verified video to the YouTube channel of its language, with title, description, tags and captions, and record it in the ledger. This publishes content under the owner\'s name: call it only when the owner has asked for this video to be uploaded, and pass confirm: true. Privacy defaults to the configured status (private unless the owner changed it).',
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
      const {publishShort} = await import('../pipeline/daily');
      const config = loadConfig();
      const publication = await publishShort({topicId: id, language: lang, config, privacyStatus: privacyStatus ?? config.youtube.privacyStatus});
      return text(publication);
    }),
);

await server.connect(new StdioServerTransport());
console.error('youtube-shorts MCP server ready');
