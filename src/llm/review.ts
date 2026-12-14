/**
 * What a generated storyboard is checked against before it is accepted.
 *
 * `validateStoryboard` decides whether a storyboard can be rendered at all. The
 * checks added here are the guide's rules that a renderable storyboard can still
 * break: the diagram sits still, a language's cues come in another order, the
 * Hindi is written in Latin letters, a description is over YouTube's byte limit.
 */
import {DEFAULT_BRAND} from '../core/brand';
import {MAX_SCENE_GAP_S, SCENE_HOLD_S, SCENE_PRE_ROLL_S} from '../core/constants';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {parseNarration} from '../core/narration';
import {storyboardSchema, type Storyboard} from '../core/storyboard';
import {ESTIMATED_PAUSE_S, estimateTiming, formatOf, type PaceOf} from '../core/timing';
import {resolveStoryboard, sceneStartSeconds, type ResolvedScene} from '../core/resolve';
import {checkStoryboard, sceneCueRefs, storyboardLanguages, validateStoryboard} from '../core/validate';
import {channelPace, channelStage} from '../pipeline/inspect';
import {changesAtStart, playedWhenCarried, samePicture} from '../video/scenes/carry';
import type {Rect} from '../video/theme';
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
  /** Seconds at which the scene's narration starts and ends: a percentage of the scene is a share of the time between them. */
  voiceStart: number;
  voiceEnd: number;
  /** Second at which each step (or sequence message) fires, in the order they are listed. Undefined for a cue the narration lacks. */
  steps: Array<number | undefined>;
  /** The cue marker each step fires from. Undefined for "@start", "@end" and a percentage, which no word decides. */
  cues: Array<string | undefined>;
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
 * When each step fires, in seconds on the video timeline, using the timing
 * estimated at the pace of the voice that reads the language. Mirrors how
 * core/resolve places steps. Whether a scene carries the picture of the one
 * before on depends on the `stage` it is drawn on.
 */
function sceneClocks(storyboard: Storyboard, language: Language, stage: Rect, pace: PaceOf): SceneClock[] {
  const timing = estimateTiming(storyboard, language, pace(storyboard, language));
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
    const carried = before !== null && samePicture(before, drawn![index]!.visual, stage);
    const newAtStart = index > 0 && (!carried || changesAtStart(before!, drawn![index]!.visual, stage));
    const kinds = scene.visual.type === 'sequence' ? scene.visual.messages.map(() => 'message') : (scene.visual.steps ?? []).map((step) => step.do);
    const seen = carried
      ? playedWhenCarried(
          scene.visual.type,
          kinds,
          refs.map((ref) => ref.at === '@start'),
        )
      : refs.map(() => true);
    return {
      start,
      voiceStart: sceneTiming.start,
      voiceEnd: sceneTiming.end,
      steps,
      cues: refs.map((ref) => (ref.at.startsWith('@') ? undefined : ref.at)),
      newAtStart,
      seen,
      words: sceneTiming.words.map((word) => ({text: word.text, start: word.start})),
    };
  });
}

type Moment = {
  seconds: number;
  scene: number;
  /** What happens: the start of the scene (the start of the video, for the first), the end of the voice, or the step listed at this index. */
  at: 'start' | 'end' | number;
  /** The cue marker of the step that happens, if a word decides when. */
  cue?: string;
};

/** When something new appears on screen. */
function moments(clocks: SceneClock[]): Moment[] {
  const events: Moment[] = [];
  clocks.forEach((clock, scene) => {
    // A new picture counts as something happening. A picture that is carried on counts only when it
    // opens on something the scene before did not end with; what it keeps in place shows nothing new.
    if (clock.newAtStart) events.push({seconds: clock.start, scene, at: 'start'});
    clock.steps.forEach((seconds, index) => {
      if (seconds !== undefined && clock.seen[index]) events.push({seconds, scene, at: index, cue: clock.cues[index]});
    });
  });
  return events.sort((a, b) => a.seconds - b.seconds);
}

/** The timing of the English narration, which the picture is written from, and what happens on screen with it. */
type EnglishTiming = {clocks: SceneClock[]; events: Moment[]};

