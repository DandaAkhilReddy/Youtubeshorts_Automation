/**
 * One lesson -> its long widescreen video (1920x1080, a regular YouTube video), made from the takes its 3-minute Shorts were recorded with.
 *
 *   content/lessons.json -> storyboards -> recorded takes -> plan -> voice -> mix -> render -> mux -> verify
 *                                                                   (and captions, post text, report)
 *
 * A lesson never records a voice, and cannot. It finds each chapter's take where its Short left it
 * (src/tts/cache.ts, which reads files and nothing else), and refuses, before anything is written or rendered,
 * when a chapter has none, or one recorded for other words, or when a take is not silent where the lesson would
 * join it to another stretch of itself. Nothing this module loads can reach the voice
 * service: not src/tts/narrate.ts, not src/tts/elevenlabs.ts, not the voice service's SDK
 * (tests/pipeline/lesson.test.ts walks its imports to hold it to that). A preview without a voice (`silent`) is timed
 * from the text, as a Short's preview is.
 *
 * Where everything goes is worked out once (`planLesson` in src/core/lesson.ts): its length in frames is what the
 * voice track, the mix, the picture, the mux and the gate are all made and held to, sample for sample.
 */
import fs from 'node:fs';
import path from 'node:path';
import {applyTempo, placeVoice} from '../audio/assemble';
import {checkMusic, mixTrack, type MixReport} from '../audio/mix';
import {writeWav} from '../audio/pcm';
import {SPLICE_QUIET_DB, SPLICE_REACH_S, peakAround, spliceSilentPoint, voicePauses, voiceTrackProblem} from '../audio/quiet';
import {seedFromText, synthPad} from '../audio/synth';
import type {TemplateId} from '../core/brand';
import {FPS, SAMPLE_RATE} from '../core/constants';
import {FORMATS} from '../core/format';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {chapterMarks, chapterSplices, lessonCues, lessonPlacements, lessonProps, moveCuts, planLesson, spliceWindow, type ChapterSource, type ChapterSplice, type LessonPlan, type LessonProps} from '../core/lesson';
import {resolveStoryboard} from '../core/resolve';
import {srtText} from '../core/srt';
import type {AnyStoryboard, StoryboardV2} from '../core/storyboard';
import {endingFrom, estimateTake} from '../core/timing';
import {muxShort} from '../render/mux';
import {renderLesson, renderLessonStills, renderLessonThumbnail} from '../render/render';
import {formatReport, verifyShort, type VerifyReport} from '../render/verify';
import {findCachedTake, narrationRequest, takeCacheKey, type TtsTake} from '../tts/cache';
import {PersonaError, endingTempoOf, narrationPacing, paceOf, speaksInClone, storyboardNarrator, voiceTempoOf} from '../tts/persona';
import {playNarration} from '../tts/played';
import {buildNarrationScript, timingFromAlignment} from '../tts/take';
import {stageFor} from '../video/theme';
import {buildLessonMetadata, chapterListProblem} from '../youtube/metadata';
import {brandFor, type Config} from './config';
import {voicedNarrations} from './inspect';
import {PATHS} from './paths';
import {lessonWithClipFrames} from './photos';
import {checkedStoryboard, loadStoryboard, sha256File} from './storyboardFile';
import {lessonEpisode, loadLessons, type Lesson} from './topics';

/**
 * How a lesson is voiced. "cached": with the takes its Shorts were recorded with, and refused without them. "silent":
 * a free preview without a voice, timed from the text. There is no third way: a lesson never records a take.
 */
export type LessonVoice = 'cached' | 'silent';

export type LessonOptions = {
  lessonId: string;
  language: Language;
  config: Config;
  voice: LessonVoice;
  /**
   * Make the lesson of these Shorts instead of its own, in this order: topic ids of content/shorts3, or paths of
   * storyboard files (such as the fixtures in tests/fixtures/shorts3). For trying a lesson before all of its
   * storyboards exist. A voiced one lands in a folder of its own (`trial`), so it never stands for the lesson.
   */
  topics?: readonly string[];
  /** Only draw these frames of it, as pictures, into its stills folder: no sound, no video, nothing else written. */
  frames?: readonly number[];
  concurrency?: number | null;
  onStage?: (stage: string) => void;
  onRenderProgress?: (fraction: number) => void;
};

/** The stages that take a browser, minutes or ffmpeg. Tests replace them. None of them can record a voice. */
export type LessonStages = {
  checkMusic: typeof checkMusic;
  mixTrack: typeof mixTrack;
  renderLesson: typeof renderLesson;
  renderLessonStills: typeof renderLessonStills;
  renderLessonThumbnail: typeof renderLessonThumbnail;
  muxShort: typeof muxShort;
  verifyShort: typeof verifyShort;
};

