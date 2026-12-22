/**
 * What a diagram looks like at a given frame.
 *
 * `computeDiagramState` replays every step that has started by `frame` and
 * returns plain numbers (how visible, how bright, where each message is). It is a
 * pure function of its arguments, which is what makes renders deterministic and
 * lets any frame be drawn without having drawn the ones before it.
 */
import {isBigWord, keyOf, namedBy, withEnds} from '../../../core/build';
import {countFigure, type BubbleWord, type Counting, type Reading, type ResolvedDiagram} from '../../../core/resolve';
import {HARDWARE_KINDS, type Cargo, type ColorName, type Medium, type NodeArt, type NodeKind, type StampType} from '../../../core/storyboard';
import {bell, clamp01, cssEase, easeIn, easeInOut, easeOut, pop, popAt, ramp, shake, swell} from '../../kit/anim';
import {STEADY_TEMPO, type Tempo} from '../../templates';
import {againstArrow, pathHops, stepOrder, type StepOrder} from '../order';
import {COLOR_HEX, KIND_COLOR, theme} from '../../theme';
import {EXIT_FRAMES} from '../transition';
import {BIG_CARGO_RADIUS, CAMERA_LEAD, PLUG, SNAP, breakState, dropState, moveFrames, planMoves, plugPush, plugState, type BreakState, type DropMove, type DropState, type PlugMove, type PlugState, type SnapMove} from './moves';
import {ROUTE_PAD} from '../../kit/geometry';

/** Frames a message takes to cross one arrow. */
export const HOP_FRAMES = 16;
/** Fastest a message crosses one arrow, when its scene is about to end. */
export const MIN_HOP_FRAMES = 6;
/** Frames between two messages of the same burst. */
export const BURST_STAGGER = 5;
/**
 * A box or arrow that a message is about to use is on screen this long before
 * the message sets off: long enough for the box to pop in and the arrow to be
 * drawn, so a message never flies into empty space.
 */
export const REVEAL_LEAD = 20;
/** A message has arrived this many frames before its scene ends, just ahead of the fade-out. */
export const LATE_RESERVE = EXIT_FRAMES + 2;
/** Frames between two nodes popping in at the start of a scene. */
const ENTRANCE_STAGGER = 3;
/** How long a note stays up. */
const NOTE_FRAMES = 84;
/** A speech bubble stays at least this long after its last word is written. */
const BUBBLE_HOLD = 36;
/** How many frames a word of a speech bubble takes to be written in. */
export const BUBBLE_WORD_FRAMES = 4;
/** A big word (`big`): how long it takes to pop in, how long it is up before it leaves (1.2 s), and how long it takes to go. */
export const BIG_WORD_FRAMES = {pop: 6, hold: 36, leave: 8} as const;
const FADE = 8;

/**
 * How a stamp comes and goes, in frames: it comes in over `enter` (swelling to the size of a mark as `markSize` has
 * it), holds, and goes over `leave`. An open padlock is stamped closed, stands closed for `shut` frames once it is in
 * whole, and springs open over `opens`; stamped over a closed one already there, it springs open at once.
 */
export const STAMP = {enter: 8, leave: 8, shut: 4, opens: 6} as const;
/**
 * How long a box takes to be drawn again when a `set` changes its kind to or from a hardware kind (`HARDWARE_KINDS`),
 * on a board: the old symbol goes, the new one is drawn in.
 */
export const REDRAW_FRAMES = 12;
/** How far in a box has to be for a change of its kind to be drawn as the box drawn again: whole, to the eye. */
const WHOLE = 0.99;
const isHardware = (kind: NodeKind): boolean => (HARDWARE_KINDS as readonly NodeKind[]).includes(kind);
/** How long after a reading has stopped counting its slice of the dial keeps the count's colour, fading into the box's. */
export const READING_SETTLE = 20;
/** How long the crown of a stopwatch stays pressed when a reading starts. */
export const CROWN_PRESS = 6;

/** What a mark by a box is: a message's tick or cross, or a stamp, which also may be a closed or an open padlock. */
export type MarkType = 'ok' | 'fail' | StampType;

/**
 * The tick or cross a message leaves by a box, or the stamp that stays there. A stamp is `held` (it stands until a
 * `clear`, another stamp or "none"); an open padlock says how far its shackle has swung open (`open`, 0 to 1).
 */
export type MarkState = {type: MarkType; strength: number; held?: true; open?: number; big?: true};

/**
 * The dial of a box whose second line is a reading (a count written there): where its hand points (`reading`, in the
 * count's unit; once round every `turn`), where the count started (`from`), how much it is counting (`run`: 1 while
 * it counts, falling to 0 over `READING_SETTLE` frames after), the colour of the count, and how far its crown is
 * pressed (`press`, 1 for the first frames of a count).
 */
export type Dial = {reading: number; from: number; run: number; turn: number; color: string; press: number};

/**
 * What a box was before a `set` changed its kind, while it is drawn again (`REDRAW_FRAMES`): its kind, its text and the
 * colour it was drawn in, which it fades out in; and how far into that it is.
 */
export type Redraw = {kind: NodeKind; label: string; sub: string | undefined; color: string; elapsed: number};

export type NodeState = {
  id: string;
  kind: NodeKind;
  label: string;
  sub: string | undefined;
  color: string;
  /** 0 = not there, 1 = fully in. May overshoot slightly while popping. */
  appear: number;
  failed: number;
  shake: number;
  glow: number;
  glowColor: string;
  dim: number;
  pulse: number;
  /**
   * The ring of a `pulse` step on a board (`BoardMotion.ping`): how large it is against its size at rest, and how
   * strong. Only a tempo with the motion of a board says it; the ring is then all a pulse draws.
   */
  ping?: {scale: number; strength: number};
  /** 0..1 flash right after a `set` changed the node. */
  changed: number;
  /**
   * The badge on the box. `text` is what it says, and what it is placed and sized for; while a number counts up on
   * it, `says` is what it reads at this frame, as long as `text` (see `countText`). On a board `pop` is its size
   * and its strength on this frame, which then stand in for `appear`.
   */
  badge: {text: string; color: string; appear: number; says?: string; pop?: {scale: number; opacity: number}} | null;
  rows: Array<{text: string; appear: number}>;
  mark: MarkState | null;
  /** What it is doing, for a design that draws it acting (`Activity`); `toward` names the box at the other end. */
  activity: NodeActivity;
  /**
   * Its second line is a reading, which a count writes (`sub` is what it reads at this frame, padded to the width of
   * what it ends on): set in figures that stand still while they change. Left out otherwise.
   */
  reading?: true;
  /** The dial of a box whose second line is a reading: see `Dial`. Left out for a box no count has written on. */
  dial?: Dial;
  /** While a box is drawn again after a `set` changed its kind, on a board: what it was. Left out otherwise. */
  was?: Redraw;
  /** While it is dropped into place (`drop`, style 2): see moves.ts. Left out otherwise. */
  drop?: DropState;
  /** While a plug seats into it (`plug`, style 2): pushed `px` along the way the arrow `edge` comes in at its `end`. */
  push?: {edge: string; end: 'from' | 'to'; px: number};
  /** Drawn as this in place of its kind's symbol (`art`, style 2). Left out otherwise. */
  art?: NodeArt;
  /**
   * While a box of style 2 is hidden: how far in it was, and how much of the whole of it still shows, so that it goes
   * as one, strokes and badge with it (`appear` is the two together). Left out otherwise.
   */
  going?: {appear: number; fade: number};
  /** While it comes out of another box (`from` on a `show`, style 2): from which, and how far it has come, 0 to 1. */
  emerge?: {from: string; t: number};
  /** The port a `set` gave it (style 2): the word on it and how far it is in. Left out otherwise. */
  port?: {text: string; appear: number};
};

/** What a box is doing at a frame (see `Activity` in design/types.ts), with the id of the box at the other end of it. */
export type NodeActivity = {sending: number; waiting: number; receiving: number; happy: number; worried: number; busy: number; toward: string | null};

/** How a box acts, in frames: how early it leans in before its message sets off, how long it reacts to one arriving. */
export const ACTING = {
  /** It gets ready to send this long before the message sets off, and lets go this long after it lands. */
  sendLead: 8,
  sendFall: 10,
  /** A message reaching it: how its reaction rises, holds and falls. */
  receive: {rise: 3, hold: 16, fall: 12},
  /** A tick, as on the answer it waited for: joy that rises, holds and falls. */
  joy: {rise: 4, hold: 42, fall: 14},
  /** A message of its own lost or turned away: worry that rises, holds and falls. */
  worry: {rise: 4, hold: 40, fall: 14},
  /** It starts to wait this long after its message has landed, over this many frames. */
  waitAfter: 6,
  waitRise: 10,
  /** A box that sends on a message within this many frames of getting one was working on it in between. */
  busyAtMost: 150,
} as const;