/** When the same moment comes on another language's timing. Every step has a time there: its cue is in every language. */
function secondsOn(clocks: SceneClock[], moment: Moment): number {
  if (moment.at === 'start') return clocks[moment.scene]!.start;
  if (moment.at === 'end') return clocks[clocks.length - 1]!.voiceEnd;
  return clocks[moment.scene]!.steps[moment.at] ?? moment.seconds;
}

/** The longest time with nothing new on screen between two seconds, given what happens on screen. */
function longestStill(events: readonly Moment[], from: number, to: number): number {
  const [start, end] = from <= to ? [from, to] : [to, from];
  let last = start;
  let longest = 0;
  for (const event of events) {
    if (event.seconds <= start || event.seconds >= end) continue;
    longest = Math.max(longest, event.seconds - last);
    last = event.seconds;
  }
  return Math.max(longest, end - last);
}

/** Which word of its scene a cue fires on: the first that starts where the cue does or later. Past the last word when none does. */
function wordOf(clock: SceneClock, seconds: number): number {
  const index = clock.words.findIndex((word) => word.start >= seconds - 0.01);
  return index < 0 ? clock.words.length : index;
}

const ADD_A_STEP = 'Add a cue marker and a step in that stretch so every sentence shows something';

/**
 * The marker to move to end or start a still stretch at `moment`, which other markers can share a word with: the last
 * of them in this language's narration of its scene, to put on a later word, or the first, to put on an earlier one.
 * Moving any other would take it past one that stays, out of the order of the English.
 */
function markerAt(storyboard: Storyboard, language: Language, clocks: SceneClock[], moment: Moment, last: boolean): string | undefined {
  const clock = clocks[moment.scene]!;
  const sharing = new Set(clock.steps.flatMap((seconds, index) => (seconds !== undefined && clock.seen[index] && Math.abs(seconds - moment.seconds) < 1e-6 && clock.cues[index] !== undefined ? [clock.cues[index]!] : [])));
  const order = parseNarration(storyboard.scenes[moment.scene]!.narration[language] ?? '').order.filter((cue) => sharing.has(cue));
  return (last ? order[order.length - 1] : order[0]) ?? moment.cue;
}

/** Which scene says most of what is spoken between two seconds: the one whose words take most of that time. */
function sceneSaying(clocks: SceneClock[], from: Moment, to: Moment): number {
  let best = from.scene;
  let most = -1;
  for (let scene = from.scene; scene <= to.scene; scene++) {
    const clock = clocks[scene]!;
    const start = clock.words[0]?.start ?? clock.voiceEnd;
    const spoken = Math.min(clock.voiceEnd, to.seconds) - Math.max(start, from.seconds);
    if (spoken > most) [best, most] = [scene, spoken];
  }
  return best;
}

/** How far through the speech of its scene a moment comes, from 0 to 1: the start of the scene and "@start" before any of it, at 0. */
function shareOf(clock: SceneClock, moment: Moment): number {
  if (moment.at === 'start') return 0;
  return Math.min(1, Math.max(0, (moment.seconds - clock.voiceStart) / Math.max(1e-6, clock.voiceEnd - clock.voiceStart)));
}

/** How long a scene is said, in seconds. */
const saidFor = (clock: SceneClock): number => clock.voiceEnd - clock.voiceStart;

/**
 * The longest pauses the timeline lays out around a scene's first word (core/timing.ts and core/resolve.ts): from the
 * last word of the scene before to the first of this one, from the last word of the scene before to the start of this
 * one's picture, and from the start of its picture to its first word. A shorter narration leaves more spare time to
 * share out between scenes, so saying a scene more briefly can make them longer, up to these.
 */
const LONGEST_GAP_S = ESTIMATED_PAUSE_S + MAX_SCENE_GAP_S;
const LONGEST_HOLD_S = Math.max(SCENE_HOLD_S, LONGEST_GAP_S - SCENE_PRE_ROLL_S);
const LONGEST_PRE_ROLL_S = SCENE_PRE_ROLL_S;

/**
 * What saying its scenes more briefly does to a still stretch that no marker able to move starts or ends.
 *
 * Of each scene the stretch runs through, the share of its speech that is in it: from a percentage of the scene,
 * "@start", "@end", the start of the scene or the end of the voice, wherever its words are, that share stays the same
 * however long the scene is said, so that part of the stretch goes with the length of the whole scene. The rest is what
 * saying a scene more briefly leaves as long or makes longer: the words between a marker on the last word of its scene
 * and the end of the scene, or between the start of a scene and a marker on its first word, and the pauses before a
 * scene's first word, at the longest the timeline lays them out (the lead-in of the first scene does not change).
 */
