/**
 * What an author needs to know about a storyboard before anything is rendered
 * or paid for: is it valid, will it fit where it is drawn, which of the
 * channel's languages does it still lack, and which timing a preview of it can
 * honestly use.
 *
 * Every place that shows a storyboard's state to its author (the validate
 * command, the MCP tools, the loader, the script writer) goes through here, so
 * they cannot disagree about whether a storyboard is finished. That includes
 * the stage it is laid out on: the channel's, unless a caller names another.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import type {SpokenBrand} from '../core/brand';
import {MAX_TEMPO, MAX_VOICE_S} from '../core/constants';
import type {FormatId, VideoFormatId} from '../core/format';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {parseNarration} from '../core/narration';
import {storyboardV2Schema, type AnyStoryboard, type Storyboard, type StoryboardOf} from '../core/storyboard';
import {endingFrom, endingPace, estimateSpeechSeconds, estimateTiming, formatOf, pacingAt, teachingPace, type PaceOf, type Pacing, type PacingOf, type TempoOf, type VoiceTiming} from '../core/timing';
import {formatIssues, storyboardLanguages, validateStoryboard, type ComesNextOf, type DayOf, type Issue, type PreviousNextOf, type VoicedOf} from '../core/validate';
import {endingTempoOf, paceOf, pacingOf, voiceTempoOf, withPersonaProblems} from '../tts/persona';
import {lintIssues, lintStoryboard} from '../video/lint';
import {TEMPLATES, type Tempo} from '../video/templates';
import {stageFor, tempoOf, type Rect} from '../video/theme';
import {castOf, loadConfig, spokenBrandOf} from './config';
import {PATHS, storyboardPath} from './paths';
import {photoIssues} from './photos';
import {handedOver, handedOverSpoken, isPublished, loadLedger, loadLessons, loadManualPosts} from './topics';

/**
 * How a storyboard is checked. `stage` is the stage its video draws diagrams on. Without it, the channel's
 * (`channelStage`), so that no caller can check on another stage than the one the channel draws on by forgetting
 * it. Only what is drawn otherwise, such as a template sample with captions, names one.
 *
 * `pace` is the pace of the voice that reads each language (src/core/timing.ts), which the length estimate and the
 * timing of the layout checks go by. Without it, the channel's (`channelPace`), for the same reason. It is the pace as
 * heard, at the voice's tempo; `voiceTempo` is that tempo (`TempoOf`), which the budget of a 3-minute Short and the
 * outro's window go by (src/core/validate.ts). The two describe one voice, so a caller names both, from the same
 * config, or neither, and then both are the channel's (`channelVoiceTempo`): `VoiceOptions` refuses either one alone,
 * which would hold a voice played faster to the budget of one played as recorded. `endingTempo`, the tempo of a
 * 3-minute Short's ending, goes with them: named with them, or the voice's tempo when they are named without it, and
 * the channel's (`channelEndingTempo`) when none is named.
 *
 * `voiced` says which narrations are voiced already, which the length estimate is not for (src/core/validate.ts).
 * Without it, those the records of their video count (`voicedNarrations`), so that no caller refuses a published
 * video's narration for a pace written after it was voiced. Making, previewing or uploading from a take of the
 * narration names it (`voicedAlready` in src/pipeline/produce.ts, `voicedWith`).
 *
 * `format` is the format the input is a storyboard of: the 59-second Short unless another is named
 * (src/core/validate.ts). The 3-minute Short is drawn on the same stage, so nothing else changes with it.
 *
 * `series` is what the narration of the channel's 3-minute Shorts says the same way in every video, which their
 * template is held to (src/core/validate.ts). Without it, the channel's (`channelSeries`) for a 3-minute Short, for the
 * same reason as the stage; a 59-second storyboard is never held to it.
 *
 * `previousNext` is the question the episode before each 3-minute Short left open, which the hook of a series asks
 * back. Without it, the series' as content/lessons.json and content/shorts3 have it (`channelPreviousNext`), for a
 * 3-minute Short.
 *
 * `comesNext` is what comes after each 3-minute Short in the plan of the series, which the outro of a series names: the
 * next video, or the next day's lesson by its title. Without it, the series' as content/lessons.json has it
 * (`channelComesNext`), for a 3-minute Short.
 *
 * `day` is which day of the series each 3-minute Short is in, which the day line right after its hook's question says.
 * Without it, the series' as content/lessons.json has it (`channelDay`), for a 3-minute Short.
 */