/** A chapter as the report records it: what it is made of, where it is, and which take it was cut from. */
export type LessonReportChapter = {
  number: number;
  topicId: string;
  title: string;
  /** The storyboard file it was made from, relative to the project, and the SHA-256 of that file. */
  storyboard: string;
  storyboardSha256: string;
  /** The card before it, its first frame and how many frames it has, and where it starts in seconds (its card's start). */
  card: {from: number; frames: number} | null;
  from: number;
  frames: number;
  startSeconds: number;
  /** The scenes of its Short it keeps and those it leaves out, by id. */
  kept: string[];
  dropped: string[];
  /**
   * The take its voice was cut from: its key in .cache/tts, and how it was laid out. `voiceTempo` is how much faster
   * than recorded it was played, the tempo of its narrator's voice (src/tts/played.ts), left out when 1; `endingTempo`
   * the tempo its ending was played at when another, as its Short plays it, left out otherwise; `tempo` is the
   * timeline's own speed-up of it, as its Short's. Null in a preview.
   */
  take: {key: string; folder: string; characters: number; voiceTempo?: number; endingTempo?: number; tempo: number; approximate: boolean} | null;
  /**
   * Where it cuts its take and joins it to something else than the take has there (`chapterSplices`), in seconds of
   * the take, with the loudest the take is within 20 ms of each, which is never above -50 dBFS. A cut its Short's plan
   * puts where the take still sounds is moved into the silence of the same pause (`placeSplices`): `moved` says where
   * the plan had it and how loud the take is there. None in a preview.
   */
  splices: Array<{take: number; why: string; peakDb: number; moved?: {from: number; peakDb: number}}>;
};

/** What a run records next to its lesson as report.json. */
export type LessonReport = {
  lessonId: string;
  title: string;
  language: Language;
  format: 'lesson';
  /** "cached" for a lesson voiced with its Shorts' takes, "silent" for a preview without a voice. */
  voice: LessonVoice;
  /** The topics or storyboard files it was made of, in order, and whether they are the lesson's own. */
  topics: string[];
  ownTopics: boolean;
  /** The frames it was planned to have, which the gate held it to, and as many seconds. */
  frames: number;
  seconds: number;
  template: TemplateId;
  chapters: LessonReportChapter[];
  verify: VerifyReport;
  mix: MixReport | null;
  warnings: string[];
  videoSha256: string;
  /** The files written beside it: its captions (a voiced lesson only), its post text and its thumbnail (1280x720). */
  captions: string | null;
  post: string;
  thumbnail: string;
};

export type LessonResult = {
  /** The finished video; null when only frames were drawn. */
  video: string | null;
  captions: string | null;
  post: string | null;
  /** Its thumbnail, 1280x720, written on every run. */
  thumbnail: string;
  report: LessonReport | null;
  /** The pictures drawn, when frames were asked for. */
  stills: string[];
  plan: LessonPlan;
  warnings: string[];
};

/** A lesson that cannot be made from the takes there are: one or more chapters have none for their words as they are. */
export class LessonTakeError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(
      `A lesson is made from the takes its Shorts were recorded with, and never records one. ${problems.length === 1 ? 'One chapter has' : `${problems.length} chapters have`} no take to be cut from:\n` +
        `${problems.map((problem) => `  - ${problem}`).join('\n')}\n` +
        '  Nothing was rendered. A free preview of the lesson without a voice is made with --silent.',
    );
    this.name = 'LessonTakeError';
  }
}

/**
 * A lesson whose takes are not silent where it would join them: a scene left out with no pause round it in its take,
 * so that the cut would fall inside a sound, which its Short, playing the take through, never cuts.
 */
export class LessonCutError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(
      `A lesson cuts its chapters' takes only where they are silent, and ${problems.length === 1 ? 'one cut' : `${problems.length} cuts`} would fall where a take still sounds:\n` +
        `${problems.map((problem) => `  - ${problem}`).join('\n')}\n` +
        `  A cut needs ${SPLICE_QUIET_DB} dBFS or quieter within ${SPLICE_REACH_S * 1000} ms either side. Its Short plays that stretch of its take through and is not affected. Nothing was rendered.`,
    );
    this.name = 'LessonCutError';
  }
}

/** Where everything of a lesson lands. A preview, and a voiced lesson of other topics, each in a folder of its own. */
export function lessonPaths(lessonId: string, kind: 'final' | 'preview' | 'trial') {
  const base = path.join(PATHS.out, 'lessons', lessonId);
  const dir = kind === 'final' ? base : path.join(base, kind);
  const name = kind === 'final' ? lessonId : `${lessonId}.${kind}`;
  return {
    dir,
    voice: path.join(dir, 'voice.wav'),
    music: path.join(dir, 'pad.wav'),
    mix: path.join(dir, 'mix.wav'),
    props: path.join(dir, 'props.json'),
    silentVideo: path.join(dir, 'video-silent.mp4'),
    video: path.join(dir, `${name}.mp4`),
    captions: path.join(dir, `${name}.srt`),
    post: path.join(dir, `${name}.txt`),
    report: path.join(dir, 'report.json'),
    stills: path.join(dir, 'stills'),
    thumbnail: path.join(dir, 'thumbnail.png'),
  };
}