export type EdgeState = {
  key: string;
  from: string;
  to: string;
  label: string | undefined;
  dashed: boolean;
  both: boolean;
  /** 0..1 how much of the line is drawn. */
  draw: number;
  opacity: number;
  glow: number;
  glowColor: string;
  dim: number;
  /** 0..1 while a message is on the line. */
  active: number;
  activeColor: string;
  /** What the arrow is, when it is a medium: the air a radio wave crosses, or a glass fiber. Left out for a plain arrow. */
  medium?: Medium;
  /** While a plug grows into it or has just seated (`plug`, style 2): see moves.ts. Left out otherwise. */
  plug?: PlugState;
  /** While it strains and once it has snapped (`snap`, style 2), until a `clear` or a later plug mends it. Left out otherwise. */
  broken?: BreakState;
  /** A spark where a plug seated or where it snapped: how far along the arrow (0 its from, 1 its to), how far it has flown (0 to 1) and its colour. */
  spark?: {at: number; t: number; color: string};
};

export type PacketState = {
  key: string;
  /** Travels from this node to that node. */
  from: string;
  to: string;
  /** 0..1 along the arrow. */
  t: number;
  color: string;
  label: string | undefined;
  opacity: number;
  /** The medium of the arrow it is crossing, which it takes the look of, and frames since it set off along it. Left out on a plain arrow. */
  medium?: Medium;
  elapsed?: number;
  /** It travels locked: drawn as a padlock. Left out otherwise. */
  lock?: true;
  /** It travels as this thing, in place of a dot (`cargo`, style 2). Left out otherwise. */
  cargo?: Cargo;
  /** A thing of style 2: drawn larger than a thing was. Left out otherwise. */
  big?: true;
  /** Its place in the order the messages of the scene go (order.ts), for a numbered badge; left out where the scene numbers none. */
  step?: StepOrder;
};

export type NoteState = {
  key: string;
  text: string;
  color: string;
  near: string | undefined;
  appear: number;
  /** A big word over the dimmed picture: how large it is drawn now; `appear` is how much of it there is. */
  big?: {scale: number};
  /** A speech bubble (`bubble`, style 2): its words, each as far written in as the voice has come to it, 0 to 1. */
  bubble?: {words: Array<{text: string; appear: number}>};
};

/** How large a big word is drawn `elapsed` frames after its cue: up from 0.6, a little past its size, and back to it. */
const bigScale = (elapsed: number): number => {
  const t = clamp01(elapsed / BIG_WORD_FRAMES.pop) - 1;
  return 0.6 + 0.4 * (1 + 2.70158 * t * t * t + 1.70158 * t * t);
};
export type GroupState = {id: string; appear: number; glow: number; glowColor: string; dim: number};

export type DiagramState = {
  nodes: NodeState[];
  edges: EdgeState[];
  packets: PacketState[];
  notes: NoteState[];
  groups: GroupState[];
  /** Where a message that was blocked halfway is crossed out (`blocked`, style 2). Left out when none is. */
  crosses?: Array<{key: string; from: string; to: string; strength: number}>;
};

/** Style 2: how long a message that travels as a thing stays at the box it reaches, in frames. */
export const CARGO_HOLD = 14;
/** Style 2: each message of a broadcast that travels as a thing sets off this many frames after the one before. */
export const CARGO_STAGGER = 8;
/** A blocked message and the cross on it stand this long after it is stopped, fading over the last 8 frames. */
export const BLOCKED_HOLD = 36;
/** Frames a box that comes out of another (`from`) takes. */
export const EMERGE_FRAMES = 14;

/** A blocked send stops halfway along its last arrow: after this share of the frames it would take to cross it. */
const stopAfter = (frames: number): number => Math.ceil(frames / 2);
/** How late a message of a broadcast sets off (style 2): the things of one set off one after the other. */
const broadcastDelay = (visual: Pick<ResolvedDiagram, 'style'>, step: ResolvedDiagram['steps'][number], index: number): number =>
  visual.style === 2 && step.do === 'broadcast' && step.cargo !== undefined ? index * CARGO_STAGGER : 0;

type Span = {start: number; end: number | null; color: string};

const hex = (color: ColorName | undefined, fallback: string): string => (color ? COLOR_HEX[color] : fallback);

/** Strength of a sticky effect that fades in at `start` over `rise` frames and out at `end` over `fall`. */
const spanStrength = (span: Span | undefined, frame: number, rise: number = FADE, fall: number = FADE): number => {
  if (!span || frame < span.start) return 0;
  const up = easeOut(ramp(frame, span.start, rise));
  const down = span.end === null ? 1 : 1 - easeOut(ramp(frame, span.end, fall));
  return up * down;
};

export const edgeKey = (from: string, to: string): string => `${from}>${to}`;

export type DiagramStateOptions = {
  /** Start the opening pop-in this many frames early, so frame 0 is not empty. */
  entranceLead?: number;
  /** Length of the scene when another one follows it: a message cued on its last words is hurried to arrive before it leaves. */
  sceneFrames?: number;
  /**
   * How long the movements take and how they are eased (`Tempo`): how fast an arrow is drawn, how a message crosses
   * it, the shape of a pulse, how long a number counts. The steady tempo of a 59-second Short unless given. It never
   * changes when a thing starts or where it ends up, only how it gets there.
   */
  tempo?: Tempo;
  /**
   * How long the arrow between two boxes is, in px, for a tempo whose messages keep one speed (`BoardMotion.travel`):
   * the time a message takes then follows it. `hopLengths` in layout.ts makes it from a layout. Without it, or
   * for boxes with no arrow between them, a message takes `HOP_FRAMES` an arrow.
   */
  hopLength?: (from: string, to: string) => number | undefined;
  /**
   * The frame of the whole video at which this visual's frame 0 is drawn (`SceneActing.origin` in scenes/acting.ts):
   * a box acts on the video's twos, so that two scenes drawing it at one moment draw it alike. 0 when left out.
   */
  origin?: number;
  /**
   * The messages of the scenes next to this one that draw the same picture (the one it carries on and the one that
   * carries it on), timed in this visual's frames (`SceneActing.around`): a box that started to cheer, talk or look
   * up in one goes on in the other, and both scenes draw it alike while they dissolve. They change only what the
   * boxes are doing (`activity`), nothing else.
   */
  around?: readonly Hop[];
};

/** When each arrow of a message's way is crossed: frames after the message sets off that it starts, and frames it takes. */
type Way = {starts: number[]; frames: number[]; total: number};

/**
 * Where a count is `elapsed` frames after it started counting over `frames`: quickly at first, slowing into the last
 * figures, and once it has counted, exactly where it ends (which the sum of its start and its run need not be: 0.88
 * and 1.09 make 1.9699999999999998).
 */
export const countValue = (count: Counting, elapsed: number, frames: number): number => {
  const progress = clamp01(elapsed / Math.max(1, frames));
  return progress >= 1 ? count.to : count.from + (count.to - count.from) * cssEase(progress);
};

/**
 * What a badge reads `elapsed` frames after its number started to count: the number on its way from `from` to `to`,
 * quickly at first and slowing into the last figures, written whole or with its decimals, with its unit, and spaces in
 * front to make it as long as what it ends on. Set in a font whose characters are all one width, the figures then
 * stand still while they change.
 */
export function countText(count: Counting, elapsed: number, frames: number): string {
  const final = countFigure(count.to, count);
  return countFigure(countValue(count, elapsed, frames), count).padStart(final.length, ' ');
}

/** One change of visibility of a node, group or arrow. */
type Toggle = {frame: number; show: boolean};

/**
 * Since when something is on screen at `frame`, and since when it has been
 * leaving, from everything that showed or hid it up to then. Showing what is
 * already there changes nothing, so it does not pop in a second time.
 */
function visibility(toggles: readonly Toggle[] | undefined, frame: number): {since: number | undefined; leaving: number | undefined} {
  let since: number | undefined;
  let leaving: number | undefined;
  for (const toggle of toggles ?? []) {
    if (toggle.frame > frame) break;
    if (toggle.show) {
      if (since === undefined || leaving !== undefined) since = toggle.frame;
      leaving = undefined;
    } else if (since !== undefined && leaving === undefined) leaving = toggle.frame;
  }
  return {since, leaving};
}

/** How a diagram times its messages: when each crosses each arrow of its way, and which boxes are down when. */
type MessageTiming = {
  burstGapOf: (stepFrame: number, hops: number, count: number) => number;
  wayOf: (stepFrame: number, path: readonly string[], burst: number, gap: number) => Way;
  failEvents: Map<string, Array<{frame: number; down: boolean}>>;
  isDownAt: (id: string, at: number) => boolean;
};