export type InspectOptions<F extends FormatId = 'short59'> = {
  stage?: Rect;
  voiced?: VoicedOf;
  format?: F;
  series?: SpokenBrand;
  previousNext?: PreviousNextOf;
  comesNext?: ComesNextOf;
  day?: DayOf;
  /**
   * The folder the photos of a 3-minute Short's scenes are read from (src/pipeline/photos.ts): the topic's under
   * public/photos/ unless a caller names another, such as a test with its fixtures.
   */
  photoDir?: string;
} & VoiceOptions;

/**
 * The voice a storyboard is checked for: its pace as heard and the tempo it is played at, named together or not at
 * all (`InspectOptions`). Neither: the channel's, from config/channel.json.
 */
export type VoiceOptions = {pace?: undefined; voiceTempo?: undefined; endingTempo?: undefined} | {pace: PaceOf; voiceTempo: TempoOf; endingTempo?: TempoOf};

/**
 * The stage the channel's videos of a format draw diagrams on, as config/channel.json has it now: shorter when the
 * channel burns captions in, or when it has a cast and the format draws it (`stageFor` in src/video/theme.ts, which
 * the renderer uses too). The format is the storyboard's own, so a 59-second Short is never checked on the stage the
 * cast leaves.
 */
export const channelStage = (format: VideoFormatId | undefined): Rect => {
  const config = loadConfig();
  return stageFor({burnCaptions: config.brand.burnCaptions, cast: castOf(config)}, format);
};

/**
 * The tempo the channel's look draws a storyboard's video at, as config/channel.json has it now: that of its
 * template for the storyboard's format (`tempoOf` in src/video/theme.ts, which the renderer uses too). The layout
 * checks play the scenes through at it.
 */
export const channelTempo = (storyboard: AnyStoryboard): Tempo => tempoOf(TEMPLATES[loadConfig().brand.template], formatOf(storyboard).id);

/**
 * The pace each language of a storyboard is read at, as config/channel.json has it now: that of the voice of the
 * narrator the storyboard names (`paceOf` in src/tts/persona.ts), as heard at its tempo, 1 for a voice without a
 * measured pace or a tempo.
 */
export const channelPace = (): PaceOf => paceOf(loadConfig());

/**
 * The tempo each language of a storyboard is played at, as config/channel.json has it now: that of the voice of the
 * narrator the storyboard names (`voiceTempoOf` in src/tts/persona.ts), 1 for a voice played as recorded.
 */
export const channelVoiceTempo = (): TempoOf => voiceTempoOf(loadConfig());

/**
 * The tempo the ending of each language of a 3-minute Short, its next scene and outro, is played at, as
 * config/channel.json has it now (`endingTempoOf` in src/tts/persona.ts): the voice's `endingTempo`, or its tempo.
 */
export const channelEndingTempo = (): TempoOf => endingTempoOf(loadConfig());

/**
 * How each language of a storyboard is heard, scene by scene, as config/channel.json has it now (`pacingOf` in
 * src/tts/persona.ts): the voice's pace as heard, and in a 3-minute Short's ending, at its ending's tempo.
 */
export const channelPacing = (): PacingOf => pacingOf(loadConfig());

/** The pacing of a voice named by its pace as heard, its tempo and its ending's tempo, the voice's tempo without one. */
const pacingFrom =
  (pace: PaceOf, voiceTempo: TempoOf, endingTempo: TempoOf | undefined): PacingOf =>
  (storyboard, language) => {
    const tempo = voiceTempo(storyboard, language);
    return pacingAt(pace(storyboard, language), tempo, endingTempo?.(storyboard, language) ?? tempo);
  };

