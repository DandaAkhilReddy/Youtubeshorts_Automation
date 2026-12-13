/**
 * Storyboard + voice timing -> the exact frame numbers the renderer draws from.
 *
 * Everything the composition needs is computed here, once, in plain data. The
 * React components only ever ask "what does frame N look like", which keeps
 * rendering deterministic.
 */
import type {Brand} from './brand';
import {FPS, MIN_SCENE_PRE_ROLL_S, SCENE_HOLD_S, SCENE_PRE_ROLL_S, TOTAL_FRAMES, framesFromSeconds} from './constants';
import type {FormatId} from './format';
import type {Language} from './languages';
import type {
  AnyScene,
  AnyStoryboard,
  DiagramStep,
  DiagramVisual,
  LogStep,
  LogVisual,
  Part,
  RingStep,
  RingVisual,
  SceneRole,
  SequenceVisual,
} from './storyboard';
import {formatOf, videoLengthOf, type SceneTiming, type TimedWord, type VoiceTiming} from './timing';

/**
 * A step with its cue replaced by a frame number relative to the start of its scene.
 *
 * Resolved steps are in the order they happen, which need not be the order the
 * author wrote them in. `listed` is where the author wrote the step, so that
 * whatever is said about a step can point at the right line of the storyboard.
 * Steps built by hand may leave it out: they count as listed in the order given.
 */
export type WithFrame<T> = T extends unknown ? Omit<T, 'at'> & {frame: number; listed?: number} : never;

export type ResolvedDiagram = Omit<DiagramVisual, 'steps'> & {steps: Array<WithFrame<DiagramStep>>};
export type ResolvedSequence = Omit<SequenceVisual, 'messages'> & {
  messages: Array<WithFrame<SequenceVisual['messages'][number]>>;
};
export type ResolvedRing = Omit<RingVisual, 'steps'> & {steps: Array<WithFrame<RingStep>>};
export type ResolvedLog = Omit<LogVisual, 'steps'> & {steps: Array<WithFrame<LogStep>>};
export type ResolvedVisual = ResolvedDiagram | ResolvedSequence | ResolvedRing | ResolvedLog;

export type ResolvedScene = {
  id: string;
  /** First frame of the scene on the video timeline. */
  from: number;
  durationInFrames: number;
  /** Frames, relative to `from`, between which this scene's narration is spoken. */
  speechStart: number;
  speechEnd: number;
  visual: ResolvedVisual;
  /** What the scene is for in the template of a 3-minute Short. A scene of a 59-second Short has none. */
  role?: SceneRole;
  /** The part a scene of a 3-minute Short belongs to, by its id in the props' `parts`, when it names one. */
  part?: string;
};

export type CaptionWord = {text: string; from: number; to: number};
export type CaptionPage = {from: number; to: number; words: CaptionWord[]};

/** Input props of the `Short` composition. Plain JSON. */
/** How big a subscribe animation is: "small" for a few seconds in the strip under the stage, "full" over the end of a video. */
export type SubscribeSize = 'small' | 'full';

/** A stretch of a video in which the subscribe animation plays: from its first frame, for how long, and how big. */
export type SubscribeWindow = {from: number; durationInFrames: number; size: SubscribeSize};

