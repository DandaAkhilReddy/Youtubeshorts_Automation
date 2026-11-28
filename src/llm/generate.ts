/**
 * The script writer: a curriculum topic in, a validated storyboard out.
 *
 * The English storyboard, with its visuals, is written first. Each further
 * language is then a separate request that returns only narration and YouTube
 * text, which this module merges in itself. A translation therefore cannot
 * disturb the picture or the cue ids: it never gets to write them.
 *
 * Getting JSON back: the storyboard schema has more optional fields and unions
 * than the API's schema-constrained output accepts, so the English storyboard is
 * requested as plain JSON and checked here. The language and shortening replies
 * are small, flat objects, and those do use constrained output.
 */
import {BetaFallbackState} from '@anthropic-ai/sdk';
import {z} from 'zod';
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../core/languages';
import type {Storyboard} from '../core/storyboard';
import {formatIssues, validateStoryboard} from '../core/validate';
import type {Config} from '../pipeline/config';
import type {Topic} from '../pipeline/topics';
import {spokenLength} from './budget';
import {createLlmClient, refusalFallbackParams, type LlmClient, type LlmRequest} from './client';
import {LlmRefusalError, StoryboardGenerationError, describeApiError} from './errors';
import {englishRequest, languageRequest, repairNote, shortenRequest, systemPrompt} from './prompts';
import {formatFindings, reviewStoryboard, type Finding} from './review';

/** How many times a reply that cannot be used is sent back with the validator's report. */
export const MAX_REPAIR_ROUNDS = 3;

/**
 * Room for the reply and for the model's thinking, which counts against the same
 * limit. A storyboard is a few thousand tokens; the rest is headroom so that a
 * long think never cuts the JSON short.
 */
const MAX_OUTPUT_TOKENS = 64_000;

/** A rewrite may come in this far under the requested length before it is sent back as cut too hard. */
const SHORTEN_FLOOR = 0.85;

type OutputFormat = NonNullable<NonNullable<LlmRequest['output_config']>['format']>;

const narrationItems = {
  type: 'array',
  items: {
    type: 'object',
    properties: {sceneId: {type: 'string'}, text: {type: 'string'}},
    required: ['sceneId', 'text'],
    additionalProperties: false,
  },
} as const;

// Deliberately plain objects, not the SDK's zod helper: with the helper the SDK
// parses the reply itself and throws on a refused or truncated one before the
// stop reason can be read.
const LANGUAGE_PACK_FORMAT: OutputFormat = {
  type: 'json_schema',
  schema: {
    type: 'object',
    properties: {
      narration: narrationItems,
      youtube: {
        type: 'object',
        properties: {
          title: {type: 'string'},
          description: {type: 'string'},
          tags: {type: 'array', items: {type: 'string'}},
          hashtags: {type: 'array', items: {type: 'string'}},
        },
        required: ['title', 'description', 'tags', 'hashtags'],
        additionalProperties: false,
      },
    },
    required: ['narration', 'youtube'],
    additionalProperties: false,
  },
};

const NARRATION_FORMAT: OutputFormat = {
  type: 'json_schema',
  schema: {
    type: 'object',
    properties: {narration: narrationItems},
    required: ['narration'],
    additionalProperties: false,
  },
};

const narrationReplySchema = z.object({
  narration: z.array(z.object({sceneId: z.string(), text: z.string()})),
  youtube: z.unknown().optional(),
});

// ---------------------------------------------------------------------------
// One request
// ---------------------------------------------------------------------------

type Reply = {text: string; truncated: boolean};

/** What every request of one run shares. */
type Session = {client: LlmClient; config: Config; fallbackState: BetaFallbackState};

const openSession = (config: Config, client: LlmClient | undefined): Session => ({
  client: client ?? createLlmClient(config.llm),
  config,
  fallbackState: new BetaFallbackState(),
});

async function ask(input: {session: Session; request: string; format?: OutputFormat; what: string}): Promise<Reply> {
  const {client, config, fallbackState} = input.session;
  const body: LlmRequest = {
    model: config.llm.model,
    max_tokens: MAX_OUTPUT_TOKENS,
    thinking: {type: 'adaptive'},
    output_config: {effort: config.llm.effort, ...(input.format ? {format: input.format} : {})},
    // The guide and schema are identical for every request of a run, so only the first one pays for them in full.
    system: [{type: 'text', text: systemPrompt(), cache_control: {type: 'ephemeral'}}],
    messages: [{role: 'user', content: input.request}],
    ...refusalFallbackParams(config.llm),
  };

  let message;
  try {
    // Streamed because a long think plus a storyboard can outlast a plain request's timeout.
    message = await client.beta.messages.stream(body, {fallbackState}).finalMessage();
  } catch (error) {
    throw describeApiError(error, config.llm);
  }

  if (message.stop_reason === 'refusal') {
    throw new LlmRefusalError(input.what, message.stop_details?.category ?? null, message.stop_details?.explanation ?? null);
  }
  // After a refusal fallback the answer can be split over several text blocks, so all of them are joined.
  const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
  return {text, truncated: message.stop_reason === 'max_tokens' || message.stop_reason === 'model_context_window_exceeded'};
}

