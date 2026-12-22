/**
 * The camera of a diagram's board (style 2): a `zoom` step pushes in on the things it names and holds there until the
 * next one, and `shake` on a `fail`, a `stamp`, a `send` or a `snap` jolts the picture. Only the picture moves: the notes in the
 * strip under the stage, big words, the captions, the header and the cast stay where they are. A zoom takes into its
 * framing what is said or noted by a box it shows while it holds, so that no bubble is cut, and the stamps of the boxes
 * it names, a padlock of style 2 reaching well past its box.
 *
 * Pure: the view at a frame is a function of the visual, its layout, the stage, the scene's bounds and the frame.
 * The scene draws it (DiagramScene), Dr. Punch looks through it (scenes/board.ts) and the lint checks it (lint.ts).
 */
import {FPS} from '../../../core/constants';
import type {ResolvedDiagram} from '../../../core/resolve';
import {easeInOut, ramp} from '../../kit/anim';
import {around2, type Box, type Point} from '../../kit/geometry';
import {badgeBox, markBoxBy, markShown} from '../../kit/card';
import {HEADER, type Rect} from '../../theme';
import {CARRY_FRAMES} from '../transition';
import {nearNoteBox, type DiagramLayout} from './layout';
import {CAMERA_LEAD, DROP, PLUG, SNAP, moveFrames} from './moves';
import {nearNoteSpans, sendLandings, type DiagramStateOptions, type NodeState} from './state';

/**
 * A zoom starts `lead` frames before its word and takes `frames`, so the framing is half there on the word. It frames
 * what it names with `pad` px round it, at most `most` times unless the step says how large.
 */
export const CAMERA = {lead: CAMERA_LEAD, frames: 14, pad: 40, most: 1.8} as const;
/** A box or an arrow that reaches this far past the edge of a zoomed view is cut off: it is faded out instead, in px. */
export const CUT = 6;
/** A shake: `frames` long, `reach` px at first, dying away. */
export const SHAKE = {frames: 8, reach: 7} as const;
/** How far past the stage a picture barely zoomed is still drawn, in px: none once it is `over` larger. */
const SLACK = {px: 24, over: 0.2} as const;
/** How far in from its top and foot a zoomed picture fades where it cuts through something, in px. */
export const SOFT_EDGE = 36;
/** A box a zoom shows this much of is one it shows. */
export const SHOWN = 0.75;
/** What stands by a box is framed with a zoom that is held at least this long while it is up, in frames. */
export const SAID_HELD = FPS / 2;
/** A view this close to 1 is the whole picture. */
const WHOLE = 1.001;

/** What the scene a camera is in asks of it, in the frames of the visual it draws. */
export type CameraBounds = {
  /** No move starts before this frame: a picture carried on is whole while the two scenes dissolve. */
  from: number;
  /** The scene's last frame: the camera is back at the whole picture by it, and nothing jolts it after. `Infinity` for a scene that never ends. */
  end: number;
  /** The highest the picture may be shown, in px of the frame: under a case note at the top of the stage. */
  ceiling?: number;
  /** While the header is up: until `until`, the picture right of `x` and below `y` is left out, clear of the player's buttons. */
  column?: {until: number; x: number; y: number};
  /**
   * The scene after dissolves over this one (style 2): the camera holds its last framing to the end and fades with the
   * picture, rather than moving back while it leaves.
   */
  hold?: true;
};

/** The point of the picture drawn in the middle of the window, and how large it is drawn. */
export type Framing = {scale: number; cx: number; cy: number};

type ZoomStep = Extract<ResolvedDiagram['steps'][number], {do: 'zoom'}>;

export type CameraPlan = {
  stage: Rect;
  /**
   * Where a framing is centred and what it must fit in: the stage, its top lowered under a case note, or raised towards
   * the header for a bubble above a box of the top row that a zoom holds.
   */
  window: Rect;
  /** Each zoom of the visual, in order, and the part of the picture it frames: null when it names nothing drawn. */
  zooms: Array<{step: ZoomStep; focus: Rect | null}>;
  /** The framing on the first frame: a zoom cued as the scene starts is a cut. */
  start: Framing;
  /** The moves, in order: from the frame `at`, over `CAMERA.frames`, from the framing then to `to`. */
  moves: Array<{at: number; from: Framing; to: Framing}>;
  /** The frames a shake starts at. */
  jolts: number[];
  bounds: CameraBounds;
};

