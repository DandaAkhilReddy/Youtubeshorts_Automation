/**
 * The lesson: the long widescreen video of a day (1920x1080, a regular YouTube video), in which the day's 3-minute Shorts are played one after another as
 * its chapters, topic by topic, with the voice they were recorded with.
 *
 * A chapter is its Short with three kinds of scene left out where the lesson would say them twice. The `subscribe`
 * line stays in the first chapter only, so the ask is heard once about fifty seconds in, and once at the very end; the
 * `next` line and the `outro` stay in the last chapter only, since each chapter's hook asks back the question the
 * chapter before it ended on. Everything a chapter keeps is where its Short has it, relative to its words: the take
 * is cut between scenes, where the Short's own plan cuts it (in the pause between two scenes, never inside a word),
 * and what follows a scene left out moves up by exactly the stretch of the take that scene had.
 *
 * Between two chapters there is a card of two seconds with no voice, which names the chapter that follows. Every
 * chapter but the last ends a breath after its last word (`CHAPTER_TAIL_S`), on a whole second, so that every card,
 * and so every chapter's start on YouTube's chapter list, is a whole second of the video, to the frame; the last ends
 * a Short's tail after its close, as its Short does.
 *
 * How long the lesson is, and where each chapter and card goes in it, is worked out here, once (`planLesson`), to a
 * whole number of frames: the voice, the mix, the picture, the captions, the chapter list and the gate all take it
 * from here. Pure, and no Node APIs: the composition that draws a lesson is bundled into the browser with it.
 */
import type {Brand} from './brand';
import {FPS} from './constants';
import {FORMATS, lengthOf, longestLength, shortestLength, type VideoLength} from './format';
import type {Language} from './languages';
import {resolveStoryboard, type RenderProps} from './resolve';
import {buildCues, type Pause, type SrtCue} from './srt';
import type {SceneRole, StoryboardV2} from './storyboard';
import type {SceneTiming, TimelinePlan, VoiceTiming} from './timing';

export const LESSON = FORMATS.lesson;

/** How long the card between two chapters is: two seconds, a whole number of them. */
export const CARD_FRAMES = 2 * FPS;

/**
 * How long a chapter before a card goes on after its last word, at least: a breath, then its board is wiped for the
 * card, on the next whole second. The card is the pause between two chapters, so a chapter does not hold its last
 * picture still for the tail a Short ends on (`tailSeconds` of the format), which the last chapter keeps for its close.
 */
export const CHAPTER_TAIL_S = 0.8;

/** How long the lesson ends calm for YouTube's end screen, in frames (`endScreenSeconds` of the format). */
export const END_SCREEN_FRAMES = Math.round((LESSON.endScreenSeconds ?? 0) * FPS);

/** How long after the last word of the lesson its end screen starts, in seconds: Dr. Punch finishes his line first. */
export const END_SCREEN_AFTER_VOICE_S = 0.5;

/**
 * The frame of the last chapter (from its first) from which the lesson's end screen starts: the first whole frame at
 * or after `END_SCREEN_AFTER_VOICE_S` past its last word, the outro's last. The end screen is never over anything that
 * is said: the chapter holds its last picture (and the bed plays on) for `END_SCREEN_FRAMES` after it, so the cast is
 * on screen for every word, and the picture held for YouTube's end screen is all after the voice.
 */
export const endScreenFrom = (timing: VoiceTiming): number => Math.ceil((timing.scenes[timing.scenes.length - 1]!.end + END_SCREEN_AFTER_VOICE_S) * FPS - 1e-6);

/** The least a chapter of YouTube's chapter list may last, in seconds. A chapter of a lesson is far longer. */
export const YOUTUBE_CHAPTER_LEAST_S = 10;

/**
 * Whether a chapter keeps a scene of its Short: every scene but the subscribe line after the first chapter, and the
 * next line and the outro before the last. `chapter` counts from 0.
 */