/** The JSON value in a reply, tolerating a code fence or a stray sentence around it. */
export function parseJsonReply(text: string): {ok: true; value: unknown} | {ok: false; reason: string} {
  const trimmed = text.trim();
  if (trimmed.length === 0) return {ok: false, reason: 'the reply was empty'};
  const candidates = [trimmed];
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start && (start > 0 || end < trimmed.length - 1)) candidates.push(trimmed.slice(start, end + 1));
  let reason = '';
  for (const candidate of candidates) {
    try {
      return {ok: true, value: JSON.parse(candidate) as unknown};
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
  }
  return {ok: false, reason: `the reply is not valid JSON (${reason})`};
}

// ---------------------------------------------------------------------------
// Ask, check, send back
// ---------------------------------------------------------------------------

type Checked<T> = {value: T | null; findings: Finding[]};
type Converged<T> = {value: T; attempts: number; warnings: string[]};

const errorsOf = (findings: Finding[]): Finding[] => findings.filter((finding) => finding.severity === 'error');
const improvementsOf = (findings: Finding[]): Finding[] => findings.filter((finding) => finding.severity === 'improve');

/**
 * Ask until the reply passes `check`.
 *
 * A reply with errors is sent back with the report, up to MAX_REPAIR_ROUNDS
 * times. A reply that is usable but could be better gets one such round, and
 * the earlier version is kept if the rewrite turns out worse, so polishing can
 * never lose a storyboard that was already good enough.
 */
async function converge<T>(input: {
  session: Session;
  request: string;
  format?: OutputFormat;
  what: string;
  check: (reply: unknown) => Checked<T>;
}): Promise<Converged<T>> {
  let best: {value: T; improvements: Finding[]} | null = null;
  let polished = false;
  let note = '';
  let lastReport = '';

  for (let round = 0; round <= MAX_REPAIR_ROUNDS; round++) {
    const attempts = round + 1;
    const reply = await ask({session: input.session, request: input.request + note, format: input.format, what: input.what});

    let findings: Finding[];
    let value: T | null = null;
    if (reply.truncated) {
      findings = [
        {
          severity: 'error',
          path: '(reply)',
          message: `the reply was cut off at the output limit before the JSON was complete. Send it again in full, and keep it compact: no more scenes, steps or words than the guide asks for`,
        },
      ];
    } else {
      const parsed = parseJsonReply(reply.text);
      if (parsed.ok) ({value, findings} = input.check(parsed.value));
      else findings = [{severity: 'error', path: '(reply)', message: `${parsed.reason}. Reply with one JSON value and nothing else`}];
    }

    if (value !== null && errorsOf(findings).length === 0) {
      const improvements = improvementsOf(findings);
      if (best === null || improvements.length <= best.improvements.length) best = {value, improvements};
      if (best.improvements.length === 0 || polished || round === MAX_REPAIR_ROUNDS) {
        return {value: best.value, attempts, warnings: best.improvements.map((finding) => formatFindings([finding]))};
      }
      polished = true;
    } else if (best !== null) {
      // The polishing round broke something. The version before it was fine.
      return {value: best.value, attempts, warnings: best.improvements.map((finding) => formatFindings([finding]))};
    }

    lastReport = formatFindings(findings);
    // A truncated reply is useless as a starting point, so it is not echoed back.
    note = repairNote({previousReply: reply.truncated ? null : reply.text, report: lastReport});
  }

  throw new StoryboardGenerationError(input.what, MAX_REPAIR_ROUNDS + 1, lastReport);
}

// ---------------------------------------------------------------------------
// Checks for each kind of reply
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The English draft with the fields the writer has no say in set from the topic,
 * and anything written for another language dropped: those come from their own request.
 */