/**
 * The picture at one frame: a point p of it is drawn at (x + scale * p.x, y + scale * p.y), inside `clip` when set.
 * `soft` is how far it fades in from the top and the foot of the clip, where the zoom cuts the picture off there.
 */
export type Shot = {scale: number; x: number; y: number; clip: Array<[number, number]> | null; soft: {top: number; bottom: number}};

/** Whether anything moves the camera of this visual. A scene where nothing does is drawn as it always was. */
export const hasCamera = (visual: ResolvedDiagram): boolean => visual.steps.some((step) => step.do === 'zoom' || ('shake' in step && step.shake === true));

/**
 * The bounds of the camera of a scene `durationInFrames` long, in the frames of a visual played `early` frames ahead of
 * it (`playScene`): a scene that carries the picture on moves only once the two have dissolved into one.
 */
export const cameraBounds = (durationInFrames: number, early: number, ceiling?: number, hold?: boolean): CameraBounds => ({
  from: early > 0 ? early + CARRY_FRAMES : 0,
  end: early + durationInFrames - 1,
  ...(ceiling === undefined ? {} : {ceiling}),
  ...(hold ? {hold: true} : {}),
});

export function cameraWindow(stage: Rect, ceiling?: number): Rect {
  const y = Math.max(stage.y, ceiling ?? stage.y);
  return {x: stage.x, y, width: stage.width, height: stage.y + stage.height - y};
}

const wholeOf = (window: Rect): Framing => ({scale: 1, cx: window.x + window.width / 2, cy: window.y + window.height / 2});

/**
 * The box round everything a zoom names (boxes, groups, and both ends of an arrow) and what is `beside` it. Null when it
 * names nothing drawn.
 */
export function focusOf(ids: readonly string[], layout: Pick<DiagramLayout, 'boxes' | 'groups'>, beside: readonly Box[] = []): Rect | null {
  const named: Box[] = ids
    .flatMap((ref) => (ref.includes('>') ? ref.split('>') : [ref]))
    .flatMap((id) => {
      const box = layout.boxes[id] ?? layout.groups.find((group) => group.id === id)?.box;
      return box ? [box] : [];
    });
  if (named.length === 0) return null;
  const boxes = [...named, ...beside];
  const left = Math.min(...boxes.map((box) => box.cx - box.w / 2));
  const top = Math.min(...boxes.map((box) => box.cy - box.h / 2));
  return {x: left, y: top, width: Math.max(...boxes.map((box) => box.cx + box.w / 2)) - left, height: Math.max(...boxes.map((box) => box.cy + box.h / 2)) - top};
}

/** How large what `focus` holds can be drawn with `CAMERA.pad` round it in `window`. */
export const fitScale = (focus: Rect, window: Rect): number => Math.min(window.width / (focus.width + 2 * CAMERA.pad), window.height / (focus.height + 2 * CAMERA.pad));

const clampTo = (value: number, low: number, high: number): number => (high < low ? (low + high) / 2 : Math.min(high, Math.max(low, value)));

/**
 * The framing of a zoom: what it names (and what is `beside` it) centred, as large as fits with its room round it (at
 * most `CAMERA.most`, or `asked` when the step says), and never so far off centre that anything outside the window
 * would show, but for a stamp that itself reaches past it (`stamps`).
 */
export function framingOf(ids: readonly string[], layout: Pick<DiagramLayout, 'boxes' | 'groups'>, window: Rect, asked?: number, beside?: readonly Box[], stamps: readonly Box[] = []): Framing {
  const focus = focusOf(ids, layout, [...(beside ?? []), ...stamps]);
  if (!focus) return wholeOf(window);
  const fit = fitScale(focus, window);
  const scale = Math.max(1, asked !== undefined ? Math.min(asked, fit) : Math.min(CAMERA.most, fit));
  if (scale <= WHOLE) return wholeOf(window);
  const half = {w: window.width / (2 * scale), h: window.height / (2 * scale)};
  const left = Math.min(window.x, ...stamps.map((box) => box.cx - box.w / 2));
  const top = Math.min(window.y, ...stamps.map((box) => box.cy - box.h / 2));
  const right = Math.max(window.x + window.width, ...stamps.map((box) => box.cx + box.w / 2));
  const bottom = Math.max(window.y + window.height, ...stamps.map((box) => box.cy + box.h / 2));
  return {
    scale,
    cx: clampTo(focus.x + focus.width / 2, left + half.w, right - half.w),
    cy: clampTo(focus.y + focus.height / 2, top + half.h, bottom - half.h),
  };
}