function stillShares(clocks: SceneClock[], from: Moment, to: Moment): {shares: Array<{scene: number; share: number}>; rest: number} {
  const shares: Array<{scene: number; share: number}> = [];
  let rest = 0;
  for (let scene = from.scene; scene <= to.scene; scene++) {
    const clock = clocks[scene]!;
    // Before the first word of the scene: from the start of its picture, or from the last word of the scene before.
    const before = scene === from.scene ? from.seconds : clocks[scene - 1]!.voiceEnd;
    const until = Math.min(clock.voiceStart, to.seconds);
    if (until > before) {
      const longest = scene === 0 ? 0 : scene === from.scene ? LONGEST_PRE_ROLL_S : until < clock.voiceStart ? LONGEST_HOLD_S : LONGEST_GAP_S;
      rest += Math.max(until - before, longest);
    }
    const first = scene === from.scene ? shareOf(clock, from) : 0;
    const last = scene === to.scene ? shareOf(clock, to) : 1;
    if (last <= first) continue;
    // A marker that cannot move ends on a word: the words between it and the end of its scene, or the start, stay as they are.
    if ((scene === from.scene && from.cue !== undefined) || (scene === to.scene && to.cue !== undefined)) rest += (last - first) * saidFor(clock);
    else shares.push({scene, share: last - first});
  }
  return {shares, rest};
}

/**
 * The length each scene of a still stretch has to come down to, in tenths of a second, for the stretch to last at most
 * MAX_QUIET_S with its pauses at their longest; none when saying its scenes more briefly cannot end it. One scene comes
 * down to what its share allows. Of several, those said for longer than in English come down by the same part of
 * what they take over the English, as far as the English's lengths leave room; when even those would leave the stretch
 * too long, every scene of it comes down by the same part of the English's length or its own, whichever is shorter.
 * A scene whose length can stay is not named.
 */
function stillLengths(clocks: SceneClock[], english: EnglishTiming, still: {shares: Array<{scene: number; share: number}>; rest: number}): Array<{scene: number; most: number}> {
  const room = MAX_QUIET_S - still.rest;
  const scenes = still.shares.map(({scene, share}) => {
    const takes = saidFor(clocks[scene]!);
    return {scene, share, takes, base: Math.min(takes, saidFor(english.clocks[scene]!))};
  });
  const now = scenes.reduce((sum, scene) => sum + scene.share * scene.takes, 0);
  const base = scenes.reduce((sum, scene) => sum + scene.share * scene.base, 0);
  if (room <= 0 || base <= 0 || now <= room) return [];
  const length = (scene: (typeof scenes)[number]): number =>
    base <= room ? scene.base + ((room - base) / (now - base)) * (scene.takes - scene.base) : scene.base * (room / base);
  const lengths = scenes.flatMap((scene) => {
    const exact = length(scene);
    return exact < scene.takes - 1e-6 ? [{scene: scene.scene, most: Math.floor(exact * 10) / 10}] : [];
  });
  return lengths.some(({most}) => most <= 0) ? [] : lengths;
}

/** Where a still stretch that no marker able to move bounds starts or ends, in words. */
function endOf(storyboard: Storyboard, clocks: SceneClock[], moment: Moment, start: boolean): string {
  const id = storyboard.scenes[moment.scene]!.id;
  if (moment.at === 'end') return 'the end of the voice';
  if (moment.cue !== undefined) return `{${moment.cue}} on the ${start ? 'last' : 'first'} word of "${id}"`;
  const share = shareOf(clocks[moment.scene]!, moment);
  if (share <= 0) return `the start of "${id}"`;
  return share >= 1 ? `the end of "${id}"` : `${Math.round(share * 100)}% of "${id}"`;
}

/**
 * A marker the English says between the same two moments as a still stretch of this language, and this language
 * says before it starts or after it ends: the first that can move that way, and its scene. Where markers share a
 * word, the one named is the one that can move without passing another.
 */