/** The timing of a diagram's messages, for its state (`computeDiagramState`) and its hops (`messageHops`) alike. */
function messageTiming(visual: ResolvedDiagram, options: DiagramStateOptions): MessageTiming {
  const tempo = options.tempo ?? STEADY_TEMPO;
  /** Frames each arrow takes a message of this step, shortened when the scene is about to end. */
  const hopFramesOf = (stepFrame: number, hops: number, burst: number): number => {
    if (options.sceneFrames === undefined) return HOP_FRAMES;
    const room = options.sceneFrames - LATE_RESERVE - stepFrame - (burst - 1) * BURST_STAGGER;
    return Math.max(MIN_HOP_FRAMES, Math.min(HOP_FRAMES, Math.floor(room / Math.max(1, hops))));
  };
  const board = tempo.board;
  /** A message has arrived this long before its scene ends: on a board, where a picture takes longer to leave, just ahead of that. */
  const lateReserve = board ? Math.max(LATE_RESERVE, tempo.change.leave + 2) : LATE_RESERVE;
  /** How far apart the messages of a burst of `count` set off: on a board a stream, closer when the scene is about to end. */
  const burstGapOf = (stepFrame: number, hops: number, count: number): number => {
    if (!board) return BURST_STAGGER;
    if (options.sceneFrames === undefined || count < 2) return board.travel.burstGap;
    const room = options.sceneFrames - lateReserve - stepFrame - hops * board.travel.least;
    return Math.max(BURST_STAGGER, Math.min(board.travel.burstGap, Math.floor(room / (count - 1))));
  };
  /**
   * When a message of this step crosses each arrow of its way. At the steady tempo every arrow takes the same
   * time. On a board a message keeps one speed, so each arrow takes as long as it is; a message that turns back
   * along the arrow it came by waits a moment first, as a reply does; and all of it is shortened alike when the
   * scene is about to end.
   */
  const wayOf = (stepFrame: number, path: readonly string[], burst: number, gap: number): Way => {
    const hops = path.length - 1;
    let frames: number[];
    let waits: number[];
    if (!board) {
      frames = Array.from({length: hops}, () => hopFramesOf(stepFrame, hops, burst));
      waits = frames.map(() => 0);
    } else {
      frames = Array.from({length: hops}, (_, hop) => {
        const length = options.hopLength?.(path[hop]!, path[hop + 1]!);
        return length === undefined ? HOP_FRAMES : Math.max(board.travel.least, Math.min(board.travel.most, Math.round(length / board.travel.speed)));
      });
      waits = frames.map((_, hop) => (hop > 0 && path[hop + 1] === path[hop - 1] ? board.travel.replyGap : 0));
      const all = frames.reduce((sum, each) => sum + each, 0) + waits.reduce((sum, each) => sum + each, 0);
      const room = options.sceneFrames === undefined ? Infinity : options.sceneFrames - lateReserve - stepFrame - (burst - 1) * gap;
      if (all > room) {
        const share = Math.max(0, room) / all;
        frames = frames.map((each) => Math.max(MIN_HOP_FRAMES, Math.floor(each * share)));
        waits = waits.map((each) => Math.floor(each * share));
      }
    }
    const starts: number[] = [];
    let at = 0;
    for (let hop = 0; hop < hops; hop++) {
      at += waits[hop]!;
      starts.push(at);
      at += frames[hop]!;
    }
    return {starts, frames, total: at};
  };

  // Failure timeline is needed for every frame, including the future, so that a
  // message already in flight knows whether its destination will be up on arrival.
  const failEvents = new Map<string, Array<{frame: number; down: boolean}>>();
  for (const s of visual.steps) {
    if (s.do !== 'fail' && s.do !== 'recover') continue;
    for (const id of s.ids) {
      const list = failEvents.get(id) ?? [];
      const down = s.do === 'fail';
      // Failing what is already down, or recovering what never failed, changes nothing and must not replay the animation.
      if ((list[list.length - 1]?.down ?? false) === down) continue;
      list.push({frame: s.frame, down});
      failEvents.set(id, list);
    }
  }
  const isDownAt = (id: string, at: number): boolean => {
    let down = false;
    for (const event of failEvents.get(id) ?? []) if (event.frame <= at) down = event.down;
    return down;
  };
  return {burstGapOf, wayOf, failEvents, isDownAt};
}

type NoteStep = Extract<ResolvedDiagram['steps'][number], {do: 'note'}>;

/** The words a speech bubble (style 2) says as the voice comes to them; undefined for a note that is not one. */
const bubbleWords = (step: NoteStep): BubbleWord[] | undefined =>
  !isBigWord(step) && step.near !== undefined && step.bubble !== undefined ? (step.words ?? step.text.split(' ').map((text) => ({text, after: 0}))) : undefined;

/** How long a note stays up: a speech bubble until its words have been read. */
const noteFrames = (words: BubbleWord[] | undefined): number => (words ? Math.max(NOTE_FRAMES, ...words.map((word) => word.after + BUBBLE_HOLD)) : NOTE_FRAMES);

/**
 * When each note by a box is up, as `computeDiagramState` draws it: from its step until it has been read, or until a
 * note or a `clear` listed after it takes it off. The camera makes room for the ones its zooms hold, and the lint looks
 * for the ones a zoom cuts.
 */
export function nearNoteSpans(steps: ResolvedDiagram['steps']): Array<{step: NoteStep; start: number; end: number}> {
  const spans: Array<{step: NoteStep; start: number; end: number}> = [];
  for (const step of steps) {
    // A big word has a place of its own: it takes off no note, and a `clear` takes notes off with everything else.
    if (step.do !== 'clear' && (step.do !== 'note' || isBigWord(step))) continue;
    for (const span of spans) span.end = Math.min(span.end, step.frame);
    if (step.do === 'note') spans.push({step, start: step.frame, end: step.frame + (step.stay === true ? Infinity : noteFrames(bubbleWords(step)))});
  }
  return spans.filter((span) => span.step.near !== undefined && span.end > span.start);
}

