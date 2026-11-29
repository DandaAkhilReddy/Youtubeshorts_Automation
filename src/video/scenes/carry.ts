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
import type {Box} from '../kit/geometry';
import type {Rect} from '../theme';
import {layoutDiagram, type DiagramLayout} from './diagram/layout';
import {layoutLog} from './log/layout';
import {layoutRing} from './ring/layout';
import {layoutSequence} from './sequence/layout';

/**
 * A carried scene is run from this many frames before its first frame, so that by
 * then its opening pop-in is over and whatever its `@start` steps set up is in place.
 */
export const CARRY_PRE_ROLL = 150;

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5;

const sameBoxes = (a: Record<string, Box>, b: Record<string, Box>): boolean => {
  const ids = Object.keys(a);
  return (
    ids.length === Object.keys(b).length &&
    ids.every((id) => {
      const one = a[id]!;
      const other = b[id];
      return other !== undefined && near(one.cx, other.cx) && near(one.cy, other.cy) && near(one.w, other.w) && near(one.h, other.h);
    })
  );
};

const groupFrames = (layout: DiagramLayout): Record<string, Box> => Object.fromEntries(layout.groups.map((group) => [group.id, group.box]));

/**
 * Whether two scenes draw the same boxes in the same places and set their text at
 * the same sizes, so that the second can continue the first. What the boxes say,
 * and what happens in them, may differ.
 *
 * Text sizes count because each scene shares one size among all its labels (and
 * all its log entries, and all its ring keys): one longer word in the second
 * scene would otherwise make every label of the picture jump.
 */
export function samePicture(a: ResolvedVisual, b: ResolvedVisual, stage: Rect): boolean {
  switch (a.type) {
    case 'diagram': {
      if (b.type !== 'diagram') return false;
      const first = layoutDiagram(a, stage);
      const second = layoutDiagram(b, stage);
      return (
        first.routeStyle === second.routeStyle &&
        near(first.labelSize, second.labelSize) &&
        near(first.scale * 100, second.scale * 100) &&
        sameBoxes(first.boxes, second.boxes) &&
        sameBoxes(groupFrames(first), groupFrames(second))
      );
    }
    case 'sequence': {
      if (b.type !== 'sequence') return false;
      const first = layoutSequence(a, stage);
      const second = layoutSequence(b, stage);
      return near(first.labelSize, second.labelSize) && near(first.cardScale * 100, second.cardScale * 100) && sameBoxes(first.boxes, second.boxes);
    }
    case 'ring': {
      if (b.type !== 'ring') return false;
      const first = layoutRing(a, stage);
      const second = layoutRing(b, stage);
      return (
        near(first.radius, second.radius) &&
        near(first.centre.x, second.centre.x) &&
        near(first.centre.y, second.centre.y) &&
        near(first.labelSize, second.labelSize) &&
        near(first.keyFontSize, second.keyFontSize) &&
        // Key markers make room for one another, so the same keys are needed for them to stay where they are.
        JSON.stringify(a.keys ?? []) === JSON.stringify(b.keys ?? []) &&
        sameBoxes(first.nodes, second.nodes)
      );
    }
    case 'log': {
      if (b.type !== 'log') return false;
      const first = layoutLog(a, stage);
      const second = layoutLog(b, stage);
      const cards = (lanes: ReadonlyArray<{id: string}>, boxes: readonly Box[]): Record<string, Box> => Object.fromEntries(lanes.map((lane, index) => [lane.id, boxes[index]!]));
      return (
        first.capacity === second.capacity &&
        near(first.cell.left, second.cell.left) &&
        near(first.cell.pitch, second.cell.pitch) &&
        near(first.cell.height, second.cell.height) &&
        near(first.labelSize, second.labelSize) &&
        near(first.entryFont, second.entryFont) &&
        sameBoxes(cards(a.lanes, first.cards), cards(b.lanes, second.cards))
      );
    }
  }
}

/**
 * Steps that are watched happening rather than leaving something behind. At the
 * `@start` of a carried scene they still play, and so does whatever is listed
 * after them there; everything cued there before them (a badge, a highlight, a
 * failed node, entries already in a log) is simply in place, as it was when the
 * scene before ended.
 */
const PLAYED = {
  diagram: new Set(['send', 'broadcast', 'pulse', 'note']),
  ring: new Set(['note']),
  log: new Set(['note']),
} as const;

/**
 * For each step of a scene, in the order the steps are listed, whether a carried
 * scene shows it happening. False for a step that is cued at the start and only
 * sets something up: that is in place before the scene's first frame.
 *
 * Steps that share a moment run in the order they are listed. So among those
 * cued at the start, once one is watched happening, the ones listed after it
 * wait for it and are watched too.
 */
export function playedWhenCarried(type: ResolvedVisual['type'], kinds: readonly string[], atStart: readonly boolean[]): boolean[] {
  // Every message of a sequence is an arrow that is watched being drawn.
  if (type === 'sequence') return kinds.map(() => true);
  const played: ReadonlySet<string> = PLAYED[type];
  let playing = false;
  return kinds.map((kind, index) => {
    if (!atStart[index]) return true;
    if (!playing && !played.has(kind)) return false;
    playing = true;
    return true;
  });
}

function later<T extends {frame: number; do: string}>(type: 'diagram' | 'ring' | 'log', steps: readonly T[], by: number): T[] {
  const played = playedWhenCarried(
    type,
    steps.map((step) => step.do),
    steps.map((step) => step.frame <= 0),
  );
  // What stays at the start is listed before everything that moves, so the steps are still in the order they happen.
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