function markerBack(storyboard: Storyboard, language: Language, clocks: SceneClock[], english: EnglishTiming, from: Moment, to: Moment): {scene: number; cue: string; sooner: boolean} | null {
  const [a, b] = [secondsOn(english.clocks, from), secondsOn(english.clocks, to)].sort((x, y) => x - y) as [number, number];
  for (const event of english.events) {
    if (event.cue === undefined || typeof event.at !== 'number' || event.seconds <= a + 1e-6 || event.seconds >= b - 1e-6) continue;
    const here = secondsOn(clocks, event);
    // After the stretch in this language, it has to come sooner; before it, later.
    const sooner = here >= to.seconds - 1e-6;
    if (!sooner && here > from.seconds + 1e-6) continue;
    const clock = clocks[event.scene]!;
    const word = wordOf(clock, here);
    if (sooner ? word === 0 : word >= clock.words.length - 1) continue;
    return {scene: event.scene, cue: markerAt(storyboard, language, clocks, {...event, seconds: here}, !sooner) ?? event.cue, sooner};
  }
  return null;
}

/**
 * Where a stretch with nothing new on screen is mended, given the moments that start and end it, and
 * what to do about it.
 *
 * In English it is mended in the picture, which is written from the English. In another language the
 * same steps fire on that language's words, so the English timing decides. When the English shows
 * something new at least every `MAX_QUIET_S` seconds over the same stretch of the story, counting
 * whatever happens in it there, this language's words leave the screen still, and a marker of its own
 * narration can come sooner or later: the finding goes to that narration. When the English is still over
 * that stretch too, the picture leaves it still, which no marker can mend: the finding stays on the
 * picture, naming the language, and the writer of that narration, who may only change words, is not
 * asked to mend it.
 *
 * Cues belong to their scene, so a marker can come sooner only if a word of its scene comes before it,
 * and later only if one comes after it. A stretch that runs into a later scene ends on the first marker
 * of that scene, which often sits on its first word; the marker that starts the stretch is then named
 * too, or instead. Where markers share a word, the one named is the one that can move without passing
 * another. When no marker that starts or ends the stretch can move, because no word decides when it starts
 * or ends ("@start", "@end", a percentage, the start of a scene) or the marker is on the first or last word
 * of its scene, a marker the English says between the same two moments, and this language before or after
 * them, is named: put back inside the stretch, it splits it, as it does in the English. When there is none,
 * the words are what make the stretch longer than in English. Of every scene it runs through, in one scene or
 * across a cut, the stretch then holds a share that stays the same however long the scene is said, so it
 * shortens only as much as the whole of those scenes does (`stillShares`): the advice is the length each of
 * them has to come down to, with the pauses between them at the longest the timeline makes them. Only when
 * no scene can shorten it are the words of the stretch named.
 */
