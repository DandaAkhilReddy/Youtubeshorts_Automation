/**
 * What is drawn over what in a diagram, found by replaying the scene as the
 * renderer plays it. Every frame is laid out as it is drawn, and whatever is on
 * screen at that moment is tested against what else is.
 *
 * Time matters, which is why this is a replay and not a look at the layout. A
 * badge that appears once a message has landed is not in the way of its label,
 * and one that is already there is. An arrow that is declared now and shown in a
 * later scene runs behind nothing, and a note that has gone covers no arrowhead.
 *
 * Pure: no React.
 */
import type {ResolvedDiagram} from '../../../core/resolve';
import type {Cargo} from '../../../core/storyboard';
import {badgeBox, cardSwell, markShown, markSize} from '../../kit/card';
import {angleOn, arrowHeadCorners, distanceToSegment, pointOn, reverseCurve, route, segmentDistance, type Box, type Curve, type Point} from '../../kit/geometry';
import type {Rect} from '../../theme';
import type {ScenePlay} from '../play';
import {
  ARROW_HEAD,
  MAX_DATA_ROWS,
  arrowHeadShown,
  bubbleTail,
  cargoBox,
  dataRowBox,
  edgeLabelBox,
  edgeLabelShown,
  groupTitleBox,
  groupTitleInk,
  headRadius,
  messageLabelBox,
  messageLabelShown,
  nearNoteBox,
  type DiagramLayout,
  hopLengths,
} from './layout';
import type {Tempo} from '../../templates';
import {BURST_STAGGER, HOP_FRAMES, computeDiagramState, edgeKey, type MarkType, type NodeState} from './state';

type Step = ResolvedDiagram['steps'][number];

/** Something a message label or a note is drawn over; a message label goes under a note. */
export type Covered =
  | {kind: 'box'; id: string}
  | {kind: 'badge'; id: string; text: string}
  | {kind: 'row'; id: string; text: string}
  /** A message's tick or cross, or a stamp, which stays (`held`). */
  | {kind: 'mark'; id: string; type: MarkType; held: boolean}
  | {kind: 'arrow label'; from: string; to: string; text: string}
  | {kind: 'group title'; id: string; text: string}
  /** A note about a box; `bubble` when it is a speech bubble (style 2). */
  | {kind: 'note'; near: string; text: string; bubble?: true}
  | {kind: 'message label'; step: number; text: string};

/**
 * What draws a card a little larger for a moment: a message reaching it, a `pulse` step pinging it, a `recover`
 * step bringing it back up, a `set` step changing its value.
 */
export type SwellCause = 'message' | 'ping' | 'recover' | 'set';
/** Every cause, in the order they are named. */
export const SWELL_CAUSES: readonly SwellCause[] = ['message', 'ping', 'recover', 'set'];

/**
 * Two things that are on screen together, one drawn over the other. `step` is an
 * index in the steps of the scene as it is played, `edge` and `other` in its
 * edges; a group is named by its id.
 */
export type Overlap =
  | {kind: 'label'; step: number; label: string; from: string; to: string; covered: Covered}
  /**
   * A message label that reaches a box, or a badge, row or mark of one, only while that box (`owner`) is drawn
   * larger: everything on a card is drawn with it. `causes` is what drew it larger whenever the label reached it,
   * other than the label's own message; none, when only that did (landing on a box it goes on from).
   */
  | {kind: 'label crowds'; step: number; label: string; from: string; to: string; covered: Covered; owner: string; causes: SwellCause[]}
  /**
   * A row stored under a box (the `index`-th shown there, put there by `step`) over the head of an arrow: see
   * `hidesHead`. `atRest` is false when it hides the head only while the box is drawn larger, as everything on a card
   * is drawn with it; `causes` is then what drew it larger whenever it did.
   */
  | {kind: 'row over head'; step: number; id: string; text: string; index: number; edge: number; atRest: boolean; causes: SwellCause[]}
  | {kind: 'arrow behind box'; edge: number; box: string}
  | {kind: 'arrow through title'; edge: number; group: string}
  | {kind: 'arrow labels'; edge: number; other: number}
  | {kind: 'arrow label over box'; edge: number; box: string}
  /** The label of an arrow over the head of that same arrow: see `labelHidesHead`. */
  | {kind: 'arrow label over head'; edge: number}
  | {
      kind: 'badge over arrow';
      step: number;
      edge: number;
      /** The head of the arrow, the end of its line just behind the head, or the start of an arrow that has no head there. */
      part: 'head' | 'end' | 'start';
      /** False when the badge only reaches the arrow while its card is drawn larger. */
      atRest: boolean;
      /** The largest its card was drawn while badge and arrow were on screen together, 1 being its size at rest. */
      swell: number;
      /** When the badge only reaches the arrow while its card is drawn larger: what drew it larger whenever it did. */
      causes: SwellCause[];
    }
  /** A note about a box, over the head of an arrow, or over the start of one that has no head there. */
  | {kind: 'note over arrow'; step: number; edge: number; part: 'head' | 'start'}
  | {kind: 'note over'; step: number; covered: Covered}
  /**
   * A message that travels as a thing (`cargo`, style 2), on its way over or under something: a box it does not leave
   * or reach, or something on one, a label, a title or a note.
   */
  | {kind: 'cargo'; step: number; cargo: Cargo; from: string; to: string; covered: Covered};

