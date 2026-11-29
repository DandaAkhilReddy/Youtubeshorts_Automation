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
 *
 * Who narrates: before the first request, each language to be written is given
 * its narrator (src/tts/persona.ts), from the channel's rotation for the day the
 * caller says the video is published, unless the caller or the storyboard
 * already names one. Each narration is written in its narrator's tone, and the
 * narrator is recorded in the storyboard's `persona` field by this module, never
 * by the model, so the voice-over later uses the voice the words were written for.
 */
import {BetaFallbackState} from '@anthropic-ai/sdk';
import {z} from 'zod';
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../core/languages';
import type {Storyboard} from '../core/storyboard';
import {formatIssues} from '../core/validate';
import type {Config} from '../pipeline/config';
import {inspectStoryboard} from '../pipeline/inspect';
import {episodeNumber, loadCurriculum, type Topic} from '../pipeline/topics';
import {
  DEFAULT_PERSONA,
  PersonaError,
  castPersonas,
  narratorFor,
  publishDayOf,
  storyboardNarrator,
  weekdayOf,
  withPersonas,
  type Narrator,
  type PublishDay,
} from '../tts/persona';
import {spokenLength} from './budget';
import {createLlmClient, maxOutputTokens, refusalFallbackParams, type LlmClient, type LlmRequest} from './client';
import {LlmRefusalError, LlmRequestError, StoryboardGenerationError, describeApiError} from './errors';
import {englishRequest, languageRequest, repairNote, shortenRequest, systemPrompt} from './prompts';
import {formatFindings, reviewStoryboard, type Finding, type Review} from './review';

/** How many times a reply that cannot be used is sent back with the validator's report. */
export const MAX_REPAIR_ROUNDS = 3;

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
type Session = {client: LlmClient; config: Config; fallbackState: BetaFallbackState; maxTokens: number};

const openSession = (config: Config, client: LlmClient | undefined): Session => ({
  // Read first, so a bad setting is reported before a client is built or a request is paid for.
  maxTokens: maxOutputTokens(),
  client: client ?? createLlmClient(config.llm),
  config,
  fallbackState: new BetaFallbackState(),
});