function quietPlace(
  storyboard: Storyboard,
  language: Language,
  clocks: SceneClock[],
  english: EnglishTiming,
  from: Moment,
  to: Moment,
): {path: string; lead: string; fix: string} {
  // In the picture, the stretch belongs to the scene it starts in; that is where a step is missing.
  const picture = {path: `scenes[${from.scene}].visual`, fix: ADD_A_STEP};
  if (language === 'en') return {...picture, lead: ''};
  const lead = `in ${LANGUAGE_INFO[language].name}, `;
  const [englishFrom, englishTo] = [secondsOn(english.clocks, from), secondsOn(english.clocks, to)];
  const englishStill = longestStill(english.events, englishFrom, englishTo);
  if (englishStill > MAX_QUIET_S) return {...picture, lead};

  const narration = (scene: number): string => `scenes[${scene}].narration.${language}`;
  const sooner = to.cue !== undefined && wordOf(clocks[to.scene]!, to.seconds) > 0 ? markerAt(storyboard, language, clocks, to, false)! : null;
  const later = from.cue !== undefined && wordOf(clocks[from.scene]!, from.seconds) < clocks[from.scene]!.words.length - 1 ? markerAt(storyboard, language, clocks, from, true)! : null;
  if (sooner !== null && later !== null && to.scene !== from.scene) {
    return {
      path: narration(from.scene),
      lead,
      fix: `Put {${later}} on a later word, or the {${sooner}} of "${storyboard.scenes[to.scene]!.id}" on an earlier word, keeping the markers in the order of the English`,
    };
  }
  if (sooner !== null) return {path: narration(to.scene), lead, fix: moveMarker(sooner, true)};
  if (later !== null) return {path: narration(from.scene), lead, fix: moveMarker(later, false)};
  const back = markerBack(storyboard, language, clocks, english, from, to);
  if (back !== null) {
    const way = back.sooner ? 'an earlier' : 'a later';
    return {path: narration(back.scene), lead, fix: `Put {${back.cue}} on ${way} word, so that it comes in this stretch as it does in the English, keeping the markers in the order of the English`};
  }
  // The stretch is a share of however long each scene it runs through is said, and a pause or a few words that saying
  // them more briefly leaves as they are: the scenes are what have to be shorter, as much as the shares say.
  const still = stillShares(clocks, from, to);
  const lengths = stillLengths(clocks, english, still);
  if (lengths.length > 0) {
    const id = (scene: number): string => storyboard.scenes[scene]!.id;
    const asked = lengths.map(({scene, most}, index) => {
      const takes = `(it takes ${saidFor(clocks[scene]!).toFixed(1)}, the English ${saidFor(english.clocks[scene]!).toFixed(1)})`;
      return index === 0 ? `Say all of "${id(scene)}" more briefly, in ${most.toFixed(1)} seconds or less ${takes}` : `all of "${id(scene)}" in ${most.toFixed(1)} or less ${takes}`;
    });
    const first = lengths[0]!.scene;
    if (from.scene === to.scene) {
      return {
        path: narration(first),
        lead,
        fix: `${asked[0]}: no cue marker starts or ends this stretch, which is ${Math.round(still.shares[0]!.share * 100)}% of the scene and shortens only as the whole scene does`,
      };
    }
    const bound = from.cue === undefined && to.cue === undefined ? 'no cue marker starts or ends this stretch' : 'no cue marker that could move starts or ends this stretch';
    const as = still.shares.length === 1 ? `the whole of "${id(first)}" does` : 'the scenes it runs through do';
    return {
      path: narration(first),
      lead,
      fix: `${asked.join(', and ')}: ${bound}, which runs from ${endOf(storyboard, clocks, from, true)} to ${endOf(storyboard, clocks, to, false)} and shortens only as ${as}`,
    };
  }
  // The English, which leaves the screen still for less, is the length to come nearer: in seconds, when nothing
  // new comes between the same two moments there either.
  const scene = sceneSaying(clocks, from, to);
  const said = scene === from.scene && scene === to.scene ? 'these words' : `the words of "${storyboard.scenes[scene]!.id}" in this stretch`;
  const englishTakes = Math.abs(englishTo - englishFrom);
  const brief = englishStill < englishTakes - 0.01 ? 'as the English does' : `nearer the ${Math.max(1, Math.round(englishTakes))} seconds the English takes over them`;
  return {path: narration(scene), lead, fix: `Say ${said} more briefly, ${brief}: no cue marker that could move starts or ends this stretch`};
}

/**
 * Where a finding about when a step happens goes, and the start of what it says.
 *
 * The steps are written once, from the English, so a step that happens at the wrong
 * moment in English is mended in the picture. In another language the same steps
 * happen on that language's words: a step that comes too soon or too late there is
 * mended by putting its cue marker on another word, which is the writer of that
 * language's narration to do, so the finding goes to that narration. A step that no
 * word decides ("@start", "@end", a percentage) can only be mended in the picture.
 */
function timingPlace(language: Language, scene: number, picturePath: string, cue: string | undefined): {path: string; lead: string; cue: string | null} {
  if (language === 'en') return {path: picturePath, lead: '', cue: null};
  const lead = `in ${LANGUAGE_INFO[language].name}, `;
  return cue === undefined ? {path: picturePath, lead, cue: null} : {path: `scenes[${scene}].narration.${language}`, lead, cue};
}

/** The advice to put a marker on another word, keeping the order every language shares. */
const moveMarker = (cue: string, sooner: boolean): string => `Put {${cue}} on ${sooner ? 'an earlier' : 'a later'} word, keeping the markers in the order of the English`;