/**
 * What the narration of the channel's 3-minute Shorts says the same way in every video, as config/channel.json has it
 * now (`brand.spokenName`, `brand.hookLine`, `brand.subscribeLine`, `brand.outroAsk`): a channel with any of them is a
 * series, whose storyboards open and end the same way (src/core/validate.ts).
 */
export const channelSeries = (): SpokenBrand => spokenBrandOf(loadConfig());

/**
 * The question the episode before each 3-minute Short left open, as the project has it now: the English narration,
 * cue markers left out, of the next scene of the topic before it in the lessons' topics laid end to end
 * (content/lessons.json), read from that topic's storyboard in content/shorts3. None for the first episode, a topic no
 * lesson lists, or an episode before whose storyboard is not there or not readable: its hook is then held to no episode
 * before, and the storyboard of that one is checked on its own.
 */
export function channelPreviousNext(): PreviousNextOf {
  return (storyboard) => {
    try {
      if (!fs.existsSync(PATHS.lessons)) return undefined;
      const topics = loadLessons().lessons.flatMap((lesson) => lesson.topics);
      const at = topics.indexOf(storyboard.topicId);
      if (at < 1) return undefined;
      const file = storyboardPath(topics[at - 1]!, 'short3');
      if (!fs.existsSync(file)) return undefined;
      const before = storyboardV2Schema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
      const next = before.success ? before.data.scenes.find((scene) => scene.role === 'next') : undefined;
      return next === undefined ? undefined : parseNarration(next.narration.en).text;
    } catch {
      return undefined;
    }
  };
}

/**
 * What comes after each 3-minute Short in the plan of the series, as content/lessons.json has it now: another video of
 * its day, or after the last video of a day, the next day's lesson by its title, which the outro names. None for a topic
 * no day lists, the last video of the last day, or a plan that is not there or not readable: its outro is then held to
 * the series' line alone.
 */
export function channelComesNext(): ComesNextOf {
  return (storyboard) => {
    try {
      if (!fs.existsSync(PATHS.lessons)) return undefined;
      const {lessons} = loadLessons();
      const day = lessons.findIndex((lesson) => lesson.topics.includes(storyboard.topicId));
      if (day < 0) return undefined;
      const {topics} = lessons[day]!;
      if (topics.indexOf(storyboard.topicId) < topics.length - 1) return {kind: 'video'};
      const next = lessons[day + 1];
      return next === undefined ? undefined : {kind: 'lesson', title: next.title};
    } catch {
      return undefined;
    }
  };
}

/**
 * Which day of the series each 3-minute Short is in, as content/lessons.json has it now: the place of the lesson that
 * lists its topic, counted from 1, which the day line of its hook says. None for a topic no lesson lists, or a plan that
 * is not there or not readable: no day line is asked of it.
 */
export function channelDay(): DayOf {
  return (storyboard) => {
    try {
      if (!fs.existsSync(PATHS.lessons)) return undefined;
      const at = loadLessons().lessons.findIndex((lesson) => lesson.topics.includes(storyboard.topicId));
      return at < 0 ? undefined : at + 1;
    } catch {
      return undefined;
    }
  };
}

/**
 * The narrations whose video is out, as the committed records have it now: uploaded through the API
 * (content/ledger.json) or handed over to be uploaded by hand (content/manual-posts.json). Each was voiced to make
 * that video, and is voiced again only if the video is made again.
 *
 * A record counts for the storyboard of its own format only. The 59-second ones are by topic: the ledger and a post
 * without a format. A 3-minute Short counts as out when a post of its format, topic and language records the words
 * its take was recorded from (`spokenSha256`) and the storyboard says those words now (`spokenFingerprint`): a narration
 * changed since is a new one, held to every check like any narration still to be voiced, while a cue marker moved
 * since re-times a step and is still the same take.
 */
