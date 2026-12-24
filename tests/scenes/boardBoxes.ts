/**
 * Every rectangle a video's board puts something in, for the tests that hold the board clear of what is drawn round it
 * (the header above it, the burned-in captions under it, the player's buttons beside it). Taken from the layouts the
 * scenes are drawn from, each scene as it is played (`playScene`), in px of the board as it is laid out.
 */
import {isBigWord} from '../../src/core/build';
import type {RenderProps, ResolvedDiagram} from '../../src/core/resolve';
import {badgeBox} from '../../src/video/kit/card';
import {pointOn, type Box} from '../../src/video/kit/geometry';
import {bandBox, layoutCode} from '../../src/video/scenes/code/layout';
import {spanOf} from '../../src/video/scenes/code/state';
import {layoutCards} from '../../src/video/scenes/cards/layout';
import {CAMERA, WHOLE, cameraAt, cameraBounds, cameraPlan, clampTo, seenBox, type CameraPlan, type Shot} from '../../src/video/scenes/diagram/camera';
import {bigWordPlace, curveBetween, dataRowBox, hopLengths, layoutDiagram, nearNoteBox, noteBox} from '../../src/video/scenes/diagram/layout';
import {boundaryX, cellCentre, layoutLog} from '../../src/video/scenes/log/layout';
import {playScene} from '../../src/video/scenes/play';
import {layoutRing} from '../../src/video/scenes/ring/layout';
import {shortSchedule} from '../../src/video/scenes/schedule';
import {layoutSequence} from '../../src/video/scenes/sequence/layout';
import type {Tempo} from '../../src/video/templates';
import type {Rect} from '../../src/video/theme';

/**
 * One thing on the board. `where` is `stage` for what a scene draws, `note` for a note by one of its boxes, `strip` for
 * a note in the strip under the stage, and `zoomed` for a box a step names, where the camera of its scene draws it.
 */
export type BoardBox = {scene: number; id: string; where: 'stage' | 'note' | 'strip' | 'zoomed'; box: Box};

type Found = Omit<BoardBox, 'scene'>;

/** A box of the picture where a zoomed shot draws it, held inside the camera's window. At its size the picture has its boxes where they are. */
function heldBox({window}: Pick<CameraPlan, 'window'>, shot: Pick<Shot, 'scale' | 'x' | 'y'>, box: Box): Box {
  if (shot.scale <= WHOLE) return box;
  const seen = seenBox(shot, box);
  const w = Math.min(seen.w, window.width);
  const h = Math.min(seen.h, window.height);
  return {cx: clampTo(seen.cx, window.x + w / 2, window.x + window.width - w / 2), cy: clampTo(seen.cy, window.y + h / 2, window.y + window.height - h / 2), w, h};
}

function diagramBoxes(visual: ResolvedDiagram, stage: Rect, camera: (layout: ReturnType<typeof layoutDiagram>) => ReturnType<typeof cameraPlan>): Found[] {
  const layout = layoutDiagram(visual, stage);
  const found: Found[] = [
    ...Object.entries(layout.boxes).map(([id, box]): Found => ({id: `box:${id}`, where: 'stage', box})),
    ...layout.groups.map((group): Found => ({id: `group:${group.id}`, where: 'stage', box: group.box})),
  ];
  for (const {from, to} of visual.edges ?? []) {
    const curve = curveBetween(layout, from, to);
    const middle = curve && pointOn(curve, 0.5);
    if (middle) found.push({id: `arrow:${from}>${to}`, where: 'stage', box: {cx: middle.x, cy: middle.y, w: 0, h: 0}});
  }
  const plan = camera(layout);
  const stored = new Map<string, number>();
  visual.steps.forEach((step, index) => {
    if (step.do === 'badge' && step.text !== '' && layout.boxes[step.id]) found.push({id: `badge:${step.id}`, where: 'stage', box: badgeBox(step.text, layout.boxes[step.id]!)});
    if (step.do === 'store' && layout.boxes[step.id]) {
      const row = Math.min(stored.get(step.id) ?? 0, 2);
      stored.set(step.id, row + 1);
      found.push({id: `row:${step.id}:${row}`, where: 'stage', box: dataRowBox(layout.boxes[step.id]!, step.text, row)});
    }
    if (step.do === 'note') {
      const near = step.near === undefined ? undefined : layout.boxes[step.near];
      if (isBigWord(step)) found.push({id: `note:${index}`, where: 'note', box: bigWordPlace(step.text, stage).box});
      else if (near) found.push({id: `note:${index}`, where: 'note', box: nearNoteBox(step, near, stage)});
      else found.push({id: `note:${index}`, where: 'strip', box: noteBox(step.text, undefined, stage)});
    }
    if (!plan) return;
    // What the step names, as the framing of its word has settled, without the jolts.
    const shot = cameraAt(plan, step.frame + CAMERA.lead, true);
    const named = 'ids' in step ? step.ids : 'id' in step ? [step.id] : [];
    for (const id of named.flatMap((ref) => ref.split('>'))) if (layout.boxes[id]) found.push({id: `box:${id}`, where: 'zoomed', box: heldBox(plan, shot, layout.boxes[id]!)});
  });
  return found;
}