/** The lesson with an id in content/lessons.json. */
export function findLesson(lessonId: string): Lesson {
  if (!fs.existsSync(PATHS.lessons)) throw new Error('There is no content/lessons.json, so there is no lesson to make.');
  const lessons = loadLessons().lessons;
  const lesson = lessons.find((each) => each.id === lessonId);
  if (!lesson) throw new Error(`No lesson "${lessonId}" in content/lessons.json. There are: ${lessons.map((each) => each.id).join(', ')}`);
  return lesson;
}

/** A path as the owner would type it: relative to the project when it is inside it. */
const shown = (file: string): string => {
  const relative = path.relative(PATHS.root, file);
  return relative.startsWith('..') || path.isAbsolute(relative) ? file : relative;
};

/** Whether a topic of `--topics` names a storyboard file rather than a topic of content/shorts3. */
const isFile = (topic: string): boolean => topic.endsWith('.json') || topic.includes('/') || topic.includes(path.sep);

/**
 * Whether a narration has a take recorded as it is now, which is reused for free: its narrator's request, found in
 * the take cache. Reads files only.
 */
function recordedTake(storyboard: AnyStoryboard, language: Language, config: Config): TtsTake | null {
  try {
    const script = buildNarrationScript(storyboard, language);
    return findCachedTake(narrationRequest(script.text, language, storyboardNarrator(config, storyboard, language), config), PATHS.ttsCache);
  } catch (error) {
    // A scene without the narration, or a narrator the config cannot voice, has no take; what is wrong is said where it matters.
    if (error instanceof PersonaError || /has no \w+ narration/.test((error as Error).message)) return null;
    throw error;
  }
}

type LoadedChapter = {topic: string; storyboard: StoryboardV2; file: string; sha256: string; warnings: string[]};

/** Read and check the storyboard of each chapter, as produce checks a 3-minute Short's, on the stage the lesson draws it on. */
function loadChapters(topics: readonly string[], options: LessonOptions): LoadedChapter[] {
  const {config, language} = options;
  const stage = stageFor(brandFor(config, language), 'short3');
  const records = voicedNarrations();
  // A narration the lesson is cut from has its take: held to it, not to the estimate, as produce holds it with --cached.
  const voiced = (storyboard: AnyStoryboard, other: Language): boolean => (other === language && options.voice === 'cached') || recordedTake(storyboard, other, config) !== null || records(storyboard, other);
  const checks = {format: 'short3' as const, stage, pace: paceOf(config), voiceTempo: voiceTempoOf(config), endingTempo: endingTempoOf(config), voiced};
  return topics.map((topic) => {
    if (isFile(topic)) {
      const file = path.resolve(topic);
      if (!fs.existsSync(file)) throw new Error(`No storyboard file at ${topic}`);
      const loaded = checkedStoryboard(fs.readFileSync(file), config.languages, checks);
      return {topic, storyboard: loaded.storyboard, file, sha256: loaded.sha256, warnings: loaded.warnings};
    }
    try {
      const loaded = loadStoryboard(topic, config.languages, checks);
      return {topic, storyboard: loaded.storyboard, file: path.join(PATHS.shorts3, `${topic}.json`), sha256: loaded.sha256, warnings: loaded.warnings};
    } catch (error) {
      if (!/^No 3-minute Short storyboard/.test((error as Error).message)) throw error;
      throw new Error(`${(error as Error).message}. To try the lesson before all of its storyboards exist, name the ones to make it of with --topics.`, {cause: error});
    }
  });
}

/** A chapter's take, found and read, played at its voice's tempo, and its ending at the ending's, with the timing its Short laid it out with. */
type ChapterTake = {key: string; folder: string; characters: number; samples: Float32Array; voiceTempo: number; endingTempo?: number; tempo: number; approximate: boolean; source: ChapterSource};

/**
 * The take of every chapter, or a refusal that names each chapter without one, before anything is decoded, written or
 * rendered. A take is found by its narration's request, so one recorded for other words, or by another narrator or
 * voice settings, is not found; one whose own record of the words it was recorded for differs is refused too.
 */
