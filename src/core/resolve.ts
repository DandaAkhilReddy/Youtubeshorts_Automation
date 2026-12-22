/**
 * Storyboard + voice timing -> the exact frame numbers the renderer draws from.
 *
 * Everything the composition needs is computed here, once, in plain data. The
 * React components only ever ask "what does frame N look like", which keeps
 * rendering deterministic.
 */
import type {Brand} from './brand';
import {FPS, MIN_SCENE_PRE_ROLL_S, SCENE_HOLD_S, SCENE_PRE_ROLL_S, TOTAL_FRAMES, framesFromSeconds} from './constants';
import {burnsCaptions, drawsCast, type FormatId} from './format';
import type {Language} from './languages';
import {arrowRef, declaredArrow, isBigWord, sameCast, standingAtEnd, writtenAtEnd} from './build';
import type {
  AnyScene,
  AnyStoryboard,
  CodeStep,
  CodeVisual,
  ColorName,
  DiagramStepV2,
  DiagramVisual,
  DiagramVisualV2,
  LogStep,
  LogVisual,
  Part,
  RingStep,
  RingVisual,
  SceneRole,
  SequenceVisual,
  Storyboard,
  StoryboardV2,
} from './storyboard';
import {splitWords} from './narration';
import {ENDS_CLAUSE, heardFrom, joinPauses, type Pause} from './pauses';
import {scenePhotoOf, type ScenePhoto} from './photo';
import {formatOf, videoLengthOf, type SceneTiming, type TimedWord, type VoiceTiming} from './timing';
import {keyedWords, questionSpan, writeAlong, type CueGuide, type TimedWriting} from './written';

/**
 * A step with its cue replaced by a frame number relative to the start of its scene.
 *
 * Resolved steps are in the order they happen, which need not be the order the
 * author wrote them in. `listed` is where the author wrote the step, so that
 * whatever is said about a step can point at the right line of the storyboard.
 * Steps built by hand may leave it out: they count as listed in the order given.
 */
export type WithFrame<T> = T extends unknown ? Omit<T, 'at'> & {frame: number; listed?: number} : never;

/**
 * A number that counts up on a box: from where to where, the unit written after it, and how many decimals it is
 * written with (`decimals`; whole numbers when there is none).
 */
export type Counting = {from: number; to: number; unit: string; decimals?: number};

/**
 * A count written as a box's second line (`"where": "sub"` in the storyboard): a reading, such as a stopwatch's. Its
 * hand goes once round for every `turn` of the reading.
 */
export type Reading = Counting & {turn: number};

/** A number of a count as it is written: with its decimals, or whole, and its unit straight after it. */
export const countFigure = (value: number, count: Pick<Counting, 'unit' | 'decimals'>): string =>
  `${count.decimals === undefined ? Math.round(value) : value.toFixed(count.decimals)}${count.unit}`;

/** A resolved step of a 3-minute Short's diagram as its author wrote it (a message may travel locked, a box be stamped). */
type DiagramStepAt = WithFrame<DiagramStepV2>;

/**
 * How long each move of a diagram ("style 2") takes to reach its landing, in frames: a dropped box falls, a plug's
 * line grows into its socket, a snapping arrow strains before it breaks. Each lands on its cue word, so it starts that
 * much early, but never before its scene does.
 */
export const MOVE_LEAD = {drop: 10, plug: 12, snap: 5} as const;
export type Move = keyof typeof MOVE_LEAD;

/**
 * A move of style 2 as it is resolved: `frame` is its cue, the word it lands on, and `lead` how many frames before it it
 * starts, `MOVE_LEAD` or all of the scene before the cue when that is less. A scene run early (carry.ts) keeps it.
 */
export type ResolvedMove = Extract<DiagramStepAt, {do: Move}> & {lead?: number};

/**
 * A step of a resolved diagram. A `count` step of a 3-minute Short is resolved to the badge it is drawn as: the
 * badge of its box, saying what the count ends on (which is what places and sizes it), with `count` for the drawing
 * code to run the number up to it. A count written as the box's second line stays a `count`, with its `Reading`.
 */
export type ResolvedDiagramStep =
  | Exclude<DiagramStepAt, {do: 'badge' | 'count' | 'note' | Move}>
  | (Extract<DiagramStepAt, {do: 'badge'}> & {count?: Counting})
  | ResolvedReading
  | ResolvedNote
  | ResolvedMove;

/**
 * A word of a speech bubble (`bubble: "speech"`) and how many frames after its cue the voice says it. The offset is
 * kept, not the frame, so that a scene run early (carry.ts), whose cue moves, writes its words with it.
 */
export type BubbleWord = {text: string; after: number};

/** A note as it is resolved: a speech bubble says when each of its words is written. */
export type ResolvedNote = Extract<DiagramStepAt, {do: 'note'}> & {words?: BubbleWord[]};