/**
 * The hook, the end card and every note without `near` are drawn in the same
 * strip under the diagram, so a note fired while one of the other two is up
 * lands on top of it. When a note fires depends on the words before its cue,
 * so this is checked on the timing of every language.
 */
function stripFindings(storyboard: Storyboard, language: Language, clocks: SceneClock[], add: (finding: Finding) => void): void {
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
      const place = timingPlace(language, index, `scenes[${index}].visual.steps[${stepIndex}]`, clock.cues[stepIndex]);
      // A finding on a narration does not point at the step, so it names the note.
      const note = place.cue === null ? 'this note' : `the note "${step.text}"`;
      const fix = (later: boolean): string =>
        place.cue !== null
          ? moveMarker(place.cue, !later)
          : `Fire it from ${later ? 'a later' : 'an earlier'} cue${visual.type === 'diagram' ? ', or give it a "near" so it is drawn above a node' : ''}`;
      if (index === 0 && storyboard.hook !== undefined && seconds < HOOK_ON_SCREEN_S) {
        add({
          severity: 'improve',
          path: place.path,
          message: `${place.lead}${note} appears about ${seconds.toFixed(1)} seconds in, on top of the hook line, which is in the same strip under the diagram for the first ${HOOK_ON_SCREEN_S} seconds. ${fix(true)}`,
        });
      }
      if (index === last && seconds + NOTE_ON_SCREEN_S > clock.voiceEnd) {
        add({
          severity: 'improve',
          path: place.path,
          message: `${place.lead}${note} is still up when the narration ends and the end card takes the same strip under the diagram. ${fix(false)}, at least ${Math.ceil(NOTE_ON_SCREEN_S)} seconds before the last word`,
        });
      }
    });
  });
}

/**
 * Where the finding that nothing moves at the start goes, and what to do about it. In English, to the narration,
 * whose writer draws the picture as well: a cue marker on one of the first words, and a step fired from it. In
 * another language, when the English moves in time, the words of this language hold the first step back, and its
 * writer, who may only change words, is asked to mend that. When no step at a percentage of the scene comes before
 * the first marker of the opening in the English, that marker is the one to put on one of its first words. When one
 * does, the marker put early would play before that step, out of the order the steps play in in English; that step
 * comes sooner only as the whole scene is said more briefly, not only the words before it, so the advice is the length
 * the scene has to come down to, which the English, saying the scene in time, shows can be done. When the English
 * moves late too, or none of this applies, the picture is what keeps still: the finding stays on it, naming the
 * language.
 */
function openingPlace(storyboard: Storyboard, language: Language, clocks: SceneClock[], english: EnglishTiming): {path: string; lead: string; fix: string} {
  const addStep = 'put a cue marker on one of the first four or five words and fire a step from it';
  if (language === 'en') return {path: 'scenes[0].narration.en', lead: '', fix: addStep};
  const lead = `in ${LANGUAGE_INFO[language].name}, `;
  const picture = {path: 'scenes[0].visual', lead, fix: addStep};
  const opening = english.events.filter((event) => event.scene === 0);
  const englishFirst = opening[0];
  if (englishFirst === undefined || englishFirst.seconds > HOOK_MOTION_BY_S) return picture;
  const clock = clocks[0]!;
  const fired = new Set(clock.cues.filter((cue, index): cue is string => cue !== undefined && clock.seen[index] === true));
  const marker = parseNarration(storyboard.scenes[0]!.narration[language] ?? '').order.find((cue) => fired.has(cue));
  // When the English fires the marker's step, and whether a step no word decides comes before it there.
  const markerSeconds = opening.find((event) => marker !== undefined && event.cue === marker)?.seconds;
  const unwordedFirst = opening.some((event) => event.cue === undefined && (markerSeconds === undefined || event.seconds < markerSeconds - 1e-6));
  if (marker !== undefined && markerSeconds !== undefined && !unwordedFirst) {
    return {path: `scenes[0].narration.${language}`, lead, fix: `put {${marker}} on one of its first four or five words, keeping the markers in the order of the English`};
  }
  // The English's first step fires at a share of the scene: here it comes in time once the scene is said in at most
  // the time that brings that share of it within HOOK_MOTION_BY_S of the start.
  const share = englishFirst.cue === undefined && typeof englishFirst.at === 'number' ? shareOf(english.clocks[0]!, englishFirst) : 0;
  const most = share > 0 ? Math.floor(((HOOK_MOTION_BY_S - clock.voiceStart) / share) * 10) / 10 : 0;
  if (most <= 0 || most >= saidFor(clock)) return picture;
  const where = share >= 1 ? 'at the end of the scene' : `at ${Math.round(share * 100)}% of the scene`;
  return {
    path: `scenes[0].narration.${language}`,
    lead,
    fix:
      `say all of "${storyboard.scenes[0]!.id}" more briefly, in ${most.toFixed(1)} seconds or less (it takes ${saidFor(clock).toFixed(1)}, the English ${saidFor(english.clocks[0]!).toFixed(1)}): ` +
      `its first step fires ${where}, which no word decides, so it comes sooner only as the whole scene does, not only the words before it`,
  };
}