/** Every box of every scene of a video, laid out on `stage` and played at `tempo`. */
export function boardBoxes(props: RenderProps, stage: Rect, tempo: Tempo): BoardBox[] {
  const schedule = shortSchedule(props, stage);
  return props.scenes.flatMap((scene, index) => {
    const run = schedule.runs[index]!;
    const play = playScene(scene.visual, scene.durationInFrames, {isFirst: index === 0, isLast: index === props.scenes.length - 1, carried: run.carried, dissolveIn: run.dissolveIn === true});
    const {visual} = play;
    const on = (id: string, box: Box): Found => ({id, where: 'stage', box});
    const strip = (steps: ReadonlyArray<{do: string; text?: string}>): Found[] =>
      steps.flatMap((step, at) => (step.do === 'note' && step.text !== undefined ? [{id: `note:${at}`, where: 'strip' as const, box: noteBox(step.text, undefined, stage)}] : []));
    const found = ((): Found[] => {
      switch (visual.type) {
        case 'diagram':
          return diagramBoxes(visual, stage, (layout) =>
            cameraPlan(visual, layout, stage, cameraBounds(scene.durationInFrames, play.early, schedule.ceilings?.[index], run.dissolveOut), {
              entranceLead: play.entranceLead,
              sceneFrames: play.sceneFrames,
              tempo,
              hopLength: hopLengths(visual, layout),
            }),
          );
        case 'sequence': {
          const layout = layoutSequence(visual, stage);
          return [...Object.entries(layout.boxes).map(([id, box]) => on(`actor:${id}`, box)), ...layout.messages.flatMap((message, at) => (message ? [on(`pill:${at}`, message.pill)] : []))];
        }
        case 'ring': {
          const layout = layoutRing(visual, stage);
          return [...Object.entries(layout.nodes).map(([id, box]) => on(`node:${id}`, box)), ...Object.entries(layout.keys).map(([id, key]) => on(`key:${id}`, key.pill)), ...strip(visual.steps)];
        }
        case 'log': {
          const layout = layoutLog(visual, stage);
          const cells = visual.lanes.flatMap((lane, at) =>
            Array.from({length: layout.capacity}, (_, slot) => {
              const centre = cellCentre(layout, at, slot);
              return on(`cell:${lane.id}:${slot}`, {cx: centre.x, cy: centre.y, w: layout.cell.width, h: layout.cell.height});
            }),
          );
          const commits = visual.steps.flatMap((step) =>
            step.do === 'commit' ? [on('commit', {cx: boundaryX(layout, step.index), cy: layout.commit.top + layout.commit.chipHeight / 2, w: layout.commit.chipWidth, h: layout.commit.chipHeight})] : [],
          );
          return [...layout.cards.map((box, at) => on(`lane:${at}`, box)), ...cells, ...commits, ...strip(visual.steps)];
        }
        case 'agenda':
        case 'recap': {
          const layout = layoutCards(visual, stage);
          return layout.cards.flatMap((card, at) => [on(`card:${at}`, card.box), ...(card.tick ? [on(`tick:${at}`, card.tick)] : [])]);
        }
        case 'code': {
          const layout = layoutCode(visual, stage);
          const bands = visual.steps.flatMap((step) => {
            const span = step.do === 'mark' ? spanOf(step.lines) : null;
            return span ? [on('band', bandBox(layout, span.from, span.to))] : [];
          });
          return [on('panel', layout.panel), ...layout.rows.map((row, at) => on(`line:${at + 1}`, row)), ...bands, ...strip(visual.steps)];
        }
      }
    })();
    return found.map((entry) => ({scene: index, ...entry}));
  });
}
