/**
 * What a generated storyboard is checked against before it is accepted.
 *
 * `validateStoryboard` decides whether a storyboard can be rendered at all. The
 * checks added here are the guide's rules that a renderable storyboard can still
 * break: the diagram sits still, a language's cues come in another order, the
 * Hindi is written in Latin letters, a description is over YouTube's byte limit.
 */
import {DEFAULT_BRAND} from '../core/brand';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {parseNarration} from '../core/narration';
import {storyboardSchema, type Storyboard} from '../core/storyboard';
import {estimateTiming} from '../core/timing';
import {resolveStoryboard, sceneStartSeconds, type ResolvedScene} from '../core/resolve';
import {checkStoryboard, sceneCueRefs, storyboardLanguages, validateStoryboard} from '../core/validate';
import {changesAtStart, playedWhenCarried, samePicture} from '../video/scenes/carry';
import {STAGE} from '../video/theme';
import {
  DESCRIPTION_MAX_BYTES,
  HASHTAG_COUNT,
  HOOK_MAX_WORDS,
  HOOK_MOTION_BY_S,
  HOOK_ON_SCREEN_S,
  MAX_NOTES_PER_SCENE,
  MAX_QUIET_S,
  NOTE_ON_SCREEN_S,
  READABLE_TITLE_CHARS,
} from './guide';
import {forbiddenWords} from './tone';

export type Finding = {
  /**
   * "error": the storyboard cannot be used until this is fixed.
   * "improve": usable, but worth one more round with the writer.
   */
  severity: 'error' | 'improve';
  path: string;
  message: string;
};

export const formatFindings = (findings: Finding[]): string =>
  findings.map((finding) => `${finding.severity === 'error' ? 'ERROR' : 'IMPROVE'} ${finding.path}: ${finding.message}`).join('\n');

/** The script a language's sentences must be written in. English is not checked. */
const NATIVE_SCRIPT: Partial<Record<Language, {name: string; letter: RegExp}>> = {
  hi: {name: 'Devanagari', letter: /\p{Script=Devanagari}/u},
  te: {name: 'Telugu', letter: /\p{Script=Telugu}/u},
};
/** Code-mixed speech is roughly half English terms; well under that means the sentences themselves are in Latin letters. */
const MIN_NATIVE_SHARE = 0.25;