export function keepsScene(role: SceneRole, chapter: number, chapters: number): boolean {
  if (role === 'subscribe') return chapter === 0;
  if (role === 'next' || role === 'outro') return chapter === chapters - 1;
  return true;
}

/** A Short, as one chapter of a lesson is made from it: its storyboard, and its take as its own video lays it out. */
export type ChapterSource = {
  storyboard: StoryboardV2;
  /** The timing of its narration on its own timeline: from its recorded take, or an estimate for a preview. */
  timing: VoiceTiming;
  /** Where each scene's stretch of the take sits on that timeline (`TimelinePlan`), one per scene. */
  plan: Pick<TimelinePlan, 'placements'>;
};

type Placement = TimelinePlan['placements'][number];

/** A Short's timing and its take cut to the scenes a chapter keeps, on the chapter's own timeline. */
export type CutChapter = {
  /** The timing of the scenes kept, as their words are said in the chapter, in seconds from its first frame. */
  timing: VoiceTiming;
  /** Where each kept scene's stretch of the take goes in the chapter, in the same seconds. */
  placements: Placement[];
};

/**
 * Cut a Short's timeline to the scenes `keeps` says, and close it up. A scene left out takes with it the stretch of
 * the take its own plan gave it, from the cut in the pause before it to the cut in the pause after it, so that what
 * comes after moves up by exactly that stretch: its words, its cues and the stretch of take it is said in alike.
 * Nothing kept moves against its words.
 */
export function cutChapter(timing: VoiceTiming, plan: Pick<TimelinePlan, 'placements'>, keeps: readonly boolean[]): CutChapter {
  const count = timing.scenes.length;
  if (plan.placements.length !== count || keeps.length !== count) {
    throw new Error(`A chapter is cut from a timing of ${count} scenes with one placement and one choice for each, not ${plan.placements.length} and ${keeps.length}`);
  }
  if (!keeps.some(Boolean)) throw new Error('A chapter keeps at least one scene of its Short');
  const scenes: SceneTiming[] = [];
  const placements: Placement[] = [];
  /** Seconds of the Short's timeline left out before the scene at hand. */
  let removed = 0;
  timing.scenes.forEach((scene, index) => {
    const placement = plan.placements[index]!;
    if (!keeps[index]) {
      // A scene left out takes the stretch from its own start to the next one's: its piece of the take, and any
      // pause a plan put between the two.
      const next = plan.placements[index + 1];
      removed += next ? next.timelineStart - placement.timelineStart : placement.sourceEnd - placement.sourceStart;
      return;
    }
    const moved = (seconds: number): number => seconds - removed;
    scenes.push({
      start: moved(scene.start),
      end: moved(scene.end),
      cueTimes: Object.fromEntries(Object.entries(scene.cueTimes).map(([id, seconds]) => [id, moved(seconds)])),
      words: scene.words.map((word) => ({...word, start: moved(word.start), end: moved(word.end)})),
    });
    placements.push({...placement, timelineStart: moved(placement.timelineStart)});
  });
  return {timing: {...timing, scenes}, placements};
}

/** One chapter of a lesson, where the lesson has it. Frames are frames of the lesson unless they say otherwise. */
export type PlannedChapter = {
  /** Its place in the lesson, from 1: the number its card and the chapter list show. */
  number: number;
  topicId: string;
  /** What its card and the chapter list call it: its Short's title. */
  title: string;
  /** The card that names it, before it: none before the first chapter. */
  card: {from: number; durationInFrames: number} | null;
  /** Its first frame, after its card, and how many frames it has. */
  from: number;
  durationInFrames: number;
  /** For each scene of its storyboard, whether the chapter keeps it. */
  keeps: boolean[];
  /** The ids of the scenes it keeps and of those it leaves out, each in the order of the storyboard. */
  kept: string[];
  dropped: string[];
  /** Its kept scenes' timing and their stretches of the take, in seconds from the chapter's first frame. */
  timing: VoiceTiming;
  /** Each ends where the chapter ends at the latest: nothing of one chapter's voice is heard in the next. */
  placements: Placement[];
};