function findTakes(chapters: readonly LoadedChapter[], options: LessonOptions): Array<{take: TtsTake; key: string; characters: number; voiceTempo: number; endingTempo: number}> {
  const {config, language} = options;
  const problems: string[] = [];
  const found = chapters.map((chapter, index) => {
    const where = `chapter ${index + 1} (${chapter.storyboard.topicId})`;
    let script;
    let request;
    let voiceTempo: number;
    let endingTempo: number;
    try {
      script = buildNarrationScript(chapter.storyboard, language);
      const narrator = storyboardNarrator(config, chapter.storyboard, language);
      request = narrationRequest(script.text, language, narrator, config);
      // Its Short plays its take at its narrator's tempo, and its ending at the ending's, and so does its chapter.
      voiceTempo = narrator.tempo;
      endingTempo = narrator.endingTempo;
    } catch (error) {
      problems.push(`${where}: ${(error as Error).message.split('\n')[0]}`);
      return null;
    }
    const take = findCachedTake(request, PATHS.ttsCache);
    if (!take) {
      // Only a 3-minute Short of content/shorts3 records a take, and `produce` records that file, not one named by path.
      const own = path.resolve(chapter.file) === path.resolve(PATHS.shorts3, `${chapter.storyboard.topicId}.json`);
      const make = own
        ? `Its Short records one: npm run yts -- produce ${chapter.storyboard.topicId} --format short3 -l ${language}, about ${Array.from(script.text).length} credits.`
        : `It was made from ${shown(chapter.file)}, which is not a storyboard of content/shorts3, and only those are recorded (by making their Short), so no command records this one. Try the lesson without a voice (--silent).`;
      problems.push(`${where}: no take is recorded for its ${LANGUAGE_INFO[language].name} narration as it is now (it was edited since its take, or it was never recorded). ${make}`);
      return null;
    }
    const record = path.join(path.dirname(take.audioFile), 'request.json');
    const said = fs.existsSync(record) ? (JSON.parse(fs.readFileSync(record, 'utf8')) as {text?: unknown}).text : script.text;
    if (said !== script.text) {
      problems.push(`${where}: the take in ${shown(path.dirname(take.audioFile))} was recorded for other words than its narration has now. Nothing is cut from it.`);
      return null;
    }
    return {take, key: takeCacheKey(request), characters: Array.from(script.text).length, voiceTempo, endingTempo};
  });
  if (problems.length > 0) throw new LessonTakeError(problems);
  return found as Array<{take: TtsTake; key: string; characters: number; voiceTempo: number; endingTempo: number}>;
}

/** The bed under a lesson: the generated pad of its own length, the configured file, or none. */
function musicFor(config: Config, lessonId: string, samples: number, file: string): string | null {
  const music = config.audio.music;
  if (music === 'none') return null;
  if (music === 'pad') {
    // Seeded by the lesson, as a Short's by its topic, and exactly as long as the lesson.
    const [left, right] = synthPad(samples, seedFromText(`lesson-${lessonId}`));
    writeWav(file, [left, right]);
    return file;
  }
  const found = path.isAbsolute(music) ? music : path.join(PATHS.root, music);
  if (!fs.existsSync(found)) throw new Error(`audio.music points to "${music}", which does not exist`);
  return found;
}

/**
 * A chapter's picture after a scene its Short has and it leaves out (the subscribe line) should go on from the
 * picture that scene took over from, as it does in the Short. Where a carried picture differs, say so.
 */
function carriedDifferently(plan: LessonPlan, props: LessonProps, chapters: readonly LoadedChapter[], sources: readonly ChapterSource[]): string[] {
  const notes: string[] = [];
  plan.chapters.forEach((chapter, index) => {
    if (chapter.dropped.length === 0) return;
    const short = resolveStoryboard(chapters[index]!.storyboard, sources[index]!.timing, {brand: props.brand});
    for (const scene of props.chapters[index]!.video.scenes) {
      const at = short.scenes.findIndex((each) => each.id === scene.id);
      const before = short.scenes[at - 1];
      if (!before || !chapter.dropped.includes(before.id)) continue;
      const kept = (visual: object): string => JSON.stringify('kept' in visual ? visual.kept : null);
      if (kept(scene.visual) !== kept(short.scenes[at]!.visual)) {
        notes.push(`chapter ${chapter.number} (${chapter.topicId}): scene "${scene.id}" follows "${before.id}" in its Short, which the lesson leaves out, and starts from another picture here than there. Let it go on from the picture before "${before.id}".`);
      }
    }
  });
  return notes;
}

/** A splice of a chapter as the lesson makes it: where, why, how loud the take is round it, and where its Short's plan had it when it was moved. */
type PlacedSplice = ChapterSplice & {peakDb: number; moved?: {from: number; peakDb: number}};

