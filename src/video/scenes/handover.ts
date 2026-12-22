/**
 * Style 2: two neighbouring diagrams that share boxes hand them over. The rest of the two pictures cross-dissolves
 * (transition.ts); a box both draw alike is not faded with it: it stays solid and glides from where it stood to where it
 * stands now, so the viewer's eye keeps hold of what carries the story from one picture to the next.
 *
 * The two change over as the second scene's wait is over (`SceneRun.wait`, `holds`). A box is handed over when it is on
 * screen then in both pictures, wholly in both their cameras' views, and looks the same in both: the same kind, words,
 * colour and art, neither failed nor on its way anywhere, and no badge, mark or port the first did not have. One the
 * first had and the second has not goes with it, fading as the box glides. The glide starts from the box exactly as the
 * first picture drew it (its place, its card's setting and its camera's view) and ends exactly as the second does.
 *
 * Pure: no React.
 */
import type {AnyResolvedVisual} from '../../core/resolve';
import {lerp} from '../kit/anim';
import type {Box, Point} from '../kit/geometry';
import type {Tempo} from '../templates';
import type {Rect} from '../theme';
import {cameraAlpha, cameraAt, cameraBounds, cameraPlan, reachOf, type CameraBounds} from './diagram/camera';
import {MAX_DATA_ROWS, hopLengths, layoutDiagram} from './diagram/layout';
import {computeDiagramState, type MarkState, type NodeState} from './diagram/state';
import {playScene} from './play';
import type {SceneRun} from './runs';
import {DISSOLVE_FRAMES} from './transition';

/**
 * A box as the scene that hands it over left it: everything its card was drawn from there, so that the scene that takes
 * it over can start it exactly as it stood and turn it into its own on the way.
 */
