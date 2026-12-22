/**
 * The camera of a diagram's board ("style 2"): a `zoom` pushes in on what it names, half there on its word, holds it,
 * and is back at the whole picture by the end of the scene; a `shake` jolts the picture. Nothing outside the stage is
 * ever shown, the notes in the strip stay where they are, and a scene without either step is drawn as it was.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type RenderProps, type ResolvedDiagram, type ResolvedDiagramStep} from '../../src/core/resolve';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {brandFor, loadConfig} from '../../src/pipeline/config';
import {Short} from '../../src/video/Short';
import {planBoard, boardAt} from '../../src/video/scenes/board';
import {CAMERA, SHAKE, SOFT_EDGE, cameraAt, cameraBounds, cameraPlan, cameraWindow, fitScale, focusOf, framingAt, seenBox, type CameraBounds, type CameraPlan} from '../../src/video/scenes/diagram/camera';
import {layoutDiagram, type DiagramLayout} from '../../src/video/scenes/diagram/layout';
import {sendLandings} from '../../src/video/scenes/diagram/state';
import {shortSchedule} from '../../src/video/scenes/schedule';
import {CAST_COLUMN, CAST_LANE, CAST_SAFE_RIGHT, STAGE_WITH_CAST, applyTemplate, theme} from '../../src/video/theme';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => {
  const remotion = await importOriginal<typeof import('remotion')>();
  const {createContext, createElement, useContext} = await import('react');
  const Frame = createContext<number | null>(null);
  const useCurrentFrame = (): number => useContext(Frame) ?? clock.frame;
  const Sequence = ({from = 0, durationInFrames = Infinity, children}: {from?: number; durationInFrames?: number; children?: ReactNode}): ReactNode => {
    const frame = useCurrentFrame() - from;
    return frame < 0 || frame >= durationInFrames ? null : createElement(Frame.Provider, {value: frame}, children);
  };
  const Img = (props: Record<string, unknown>) => createElement('img', props);
  return {...remotion, useCurrentFrame, Sequence, Img};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

beforeAll(() => applyTemplate('sketch', 'short3'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const STAGE = STAGE_WITH_CAST;
const visualOf = (steps: ResolvedDiagramStep[]): ResolvedDiagram => ({
  type: 'diagram',
  layout: 'rows',
  rows: [['you', 'chat'], ['server'], ['db', 'files']],
  nodes: [
    {id: 'you', kind: 'user', label: 'You'},
    {id: 'chat', kind: 'client', label: 'Chat App'},
    {id: 'server', kind: 'server', label: 'Server'},
    {id: 'db', kind: 'database', label: 'Orders DB'},
    {id: 'files', kind: 'database', label: 'Files'},
  ],
  edges: [
    {from: 'you', to: 'chat'},
    {from: 'chat', to: 'server'},
    {from: 'server', to: 'db'},
    {from: 'server', to: 'files'},
  ],
  steps,
});
const zoom = (frame: number, ids: string[], scale?: number): ResolvedDiagramStep => ({do: 'zoom', ids, frame, ...(scale === undefined ? {} : {scale})});

const planOf = (visual: ResolvedDiagram, bounds: CameraBounds): {plan: CameraPlan; layout: DiagramLayout} => {
  const layout = layoutDiagram(visual, STAGE);
  return {layout, plan: cameraPlan(visual, layout, STAGE, bounds, {tempo: theme.tempo})!};
};

/** The part of the picture a shot shows in the camera's window, in the picture's own px. */
const shownOf = (plan: CameraPlan, frame: number): {left: number; right: number; top: number; bottom: number} => {
  const {scale, x, y} = cameraAt(plan, frame, true);
  const {window} = plan;
  return {left: (window.x - x) / scale, right: (window.x + window.width - x) / scale, top: (window.y - y) / scale, bottom: (window.y + window.height - y) / scale};
};