/**
 * Where a lesson cuts each chapter's take, silent at every splice, or a refusal naming each splice that cannot be.
 *
 * A splice is where its Short's plan cuts the take (`chapterSplices`), when the take is silent there: nothing over
 * `SPLICE_QUIET_DB` within `SPLICE_REACH_S` either side. Where it is not, the cut is moved within the pause it is in,
 * from the start of the last word before it to the start of the first word after it (`spliceWindow`), to the middle
 * of the take's longest silent stretch there (`spliceSilentPoint`). The plan's own cuts sit between the words as the
 * alignment places them, and the alignment lags the voice at a pause, so that a plan's cut can fall on the start of
 * the next word while the pause before it is silent. A cut its Short's plan has (between two scenes) is moved in that
 * plan (`moveCuts`): every word, cue and scene keeps its place against its audio, and the lesson is planned again from
 * it, so the captions and the picture follow the cut. A chapter's end in the pause after its last scene is moved in
 * the lesson's plan, which shortens the stretch of take laid there and moves nothing else. Only a pause with no
 * silence at all in it refuses the lesson (`LessonCutError`).
 */
function placeSplices(sources: ChapterSource[], takes: ReadonlyArray<ChapterTake | null>): {sources: ChapterSource[]; plan: LessonPlan; splices: PlacedSplice[][]} {
  let plan = planLesson(sources);
  const problems: string[] = [];
  const moves = plan.chapters.map((chapter, index) => {
    const take = takes[index];
    if (!take) return [];
    return chapterSplices(chapter, sources[index]!).flatMap((splice) => {
      const peakDb = peakAround(take.samples, splice.take);
      if (peakDb <= SPLICE_QUIET_DB) return [];
      const window = spliceWindow(sources[index]!, splice);
      const point = spliceSilentPoint(take.samples, window.from, window.to);
      if (point === null) {
        problems.push(
          `chapter ${index + 1} (${chapter.topicId}), ${splice.why}: its take is at ${peakDb.toFixed(0)} dBFS within ${SPLICE_REACH_S * 1000} ms of ${splice.take.toFixed(2)} s, ` +
            `and nowhere in the pause round it, from ${window.from.toFixed(2)} s (the start of the last word before it) to ${window.to.toFixed(2)} s (the first word after it), is it silent.`,
        );
        return [];
      }
      return [{boundary: splice.boundary, from: splice.take, take: point, peakDb}];
    });
  });
  if (problems.length > 0) throw new LessonCutError(problems);
  // The cuts of the Shorts' own plans first, and the lesson planned again from them; then the ends of chapters in it.
  const moved = sources.map((source, index) => moveCuts(source, moves[index]!.flatMap((move) => (move.boundary !== null ? [{boundary: move.boundary, take: move.take}] : []))));
  if (moves.some((list) => list.length > 0)) {
    plan = planLesson(moved);
    plan = {
      ...plan,
      chapters: plan.chapters.map((chapter, index) => {
        const end = moves[index]!.find((move) => move.boundary === null);
        if (end === undefined) return chapter;
        const placements = chapter.placements.map((placement, at) => (at === chapter.placements.length - 1 ? {...placement, sourceEnd: Math.min(placement.sourceEnd, end.take)} : placement));
        return {...chapter, placements};
      }),
    };
  }
  const splices = plan.chapters.map((chapter, index) => {
    const take = takes[index];
    if (!take) return [];
    return chapterSplices(chapter, moved[index]!).map((splice): PlacedSplice => {
      // A splice is matched to its move by the cut it is (`boundary`: one of its Short's, or null for the chapter's
      // end, which a chapter has once), not by its place in the list, and has to be where the move put it.
      const move = moves[index]!.find((each) => each.boundary === splice.boundary);
      if (move && Math.abs(move.take - splice.take) > 1e-9) {
        throw new Error(`chapter ${index + 1} (${chapter.topicId}): the cut ${splice.why} was moved to ${move.take.toFixed(3)} s of its take, but the lesson planned from it cuts at ${splice.take.toFixed(3)} s`);
      }
      return {...splice, peakDb: peakAround(take.samples, splice.take), ...(move ? {moved: {from: move.from, peakDb: move.peakDb}} : {})};
    });
  });
  // Held to the rule once more as the lesson will play them: a moved cut is silent where it went.
  const loud = splices.flatMap((list, index) =>
    list.filter((splice) => splice.peakDb > SPLICE_QUIET_DB).map((splice) => `chapter ${index + 1} (${plan.chapters[index]!.topicId}), ${splice.why}: its take is at ${splice.peakDb.toFixed(0)} dBFS within ${SPLICE_REACH_S * 1000} ms of ${splice.take.toFixed(2)} s.`),
  );
  if (loud.length > 0) throw new LessonCutError(loud);
  return {sources: moved, plan, splices};
}