/** Pairs the layout alone puts on top of each other. Whether they are ever on screen together is for the replay to find. */
export type Clashes = {
  behind: Array<{edge: number; box: string}>;
  through: Array<{edge: number; group: string}>;
  /** Two arrow labels: the arrow listed later, then the one listed earlier. */
  labels: Array<{edge: number; other: number}>;
  labelOverBox: Array<{edge: number; box: string}>;
  /** Arrows whose own label hides their head. */
  labelOverHead: number[];
};

/** Two things that overlap by less than this many pixels only touch. */
const TOUCH = 3;
/** Something that is still fading in, or has nearly faded out, is not in anybody's way. */
const THERE = 0.6;
/** Half the width of the line an arrow is drawn with in the first design. */
const LINE_HALF = 1.75;
/** An arrow that slips behind a card for less than this is still seen to pass it. */
const BEHIND = 8;
/**
 * How long after it fires, or after its last message has landed, a step can
 * still change what is on screen. A note stays up longest, about three seconds;
 * a tick, a pulse, a badge or a box popping in is over well within that.
 */
const AFTERMATH = 100;

const overlap = (a: Box, b: Box, margin = TOUCH): boolean => Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 - margin && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 - margin;

const inside = (p: Point, box: Box, grow = 0): boolean => Math.abs(p.x - box.cx) <= box.w / 2 + grow && Math.abs(p.y - box.cy) <= box.h / 2 + grow;

/** Points along a curve, about two pixels apart, from parameter `from` to `to`. */
function along(curve: Curve, from = 0, to = 1): Point[] {
  const count = Math.max(1, Math.ceil((curve.length * Math.abs(to - from)) / 2));
  return Array.from({length: count + 1}, (_, index) => pointOn(curve, from + ((to - from) * index) / count));
}

/**
 * How many pixels of a line are hidden behind a card: all of its width under the
 * card. Corners count as card, as they are in a look that draws square ones; in a
 * look with round corners a line that only cuts a corner shows a little more.
 */
function hiddenLength(line: readonly Point[], card: Box): number {
  const under = (p: Point): boolean => Math.abs(p.x - card.cx) <= card.w / 2 - LINE_HALF && Math.abs(p.y - card.cy) <= card.h / 2 - LINE_HALF;
  let hidden = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    if (under({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2})) hidden += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return hidden;
}

/** Whether the line of an arrow crosses the letters of a group's title, given the frame of the group. */
export function arrowThroughTitle(curve: Curve, frame: Box, title: string): boolean {
  const ink = groupTitleInk(frame, title);
  return along(curve).some((p) => inside(p, ink, LINE_HALF));
}

const curvesOf = (visual: Pick<ResolvedDiagram, 'edges'>, layout: DiagramLayout): Array<Curve | null> =>
  (visual.edges ?? []).map((edge) => {
    const from = layout.boxes[edge.from];
    const to = layout.boxes[edge.to];
    return from && to ? route(from, to, layout.routeStyle) : null;
  });

/** The corners of the head an arrow has at one of its ends, as the layout sizes it. */
const headAt = (curve: Curve, end: 'start' | 'finish'): [Point, Point, Point] =>
  end === 'finish' ? arrowHeadCorners(curve.p1, angleOn(curve, 1), ARROW_HEAD) : arrowHeadCorners(curve.p0, angleOn(curve, 0) + 180, ARROW_HEAD);

/**
 * How far the ink of an arrowhead reaches past the sides of the triangle the layout gives it (`headAt`), in any
 * design, and never past its back. The whiteboard draws a head as two strokes of marker inside that triangle; gone
 * over bolder while a message is on its arrow, their outer edges reach half that stroke's width and their bow past
 * its sides (design/sketch/Wire.tsx, `headSideReach`: 3.9 px). The first design fills the triangle exactly.
 * tests/scenes/lint.test.ts holds every template to it.
 *
 * A badge is tested against the triangle grown by this much (`headInk`). A note is tested against the triangle and
 * the two strokes beside its sides, which end short of its back (`noteOverHead`).
 */
export const HEAD_REACH = 3.9;

/**
 * Where the line of the bolder stroke the whiteboard goes over an arrowhead with ends at the furthest from its point,
 * in px: this far back along the arrow and this far out to either side, where the longest such stroke (13.9 px) ends
 * at the widest spread (28 degrees, design/sketch/Wire.tsx). The ink of a head that is outside its triangle, black
 * or bolder, is within `HEAD_REACH` of the two lines from the point to there (the black strokes are a pixel longer and
 * a pixel thinner): none of it is beside the back corners. tests/scenes/lint.test.ts holds every head the whiteboard
 * draws to it.
 */
export const HEAD_STROKE_END = {back: 12.29, out: 6.54} as const;

/**
 * What a note hides of what it is drawn over: its box (`noteBox`) less `inset` px all round, its corners rounded by
 * `radius` px. The whiteboard lays a note on a sheet 1.6 px in from its box, its edge wavering by 0.6 px, its corners
 * rounded by 12 px or more; where it smooths its edge it can come out up to about a pixel further, which in rows and
 * circles of boxes, under hundreds of note texts, never covered a stroke of a head that this sheet clears. The first
 * design's note is as large as its box, its corners rounded by 16 px.
 */
export const NOTE_SHEET = {inset: 1, radius: 12} as const;