export type LessonPlan = {
  chapters: PlannedChapter[];
  /** How long the lesson is: its chapters and its cards, a whole number of frames. */
  length: VideoLength;
};

/** A lesson that would run past the cap of its format. */
export class LessonTooLongError extends Error {
  constructor(readonly frames: number) {
    super(`The lesson would be ${(frames / FPS).toFixed(1)} s long, and a lesson is at most ${LESSON.length.kind === 'fitted' ? LESSON.length.maxSeconds : 0} s. Make it of fewer or shorter chapters.`);
    this.name = 'LessonTooLongError';
  }
}

/**
 * Where everything goes in a lesson made of these Shorts, in this order. Each chapter keeps the scenes `keepsScene`
 * says, cut and closed up as `cutChapter` does, and lasts from the lead-in before its first word (the lesson format's,
 * which is the Short's) to a tail after its last: `CHAPTER_TAIL_S` rounded up to a whole second for every chapter but
 * the last, and the Short's own tail for the last, which is held on its outro's picture until `END_SCREEN_FRAMES` after
 * `endScreenFrom`, half a second past its last word: the end screen goes over nothing that is said. A card of `CARD_FRAMES` goes before every chapter but the first.
 */
export function planLesson(sources: readonly ChapterSource[]): LessonPlan {
  if (sources.length === 0) throw new Error('A lesson has at least one chapter');
  const language = sources[0]!.timing.language;
  let cursor = 0;
  const chapters = sources.map((source, index): PlannedChapter => {
    const {storyboard} = source;
    if (source.timing.language !== language) throw new Error(`Every chapter of a lesson is in one language: "${storyboard.topicId}" is in ${source.timing.language}, the first in ${language}`);
    if (source.timing.scenes.length !== storyboard.scenes.length) {
      throw new Error(`The timing of "${storyboard.topicId}" has ${source.timing.scenes.length} scenes and its storyboard ${storyboard.scenes.length}: the take is of other words`);
    }
    const keeps = storyboard.scenes.map((scene) => keepsScene(scene.role, index, sources.length));
    const cut = cutChapter(source.timing, source.plan, keeps);
    const last = index === sources.length - 1;
    // As `videoLength` fits a video to its narration: the first whole frame at or after a tail past its last word.
    // Before a card, a breath of a tail, and the first whole second after it.
    const lastWord = cut.timing.scenes[cut.timing.scenes.length - 1]!.end;
    const ends = (tail: number): number => Math.ceil((lastWord + tail) * FPS - 1e-6);
    const durationInFrames = last ? Math.max(ends(LESSON.tailSeconds), endScreenFrom(cut.timing) + END_SCREEN_FRAMES) : Math.ceil(ends(CHAPTER_TAIL_S) / FPS) * FPS;
    const card = index === 0 ? null : {from: cursor, durationInFrames: CARD_FRAMES};
    if (card) cursor += card.durationInFrames;
    const from = cursor;
    cursor += durationInFrames;
    // Nothing of a chapter's take is laid past its end, even where the pause after its last scene is long.
    const end = durationInFrames / FPS;
    const placements = cut.placements
      .filter((placement) => placement.timelineStart < end)
      .map((placement) => (placement.timelineStart + (placement.sourceEnd - placement.sourceStart) > end ? {...placement, sourceEnd: placement.sourceStart + (end - placement.timelineStart)} : placement));
    return {
      number: index + 1,
      topicId: storyboard.topicId,
      title: storyboard.title,
      card,
      from,
      durationInFrames,
      keeps,
      kept: storyboard.scenes.filter((_, scene) => keeps[scene]).map((scene) => scene.id),
      dropped: storyboard.scenes.filter((_, scene) => !keeps[scene]).map((scene) => scene.id),
      timing: cut.timing,
      placements,
    };
  });
  if (cursor > longestLength(LESSON).frames) throw new LessonTooLongError(cursor);
  if (cursor < shortestLength(LESSON).frames) throw new Error(`The lesson would be ${(cursor / FPS).toFixed(1)} s long; a lesson is at least ${shortestLength(LESSON).seconds} s`);
  return {chapters, length: lengthOf(cursor)};
}

