/**
 * Carrying a picture from one scene into the next.
 *
 * A storyboard often keeps one picture for several scenes and only changes what
 * happens in it. Treated like any other scene change, that picture would fade
 * out and build itself again at every boundary: half a second of empty stage in
 * the middle of an explanation. So when two neighbouring scenes put the same
 * boxes in the same places, at the same sizes, the second takes over from the
 * first with a short dissolve and no entrance. The boxes stand still, and only
 * what differs (a glow, a badge, a second line) changes.
 *
 * Pure: no React. `SceneVisual` applies what is decided here, with the timing in
 * transition.ts.
 */
import {keyOf, namedBy} from '../../core/build';
import type {AnyResolvedVisual, ResolvedDiagram, ResolvedLog, ResolvedRing, ResolvedVisual} from '../../core/resolve';
import {CARD} from '../kit/card';
import type {Box} from '../kit/geometry';
import type {Rect} from '../theme';
import {MAX_DATA_ROWS, layoutDiagram, type DiagramLayout} from './diagram/layout';
import {computeDiagramState} from './diagram/state';
import {cellCentre, layoutLog, type LogLayout} from './log/layout';
import {computeLogState} from './log/state';
import {layoutRing} from './ring/layout';
import {computeRingState} from './ring/state';
import {layoutSequence} from './sequence/layout';

/**
 * A carried scene is run from this many frames before its first frame, so that by
 * then its opening pop-in is over and whatever its `@start` steps set up is in place.
 */
export const CARRY_PRE_ROLL = 150;

/**
 * How far apart, in px, two scenes may draw the same thing and still be one
 * picture. Every scene is laid out on its own, and a longer word or one more
 * message can make a card a pixel shorter or every label a fraction of a pixel
 * smaller. The dissolve from one to the other can hardly be seen (at the limit
 * the two ends of a long label are soft for a few frames), while a picture that
 * is rebuilt leaves the stage empty for half a second.
 */
export const NEAR_ENOUGH = {
  /** Between the two places of a side of a box, or of anything else with a place or a length. */
  box: 1.5,
  /** Between the two sizes of a text. */
  text: 1,
} as const;

const sameLength = (a: number, b: number): boolean => Math.abs(a - b) <= NEAR_ENOUGH.box;

/** Whether two scenes set a text at sizes near enough to be the same size. */
export const sameTextSize = (a: number, b: number): boolean => Math.abs(a - b) <= NEAR_ENOUGH.text;

/** Whether two scenes draw a box in the same place at the same size: no side of it is further than `NEAR_ENOUGH.box` from where it was. */
export const sameBox = (a: Box, b: Box): boolean =>
  sameLength(a.cx - a.w / 2, b.cx - b.w / 2) && sameLength(a.cx + a.w / 2, b.cx + b.w / 2) && sameLength(a.cy - a.h / 2, b.cy - b.h / 2) && sameLength(a.cy + a.h / 2, b.cy + b.h / 2);

const sameBoxes = (a: Record<string, Box>, b: Record<string, Box>): boolean => {
  const ids = Object.keys(a);
  return ids.length === Object.keys(b).length && ids.every((id) => b[id] !== undefined && sameBox(a[id]!, b[id]));
};

/** Whether the icons of two scenes' cards are the same size, given each scene's icon scale. */
export const sameIcons = (a: number, b: number): boolean => sameLength(CARD.icon * a, CARD.icon * b);

const groupFrames = (layout: DiagramLayout): Record<string, Box> => Object.fromEntries(layout.groups.map((group) => [group.id, group.box]));

/**
 * The first and the last cell of the top lane of a log. The cells between them are spaced evenly, so
 * none of them is further off than these two, and every other lane is level with its own label block.
 * Comparing the width of one cell instead would let a difference add up along the lane.
 */