async function ask(input: {session: Session; request: string; format?: OutputFormat; what: string}): Promise<Reply> {
  const {client, config, fallbackState, maxTokens} = input.session;
  const body: LlmRequest = {
    model: config.llm.model,
    max_tokens: maxTokens,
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
    const details = message.stop_details;
    throw new LlmRefusalError(input.what, details?.category ?? null, details?.explanation ?? null, details?.recommended_model ?? null);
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
  let truncated = false;

  for (let round = 0; round <= MAX_REPAIR_ROUNDS; round++) {
    const attempts = round + 1;
    let reply: Reply;
    try {
      reply = await ask({session: input.session, request: input.request + note, format: input.format, what: input.what});
    } catch (error) {
      // Polishing is optional. An overload or a declined request there must not cost a storyboard that was already usable.
      if (best === null || !(error instanceof LlmRequestError || error instanceof LlmRefusalError)) throw error;
      return {
        value: best.value,
        attempts,
        warnings: [...best.improvements.map((finding) => formatFindings([finding])), `the request to improve ${input.what} failed, so the earlier version was kept: ${firstSentence(error.message)}`],
      };
    }
    truncated = reply.truncated;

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

  // The report above is written for the model. This line is for whoever reads the failed run.
  const limitNote = truncated
    ? `\nThe last reply hit the limit of ${input.session.maxTokens} output tokens, which the model's thinking shares with the reply. ` +
      'Lower llm.effort in config/channel.json so it thinks less; if YTS_LLM_MAX_TOKENS is set, raise or remove it.'
    : '';
  throw new StoryboardGenerationError(input.what, MAX_REPAIR_ROUNDS + 1, lastReport + limitNote);
}

const firstSentence = (text: string): string => /^[^\n]*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text.split('\n')[0]!;

// ---------------------------------------------------------------------------
// Checks for each kind of reply
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The English draft with the fields the writer has no say in set from the topic
 * and the narrator, and anything written for another language dropped: those
 * come from their own request.
 */
function normaliseEnglishDraft(reply: unknown, topic: Topic, narrator: Narrator): unknown {
  if (!isRecord(reply)) return reply;
  const scenes = Array.isArray(reply.scenes)
    ? reply.scenes.map((scene: unknown) => {
        if (!isRecord(scene) || !isRecord(scene.narration)) return scene;
        return {...scene, narration: {en: scene.narration.en}};
      })
    : reply.scenes;
  const youtube = isRecord(reply.youtube) ? {en: reply.youtube.en} : reply.youtube;
  // Keys are listed in the order a storyboard file is read in. Anything else the model added is dropped, so it cannot fail the strict schema.
  return {
    schemaVersion: 1,
    topicId: topic.id,
    title: topic.title,
    kicker: topic.kicker,
    ...(reply.hook !== undefined && reply.hook !== null ? {hook: reply.hook} : {}),
    // Whatever the model wrote here, the narrator it was asked to write for is the one recorded.
    ...(narrator.persona !== DEFAULT_PERSONA ? {persona: {en: narrator.persona}} : {}),
    scenes,
    youtube,
  };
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

function checkLanguagePack(base: Storyboard, language: Language, narrator: Narrator, recentTitles: readonly string[], reply: unknown): Checked<Storyboard> {
  const parsed = narrationReplySchema.safeParse(reply);
  if (!parsed.success) return {value: null, findings: [replyShapeFinding(parsed.error)]};
  const merged = withNarration(base, language, parsed.data.narration);
  if (merged.findings.length > 0) return {value: null, findings: merged.findings};

  // The narration is recorded with the narrator it was written for.
  const narrated = withPersonas(merged.storyboard, {[language]: narrator.persona});
  const youtube = {...narrated.youtube, [language]: parsed.data.youtube};
  const candidate = {
    ...narrated,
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

  const review = reviewStoryboard(merged.storyboard, {languages: [language], picture: false});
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

/**
 * A review's findings plus whatever the author's inspection adds to them: the
 * layout checks, which need the real size of what is drawn. The writer of the
 * picture gets them in the same report as everything else, so a box that does
 * not fit is sent back like any other mistake.
 */
function withInspection(review: Review, languages: readonly Language[]): Finding[] {
  if (review.storyboard === null) return review.findings;
  const reported = new Set(review.findings.map((finding) => `${finding.path}\n${finding.message}`));
  const added: Finding[] = inspectStoryboard(review.storyboard, languages)
    .issues.filter((issue) => !reported.has(`${issue.path}\n${issue.message}`))
    .map((issue) => ({severity: issue.level === 'error' ? 'error' : 'improve', path: issue.path, message: issue.message}));
  return [...review.findings, ...added];
}

/** The same inspection an author's storyboard goes through has the last word on anything this module hands back. */
function finalCheck(storyboard: Storyboard, what: string, attempts: number): Storyboard {
  const result = inspectStoryboard(storyboard, []);
  if (!result.ok) throw new StoryboardGenerationError(what, attempts, formatIssues(result.issues));
  return result.storyboard;
}

/**
 * The storyboard with only its English words: what every other language is
 * written from. Who narrates the English is left out; each request names its
 * own narrator, and says so when the English was written in another tone.
 */
function englishOnly(storyboard: Storyboard): Storyboard {
  const {persona: _persona, ...rest} = storyboard;
  return {
    ...rest,
    scenes: storyboard.scenes.map((scene) => ({...scene, narration: {en: scene.narration.en}})),
    youtube: {en: storyboard.youtube.en},
  };
}

/** Who the English of a storyboard was written for, or null when the config no longer knows that persona. */
function englishNarratorOf(config: Config, storyboard: Storyboard): Narrator | null {
  try {
    return storyboardNarrator(config, storyboard, 'en');
  } catch (error) {
    if (error instanceof PersonaError) return null;
    throw error;
  }
}

/** Have each language written for its narrator and merged into `base`, one request per language. */
async function writeLanguages(input: {
  session: Session;
  topic: Topic;
  base: Storyboard;
  languages: readonly Language[];
  narrators: Partial<Record<Language, Narrator>>;
  recentTitles: readonly string[];
}): Promise<{storyboard: Storyboard; attempts: number; warnings: string[]}> {
  const {session, topic, recentTitles} = input;
  const english = englishOnly(input.base);
  const englishNarrator = englishNarratorOf(session.config, input.base);
  let storyboard = input.base;
  let attempts = 0;
  const warnings: string[] = [];
  for (const language of input.languages) {
    const narrator = input.narrators[language];
    if (narrator === undefined) throw new Error(`No narrator was cast for ${LANGUAGE_INFO[language].name}; this is a bug in the script writer.`);
    const added = await converge<Storyboard>({
      session,
      // Each language is written from the English alone, so no language is a translation of a translation.
      request: languageRequest({topic, storyboard: english, language, narrator, englishNarrator}),
      format: LANGUAGE_PACK_FORMAT,
      what: `the ${LANGUAGE_INFO[language].name} narration for "${topic.id}"`,
      check: (reply) => checkLanguagePack(storyboard, language, narrator, recentTitles, reply),
    });
    storyboard = added.value;
    attempts += added.attempts;
    warnings.push(...added.warnings);
  }
  return {storyboard, attempts, warnings};
}

// ---------------------------------------------------------------------------
// Who narrates
// ---------------------------------------------------------------------------

/** How the narrators of a run are chosen: by the channel's rotation, for the day the videos are published, unless a caller names them. */
export type CastOptions = {
  /** Narrate these languages with these personas ("default" for the default narrator), whatever the rotation says. */
  personas?: Partial<Record<Language, string>>;
  /**
   * The day the videos are published, written YYYY-MM-DD, which a weekday
   * rotation goes by: one day for every language, or each language's own day.
   * There is no default: only the caller knows it, and a script written on
   * Friday for Sunday's video is cast for Sunday. The daily run passes today,
   * on the channels' clock (`todayFor` in src/tts/persona.ts); the weekly run
   * passes the day of each language's own video, since it plans each channel
   * on its own.
   */
  day: PublishDay;
  /** The topic's position in the series, which a cycle rotation goes by. Defaults to its place in content/curriculum.json. */
  episode?: number | null;
};

/** The topic's position in content/curriculum.json, or null when the file or the topic is not there. */
function episodeInCurriculum(topicId: string): number | null {
  try {
    return episodeNumber(loadCurriculum(), topicId);
  } catch {
    return null;
  }
}

/**
 * The narrator of each language about to be written: the persona the caller
 * names, else the one the storyboard already names for it, else the rotation's
 * pick. Every one is checked against the config here, before any request, so
 * a persona the config cannot voice costs nothing.
 */
function castNarrators(
  config: Config,
  topic: Topic,
  options: CastOptions,
  languages: readonly Language[],
  recorded: Storyboard['persona'],
): Partial<Record<Language, Narrator>> {
  // A day that is not a calendar day is the caller's mistake, refused whoever narrates.
  for (const language of languages) weekdayOf(publishDayOf(options.day, language));
  const open = languages.filter((language) => options.personas?.[language] === undefined && recorded?.[language] === undefined);
  const rotation = config.voice.rotation;
  const picked: Partial<Record<Language, string>> =
    open.length === 0
      ? {}
      : castPersonas(
          config,
          {
            topicId: topic.id,
            day: options.day,
            episode: options.episode !== undefined ? options.episode : rotation?.by === 'cycle' ? episodeInCurriculum(topic.id) : null,
          },
          open,
        );
  const narrators: Partial<Record<Language, Narrator>> = {};
  for (const language of languages) {
    const id = options.personas?.[language] ?? recorded?.[language] ?? picked[language] ?? DEFAULT_PERSONA;
    try {
      narrators[language] = narratorFor(config, id, language);
    } catch (error) {
      if (!(error instanceof PersonaError)) throw error;
      throw new PersonaError(`Cannot write the ${LANGUAGE_INFO[language].name} narration of "${topic.id}": ${error.message} Nothing was requested.`);
    }
  }
  return narrators;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function generateStoryboard(
  input: {
    topic: Topic;
    languages: Language[];
    config: Config;
    /** YouTube titles of recent videos, so the new one does not repeat them. */
    recentTitles?: string[];
    /** Defaults to the client for `config.llm`. Tests pass a fake. */
    client?: LlmClient;
  } & CastOptions,
): Promise<{storyboard: Storyboard; attempts: number; warnings: string[]}> {
  const {topic, config} = input;
  const recentTitles = input.recentTitles ?? [];
  const others = LANGUAGES.filter((language) => language !== 'en' && input.languages.includes(language));
  const narrators = castNarrators(config, topic, input, ['en', ...others], undefined);
  const englishNarrator = narrators.en!;
  const session = openSession(config, input.client);

  const english = await converge<Storyboard>({
    session,
    request: englishRequest({topic, recentTitles, narrator: englishNarrator}),
    what: `the storyboard for "${topic.id}"`,
    check: (reply) => {
      const review = reviewStoryboard(normaliseEnglishDraft(reply, topic, englishNarrator), {languages: ['en'], recentTitles});
      return {value: review.storyboard, findings: withInspection(review, ['en'])};
    },
  });

  const added = await writeLanguages({session, topic, base: english.value, languages: others, narrators, recentTitles});
  const attempts = english.attempts + added.attempts;
  return {storyboard: finalCheck(added.storyboard, `the storyboard for "${topic.id}"`, attempts), attempts, warnings: [...english.warnings, ...added.warnings]};
}

/**
 * Add the languages an existing storyboard does not have yet. The picture and
 * the languages already written are left exactly as they are. A language the
 * storyboard already names a persona for is written for that persona.
 */
export async function addNarrationLanguages(
  input: {
    topic: Topic;
    storyboard: Storyboard;
    languages: Language[];
    config: Config;
    recentTitles?: string[];
    client?: LlmClient;
  } & CastOptions,
): Promise<{storyboard: Storyboard; attempts: number; warnings: string[]}> {
  const {topic, storyboard, config} = input;
  const missing = LANGUAGES.filter((language) => language !== 'en' && input.languages.includes(language) && storyboard.scenes.some((scene) => scene.narration[language] === undefined));
  if (missing.length === 0) return {storyboard, attempts: 0, warnings: []};
  const narrators = castNarrators(config, topic, input, missing, storyboard.persona);
  const added = await writeLanguages({session: openSession(config, input.client), topic, base: storyboard, languages: missing, narrators, recentTitles: input.recentTitles ?? []});
  return {...added, storyboard: finalCheck(added.storyboard, `the storyboard for "${topic.id}"`, added.attempts)};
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

  // The shorter version is for the same narrator, and a persona the config no longer has stops here, before a request.
  const narrator = storyboardNarrator(config, storyboard, language);
  const total = storyboard.scenes.reduce((sum, scene) => sum + spokenLength(scene.narration[language] ?? ''), 0);
  const allowedChars = Math.floor(total * (targetSeconds / actualSeconds));
  const what = `a shorter ${name} narration for "${storyboard.topicId}"`;

  const shortened = await converge<Storyboard>({
    session: openSession(config, input.client),
    request: shortenRequest({storyboard, language, actualSeconds, targetSeconds, allowedChars, narrator}),
    format: NARRATION_FORMAT,
    what,
    check: (reply) => checkShortened(storyboard, language, allowedChars, reply),
  });
  return finalCheck(shortened.value, what, shortened.attempts);
}