export function publishedNarrations(): VoicedOf {
  const ledger = loadLedger();
  const posts = loadManualPosts();
  return (storyboard, language) => {
    if (storyboard.schemaVersion === 1) return isPublished(ledger, storyboard.topicId, language) || handedOver(posts, storyboard.topicId, language) !== undefined;
    const spoken = spokenFingerprint(storyboard, language);
    return spoken !== null && handedOverSpoken(posts, storyboard.topicId, language, spoken) !== undefined;
  };
}

/**
 * The narrations voiced as they stand, as far as those records can tell: the published ones (`published`) that fit
 * at their language's own rate. The records of a 59-second video keep no copy of the text, so a narration edited
 * after its video went out looks published too. What a voiced narration may be forgiven is an overrun the pace of its
 * voice makes, a pace measured after it was voiced; one too long even at its language's own rate was not made so by
 * any pace, is most likely such an edit, and is held to the estimate like any narration still to be voiced. A 3-minute
 * Short is not held to that 59-second length: its post records the words its take was made from, which is proof enough.
 */
export function voicedNarrations(published: VoicedOf = publishedNarrations()): VoicedOf {
  return (storyboard, language) => published(storyboard, language) && (storyboard.schemaVersion === 2 || estimateSpeechSeconds(storyboard, language) <= MAX_VOICE_S * MAX_TEMPO);
}

/**
 * The narrations the records count as voiced (`voicedNarrations`) and, besides them, the one in `language`, which the
 * caller uploads the video of: that video was made from it as it stands.
 */
export function voicedWith(language: Language): VoicedOf {
  const voiced = voicedNarrations();
  return (storyboard, other) => other === language || voiced(storyboard, other);
}

/** What inspecting a storyboard found. `S` is the storyboard of the format it was inspected as: the 59-second one unless another is asked for. */
export type Inspection<S extends AnyStoryboard = Storyboard> = {
  /** The validator's findings followed by the layout's, errors and warnings alike. */
  issues: Issue[];
  /** Languages the channel publishes in that this storyboard has no narration for. */
  missingLanguages: Language[];
  /** The daily job makes every configured language, so it needs a storyboard with no errors and nothing missing. */
  readyForDaily: boolean;
} & (
  | {
      /** No errors: the storyboard can be saved, previewed and produced in the languages it has. */
      ok: true;
      storyboard: S;
    }
  | {ok: false; storyboard: null}
);

/**
 * Check a candidate storyboard the way its author needs it checked.
 *
 * A storyboard without one of the configured languages is still valid: an
 * author writes the English first and looks at the picture before translating.
 * It is reported, not refused, and it is not ready for the daily job.
 */
export function inspectStoryboard<F extends FormatId = 'short59'>(input: unknown, languages: readonly Language[], options: InspectOptions<F> = {}): Inspection<StoryboardOf<F>> {
  // One voice: the pace and the tempo a caller names together, with its ending's tempo or not, or the channel's all three.
  const named = options.pace !== undefined;
  const pace = options.pace ?? channelPace();
  const voiceTempo = options.voiceTempo ?? channelVoiceTempo();
  const endingTempo = named ? options.endingTempo : channelEndingTempo();
  // Only a 3-minute Short is held to the series: the check of a 59-second storyboard reads nothing more for it.
  const series = options.series ?? (options.format === 'short3' ? channelSeries() : undefined);
  const previousNext = options.previousNext ?? (options.format === 'short3' ? channelPreviousNext() : undefined);
  const comesNext = options.comesNext ?? (options.format === 'short3' ? channelComesNext() : undefined);
  const day = options.day ?? (options.format === 'short3' ? channelDay() : undefined);
  const validated = validateStoryboard(input, {pace, voiceTempo, endingTempo, voiced: options.voiced ?? voicedNarrations(), format: options.format, series, previousNext, comesNext, day});
  if (!validated.ok) return {ok: false, storyboard: null, issues: validated.issues, missingLanguages: [], readyForDaily: false};

  // The layout is measured from boxes and arrows the validator has just confirmed exist.
  const issues = [
    ...validated.issues,
    ...lintStoryboard(validated.storyboard, {stage: options.stage ?? channelStage(formatOf(validated.storyboard).id), pace: pacingFrom(pace, voiceTempo, endingTempo), tempo: channelTempo(validated.storyboard)}),
    // The photos behind its scenes, if it has any: each there, whole, and large enough for the frame.
    ...photoIssues(validated.storyboard, options.photoDir),
  ];
  const present = storyboardLanguages(validated.storyboard);
  const missingLanguages = languages.filter((language) => !present.includes(language));
  if (issues.some((issue) => issue.level === 'error')) return {ok: false, storyboard: null, issues, missingLanguages, readyForDaily: false};
  return {ok: true, storyboard: validated.storyboard, issues, missingLanguages, readyForDaily: missingLanguages.length === 0};
}