/** Characters a voice model reads out unpredictably or skips. Sentence punctuation, quotes and hyphens are fine. */
const UNSPEAKABLE = /[%&=+*#@~^|\\/<>()[\]\u2190-\u21ff]|\p{Extended_Pictographic}/gu;

/** What the writer is told about words no tone allows (src/llm/tone.ts). */
const forbiddenMessage = (words: readonly string[]): string =>
  `remove ${words.map((word) => `"${word}"`).join(', ')}: no tone allows profanity or calling anyone a name. A roast aims at the decision, never at the person`;

function nativeShare(text: string, script: RegExp): number {
  let native = 0;
  let latin = 0;
  for (const ch of text) {
    if (script.test(ch)) native++;
    else if (/\p{Script=Latin}/u.test(ch)) latin++;
  }
  return native + latin === 0 ? 0 : native / (native + latin);
}

function narrationFindings(storyboard: Storyboard, language: Language, add: (finding: Finding) => void): void {
  const name = LANGUAGE_INFO[language].name;
  const script = NATIVE_SCRIPT[language];
  storyboard.scenes.forEach((scene, index) => {
    const raw = scene.narration[language];
    if (raw === undefined) return; // the validator reports a missing narration
    const path = `scenes[${index}].narration.${language}`;
    const parsed = parseNarration(raw);

    const digits = parsed.text.match(/\p{Nd}+/gu);
    if (digits) {
      add({
        severity: 'improve',
        path,
        message: `write numbers as words, not digits (found ${[...new Set(digits)].map((d) => `"${d}"`).join(', ')}); the voice reads digits unpredictably`,
      });
    }

    const symbols = parsed.text.match(UNSPEAKABLE);
    if (symbols) {
      add({
        severity: 'improve',
        path,
        message: `take the symbols out of the narration (found ${[...new Set(symbols)].map((symbol) => `"${symbol}"`).join(', ')}) and say them as words: "percent", "and", "or", "equals"`,
      });
    }

    const forbidden = forbiddenWords(parsed.text);
    if (forbidden.length > 0) {
      add({severity: 'error', path, message: forbiddenMessage(forbidden)});
    }

    if (script && nativeShare(parsed.text, script.letter) < MIN_NATIVE_SHARE) {
      add({
        severity: 'error',
        path,
        message: `this must be ${name} written in ${script.name} script, with only the English technical terms in Latin letters; it is mostly Latin letters`,
      });
    }

    if (language === 'en') return;
    const english = parseNarration(scene.narration.en).order;
    const missing = english.filter((id) => !parsed.order.includes(id));
    const extra = parsed.order.filter((id) => !english.includes(id));
    const wanted = english.map((id) => `{${id}}`).join(' ') || 'none';
    if (missing.length > 0 || extra.length > 0) {
      add({
        severity: 'error',
        path,
        message:
          `the cue markers must be exactly those of the English narration of this scene: ${wanted}.` +
          (missing.length > 0 ? ` Missing: ${missing.map((id) => `{${id}}`).join(' ')}.` : '') +
          (extra.length > 0 ? ` Not in the English: ${extra.map((id) => `{${id}}`).join(' ')}.` : ''),
      });
    } else if (parsed.order.join(' ') !== english.join(' ')) {
      add({
        severity: 'error',
        path,
        message: `the cue markers must come in the same order as in the English narration (${wanted}) because the steps play in that order; found ${parsed.order.map((id) => `{${id}}`).join(' ')}. Move a marker to an earlier word or rephrase the sentence`,
      });
    }
  });
}

function youtubeFindings(storyboard: Storyboard, language: Language, recentTitles: readonly string[], add: (finding: Finding) => void): void {
  const meta = storyboard.youtube[language];
  if (meta === undefined) return; // the validator reports a missing block
  const path = `youtube.${language}`;
  for (const field of ['title', 'description'] as const) {
    if (/[<>]/.test(meta[field])) {
      add({severity: 'error', path: `${path}.${field}`, message: 'remove "<" and ">"; YouTube rejects an upload that has them here'});
    }
    const forbidden = forbiddenWords(meta[field]);
    if (forbidden.length > 0) add({severity: 'error', path: `${path}.${field}`, message: forbiddenMessage(forbidden)});
  }
  const forbiddenTags = forbiddenWords(meta.tags.join(' , '));
  if (forbiddenTags.length > 0) add({severity: 'error', path: `${path}.tags`, message: forbiddenMessage(forbiddenTags)});
  const bytes = new TextEncoder().encode(meta.description).length;
  if (bytes > DESCRIPTION_MAX_BYTES) {
    add({
      severity: 'error',
      path: `${path}.description`,
      message: `the description is ${bytes} bytes; YouTube allows ${DESCRIPTION_MAX_BYTES}. Cut it to two or three sentences and one line about the series`,
    });
  }
  const titleLength = Array.from(meta.title).length;
  if (titleLength > READABLE_TITLE_CHARS) {
    add({
      severity: 'improve',
      path: `${path}.title`,
      message: `the title is ${titleLength} characters; keep it under ${READABLE_TITLE_CHARS} so the Shorts feed does not cut it off`,
    });
  }
  const normalise = (title: string): string => title.trim().toLowerCase();
  if (recentTitles.some((title) => normalise(title) === normalise(meta.title))) {
    add({severity: 'improve', path: `${path}.title`, message: 'this title was already used by a recent video; write one that is specific to this video'});
  }
  if (meta.hashtags.length !== HASHTAG_COUNT) {
    add({
      severity: 'improve',
      path: `${path}.hashtags`,
      message: `give exactly ${HASHTAG_COUNT} hashtags (found ${meta.hashtags.length}); YouTube shows ${HASHTAG_COUNT} above the title`,
    });
  }
}

function pictureFindings(storyboard: Storyboard, add: (finding: Finding) => void): void {
  storyboard.scenes.forEach((scene, index) => {
    const visual = scene.visual;
    if (visual.type !== 'diagram') return;
    const path = `scenes[${index}].visual`;
    // The number of rows needs no check here: the schema itself stops at what a phone screen holds.
    const notes = (visual.steps ?? []).filter((step) => step.do === 'note').length;
    if (notes > MAX_NOTES_PER_SCENE) {
      add({
        severity: 'improve',
        path: `${path}.steps`,
        message: `${notes} notes in one scene put too much text on screen; keep at most ${MAX_NOTES_PER_SCENE} and show the rest with boxes, badges and messages`,
      });
    }
  });
}

function hookFindings(storyboard: Storyboard, add: (finding: Finding) => void): void {
  if (storyboard.hook === undefined) {
    add({
      severity: 'improve',
      path: 'hook',
      message: `there is no hook. Add a "hook": a stake line of at most ${HOOK_MAX_WORDS} words that is on screen for the first ${HOOK_ON_SCREEN_S} seconds, such as "1 server. 1 million users."`,
    });
    return;
  }
  const words = storyboard.hook.trim().split(/\s+/).length;
  if (words > HOOK_MAX_WORDS) {
    add({
      severity: 'improve',
      path: 'hook',
      message: `the hook is ${words} words; it is on screen for ${HOOK_ON_SCREEN_S} seconds, so keep it to ${HOOK_MAX_WORDS} or fewer`,
    });
  }
}

type SceneClock = {
  /** Second on the video timeline at which the scene's picture appears. */
  start: number;
  /** Second at which the scene's narration ends. */
  voiceEnd: number;
  /** Second at which each step (or sequence message) fires, in the order they are listed. Undefined for a cue the narration lacks. */
  steps: Array<number | undefined>;
  /**
   * The start of the scene shows something new: another picture, or the picture of the scene
   * before carried on and opened with something that scene did not end with.
   */
  newAtStart: boolean;
  /** Whether each step is seen happening. False for what a carried scene has in place before its first frame. */
  seen: boolean[];
  words: Array<{text: string; start: number}>;
};

/**
 * When each step fires, in seconds on the video timeline, using the estimated
 * timing. Mirrors how core/resolve places steps.
 */
function sceneClocks(storyboard: Storyboard, language: Language): SceneClock[] {
  const timing = estimateTiming(storyboard, language);
  // The scenes as they are drawn, to know which of them keep the picture of the scene before.
  let drawn: ResolvedScene[] | null = null;
  try {
    drawn = resolveStoryboard(storyboard, timing, {brand: DEFAULT_BRAND}).scenes;
  } catch {
    // A cue this language's narration lacks; that is reported elsewhere.
  }
  return storyboard.scenes.map((scene, index) => {
    const sceneTiming = timing.scenes[index]!;
    const start = sceneStartSeconds(timing, index);
    const refs = sceneCueRefs(scene);
    const steps = refs.map((ref) => {
      const percent = /^@(\d+)%$/.exec(ref.at);
      if (ref.at === '@start') return start;
      if (ref.at === '@end') return sceneTiming.end;
      if (percent) return sceneTiming.start + (Number(percent[1]) / 100) * (sceneTiming.end - sceneTiming.start);
      return sceneTiming.cueTimes[ref.at];
    });
    const before = index > 0 && drawn !== null ? drawn[index - 1]!.visual : null;
    const carried = before !== null && samePicture(before, drawn![index]!.visual, STAGE);
    const newAtStart = index > 0 && (!carried || changesAtStart(before!, drawn![index]!.visual, STAGE));
    const kinds = scene.visual.type === 'sequence' ? scene.visual.messages.map(() => 'message') : (scene.visual.steps ?? []).map((step) => step.do);
    const seen = carried
      ? playedWhenCarried(
          scene.visual.type,
          kinds,
          refs.map((ref) => ref.at === '@start'),
        )
      : refs.map(() => true);
    return {start, voiceEnd: sceneTiming.end, steps, newAtStart, seen, words: sceneTiming.words.map((word) => ({text: word.text, start: word.start}))};
  });
}

type Moment = {seconds: number; scene: number};

/** When something new appears on screen. */
function moments(clocks: SceneClock[]): Moment[] {
  const events: Moment[] = [];
  clocks.forEach((clock, scene) => {
    // A new picture counts as something happening. A picture that is carried on counts only when it
    // opens on something the scene before did not end with; what it keeps in place shows nothing new.
    if (clock.newAtStart) events.push({seconds: clock.start, scene});
    clock.steps.forEach((seconds, index) => {
      if (seconds !== undefined && clock.seen[index]) events.push({seconds, scene});
    });
  });
  return events.sort((a, b) => a.seconds - b.seconds);
}

/**
 * The hook, the end card and every note without `near` are drawn in the same
 * strip under the diagram, so a note fired while one of the other two is up
 * lands on top of it.
 */
function stripFindings(storyboard: Storyboard, clocks: SceneClock[], add: (finding: Finding) => void): void {
  const last = storyboard.scenes.length - 1;
  storyboard.scenes.forEach((scene, index) => {
    if (index !== 0 && index !== last) return;
    const visual = scene.visual;
    if (visual.type === 'sequence') return;
    const clock = clocks[index]!;
    (visual.steps ?? []).forEach((step, stepIndex) => {
      if (step.do !== 'note' || ('near' in step && step.near !== undefined)) return;
      const seconds = clock.steps[stepIndex];
      if (seconds === undefined) return;
      const path = `scenes[${index}].visual.steps[${stepIndex}]`;
      const fix = visual.type === 'diagram' ? 'Fire it from a later cue, or give it a "near" so it is drawn above a node' : 'Fire it from a later cue';
      if (index === 0 && storyboard.hook !== undefined && seconds < HOOK_ON_SCREEN_S) {
        add({
          severity: 'improve',
          path,
          message: `this note appears about ${seconds.toFixed(1)} seconds in, on top of the hook line, which is in the same strip under the diagram for the first ${HOOK_ON_SCREEN_S} seconds. ${fix}`,
        });
      }
      if (index === last && seconds + NOTE_ON_SCREEN_S > clock.voiceEnd) {
        add({
          severity: 'improve',
          path,
          message: `this note is still up when the narration ends and the end card takes the same strip under the diagram. ${fix.replace('later', 'earlier')}, at least ${Math.ceil(NOTE_ON_SCREEN_S)} seconds before the last word`,
        });
      }
    });
  });
}

function motionFindings(storyboard: Storyboard, language: Language, clocks: SceneClock[], checkQuiet: boolean, add: (finding: Finding) => void): void {
  const events = moments(clocks);
  const voiceEnd = clocks[clocks.length - 1]!.voiceEnd;
  const words = clocks.flatMap((clock) => clock.words);
  const first = events.find((event) => event.scene === 0);
  if (first === undefined || first.seconds > HOOK_MOTION_BY_S) {
    add({
      severity: 'improve',
      path: `scenes[0].narration.${language}`,
      message:
        (first === undefined
          ? 'the first scene has no steps, so the opening is a still picture.'
          : `nothing moves until about ${first.seconds.toFixed(1)} seconds in.`) +
        ` Something must move within the first ${HOOK_MOTION_BY_S} seconds: put a cue marker on one of the first four or five words and fire a step from it`,
    });
  }
  if (!checkQuiet) return;

  let previous: Moment = {seconds: 0, scene: 0};
  for (const point of [...events, {seconds: voiceEnd, scene: storyboard.scenes.length - 1}]) {
    if (point.seconds - previous.seconds > MAX_QUIET_S) {
      const from = previous.seconds;
      const spoken = words.filter((word) => word.start >= from && word.start < point.seconds).map((word) => word.text);
      const quote = spoken.length > 12 ? `${spoken.slice(0, 6).join(' ')} ... ${spoken.slice(-4).join(' ')}` : spoken.join(' ');
      add({
        severity: 'improve',
        // The stretch belongs to the scene it starts in; that is where a step is missing.
        path: `scenes[${previous.scene}].visual`,
        message:
          `nothing new happens on screen for about ${Math.round(point.seconds - from)} seconds, from ${from.toFixed(0)}s to ${point.seconds.toFixed(0)}s, while the voice says "${quote}". ` +
          `Add a cue marker and a step in that stretch so every sentence shows something (at most ${MAX_QUIET_S} seconds without a step)`,
      });
    }
    if (point.seconds > previous.seconds) previous = point;
  }
}

export type ReviewOptions = {
  /** Languages the storyboard must carry. English is always one of them. */
  languages: readonly Language[];
  /** Titles of recent videos, so a new one does not repeat them. */
  recentTitles?: readonly string[];
  /**
   * False leaves out the checks on the picture and its motion (hook, rows, notes,
   * first movement, quiet stretches). For a writer who may only change words,
   * such as the one shortening a narration, they are advice it cannot act on.
   */
  picture?: boolean;
};

export type Review = {
  /** The parsed storyboard, or null when the candidate does not have the shape of one. It may still have errors. */
  storyboard: Storyboard | null;
  findings: Finding[];
};

/** Run the validator and the guide's extra rules over a candidate storyboard. */
export function reviewStoryboard(candidate: unknown, options: ReviewOptions): Review {
  const findings: Finding[] = [];
  const add = (finding: Finding): void => {
    findings.push(finding);
  };

  const parsed = storyboardSchema.safeParse(candidate);
  if (!parsed.success) {
    // Not the shape of a storyboard: only the validator's own report is meaningful.
    for (const issue of validateStoryboard(candidate).issues) add({severity: 'error', path: issue.path, message: issue.message});
    return {storyboard: null, findings};
  }
  const storyboard = parsed.data;
  for (const issue of checkStoryboard(storyboard)) {
    add({severity: issue.level === 'error' ? 'error' : 'improve', path: issue.path, message: issue.message});
  }
  const validatorPassed = !findings.some((finding) => finding.severity === 'error');

  const present = storyboardLanguages(storyboard);
  for (const language of options.languages) {
    if (!present.includes(language)) {
      add({severity: 'error', path: `narration.${language}`, message: `the ${LANGUAGE_INFO[language].name} narration is missing from every scene`});
      continue;
    }
    narrationFindings(storyboard, language, add);
    youtubeFindings(storyboard, language, options.recentTitles ?? [], add);
  }
  if (options.picture === false) return {storyboard, findings};

  hookFindings(storyboard, add);
  pictureFindings(storyboard, add);

  // Timing can only be estimated for a storyboard whose cues all resolve.
  if (validatorPassed) {
    for (const language of options.languages) {
      if (!present.includes(language)) continue;
      const clocks = sceneClocks(storyboard, language);
      motionFindings(storyboard, language, clocks, language === 'en', add);
      // Reported once, on the English timing: the picture is the same in every language.
      if (language === 'en') stripFindings(storyboard, clocks, add);
    }
  }

  return {storyboard, findings};
}