/**
 * Part of the way from one framing to another: the scale along a curve of equal ratios and the centre along a straight
 * line, which keeps every framing between two that stay inside the window inside it too.
 */
const between = (a: Framing, b: Framing, t: number): Framing => {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return {scale: a.scale * (b.scale / a.scale) ** t, cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t};
};

/** The framing at a frame: that of the last move that has started, as far as it has got. */
export function framingAt(plan: Pick<CameraPlan, 'start' | 'moves'>, frame: number): Framing {
  let move: CameraPlan['moves'][number] | undefined;
  for (const each of plan.moves) if (each.at <= frame) move = each;
  return move ? between(move.from, move.to, easeInOut(ramp(frame, move.at, CAMERA.frames))) : plan.start;
}

/** Whether a framing shows the whole of a box of the picture, to `CUT` px: at its own size every box is shown. */
function wholeIn(plan: Pick<CameraPlan, 'stage' | 'window' | 'bounds'>, framing: Framing, box: Box, frame: number): boolean {
  if (framing.scale <= WHOLE) return true;
  const seen = seenBox(shotOf(framing, plan.window), box);
  const [left, top, right, bottom] = shownRect(plan, framing.scale);
  const column = plan.bounds.column && frame < plan.bounds.column.until ? plan.bounds.column : null;
  if (column && seen.cx + seen.w / 2 > column.x + CUT && seen.cy + seen.h / 2 > column.y + CUT) return false;
  return seen.cx - seen.w / 2 >= left - CUT && seen.cx + seen.w / 2 <= right + CUT && seen.cy - seen.h / 2 >= top - CUT && seen.cy + seen.h / 2 <= bottom + CUT;
}

/**
 * How much of a box of the picture is drawn at a frame, 0 to 1: a zoomed view never slices a box or an arrow at its edge,
 * what it would cut is faded out instead, over the first half of the move that cuts it, and back in over the second half
 * of the one that shows it whole again.
 */
export function cameraAlpha(plan: CameraPlan, frame: number, box: Box): number {
  let move: CameraPlan['moves'][number] | undefined;
  for (const each of plan.moves) if (each.at <= frame) move = each;
  if (!move) return wholeIn(plan, plan.start, box, frame) ? 1 : 0;
  const before = wholeIn(plan, move.from, box, frame);
  const after = wholeIn(plan, move.to, box, frame);
  if (before === after) return before ? 1 : 0;
  const half = CAMERA.frames / 2;
  return before ? 1 - ramp(frame, move.at, half) : ramp(frame, move.at + half, half);
}

/** A box with what hangs on it, its badge and its mark (`markAt`, its place from the box's top left corner): what a view has to show to show the box. */
export function reachOf(node: Pick<NodeState, 'badge' | 'mark'>, box: Box, markAt: Point | undefined): Box {
  const badged = node.badge && node.badge.appear > 0.01 ? around2(box, badgeBox(node.badge.text, box)) : box;
  return node.mark && markAt && markShown(node.mark.strength) > 0.01 ? around2(badged, markBoxBy(node.mark, markAt, box)) : badged;
}

/** A note by a box, speech bubbles among them: where it is drawn, and when it is up. */
export type BoxNote = {step: ResolvedDiagram['steps'][number]; near: string; anchor: Box; box: Box; start: number; end: number};

/** The notes by the boxes of a diagram that its layout places, each with where it is drawn and when it is up. */
export function notesBy(visual: ResolvedDiagram, layout: Pick<DiagramLayout, 'boxes'>, stage: Rect): BoxNote[] {
  return nearNoteSpans(visual.steps).flatMap(({step, start, end}) => {
    const near = step.near!;
    const anchor = layout.boxes[near];
    return anchor ? [{step, near, anchor, box: nearNoteBox(step, anchor, stage), start, end}] : [];
  });
}

/** The stamps by the boxes of a diagram, each with the room it takes at its full size and when it stands. */
function stampsBy(visual: ResolvedDiagram, layout: Pick<DiagramLayout, 'boxes' | 'marks'>): Array<{id: string; box: Box; start: number; end: number}> {
  return visual.steps.flatMap((step) => {
    if (step.do !== 'stamp' || step.stamp === 'none') return [];
    const card = layout.boxes[step.id];
    const at = layout.marks[step.id];
    if (!card || !at) return [];
    const ends = visual.steps.flatMap((other) => (other.frame > step.frame && (other.do === 'clear' || (other.do === 'stamp' && other.id === step.id)) ? [other.frame] : []));
    const big = visual.style === 2 && (step.stamp === 'locked' || step.stamp === 'unlocked');
    return [{id: step.id, box: markBoxBy({strength: 1, ...(big ? {big: true as const} : {})}, at, card), start: step.frame, end: Math.min(Infinity, ...ends)}];
  });
}