/**
 * What the layout checks find with the timing of a recorded take and did not
 * find with the timing estimated for that language, said as such. An author is
 * shown the estimate's findings before a voice exists; the take moves every cue
 * a little, and a badge that was clear of a passing label by a few frames may no
 * longer be.
 *
 * A finding is known when the estimate made it too: the same fact at the same
 * place, whatever explains it and whatever its advice. Both can depend on when
 * things happen (what draws a box larger while a badge is on it, and so how long
 * the badge may be), so the take may tell them differently. A new explanation
 * asks nothing new of the author and is not reported; new advice is, alone.
 */
export function takeOnlyIssues(storyboard: AnyStoryboard, timing: VoiceTiming, options: {stage?: Rect; pace?: PacingOf} = {}): Issue[] {
  const voice = `the recorded ${LANGUAGE_INFO[timing.language].name} voice`;
  const stage = options.stage ?? channelStage(formatOf(storyboard).id);
  const pace = options.pace ?? channelPacing();
  // The estimate the author was shown: at the pace of the voice that reads the language.
  const tempo = channelTempo(storyboard);
  const estimated = lintIssues(storyboard, {timing: estimateTiming(storyboard, timing.language, pace(storyboard, timing.language)), stage, tempo});
  return lintIssues(storyboard, {timing, stage, tempo}).flatMap(({level, path, message, fact, advice}): Issue[] => {
    const known = estimated.filter((issue) => issue.path === path && issue.fact === fact);
    if (known.length === 0) return [{level, path, message: `only with ${voice}, ${message}`}];
    if (known.some((issue) => issue.advice === advice)) return [];
    return [{level, path, message: `${fact}, as the estimate found too. With ${voice}, ${advice.charAt(0).toLowerCase()}${advice.slice(1)}`}];
  });
}

const languageNames = (languages: readonly Language[]): string => languages.map((language) => LANGUAGE_INFO[language].name).join(', ');

/** One sentence that says which languages are missing and what that blocks, or null when none are. */
export function missingLanguagesNote(missing: readonly Language[]): string | null {
  if (missing.length === 0) return null;
  return (
    `Not ready for the daily job: there is no ${languageNames(missing)} narration (${missing.join(', ')}). ` +
    `Add narration.${missing.join(' and narration.')} to every scene and a youtube block for each; until then only the languages it has can be produced.`
  );
}

/** The inspection as text: every issue, then the missing languages. "No issues." when there is nothing to say. */
export function formatInspection(inspection: Inspection): string {
  const lines = [inspection.issues.length > 0 ? formatIssues(inspection.issues) : null, missingLanguagesNote(inspection.missingLanguages)];
  return lines.filter((line) => line !== null).join('\n') || 'No issues.';
}

export type StoryboardStatus = {
  hasStoryboard: boolean;
  /** Null when there is no storyboard file. */
  valid: boolean | null;
  missingLanguages: Language[];
  readyForDaily: boolean;
};