export async function produceLesson(options: LessonOptions, stages: Partial<LessonStages> = {}): Promise<LessonResult> {
  const run: LessonStages = {checkMusic, mixTrack, renderLesson, renderLessonStills, renderLessonThumbnail, muxShort, verifyShort, ...stages};
  const stage = (name: string): void => options.onStage?.(name);
  const {config, language, lessonId} = options;
  const lesson = findLesson(lessonId);
  const topics = options.topics && options.topics.length > 0 ? [...options.topics] : lesson.topics;
  const own = topics.length === lesson.topics.length && topics.every((topic, index) => topic === lesson.topics[index]);
  const narrated = options.voice === 'cached';
  const out = lessonPaths(lessonId, !narrated ? 'preview' : own ? 'final' : 'trial');
  const brand = brandFor(config, language);

  // Everything that can refuse the lesson does, before anything is decoded, written or rendered.
  stage('storyboards');
  const chapters = loadChapters(topics, options);
  // A storyboard made two chapters of (a trial) says what it says once.
  const warnings = [...new Set(chapters.flatMap((chapter) => chapter.warnings.map((warning) => `${chapter.storyboard.topicId}: ${warning}`)))];
  for (const chapter of chapters) {
    if (chapter.storyboard.scenes.some((scene) => scene.narration[language] === undefined)) {
      throw new Error(`Storyboard "${chapter.storyboard.topicId}" has no ${LANGUAGE_INFO[language].name} narration (narration.${language}).`);
    }
  }
  stage('takes');
  const found = narrated ? findTakes(chapters, options) : null;
  const music = config.audio.music;
  if (music !== 'none' && music !== 'pad') await run.checkMusic(path.isAbsolute(music) ? music : path.join(PATHS.root, music));

  // Each chapter's take played and laid out as its Short plays and lays it out; for a preview, the estimate of it.
  const takes: Array<ChapterTake | null> = [];
  for (const [index, chapter] of chapters.entries()) {
    const take = found?.[index];
    if (!take) {
      takes.push(null);
      continue;
    }
    // At its voice's tempo and its ending at the ending's, as its Short plays it: the audio stretched, and every time of its alignment with it.
    const script = buildNarrationScript(chapter.storyboard, language);
    const ending = endingFrom(chapter.storyboard);
    const played = await playNarration(take.take, script, {tempo: take.voiceTempo, ...(ending !== null ? {ending: {tempo: take.endingTempo, scene: ending}} : {})});
    if (played.warning !== undefined) warnings.push(`${chapter.storyboard.topicId}: ${played.warning}`);
    const fitted = timingFromAlignment(script, played.alignment, played.samples.length / SAMPLE_RATE, played.samples, FORMATS.short3);
    if (fitted.approximate) warnings.push(`${chapter.storyboard.topicId}: the voice model changed some characters of the script, so cue timings were interpolated and may be slightly off.`);
    takes.push({
      key: take.key,
      folder: shown(path.dirname(take.take.audioFile)),
      characters: take.characters,
      samples: await applyTempo(played.samples, fitted.timeline.tempo),
      voiceTempo: played.tempo,
      ...(played.ending !== undefined ? {endingTempo: played.ending.tempo} : {}),
      tempo: fitted.timeline.tempo,
      approximate: fitted.approximate,
      source: {storyboard: chapter.storyboard, timing: fitted.timing, plan: fitted.timeline},
    });
  }
  // Every place a chapter joins its take to something else than the take has there is silent in the take, the cut
  // moved into the silence of its pause where its Short's plan put it on a sound, or nothing is made.
  const {sources, plan, splices} = placeSplices(
    chapters.map((chapter, index) => takes[index]?.source ?? {storyboard: chapter.storyboard, ...estimateTake(chapter.storyboard, language, narrationPacing(config, chapter.storyboard, language))}),
    takes,
  );
  for (const [index, list] of splices.entries()) {
    for (const splice of list) {
      if (splice.moved) warnings.push(`${plan.chapters[index]!.topicId}: the cut ${splice.why} is at ${splice.take.toFixed(2)} s of its take, not at ${splice.moved.from.toFixed(2)} s as its Short's plan has it, where the take is at ${splice.moved.peakDb.toFixed(0)} dBFS.`);
    }
  }
  const lessons = loadLessons();
  const episodes = chapters.map((chapter) => lessonEpisode(lessons, chapter.storyboard.topicId));
  // Its chapters' clips measured, as a Short's are: a looping clip loops, a short one holds its last frame.
  const props = lessonWithClipFrames(lessonProps(plan, sources, {lessonId, title: lesson.title, brand, episodes}));
  warnings.push(...carriedDifferently(plan, props, chapters, sources));

  if (options.frames && options.frames.length > 0) {
    stage('stills');
    const frames = options.frames.map((frame) => Math.min(Math.max(0, Math.round(frame)), plan.length.frames - 1));
    const stills = await run.renderLessonStills(props, frames, out.stills);
    // And its thumbnail, a picture too, with the frames: drawn from the props alone, as the finished lesson's is.
    const thumbnail = await run.renderLessonThumbnail(props, path.join(out.stills, 'thumbnail.png'));
    return {video: null, captions: null, post: null, thumbnail, report: null, stills, plan, warnings};
  }

  fs.mkdirSync(out.dir, {recursive: true});
  // A run that stops halfway must not leave the files of the last one looking like its result. The report goes first.
  for (const file of [out.report, out.video, out.captions, out.post, out.thumbnail]) fs.rmSync(file, {force: true});

  stage('voice');
  const voice = new Float32Array(plan.length.samples);
  plan.chapters.forEach((chapter, index) => {
    const take = takes[index];
    if (take) placeVoice(voice, take.samples, {placements: lessonPlacements(chapter)});
  });
  if (narrated) {
    // Every kept scene has to be heard where it is said, and the voice has to last to the last word, before a bed hides it.
    const scenes = plan.chapters.flatMap((chapter) => chapter.timing.scenes.map((scene) => ({start: scene.start + chapter.from / FPS, end: scene.end + chapter.from / FPS})));
    const problem = voiceTrackProblem(voice, scenes);
    if (problem !== null) throw new Error(`The voice of the lesson is incomplete: ${problem}. Nothing was rendered.`);
  }
  writeWav(out.voice, [voice]);

  stage('mix');
  const bed = musicFor(config, lessonId, plan.length.samples, out.music);
  let mix: MixReport | null = null;
  if (!narrated && bed === null) writeWav(out.mix, [new Float32Array(plan.length.samples), new Float32Array(plan.length.samples)]);
  else {
    mix = await run.mixTrack({voice: out.voice, music: bed, musicGainDb: config.audio.musicGainDb, targetLufs: config.audio.targetLufs, output: out.mix, totalSamples: plan.length.samples});
    if (mix.normalization !== 'linear') warnings.push('Loudness had to be set with dynamic compression instead of a plain gain; check the mix by ear.');
  }

  let captions: string | null = null;
  let drawn = props;
  if (narrated) {
    // A line comes up as its voice comes back after a pause: the pauses of each chapter's own stretch of the voice.
    const pauses = plan.chapters.map((chapter) => voicePauses(voice.subarray(chapter.from * (SAMPLE_RATE / FPS), (chapter.from + chapter.durationInFrames) * (SAMPLE_RATE / FPS))));
    fs.writeFileSync(out.captions, srtText(lessonCues(plan, pauses)));
    captions = out.captions;
    // And a caption page burned into a chapter's board comes up with it.
    drawn = lessonWithClipFrames(lessonProps(plan, sources, {lessonId, title: lesson.title, brand, episodes, pauses}));
  }

  stage('render');
  fs.writeFileSync(out.props, JSON.stringify(drawn));
  await run.renderLesson(drawn, out.silentVideo, {
    concurrency: options.concurrency ?? null,
    onProgress: options.onRenderProgress ? (progress) => options.onRenderProgress?.(progress.progress) : undefined,
  });

  stage('mux');
  await run.muxShort(out.silentVideo, out.mix, out.video, plan.length);

  stage('verify');
  // Held to the frames planned for it, its frame and its cap; a voiced lesson to its loudness and sound to its end too.
  const verify = await run.verifyShort(out.video, {deep: narrated, format: 'lesson', frames: plan.length.frames});

  // Its thumbnail: drawn from the props alone, the same with a voice or without one.
  stage('thumbnail');
  const thumbnail = await run.renderLessonThumbnail(drawn, out.thumbnail);

  const marks = chapterMarks(plan);
  const chapterList = chapterListProblem(marks, plan.length.seconds);
  if (chapterList !== null) warnings.push(`YouTube will make no chapters of this video: ${chapterList}.`);
  const clone = chapters.some((chapter) => speaksInClone(config, chapter.storyboard, language));
  fs.writeFileSync(
    out.post,
    lessonPostText({
      lesson,
      own,
      language,
      marks,
      chapters,
      episodes,
      seconds: plan.length.seconds,
      clone,
      narrated,
      captions: captions ? path.basename(captions) : null,
      thumbnail: path.basename(thumbnail),
    }),
  );

  const report: LessonReport = {
    lessonId,
    title: lesson.title,
    language,
    format: 'lesson',
    voice: options.voice,
    topics,
    ownTopics: own,
    frames: plan.length.frames,
    seconds: plan.length.seconds,
    template: brand.template,
    chapters: plan.chapters.map((chapter, index) => {
      const take = takes[index];
      return {
        number: chapter.number,
        topicId: chapter.topicId,
        title: chapter.title,
        storyboard: shown(chapters[index]!.file),
        storyboardSha256: chapters[index]!.sha256,
        card: chapter.card ? {from: chapter.card.from, frames: chapter.card.durationInFrames} : null,
        from: chapter.from,
        frames: chapter.durationInFrames,
        startSeconds: marks[index]!.seconds,
        kept: chapter.kept,
        dropped: chapter.dropped,
        take: take ? {key: take.key, folder: take.folder, characters: take.characters, ...(take.voiceTempo !== 1 ? {voiceTempo: take.voiceTempo} : {}), ...(take.endingTempo !== undefined ? {endingTempo: take.endingTempo} : {}), tempo: take.tempo, approximate: take.approximate} : null,
        splices: splices[index]!.map((splice) => ({
          take: Number(splice.take.toFixed(3)),
          why: splice.why,
          peakDb: Number(splice.peakDb.toFixed(1)),
          ...(splice.moved ? {moved: {from: Number(splice.moved.from.toFixed(3)), peakDb: Number(splice.moved.peakDb.toFixed(1))}} : {}),
        })),
      };
    }),
    verify,
    mix,
    warnings,
    videoSha256: sha256File(out.video),
    captions: captions ? path.basename(captions) : null,
    post: path.basename(out.post),
    thumbnail: path.basename(thumbnail),
  };
  fs.writeFileSync(out.report, JSON.stringify(report, null, 2));
  if (!verify.ok) throw new Error(`The finished lesson failed verification and must not be published:\n${formatReport(verify)}`);
  return {video: out.video, captions, post: out.post, thumbnail, report, stills: [], plan, warnings};
}

