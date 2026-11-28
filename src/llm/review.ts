/**
 * What a generated storyboard is checked against before it is accepted.
 *
 * `validateStoryboard` decides whether a storyboard can be rendered at all. The
 * checks added here are the guide's rules that a renderable storyboard can still
 * break: the diagram sits still, a language's cues come in another order, the
 * Hindi is written in Latin letters, a description is over YouTube's byte limit.
 */
import {SCENE_PRE_ROLL_S} from '../core/constants';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {parseNarration} from '../core/narration';
import {storyboardSchema, type Storyboard} from '../core/storyboard';
import {estimateTiming} from '../core/timing';
import {checkStoryboard, sceneCueRefs, storyboardLanguages, validateStoryboard} from '../core/validate';
import {DESCRIPTION_MAX_BYTES, HASHTAG_COUNT, HOOK_MOTION_BY_S, MAX_NEAT_ROWS, MAX_QUIET_S, READABLE_TITLE_CHARS} from './guide';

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

const MAX_NOTES_PER_SCENE = 2;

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
  }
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
    if (visual.rows.length > MAX_NEAT_ROWS) {
      add({
        severity: 'improve',
        path: `${path}.rows`,
        message: `${visual.rows.length} rows make the boxes too small on a phone; use at most ${MAX_NEAT_ROWS}, or split the idea over two scenes`,
      });
    }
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

type Moment = {seconds: number; scene: number};

/**
 * When something new appears on screen, in seconds on the video timeline,
 * using the estimated timing. Mirrors how core/resolve places steps.
 */
function moments(storyboard: Storyboard, language: Language): {events: Moment[]; voiceEnd: number; words: Array<{text: string; start: number}>} {
  const timing = estimateTiming(storyboard, language);
  const events: Moment[] = [];
  const words: Array<{text: string; start: number}> = [];
  storyboard.scenes.forEach((scene, index) => {
    const sceneTiming = timing.scenes[index]!;
    const sceneStart = index === 0 ? 0 : Math.max(0, sceneTiming.start - SCENE_PRE_ROLL_S);
    // A new scene draws a new picture, which counts as something happening.
    if (index > 0) events.push({seconds: sceneStart, scene: index});
    for (const ref of sceneCueRefs(scene)) {
      let seconds: number | undefined;
      const percent = /^@(\d+)%$/.exec(ref.at);
      if (ref.at === '@start') seconds = sceneStart;
      else if (ref.at === '@end') seconds = sceneTiming.end;
      else if (percent) seconds = sceneTiming.start + (Number(percent[1]) / 100) * (sceneTiming.end - sceneTiming.start);
      else seconds = sceneTiming.cueTimes[ref.at];
      if (seconds !== undefined) events.push({seconds, scene: index});
    }
    words.push(...sceneTiming.words.map((word) => ({text: word.text, start: word.start})));
  });
  events.sort((a, b) => a.seconds - b.seconds);
  return {events, voiceEnd: timing.scenes[timing.scenes.length - 1]!.end, words};
}

function motionFindings(storyboard: Storyboard, language: Language, checkQuiet: boolean, add: (finding: Finding) => void): void {
  const {events, voiceEnd, words} = moments(storyboard, language);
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
  pictureFindings(storyboard, add);

  // Timing can only be estimated for a storyboard whose cues all resolve.
  if (validatorPassed) {
    for (const language of options.languages) {
      if (present.includes(language)) motionFindings(storyboard, language, language === 'en', add);
    }
  }

  return {storyboard, findings};
}