export type RenderProps = {
  topicId: string;
  language: Language;
  title: string;
  kicker: string | null;
  /** Opening stake line, or null for none. */
  hook: string | null;
  /** Position in the series, shown as "#012". Null hides it. */
  episode: number | null;
  scenes: ResolvedScene[];
  /** Frame at which the narration ends and the end card appears. */
  voiceEndFrame: number;
  /** Subtitle pages; empty unless the brand asks for burned-in captions. */
  captions: CaptionPage[];
  brand: Brand;
  /** Audio to play in Remotion Studio previews. Final renders are muted and get audio muxed in. */
  audioSrc: string | null;
  /**
   * Where the subscribe animation plays, if anywhere. Absent or empty, nothing is drawn and nothing else changes:
   * the 59-second Shorts never ask for it. A "small" one takes the strip under the stage for its window. A
   * 3-minute Short has one over the speech of its `subscribe` scene, small, and one over the speech of its
   * `outro`, full.
   */
  subscribe?: SubscribeWindow[];
  /**
   * The shape of the video, for every format but the 59-second Short (`shapeOf` in src/core/format.ts): its
   * format, the size of its frame and its length in frames. A 59-second Short has none of the four, as its props
   * had none before there were formats, and is 1080x1920 and 1770 frames.
   */
  format?: FormatId;
  width?: number;
  height?: number;
  durationInFrames?: number;
  /** The numbered parts of a 3-minute Short, in order. Its scenes say which they belong to (`ResolvedScene.part`). */
  parts?: Part[];
};

/** Shortest scene the layout will produce, so a transition always has room. */
const MIN_SCENE_FRAMES = FPS;

/**
 * How long a step needs on screen to be noticed. In every scene but the last, a
 * step cued on the closing words is brought forward to leave it this much time
 * before the next scene takes over; firing a little early beats not being seen.
 */
export const LATE_STEP_FRAMES = 24;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/**
 * Second at which a scene's picture takes over from the one before it. The
 * pause between two scenes belongs to the new diagram, which uses it to build
 * itself; but the scene before is not replaced the instant its last word ends.
 */
export function sceneStartSeconds(timing: VoiceTiming, index: number): number {
  if (index === 0) return 0;
  const firstWord = timing.scenes[index]!.start;
  const previousEnd = timing.scenes[index - 1]!.end;
  const wanted = Math.max(previousEnd + SCENE_HOLD_S, firstWord - SCENE_PRE_ROLL_S);
  return Math.max(0, Math.min(wanted, firstWord - MIN_SCENE_PRE_ROLL_S));
}

function sceneStarts(timing: VoiceTiming, totalFrames: number): number[] {
  const count = timing.scenes.length;
  const starts: number[] = [];
  for (let i = 0; i < count; i++) {
    const wanted = framesFromSeconds(sceneStartSeconds(timing, i));
    const earliest = i === 0 ? 0 : starts[i - 1]! + MIN_SCENE_FRAMES;
    const latest = totalFrames - (count - i) * MIN_SCENE_FRAMES;
    starts.push(clamp(wanted, earliest, Math.max(earliest, latest)));
  }
  return starts;
}

function resolveAt(at: string, sceneTiming: SceneTiming, toFrame: (seconds: number) => number, where: string): number {
  if (at === '@start') return 0;
  if (at === '@end') return toFrame(sceneTiming.end);
  const pct = /^@(\d+)%$/.exec(at);
  if (pct) {
    const fraction = Number(pct[1]) / 100;
    return toFrame(sceneTiming.start + fraction * (sceneTiming.end - sceneTiming.start));
  }
  const seconds = sceneTiming.cueTimes[at];
  if (seconds === undefined) {
    throw new Error(`${where}: cue "${at}" has no timing. Does the narration contain a {${at}} marker?`);
  }
  return toFrame(seconds);
}

function withFrames<T extends {at: string}>(
  steps: readonly T[],
  sceneTiming: SceneTiming,
  toFrame: (seconds: number) => number,
  where: string,
): Array<WithFrame<T>> {
  return steps
    .map((s, index) => {
      const {at, ...rest} = s;
      return {step: {...rest, frame: resolveAt(at, sceneTiming, toFrame, `${where}[${index}]`), listed: index}, index};
    })
    .sort((a, b) => a.step.frame - b.step.frame || a.index - b.index)
    .map((entry) => entry.step as unknown as WithFrame<T>);
}