export function computeDiagramState(visual: ResolvedDiagram, frame: number, options: DiagramStateOptions = {}): DiagramState {
  const lead = options.entranceLead ?? 0;
  const tempo = options.tempo ?? STEADY_TEMPO;
  // A diagram that is built as it is explained starts with what the scene before left standing and nothing else:
  // whatever is declared, a box, a group or an arrow is out of sight until a step names it (src/core/build.ts).
  const kept = visual.build ? new Set(visual.kept ?? []) : null;
  const nodeIndex = new Map(visual.nodes.map((node, index) => [node.id, index]));
  const edgesDef = visual.edges ?? [];
  const groupsDef = visual.groups ?? [];

  // Find the edge between two nodes regardless of the direction it was declared in.
  const findEdge = (a: string, b: string): string | null => {
    for (const edge of edgesDef) {
      if ((edge.from === a && edge.to === b) || (edge.from === b && edge.to === a)) return edgeKey(edge.from, edge.to);
    }
    return null;
  };
  /** The medium of the arrow between two nodes, whichever way round it was declared: what a message crossing it looks like. */
  const mediumOf = (a: string, b: string): Medium | undefined => edgesDef.find((edge) => (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a))?.medium;
  const refKey = (ref: string): string => {
    if (!ref.includes('>')) return ref;
    const [a, b] = ref.split('>') as [string, string];
    return findEdge(a, b) ?? ref;
  };

  const board = tempo.board;
  const {burstGapOf, wayOf, failEvents, isDownAt} = messageTiming(visual, options);
  const moves = planMoves(visual.steps, findEdge);
  /** A box still to be dropped is not brought in ahead of its drop by what the drop's word, or a later one, brings: the drop brings it. */
  const held = (key: string, at: number, cue: number): number => {
    let drop: DropMove | undefined;
    for (const each of moves.drops) if (each.id === key && each.cue <= cue) drop = each;
    return drop && at < drop.start ? drop.start : at;
  };

  // Everything that shows or hides a node, group or arrow, in the order it happens. Besides the
  // storyboard's own show and hide steps, a message shows whatever it is about to travel over.
  const toggles = new Map<string, Toggle[]>();
  const toggle = (key: string, at: number, show: boolean): void => {
    const list = toggles.get(key) ?? [];
    list.push({frame: at, show});
    toggles.set(key, list);
  };
  // The `show` and `hide` steps cued as the scene starts say how things stand on its first frame.
  // They are not changes to watch, so they are kept out of the toggles: a `hide` there must not
  // undo a message that brings its box in from just before the first frame.
  const startSteps = new Map<string, boolean[]>();
  /** What a `show` brings: the thing it names, and in a diagram that is built the two boxes of an arrow it names. */
  const shownBy = (ref: string): string[] => (kept ? withEnds(ref).map(refKey) : [refKey(ref)]);
  for (const s of visual.steps) {
    if ((s.do !== 'show' && s.do !== 'hide') || s.frame > 0) continue;
    for (const key of s.ids.flatMap((ref) => (s.do === 'show' ? shownBy(ref) : [refKey(ref)]))) startSteps.set(key, [...(startSteps.get(key) ?? []), s.do === 'show']);
  }
  /**
   * How something starts the scene. Steps that share a moment run in the order they are listed, so
   * the last `show` or `hide` cued at the start has the say. What ends up hidden is as if it were
   * declared `hidden`: it was never there, does not pop in first, and a later `show`, or a message
   * that needs it, brings it in. What a step there brings back comes in on the first frame, not with the opening.
   */
  const startOf = (key: string, declared: boolean | undefined): 'opening' | 'shown' | 'hidden' => {
    const steps = startSteps.get(key) ?? [];
    const last = steps[steps.length - 1];
    // Built, what the scene before did not leave standing is as if it were declared hidden.
    const declaredHidden = kept ? !kept.has(key) : declared;
    if (last === false || (last === undefined && declaredHidden)) return 'hidden';
    return declaredHidden || steps.includes(false) ? 'shown' : 'opening';
  };
  /** When each node that is there from the start pops in. A message never brings that forward: the opening keeps its rhythm. */
  const entrance = new Map<string, number>();
  visual.nodes.forEach((node, index) => {
    const start = startOf(node.id, node.hidden);
    if (start === 'opening') entrance.set(node.id, index * ENTRANCE_STAGGER - lead);
    if (start !== 'hidden') toggle(node.id, entrance.get(node.id) ?? 0, true);
  });
  groupsDef.forEach((group) => {
    const start = startOf(group.id, group.hidden);
    if (start !== 'hidden') toggle(group.id, start === 'opening' ? -lead : 0, true);
  });
  edgesDef.forEach((edge) => {
    const key = edgeKey(edge.from, edge.to);
    const start = startOf(key, edge.hidden);
    if (start !== 'hidden') toggle(key, start === 'opening' ? -Infinity : 0, true);
  });
  for (const s of visual.steps) {
    if (s.do === 'show' || s.do === 'hide') {
      if (s.frame > 0) for (const key of s.ids.flatMap((ref) => (s.do === 'show' ? shownBy(ref) : [refKey(ref)]))) toggle(key, s.frame, s.do === 'show');
      continue;
    }
    // A drop and a plug bring their things in as they start, below.
    if (s.do === 'drop' || s.do === 'plug') continue;
    // Built, whatever a step lights up, marks or writes on is brought in by it, if it is not there yet: an arrow
    // with its two boxes (a snap, as it starts to strain). A message brings what it travels over a little ahead of
    // itself, below, as it always has.
    if (kept && s.do !== 'send' && s.do !== 'broadcast') {
      const at = s.do === 'snap' ? moveFrames(s, SNAP.least).start : s.frame;
      for (const key of namedBy(s).flatMap(withEnds).map((ref) => keyOf(edgesDef, ref))) toggle(key, held(key, Math.max(0, at), s.frame), true);
    }
    const paths = s.do === 'send' ? [s.path] : s.do === 'broadcast' ? s.to.map((target) => [s.from, target]) : [];
    for (const path of paths) {
      const burst = s.do === 'send' ? (s.count ?? 1) : 1;
      const way = wayOf(s.frame, path, burst, burstGapOf(s.frame, path.length - 1, burst));
      for (let hop = 0; hop < path.length - 1; hop++) {
        const at = s.frame + way.starts[hop]! - REVEAL_LEAD;
        const edge = findEdge(path[hop]!, path[hop + 1]!);
        for (const key of [path[hop]!, path[hop + 1]!, ...(edge ? [edge] : [])]) toggle(key, held(key, Math.max(at, entrance.get(key) ?? -Infinity), s.frame), true);
      }
    }
  }
  // A plug brings its arrow in as it starts to grow, with the boxes it joins.
  for (const plug of moves.plugs) for (const key of [plug.from, plug.to, plug.key]) toggle(key, held(key, Math.max(plug.start, entrance.get(key) ?? -Infinity), plug.cue), true);
  // A drop brings its box in as it starts to fall, unless the box stands there by then: then there is nothing to drop.
  const dropped = new Map<string, DropMove>();
  for (const drop of moves.drops) {
    const node = visual.nodes[nodeIndex.get(drop.id) ?? -1];
    if (!node) continue;
    const list = [...(toggles.get(drop.id) ?? [])].sort((a, b) => a.frame - b.frame);
    const before = visibility(list, drop.start - 1);
    // There from the start of the scene, whether popped in yet or not, and not taken off since: it stands.
    const stood = startOf(node.id, node.hidden) !== 'hidden' && !list.some((each) => !each.show && each.frame < drop.start);
    if (stood || (before.since !== undefined && before.leaving === undefined)) continue;
    toggle(drop.id, drop.start, true);
    dropped.set(`${drop.id} ${drop.start}`, drop);
  }
  for (const list of toggles.values()) list.sort((a, b) => a.frame - b.frame);
  /** The drop that brought a box in, when what has it on screen since `since` is one. */
  const dropOf = (id: string, since: number | undefined): DropMove | undefined => (since === undefined ? undefined : dropped.get(`${id} ${since}`));
  const seen = (key: string): ReturnType<typeof visibility> => visibility(toggles.get(key), frame);
  /** Boxes a `show` brings out of another box (`from`, style 2): from which, and at what frame. */
  const emergences = new Map<string, {from: string; frame: number}>();
  for (const s of visual.steps) {
    if (s.do === 'show' && s.from !== undefined) for (const id of s.ids) if (nodeIndex.has(id)) emergences.set(id, {from: s.from, frame: s.frame});
  }
  const emergingAt = (id: string, since: number) => (emergences.get(id)?.frame === since ? emergences.get(id) : undefined);
  /** How far in something that has been in since `since` is at a frame, before any going. */
  const inAt = (id: string, at: number, since: number): number =>
    // On a board a box is drawn in over the frames its outline takes, at the size it has; elsewhere it springs in.
    // A dropped box, or one that comes out of another, is whole from the moment it moves: it is moved in, not drawn in.
    dropOf(id, since) || emergingAt(id, since) ? 1 : board ? (at < since ? 0 : Math.max(0.002, easeOut(ramp(at, since, board.enter.outline)))) : pop(at, since);
  /** How far in a box, an arrow or a group is at a frame: 0 not there, 1 whole (a box may overshoot a little as it pops). */
  const appearAt = (id: string, at: number): number => {
    const {since, leaving} = visibility(toggles.get(id), at);
    if (since === undefined) return 0;
    const shown = inAt(id, at, since);
    return leaving === undefined ? shown : shown * (1 - easeOut(ramp(at, leaving, FADE)));
  };

  const glows = new Map<string, Span>();
  const dims = new Map<string, Span>();
  const pulses = new Map<string, number>();
  const addPulse = (id: string, strength: number): void => {
    if (strength > 0) pulses.set(id, Math.max(pulses.get(id) ?? 0, strength));
  };
  /** The ring of a `pulse` step on a board, for each box that has one on this frame: the strongest, when two overlap. */
  const pings = new Map<string, {scale: number; strength: number}>();
  const addPing = (id: string, start: number): void => {
    if (!board) return;
    const {from, faint, close, hold, open, to} = board.ping;
    const t = frame - start;
    if (t < 0 || t >= close + hold + open) return;
    const closing = easeOut(t / close);
    const opening = easeIn((t - close - hold) / open);
    const ring = t < close ? {scale: from + (1 - from) * closing, strength: faint + (1 - faint) * closing} : t < close + hold ? {scale: 1, strength: 1} : {scale: 1 + (to - 1) * opening, strength: 1 - opening};
    if (ring.strength > (pings.get(id)?.strength ?? 0)) pings.set(id, ring);
  };

  const lastFailEvent = (id: string): {frame: number; down: boolean} | null => {
    let last: {frame: number; down: boolean} | null = null;
    for (const event of failEvents.get(id) ?? []) if (event.frame <= frame) last = event;
    return last;
  };

  const acting = activityOf(visual, frame, [...hopsOf(visual, {burstGapOf, wayOf, isDownAt}), ...(options.around ?? [])], options.origin ?? 0);

  const overrides = new Map<string, {label?: string; sub?: string; kind?: NodeKind; color?: string; frame: number; subFrame?: number; port?: string; portFrame?: number}>();
  const badges = new Map<string, {text: string; color: string | null; frame: number; count?: Counting}>();
  const rows = new Map<string, Array<{text: string; frame: number}>>();
  const marks = new Map<string, {type: 'ok' | 'fail'; strength: number}>();
  /** The stamp on each box: what it is, when it was stamped and when it went, and whether it was stamped over a closed padlock still standing. */
  const stamps = new Map<string, {type: StampType; frame: number; end: number | null; overLock: boolean}>();
  /** The reading written as each box's second line by its latest count, and the count's colour. */
  const readings = new Map<string, {count: Reading; frame: number; color: string | null}>();
  /** The latest change of kind of each box (on a board it is drawn again): what it was until then. */
  const redraws = new Map<string, {kind: NodeKind; label: string; sub: string | undefined; color: string; frame: number}>();
  const notes: Array<{key: string; text: string; color: string; near: string | undefined; start: number; end: number; big?: true; words?: BubbleWord[]}> = [];
  const packets: PacketState[] = [];
  // A message is a reply by what it is: it goes against the way its first arrow was drawn, in whatever scene it goes.
  const order = stepOrder(
    visual.steps.map((step) => {
      const hops = step.do === 'send' ? pathHops(step.path) : step.do === 'broadcast' ? step.to.map((to) => [step.from, to] as const) : [];
      // A message that travels as a thing carries no number: those that travel as dots are numbered without a gap.
      const thing = (step.do === 'send' || step.do === 'broadcast') && step.cargo !== undefined;
      return {frame: step.frame, hops, reply: hops[0] ? againstArrow(hops[0], visual.edges ?? []) : undefined, ...(thing ? {unnumbered: true} : {})};
    }),
  );
  const edgeActivity = new Map<string, {strength: number; color: string}>();
  const crosses: NonNullable<DiagramState['crosses']> = [];
  const style2 = visual.style === 2;

  /** How strong the stamp on a box is at this frame: come in, standing, or going. A stamp over a padlock standing there is in at once. */
  const stampStrength = (stamp: {frame: number; end: number | null; overLock: boolean}, at: number): number => {
    // A stamp of style 2 that is on as its scene starts is there on the first frame.
    const up = stamp.overLock || (style2 && stamp.frame <= 0) ? 1 : easeOut(ramp(at, stamp.frame, STAMP.enter));
    return stamp.end === null ? up : up * (1 - easeOut(ramp(at, stamp.end, STAMP.leave)));
  };

  const fly = (
    stepIndex: number,
    k: number,
    path: string[],
    start: number,
    way: Way,
    color: string,
    label: string | undefined,
    outcome: 'ok' | 'fail' | undefined,
    isLast: boolean,
    lock: boolean,
    cargo: Cargo | undefined,
    blocked = false,
  ): void => {
    const big = style2 && cargo ? ({big: true} as const) : {};
    for (let hop = 0; hop < path.length - 1; hop++) {
      const from = path[hop]!;
      const to = path[hop + 1]!;
      const hopFrames = way.frames[hop]!;
      const hopStart = start + way.starts[hop]!;
      const arrival = hopStart + hopFrames;
      const finalHop = hop === path.length - 2;
      const lost = isDownAt(to, arrival);

      if (blocked && finalHop) {
        // Stopped halfway along its last arrow, where it shakes and is crossed out: it never arrives.
        const stop = hopStart + stopAfter(hopFrames);
        const gone = stop + BLOCKED_HOLD;
        if (frame >= hopStart && frame < gone) {
          const raw = Math.min(0.5, (frame - hopStart) / hopFrames);
          const jolt = frame < stop ? 0 : 0.03 * Math.sin((frame - stop) * 1.8) * Math.max(0, 1 - (frame - stop) / 12);
          const fading = 1 - ramp(frame, gone - FADE, FADE);
          packets.push({
            key: `${stepIndex}-${k}-${hop}`,
            from,
            to,
            t: raw + jolt,
            color: frame < stop ? color : theme.fail,
            label: k === 0 ? label : undefined,
            opacity: clamp01((frame - hopStart + 1) / Math.max(1, tempo.travelFade)) * fading,
            ...(cargo ? {cargo} : {}),
            ...big,
            ...(order.has(stepIndex) ? {step: order.get(stepIndex)!} : {}),
          });
          if (frame >= stop) crosses.push({key: `${stepIndex}-${k}`, from, to, strength: easeOut(ramp(frame, stop, 5)) * fading});
        }
        return;
      }
      // A thing of style 2 goes all the way to the box it is for, and stays there a moment, so the eye sees it land; not
      // where a tick or a cross answers it there, which would be written under it.
      const reaches = big.big === true && finalHop && !lost;
      const held = reaches && !(isLast && outcome) ? CARGO_HOLD : 0;
      if (frame >= hopStart && frame < arrival + held) {
        const raw = Math.min(1, (frame - hopStart) / hopFrames);
        // The first design brings a message in over the first sixth of every arrow. A tempo with a fade of its
        // own fades it in over that many frames as it sets off and out as it lands, and keeps it whole between.
        const fade = tempo.travelFade;
        const shown =
          fade > 0 ? Math.min(hop === 0 ? clamp01((frame - hopStart + 1) / fade) : 1, finalHop ? clamp01((arrival + held - frame) / fade) : 1) : Math.min(1, raw * 6);
        // On a board it stops about its own length short of the box it is going to, where it fades out. A large thing of
        // style 2 stops with its front edge on that box.
        const length = board ? options.hopLength?.(from, to) : undefined;
        const short = reaches ? Math.max(0, 0.6 * BIG_CARGO_RADIUS - ROUTE_PAD) : board?.travel.short;
        const reach = length === undefined || !board ? 1 : 1 - Math.min(0.4, short! / Math.max(1, length));
        // A message takes the look of the medium it crosses, and a locked one travels as a padlock: neither changes when it goes or where.
        const medium = mediumOf(from, to);
        packets.push({
          key: `${stepIndex}-${k}-${hop}`,
          from,
          to,
          t: (tempo.travel === 'linear' ? raw : easeInOut(raw)) * reach,
          color: lost && raw > 0.6 ? theme.fail : color,
          label: k === 0 ? label : undefined,
          opacity: shown * (lost ? 1 - clamp01((raw - 0.75) * 4) : 1),
          ...(medium ? {medium, elapsed: frame - hopStart} : {}),
          ...(lock ? {lock: true as const} : {}),
          ...(cargo ? {cargo} : {}),
          ...big,
          ...(order.has(stepIndex) ? {step: order.get(stepIndex)!} : {}),
        });
      }
      const key = findEdge(from, to);
      // On a board the arrow itself does not change while a message is on it.
      if (key && !board) {
        const strength = frame < hopStart ? 0 : frame < arrival ? 1 : 1 - ramp(frame, arrival, 10);
        const current = edgeActivity.get(key);
        if (strength > (current?.strength ?? 0)) edgeActivity.set(key, {strength, color});
      }
      if (lost) {
        const strength = bell(frame, arrival - 2, 26);
        if (strength > (marks.get(to)?.strength ?? 0)) marks.set(to, {type: 'fail', strength});
        return; // the message dies here
      }
      // The box it reaches answers with its ring: on a board a moment after the message has gone, rising, holding and falling.
      addPulse(to, board ? swell(frame, arrival + board.arrival.delay, board.arrival) : bell(frame, arrival - 1, 14));
      if (finalHop && isLast && outcome) {
        const strength = bell(frame, arrival, 30);
        if (strength > (marks.get(to)?.strength ?? 0)) marks.set(to, {type: outcome, strength});
      }
    }
  };

  visual.steps.forEach((s, stepIndex) => {
    if (s.frame > frame) return;
    switch (s.do) {
      case 'show':
      case 'hide':
        break; // handled through toggles
      case 'drop':
      case 'plug':
      case 'snap':
        break; // handled through moves (moves.ts)
      case 'highlight':
        for (const ref of s.ids) {
          const key = refKey(ref);
          const open = glows.get(key);
          // Something that already glows keeps glowing; starting over would make it blink.
          if (open && open.end === null) open.color = hex(s.color, '');
          else glows.set(key, {start: s.frame, end: null, color: hex(s.color, '')});
        }
        break;
      case 'dim':
        for (const ref of s.ids) {
          const key = refKey(ref);
          if (dims.get(key)?.end !== null) dims.set(key, {start: s.frame, end: null, color: ''});
        }
        break;
      case 'clear':
        for (const span of [...glows.values(), ...dims.values()]) if (span.end === null) span.end = s.frame;
        for (const note of notes) note.end = Math.min(note.end, s.frame);
        for (const stamp of stamps.values()) if (stamp.end === null) stamp.end = s.frame;
        break;
      case 'pulse':
        for (const ref of s.ids) {
          // On a board a box is pulsed with a ring that closes on it and opens again; a group still lights up.
          if (board && nodeIndex.has(ref)) addPing(ref, s.frame);
          else addPulse(refKey(ref), swell(frame, s.frame, tempo.pulse));
        }
        break;
      case 'fail':
      case 'recover':
        break; // handled through failEvents
      case 'badge':
        badges.set(s.id, {text: s.text, color: s.color ? COLOR_HEX[s.color] : null, frame: s.frame, ...(s.count ? {count: s.count} : {})});
        break;
      case 'set': {
        const before = overrides.get(s.id);
        const node = visual.nodes[nodeIndex.get(s.id) ?? -1];
        // A change of kind is drawn on a board as the box drawn again: what it was until now goes as the new one comes.
        // That is a zoom into a machine or back out of it, so only a change to or from a hardware kind is drawn so;
        // any other is made at once, as it always was. And only a box that stood whole can be drawn again: one still
        // coming in, or brought in by this very step, is drawn in as its new kind.
        const kind = before?.kind ?? node?.kind;
        if (board && node && s.kind !== undefined && s.kind !== kind && (isHardware(s.kind) || isHardware(kind!)) && appearAt(s.id, s.frame) >= WHOLE) {
          // In the colour it had: its own, a set's, or the one its kind is drawn in unless told.
          const color = before?.color ?? COLOR_HEX[node.color ?? KIND_COLOR[kind!]];
          redraws.set(s.id, {kind: kind!, label: before?.label ?? node.label, sub: before?.sub ?? node.sub, color, frame: s.frame});
        }
        overrides.set(s.id, {
          ...before,
          ...(s.label !== undefined ? {label: s.label} : {}),
          ...(s.sub !== undefined ? {sub: s.sub, subFrame: s.frame} : {}),
          ...(s.kind !== undefined ? {kind: s.kind} : {}),
          ...(s.color !== undefined ? {color: COLOR_HEX[s.color]} : {}),
          ...(s.port !== undefined ? {port: s.port, portFrame: s.frame} : {}),
          frame: s.frame,
        });
        break;
      }
      case 'count':
        // A reading written as the second line: it counts there, with no badge and no flash.
        readings.set(s.id, {count: s.count, frame: s.frame, color: s.color ? COLOR_HEX[s.color] : null});
        break;
      case 'stamp': {
        const standing = stamps.get(s.id);
        if (standing && standing.end === null) standing.end = s.frame;
        if (s.stamp === 'none') break;
        // An open padlock stamped over a closed one that stands there is the same padlock, springing open.
        const overLock = s.stamp === 'unlocked' && standing !== undefined && standing.type === 'locked' && stampStrength({...standing, end: null}, s.frame) >= 0.999;
        stamps.set(s.id, {type: s.stamp, frame: s.frame, end: null, overLock});
        break;
      }
      case 'store': {
        const list = rows.get(s.id) ?? [];
        list.push({text: s.text, frame: s.frame});
        rows.set(s.id, list);
        break;
      }
      case 'note': {
        // A big word takes the place only of a big word, and a note only of a note: each has a place of its own.
        const big = 'big' in s && s.big === true;
        for (const note of notes) if ((note.big === true) === big) note.end = Math.min(note.end, s.frame);
        // A speech bubble says its words as the voice does, and stays until they have been read.
        const words = bubbleWords(s);
        const stays = !big && s.stay === true ? Infinity : noteFrames(words);
        notes.push(
          big
            ? {key: `note-${stepIndex}`, text: s.text, color: hex(s.color, theme.text), near: undefined, start: s.frame, end: s.frame + BIG_WORD_FRAMES.hold, big: true}
            : {key: `note-${stepIndex}`, text: s.text, color: hex(s.color, COLOR_HEX.amber), near: s.near, start: s.frame, end: s.frame + stays, ...(words ? {words} : {})},
        );
        break;
      }
      case 'send': {
        const source = visual.nodes[nodeIndex.get(s.path[0]!) ?? 0];
        const color = hex(s.color, source ? COLOR_HEX[source.color ?? KIND_COLOR[source.kind]] : COLOR_HEX.cyan);
        const count = s.count ?? 1;
        const gap = burstGapOf(s.frame, s.path.length - 1, count);
        const way = wayOf(s.frame, s.path, count, gap);
        for (let k = 0; k < count; k++) {
          fly(stepIndex, k, s.path, s.frame + k * gap, way, color, s.label, s.outcome, k === count - 1, s.lock === true, s.cargo, s.blocked === true);
        }
        break;
      }
      case 'broadcast': {
        const source = visual.nodes[nodeIndex.get(s.from) ?? 0];
        const color = hex(s.color, source ? COLOR_HEX[source.color ?? KIND_COLOR[source.kind]] : COLOR_HEX.cyan);
        s.to.forEach((target, k) => {
          const start = s.frame + broadcastDelay(visual, s, k);
          fly(stepIndex, k, [s.from, target], start, wayOf(start, [s.from, target], 1, 0), color, k === 0 ? s.label : undefined, s.outcome, true, s.lock === true, s.cargo);
        });
        // Every broadcast message carries the label, but it is drawn once to keep the frame calm.
        break;
      }
    }
  });

  const appearOf = (id: string): number => appearAt(id, frame);

  // How long a highlight and a dimming take to come and go: 8 frames each way, and on a board what was measured.
  const lit = (span: Span | undefined): number => (board ? spanStrength(span, frame, board.highlight.rise, board.highlight.fall) : spanStrength(span, frame));
  const dimmed = (span: Span | undefined): number => (board ? spanStrength(span, frame, board.dim.frames, board.dim.frames) : spanStrength(span, frame));
  /**
   * How a badge is shown. It springs in, and a number on it counts from the frame it appears. On a board a badge
   * pops in over seven frames, and one that counts fades in where it stands, at its size, and then starts to count.
   */
  const badgeAt = (badge: {frame: number; count?: Counting}): {appear: number; says?: string; pop?: {scale: number; opacity: number}} => {
    const elapsed = frame - badge.frame;
    if (!board) return {appear: pop(frame, badge.frame), ...(badge.count ? {says: countText(badge.count, elapsed, tempo.count)} : {})};
    if (!badge.count) return {appear: clamp01((elapsed + 1) / 7), pop: popAt(elapsed, board.pop.overshoot)};
    const shown = clamp01((elapsed + 1) / board.count.fade);
    return {appear: shown, pop: {scale: 1, opacity: shown}, says: countText(badge.count, elapsed - board.count.fade, tempo.count)};
  };

  /** The stamp by a box at this frame, as a mark, or null when there is none to see. */
  const stampOf = (id: string): MarkState | null => {
    const stamp = stamps.get(id);
    if (!stamp) return null;
    const strength = stampStrength(stamp, frame);
    if (strength <= 0) return null;
    // A padlock of style 2 is large enough to be read as closed or open on a phone.
    const big = style2 && (stamp.type === 'locked' || stamp.type === 'unlocked') ? ({big: true} as const) : {};
    if (stamp.type !== 'unlocked') return {type: stamp.type, strength, held: true, ...big};
    // Stamped closed: it stands closed a moment once it is in whole, then springs open; over a closed padlock, at once.
    const opens = stamp.frame + (stamp.overLock ? 0 : STAMP.shut + Math.ceil(STAMP.enter / 2));
    return {type: 'unlocked', strength, held: true, open: easeOut(ramp(frame, opens, STAMP.opens)), ...big};
  };

  /** What a box's reading says at this frame, padded to what it ends on, and its dial. */
  const readingOf = (id: string, nodeColor: string): {sub: string; dial: Dial} | null => {
    const written = readings.get(id);
    if (!written) return null;
    const {count} = written;
    const elapsed = frame - written.frame;
    // A reading that stands still (its start is its end) is in place at once: nothing is counted.
    const still = count.from === count.to;
    const value = still ? count.to : countValue(count, elapsed, tempo.count);
    const final = countFigure(count.to, count);
    const run = still ? 0 : elapsed < tempo.count ? 1 : 1 - clamp01((elapsed - tempo.count) / READING_SETTLE);
    return {
      sub: countFigure(value, count).padStart(final.length, ' '),
      // The crown is pressed as a count starts to run: a reading that only stands where it is presses nothing.
      dial: {reading: value, from: count.from, run, turn: count.turn, color: written.color ?? nodeColor, press: !still && elapsed >= 0 && elapsed < CROWN_PRESS ? 1 : 0},
    };
  };

  /** The box a plug seats into is pushed for a moment as it lands: the latest, when two seat at once. */
  const pushes = new Map<string, {edge: string; end: 'from' | 'to'; px: number}>();
  for (const plug of moves.plugs) {
    const px = plugPush(frame, plug.land);
    if (px > 0) pushes.set(plug.to, {edge: plug.key, end: plug.reverse ? 'from' : 'to', px});
  }

  const nodes: NodeState[] = visual.nodes.map((node) => {
    const override = overrides.get(node.id);
    const kind = override?.kind ?? node.kind;
    const color = override?.color ?? COLOR_HEX[node.color ?? KIND_COLOR[kind]];
    const glow = glows.get(node.id);
    const event = lastFailEvent(node.id);
    const failed = event === null ? 0 : event.down ? easeOut(ramp(frame, event.frame, 8)) : 1 - easeOut(ramp(frame, event.frame, 10));
    const badge = badges.get(node.id);
    // The second line keeps the last reading written on it until another count, or a `set` that writes it.
    const reading = readingOf(node.id, color);
    const readingWritten = reading !== null && readings.get(node.id)!.frame >= (override?.subFrame ?? -Infinity);
    // A message's own tick or cross shows over a stamp only while it is the stronger.
    const stamp = stampOf(node.id);
    const message = marks.get(node.id) ?? null;
    const mark = stamp && (!message || stamp.strength >= message.strength) ? stamp : message;
    const redraw = redraws.get(node.id);
    const redrawn = redraw && frame >= redraw.frame && frame - redraw.frame < REDRAW_FRAMES ? redraw : null;
    const stands = seen(node.id);
    const drop = stands.leaving === undefined ? dropOf(node.id, stands.since) : undefined;
    const falling = drop ? dropState(frame, drop) : null;
    const push = pushes.get(node.id);
    const going =
      style2 && stands.leaving !== undefined && stands.since !== undefined
        ? {appear: inAt(node.id, frame, stands.since), fade: 1 - easeOut(ramp(frame, stands.leaving, FADE))}
        : undefined;
    const emerging = stands.since !== undefined ? emergingAt(node.id, stands.since) : undefined;
    const emerge = emerging && frame < emerging.frame + EMERGE_FRAMES ? {from: emerging.from, t: easeOut(ramp(frame, emerging.frame, EMERGE_FRAMES))} : undefined;
    return {
      id: node.id,
      kind,
      label: override?.label ?? node.label,
      sub: readingWritten ? reading.sub : (override?.sub ?? node.sub),
      color,
      appear: appearOf(node.id),
      failed,
      shake: event?.down ? shake(frame, event.frame) : 0,
      glow: lit(glow),
      glowColor: glow?.color || color,
      dim: dimmed(dims.get(node.id)),
      pulse: clamp01((pulses.get(node.id) ?? 0) + (event && !event.down ? bell(frame, event.frame, 24) : 0)),
      ...(pings.has(node.id) ? {ping: pings.get(node.id)!} : {}),
      changed: override ? bell(frame, override.frame, 22) : 0,
      badge: badge && badge.text !== '' ? {text: badge.text, color: badge.color ?? color, ...badgeAt(badge)} : null,
      rows: (rows.get(node.id) ?? []).slice(-3).map((row) => ({text: row.text, appear: pop(frame, row.frame)})),
      mark,
      activity: acting(node.id, failed),
      ...(readingWritten ? {reading: true as const} : {}),
      ...(reading ? {dial: reading.dial} : {}),
      ...(redrawn ? {was: {kind: redrawn.kind, label: redrawn.label, sub: redrawn.sub, color: redrawn.color, elapsed: frame - redrawn.frame}} : {}),
      ...(falling ? {drop: falling} : {}),
      ...(push ? {push} : {}),
      ...(node.art !== undefined ? {art: node.art} : {}),
      ...(going ? {going} : {}),
      ...(emerge ? {emerge} : {}),
      ...(override?.port !== undefined ? {port: {text: override.port, appear: override.portFrame! <= 0 ? 1 : pop(frame, override.portFrame!)}} : {}),
    };
  });

  /** The frame from which an arrow is drawn to a box that has been in since `since`: a moment after, or as a dropped box lands. */
  const readyAt = (id: string, since: number): number => dropOf(id, since)?.land ?? (emergingAt(id, since) ? since + EMERGE_FRAMES : since + 5);
  /** How much of an arrow is drawn at a frame: once it is shown and both of its boxes are there; hiding it removes it at once. */
  const drawAt = (edge: {from: string; to: string}, key: string, at: number): number => {
    const line = visibility(toggles.get(key), at);
    const fromStart = visibility(toggles.get(edge.from), at).since;
    const toStart = visibility(toggles.get(edge.to), at).since;
    if (line.since === undefined || line.leaving !== undefined || fromStart === undefined || toStart === undefined) return 0;
    const start = Math.max(line.since, readyAt(edge.from, fromStart), readyAt(edge.to, toStart));
    // On a board a line is drawn along the curve browsers call "ease": a slow first frame, quickest in its first third, long in settling.
    return (board ? cssEase : easeOut)(ramp(at, start, tempo.draw));
  };
  /**
   * The plug and the snap on an arrow at this frame, each over once the arrow has been taken off and shown again: what
   * of them shows, how much of the arrow is drawn, whether a plug has made it solid, and the spark of either.
   */
  const movesOn = (edge: {from: string; to: string}, key: string): {draw: number; solid: boolean; plug?: PlugState; broken?: BreakState; spark?: EdgeState['spark']} => {
    const draw = drawAt(edge, key, frame);
    const line = seen(key);
    if (line.since === undefined || line.leaving !== undefined || (moves.plugs.length === 0 && moves.snaps.length === 0)) return {draw, solid: false};
    const latest = <T extends PlugMove | SnapMove>(list: readonly T[]): T | undefined => {
      let found: T | undefined;
      for (const each of list) if (each.key === key && each.start <= frame && line.since! <= each.start) found = each;
      return found;
    };
    const plug = latest(moves.plugs);
    const snap = latest(moves.snaps);
    // A plug into an arrow that is still snapped as it sets off grows it in anew, as into one that was not there.
    const intoBreak =
      plug !== undefined &&
      snap !== undefined &&
      plug.index > snap.index &&
      plug.start > snap.start &&
      !moves.clears.some((each) => each.index > snap.index && each.frame >= snap.start && each.frame <= plug.start) &&
      !moves.plugs.some((each) => each.key === key && each.index > snap.index && each.index < plug.index && each.land <= plug.start);
    const under = plug !== undefined && !intoBreak && drawAt(edge, key, plug.start - 1) > 0.001;
    const plugged = plug ? plugState(frame, plug, plug.reverse, under) : null;
    const solid = plug !== undefined && frame >= plug.land;
    // A later plug mends a snap as it sets off, once the halves have sprung apart, and by the time it lands; a `clear`
    // after the snap mends it as its halves come back.
    const mended = snap !== undefined && moves.plugs.some((each) => each.key === key && each.index > snap.index && frame >= Math.min(each.land, Math.max(each.start, snap.land + SNAP.recoil)));
    const cleared = snap ? moves.clears.find((each) => each.index > snap.index && each.frame >= snap.start && each.frame <= frame) : undefined;
    const broken = snap && !mended ? breakState(frame, snap, cleared?.frame) : null;
    let spark: EdgeState['spark'];
    if (plug && frame >= plug.land && frame < plug.land + PLUG.spark) spark = {at: plug.reverse ? 0 : 1, t: (frame - plug.land) / PLUG.spark, color: COLOR_HEX.amber};
    if (broken && frame >= snap!.land && frame < snap!.land + SNAP.spark) spark = {at: 0.5, t: (frame - snap!.land) / SNAP.spark, color: theme.fail};
    return {
      // While the halves of a break still show, they are the whole arrow: the plug's line takes over as they go.
      draw: solid ? 1 : plugged && !under && !(intoBreak && broken) ? plugged.grown : draw,
      solid,
      ...(plugged ? {plug: plugged} : {}),
      ...(broken ? {broken} : {}),
      ...(spark ? {spark} : {}),
    };
  };

  const edges: EdgeState[] = edgesDef.map((edge) => {
    const key = edgeKey(edge.from, edge.to);
    const {draw, solid, plug, broken, spark} = movesOn(edge, key);
    const glow = glows.get(key);
    const activity = edgeActivity.get(key);
    return {
      key,
      from: edge.from,
      to: edge.to,
      label: edge.label,
      dashed: !solid && (edge.dashed ?? false),
      both: edge.both ?? false,
      draw,
      opacity: Math.min(clamp01(appearOf(edge.from)), clamp01(appearOf(edge.to))),
      glow: lit(glow),
      glowColor: glow?.color || COLOR_HEX.cyan,
      dim: Math.max(dimmed(dims.get(key)), dimmed(dims.get(edge.from)) * 0.6, dimmed(dims.get(edge.to)) * 0.6),
      active: activity?.strength ?? 0,
      activeColor: activity?.color ?? COLOR_HEX.cyan,
      ...(edge.medium ? {medium: edge.medium} : {}),
      ...(plug ? {plug} : {}),
      ...(broken ? {broken} : {}),
      ...(spark ? {spark} : {}),
    };
  });

  const groups: GroupState[] = groupsDef.map((group) => {
    const glow = glows.get(group.id);
    return {
      id: group.id,
      appear: clamp01(appearOf(group.id)),
      glow: Math.max(lit(glow), pulses.get(group.id) ?? 0),
      glowColor: glow?.color || hex(group.color, COLOR_HEX.slate),
      dim: dimmed(dims.get(group.id)),
    };
  });

  const noteStates: NoteState[] = notes
    .map((note): NoteState => {
      const said = {key: note.key, text: note.text, color: note.color, near: note.near};
      if (!note.big) {
        const up = {...said, appear: pop(frame, note.start) * (1 - easeOut(ramp(frame, note.end, FADE)))};
        if (!note.words) return up;
        return {...up, bubble: {words: note.words.map((word) => ({text: word.text, appear: clamp01((frame - note.start - word.after + 1) / BUBBLE_WORD_FRAMES)}))}};
      }
      // A zoom ends a big word before the camera moves: the word is written over the whole picture, not over a part.
      const zoomed = Math.min(Infinity, ...visual.steps.flatMap((step) => (step.do === 'zoom' && step.ids.length > 0 && step.frame >= note.start ? [step.frame - CAMERA_LEAD] : [])));
      const leaving = ramp(frame, Math.min(note.end, Math.max(note.start + BIG_WORD_FRAMES.pop, zoomed - BIG_WORD_FRAMES.leave)), BIG_WORD_FRAMES.leave);
      return {
        ...said,
        appear: frame < note.start ? 0 : clamp01((frame - note.start + 1) / 3) * (1 - easeIn(leaving)),
        big: {scale: bigScale(frame - note.start) * (1 + 0.06 * leaving)},
      };
    })
    .filter((note) => note.appear > 0.01);

  return {nodes, edges, packets, notes: noteStates, groups, ...(crosses.length > 0 ? {crosses} : {})};
}