const endCells = (layout: LogLayout): Record<string, Box> =>
  Object.fromEntries(
    [0, layout.capacity - 1].map((slot): [string, Box] => {
      const centre = cellCentre(layout, 0, slot);
      return [String(slot), {cx: centre.x, cy: centre.y, w: layout.cell.width, h: layout.cell.height}];
    }),
  );

/**
 * Whether two scenes draw the same boxes in the same places and set their text at
 * the same sizes, so that the second can continue the first. What the boxes say,
 * and what happens in them, may differ.
 *
 * Text sizes count because each scene shares one size among all its labels (and
 * all its log entries, and all its ring keys): one longer word in the second
 * scene would otherwise make every label of the picture jump.
 *
 * It is always what the two layouts draw that is compared, never how the scenes
 * are written, and "the same" allows for `NEAR_ENOUGH`.
 */
export function samePicture(a: AnyResolvedVisual, b: AnyResolvedVisual, stage: Rect): boolean {
  switch (a.type) {
    case 'code':
      // A listing is carried on by a scene that shows the very same one: what is written on it then stays written
      // (the resolver hands the second scene what the first left, `kept`).
      return b.type === 'code' && a.title === b.title && a.lines.length === b.lines.length && a.lines.every((line, index) => line === b.lines[index]);
    case 'agenda':
    case 'recap':
      // The cards of an agenda are drawn in as they are named and those of a recap are ticked off: each list is
      // watched from its start, never taken over.
      return false;
    case 'diagram': {
      if (b.type !== 'diagram') return false;
      const first = layoutDiagram(a, stage);
      const second = layoutDiagram(b, stage);
      return (
        first.routeStyle === second.routeStyle &&
        sameTextSize(first.labelSize, second.labelSize) &&
        sameIcons(first.scale, second.scale) &&
        sameBoxes(first.boxes, second.boxes) &&
        sameBoxes(groupFrames(first), groupFrames(second))
      );
    }
    case 'sequence': {
      if (b.type !== 'sequence') return false;
      const first = layoutSequence(a, stage);
      const second = layoutSequence(b, stage);
      return sameTextSize(first.labelSize, second.labelSize) && sameIcons(first.cardScale, second.cardScale) && sameBoxes(first.boxes, second.boxes);
    }
    case 'ring': {
      if (b.type !== 'ring') return false;
      const first = layoutRing(a, stage);
      const second = layoutRing(b, stage);
      // The label of a key goes where there is room: clear of the cards, of the other labels and of
      // the "new" badge of a node that joins. So a key can land somewhere else in the next scene
      // although it is declared the same, and stay where it is although the keys around it are not.
      const shared = Object.keys(first.keys).filter((id) => second.keys[id] !== undefined);
      return (
        sameLength(first.radius, second.radius) &&
        sameLength(first.centre.x, second.centre.x) &&
        sameLength(first.centre.y, second.centre.y) &&
        sameTextSize(first.labelSize, second.labelSize) &&
        sameBoxes(first.nodes, second.nodes) &&
        (shared.length === 0 || sameTextSize(first.keyFontSize, second.keyFontSize)) &&
        shared.every((id) => {
          const one = first.keys[id]!;
          const other = second.keys[id]!;
          return sameBox(one.pill, other.pill) && sameLength(one.dot.x, other.dot.x) && sameLength(one.dot.y, other.dot.y);
        })
      );
    }
    case 'log': {
      if (b.type !== 'log') return false;
      const first = layoutLog(a, stage);
      const second = layoutLog(b, stage);
      const cards = (lanes: ReadonlyArray<{id: string}>, boxes: readonly Box[]): Record<string, Box> => Object.fromEntries(lanes.map((lane, index) => [lane.id, boxes[index]!]));
      return (
        first.capacity === second.capacity &&
        sameTextSize(first.labelSize, second.labelSize) &&
        sameTextSize(first.entryFont, second.entryFont) &&
        sameBoxes(cards(a.lanes, first.cards), cards(b.lanes, second.cards)) &&
        sameBoxes(endCells(first), endCells(second))
      );
    }
  }
}