/** `window` with its top raised to `top`, no higher than a case note at the top of the stage or the foot of the header. */
function raised(window: Rect, top: number, ceiling?: number): Rect {
  const y = Math.min(window.y, Math.max(top, ceiling ?? HEADER.y + HEADER.height - 3));
  return {...window, y, height: window.y + window.height - y};
}

/** The shot of a framing in `window`, before any jolt. */
const shotOf = ({scale, cx, cy}: Framing, window: Rect): Pick<Shot, 'scale' | 'x' | 'y'> => ({scale, x: window.x + window.width / 2 - scale * cx, y: window.y + window.height / 2 - scale * cy});

/**
 * The camera of a diagram scene, or null when nothing moves it. `timing` is what the scene's state is computed with:
 * a `send` shakes the picture as it lands, a `snap` as its arrow breaks.
 */
export function cameraPlan(visual: ResolvedDiagram, layout: DiagramLayout, stage: Rect, bounds: CameraBounds, timing: DiagramStateOptions = {}): CameraPlan | null {
  if (!hasCamera(visual)) return null;
  const base = cameraWindow(stage, bounds.ceiling);
  const zooms = visual.steps.flatMap((step) => (step.do === 'zoom' ? [step] : [])).sort((a, b) => a.frame - b.frame);
  // The move back to the whole picture, over by the last frame: a zoom that would start after it is never seen. A
  // picture the next one dissolves over holds its framing instead, and fades with it.
  const back = bounds.hold ? bounds.end + 1 : bounds.end - CAMERA.frames;
  // A zoom cued as a new picture starts is a cut: the scene opens on it.
  const cut = (zoom: ZoomStep): boolean => zoom.frame <= 0 && bounds.from <= 0;
  const starts = (zoom: ZoomStep): number => (cut(zoom) ? 0 : Math.max(bounds.from, zoom.frame - CAMERA.lead));
  const seen = zooms.filter((zoom) => cut(zoom) || starts(zoom) < back);

  // What is said or noted by a box a zoom shows while it holds: its framing takes that in, or it would be cut.
  const said = notesBy(visual, layout, stage);
  const beside = new Map<ZoomStep, BoxNote[]>();
  seen.forEach((zoom, index) => {
    const plain = framingOf(zoom.ids, layout, base, zoom.scale);
    if (said.length === 0 || plain.scale <= WHOLE) return;
    const next = seen[index + 1];
    const from = cut(zoom) ? 0 : starts(zoom) + CAMERA.frames;
    const to = next ? starts(next) : Number.isFinite(back) ? back : Infinity;
    const shot = shotOf(plain, base);
    beside.set(zoom, said.filter((note) => Math.min(note.end, to) - Math.max(note.start, from) >= SAID_HELD && shownShare({window: base}, shot, note.anchor) >= SHOWN));
  });
  const tops = [...beside.values()].flat().map((note) => note.box.cy - note.box.h / 2);
  const window = tops.length > 0 ? raised(base, Math.min(...tops), bounds.ceiling) : base;
  // The stamps of the boxes a zoom names that stand while it holds: its framing takes them in too.
  const stamps = stampsBy(visual, layout);
  const stamped = (zoom: ZoomStep): Box[] => {
    const index = seen.indexOf(zoom);
    if (index < 0 || stamps.length === 0) return [];
    const next = seen[index + 1];
    const from = cut(zoom) ? 0 : starts(zoom);
    const to = next ? starts(next) : Number.isFinite(back) ? back : Infinity;
    const named = new Set(zoom.ids.flatMap((ref) => ref.split('>')));
    return stamps.filter((stamp) => named.has(stamp.id) && stamp.start < to && stamp.end > from).map((stamp) => stamp.box);
  };
  /** A stamp over a case note at the top is hidden by it: the framing does not reach up there for it. */
  const under = (box: Box): Box => {
    const top = Math.max(box.cy - box.h / 2, bounds.ceiling ?? -Infinity);
    const foot = box.cy + box.h / 2;
    return {cx: box.cx, cy: (top + foot) / 2, w: box.w, h: Math.max(0, foot - top)};
  };
  const framed = zooms.map((step) => {
    const extra = (beside.get(step) ?? []).flatMap((note) => [note.box, note.anchor]);
    const stamps = stamped(step).map(under);
    return {step, focus: focusOf(step.ids, layout, [...extra, ...stamps]), to: framingOf(step.ids, layout, window, step.scale, extra, stamps)};
  });

  let start = wholeOf(window);
  const moves: CameraPlan['moves'] = [];
  const move = (at: number, to: Framing): void => {
    moves.push({at, from: framingAt({start, moves}, at), to});
  };
  const heading = (): Framing => (moves.length > 0 ? moves[moves.length - 1]!.to : start);
  // What a drop or a plug brings in has to be seen coming: from a framing that would cut it off, the camera goes back to
  // the whole picture first.
  const arrivals = visual.steps.flatMap((step) => {
    if (step.do !== 'drop' && step.do !== 'plug') return [];
    const boxes = step.ids.flatMap((ref) => ref.split('>')).flatMap((id) => (layout.boxes[id] ? [layout.boxes[id]!] : []));
    const {start: begins} = moveFrames(step, step.do === 'drop' ? DROP.least : PLUG.least);
    return [{at: Math.max(bounds.from, begins - CAMERA.frames), boxes}];
  });
  const events = [
    ...framed.filter(({step}) => seen.includes(step)).map(({step, to}) => ({at: cut(step) ? -1 : starts(step), zoom: {step, to}, boxes: null})),
    ...arrivals.map(({at, boxes}) => ({at, zoom: null, boxes})),
  ].sort((a, b) => a.at - b.at);
  for (const event of events) {
    if (event.zoom) {
      if (cut(event.zoom.step)) start = event.zoom.to;
      else move(event.at, event.zoom.to);
    } else if (event.at < back && !event.boxes!.every((box) => wholeIn({stage, window, bounds}, heading(), box, event.at))) {
      move(event.at, wholeOf(window));
    }
  }
  if (!bounds.hold && Number.isFinite(back) && heading().scale > WHOLE) move(back, wholeOf(window));

  // A jolt shakes the picture only while the scene is whole. One cued before the scene begins was shown by the scene
  // before; one due while a carried scene still dissolves in over it waits until it has.
  const begins = bounds.from > 0 ? bounds.from - CARRY_FRAMES : 0;
  const landings = visual.steps.some((step) => step.do === 'send' && step.shake) ? sendLandings(visual, timing) : [];
  const jolts = visual.steps.flatMap((step, index) => {
    if (!('shake' in step) || step.shake !== true) return [];
    // A message shakes it as it lands, a snap as its arrow breaks, the others on their word.
    const at = step.do === 'send' ? landings[index] : step.do === 'snap' ? moveFrames(step, SNAP.least).land : step.frame;
    return at === null || at === undefined || at < begins ? [] : [Math.max(at, bounds.from)];
  });
  return {stage, window, zooms: framed.map(({step, focus}) => ({step, focus})), start, moves, jolts, bounds};
}