/**
 * All a design may ink of an arrowhead: its triangle with the two sides moved out by `HEAD_REACH` and the point
 * rounded by as much, cut off at its back. It is the union of a convex polygon (the triangle so grown, cut at its
 * point by the chord between the points where the moved sides touch the round) and the disc round the point.
 */
export type HeadInk = {polygon: Point[]; tip: Point};

/** The ink of the head with these corners, point first: see `HeadInk`. */
export function headInk([tip, left, right]: readonly [Point, Point, Point]): HeadInk {
  // The way out of the triangle across the side from the point to `corner`: away from the other corner.
  const out = (corner: Point, other: Point): Point => {
    const length = Math.hypot(corner.x - tip.x, corner.y - tip.y) || 1;
    const normal = {x: -(corner.y - tip.y) / length, y: (corner.x - tip.x) / length};
    const away = normal.x * (other.x - tip.x) + normal.y * (other.y - tip.y) > 0 ? -1 : 1;
    return {x: tip.x + normal.x * away * HEAD_REACH, y: tip.y + normal.y * away * HEAD_REACH};
  };
  // Where a side moved out meets the line of the back: further out along the back the more sharply the side meets it.
  const outAlongBack = (corner: Point, other: Point): Point => {
    const back = {x: corner.x - other.x, y: corner.y - other.y};
    const side = {x: tip.x - corner.x, y: tip.y - corner.y};
    const backLength = Math.hypot(back.x, back.y) || 1;
    const sine = Math.abs(back.x * side.y - back.y * side.x) / (backLength * (Math.hypot(side.x, side.y) || 1));
    const shift = HEAD_REACH / Math.max(sine, 0.05);
    return {x: corner.x + (back.x / backLength) * shift, y: corner.y + (back.y / backLength) * shift};
  };
  return {polygon: [out(left, right), outAlongBack(left, right), outAlongBack(right, left), out(right, left)], tip};
}

/** Whether a point lies inside a convex polygon, or on its edge. */
function insideConvex(p: Point, polygon: readonly Point[]): boolean {
  let turn = 0;
  for (const [index, a] of polygon.entries()) {
    const b = polygon[(index + 1) % polygon.length]!;
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross === 0) continue;
    if (turn !== 0 && Math.sign(cross) !== turn) return false;
    turn = Math.sign(cross);
  }
  return true;
}

/** How far the segment from `a` to `b` stays from the ink of a head: 0 when it reaches into it. */
export function inkDistance(a: Point, b: Point, ink: HeadInk): number {
  const {polygon, tip} = ink;
  const fromPolygon = insideConvex(a, polygon) ? 0 : Math.min(...polygon.map((p, index) => segmentDistance(a, b, p, polygon[(index + 1) % polygon.length]!)));
  return Math.min(fromPolygon, Math.max(0, distanceToSegment(tip, a, b) - HEAD_REACH));
}

/** How far a segment stays from a box: 0 when it reaches into the box. */
function segmentToBox(a: Point, b: Point, box: Box): number {
  if (inside(a, box) || inside(b, box)) return 0;
  const [x0, x1, y0, y1] = [box.cx - box.w / 2, box.cx + box.w / 2, box.cy - box.h / 2, box.cy + box.h / 2];
  const corners = [
    {x: x0, y: y0},
    {x: x1, y: y0},
    {x: x1, y: y1},
    {x: x0, y: y1},
  ];
  return Math.min(...corners.map((p, index) => segmentDistance(a, b, p, corners[(index + 1) % 4]!)));
}

/** Whether the tail of a speech bubble, the two ends of its foot and its tip between them, runs over a box by more than a touch. */
export function tailOver([a, tip, b]: readonly [Point, Point, Point], box: Box): boolean {
  const core = {cx: box.cx, cy: box.cy, w: Math.max(0, box.w - 2 * TOUCH), h: Math.max(0, box.h - 2 * TOUCH)};
  return segmentToBox(a, tip, core) === 0 || segmentToBox(tip, b, core) === 0 || insideConvex({x: core.cx, y: core.cy}, [a, tip, b]);
}

/** Whether the sides of a speech bubble's tail cross any of the ink of the arrowhead with these corners, point first. */
function tailOverHead([a, tip, b]: readonly [Point, Point, Point], corners: readonly [Point, Point, Point]): boolean {
  const ink = headInk(corners);
  return inkDistance(a, tip, ink) <= 0 || inkDistance(tip, b, ink) <= 0;
}

/** Whether a point is on a speech bubble's tail. */
const onTail = (tail: readonly [Point, Point, Point], p: Point): boolean =>
  insideConvex(p, tail) || distanceToSegment(p, tail[0], tail[1]) <= LINE_HALF || distanceToSegment(p, tail[1], tail[2]) <= LINE_HALF;

/** The box the tail of a speech bubble takes: between its foot and its tip. */
const tailBox = ([a, tip, b]: readonly [Point, Point, Point]): Box => {
  const xs = [a.x, tip.x, b.x];
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  return {cx: (x0 + x1) / 2, cy: (a.y + tip.y) / 2, w: x1 - x0, h: Math.abs(tip.y - a.y)};
};

/** Whether something is on one of these cards: the card itself, its badge, a row stored under it or its mark. */
const onCardOf = (covered: Covered, ids: readonly string[]): boolean =>
  (covered.kind === 'box' || covered.kind === 'badge' || covered.kind === 'row' || covered.kind === 'mark') && ids.includes(covered.id);