/**
 * Steps that are watched happening rather than leaving something behind. At the
 * `@start` of a carried scene they still play. Everything else cued there (a
 * badge, a highlight, a failed node, entries already in a log) is simply in
 * place, as it was when the scene before ended.
 */
const PLAYED = {
  diagram: new Set(['send', 'broadcast', 'pulse', 'note']),
  ring: new Set(['note']),
  log: new Set(['note']),
} as const;

/**
 * For each step of a scene, in the order the steps are listed, whether a carried
 * scene shows it happening. False for a step that is cued at the start and only
 * sets something up: that is in place before the scene's first frame, wherever
 * it is listed. A badge listed after a note must not pop in a second time.
 * `watched` marks steps that are watched for a reason of their own (see `bringsIn`).
 *
 * One step cannot be taken out of the order it is listed in: a `clear` removes
 * what the steps before it put up, notes included. So a `clear` that follows a
 * watched step at the start waits for it, and what is listed after that `clear`
 * waits too, or the `clear` would wipe it out again.
 */
export function playedWhenCarried(type: AnyResolvedVisual['type'], kinds: readonly string[], atStart: readonly boolean[], watched: readonly boolean[] = []): boolean[] {
  // Every message of a sequence is an arrow that is watched being drawn, and so is every line written on a panel
  // of code and every move of its band. The cards of an agenda or a recap are never carried on.
  if (type === 'sequence' || type === 'code' || type === 'agenda' || type === 'recap') return kinds.map(() => true);
  const played: ReadonlySet<string> = PLAYED[type];
  let seen = false;
  let waiting = false;
  return kinds.map((kind, index) => {
    if (!atStart[index]) return true;
    const plays = played.has(kind) || (watched[index] ?? false);
    seen ||= plays;
    waiting ||= seen && kind === 'clear';
    return waiting || plays;
  });
}

/**
 * For each step of a diagram, whether it is watched for a reason its kind does not give. One is a step of a diagram
 * that is built as it is explained which brings something onto the stage that the scene before did not leave there:
 * a box, a group or an arrow it is the first to name. The other is a number that counts up, on a badge or as a
 * reading on the second line. Cued at the start of a carried scene, such a step is watched like a message: the new box
 * is drawn in when the scene starts instead of standing there already, and the number counts instead of standing at
 * its end. A reading that stands still (its start is its end) counts nothing: it is in place, as the scene before left
 * it, which is how a reading is carried into a scene.
 */
export function bringsIn(visual: ResolvedDiagram): boolean[] {
  const there = new Set(visual.kept ?? []);
  return visual.steps.map((step) => {
    if (step.do === 'badge' && step.count !== undefined) return true;
    if (step.do === 'count' && step.count.from !== step.count.to) return true;
    if (!visual.build) return false;
    const fresh = namedBy(step)
      .map((ref) => keyOf(visual.edges, ref))
      .filter((key) => !there.has(key));
    for (const key of fresh) there.add(key);
    return fresh.length > 0;
  });
}

type Step = {frame: number; do: string};
type Stepped = 'diagram' | 'ring' | 'log';

const played = (type: Stepped, steps: readonly Step[], watched?: readonly boolean[]): boolean[] =>
  playedWhenCarried(
    type,
    steps.map((step) => step.do),
    steps.map((step) => step.frame <= 0),
    watched,
  );

function later<T extends Step>(type: Stepped, steps: readonly T[], by: number, watched?: readonly boolean[]): T[] {
  const moves = played(type, steps, watched);
  // Every step keeps its place in the list, so the list is no longer in order of time: state that is
  // in place may be listed after a note that plays later. That changes nothing. What plays does not
  // depend on having come first, and a `clear`, which does, takes everything after it along.
  return steps.map((step, index): T => (moves[index] ? {...step, frame: step.frame + by} : step));
}

/**
 * The same scene, started `by` frames early: drawn at frame `n + by`, it shows
 * what the original shows at frame `n`, except that its opening is long over and
 * the state its `@start` steps set up has settled.
 */