describe('the camera of a diagram', () => {
  const visual = visualOf([zoom(60, ['db']), zoom(150, ['you', 'chat']), zoom(220, [])]);

  it('is null without a zoom or a shake: the scene is drawn as it was', () => {
    const plain = visualOf([{do: 'pulse', ids: ['db'], frame: 30}]);
    expect(cameraPlan(plain, layoutDiagram(plain, STAGE), STAGE, cameraBounds(300, 0))).toBeNull();
  });

  it('shows the whole picture until the first zoom starts, is half there on its word, and holds what it names', () => {
    const {plan, layout} = planOf(visual, cameraBounds(300, 0));
    for (let frame = 0; frame <= 60 - CAMERA.lead; frame++) expect(cameraAt(plan, frame)).toMatchObject({scale: 1, x: 0, y: 0, clip: null});
    const held = cameraAt(plan, 60 - CAMERA.lead + CAMERA.frames);
    const focus = focusOf(['db'], layout)!;
    const fit = fitScale(focus, cameraWindow(STAGE));
    expect(held.scale).toBeCloseTo(Math.min(CAMERA.most, fit), 6);
    expect(held.scale).toBeGreaterThan(1.2);
    // Half way on the word: the scale along equal ratios, the centre along a straight line.
    expect(cameraAt(plan, 60).scale).toBeCloseTo(Math.sqrt(held.scale), 6);
    // What it names is inside the window, as large as that, and held there until the next zoom.
    const db = seenBox(held, layout.boxes.db!);
    expect(db.cx - db.w / 2).toBeGreaterThanOrEqual(STAGE.x);
    expect(db.cy - db.h / 2).toBeGreaterThanOrEqual(STAGE.y);
    expect(db.cx + db.w / 2).toBeLessThanOrEqual(STAGE.x + STAGE.width);
    expect(db.cy + db.h / 2).toBeLessThanOrEqual(STAGE.y + STAGE.height);
    expect(cameraAt(plan, 130)).toEqual(held);
  });

  it('goes back to the whole picture on an empty zoom, and by the last frame of a scene that ends', () => {
    const {plan} = planOf(visual, cameraBounds(300, 0));
    expect(cameraAt(plan, 220 - CAMERA.lead + CAMERA.frames)).toMatchObject({scale: 1, x: 0, y: 0});
    const late = planOf(visualOf([zoom(60, ['db'])]), cameraBounds(120, 0)).plan;
    expect(cameraAt(late, 119 - CAMERA.frames).scale).toBeGreaterThan(1.2);
    expect(cameraAt(late, 119)).toMatchObject({scale: 1, x: 0, y: 0});
    // A scene that never ends holds its last framing.
    const endless = planOf(visualOf([zoom(60, ['db'])]), {from: 0, end: Infinity}).plan;
    expect(cameraAt(endless, 10_000).scale).toBeGreaterThan(1.2);
  });

  it('never shows anything outside the stage, or above the ceiling of a case note', () => {
    for (const ceiling of [undefined, 500]) {
      const {plan} = planOf(visualOf([zoom(0, ['you']), zoom(40, ['files']), zoom(48, ['db'], 2), zoom(90, ['chat>server']), zoom(140, ['you', 'files'], 1.3)]), cameraBounds(200, 0, ceiling));
      const window = cameraWindow(STAGE, ceiling);
      for (let frame = 0; frame < 200; frame++) {
        const shown = shownOf(plan, frame);
        expect(shown.left, `${frame}`).toBeGreaterThanOrEqual(window.x - 1e-6);
        expect(shown.right, `${frame}`).toBeLessThanOrEqual(window.x + window.width + 1e-6);
        expect(shown.top, `${frame}`).toBeGreaterThanOrEqual(window.y - 1e-6);
        expect(shown.bottom, `${frame}`).toBeLessThanOrEqual(window.y + window.height + 1e-6);
        const {clip, scale} = cameraAt(plan, frame);
        // Clipped to the stage once zoomed, nothing under its foot (the strip) and nothing above a ceiling.
        if (scale > 1.25) {
          expect(Math.min(...clip!.map(([, y]) => y)), `${frame}`).toBe(ceiling ?? STAGE.y);
          expect(Math.max(...clip!.map(([, y]) => y)), `${frame}`).toBeLessThanOrEqual(STAGE.y + STAGE.height + 2);
          expect(Math.min(...clip!.map(([x]) => x)), `${frame}`).toBe(STAGE.x);
        }
      }
    }
  });

  it('cuts a zoom cued as the scene starts, and waits out the dissolve of a picture carried on', () => {
    expect(cameraAt(planOf(visualOf([zoom(0, ['db'])]), cameraBounds(200, 0)).plan, 0).scale).toBeGreaterThan(1.2);
    // Played 150 frames early: the whole picture while the two scenes dissolve into each other.
    const carried = planOf(visualOf([zoom(0, ['db']), zoom(152, ['chat'])]), cameraBounds(200, 150)).plan;
    for (let frame = 150; frame <= 158; frame++) expect(cameraAt(carried, frame).scale).toBe(1);
    expect(cameraAt(carried, 175).scale).toBeGreaterThan(1.2);
  });

  it('asks no more of a scale than fits, and leaves out a zoom too late to be seen', () => {
    const {plan, layout} = planOf(visualOf([zoom(60, ['you', 'files'], 2)]), cameraBounds(300, 0));
    const fit = fitScale(focusOf(['you', 'files'], layout)!, cameraWindow(STAGE));
    expect(fit).toBeLessThan(2);
    expect(framingAt(plan, 100).scale).toBeCloseTo(Math.max(1, fit), 6);
    const late = planOf(visualOf([zoom(195, ['db'])]), cameraBounds(200, 0)).plan;
    for (let frame = 0; frame < 200; frame++) expect(cameraAt(late, frame).scale).toBe(1);
  });

  it('fades the picture in at an edge only as far as it cuts something off there', () => {
    const {plan} = planOf(visualOf([zoom(60, ['files'])]), cameraBounds(300, 0));
    // Files is at the foot: the window stops at the stage's foot, and the picture is cut at the top.
    const shot = cameraAt(plan, 100);
    expect(shot.soft.top).toBe(SOFT_EDGE);
    expect(shot.soft.bottom).toBeCloseTo(0, 6);
    expect(cameraAt(plan, 0).soft).toEqual({top: 0, bottom: 0});
  });

  it('keeps the corner under the player\'s button column while the header is up', () => {
    const column = {until: 90, ...CAST_COLUMN};
    const {plan} = planOf(visualOf([zoom(20, ['files'])]), {...cameraBounds(300, 0), column});
    expect(CAST_COLUMN.x).toBe(CAST_SAFE_RIGHT);
    const up = cameraAt(plan, 60).clip!;
    expect(up).toContainEqual([CAST_COLUMN.x, CAST_COLUMN.y]);
    expect(up.filter(([x, y]) => x > CAST_COLUMN.x && y > CAST_COLUMN.y)).toEqual([]);
    expect(cameraAt(plan, 90).clip).toHaveLength(4);
  });

  it('shakes for 8 frames, 7 px at first and dying away, as a box fails, a stamp comes down or a message lands', () => {
    const steps: ResolvedDiagramStep[] = [
      {do: 'fail', ids: ['db'], frame: 30, shake: true},
      {do: 'stamp', id: 'files', stamp: 'fail', frame: 60, shake: true},
      {do: 'send', path: ['you', 'chat', 'server', 'db'], frame: 90, shake: true},
    ];
    const visual = visualOf(steps);
    const {plan} = planOf(visual, cameraBounds(300, 0));
    const landing = sendLandings(visual, {tempo: theme.tempo})[2]!;
    expect(landing).toBeGreaterThan(90);
    expect(plan.jolts).toEqual([30, 60, landing]);
    // A message stops at a box that is down on its way, and shakes the picture as it gets there.
    const broken = sendLandings(visualOf([{do: 'fail', ids: ['server'], frame: 5}, steps[2]!]), {tempo: theme.tempo})[1]!;
    expect(broken).toBeLessThan(landing);
    for (const at of plan.jolts) {
      expect(cameraAt(plan, at - 1)).toMatchObject({x: 0, y: 0});
      expect(Math.abs(cameraAt(plan, at).x)).toBe(SHAKE.reach);
      expect(Math.abs(cameraAt(plan, at + SHAKE.frames - 1).x)).toBeLessThan(1);
      expect(cameraAt(plan, at + SHAKE.frames)).toMatchObject({x: 0, y: 0});
      // The cast does not feel it.
      expect(cameraAt(plan, at, true)).toMatchObject({x: 0, y: 0});
    }
    // A send without one lands without a jolt.
    expect(cameraPlan(visualOf([{do: 'send', path: ['you', 'chat'], frame: 10}]), layoutDiagram(visual, STAGE), STAGE, cameraBounds(300, 0))).toBeNull();
  });
});

