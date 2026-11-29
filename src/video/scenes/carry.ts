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
import type {ResolvedVisual} from '../../core/resolve';
import {CARD} from '../kit/card';
import type {Box} from '../kit/geometry';
import type {Rect} from '../theme';
import {layoutDiagram, type DiagramLayout} from './diagram/layout';
import {cellCentre, layoutLog, type LogLayout} from './log/layout';
import {layoutRing} from './ring/layout';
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
const sameIcons = (a: number, b: number): boolean => sameLength(CARD.icon * a, CARD.icon * b);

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
export function samePicture(a: ResolvedVisual, b: ResolvedVisual, stage: Rect): boolean {
  switch (a.type) {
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
 *
 * One step cannot be taken out of the order it is listed in: a `clear` removes
 * what the steps before it put up, notes included. So a `clear` that follows a
 * watched step at the start waits for it, and what is listed after that `clear`
 * waits too, or the `clear` would wipe it out again.
 */
export function playedWhenCarried(type: ResolvedVisual['type'], kinds: readonly string[], atStart: readonly boolean[]): boolean[] {
  // Every message of a sequence is an arrow that is watched being drawn.
  if (type === 'sequence') return kinds.map(() => true);
  const played: ReadonlySet<string> = PLAYED[type];
  let watched = false;
  let waiting = false;
  return kinds.map((kind, index) => {
    if (!atStart[index]) return true;
    watched ||= played.has(kind);
    waiting ||= watched && kind === 'clear';
    return waiting || played.has(kind);
  });
}

function later<T extends {frame: number; do: string}>(type: 'diagram' | 'ring' | 'log', steps: readonly T[], by: number): T[] {
  const played = playedWhenCarried(
    type,
    steps.map((step) => step.do),
    steps.map((step) => step.frame <= 0),
  );
  // Every step keeps its place in the list, so the list is no longer in order of time: state that is
  // in place may be listed after a note that plays later. That changes nothing. What plays does not
  // depend on having come first, and a `clear`, which does, takes everything after it along.
  return steps.map((step, index): T => (played[index] ? {...step, frame: step.frame + by} : step));
}

/**
 * The same scene, started `by` frames early: drawn at frame `n + by`, it shows
 * what the original shows at frame `n`, except that its opening is long over and
 * the state its `@start` steps set up has settled.
 */
export function preRoll(visual: ResolvedVisual, by: number): ResolvedVisual {
  switch (visual.type) {
    case 'diagram':
      return {...visual, steps: later('diagram', visual.steps, by)};
    case 'sequence':
      return {...visual, messages: visual.messages.map((message) => ({...message, frame: message.frame + by}))};
    case 'ring':
      return {...visual, steps: later('ring', visual.steps, by)};
    case 'log':
      return {...visual, steps: later('log', visual.steps, by)};
  }
}