/** How far a shake moves the picture at a frame: a sharp jolt from side to side, dying away. */
export function joltAt(jolts: readonly number[], frame: number): Point {
  let x = 0;
  let y = 0;
  for (const at of jolts) {
    const k = Math.floor(frame) - at;
    if (k < 0 || k >= SHAKE.frames) continue;
    const reach = SHAKE.reach * (1 - k / SHAKE.frames);
    x = reach * (k % 2 === 0 ? 1 : -1);
    y = 0.4 * reach * (k % 4 < 2 ? 1 : -1);
  }
  return {x, y};
}

/** The part of the frame a picture zoomed `scale` times is drawn in: its left, top, right and bottom. */
function shownRect(plan: Pick<CameraPlan, 'stage' | 'window' | 'bounds'>, scale: number): [number, number, number, number] {
  const {stage, bounds} = plan;
  const slack = SLACK.px * Math.max(0, 1 - (scale - 1) / SLACK.over);
  return [stage.x - slack, bounds.ceiling ?? Math.min(stage.y - slack, plan.window.y), stage.x + stage.width + slack, stage.y + stage.height + Math.min(2, slack)];
}

/**
 * Where the zoomed picture is drawn: the stage, and nothing under it (the strip's notes), with no room above a case
 * note and, while the header is up, none in the corner under the player's buttons. A picture at its size is not
 * clipped, and one barely larger keeps a little room round the stage, so nothing is cut off as a zoom begins.
 */