/**
 * One arrow crossed by one message: when it sets off and lands, in the frames of the visual it is timed in, and what
 * became of it. `wait` is false for a message whose sender waits for no answer (`wait: false` on its step).
 */
export type Hop = {from: string; to: string; start: number; arrival: number; origin: string; first: boolean; final: boolean; lost: boolean; outcome: 'ok' | 'fail' | undefined; wait: boolean};

/** Every arrow every message of a diagram crosses, in order of setting off, timed as its state times them. */
function hopsOf(visual: ResolvedDiagram, timing: Pick<MessageTiming, 'burstGapOf' | 'wayOf' | 'isDownAt'>): Hop[] {
  const hops: Hop[] = [];
  for (const s of visual.steps) {
    const paths = s.do === 'send' ? [s.path] : s.do === 'broadcast' ? s.to.map((target) => [s.from, target]) : [];
    paths.forEach((path, index) => {
      const count = s.do === 'send' ? (s.count ?? 1) : 1;
      const gap = s.do === 'send' ? timing.burstGapOf(s.frame, path.length - 1, count) : 0;
      const sets = s.frame + broadcastDelay(visual, s, index);
      const way = timing.wayOf(sets, path, count, gap);
      const blocked = s.do === 'send' && s.blocked === true;
      // A blocked message is one that is never answered: nobody waits for it.
      const wait = blocked || ((s.do === 'send' || s.do === 'broadcast') && s.wait === false) ? false : true;
      for (let k = 0; k < count; k++) {
        for (let hop = 0; hop < path.length - 1; hop++) {
          const start = sets + k * gap + way.starts[hop]!;
          const final = hop === path.length - 2;
          const stopped = blocked && final;
          const arrival = start + (stopped ? stopAfter(way.frames[hop]!) : way.frames[hop]!);
          // What is stopped on its way is lost, as what reaches a box that is down is.
          const lost = stopped || timing.isDownAt(path[hop + 1]!, arrival);
          hops.push({from: path[hop]!, to: path[hop + 1]!, start, arrival, origin: path[0]!, first: hop === 0, final, lost, outcome: final && k === count - 1 && (s.do === 'send' || s.do === 'broadcast') ? s.outcome : undefined, wait});
          if (lost) break;
        }
      }
    });
  }
  return hops.sort((a, b) => a.start - b.start);
}