function normaliseEnglishDraft(reply: unknown, topic: Topic): unknown {
  if (!isRecord(reply)) return reply;
  const scenes = Array.isArray(reply.scenes)
    ? reply.scenes.map((scene: unknown) => {
        if (!isRecord(scene) || !isRecord(scene.narration)) return scene;
        return {...scene, narration: {en: scene.narration.en}};
      })
    : reply.scenes;
  const youtube = isRecord(reply.youtube) ? {en: reply.youtube.en} : reply.youtube;
  return {schemaVersion: 1, topicId: topic.id, title: topic.title, kicker: topic.kicker, scenes, youtube};
}

/** Merge per-scene texts into a storyboard as one language's narration. Reports scenes that do not line up. */
function withNarration(
  storyboard: Storyboard,
  language: Language,
  entries: ReadonlyArray<{sceneId: string; text: string}>,
): {storyboard: Storyboard; findings: Finding[]} {
  const findings: Finding[] = [];
  const known = new Set(storyboard.scenes.map((scene) => scene.id));
  for (const entry of entries) {
    if (!known.has(entry.sceneId)) {
      findings.push({severity: 'error', path: 'narration', message: `"${entry.sceneId}" is not a scene of this storyboard; the scenes are ${[...known].join(', ')}`});
    }
  }
  const scenes = storyboard.scenes.map((scene) => {
    const matches = entries.filter((entry) => entry.sceneId === scene.id);
    if (matches.length !== 1) {
      findings.push({
        severity: 'error',
        path: 'narration',
        message: matches.length === 0 ? `there is no entry for scene "${scene.id}"` : `scene "${scene.id}" has ${matches.length} entries; give exactly one`,
      });
      return scene;
    }
    const narration = {...scene.narration, [language]: matches[0]!.text};
    // Rebuilt in the canonical language order so that saved files do not depend on the order languages were added in.
    return {...scene, narration: {en: narration.en, ...(narration.hi !== undefined ? {hi: narration.hi} : {}), ...(narration.te !== undefined ? {te: narration.te} : {})}};
  });
  return {storyboard: {...storyboard, scenes}, findings};
}

const replyShapeFinding = (error: z.ZodError): Finding => ({
  severity: 'error',
  path: '(reply)',
  message: `the reply does not have the requested shape: ${error.issues.map((issue) => `${issue.path.join('.') || 'value'}: ${issue.message}`).join('; ')}`,
});

function checkLanguagePack(base: Storyboard, language: Language, recentTitles: readonly string[], reply: unknown): Checked<Storyboard> {
  const parsed = narrationReplySchema.safeParse(reply);
  if (!parsed.success) return {value: null, findings: [replyShapeFinding(parsed.error)]};
  const merged = withNarration(base, language, parsed.data.narration);
  if (merged.findings.length > 0) return {value: null, findings: merged.findings};

  const youtube = {...merged.storyboard.youtube, [language]: parsed.data.youtube};
  const candidate = {
    ...merged.storyboard,
    youtube: {en: youtube.en, ...(youtube.hi !== undefined ? {hi: youtube.hi} : {}), ...(youtube.te !== undefined ? {te: youtube.te} : {})},
  };
  const review = reviewStoryboard(candidate, {languages: [language], recentTitles});
  // The picture and the other languages were settled earlier; this writer can only answer for its own language.
  const own = new RegExp(`(^|\\.)(narration|youtube)\\.${language}(\\.|$)`);
  const findings = review.storyboard === null ? review.findings : review.findings.filter((finding) => own.test(finding.path));
  return {value: review.storyboard, findings};
}