function resolveVisual(scene: AnyScene, sceneTiming: SceneTiming, toFrame: (seconds: number) => number): ResolvedVisual {
  const where = `scene "${scene.id}"`;
  const visual = scene.visual;
  switch (visual.type) {
    case 'diagram':
      return {...visual, steps: withFrames(visual.steps ?? [], sceneTiming, toFrame, where)};
    case 'sequence':
      return {...visual, messages: withFrames(visual.messages, sceneTiming, toFrame, where)};
    case 'ring':
      return {...visual, steps: withFrames(visual.steps ?? [], sceneTiming, toFrame, where)};
    case 'log':
      return {...visual, steps: withFrames(visual.steps ?? [], sceneTiming, toFrame, where)};
  }
}

const CAPTION_MAX_WORDS = 3;
const CAPTION_MAX_CHARS = 18;
const CAPTION_HOLD_FRAMES = 8;

/** A word with no letter or digit in it, such as a full stop, an ellipsis, a dash or a question mark typed after a space. */
const WORDLESS = /^[^\p{L}\p{N}]+$/u;
/** Of those, the ones that open what comes after them: an opening bracket or quotation mark, a currency sign. */
const OPENING = /^[\p{Ps}\p{Pi}\p{Sc}]+$/u;

/**
 * The words of a scene as its caption pages hold them. A word with no letter or digit in it is written onto the word
 * before it, as if it had been typed without the space ("है ।" is shown as "है।", "goes ..." as "goes..."), or onto
 * the word after it when it opens the scene or opens what follows ("(", "₹"). On its own it would be a page of
 * nothing but punctuation, or a mark highlighted as if it were said. Never across a scene: a scene with nothing but
 * such words shows no caption.
 *
 * `glue` is what goes between a mark and its word: nothing on a page, a space in the caption track (src/core/srt.ts),
 * which keeps the mark with its word but reads exactly as the narration was typed ("It works — until").
 */
export function captionWords(words: readonly TimedWord[], glue = ''): TimedWord[] {
  const joined: TimedWord[] = [];
  /** Marks waiting for the word after them, in the order they came. */
  let waiting: TimedWord[] = [];
  for (const word of words) {
    const previous = joined[joined.length - 1];
    if (!WORDLESS.test(word.text)) {
      joined.push({text: [...waiting, word].map((part) => part.text).join(glue), start: word.start, end: word.end});
      waiting = [];
    } else if (previous && waiting.length === 0 && !OPENING.test(word.text)) {
      joined[joined.length - 1] = {...previous, text: previous.text + glue + word.text, end: Math.max(previous.end, word.end)};
    } else {
      waiting.push(word);
    }
  }
  // Marks at the end with no word after them close the word before them.
  const last = joined[joined.length - 1];
  if (last && waiting.length > 0) {
    joined[joined.length - 1] = {...last, text: [last, ...waiting].map((part) => part.text).join(glue), end: Math.max(last.end, ...waiting.map((mark) => mark.end))};
  }
  return joined;
}

/** Group words into short subtitle pages that never straddle two scenes, nor outlast the video (`totalFrames`: a 59-second Short's unless given). */
export function buildCaptionPages(timing: VoiceTiming, totalFrames: number = TOTAL_FRAMES): CaptionPage[] {
  const pages: CaptionPage[] = [];
  for (const scene of timing.scenes) {
    let current: CaptionWord[] = [];
    let chars = 0;
    const flush = (): void => {
      if (current.length === 0) return;
      pages.push({from: current[0]!.from, to: current[current.length - 1]!.to + CAPTION_HOLD_FRAMES, words: current});
      current = [];
      chars = 0;
    };
    for (const word of captionWords(scene.words)) {
      const length = Array.from(word.text).length;
      if (current.length >= CAPTION_MAX_WORDS || (current.length > 0 && chars + length > CAPTION_MAX_CHARS)) flush();
      const from = framesFromSeconds(word.start);
      current.push({text: word.text, from, to: Math.max(from + 1, framesFromSeconds(word.end))});
      chars += length + 1;
      if (/[.?!।,;:]$/u.test(word.text)) flush();
    }
    flush();
  }
  // A page never outlives the start of the next one.
  for (let i = 0; i < pages.length - 1; i++) {
    pages[i]!.to = Math.min(pages[i]!.to, pages[i + 1]!.from);
  }
  return pages.map((page) => ({...page, to: Math.min(page.to, totalFrames)}));
}