/** What the post text of a lesson is written from. */
type PostInput = {
  lesson: Lesson;
  /** Whether it is made of the lesson's own topics: only then is the lesson's own YouTube text about it. */
  own: boolean;
  language: Language;
  marks: ReturnType<typeof chapterMarks>;
  chapters: readonly LoadedChapter[];
  episodes: ReadonlyArray<number | null>;
  seconds: number;
  clone: boolean;
  narrated: boolean;
  captions: string | null;
  /** The file name of its thumbnail, written beside it. */
  thumbnail: string;
};

/**
 * The post text of a lesson, as the daily delivery writes a Short's: its title, its description with the chapter
 * list, its tags, and what to set when uploading it by hand: the altered content label first (Yes when the voice is a
 * clone), its subtitles, that it is widescreen (1920x1080), a regular YouTube video, its thumbnail and its end screen.
 */
export function lessonPostText(input: PostInput): string {
  const meta = buildLessonMetadata(
    {
      title: input.lesson.title,
      ...(input.own && input.lesson.youtube?.[input.language] ? {youtube: input.lesson.youtube[input.language]} : {}),
      chapters: input.marks.map((mark, index) => ({...mark, storyboard: input.chapters[index]!.storyboard})),
      episodes: input.episodes,
    },
    input.language,
  );
  const minutes = `${Math.floor(input.seconds / 60)}:${String(Math.floor(input.seconds % 60)).padStart(2, '0')}`;
  const chapterList = chapterListProblem(input.marks, input.seconds);
  const size = `${FORMATS.lesson.width}x${FORMATS.lesson.height}`;
  const endScreen = FORMATS.lesson.endScreenSeconds ?? 0;
  const upload = input.narrated
    ? [
        `- Altered content: ${input.clone ? 'Yes (the voice is an AI clone of yours). Set it under "Altered content" in the Details step.' : 'No.'}`,
        `- Subtitles: upload the .srt file with the same name${input.captions ? ` (${LANGUAGE_INFO[input.language].name})` : ''}.`,
        '- Audience: not made for kids.',
        // Widescreen, and over 3 minutes: an ordinary video, which YouTube plays full frame on computers and TVs.
        `- It is ${minutes} long and widescreen (${size}), a regular YouTube video, not a Short.`,
        `- Chapters: YouTube makes them from the times in the description${chapterList === null ? '' : ` (not for this one: ${chapterList})`}.`,
        `- Thumbnail: upload ${input.thumbnail} (1280x720) under "Thumbnail" in the Details step.`,
        `- End screen: in the Video elements step, add an end screen (a "Video" or "Best for viewer" box and a "Subscribe" box) over the last ${endScreen} seconds, and place the boxes in the right half of the frame: the lesson keeps it clear for them.`,
        ...(input.own ? [] : ['- This lesson was made of other topics than its own (--topics): a trial, not the lesson to post.']),
      ]
    : ['- This is a preview without a voice. It is not for upload.'];
  return `TITLE\n${meta.title}\n\nDESCRIPTION\n${meta.description}\n\nTAGS\n${meta.tags.join(', ')}\n\nWHEN YOU UPLOAD\n${upload.join('\n')}\n`;
}