export function preRoll<V extends AnyResolvedVisual>(visual: V, by: number, over: 'carried' | 'dissolve' = 'carried'): V {
  // Each case returns the kind of visual it was given.
  return rolled(visual, by, over) as V;
}

/** The moves of style 2 that are watched when cued as a new picture dissolves in: in a carried picture they are in place. */
const MOVES: ReadonlySet<string> = new Set(['drop', 'plug', 'snap']);

function rolled(visual: AnyResolvedVisual, by: number, over: 'carried' | 'dissolve'): AnyResolvedVisual {
  switch (visual.type) {
    case 'diagram': {
      const watched = bringsIn(visual).map((brings, index) => brings || (over === 'dissolve' && MOVES.has(visual.steps[index]!.do)));
      return {...visual, steps: later('diagram', visual.steps, by, watched)};
    }
    case 'code':
      // Everything on a listing is watched: what the scene before left on it is handed over as `kept`.
      return {...visual, steps: visual.steps.map((step) => ({...step, frame: step.frame + by}))};
    case 'agenda':
      return {...visual, steps: visual.steps.map((step) => ({...step, frame: step.frame + by}))};
    case 'recap':
      return {...visual, steps: visual.steps.map((step) => ({...step, frame: step.frame + by}))};
    case 'sequence':
      return {...visual, messages: visual.messages.map((message) => ({...message, frame: message.frame + by}))};
    case 'ring':
      return {...visual, steps: later('ring', visual.steps, by)};
    case 'log':
      return {...visual, steps: later('log', visual.steps, by)};
  }
}

/** The steps a carried scene has in place before its first frame. */
function inPlace<T extends Step>(type: Stepped, steps: readonly T[], watched?: readonly boolean[]): T[] {
  const moves = played(type, steps, watched);
  return steps.filter((_, index) => !moves[index]);
}

/** Whether something is on screen, given how far in it is from 0 to 1. */
const there = (strength: number): boolean => strength > 0.5;

/** The colour something glows in, or null while it does not glow. */
const lit = (glow: number, color: string): string | null => (there(glow) ? color : null);

/**
 * What is shown of each item, listed by its id in one fixed order: two scenes
 * that declare the same boxes in another order draw the same thing.
 */