/** Where the strokes of the arrowhead with these corners, point first, end at the furthest (`HEAD_STROKE_END`). */
export function headStrokeEnds([tip, left, right]: readonly [Point, Point, Point]): [Point, Point] {
  const back = {x: (left.x + right.x) / 2 - tip.x, y: (left.y + right.y) / 2 - tip.y};
  const length = Math.hypot(back.x, back.y) || 1;
  const [ux, uy] = [back.x / length, back.y / length];
  // Out towards each back corner, square to the arrow.
  const end = (corner: Point): Point => {
    const side = (corner.x - tip.x) * -uy + (corner.y - tip.y) * ux > 0 ? 1 : -1;
    return {x: tip.x + ux * HEAD_STROKE_END.back - uy * side * HEAD_STROKE_END.out, y: tip.y + uy * HEAD_STROKE_END.back + ux * side * HEAD_STROKE_END.out};
  };
  return [end(left), end(right)];
}

/**
 * Whether a note drawn in `box` hides any of the ink a design may draw of the arrowhead with these corners, point
 * first: any of its triangle, which the first design fills, or of the strokes the whiteboard draws it with, within
 * `HEAD_REACH` of the lines from the point to where they end (`headStrokeEnds`). The note hides its sheet
 * (`NOTE_SHEET`): its box drawn in, shrunk by the rounding of its corners all round and grown back by a disc as large.
 */
export function noteOverHead(box: Box, corners: readonly [Point, Point, Point]): boolean {
  const round = Math.max(0, Math.min(NOTE_SHEET.radius, box.w / 2 - NOTE_SHEET.inset, box.h / 2 - NOTE_SHEET.inset));
  const core = {cx: box.cx, cy: box.cy, w: Math.max(0, box.w - 2 * (NOTE_SHEET.inset + round)), h: Math.max(0, box.h - 2 * (NOTE_SHEET.inset + round))};
  if (insideConvex({x: core.cx, y: core.cy}, corners)) return true;
  if (corners.some((corner, index) => segmentToBox(corner, corners[(index + 1) % 3]!, core) <= round)) return true;
  return headStrokeEnds(corners).some((end) => segmentToBox(corners[0], end, core) <= round + HEAD_REACH);
}

/** Whether the label at the middle of an arrow lies on a box: by more than the few pixels a label may touch one with. */
export const tagOverBox = (tag: Box, card: Box): boolean => overlap(tag, card, 6);

/**
 * Whether something drawn over an arrowhead hides it: it is drawn over the head's tip, or over the point half a
 * head behind the tip, so that less than half of the head shows. Something that reaches no further than the back
 * of a head leaves its point and the front of its barbs, which still show which way the arrow goes.
 */
export function hidesHead(box: Box, [tip, left, right]: readonly [Point, Point, Point]): boolean {
  const middle = {x: (tip.x + (left.x + right.x) / 2) / 2, y: (tip.y + (left.y + right.y) / 2) / 2};
  return inside(tip, box) || inside(middle, box);
}

/** Whether the label at the middle of an arrow hides a head of that arrow: see `hidesHead`. */
export function labelHidesHead(tag: Box, curve: Curve, both: boolean): boolean {
  return (both ? (['finish', 'start'] as const) : (['finish'] as const)).some((end) => hidesHead(tag, headAt(curve, end)));
}

/** What the layout of a scene puts on top of each other, whenever it is shown. The same in every language. */
export function layoutClashes(visual: Pick<ResolvedDiagram, 'nodes' | 'edges'>, layout: DiagramLayout): Clashes {
  const edges = visual.edges ?? [];
  const curves = curvesOf(visual, layout);
  const cards = visual.nodes.flatMap((node) => (layout.boxes[node.id] ? [{id: node.id, box: layout.boxes[node.id]!}] : []));
  const clashes: Clashes = {behind: [], through: [], labels: [], labelOverBox: [], labelOverHead: []};
  const tags: Array<{edge: number; box: Box}> = [];
  edges.forEach((edge, index) => {
    const curve = curves[index];
    if (!curve) return;
    const line = along(curve);
    for (const {id, box} of cards) {
      if (id !== edge.from && id !== edge.to && hiddenLength(line, box) >= BEHIND) clashes.behind.push({edge: index, box: id});
    }
    for (const group of layout.groups) {
      if (arrowThroughTitle(curve, group.box, group.label)) clashes.through.push({edge: index, group: group.id});
    }
    if (!edge.label) return;
    const tag = edgeLabelBox(curve, edge.label);
    for (const other of tags) if (overlap(tag, other.box, 0)) clashes.labels.push({edge: index, other: other.edge});
    for (const {id, box} of cards) if (tagOverBox(tag, box)) clashes.labelOverBox.push({edge: index, box: id});
    if (labelHidesHead(tag, curve, edge.both === true)) clashes.labelOverHead.push(index);
    tags.push({edge: index, box: tag});
  });
  return clashes;
}

/** A box that hangs off a card, as it is drawn while the card is `swell` times its size: it grows and moves with the card, about the card's centre. */
export const swollen = (box: Box, card: Box, swell: number): Box => ({
  cx: card.cx + (box.cx - card.cx) * swell,
  cy: card.cy + (box.cy - card.cy) * swell,
  w: box.w * swell,
  h: box.h * swell,
});