/** A place where a chapter cuts its take and joins it to something else than what follows in the take. */
export type ChapterSplice = {
  /** Where the take is cut, in seconds of the take as its plan laid it out (`ChapterSource.plan`). */
  take: number;
  /** What the cut is for: the scenes left out there, or the end of the chapter. */
  why: string;
  /**
   * Which cut of its Short's own plan it is: the one between scene `boundary - 1` and scene `boundary`, where the
   * plan ends the one stretch of take and starts the next. Null for a cut in the pause after a chapter's last scene,
   * where the chapter ends while its take goes on, which its Short's plan has no cut at.
   */
  boundary: number | null;
};

/**
 * Where a chapter cuts its take with something else before or after the cut than the take has there: on either side
 * of the scenes it leaves out, and where it ends while its take goes on. Its Short plays its take through at every
 * one of these places, so only the lesson can cut a sound short there, and the lesson is made only where the take
 * is silent at all of them (src/pipeline/lesson.ts). The Short's own first and last cuts are not among them.
 */
export function chapterSplices(chapter: PlannedChapter, source: ChapterSource): ChapterSplice[] {
  const ids = source.storyboard.scenes.map((scene) => scene.id);
  const own = source.plan.placements;
  const kept = chapter.keeps.flatMap((keep, index) => (keep ? [index] : []));
  const leftOut = (from: number, to: number): string => `where it leaves out ${ids.slice(from, to).map((id) => `"${id}"`).join(', ')}`;
  const splices: ChapterSplice[] = [];
  chapter.placements.forEach((placement, at) => {
    const scene = kept[at]!;
    const before = at === 0 ? -1 : kept[at - 1]!;
    if (scene - before <= 1) return;
    // Scenes left out before this one: the take is cut after the scene before them, and again where this one starts.
    if (at > 0) splices.push({take: chapter.placements[at - 1]!.sourceEnd, why: leftOut(before + 1, scene), boundary: before + 1});
    splices.push({take: placement.sourceStart, why: leftOut(before + 1, scene), boundary: scene});
  });
  const last = chapter.placements.length - 1;
  const scene = kept[last]!;
  const placement = chapter.placements[last]!;
  // Its own cut after the scene, unless the chapter ends before it: then the chapter's end is the cut.
  const whole = Math.abs(placement.sourceEnd - own[scene]!.sourceEnd) <= 1e-9;
  if (scene < own.length - 1) splices.push({take: placement.sourceEnd, why: leftOut(scene + 1, own.length), boundary: whole ? scene + 1 : null});
  else if (!whole && placement.sourceEnd < own[scene]!.sourceEnd) splices.push({take: placement.sourceEnd, why: 'where the chapter ends while its take goes on', boundary: null});
  return splices;
}

/**
 * Where a splice may be moved to in its take, in seconds of the take as its plan laid it out: the pause it is in,
 * from the start of the last word before it to the start of the first word after it, as its Short's timing has them
 * (the take's alignment), and for a chapter that ends while its take goes on, from the start of its last word to where
 * it ends now. Always holds the splice where it is.
 *
 * From the start of the last word, not its end, because the alignment lags the voice at a pause: it can put the last
 * word of a scene after it was said, over the pause that follows, and the next scene's first word a little after it
 * starts (src/tts/played.ts `PAUSE_SEARCH_S`). In the English take of mcp-call-network as played, "chips" is aligned
 * to end at 52.95 s and "If" to start at 53.03 s, but the voice falls silent at 52.67 s and says "If" from about
 * 52.97 s: the gap the alignment leaves is the start of "If", and so is the cut its Short's plan makes in it. Never past
 * the start of the first word after it.
 */