const mcp = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
/** Video 1 with a zoom on the database half way through its second scene, and a shake as its database fails. */
const zoomed = (): StoryboardV2 => {
  const board = mcp();
  const scene = board.scenes[1]!;
  if (scene.visual.type !== 'diagram') throw new Error('the second scene is a diagram');
  scene.visual.steps = [...(scene.visual.steps ?? []), {at: '@50%', do: 'zoom', ids: ['db']}];
  return storyboardV2Schema.parse(board);
};
const drawn = (board: StoryboardV2): RenderProps => resolveStoryboard(board, estimateTiming(board, 'en', 0.99), {brand: brandFor(loadConfig(), 'en'), episode: 1});
const markupAt = (props: RenderProps, frame: number): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(Short, props));
};
const cueOf = (props: RenderProps): number => {
  const scene = props.scenes[1]!;
  if (scene.visual.type !== 'diagram') throw new Error('a diagram');
  return scene.from + scene.visual.steps.find((step) => step.do === 'zoom')!.frame;
};

describe('a zoomed scene, drawn', () => {
  it('moves and clips the picture alone: the strip notes are drawn over it, and a scene without a camera as before', () => {
    const props = drawn(zoomed());
    const cue = cueOf(props);
    const at = markupAt(props, cue + 20);
    expect(at).toMatch(/data-camera="1\.[2-9]\d*" style="[^"]*clip-path:polygon\(/);
    expect(at).toMatch(/transform:translate\([^)]*\) scale\(1\.[2-9]/);
    // The note of the scene ("Where is order 42?") is written under the stage, outside the camera.
    const camera = at.indexOf('data-camera=');
    expect(at.indexOf('Where is order 42?', camera)).toBeGreaterThan(camera);
    expect(markupAt(drawn(mcp()), cue + 20)).not.toContain('data-camera');
    expect(validateStoryboard(zoomed(), {format: 'short3'}).ok).toBe(true);
  });

  it('refuses a zoom on something the scene does not have', () => {
    const board = zoomed();
    const steps = (board.scenes[1]!.visual as {steps: Array<{do: string; ids?: string[]}>}).steps;
    steps[steps.length - 1]!.ids = ['nothing'];
    expect(validateStoryboard(board, {format: 'short3'}).issues.filter((issue) => issue.level === 'error').map((issue) => issue.message)).toEqual([expect.stringContaining('"nothing"')]);
  });

  it('is what the cast looks at: the things a step names where the camera draws them', () => {
    const props = drawn(zoomed());
    const plan = planBoard(props, {stage: STAGE, lane: CAST_LANE, tempo: theme.tempo});
    const plain = planBoard(drawn(mcp()), {stage: STAGE, lane: CAST_LANE, tempo: theme.tempo});
    const cue = cueOf(props);
    const db = (list: typeof plan) => list.scenes[1]!.targets.find((target) => target.id === 'box:db')!.box;
    // What the scene lays out stays as the layout places it; what is seen at a frame is where the camera draws it.
    expect(db(plan)).toEqual(db(plain));
    const seen = boardAt(plan, cue + 20, props, theme.tempo).shown.find((target) => target.id === 'box:db')!;
    expect(seen.box.w).toBeGreaterThan(db(plan).w * 1.2);
    expect(seen.box.cx - seen.box.w / 2).toBeGreaterThanOrEqual(STAGE.x);
    expect(seen.box.cx + seen.box.w / 2).toBeLessThanOrEqual(STAGE.x + STAGE.width);
    const pulse = (list: typeof plan) => list.beats.find((beat) => beat.scene === 1 && beat.does === 'pulse' && beat.frame > cue && beat.targets.some((target) => target.id === 'box:db'))!;
    expect(pulse(plan).targets.find((target) => target.id === 'box:db')!.box.w).toBeGreaterThan(db(plain).w * 1.2);
    // Every beat of the zoomed scene names things on the stage or in the strip under it.
    for (const beat of plan.beats.filter((each) => each.scene === 1)) for (const target of beat.targets) expect(target.box.cy).toBeGreaterThanOrEqual(STAGE.y - 40);
    expect(shortSchedule(props, STAGE).ceilings?.[1]).toBeUndefined();
  });
});
