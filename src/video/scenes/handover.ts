/**
 * Style 2: two neighbouring diagrams that share boxes hand them over. The rest of the two pictures cross-dissolves
 * (transition.ts); a box both draw alike is not faded with it: it stays solid and glides from where it stood to where it
 * stands now, so the viewer's eye keeps hold of what carries the story from one picture to the next.
 *
 * A box is handed over when it is on screen as the first scene ends and as the second starts, and looks the same in
 * both: the same kind, words, colour and art, neither failed nor on its way in or out, and no badge, mark or port the
 * first did not have. One the first had and the second has not goes with it, fading as the box glides.
 *
 * Pure: no React.
 */
import type {AnyResolvedVisual} from '../../core/resolve';
import type {Box, Point} from '../kit/geometry';
import type {Tempo} from '../templates';
import type {Rect} from '../theme';
import {cameraAt, cameraBounds, cameraPlan, seenBox} from './diagram/camera';
import {hopLengths, layoutDiagram} from './diagram/layout';
import {computeDiagramState, type MarkState, type NodeState} from './diagram/state';
import {playScene} from './play';
import type {SceneRun} from './runs';

/**
 * A box as the scene that hands it over left it: where it was drawn, how lit and dimmed it was, and the badge, mark and
 * port it had (with where its mark stood, from its top left corner), for the scene that takes it over to let go of.
 */
export type HandedBox = {
  box: Box;
  glow: number;
  glowColor: string;
  dim: number;
  badge?: NonNullable<NodeState['badge']>;
  mark?: MarkState;
  markAt?: Point;
  port?: NonNullable<NodeState['port']>;
};

/** What a scene takes over from the one before it (`in`) and hands on to the one after it (`out`), by the ids of the boxes. */
export type Handover = {
  in?: Readonly<Record<string, HandedBox>>;
  out?: readonly string[];
};

type Played = {visual: AnyResolvedVisual; from?: number; durationInFrames: number};

/** A box counts as on screen when it is this far in. */
const THERE = 0.5;

/** What has to be the same in two scenes for a box of theirs to be one box. */
const looks = (node: NodeState): string => JSON.stringify([node.kind, node.label, node.sub ?? '', node.color, node.art ?? '', node.failed > THERE, node.rows.map((row) => row.text)]);

/** Whether the second scene adds no badge, mark or port to a box of the first's: one it does not have just goes. */
const addsNothing = (before: NodeState, after: NodeState): boolean =>
  (after.badge === null || after.badge.text === before.badge?.text) && (after.mark === null || after.mark.type === before.mark?.type) && (after.port === undefined || after.port.text === before.port?.text);

// One on its way out, or on its way in, is left to the dissolve.
const onScreen = (node: NodeState): boolean => node.appear > THERE && !node.drop && !node.going;

/** Whether a box is wholly inside `window`, to a px. */
const within = (box: Box, window: Rect): boolean =>
  box.cx - box.w / 2 >= window.x - 1 && box.cx + box.w / 2 <= window.x + window.width + 1 && box.cy - box.h / 2 >= window.y - 1 && box.cy + box.h / 2 <= window.y + window.height + 1;

/**
 * For each scene, in order, what it takes over and hands on. `runs` says which scenes dissolve over the one before
 * (runs.ts); `ceilings` is the highest the camera of each may show its picture (schedule.ts).
 */
export function handovers(scenes: readonly Played[], runs: readonly SceneRun[], stage: Rect, tempo: Tempo, ceilings?: ReadonlyArray<number | undefined>): Handover[] {
  const out: Handover[] = scenes.map(() => ({}));
  const last = scenes.length - 1;
  for (let index = 1; index < scenes.length; index++) {
    const run = runs[index]!;
    const before = scenes[index - 1]!;
    const scene = scenes[index]!;
    if (!run.dissolveIn || before.visual.type !== 'diagram' || scene.visual.type !== 'diagram') continue;
    const runBefore = runs[index - 1]!;
    const left = playScene(before.visual, before.durationInFrames, {isFirst: index === 1, isLast: false, carried: runBefore.carried, dissolveIn: runBefore.dissolveIn === true});
    const taken = playScene(scene.visual, scene.durationInFrames, {isFirst: false, isLast: index === last, carried: false, dissolveIn: true});
    if (left.visual.type !== 'diagram' || taken.visual.type !== 'diagram') continue;
    const layoutOf = layoutDiagram(left.visual, stage);
    const nextLayout = layoutDiagram(taken.visual, stage);
    const options = {entranceLead: left.entranceLead, sceneFrames: left.sceneFrames, tempo, hopLength: hopLengths(left.visual, layoutOf)};
    // The frame the two change over at: the first past the one scene's end, the first of the other.
    const end = before.durationInFrames + left.early;
    const stood = computeDiagramState(left.visual, end, options);
    const starts = computeDiagramState(taken.visual, taken.early, {entranceLead: taken.entranceLead, sceneFrames: taken.sceneFrames, tempo, hopLength: hopLengths(taken.visual, nextLayout)});
    const camera = cameraPlan(left.visual, layoutOf, stage, cameraBounds(before.durationInFrames, left.early, ceilings?.[index - 1], true), options);
    const shot = camera ? cameraAt(camera, end, true) : null;
    const handed: Record<string, HandedBox> = {};
    for (const node of stood.nodes) {
      if (!onScreen(node)) continue;
      const other = starts.nodes.find((each) => each.id === node.id);
      const box = layoutOf.boxes[node.id];
      if (!other || !box || !nextLayout.boxes[node.id] || !onScreen(other) || looks(other) !== looks(node) || !addsNothing(node, other)) continue;
      // Where the camera shows it: one it cuts off is left to fade with the rest.
      const seen = camera && shot && shot.scale > 1.001 ? seenBox(shot, box) : box;
      if (camera && shot && shot.scale > 1.001 && !within(seen, camera.window)) continue;
      const markAt = layoutOf.marks[node.id];
      handed[node.id] = {
        box: seen,
        glow: node.glow,
        glowColor: node.glowColor,
        dim: node.dim,
        ...(node.badge ? {badge: node.badge} : {}),
        ...(node.mark ? {mark: node.mark, ...(markAt ? {markAt} : {})} : {}),
        ...(node.port ? {port: node.port} : {}),
      };
    }
    const ids = Object.keys(handed);
    if (ids.length === 0) continue;
    out[index] = {...out[index], in: handed};
    out[index - 1] = {...out[index - 1], out: ids};
  }
  return out;
}