/**
 * The state of a topic's storyboard file, for listings (`yts topics`, the MCP tools list_topics and next_topic).
 * Never throws: a file that cannot be read counts as invalid.
 *
 * It is the state `validate` reports: the narrators the storyboard names are checked against config/channel.json
 * and the published videos as they are now (`withPersonaProblems`), so a storyboard whose narrator the config cannot
 * voice is not called ready here while validate refuses it.
 */
export function storyboardStatus(topicId: string, languages: readonly Language[], options: InspectOptions = {}): StoryboardStatus {
  const file = storyboardPath(topicId);
  if (!fs.existsSync(file)) return {hasStoryboard: false, valid: null, missingLanguages: [], readyForDaily: false};
  try {
    const inspection = withPersonaProblems(inspectStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')), languages, options), loadConfig(), publishedNarrations());
    return {hasStoryboard: true, valid: inspection.ok, missingLanguages: inspection.missingLanguages, readyForDaily: inspection.readyForDaily};
  } catch {
    return {hasStoryboard: true, valid: false, missingLanguages: [], readyForDaily: false};
  }
}

// ---------------------------------------------------------------------------
// Which timing a preview uses
// ---------------------------------------------------------------------------

const sha256 = (data: string | Buffer): string => crypto.createHash('sha256').update(data).digest('hex');

/**
 * Identifies the narration a voice take was recorded from: the raw text of
 * every scene in one language, cue markers included, because moving a marker
 * changes when a step fires even if no spoken word changes.
 */
export const narrationFingerprint = (storyboard: Pick<AnyStoryboard, 'scenes'>, language: Language): string =>
  sha256(JSON.stringify(storyboard.scenes.map((scene) => scene.narration[language] ?? null)));

/**
 * Identifies the narration a take says, as it is spoken: the words of every scene in one language, cue markers left
 * out (`sha256(JSON.stringify(scenes.map((scene) => parseNarration(scene.narration[language]).text)))`). Moving a
 * marker re-times a step without a new take and keeps it; changing a word, or moving one across scenes, does not.
 * A 3-minute Short handed over records it (`spokenSha256` in content/manual-posts.json, from the run's report.json).
 * Null when a scene has no narration in the language: no take says it.
 */
export function spokenFingerprint(storyboard: Pick<AnyStoryboard, 'scenes'>, language: Language): string | null {
  const spoken = storyboard.scenes.map((scene) => scene.narration[language]);
  if (spoken.some((raw) => raw === undefined)) return null;
  return sha256(JSON.stringify(spoken.map((raw) => parseNarration(raw!).text)));
}

/** What a narrated run saves as timing.json. */
export type SavedTiming = {
  timing: VoiceTiming;
  /** `narrationFingerprint` of the narration the timing was measured from. */
  narrationSha256?: string;
  /** `narrationTakeKey` (src/tts/narrate.ts) of the take it was measured from: the narration, its narrator's voice and settings. */
  takeKey?: string;
  /**
   * The tempo that take was played at, its voice's (src/tts/played.ts), which every time of the timing is at. Left out
   * for a take played as recorded, as in the timings saved before voices had a tempo. Named apart from the timeline's
   * own fit, `narration.tempo` beside it.
   */
  voiceTempo?: number;
  /**
   * The tempo that take's ending, a 3-minute Short's next scene and outro, was played at, when it was another than
   * `voiceTempo` (src/tts/played.ts): every time of the timing from the cut before the ending is at it. Left out when the
   * whole take was played at one tempo.
   */
  endingTempo?: number;
};

export type PreviewTiming = {
  timing: VoiceTiming;
  /** Why this timing was chosen, as a sentence to show next to the preview. */
  reason: string;
};

/** How the narration of a language would be voiced now, which decides whether a saved timing still holds. */
export type VoiceNow = {
  /**
   * The take the narration would be recorded as now (`narrationTakeKey` in src/tts/narrate.ts: the script, the
   * voice, the model and every setting), or null when the config cannot voice its narrator.
   */
  takeKey: string | null;
  /**
   * The pace of that narrator's voice as heard (`narrationPace` in src/tts/persona.ts), which an estimate goes by, or
   * its pacing (`narrationPacing`), the pace of a 3-minute Short's ending with it when that is played at a tempo of its own.
   */
  pace: Pacing;
  /**
   * The tempo that voice is played at now (`narrationTempo` in src/tts/persona.ts). The take does not change with it, but
   * every time of its timing does. Without it, 1.
   */
  voiceTempo?: number;
  /**
   * The tempo the ending of a 3-minute Short is played at now when it is another than `voiceTempo` (`narrationEndingTempo`
   * in src/tts/persona.ts, for a storyboard that has an ending). Without it, the voice's tempo.
   */
  endingTempo?: number;
};

/**
 * The timing a preview of the storyboard on disk should be drawn with.
 *
 * A saved timing is only right for the take it was measured from. Used for
 * anything else it shows steps at moments the next voice-over will not have,
 * or fails on a cue the old narration never had. So it is reused only when it
 * comes from a real take of exactly this narration, recorded as the take the
 * narration would be recorded as now (`voice`): a narration voiced again by
 * another narrator, voice, model or setting is spoken at another pace. In every
 * other case the timing is estimated from the text, and the reason says so.
 */
export function previewTiming(storyboard: AnyStoryboard, language: Language, timingFile: string, voice: VoiceNow): PreviewTiming {
  // Only a 3-minute Short has an ending, which may be heard at a pace, and played at a tempo, of its own.
  const hasEnding = endingFrom(storyboard) !== null;
  const pace = teachingPace(voice.pace);
  const ending = hasEnding ? endingPace(voice.pace) : pace;
  const paced = pace === 1 && ending === 1 ? '' : ` at the pace of its voice (${pace}${ending === pace ? '' : `, ${ending} in its ending`})`;
  const estimate = (why: string): PreviewTiming => ({timing: estimateTiming(storyboard, language, voice.pace), reason: `Estimated from the length of the text${paced}: ${why}.`});
  if (!fs.existsSync(timingFile)) return estimate(`the ${LANGUAGE_INFO[language].name} narration has not been voiced yet`);

  let saved: SavedTiming;
  try {
    saved = JSON.parse(fs.readFileSync(timingFile, 'utf8')) as SavedTiming;
  } catch {
    return estimate('the saved timing could not be read');
  }
  if (saved.timing?.source !== 'tts' || saved.timing.language !== language) return estimate('the saved timing was not measured from a voice take');
  if (saved.narrationSha256 === undefined) return estimate('the saved timing does not record which narration it was measured from');
  if (saved.narrationSha256 !== narrationFingerprint(storyboard, language) || saved.timing.scenes.length !== storyboard.scenes.length) {
    return estimate('the narration changed after the voice take was recorded, so that take no longer says when things happen');
  }
  if (voice.takeKey === null) return estimate(`config/channel.json cannot voice the narrator the storyboard names for ${LANGUAGE_INFO[language].name} now`);
  if (saved.takeKey === undefined) {
    return estimate('the saved timing does not record which voice spoke it (produce it again with --cached, which is free, to preview with its timing)');
  }
  if (saved.takeKey !== voice.takeKey) {
    return estimate("the narrator, its voice, the model or the voice settings changed after the voice take was recorded, so the next voice-over will not keep that take's timing");
  }
  const [then, now] = [saved.voiceTempo ?? 1, voice.voiceTempo ?? 1];
  if (then !== now) {
    return estimate(`the saved timing is of the take played at a tempo of ${then}, and its voice is played at ${now} now (produce it again with --cached, which is free, to preview with its timing)`);
  }
  const [endedThen, endedNow] = [saved.endingTempo ?? then, voice.endingTempo ?? now];
  if (hasEnding && endedThen !== endedNow) {
    return estimate(`the saved timing is of the take with its ending played at a tempo of ${endedThen}, and its ending is played at ${endedNow} now (produce it again with --cached, which is free, to preview with its timing)`);
  }
  return {timing: saved.timing, reason: 'Measured from the recorded voice take of this narration.'};
}