export function spliceWindow(source: ChapterSource, splice: ChapterSplice): {from: number; to: number} {
  const {placements} = source.plan;
  const scenes = source.timing.scenes;
  /** A time of the Short's timeline in its take, by the stretch of take scene `index` is said in. */
  const inTake = (index: number, seconds: number): number => placements[index]!.sourceStart + (seconds - placements[index]!.timelineStart);
  const before =
    splice.boundary !== null
      ? splice.boundary - 1
      : Math.max(
          0,
          placements.findIndex((placement) => placement.sourceStart <= splice.take && splice.take <= placement.sourceEnd + 1e-9),
        );
  const scene = scenes[before]!;
  const lastWord = scene.words.at(-1);
  const from = inTake(before, Math.max(scene.start, lastWord?.start ?? scene.start));
  const to = splice.boundary !== null && splice.boundary < scenes.length ? inTake(splice.boundary, scenes[splice.boundary]!.start) : splice.take;
  return {from: Math.min(from, splice.take), to: Math.max(to, splice.take)};
}

/**
 * A Short's plan with some of its own cuts moved (`boundary` as `ChapterSplice` names one, to `take`, in seconds of
 * the take), and its timing with them. Moving the cut between scenes `k - 1` and `k` ends the stretch of take of the
 * one and starts the other's there, and moves where the other's starts on the timeline by as much, so that every word,
 * cue and scene keeps its place against the audio it is said in: nothing on the timeline moves but that cut. A time of
 * either scene that falls outside its stretch now is held to its edge, as `takeToTimeline` holds it.
 */
export function moveCuts(source: ChapterSource, moves: ReadonlyArray<{boundary: number; take: number}>): ChapterSource {
  if (moves.length === 0) return source;
  const placements = source.plan.placements.map((placement) => ({...placement}));
  const touched = new Set<number>();
  for (const {boundary, take} of moves) {
    const before = placements[boundary - 1];
    const after = placements[boundary];
    if (!before || !after) throw new Error(`A Short of ${placements.length} scenes has no cut before scene ${boundary}`);
    if (take < before.sourceStart || take > after.sourceEnd) throw new Error(`The cut before scene ${boundary} cannot move to ${take.toFixed(3)} s, outside the stretches of take of the scenes either side of it`);
    const by = take - after.sourceStart;
    before.sourceEnd = take;
    after.sourceStart = take;
    after.timelineStart += by;
    touched.add(boundary - 1).add(boundary);
  }
  const scenes = source.timing.scenes.map((scene, index) => {
    if (!touched.has(index)) return scene;
    const placement = placements[index]!;
    const from = placement.timelineStart;
    const to = placement.timelineStart + (placement.sourceEnd - placement.sourceStart);
    const held = (seconds: number): number => Math.min(Math.max(seconds, from), to);
    return {
      start: held(scene.start),
      end: held(scene.end),
      cueTimes: Object.fromEntries(Object.entries(scene.cueTimes).map(([id, seconds]) => [id, held(seconds)])),
      words: scene.words.map((word) => ({...word, start: held(word.start), end: Math.max(held(word.start), held(word.end))})),
    };
  });
  return {...source, timing: {...source.timing, scenes}, plan: {...source.plan, placements}};
}

/** Where a chapter's stretches of take go in the whole lesson: its own placements, moved to its first frame. */
export const lessonPlacements = (chapter: PlannedChapter): Placement[] =>
  chapter.placements.map((placement) => ({...placement, timelineStart: placement.timelineStart + chapter.from / FPS}));

/** Where each chapter starts, in whole seconds of the lesson, and what it is called: its card's first frame, or 0. */
export function chapterMarks(plan: LessonPlan): Array<{seconds: number; title: string}> {
  return plan.chapters.map((chapter) => {
    const frame = chapter.card ? chapter.card.from : chapter.from;
    if (frame % FPS !== 0) throw new Error(`Chapter ${chapter.number} starts at frame ${frame}, which is not on a whole second`);
    return {seconds: frame / FPS, title: chapter.title};
  });
}