export type ResolveOptions = {
  brand: Brand;
  episode?: number | null;
  audioSrc?: string | null;
};

/**
 * The stretches of a 3-minute Short in which its subscribe animation plays: over the speech of its `subscribe`
 * scene, small, in the strip under the stage, and over the speech of its `outro`, full.
 */
function subscribeWindows(scenes: readonly ResolvedScene[]): SubscribeWindow[] {
  return scenes.flatMap((scene): SubscribeWindow[] => {
    if (scene.role !== 'subscribe' && scene.role !== 'outro') return [];
    return [{from: scene.from + scene.speechStart, durationInFrames: Math.max(0, scene.speechEnd - scene.speechStart), size: scene.role === 'outro' ? 'full' : 'small'}];
  });
}

export function resolveStoryboard(storyboard: AnyStoryboard, timing: VoiceTiming, options: ResolveOptions): RenderProps {
  if (timing.scenes.length !== storyboard.scenes.length) {
    throw new Error(
      `Timing has ${timing.scenes.length} scenes but storyboard "${storyboard.topicId}" has ${storyboard.scenes.length}. ` +
        'The voice take is stale; regenerate it.',
    );
  }

  // How long this video is: 1770 frames for a 59-second Short, and for a format that fits its narration, what the timing says.
  const format = formatOf(storyboard);
  const totalFrames = videoLengthOf(timing, format).frames;
  const starts = sceneStarts(timing, totalFrames);
  const scenes: ResolvedScene[] = storyboard.scenes.map((scene, index) => {
    const from = starts[index]!;
    const end = index + 1 < starts.length ? starts[index + 1]! : totalFrames;
    const durationInFrames = end - from;
    const sceneTiming = timing.scenes[index]!;
    const toFrame = (seconds: number): number => clamp(framesFromSeconds(seconds) - from, 0, durationInFrames - 1);
    // The last scene holds until the video ends, so its steps may fire on its final words.
    const isLast = index === storyboard.scenes.length - 1;
    const lastStepFrame = isLast ? durationInFrames - 1 : Math.max(0, durationInFrames - 1 - LATE_STEP_FRAMES);
    const toStepFrame = (seconds: number): number => Math.min(toFrame(seconds), lastStepFrame);
    return {
      id: scene.id,
      from,
      durationInFrames,
      speechStart: toFrame(sceneTiming.start),
      speechEnd: toFrame(sceneTiming.end),
      visual: resolveVisual(scene, sceneTiming, toStepFrame),
      // What a scene of a 3-minute Short is for, and its part. A scene of a 59-second Short says neither.
      ...('role' in scene ? {role: scene.role, ...(scene.part !== undefined ? {part: scene.part} : {})} : {}),
    };
  });

  const lastTiming = timing.scenes[timing.scenes.length - 1]!;
  const props: RenderProps = {
    topicId: storyboard.topicId,
    language: timing.language,
    title: storyboard.title,
    kicker: storyboard.kicker ?? null,
    hook: storyboard.hook ?? null,
    episode: options.episode ?? null,
    scenes,
    voiceEndFrame: clamp(framesFromSeconds(lastTiming.end), 0, totalFrames - 1),
    captions: options.brand.burnCaptions ? buildCaptionPages(timing, totalFrames) : [],
    brand: options.brand,
    audioSrc: options.audioSrc ?? null,
  };
  // The props of a 59-second Short are, key for key, what they were before there were formats: nothing downstream
  // of them (the renderer, a saved props.json, a test that fingerprints them) can tell the difference.
  if (storyboard.schemaVersion === 1) return props;
  return {...props, format: format.id, width: format.width, height: format.height, durationInFrames: totalFrames, parts: storyboard.parts, subscribe: subscribeWindows(scenes)};
}