function motionFindings(storyboard: Storyboard, language: Language, clocks: SceneClock[], english: EnglishTiming, add: (finding: Finding) => void): void {
  const events = moments(clocks);
  const voiceEnd = clocks[clocks.length - 1]!.voiceEnd;
  const words = clocks.flatMap((clock) => clock.words);
  const first = events.find((event) => event.scene === 0);
  if (first === undefined || first.seconds > HOOK_MOTION_BY_S) {
    const place = openingPlace(storyboard, language, clocks, english);
    add({
      severity: 'improve',
      path: place.path,
      message:
        place.lead +
        (first === undefined ? 'the first scene has no steps, so the opening is a still picture.' : `nothing moves until about ${first.seconds.toFixed(1)} seconds in.`) +
        ` Something must move within the first ${HOOK_MOTION_BY_S} seconds: ${place.fix}`,
    });
  }
  // Every language: the steps are the same, but each language speaks the words they fire on at its own moments.
  let previous: Moment = {seconds: 0, scene: 0, at: 'start'};
  for (const point of [...events, {seconds: voiceEnd, scene: storyboard.scenes.length - 1, at: 'end' as const}]) {
    if (point.seconds - previous.seconds > MAX_QUIET_S) {
      const from = previous.seconds;
      const spoken = words.filter((word) => word.start >= from && word.start < point.seconds).map((word) => word.text);
      const quote = spoken.length > 12 ? `${spoken.slice(0, 6).join(' ')} ... ${spoken.slice(-4).join(' ')}` : spoken.join(' ');
      const place = quietPlace(storyboard, language, clocks, english, previous, point);
      add({
        severity: 'improve',
        path: place.path,
        message:
          `${place.lead}nothing new happens on screen for about ${Math.round(point.seconds - from)} seconds, from ${from.toFixed(0)}s to ${point.seconds.toFixed(0)}s, while the voice says "${quote}". ` +
          `${place.fix} (at most ${MAX_QUIET_S} seconds without a step)`,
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
  /**
   * The stage the video draws diagrams on, which decides whether a scene carries the picture of the one before
   * on and so whether its start shows something new. Without it, the channel's (`channelStage` in
   * src/pipeline/inspect.ts), as every other check of a storyboard takes it.
   */
  stage?: Rect;
  /**
   * The pace of the voice that reads each language, which the length estimate and the moments steps happen at go
   * by (src/core/timing.ts). Without it, the channel's (`channelPace` in src/pipeline/inspect.ts), as validate takes it.
   */
  pace?: PaceOf;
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
  const pace = options.pace ?? channelPace();
  for (const issue of checkStoryboard(storyboard, {pace})) {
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
    const stage = options.stage ?? channelStage(formatOf(storyboard).id);
    // Every storyboard is narrated in English, which the picture is written from; another language is measured against it.
    // Each language's clock runs at the pace of the voice that reads it, on the stage the video draws on.
    const englishClocks = sceneClocks(storyboard, 'en', stage, pace);
    const english: EnglishTiming = {clocks: englishClocks, events: moments(englishClocks)};
    for (const language of options.languages) {
      if (!present.includes(language)) continue;
      const clocks = language === 'en' ? englishClocks : sceneClocks(storyboard, language, stage, pace);
      motionFindings(storyboard, language, clocks, english, add);
      stripFindings(storyboard, language, clocks, add);
    }
  }

  return {storyboard, findings};
}