/**
 * What a badge covers of an arrow, at the end of the arrow that meets the badged
 * card: its head (when it has one there), or else its line. The badge is the
 * pill it is drawn as, and the head all that any design may ink of it
 * (`headInk`). The line counts as covered once the badge reaches its middle;
 * less than that only narrows it.
 */
export function badgeOverArrow(badge: Box, curve: Curve, end: 'start' | 'finish', headed: boolean): 'head' | 'line' | null {
  const r = badge.h / 2;
  // A pill is everything within `r` of the line between the centres of its two round ends.
  const a = {x: badge.cx - (badge.w / 2 - r), y: badge.cy};
  const b = {x: badge.cx + (badge.w / 2 - r), y: badge.cy};
  const reach = (p: Point, q: Point): number => segmentDistance(a, b, p, q);
  if (headed && inkDistance(a, b, headInk(headAt(curve, end))) < r) return 'head';
  // The half of the line nearer the card: a badge reaches no further.
  const line = end === 'finish' ? along(curve, 0.5, 1) : along(curve, 0, 0.5);
  for (let i = 1; i < line.length; i++) if (reach(line[i - 1]!, line[i]!) < r) return 'line';
  return null;
}

const nameOf = (covered: Covered): string => {
  switch (covered.kind) {
    case 'box':
      return `box ${covered.id}`;
    case 'badge':
    case 'row':
    case 'group title':
      return `${covered.kind} ${covered.id} ${covered.text}`;
    case 'mark':
      return `mark ${covered.id} ${covered.type}`;
    case 'arrow label':
      return `arrow label ${covered.from}>${covered.to}`;
    case 'note':
      return `note ${covered.near} ${covered.text}`;
    case 'message label':
      return `message label ${covered.step}`;
  }
};

export type SceneReplay = {
  /** The scene as it is played: see play.ts. */
  play: ScenePlay<ResolvedDiagram>;
  /** Length of the scene in frames. */
  durationInFrames: number;
  layout: DiagramLayout;
  stage: Rect;
  /** `layoutClashes` of the same scene. */
  clashes: Clashes;
  /** The tempo the scene is drawn at (`DiagramStateOptions.tempo`): the steady one unless given. */
  tempo?: Tempo;
};