/** A time of a lesson as YouTube's chapter list reads it: "0:00", "2:47", "1:02:05". */
export function chapterStamp(seconds: number): string {
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * The caption track of a lesson: each chapter's cues as its Short's caption track would have them for the scenes it
 * keeps (src/core/srt.ts, with the pauses of the chapter's own voice), moved to where the chapter starts. A scene left
 * out has no cue, and no cue of one chapter stays up into the card after it.
 */
export function lessonCues(plan: LessonPlan, pauses: ReadonlyArray<readonly Pause[]> = []): SrtCue[] {
  return plan.chapters.flatMap((chapter, index) => {
    const offset = chapter.from / FPS;
    return buildCues(chapter.timing, pauses[index] ?? [], chapter.durationInFrames / FPS).map((cue) => ({...cue, start: cue.start + offset, end: cue.end + offset}));
  });
}

/** A chapter as the composition draws it: where it is, and its Short's board as that chapter of it. */
export type LessonChapterProps = Pick<PlannedChapter, 'number' | 'topicId' | 'title' | 'card' | 'from' | 'durationInFrames'> & {
  /** Its Short, resolved as that chapter of it: the scenes it keeps, at frames from the chapter's first frame. */
  video: RenderProps;
};

/** Input props of the `Lesson` composition. Plain JSON. */
export type LessonProps = {
  format: 'lesson';
  width: number;
  height: number;
  durationInFrames: number;
  lessonId: string;
  /** The lesson's title. */
  title: string;
  language: Language;
  brand: Brand;
  chapters: LessonChapterProps[];
  /** Audio to play in Remotion Studio previews. Final renders are muted and get audio muxed in. */
  audioSrc: string | null;
};

export type LessonPropsOptions = {
  lessonId: string;
  title: string;
  brand: Brand;
  /** The episode number of each chapter's Short, by its place in the lesson, where it has one. */
  episodes?: ReadonlyArray<number | null>;
  audioSrc?: string | null;
  /** The pauses of each chapter's own stretch of the voice, by its place, as `lessonCues` takes them: its burned-in caption pages come up with its cues. */
  pauses?: ReadonlyArray<readonly Pause[]>;
};

/**
 * The props a lesson is drawn from: for each chapter, its Short resolved as that chapter (`resolveStoryboard` with
 * the scenes the chapter keeps, its timing on the chapter's timeline and the chapter's length), so that what its board
 * draws is what its Short draws, scene by scene, cue by cue.
 */
export function lessonProps(plan: LessonPlan, sources: readonly ChapterSource[], options: LessonPropsOptions): LessonProps {
  if (sources.length !== plan.chapters.length) throw new Error(`A plan of ${plan.chapters.length} chapters is drawn from as many Shorts, not ${sources.length}`);
  return {
    format: 'lesson',
    width: LESSON.width,
    height: LESSON.height,
    durationInFrames: plan.length.frames,
    lessonId: options.lessonId,
    title: options.title,
    language: plan.chapters[0]!.timing.language,
    brand: options.brand,
    chapters: plan.chapters.map((chapter, index) => {
      const {storyboard} = sources[index]!;
      const kept: StoryboardV2 = {...storyboard, scenes: storyboard.scenes.filter((_, scene) => chapter.keeps[scene])};
      return {
        number: chapter.number,
        topicId: chapter.topicId,
        title: chapter.title,
        card: chapter.card,
        from: chapter.from,
        durationInFrames: chapter.durationInFrames,
        video: resolveStoryboard(kept, chapter.timing, {brand: options.brand, episode: options.episodes?.[index] ?? null, frames: chapter.durationInFrames, pauses: options.pauses?.[index] ?? []}),
      };
    }),
    audioSrc: options.audioSrc ?? null,
  };
}