export type HandedBox = Pick<NodeState, 'appear' | 'glow' | 'glowColor' | 'dim' | 'failed' | 'shake' | 'pulse' | 'changed' | 'ping' | 'dial' | 'rows'> & {
  /** Where it stood in the old picture, in px of that picture, before its camera. */
  box: Box;
  /** How the old picture's camera showed it, when it was zoomed in: what its points were scaled by, then moved by. */
  view?: {scale: number; x: number; y: number};
  /**
   * How the old picture set its cards (`DiagramLayout.scale` and `labelSize`), the most rows of data it showed under
   * this one and the rows it set them alike with.
   */
  cardScale: number;
  labelSize: number;
  dataRows: number;
  storedTexts?: readonly string[];
  /** Where the old picture's boxes stood, for the way the box looked at one of them. */
  places: Readonly<Record<string, Box>>;
  badge?: NonNullable<NodeState['badge']>;
  mark?: MarkState;
  markAt?: Point;
  port?: NonNullable<NodeState['port']>;
  /** How strong a big word stood over the old picture, which dims under it, 0 to 1. */
  big?: number;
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

// One on its way out, in, or anywhere else (dropped, pushed, out of another, drawn again as another kind) is left to
// the dissolve.
const onScreen = (node: NodeState): boolean => node.appear > THERE && !node.drop && !node.going && !node.push && !node.emerge && !node.was;

/**
 * A handed box `t` of the way over (0 to 1): the state the scene that takes it draws it with, `node`, turning out of
 * how the scene before left it. Its numbers run from the one to the other. A badge, mark or port only the scene before
 * had goes; where both have the same one, the old one stays for the first half of the way; and one this scene's picture
 * puts up on the way is drawn as this picture draws it. At 0 it is the box as it was handed over, at 1 as this scene
 * has it.
 */
export function turning(node: NodeState, from: HandedBox, t: number): NodeState {
  const run = (had: number, has: number): number => lerp(had, has, t);
  const first = t < 0.5;
  const {badge, mark, port} = node;
  const popped = (pop: {scale: number; opacity: number} | undefined) => pop ?? {scale: 1, opacity: 1};
  const turnedBadge = (): NodeState['badge'] => {
    const had = from.badge;
    if (!had) return badge;
    // A badge that pops in on a board is drawn by its pop, not by `appear`: both go.
    if (!badge) return {...had, appear: had.appear * (1 - t), ...(had.pop ? {pop: {...had.pop, opacity: had.pop.opacity * (1 - t)}} : {})};
    if (badge.text !== had.text) return badge;
    const pop = had.pop || badge.pop ? {pop: {scale: run(popped(had.pop).scale, popped(badge.pop).scale), opacity: run(popped(had.pop).opacity, popped(badge.pop).opacity)}} : {};
    return {...(first ? had : badge), appear: run(had.appear, badge.appear), ...pop};
  };
  const turnedMark = (): NodeState['mark'] => {
    const had = from.mark;
    if (!had) return mark;
    if (!mark) return {...had, strength: had.strength * (1 - t)};
    return mark.type !== had.type ? mark : {...(first ? had : mark), strength: run(had.strength, mark.strength)};
  };
  const turnedPort = (): NodeState['port'] => {
    const had = from.port;
    if (!had) return port;
    if (!port) return {...had, appear: had.appear * (1 - t)};
    return port.text !== had.text ? port : {...(first ? had : port), appear: run(had.appear, port.appear)};
  };
  return {
    ...node,
    appear: run(from.appear, node.appear),
    glow: run(from.glow, node.glow),
    // The colour of the stronger of the two lights.
    glowColor: t === 0 || from.glow * (1 - t) > node.glow * t ? from.glowColor : node.glowColor,
    dim: run(from.dim, node.dim),
    failed: run(from.failed, node.failed),
    shake: run(from.shake, node.shake),
    pulse: run(from.pulse, node.pulse),
    changed: run(from.changed, node.changed),
    ping: t === 0 ? from.ping : (node.ping ?? (from.ping && {...from.ping, strength: from.ping.strength * (1 - t)})),
    dial: first ? from.dial : node.dial,
    rows: node.rows.map((row, i) => ({...row, appear: run(from.rows[i]?.appear ?? row.appear, row.appear)})),
    badge: turnedBadge(),
    mark: turnedMark(),
    port: turnedPort(),
  };
}

/**
 * For each scene, in order, what it takes over and hands on. `runs` says which scenes dissolve over the one before
 * (runs.ts); `ceilings` is the highest the camera of each may show its picture (schedule.ts), and `column` the corner a
 * zoomed picture keeps out of while the header is up (Short.tsx), its `until` on the video's clock.
 */
export function handovers(
  scenes: readonly Played[],
  runs: readonly SceneRun[],
  stage: Rect,
  tempo: Tempo,
  ceilings?: ReadonlyArray<number | undefined>,
  column?: CameraBounds['column'],
): Handover[] {
  const out: Handover[] = scenes.map(() => ({}));
  const last = scenes.length - 1;
  /** The camera's bounds for a scene, in the frames of the visual it draws, as `SceneVisual` gives them to it. */
  const boundsOf = (scene: Played, early: number, ceiling: number | undefined, hold: boolean): CameraBounds => ({
    ...cameraBounds(scene.durationInFrames, early, ceiling, hold),
    ...(column ? {column: {...column, until: column.until - (scene.from ?? 0) + early}} : {}),
  });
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
    const takenOptions = {entranceLead: taken.entranceLead, sceneFrames: taken.sceneFrames, tempo, hopLength: hopLengths(taken.visual, nextLayout)};
    // The frame the two change over at, in each scene's own visual, as SceneVisual draws them: the new scene's wait over,
    // the old one stops drawing the boxes it hands on.
    const end = before.durationInFrames + left.early + (runs[index - 1]!.holds ?? 0);
    const from = taken.early + (run.wait ?? 0);
    const stood = computeDiagramState(left.visual, end, options);
    const starts = computeDiagramState(taken.visual, from, takenOptions);
    const camera = cameraPlan(left.visual, layoutOf, stage, boundsOf(before, left.early, ceilings?.[index - 1], true), options);
    const shot = camera ? cameraAt(camera, end, true) : null;
    const view = shot && shot.scale > 1.001 ? {scale: shot.scale, x: shot.x, y: shot.y} : undefined;
    const next = cameraPlan(taken.visual, nextLayout, stage, boundsOf(scene, taken.early, ceilings?.[index], run.dissolveOut === true), takenOptions);
    const big = Math.max(0, ...stood.notes.map((note) => (note.big ? note.appear : 0)));
    // The rows the old picture's boxes were set alike with, as `SceneVisual` hands them to it.
    const setAlike = runs[index - 1]!.alike.rows;
    const handed: Record<string, HandedBox> = {};
    for (const node of stood.nodes) {
      if (!onScreen(node)) continue;
      const other = starts.nodes.find((each) => each.id === node.id);
      const box = layoutOf.boxes[node.id];
      const to = nextLayout.boxes[node.id];
      if (!other || !box || !to || !onScreen(other) || looks(other) !== looks(node) || !addsNothing(node, other)) continue;
      // One either camera cuts, the old as it hands it on or the new one while it glides, is left to fade with the rest.
      const markAt = layoutOf.marks[node.id];
      if (camera && cameraAlpha(camera, end, reachOf(node, box, markAt)) < 1) continue;
      if (next && [from, from + DISSOLVE_FRAMES].some((frame) => cameraAlpha(next, frame, reachOf(other, to, nextLayout.marks[node.id])) < 1)) continue;
      const {appear, glow, glowColor, dim, failed, shake, pulse, changed, ping, dial} = node;
      handed[node.id] = {
        box,
        ...(view ? {view} : {}),
        cardScale: layoutOf.scale,
        labelSize: layoutOf.labelSize,
        dataRows: layoutOf.dataRows[node.id] ?? MAX_DATA_ROWS,
        ...(setAlike[node.id] ? {storedTexts: setAlike[node.id]!} : {}),
        places: layoutOf.boxes,
        appear,
        glow,
        glowColor,
        dim,
        failed,
        shake,
        pulse,
        changed,
        ...(ping ? {ping} : {}),
        ...(dial ? {dial} : {}),
        rows: node.rows,
        ...(node.badge ? {badge: node.badge} : {}),
        ...(node.mark ? {mark: node.mark} : {}),
        ...(markAt ? {markAt} : {}),
        ...(node.port ? {port: node.port} : {}),
        ...(big > 0 ? {big} : {}),
      };
    }
    const ids = Object.keys(handed);
    if (ids.length === 0) continue;
    out[index] = {...out[index], in: handed};
    out[index - 1] = {...out[index - 1], out: ids};
  }
  return out;
}