/**
 * Every arrow the messages of a diagram cross, timed as its state times them with these options: what a scene hands
 * the scenes next to it that draw its picture (`around`, through scenes/acting.ts).
 */
export const messageHops = (visual: ResolvedDiagram, options: DiagramStateOptions = {}): Hop[] => hopsOf(visual, messageTiming(visual, options));

/**
 * For each step, the frame at which the first message of a `send` lands: at its last box, or at the box that is down
 * on its way, as `hopsOf` times it. Null for any other step.
 */
export function sendLandings(visual: ResolvedDiagram, options: DiagramStateOptions = {}): Array<number | null> {
  const {burstGapOf, wayOf, isDownAt} = messageTiming(visual, options);
  return visual.steps.map((s) => {
    if (s.do !== 'send') return null;
    const count = s.count ?? 1;
    const way = wayOf(s.frame, s.path, count, burstGapOf(s.frame, s.path.length - 1, count));
    const arrival = (hop: number): number => s.frame + way.starts[hop]! + (s.blocked === true && hop === s.path.length - 2 ? stopAfter(way.frames[hop]!) : way.frames[hop]!);
    let hop = 0;
    while (hop < s.path.length - 2 && !isDownAt(s.path[hop + 1]!, arrival(hop))) hop++;
    return arrival(hop);
  });
}