function checkShortened(base: Storyboard, language: Language, allowedChars: number, reply: unknown): Checked<Storyboard> {
  const parsed = narrationReplySchema.safeParse(reply);
  if (!parsed.success) return {value: null, findings: [replyShapeFinding(parsed.error)]};
  const merged = withNarration(base, language, parsed.data.narration);
  if (merged.findings.length > 0) return {value: null, findings: merged.findings};

  const review = reviewStoryboard(merged.storyboard, {languages: [language]});
  // Only what is wrong with a scene's text. The validator's own length estimate is left out on
  // purpose: the measured take, not the estimate, is what says how long this narration may be.
  const sceneText = new RegExp(`^scenes\\[\\d+\\]\\.narration\\.${language}$`);
  const findings = review.storyboard === null ? review.findings : review.findings.filter((finding) => sceneText.test(finding.path));

  const total = merged.storyboard.scenes.reduce((sum, scene) => sum + spokenLength(scene.narration[language] ?? ''), 0);
  const name = LANGUAGE_INFO[language].name;
  if (total > allowedChars) {
    findings.push({
      severity: 'error',
      path: `narration.${language}`,
      message: `the ${name} narration is ${total} spoken characters in total; it may be at most ${allowedChars}. Cut another ${total - allowedChars} or more, spread over the scenes`,
    });
  } else if (total < allowedChars * SHORTEN_FLOOR) {
    findings.push({
      severity: 'improve',
      path: `narration.${language}`,
      message: `the ${name} narration was cut to ${total} spoken characters, well under the ${allowedChars} available, which leaves the video silent at the end. Put back detail until it is between ${Math.ceil(allowedChars * SHORTEN_FLOOR)} and ${allowedChars}`,
    });
  }
  return {value: review.storyboard, findings};
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** The validator has the last word on anything this module hands back. */
function finalCheck(storyboard: Storyboard, what: string, attempts: number): Storyboard {
  const result = validateStoryboard(storyboard);
  if (!result.ok) throw new StoryboardGenerationError(what, attempts, formatIssues(result.issues));
  return result.storyboard;
}

export async function generateStoryboard(input: {
  topic: Topic;
  languages: Language[];
  config: Config;
  /** YouTube titles of recent videos, so the new one does not repeat them. */
  recentTitles?: string[];
  /** Defaults to the client for `config.llm`. Tests pass a fake. */
  client?: LlmClient;
}): Promise<{storyboard: Storyboard; attempts: number; warnings: string[]}> {
  const {topic, config} = input;
  const recentTitles = input.recentTitles ?? [];
  const session = openSession(config, input.client);
  const others = LANGUAGES.filter((language) => language !== 'en' && input.languages.includes(language));

  const english = await converge<Storyboard>({
    session,
    request: englishRequest({topic, recentTitles}),
    what: `the storyboard for "${topic.id}"`,
    check: (reply) => {
      const review = reviewStoryboard(normaliseEnglishDraft(reply, topic), {languages: ['en'], recentTitles});
      return {value: review.storyboard, findings: review.findings};
    },
  });

  let storyboard = english.value;
  let attempts = english.attempts;
  const warnings = [...english.warnings];

  for (const language of others) {
    const added = await converge<Storyboard>({
      session,
      // Each language is written from the English alone, so no language is a translation of a translation.
      request: languageRequest({topic, storyboard: english.value, language}),
      format: LANGUAGE_PACK_FORMAT,
      what: `the ${LANGUAGE_INFO[language].name} narration for "${topic.id}"`,
      check: (reply) => checkLanguagePack(storyboard, language, recentTitles, reply),
    });
    storyboard = added.value;
    attempts += added.attempts;
    warnings.push(...added.warnings);
  }

  return {storyboard: finalCheck(storyboard, `the storyboard for "${topic.id}"`, attempts), attempts, warnings};
}

export async function shortenNarration(input: {
  storyboard: Storyboard;
  language: Language;
  /** How long the recorded narration runs. */
  actualSeconds: number;
  /** How long it may run. */
  targetSeconds: number;
  config: Config;
  client?: LlmClient;
}): Promise<Storyboard> {
  const {storyboard, language, actualSeconds, targetSeconds, config} = input;
  const name = LANGUAGE_INFO[language].name;
  if (!(targetSeconds > 0) || !(actualSeconds > targetSeconds)) {
    throw new RangeError(
      `shortenNarration was asked to bring ${actualSeconds}s down to ${targetSeconds}s. It only shortens: pass the measured length of the take and a smaller target, both in seconds.`,
    );
  }
  const missing = storyboard.scenes.filter((scene) => scene.narration[language] === undefined).map((scene) => scene.id);
  if (missing.length > 0) {
    throw new Error(
      `Storyboard "${storyboard.topicId}" has no ${name} narration for ${missing.map((id) => `"${id}"`).join(', ')}, so there is nothing to shorten. Generate the ${name} version first.`,
    );
  }

  const total = storyboard.scenes.reduce((sum, scene) => sum + spokenLength(scene.narration[language] ?? ''), 0);
  const allowedChars = Math.floor(total * (targetSeconds / actualSeconds));
  const what = `a shorter ${name} narration for "${storyboard.topicId}"`;

  const shortened = await converge<Storyboard>({
    session: openSession(config, input.client),
    request: shortenRequest({storyboard, language, actualSeconds, targetSeconds, allowedChars}),
    format: NARRATION_FORMAT,
    what,
    check: (reply) => checkShortened(storyboard, language, allowedChars, reply),
  });
  return finalCheck(shortened.value, what, shortened.attempts);
}