const byId = <T>(items: readonly T[], id: (item: T) => string, shown: (item: T) => unknown): Array<[string, unknown]> =>
  items.map((item): [string, unknown] => [id(item), shown(item)]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * What a scene leaves standing once everything in it has come to rest: what is
 * on screen and stays until a step changes it. What only passes is left out (a
 * message, a ping, a note, the count of keys that moved), and so is a colour
 * that is not showing.
 */
function standing(visual: ResolvedDiagram | ResolvedRing | ResolvedLog, stage: Rect): unknown {
  // Long enough after the last step for whatever it set off to be over, as the pre-roll is for the steps at the start.
  const frame = Math.max(0, ...visual.steps.map((step) => step.frame)) + CARRY_PRE_ROLL;
  switch (visual.type) {
    case 'diagram': {
      const state = computeDiagramState(visual, frame);
      const shownRows = layoutDiagram(visual, stage).dataRows;
      const declared = new Map((visual.groups ?? []).map((group) => [group.id, group]));
      return {
        nodes: byId(
          state.nodes,
          (node) => node.id,
          (node) =>
            there(node.appear)
              ? {
                  is: [node.kind, node.label, node.sub, node.color, ...(node.art ? [node.art] : [])],
                  failed: there(node.failed),
                  glow: lit(node.glow, node.glowColor),
                  dim: there(node.dim),
                  badge: node.badge && there(node.badge.appear) ? [node.badge.text, node.badge.color] : null,
                  rows: node.rows.slice(-(shownRows[node.id] ?? MAX_DATA_ROWS)).map((row) => row.text),
                  // A stamp stays by its box: one the scene before left, and this one starts without, is a change seen at the cut.
                  stamp: node.mark?.held && there(node.mark.strength) ? node.mark.type : null,
                }
              : null,
        ),
        edges: byId(
          state.edges,
          (edge) => edge.key,
          // What an arrow is includes what it is drawn as: radio, a fiber, or a line; and whether it is snapped.
          (edge) => (there(edge.draw * edge.opacity) ? {is: [edge.label, edge.dashed, edge.both, edge.medium ?? null], glow: lit(edge.glow, edge.glowColor), dim: there(edge.dim), ...(edge.broken ? {broken: true} : {})} : null),
        ),
        groups: byId(
          state.groups,
          (group) => group.id,
          (group) =>
            there(group.appear)
              ? {is: [declared.get(group.id)?.label, declared.get(group.id)?.color], glow: lit(group.glow, group.glowColor), dim: there(group.dim)}
              : null,
        ),
      };
    }
    case 'ring': {
      const state = computeRingState(visual, frame);
      return {
        nodes: byId(
          state.nodes,
          (node) => node.id,
          (node) => (there(node.appear) ? {is: [node.label, node.color], glow: lit(node.glow, node.glowColor)} : null),
        ),
        keys: byId(
          state.keys,
          (key) => key.id,
          (key) => (there(key.appear) ? {is: [key.label, key.color], glow: lit(key.glow, key.glowColor)} : null),
        ),
        owned: byId(
          state.ownedArcs,
          (arc) => arc.key,
          (arc) => arc.color,
        ),
        arcs: state.litArcs
          .filter((arc) => there(arc.opacity))
          .map((arc) => [arc.from, arc.span, arc.color])
          .sort(),
      };
    }
    case 'log': {
      const state = computeLogState(visual, frame);
      return {
        lanes: byId(
          state.lanes,
          (lane) => lane.id,
          (lane) =>
            there(lane.appear)
              ? {
                  is: [lane.kind, lane.label, lane.color],
                  failed: there(lane.failed),
                  glow: lit(lane.glow, lane.glowColor),
                  entries: lane.cells.map((cell) => (cell.entry ? [cell.entry.text, cell.entry.color, there(cell.entry.committed)] : null)),
                  read: lane.pointer && there(lane.pointer.appear) ? lane.pointer.index : null,
                }
              : null,
        ),
        commit: state.commit && there(state.commit.appear) ? state.commit.index : null,
      };
    }
  }
}

/** The scene reduced to what it has in place when it continues another: its state at the start, with nothing that plays. */
function asItStarts(visual: ResolvedDiagram | ResolvedRing | ResolvedLog): ResolvedDiagram | ResolvedRing | ResolvedLog {
  switch (visual.type) {
    case 'diagram':
      return {...visual, steps: inPlace('diagram', visual.steps, bringsIn(visual))};
    case 'ring':
      return {...visual, steps: inPlace('ring', visual.steps)};
    case 'log':
      return {...visual, steps: inPlace('log', visual.steps)};
  }
}

/**
 * Whether a scene that continues the picture of `before` opens on something
 * else than `before` ended with. The dissolve between the two is then a change
 * the viewer sees: a badge that is suddenly there, a highlight that goes out. In
 * a sequence it always is one, because the messages of the scene before are
 * cleared. When nothing differs, the start of the scene shows nothing at all.
 */
export function changesAtStart(before: AnyResolvedVisual, visual: AnyResolvedVisual, stage: Rect): boolean {
  if (before.type === 'sequence') return visual.type !== 'sequence' || before.messages.length > 0;
  if (visual.type === 'sequence') return true;
  // A listing that is carried on starts with exactly what was left on it; the cards are never carried on.
  if (before.type === 'code' || visual.type === 'code') return before.type !== visual.type;
  if (before.type === 'agenda' || before.type === 'recap' || visual.type === 'agenda' || visual.type === 'recap') return true;
  return JSON.stringify(standing(before, stage)) !== JSON.stringify(standing(asItStarts(visual), stage));
}