function clipOf(plan: CameraPlan, scale: number, frame: number): Shot['clip'] {
  if (scale <= WHOLE) return null;
  const {bounds} = plan;
  const [left, top, right, bottom] = shownRect(plan, scale);
  const column = bounds.column && frame < bounds.column.until ? bounds.column : null;
  return column
    ? [[left, top], [right, top], [right, column.y], [column.x, column.y], [column.x, bottom], [left, bottom]]
    : [[left, top], [right, top], [right, bottom], [left, bottom]];
}

/**
 * How far the picture fades in at the top and the foot of the window: as far as it is cut off there, up to
 * `SOFT_EDGE`, so a box sliced by the edge leaves softly and one the window stops at stays whole.
 */
function softOf(window: Rect, scale: number, y: number): Shot['soft'] {
  if (scale <= WHOLE) return {top: 0, bottom: 0};
  const foot = window.y + window.height;
  return {top: clampTo(window.y * (1 - scale) - y, 0, SOFT_EDGE), bottom: clampTo(y + scale * foot - foot, 0, SOFT_EDGE)};
}

/** The picture at a frame. `still` leaves the shakes out: the cast looks at where things are, not at their jolts. */
export function cameraAt(plan: CameraPlan, frame: number, still = false): Shot {
  const {scale, cx, cy} = framingAt(plan, frame);
  const {window} = plan;
  // Past the scene's last frame it dissolves into the next one, which stands still.
  const jolt = still || frame > plan.bounds.end ? {x: 0, y: 0} : joltAt(plan.jolts, frame);
  const y = window.y + window.height / 2 - scale * cy;
  return {scale, x: window.x + window.width / 2 - scale * cx + jolt.x, y: y + jolt.y, clip: clipOf(plan, scale, frame), soft: softOf(window, scale, y)};
}

/** Where a point of the picture is drawn in a shot. */
export const seenPoint = (shot: Pick<Shot, 'scale' | 'x' | 'y'>, point: Point): Point => ({x: shot.x + shot.scale * point.x, y: shot.y + shot.scale * point.y});

/** Where a box of the picture is drawn in a shot. */
export const seenBox = (shot: Pick<Shot, 'scale' | 'x' | 'y'>, box: Box): Box => ({cx: shot.x + shot.scale * box.cx, cy: shot.y + shot.scale * box.cy, w: shot.scale * box.w, h: shot.scale * box.h});

/** How much of a box of the picture a zoomed shot shows in the camera's window, 0 to 1. */
export function shownShare(plan: Pick<CameraPlan, 'window'>, shot: Pick<Shot, 'scale' | 'x' | 'y'>, box: Box): number {
  const seen = seenBox(shot, box);
  const {window} = plan;
  const width = Math.max(0, Math.min(seen.cx + seen.w / 2, window.x + window.width) - Math.max(seen.cx - seen.w / 2, window.x));
  const height = Math.max(0, Math.min(seen.cy + seen.h / 2, window.y + window.height) - Math.max(seen.cy - seen.h / 2, window.y));
  return (width * height) / (seen.w * seen.h);
}

/**
 * A box of the picture where a zoomed shot draws it, held inside the camera's window, so that whoever looks at what is
 * out of view looks towards it. At its size the picture has its boxes where they are.
 */
export function heldBox(plan: Pick<CameraPlan, 'window'>, shot: Pick<Shot, 'scale' | 'x' | 'y'>, box: Box): Box {
  if (shot.scale <= WHOLE) return box;
  const seen = seenBox(shot, box);
  const {window} = plan;
  const w = Math.min(seen.w, window.width);
  const h = Math.min(seen.h, window.height);
  return {cx: clampTo(seen.cx, window.x + w / 2, window.x + window.width - w / 2), cy: clampTo(seen.cy, window.y + h / 2, window.y + window.height - h / 2), w, h};
}

/** A point of the picture where a zoomed shot draws it, held inside the camera's window. */
export function heldPoint(plan: Pick<CameraPlan, 'window'>, shot: Pick<Shot, 'scale' | 'x' | 'y'>, point: Point): Point {
  if (shot.scale <= WHOLE) return point;
  const seen = seenPoint(shot, point);
  const {window} = plan;
  return {x: clampTo(seen.x, window.x, window.x + window.width), y: clampTo(seen.y, window.y, window.y + window.height)};
}