/** The most a speech bubble's words are written over, in seconds from its cue: a sentence said at the voice's pace. */
export const BUBBLE_SPEECH_S = 6;
/** A word that ends a sentence: on a full stop, a question or exclamation mark, a danda or an ellipsis. */
const SENTENCE_END = /[.?!\u0964\u2026]["'\u201D\u2019)]*$/u;

/** A count resolved as the reading its box's second line shows: what it reads, and when. */
export type ResolvedReading = {do: 'count'; id: string; color?: ColorName; frame: number; listed?: number; count: Reading};

/**
 * A picture of a storyboard of "style 2" (`"style": 2`, opt-in) says so: what only that style draws, or how it changes,
 * is told by it (scenes/transition.ts, kit/NodeCard.tsx and so on). A picture of any other storyboard has no such key.
 */
export type Styled = {style?: 2};

export type ResolvedDiagram = Omit<DiagramVisualV2, 'steps' | 'build'> & Styled & {
  steps: ResolvedDiagramStep[];
  /**
   * True for a diagram of a 3-minute Short that is built as it is explained: nothing is on its stage until a step
   * names it (src/core/build.ts), except what the scene before left standing in the same picture, `kept`.
   */
  build?: boolean;
  /** For a diagram that is built: the boxes, groups and arrows ("from>to") that stand on its stage as it starts. */
  kept?: string[];
  /**
   * The boxes still waiting for an answer as the scene starts (`start`), and those still waiting as it ends, whose
   * answer comes in a later scene (`end`): a box waits from when a message of its own lands until a message reaches
   * it, if one ever does (`waitsOf`). Left out when no box waits.
   */
  waiting?: {start: string[]; end: string[]};
};
export type ResolvedSequence = Omit<SequenceVisual, 'messages'> & Styled & {
  messages: Array<WithFrame<SequenceVisual['messages'][number]>>;
};
export type ResolvedRing = Omit<RingVisual, 'steps'> & Styled & {steps: Array<WithFrame<RingStep>>};
export type ResolvedLog = Omit<LogVisual, 'steps'> & Styled & {steps: Array<WithFrame<LogStep>>};
/** A card of an agenda or a recap: the part it is for, with its number and its title. */
export type ResolvedCard = {part: string; number: number; title: string};
/**
 * The agenda of a 3-minute Short, resolved: its cards, and as steps what happens to them, in the order it happens:
 * each card is drawn in (`card` is its place in `cards`), a tag with a cue of its own is written (`tag`; without
 * one it follows its title and has no step), and the highlighter is then pulled over all of them. A sweep the
 * storyboard gives no cue follows the last of these, and is `listed` nowhere.
 */
export type ResolvedAgenda = Styled & {
  type: 'agenda';
  cards: Array<ResolvedCard & {tag?: string}>;
  steps: Array<{frame: number; listed?: number; do: 'card' | 'tag'; card: number} | {frame: number; listed?: number; do: 'sweep'}>;
};
/**
 * The recap, resolved: the same cards, each with what to remember of it. Its steps: the cards are drawn in as the
 * scene starts (`cards`, which no cue is written for), each is ticked (`tick`), and a takeaway with a cue of its
 * own is written (`takeaway`; without one it follows its tick and has no step).
 */
export type ResolvedRecap = Styled & {
  type: 'recap';
  cards: Array<ResolvedCard & {takeaway: string}>;
  steps: Array<{frame: number; listed?: number; do: 'cards'} | {frame: number; listed?: number; do: 'tick' | 'takeaway'; card: number}>;
};
export type ResolvedCode = Omit<CodeVisual, 'steps'> & Styled & {
  steps: Array<WithFrame<CodeStep>>;
  /** What the scene before left on the same listing: the lines written in, and the lines the band is over. */
  kept?: {lines: number[]; mark: number[]};
};
/** A resolved picture of a 59-second Short: one of the four it has always had. */
export type ResolvedVisual = ResolvedDiagram | ResolvedSequence | ResolvedRing | ResolvedLog;
/**
 * A resolved picture of either format: those four, and the three only a 3-minute Short has. Every one of them but a
 * sequence has `steps`, each with the frame it happens at, so whatever asks when something happens in a scene asks
 * all of them the same way.
 */
export type AnyResolvedVisual = ResolvedVisual | ResolvedAgenda | ResolvedRecap | ResolvedCode;

/**
 * Without a cue of its own, the highlighter is pulled over an agenda this many frames after its last card starts
 * to be drawn: once that card is whole.
 */
export const AGENDA_SWEEP_AFTER = 30;

export type ResolvedScene<V = ResolvedVisual> = {
  id: string;
  /** First frame of the scene on the video timeline. */
  from: number;
  durationInFrames: number;
  /** Frames, relative to `from`, between which this scene's narration is spoken. */
  speechStart: number;
  speechEnd: number;
  visual: V;
  /** What the scene is for in the template of a 3-minute Short. A scene of a 59-second Short has none. */
  role?: SceneRole;
  /** The part a scene of a 3-minute Short belongs to, by its id in the props' `parts`, when it names one. */
  part?: string;
  /**
   * The photo behind a scene of a 3-minute Short (src/core/photo.ts), when it has one: drawn full frame under the
   * header and the cast, the scene's picture drawn over it as overlays. A scene without one has no key at all.
   */
  photo?: ScenePhoto;
};

export type CaptionWord = {text: string; from: number; to: number};
export type CaptionPage = {from: number; to: number; words: CaptionWord[]};

/** Input props of the `Short` composition. Plain JSON. */
/** How big a subscribe animation is: "small" for a few seconds in the strip under the stage, "full" over the end of a video. */
export type SubscribeSize = 'small' | 'full';

/** A stretch of a video in which the subscribe animation plays: from its first frame, for how long, and how big. */
export type SubscribeWindow = {
  from: number;
  durationInFrames: number;
  size: SubscribeSize;
  /**
   * The animation does not go at the end of its window: it stays as it is to the window's last frame. The closing
   * one of a 3-minute Short holds like this to the last frame of the video, since that format has no end card.
   */
  hold?: true;
  /**
   * Style 2: a full card keeps its top at least here, in px of the frame, under a case note that stays on over the
   * close. Set by the renderer's schedule (video/scenes/schedule.ts), never by the storyboard.
   */
  below?: number;
  /**
   * The frame of the window the button is pressed on, when the narration's word "subscribe" says where ("style 2").
   * Left out, the press comes where it always has (`tapFrame` in video/chrome/Subscribe.tsx).
   */
  tap?: number;
};

export type RenderProps<V = AnyResolvedVisual> = {
  topicId: string;
  language: Language;
  title: string;
  kicker: string | null;
  /** Opening stake line, or null for none. */
  hook: string | null;
  /** Position in the series, shown as "#012". Null hides it. */
  episode: number | null;
  scenes: Array<ResolvedScene<V>>;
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
   * 3-minute Short has one over the speech of its `subscribe` scene, small, and one from the first word of its
   * `outro` to its last frame, full.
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
  /**
   * The narration's words on the video's timeline, in seconds, as the take (or the estimate, for a silent preview)
   * times them: every scene's words in order, without those that start after the video's last frame. Present only
   * when the video draws the channel's cast (`drawsCast`), whose mouth and acting follow them. Absent otherwise, so
   * the props of every other video stay key for key what they were.
   */
  speech?: TimedWord[];
  /**
   * The loudness of the voice track, one character a frame (`encodeLevels` in src/video/cast/lipsync.ts), when the
   * video draws the cast and is made from a recorded take: the mouth then shuts exactly where the voice is silent.
   * Absent for a preview without a voice, whose mouth is timed from the words alone.
   */
  speechLevels?: string;
  /**
   * The sticky notes a 3-minute Short writes its case on, in the order they come (`CaseNote`): its question, written
   * as the hook asks it and again as the why scene asks it back, with the prescription of the recap; and the next
   * case's question. Left out when there is none, and always by a 59-second Short.
   */
  caseNotes?: CaseNote[];
  /** A 3-minute Short of "style 2" (`Styled`): its pictures say so too. */
  style?: 2;
};

/** A word of a case note, with the frame of the video at which the marker starts to write it. */
export type CaseWord = {
  text: string;
  frame: number;
  /** A word of the storyboard's `hookKey`, held in the accent colour. */
  key?: true;
};

/** A line of the prescription: one of the notes the recap would write in the strip, with the frame of the video its step is cued at. */
export type CaseLine = {text: string; frame: number; color?: ColorName};

/**
 * A sticky note a 3-minute Short writes on at the top of its stage (src/core/written.ts says what goes on it, and
 * src/video/chrome/caseNote.ts where it goes and how it is written). Its words are written as the voice says them.
 *
 * - `question`, `headline`: the hook's written question (`hook`), on from the first frame until "Here's how." ends.
 * - `question`, `asked`: the same question as the why scene asks it back, written again as it is said, on through the
 *   recap, where it grows into a prescription (`rx`): the recap's notes as its lines, ticked one by one, the doctor's
 *   signature, and a tick on the question.
 * - `next`: the next case's question, the note of the next scene, written as it is said under "NEXT CASE", on until the
 *   outro's subscribe card comes.
 */
export type CaseNote = {
  kind: 'question' | 'next';
  /** The frames of the video it is on the board: it is put on at `from`, and taken off from `to`. */
  from: number;
  to: number;
  /** "headline": written large, as a hook or a next case puts it; "asked": smaller, as the why scene asks it back. */
  size: 'headline' | 'asked';
  /** The words written on it, in order, each with the frame its marker starts. */
  words: CaseWord[];
  /**
   * The note is written whole as it lands (`hookWritten: "whole"`): each word's frame is when the voice says it, and a
   * highlighter runs under it then.
   */
  whole?: true;
  /** The prescription it grows into at the recap: the recap's first frame, and its lines in the order they are cued. */
  rx?: {from: number; lines: CaseLine[]};
};

/**
 * `RenderProps` by itself is the props of a video of either format: its scenes may draw any picture. These are the
 * props of a 59-second Short, whose scenes draw one of its four; `ResolvedScene` by itself is one of those scenes.
 */
export type ShortRenderProps = RenderProps<ResolvedVisual>;
export type AnyResolvedScene = ResolvedScene<AnyResolvedVisual>;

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

/** The second of the video `at` names in a scene: of its cue's word, or a share of the way through its narration. */
function atSeconds(at: string, sceneTiming: SceneTiming, where: string): number {
  if (at === '@start') return sceneTiming.start;
  if (at === '@end') return sceneTiming.end;
  const pct = /^@(\d+)%$/.exec(at);
  if (pct) {
    const fraction = Number(pct[1]) / 100;
    return sceneTiming.start + fraction * (sceneTiming.end - sceneTiming.start);
  }
  const seconds = sceneTiming.cueTimes[at];
  if (seconds === undefined) {
    throw new Error(`${where}: cue "${at}" has no timing. Does the narration contain a {${at}} marker?`);
  }
  return seconds;
}

function resolveAt(at: string, sceneTiming: SceneTiming, toFrame: (seconds: number) => number, where: string): number {
  return at === '@start' ? 0 : toFrame(atSeconds(at, sceneTiming, where));
}

/**
 * When each word of a speech bubble cued at `from` (seconds of the video) and frame `cued` is written: as the voice says
 * it, over the sentence that starts there (`writeAlong`). A narration that says none of them, such as a Hindi or Telugu
 * one, writes them evenly over that sentence.
 */
function bubbleWords(text: string, from: number, sceneTiming: SceneTiming, toFrame: (seconds: number) => number, cued: number): BubbleWord[] {
  const spoken = sceneTiming.words;
  const first = spoken.findIndex((word) => word.start >= from - 1e-3);
  const last = first < 0 ? undefined : (spoken.find((word, k) => k >= first && SENTENCE_END.test(word.text)) ?? spoken.at(-1));
  const to = Math.min(from + BUBBLE_SPEECH_S, Math.max(from, last?.end ?? from));
  return writeAlong(text, spoken, {from, to}).map((word) => ({text: word.text, after: Math.max(0, toFrame(word.at) - cued)}));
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

function resolveVisual(scene: AnyScene, sceneTiming: SceneTiming, toFrame: (seconds: number) => number, parts: readonly Part[]): AnyResolvedVisual {
  const where = `scene "${scene.id}"`;
  const visual = scene.visual;
  /** The cards of an agenda or a recap, each with the number and the title of its part. */
  const cardOf = (part: string, index: number): ResolvedCard => {
    const place = parts.findIndex((entry) => entry.id === part);
    return {part, number: (place < 0 ? index : place) + 1, title: parts[place]?.title ?? part};
  };
  /**
   * A step for each card that has the cue: the card's own (`first`), or the one of what is written under its title
   * (`second`), which not every card gives. `listed` is the step's place among the cues of the picture, as `cuedOf`
   * lists them: the cards' own first, then the others.
   */
  const cardSteps = <Do extends string>(cues: ReadonlyArray<string | undefined>, name: Do, listedFrom: number): Array<{frame: number; listed: number; do: Do; card: number}> => {
    let listed = listedFrom;
    return cues.flatMap((at, index) => (at === undefined ? [] : [{frame: resolveAt(at, sceneTiming, toFrame, `${where} card ${index + 1}`), listed: listed++, do: name, card: index}]));
  };
  /** Steps in the order they happen; two on one frame stay in the order they were made. */
  const inOrder = <T extends {frame: number}>(steps: T[]): T[] => steps.map((step, index) => ({step, index})).sort((a, b) => a.step.frame - b.step.frame || a.index - b.index).map((entry) => entry.step);
  switch (visual.type) {
    case 'diagram': {
      // A diagram of a 59-second Short is resolved as it always was, key for key.
      if (!('role' in scene)) return {...visual, steps: withFrames((visual as DiagramVisual).steps ?? [], sceneTiming, toFrame, where)} as ResolvedDiagram;
      const {build, steps, ...rest} = visual as DiagramVisualV2;
      const resolved = withFrames(steps ?? [], sceneTiming, toFrame, where).map((step): ResolvedDiagramStep => {
        if (step.do === 'drop' || step.do === 'plug' || step.do === 'snap') return {...step, lead: Math.min(MOVE_LEAD[step.do], step.frame)};
        // A speech bubble says its words as the voice does, from its cue.
        if (step.do === 'note' && step.bubble !== undefined) {
          const at = steps![step.listed!]!.at;
          return {...step, words: bubbleWords(step.text, atSeconds(at, sceneTiming, where), sceneTiming, toFrame, step.frame)};
        }
        if (step.do !== 'count') return step;
        const {do: _count, to, from, unit, decimals, where: place, turn, ...kept} = step;
        const count: Counting = {from: from ?? 0, to, unit: unit ?? '', ...(decimals !== undefined ? {decimals} : {})};
        // A reading on the second line stays a count; any other is drawn as the badge it ends on.
        if (place === 'sub') return {...kept, do: 'count', count: {...count, turn: turn ?? 1}};
        return {...kept, do: 'badge', text: countFigure(to, count), count};
      });
      // A teach scene is built as it is explained unless it says otherwise; any other scene only when it asks.
      return {...rest, steps: resolved, ...((build ?? scene.role === 'teach') ? {build: true} : {})};
    }
    case 'sequence':
      return {...visual, messages: withFrames(visual.messages, sceneTiming, toFrame, where)};
    case 'ring':
      return {...visual, steps: withFrames(visual.steps ?? [], sceneTiming, toFrame, where)};
    case 'log':
      return {...visual, steps: withFrames(visual.steps ?? [], sceneTiming, toFrame, where)};
    case 'agenda': {
      const drawn = cardSteps(visual.cards.map((card) => card.at), 'card', 0);
      const tags = cardSteps(visual.cards.map((card) => card.tagAt), 'tag', drawn.length);
      const last = Math.max(0, ...drawn.map((step) => step.frame), ...tags.map((step) => step.frame));
      // Uncued, the sweep follows the last card, and like any step leaves the scene time to show it.
      const sweep =
        visual.sweep !== undefined
          ? {frame: resolveAt(visual.sweep, sceneTiming, toFrame, `${where} sweep`), listed: drawn.length + tags.length, do: 'sweep' as const}
          : {frame: Math.max(last, Math.min(last + AGENDA_SWEEP_AFTER, toFrame(Number.MAX_SAFE_INTEGER))), do: 'sweep' as const};
      return {
        type: 'agenda',
        cards: visual.cards.map((card, index) => ({...cardOf(card.part, index), ...(card.tag !== undefined ? {tag: card.tag} : {})})),
        steps: inOrder([...drawn, ...tags, sweep]),
      };
    }
    case 'recap': {
      const ticks = cardSteps(visual.cards.map((card) => card.at), 'tick', 0);
      const takeaways = cardSteps(visual.cards.map((card) => card.takeawayAt), 'takeaway', ticks.length);
      return {
        type: 'recap',
        cards: visual.cards.map((card, index) => ({...cardOf(card.part, index), takeaway: card.takeaway})),
        // The cards are drawn in as the scene starts: that is its first step, and no cue is written for it.
        steps: inOrder([{frame: 0, do: 'cards' as const}, ...ticks, ...takeaways]),
      };
    }
    case 'code':
      return {...visual, steps: withFrames(visual.steps ?? [], sceneTiming, toFrame, where)};
  }
}

/**
 * What a diagram of style 2 takes over from another picture before it: the boxes that scene left standing that this one
 * declares too, as that one left them (the same kind, words and art; not one declared `hidden`, which is brought in
 * later), and the arrows between them that stood there. They glide over while the two pictures dissolve
 * (video/scenes/handover.ts), so this one starts with them.
 */
function handedOn(before: ResolvedDiagram, visual: ResolvedDiagram): string[] {
  const standing = new Set(standingAtEnd(before));
  /** How each box of the scene before looks as it ends: as declared, then as its `set` steps changed it. */
  const ends = new Map(before.nodes.map((node) => [node.id, {kind: node.kind, label: node.label, sub: node.sub}]));
  for (const step of before.steps) {
    if (step.do !== 'set') continue;
    const look = ends.get(step.id);
    if (look) ends.set(step.id, {kind: step.kind ?? look.kind, label: step.label ?? look.label, sub: step.sub ?? look.sub});
  }
  const boxes = visual.nodes.filter((node) => {
    const look = ends.get(node.id);
    const was = before.nodes.find((each) => each.id === node.id);
    return !node.hidden && standing.has(node.id) && look !== undefined && look.kind === node.kind && look.label === node.label && (look.sub ?? '') === (node.sub ?? '') && was?.art === node.art;
  });
  const ids = new Set(boxes.map((node) => node.id));
  const arrows = (visual.edges ?? []).filter((edge) => {
    const known = declaredArrow(before.edges, edge.from, edge.to);
    return !edge.hidden && ids.has(edge.from) && ids.has(edge.to) && known !== null && standing.has(known);
  });
  return [...ids, ...arrows.map((edge) => arrowRef(edge.from, edge.to))].sort();
}

/**
 * Hands each picture that goes on from the scene before what that scene left: a diagram that is built keeps the
 * boxes and arrows left standing when the scene before drew the same boxes in the same places, and a panel of code
 * keeps the lines written in and the band when the scene before showed the same listing. Otherwise both start empty,
 * but for a diagram of style 2, which takes over the boxes it shares with the one before (`handedOn`).
 */
function carriedOn(scenes: readonly AnyResolvedScene[], styled: boolean): AnyResolvedScene[] {
  const waits = waitsOf(scenes);
  const out: AnyResolvedScene[] = [];
  for (const scene of scenes) {
    const before = out[out.length - 1]?.visual;
    let visual = scene.visual;
    if (visual.type === 'diagram' && visual.build) {
      visual = {...visual, kept: before?.type !== 'diagram' ? [] : sameCast(before, visual) ? standingAtEnd(before) : styled ? handedOn(before, visual) : []};
    }
    const waiting = waits[out.length];
    if (visual.type === 'diagram' && waiting && (waiting.start.length > 0 || waiting.end.length > 0)) visual = {...visual, waiting};
    if (visual.type === 'code' && before?.type === 'code' && before.title === visual.title && JSON.stringify(before.lines) === JSON.stringify(visual.lines)) {
      visual = {...visual, kept: writtenAtEnd(before)};
    }
    out.push(visual === scene.visual ? scene : {...scene, visual});
  }
  return out;
}

/**
 * Which boxes of each diagram are waiting for an answer as it starts and as it ends. Over the whole video, a box
 * waits from a message of its own until a message reaches it, and only if one does: the customer who asks where
 * order 42 is in the second scene waits until the answer reaches them in the seventeenth, through every scene they
 * are drawn in. A message whose step says `wait: false` asks for nothing back, and starts no wait. Each message is
 * counted at its step, its arrows one after another: exact enough to say which scene a wait ends in. Every other
 * kind of scene changes nothing.
 */
export function waitsOf(scenes: readonly AnyResolvedScene[]): Array<{start: string[]; end: string[]} | null> {
  type Event = {scene: number; order: number; id: string; out: boolean};
  const events: Event[] = [];
  scenes.forEach((scene, index) => {
    if (scene.visual.type !== 'diagram') return;
    let order = 0;
    for (const step of [...scene.visual.steps].sort((a, b) => a.frame - b.frame)) {
      const paths = step.do === 'send' ? [step.path] : step.do === 'broadcast' ? step.to.map((to) => [step.from, to]) : [];
      const waits = (step.do === 'send' || step.do === 'broadcast') && step.wait !== false;
      for (const path of paths) {
        if (waits) events.push({scene: index, order, id: path[0]!, out: true});
        order++;
        for (const id of path.slice(1)) events.push({scene: index, order: order++, id, out: false});
      }
    }
  });
  // Waiting after an event: its last event was a message of its own, and a message reaches it later.
  const pendingAfter = (id: string, scene: number, order: number): boolean => {
    const mine = events.filter((event) => event.id === id);
    const before = mine.filter((event) => event.scene < scene || (event.scene === scene && event.order <= order));
    const last = before[before.length - 1];
    return last !== undefined && last.out && mine.some((event) => !event.out && (event.scene > last.scene || (event.scene === last.scene && event.order > last.order)));
  };
  return scenes.map((scene, index) => {
    if (scene.visual.type !== 'diagram') return null;
    const ids = scene.visual.nodes.map((node) => node.id);
    const start = ids.filter((id) => pendingAfter(id, index, -1));
    const end = ids.filter((id) => pendingAfter(id, index, Number.MAX_SAFE_INTEGER) && events.some((event) => event.id === id && !event.out && event.scene > index));
    return {start, end};
  });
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

/**
 * Group words into short subtitle pages that never straddle two scenes, nor outlast the video (`totalFrames`: a
 * 59-second Short's unless given).
 *
 * A page comes up when its first word is said: by the alignment, or, given the `pauses` of the voice track, when the
 * voice comes back after the pause before it, for a page that starts a scene or follows the end of a clause or a
 * sentence, exactly as a cue of the caption track does (`heardFrom`, `buildCues` in src/core/srt.ts). The alignment
 * can put such a word up to half a second after it is heard, and a page that waited for it would come up late, over
 * the voice of the word it holds.
 */
export function buildCaptionPages(timing: VoiceTiming, totalFrames: number = TOTAL_FRAMES, pauses: readonly Pause[] = []): CaptionPage[] {
  const pages: CaptionPage[] = [];
  const joined = joinPauses(pauses);
  /** The last word put on a page, and when the last page came up, in seconds. */
  let said: TimedWord | null = null;
  let lastStart = 0;
  for (const scene of timing.scenes) {
    let current: CaptionWord[] = [];
    let chars = 0;
    let opensScene = true;
    const flush = (): void => {
      if (current.length === 0) return;
      pages.push({from: current[0]!.from, to: current[current.length - 1]!.to + CAPTION_HOLD_FRAMES, words: current});
      current = [];
      chars = 0;
    };
    for (const word of captionWords(scene.words)) {
      const length = Array.from(word.text).length;
      if (current.length >= CAPTION_MAX_WORDS || (current.length > 0 && chars + length > CAPTION_MAX_CHARS)) flush();
      let start = word.start;
      if (current.length === 0) {
        // A scene always starts after a pause, whatever the one before ended with.
        const atPause = opensScene || said === null || ENDS_CLAUSE.test(said.text);
        start = atPause ? heardFrom(word, Math.max(said?.start ?? 0, lastStart), joined) : word.start;
        lastStart = Math.max(lastStart, start);
      }
      // A word is never lit before the one before it on its page.
      const from = Math.max(framesFromSeconds(start), current[current.length - 1]?.from ?? 0);
      current.push({text: word.text, from, to: Math.max(from + 1, framesFromSeconds(word.end))});
      chars += length + 1;
      said = word;
      opensScene = false;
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
  /**
   * How long the video is, in frames, when it is not what the storyboard's format makes of its timing: a 3-minute
   * Short played as a chapter of a lesson ends a tail after the last word it keeps, however short that leaves it
   * (src/core/lesson.ts). Only a storyboard of version 2 can be given one.
   */
  frames?: number;
  /**
   * The pauses of the voice track, in seconds on this video's timeline, where it has one: a burned-in caption page
   * that starts after a pause comes up when the voice comes back, as its cue in the caption track does
   * (`buildCaptionPages`). Without them a page comes up by the alignment.
   */
  pauses?: readonly Pause[];
};

/**
 * The stretches of a 3-minute Short in which its subscribe animation plays: over the speech of its `subscribe`
 * scene, small, in the strip under the stage, and from the first word of its `outro`, full. The closing one is
 * what the video ends on: it holds through the tail after the last word, to the last frame of its scene. With `said`,
 * the timing of a storyboard of style 2, each button is pressed on its narration's word "subscribe" (`onTheWord`).
 */
function subscribeWindows(scenes: readonly AnyResolvedScene[], said?: {timing: VoiceTiming; totalFrames: number}): SubscribeWindow[] {
  return scenes.flatMap((scene, index): SubscribeWindow[] => {
    let window: SubscribeWindow;
    if (scene.role === 'outro') window = {from: scene.from + scene.speechStart, durationInFrames: Math.max(0, scene.durationInFrames - scene.speechStart), size: 'full', hold: true};
    else if (scene.role === 'subscribe') window = {from: scene.from + scene.speechStart, durationInFrames: Math.max(0, scene.speechEnd - scene.speechStart), size: 'small'};
    else return [];
    const word = said?.timing.scenes[index]!.words.findLast((each) => SUBSCRIBE_WORD.test(each.text));
    return [word === undefined ? window : onTheWord(window, scene.from, framesFromSeconds(word.start), said!.totalFrames)];
  });
}

/**
 * The word of a narration that asks for the button: "subscribe", as a code-mixed narration writes it, or in its own
 * script. The ask ends both the lines that hold it, so the last one said is the one the button is pressed on.
 */
export const SUBSCRIBE_WORD = /^[^\p{L}]*(subscribe(?![a-z])|सब्स्?क्राइब|సబ్\u200c?స్క్రైబ్)/iu;

/**
 * When the narration says the word: the press is on it. The window keeps the frames it had; it opens earlier when the
 * word comes too soon for the hand to reach it (`lead`), never before its scene, and runs on after the press so that
 * the press is seen through (`tail`, and `least` of them at the very end of the video, where it cannot).
 */
export const SUBSCRIBE_TAP = {lead: 14, tail: 30, least: 22} as const;

function onTheWord(window: SubscribeWindow, sceneFrom: number, word: number, totalFrames: number): SubscribeWindow {
  const {lead, tail, least} = SUBSCRIBE_TAP;
  const from = Math.max(sceneFrom, Math.min(window.from, word - lead));
  const tap = Math.max(lead, word - from);
  const end = Math.min(totalFrames, Math.max(window.from + window.durationInFrames, from + tap + tail));
  return {...window, from, durationInFrames: end - from, tap: Math.max(lead, Math.min(tap, end - from - least))};
}

/**
 * The props a video is drawn from. Those of a 59-second storyboard hold only the four pictures it can have; those
 * of a 3-minute Short, or of a storyboard that may be either, any picture. The last signature repeats the first on
 * purpose: `ReturnType<typeof resolveStoryboard>` reads the last one, and has always meant the props of a 59-second
 * Short.
 */
export function resolveStoryboard(storyboard: Storyboard, timing: VoiceTiming, options: ResolveOptions): ShortRenderProps;
export function resolveStoryboard(storyboard: AnyStoryboard, timing: VoiceTiming, options: ResolveOptions): RenderProps;
export function resolveStoryboard(storyboard: Storyboard, timing: VoiceTiming, options: ResolveOptions): ShortRenderProps;
export function resolveStoryboard(storyboard: AnyStoryboard, timing: VoiceTiming, options: ResolveOptions): RenderProps {
  if (timing.scenes.length !== storyboard.scenes.length) {
    throw new Error(
      `Timing has ${timing.scenes.length} scenes but storyboard "${storyboard.topicId}" has ${storyboard.scenes.length}. ` +
        'The voice take is stale; regenerate it.',
    );
  }

  // How long this video is: 1770 frames for a 59-second Short, and for a format that fits its narration, what the
  // timing says, unless it is a chapter of a lesson, which is given its length.
  const format = formatOf(storyboard);
  if (options.frames !== undefined && (storyboard.schemaVersion !== 2 || !Number.isInteger(options.frames) || options.frames < 1)) {
    throw new Error(`Only a storyboard of version 2 can be given a length of its own, of a whole number of frames, not ${options.frames} (${storyboard.topicId})`);
  }
  const totalFrames = options.frames ?? videoLengthOf(timing, format).frames;
  const starts = sceneStarts(timing, totalFrames);
  // Only a video of a format that draws the cast is handed it: a 59-second Short made while the channel has a cast is
  // drawn from the props it always had.
  const cast = drawsCast(options.brand, format.id);
  const {cast: _cast, ...withoutCast} = options.brand;
  const brand = cast || options.brand.cast === undefined ? options.brand : withoutCast;
  const parts = storyboard.schemaVersion === 2 ? storyboard.parts : [];
  const resolved: AnyResolvedScene[] = storyboard.scenes.map((scene, index) => {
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
      visual: resolveVisual(scene, sceneTiming, toStepFrame, parts),
      // What a scene of a 3-minute Short is for, and its part. A scene of a 59-second Short says neither.
      ...('role' in scene ? {role: scene.role, ...(scene.part !== undefined ? {part: scene.part} : {})} : {}),
      ...photoOf(storyboard, index),
    };
  });

  // A storyboard of style 2 says so on every picture it draws.
  const styled = storyboard.schemaVersion === 2 && storyboard.style === 2;
  // Only a 3-minute Short has pictures that go on from the scene before by being handed what it left.
  const carriedOver = storyboard.schemaVersion === 2 ? carriedOn(resolved, styled) : resolved;
  const scenes = styled ? carriedOver.map((scene): AnyResolvedScene => ({...scene, visual: {...scene.visual, style: 2}})) : carriedOver;

  const lastTiming = timing.scenes[timing.scenes.length - 1]!;
  // The doctor's signature is written only on the prescription of a 3-minute Short: a 59-second Short's brand is
  // handed on without it.
  const {signature: _signature, ...look} = brand;
  const props: RenderProps = {
    topicId: storyboard.topicId,
    language: timing.language,
    title: storyboard.title,
    kicker: storyboard.kicker ?? null,
    hook: storyboard.hook ?? null,
    episode: options.episode ?? null,
    scenes,
    voiceEndFrame: clamp(framesFromSeconds(lastTiming.end), 0, totalFrames - 1),
    captions: burnsCaptions(options.brand, format.id) ? buildCaptionPages(timing, totalFrames, options.pauses ?? []) : [],
    brand: look,
    audioSrc: options.audioSrc ?? null,
  };
  // The props of a 59-second Short are, key for key, what they were before there were formats: nothing downstream
  // of them (the renderer, a saved props.json, a test that fingerprints them) can tell the difference.
  if (storyboard.schemaVersion === 1) return props;
  const caseNotes = caseNotesOf(storyboard, timing, scenes);
  return {
    ...props,
    brand,
    format: format.id,
    width: format.width,
    height: format.height,
    durationInFrames: totalFrames,
    parts: storyboard.parts,
    subscribe: subscribeWindows(scenes, styled ? {timing, totalFrames} : undefined),
    ...(styled ? {style: 2 as const} : {}),
    ...(caseNotes.length > 0 ? {caseNotes} : {}),
    // The words the cast's mouth follows, as long as the video is: a chapter of a lesson ends before its take does.
    ...(cast ? {speech: timing.scenes.flatMap((scene) => scene.words).filter((word) => word.start < totalFrames / FPS)} : {}),
  };
}

/** The key a resolved scene holds its photo under, or nothing for a scene without one (src/core/photo.ts). */
const photoOf = (storyboard: AnyStoryboard, index: number): {photo?: ScenePhoto} => {
  const photo = scenePhotoOf(storyboard, index);
  return photo ? {photo} : {};
};

/**
 * The case notes of a 3-minute Short (`CaseNote`), from its storyboard, its timing and its resolved scenes: the
 * hook's question, as the hook asks it; the same question as the why scene asks it back, which stays through the
 * recap and grows into the prescription of the recap's notes; and the next case, the note of the next scene. Each
 * comes only where its scene is: a chapter of a lesson that leaves the next scene out has no next case.
 */
export function caseNotesOf(storyboard: StoryboardV2, timing: VoiceTiming, scenes: readonly AnyResolvedScene[]): CaseNote[] {
  const notes: CaseNote[] = [];
  const at = (role: SceneRole): number => storyboard.scenes.findIndex((scene) => scene.role === role);
  const end = (index: number): number => scenes[index]!.from + scenes[index]!.durationInFrames;
  const question = storyboard.hook;
  /** The words of the hook's question held in the accent colour (`hookKey`), by their place in it. */
  const keyed = new Set(question !== undefined && storyboard.hookKey !== undefined ? keyedWords(question, storyboard.hookKey) : []);
  const inFrames = (written: readonly TimedWriting[]): CaseWord[] => written.map((word) => ({text: word.text, frame: framesFromSeconds(word.at)}));
  /** The words of the question as written, its key words marked. */
  const asQuestion = (words: CaseWord[]): CaseWord[] => words.map((word, index) => (keyed.has(index) ? {...word, key: true as const} : word));
  /**
   * What a diagram would write in the strip under the stage: its notes about no box, with the frame of the video each
   * is cued at. A big word is no such note: it is written over the middle of the stage.
   */
  const stripNotes = (index: number): CaseLine[] => {
    const {visual, from} = scenes[index]!;
    if (visual.type !== 'diagram') return [];
    return visual.steps.flatMap((step) => (step.do === 'note' && step.near === undefined && !isBigWord(step) ? [{text: step.text, frame: from + step.frame, ...(step.color ? {color: step.color} : {})}] : []));
  };
  /** The stretch of a scene's narration, in seconds of the video: its first word to its last. */
  const spokenSpan = (index: number): {from: number; to: number} => {
    const words = timing.scenes[index]!.words;
    const start = (scenes[index]!.from + scenes[index]!.speechStart) / FPS;
    return {from: words[0]?.start ?? start, to: words.at(-1)?.end ?? start};
  };
  /**
   * For a narration that says none of the written words (Hindi, Telugu): the scene's English narration and the cues
   * the narration drawn says, by which the line is written instead (`CueGuide` in src/core/written.ts).
   */
  const guideOf = (index: number, upTo: CueGuide['upTo'], from?: string): CueGuide | undefined =>
    timing.language === 'en' ? undefined : {source: storyboard.scenes[index]!.narration.en, times: timing.scenes[index]!.cueTimes, upTo, ...(from !== undefined ? {from} : {})};
  const hook = at('hook');
  if (question !== undefined && hook >= 0) {
    // Written as the hook asks it, and on until "Here's how." ends the hook.
    const words = timing.scenes[hook]!.words;
    notes.push({
      kind: 'question',
      size: 'headline',
      from: scenes[hook]!.from,
      to: scenes[hook]!.from + scenes[hook]!.speechEnd,
      words: asQuestion(inFrames(writeAlong(question, words, questionSpan(words), guideOf(hook, 'question')))),
      ...(storyboard.hookWritten === 'whole' ? {whole: true as const} : {}),
    });
  }
  const why = at('why');
  const recap = at('recap');
  let asked: CaseNote | null = null;
  if (question !== undefined && why >= 0) {
    asked = {
      kind: 'question',
      size: 'asked',
      from: scenes[why]!.from,
      to: end(why),
      words: asQuestion(inFrames(writeAlong(question, timing.scenes[why]!.words, spokenSpan(why), guideOf(why, 'all')))),
      // Style 2: a question the hook put on whole comes back whole, never typed out again.
      ...(storyboard.style === 2 && storyboard.hookWritten === 'whole' ? {whole: true as const} : {}),
    };
    notes.push(asked);
  }
  const lines = recap >= 0 ? stripNotes(recap) : [];
  if (lines.length > 0) {
    const rx = {from: scenes[recap]!.from, lines};
    if (asked && why === recap - 1) {
      // The question asked back stays on, and grows into the prescription.
      asked.to = end(recap);
      asked.rx = rx;
    } else {
      // Without a why scene just before it, the question is put on whole as the recap starts.
      const words = question === undefined ? [] : asQuestion(splitWords(question).map((word) => ({text: word.text, frame: scenes[recap]!.from})));
      notes.push({kind: 'question', size: 'asked', from: scenes[recap]!.from, to: end(recap), words, rx});
    }
  }
  const next = at('next');
  const asks = next >= 0 ? stripNotes(next)[0] : undefined;
  if (asks) {
    const outro = at('outro');
    // On until the outro's subscribe card comes over the stage, on the outro's first word.
    const to = outro >= 0 ? scenes[outro]!.from + scenes[outro]!.speechStart : end(next);
    const span = spokenSpan(next);
    // From its cue on. The cue is a whole frame, its word a time of the take: the frame it is rounded to can come up to
    // half a frame after the word starts, and the word its cue is on is still said from there.
    const cued = (asks.frame - 0.5) / FPS;
    // A narration that says none of its words is written by the next scene's cues, from the cue of its note on.
    const visual = storyboard.scenes[next]!.visual;
    const step = 'steps' in visual ? (visual.steps ?? []).find((entry) => entry.do === 'note' && !('near' in entry && entry.near !== undefined) && !isBigWord(entry) && entry.text === asks.text) : undefined;
    const cue = step === undefined || step.at === '@start' ? undefined : step.at;
    const guide = cue === undefined || !cue.startsWith('@') ? guideOf(next, 'all', cue) : undefined;
    notes.push({kind: 'next', size: 'headline', from: scenes[next]!.from, to, words: inFrames(writeAlong(asks.text, timing.scenes[next]!.words, {from: Math.min(span.to, cued), to: span.to}, guide))});
  }
  return notes;
}