/** Everything in a scene that is drawn over something else while both are on screen, once each. */
export function sceneOverlaps({play, durationInFrames, layout, stage, clashes, tempo}: SceneReplay): Overlap[] {
  const {visual} = play;
  const edges = visual.edges ?? [];
  const curves = curvesOf(visual, layout);
  const curveOf = new Map(edges.flatMap((edge, index) => (curves[index] ? [[edgeKey(edge.from, edge.to), curves[index]!] as const] : [])));
  const keyOf = (index: number): string => edgeKey(edges[index]!.from, edges[index]!.to);
  const travel = (from: string, to: string): Curve | null => {
    const forward = curveOf.get(edgeKey(from, to));
    if (forward) return forward;
    const backward = curveOf.get(edgeKey(to, from));
    return backward ? reverseCurve(backward) : null;
  };
  /** The heads of each arrow: one where it ends, and one where it starts when it points both ways. */
  const heads = edges.map((edge, index) => {
    const curve = curves[index];
    if (!curve) return [];
    return [headAt(curve, 'finish'), ...(edge.both ? [headAt(curve, 'start')] : [])];
  });
  /** Where an arrow leaves its box, and where it is a head's length on: what a note can hide of an arrow that has no head there. */
  const starts = edges.map((_, index) => {
    const curve = curves[index];
    return curve ? [curve.p0, pointOn(curve, Math.min(1, ARROW_HEAD / Math.max(1, curve.length)))] : [];
  });
  const titles = layout.groups.map((group) => ({id: group.id, text: group.label, box: groupTitleBox(group.box, group.label)}));

  const found = new Map<string, Overlap>();
  const report = (key: string, overlap: Overlap): void => {
    if (!found.has(key)) found.set(key, overlap);
  };
  /**
   * Badge and arrow that have been on screen together: what the badge covered at rest, what else when its card was
   * larger, how large that was, and what drew the card larger whenever its badge reached the arrow only then.
   */
  const badged = new Map<string, {step: number; edge: number; headed: boolean; rest: 'head' | 'line' | null; grown: 'head' | 'line' | null; swell: number; causes: Set<SwellCause>}>();
  const options = {entranceLead: play.entranceLead, sceneFrames: play.sceneFrames, tempo, hopLength: hopLengths(play.visual, layout)};

  /**
   * What draws a card larger at `frame`. A changed value is a swell of its own; a ping, a message landing and a box
   * coming back up all add to one, so each is found by playing the frame again without the others: the kind that
   * lowers the swell when it is left out is one of its causes. The messages of step `own` are left in: asked about
   * the label of a message, the message itself is no cause the author could move. None found then means it is.
   */
  const swellCauses = (node: NodeState, frame: number, own = -1): SwellCause[] => {
    const causes = new Set<SwellCause>(node.changed > 0 ? ['set'] : []);
    if (node.pulse > 0) {
      const message = (step: Step, index: number): boolean => (step.do === 'send' || step.do === 'broadcast') && index !== own;
      const ping = (step: Step): boolean => step.do === 'pulse';
      const pulseWithout = (left: (step: Step, index: number) => boolean): number =>
        computeDiagramState({...visual, steps: visual.steps.filter((step, index) => !left(step, index))}, frame, options).nodes.find((other) => other.id === node.id)?.pulse ?? 0;
      const byMessage = pulseWithout(message) < node.pulse;
      const byPing = pulseWithout(ping) < node.pulse;
      // A message and a ping that swell the card exactly as much: either alone would do, so each is a cause.
      const both = !byMessage && !byPing && pulseWithout((step, index) => message(step, index) || ping(step)) < node.pulse;
      if (byMessage || both) causes.add('message');
      if (byPing || both) causes.add('ping');
      // What is left without any message or ping is a box coming back up.
      if (pulseWithout((step) => step.do === 'send' || step.do === 'broadcast' || ping(step)) > 0) causes.add('recover');
    }
    return SWELL_CAUSES.filter((cause) => causes.has(cause));
  };

  // The scene is on screen from `early` on, and its opening is over within `AFTERMATH`. Once its
  // last step has played out too, every frame is the same.
  const first = play.early;
  const over = visual.steps.map((step) => {
    const hops = step.do === 'send' ? step.path.length - 1 : step.do === 'broadcast' ? 1 : 0;
    const burst = step.do === 'send' ? (step.count ?? 1) - 1 : 0;
    // On a board an arrow takes a message as long as it is, a reply waits, and a burst is a stream: the longest each can be.
    const travel = tempo?.board?.travel;
    return step.frame + hops * (travel ? travel.most + travel.replyGap : HOP_FRAMES) + burst * (travel ? travel.burstGap : BURST_STAGGER);
  });
  const last = Math.min(first + durationInFrames - 1, Math.max(first, ...over) + AFTERMATH);

  /**
   * Message labels that reach something on a card only while the card is drawn larger, by label and thing: what
   * that thing is, and what drew the card larger whenever the label reached it then.
   */
  const crowded = new Map<string, {overlap: Extract<Overlap, {kind: 'label crowds'}>; causes: Set<SwellCause>}>();
  /**
   * Stored rows that hide the head of an arrow only while their card is drawn larger, by box and arrow, as a head the
   * rows hide at rest is: the first of them as the author listed their store steps, the fewest rows above any of
   * them when it did, and what drew the card larger whenever one did.
   */
  const lowered = new Map<string, {overlap: Extract<Overlap, {kind: 'row over head'}>; causes: Set<SwellCause>}>();
  // The store steps of each box, in the order the state stacks their rows.
  const storeSteps = new Map<string, number[]>();
  visual.steps.forEach((step, index) => {
    if (step.do === 'store') storeSteps.set(step.id, [...(storeSteps.get(step.id) ?? []), index]);
  });

  for (let frame = first; frame <= last; frame++) {
    const state = computeDiagramState(visual, frame, options);
    // What draws each card larger at this frame, found when first needed: for a badge, or for the label of step `own`.
    const causesAt = new Map<string, SwellCause[]>();
    const causesOf = (node: NodeState, own = -1): SwellCause[] => {
      const known = causesAt.get(`${node.id} ${own}`) ?? swellCauses(node, frame, own);
      causesAt.set(`${node.id} ${own}`, known);
      return known;
    };
    const boxThere = new Set(state.nodes.filter((node) => node.appear >= THERE && layout.boxes[node.id]).map((node) => node.id));
    const arrowThere = new Set(state.edges.filter((edge) => edge.opacity * arrowHeadShown(edge.draw) >= THERE).map((edge) => edge.key));
    const tagThere = new Set(state.edges.filter((edge) => edge.opacity * edgeLabelShown(edge.draw) >= THERE).map((edge) => edge.key));
    const titleThere = new Set(state.groups.filter((group) => group.appear >= THERE).map((group) => group.id));

    for (const {edge, box} of clashes.behind) {
      if (arrowThere.has(keyOf(edge)) && boxThere.has(box)) report(`behind ${edge} ${box}`, {kind: 'arrow behind box', edge, box});
    }
    for (const {edge, group} of clashes.through) {
      if (arrowThere.has(keyOf(edge)) && titleThere.has(group)) report(`through ${edge} ${group}`, {kind: 'arrow through title', edge, group});
    }
    for (const {edge, other} of clashes.labels) {
      if (tagThere.has(keyOf(edge)) && tagThere.has(keyOf(other))) report(`labels ${edge} ${other}`, {kind: 'arrow labels', edge, other});
    }
    for (const {edge, box} of clashes.labelOverBox) {
      if (tagThere.has(keyOf(edge)) && boxThere.has(box)) report(`label over box ${edge} ${box}`, {kind: 'arrow label over box', edge, box});
    }
    for (const edge of clashes.labelOverHead) {
      if (tagThere.has(keyOf(edge)) && arrowThere.has(keyOf(edge))) report(`label over head ${edge}`, {kind: 'arrow label over head', edge});
    }

    /**
     * Everything a message label or a note could be drawn over. What hangs on a card is drawn with the card, as
     * large as the card is drawn at this frame: `grown` is where it is then, when that is larger than at rest.
     */
    const things: Array<{covered: Covered; box: Box; grown?: Box; owner?: NodeState}> = [];
    for (const node of state.nodes) {
      const card = layout.boxes[node.id];
      if (!card || !boxThere.has(node.id)) continue;
      const swell = cardSwell(node);
      const onCard = (covered: Covered, box: Box): void => {
        things.push({covered, box, ...(swell > 1 ? {grown: swollen(box, card, swell), owner: node} : {})});
      };
      onCard({kind: 'box', id: node.id}, card);
      // The rows shown under the card: the newest that fit, put there by the last of its store steps so far.
      const rows = node.rows.slice(-(layout.dataRows[node.id] ?? MAX_DATA_ROWS));
      const stored = (storeSteps.get(node.id) ?? []).filter((index) => visual.steps[index]!.frame <= frame);
      rows.forEach((row, index) => {
        if (row.appear < THERE) return;
        const box = dataRowBox(card, row.text, index);
        onCard({kind: 'row', id: node.id, text: row.text}, box);
        // A row hangs where the arrows between its box and the row below run, so it can hide the head of one: of an
        // arrow that comes up into its box, or of the arrow down to the box beneath when the rows are close. Every
        // arrow down from its box starts under it, which is where rows hang; while the head shows, it still says
        // where the arrow goes. A row is drawn with its card, so while the card swells it hangs lower and is wider,
        // and it can hide the head of the arrow down only then: for a moment, as when a message lands on the box.
        const step = stored[stored.length - rows.length + index] ?? -1;
        const grown = swell > 1 ? swollen(box, card, swell) : null;
        heads.forEach((triangles, edge) => {
          if (!arrowThere.has(keyOf(edge))) return;
          if (triangles.some((head) => hidesHead(box, head))) {
            report(`row ${node.id} head ${edge}`, {kind: 'row over head', step, id: node.id, text: row.text, index, edge, atRest: true, causes: []});
            return;
          }
          if (!grown || !triangles.some((head) => hidesHead(grown, head))) return;
          const key = `${node.id} ${edge}`;
          const seen = lowered.get(key) ?? {
            overlap: {kind: 'row over head', step, id: node.id, text: row.text, index, edge, atRest: false, causes: []},
            causes: new Set<SwellCause>(),
          };
          lowered.set(key, seen);
          seen.overlap.index = Math.min(seen.overlap.index, index);
          const listed = (at: number): number => (at < 0 ? Infinity : (visual.steps[at]?.listed ?? at));
          if (listed(step) < listed(seen.overlap.step)) Object.assign(seen.overlap, {step, text: row.text});
          for (const cause of causesOf(node)) seen.causes.add(cause);
        });
      });
      const at = layout.marks[node.id];
      if (node.mark && at && markShown(node.mark.strength) >= THERE) {
        const size = markSize(node.mark.strength);
        onCard({kind: 'mark', id: node.id, type: node.mark.type, held: node.mark.held === true}, {cx: card.cx - card.w / 2 + at.x, cy: card.cy - card.h / 2 + at.y, w: size, h: size});
      }
      if (!node.badge || node.badge.appear < THERE) continue;
      const pill = badgeBox(node.badge.text, card);
      onCard({kind: 'badge', id: node.id, text: node.badge.text}, pill);

      // The badge against the arrows of its card. It is the last badge step so far that put it there.
      const step = visual.steps.reduce((latest, candidate, index) => (candidate.do === 'badge' && candidate.id === node.id && candidate.frame <= frame ? index : latest), -1);
      edges.forEach((edge, index) => {
        const curve = curves[index];
        if (!curve || (edge.from !== node.id && edge.to !== node.id) || !arrowThere.has(keyOf(index))) return;
        const end = edge.to === node.id ? 'finish' : 'start';
        const headed = end === 'finish' || edge.both === true;
        const key = `${step} ${index}`;
        const seen = badged.get(key) ?? {step, edge: index, headed, rest: badgeOverArrow(pill, curve, end, headed), grown: null, swell: 1, causes: new Set<SwellCause>()};
        badged.set(key, seen);
        seen.swell = Math.max(seen.swell, swell);
        if (seen.rest !== null || swell <= 1) return;
        const reached = badgeOverArrow(swollen(pill, card, swell), curve, end, headed);
        if (reached === null) return;
        seen.grown = seen.grown === 'head' ? 'head' : reached;
        for (const cause of causesOf(node)) seen.causes.add(cause);
      });
    }
    for (const edge of state.edges) {
      const curve = curveOf.get(edge.key);
      if (curve && edge.label && tagThere.has(edge.key)) things.push({covered: {kind: 'arrow label', from: edge.from, to: edge.to, text: edge.label}, box: edgeLabelBox(curve, edge.label)});
    }
    for (const title of titles) {
      if (titleThere.has(title.id)) things.push({covered: {kind: 'group title', id: title.id, text: title.text}, box: title.box});
    }

    // A note about a box is drawn over the diagram, above everything on it: the head of any arrow, a
    // label, a badge, a row or a title. A message label in flight goes under it.
    const notes: Array<{covered: Covered; box: Box}> = [];
    for (const note of state.notes) {
      const anchor = note.near === undefined ? undefined : layout.boxes[note.near];
      if (note.near === undefined || !anchor || note.appear < THERE) continue;
      const step = Number(note.key.slice('note-'.length));
      const box = nearNoteBox(note, anchor, stage);
      // A speech bubble's tail reaches down to its box, so it can cross what the bubble itself clears.
      const tail = note.bubble ? bubbleTail(box, anchor) : null;
      heads.forEach((triangles, index) => {
        if (!arrowThere.has(keyOf(index))) return;
        if (triangles.some((corners) => noteOverHead(box, corners) || (tail !== null && tailOverHead(tail, corners)))) {
          report(`note ${step} arrow ${index}`, {kind: 'note over arrow', step, edge: index, part: 'head'});
        } else if (!edges[index]!.both && starts[index]!.some((point) => inside(point, box) || (tail !== null && onTail(tail, point)))) {
          report(`note ${step} arrow ${index}`, {kind: 'note over arrow', step, edge: index, part: 'start'});
        }
      });
      for (const thing of things) {
        const tailed = tail !== null && !(thing.covered.kind === 'box' && thing.covered.id === note.near) && tailOver(tail, thing.box);
        if (tailed || overlap(box, thing.box)) report(`note ${step} ${nameOf(thing.covered)}`, {kind: 'note over', step, covered: thing.covered});
      }
      const covered: Covered = {kind: 'note', near: note.near, text: note.text, ...(tail ? {bubble: true as const} : {})};
      notes.push({covered, box}, ...(tail ? [{covered, box: tailBox(tail)}] : []));
    }
    things.push(...notes);

    // A message that travels as a thing is as large as a small box: it meets what a dot slips past. It sets off from
    // under its own box and lands under the other, so what is on those two is not in its way.
    const cargos = state.packets.flatMap((packet) => {
      const curve = packet.cargo ? travel(packet.from, packet.to) : null;
      if (!packet.cargo || !curve || packet.opacity < THERE) return [];
      return [{step: Number(packet.key.split('-')[0]), cargo: packet.cargo, from: packet.from, to: packet.to, box: cargoBox(pointOn(curve, packet.t))}];
    });
    const crossed = (cargo: (typeof cargos)[number], covered: Covered): void =>
      report(`cargo ${cargo.step} ${nameOf(covered)}`, {kind: 'cargo', step: cargo.step, cargo: cargo.cargo, from: cargo.from, to: cargo.to, covered});
    for (const cargo of cargos) {
      for (const thing of things) if (!onCardOf(thing.covered, [cargo.from, cargo.to]) && overlap(cargo.box, thing.box)) crossed(cargo, thing.covered);
    }

    const labels = state.packets.flatMap((packet) => {
      if (!packet.label) return [];
      const curve = travel(packet.from, packet.to);
      if (!curve || packet.opacity * messageLabelShown(curve, packet.t, packet.label, stage, headRadius(packet)) < THERE) return [];
      // A packet's key starts with the index of its step.
      return [{step: Number(packet.key.split('-')[0]), text: packet.label, from: packet.from, to: packet.to, box: messageLabelBox(curve, packet.t, packet.label, stage, headRadius(packet))}];
    });
    // A message label rides over the things of other messages.
    for (const cargo of cargos) {
      for (const label of labels) if (label.step !== cargo.step && overlap(label.box, cargo.box)) crossed(cargo, {kind: 'message label', step: label.step, text: label.text});
    }
    for (const label of labels) {
      const cover = (covered: Covered): void => report(`label ${label.step} ${nameOf(covered)}`, {kind: 'label', step: label.step, label: label.text, from: label.from, to: label.to, covered});
      for (const thing of things) {
        if (overlap(label.box, thing.box)) cover(thing.covered);
        else if (thing.grown && thing.owner && overlap(label.box, thing.grown)) {
          // Clear of it at rest, the label meets it while its card swells: a ping, a hit, a value changing.
          const key = `label ${label.step} ${nameOf(thing.covered)}`;
          const seen = crowded.get(key) ?? {
            overlap: {kind: 'label crowds', step: label.step, label: label.text, from: label.from, to: label.to, covered: thing.covered, owner: thing.owner.id, causes: []},
            causes: new Set<SwellCause>(),
          };
          crowded.set(key, seen);
          for (const cause of causesOf(thing.owner, label.step)) seen.causes.add(cause);
        }
      }
      // Two labels on top of each other are reported once, by the message that sets off first.
      for (const other of labels) {
        if (other.step > label.step && overlap(label.box, other.box)) cover({kind: 'message label', step: other.step, text: other.text});
      }
    }
  }

  // What a label meets while a card is drawn larger is said only of what it never meets at rest. No cause: its own message.
  for (const [key, seen] of crowded) {
    if (!found.has(key)) report(key, {...seen.overlap, causes: SWELL_CAUSES.filter((cause) => seen.causes.has(cause))});
  }
  // A head that rows hide only while their card is drawn larger is said only of a box and arrow it never is at rest.
  // Whatever swells a card is one of the causes, so none found would be a mistake here: then name them all.
  for (const [key, seen] of lowered) {
    if (found.has(`row ${seen.overlap.id} head ${seen.overlap.edge}`)) continue;
    report(`row swell ${key}`, {...seen.overlap, causes: SWELL_CAUSES.filter((cause) => seen.causes.size === 0 || seen.causes.has(cause))});
  }

  for (const [key, seen] of badged) {
    const part = seen.rest ?? seen.grown;
    if (part === null) continue;
    report(`badge ${key}`, {
      kind: 'badge over arrow',
      step: seen.step,
      edge: seen.edge,
      part: !seen.headed ? 'start' : part === 'head' ? 'head' : 'end',
      atRest: seen.rest !== null,
      swell: seen.swell,
      // Whatever swells a card is one of these, so none found would be a mistake here: then name them all.
      causes: SWELL_CAUSES.filter((cause) => seen.causes.size === 0 || seen.causes.has(cause)),
    });
  }
  return [...found.values()];
}