/**
 * What every box is doing at `frame`, from every message of the scene (those still to come included: a box waits
 * only for an answer that does come) and those of the scenes next to it that draw its picture (`around`): it sends
 * from just before its message sets off until it lands; it receives as one reaches it; it waits from when its message
 * has landed until a message reaches it, if one does in this scene or a later one (`visual.waiting`, which the resolver
 * hands over from scene to scene), unless its message waits for no answer; it is glad when a message brings it a tick
 * (an `ok` outcome), as the answer it waited for may; it is worried while it is down and when a message of its own is
 * lost or turned away; and it is busy between getting a message and sending one on. Pure, like the rest of the state.
 *
 * A box acts on twos, as a hand-drawn character moves: what it is doing is worked out at the even frame of the video
 * at or before `frame` (the visual's frame 0 is the video's frame `origin`), so a person holds each drawing of what it
 * does for two frames, and two scenes that draw it at one moment draw the same drawing.
 */
function activityOf(visual: ResolvedDiagram, exact: number, given: readonly Hop[], origin: number): (id: string, failed: number) => NodeActivity {
  const frame = Math.floor((exact + origin) / 2) * 2 - origin;
  // In order of time, and alike in every scene that is handed them, whichever of its scenes each came from.
  const hops = [...given].sort((a, b) => a.start - b.start || a.arrival - b.arrival || (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) || (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));
  const waitingAtStart = new Set(visual.waiting?.start ?? []);
  const waitingAtEnd = new Set(visual.waiting?.end ?? []);

  return (id, failed) => {
    let sending = 0;
    let receiving = 0;
    let happy = 0;
    let worried = clamp01(failed);
    let busy = 0;
    let toward: {id: string; strength: number} | null = null;
    const face = (other: string, strength: number): void => {
      if (strength > 0.05 && strength >= (toward?.strength ?? 0)) toward = {id: other, strength};
    };
    // The events of waiting: its own messages landing, and messages landing on it.
    const events: Array<{at: number; out: boolean}> = [];
    for (const hop of hops) {
      if (hop.from === id) {
        const strength = frame < hop.start - ACTING.sendLead ? 0 : frame <= hop.arrival ? clamp01((frame - (hop.start - ACTING.sendLead)) / ACTING.sendLead) : clamp01(1 - (frame - hop.arrival) / ACTING.sendFall);
        sending = Math.max(sending, strength);
        face(hop.to, strength);
        if (hop.from === hop.origin && hop.first && hop.wait) events.push({at: hop.arrival + ACTING.waitAfter, out: true});
        if (hop.lost || (hop.final && hop.outcome === 'fail')) {
          const strength = swell(frame, hop.arrival, ACTING.worry);
          worried = Math.max(worried, strength);
          face(hop.to, strength);
        }
      }
      // A message of its own that is lost further along, or turned away at its end.
      if (hop.origin === id && hop.from !== id && (hop.lost || (hop.final && hop.outcome === 'fail'))) worried = Math.max(worried, swell(frame, hop.arrival, ACTING.worry));
      if (hop.to === id && !hop.lost) {
        const strength = swell(frame, hop.arrival, ACTING.receive);
        receiving = Math.max(receiving, strength);
        face(hop.from, strength);
        events.push({at: hop.arrival, out: false});
        if (hop.final && hop.outcome === 'ok') happy = Math.max(happy, swell(frame, hop.arrival, ACTING.joy));
        // Working on it until it sends a message on.
        const next = hops.find((other) => other.from === id && other.start >= hop.arrival - 1);
        if (next && next.start - hop.arrival <= ACTING.busyAtMost && frame >= hop.arrival && frame < next.start) busy = Math.max(busy, 1);
      }
    }
    events.sort((a, b) => a.at - b.at);
    // Waiting: since its last message landed, with no message come back yet, and one still to come. It faces no one
    // while it waits (a person keeps its eyes on its hourglass): what it asked may have gone out scenes ago.
    let pending: {since: number} | null = waitingAtStart.has(id) ? {since: -Infinity} : null;
    for (const event of events) {
      if (event.at > frame) break;
      if (event.out) pending = {since: event.at};
      // The answer it waited for ends its wait. It looks up at it as at any message; it is glad only if it brings a
      // tick (above), as the answer video 1's customer waits for does: an answer may be a question back ("allow?").
      else pending = null;
    }
    let waiting = 0;
    if (pending && (events.some((event) => !event.out && event.at > frame) || waitingAtEnd.has(id))) waiting = pending.since === -Infinity ? 1 : clamp01((frame - pending.since) / ACTING.waitRise);
    return {sending, waiting, receiving, happy, worried, busy, toward: (toward as {id: string} | null)?.id ?? null};
  };
}
