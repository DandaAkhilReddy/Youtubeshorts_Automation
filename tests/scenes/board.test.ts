/**
 * The plan of a Short's board for the cast (src/video/scenes/board.ts): on every committed 3-minute storyboard, laid
 * out on the stage the cast leaves, every thing the cast may look or point at lies on the stage or in the strip under
 * it and never in the cast's lane; every step that names something is a beat on its cue frame; a message's head
 * travels from its source to its destination; and the plan agrees with the board's schedule.
 */
import fs from 'node:fs';
import path from 'node:path';
import {beforeAll, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type RenderProps} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import type {Box} from '../../src/video/kit/geometry';
import {HEADER_BOTTOM} from '../../src/video/lint';
import {boardAt, planBoard, type BoardPlan} from '../../src/video/scenes/board';
import {playScene} from '../../src/video/scenes/play';
import {shortSchedule} from '../../src/video/scenes/schedule';
import {CAST_LANE, STAGE_WITH_CAST, STRIP_REACH, applyTemplate, calloutCentre, theme} from '../../src/video/theme';

const TOPICS = fs.readdirSync('content/shorts3').map((name) => path.basename(name, '.json'));
const boards: Array<{topic: string; props: RenderProps; plan: BoardPlan}> = [];

beforeAll(() => {
  applyTemplate('sketch', 'short3');
  for (const topic of TOPICS) {
    const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync(`content/shorts3/${topic}.json`, 'utf8')));
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: 'placeholder'}}, episode: 1});
    boards.push({topic, props, plan: planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo})});
  }
});

const stripBottom = calloutCentre(STAGE_WITH_CAST).y + STRIP_REACH;
/**
 * How high a target may reach: the room between the header and the stage, and for a note by a box the line the lint
 * holds such a note to, 3 px higher (`HEADER_BOTTOM`). A speech bubble over a box of the top row is placed on that
 * line exactly (`bubbleBox`), so the lint's own number is the one to hold it to here.
 */
const topFor = (target: {kind?: string}): number => (target.kind === 'note' ? HEADER_BOTTOM : STAGE_WITH_CAST.y - 40);
/** On the stage or in the strip, a few px of slack for what the lint lets reach past the stage's edge. */
const onBoard = (box: Box, top = STAGE_WITH_CAST.y - 40): boolean => box.cy - box.h / 2 >= top && box.cy + box.h / 2 <= stripBottom && box.cx - box.w / 2 >= STAGE_WITH_CAST.x - 24 && box.cx + box.w / 2 <= STAGE_WITH_CAST.x + STAGE_WITH_CAST.width + 24;

describe('planBoard', () => {
  it('finds every target on the stage or in the strip, never in the lane', () => {
    for (const {topic, plan} of boards) {
      const targets: Array<{id: string; kind?: string; box: Box}> = [...plan.scenes.flatMap((scene) => scene.targets), ...plan.beats.flatMap((beat) => beat.targets), ...plan.stripUses.map((use) => ({id: use.what, box: use.box}))];
      expect(targets.length, topic).toBeGreaterThan(100);
      for (const target of targets) {
        expect(onBoard(target.box, topFor(target)), `${topic}: ${target.id} at ${JSON.stringify(target.box)}`).toBe(true);
        expect(target.box.cy + target.box.h / 2, `${topic}: ${target.id}`).toBeLessThan(CAST_LANE.y);
      }
    }
  });

  it('makes a beat of every step that names something, on its cue frame', () => {
    for (const {topic, props, plan} of boards) {
      props.scenes.forEach((scene, index) => {
        const planned = plan.scenes[index]!;
        // Played as the board plays it: a scene of style 2 that dissolves in over another picture is run from before its
        // first frame, like a carried one, and what it has standing by then is no beat.
        const play = playScene(scene.visual, scene.durationInFrames, {isFirst: index === 0, isLast: index === props.scenes.length - 1, carried: planned.carried, dissolveIn: planned.dissolveIn === true});
        if (play.visual.type === 'sequence') return;
        for (const step of play.visual.steps) {
          if (step.frame < play.early) continue;
          const frame = scene.from + step.frame - play.early;
          // A count, or a badge that counts up, is a count; a burst of messages (a send with a count) is a send.
          const does = step.do === 'count' || (step.do === 'badge' && step.count) ? 'count' : step.do;
          const beats = plan.beats.filter((beat) => beat.scene === index && beat.frame === frame && beat.does === does);
          expect(beats.length, `${topic} scene ${scene.id}: ${step.do} at ${frame}`).toBeGreaterThan(0);
        }
      });
    }
  });

  it("follows a message's head from its source to its destination", () => {
    let checked = 0;
    for (const {topic, plan} of boards) {
      for (const beat of plan.beats) {
        if (beat.does !== 'send' || !beat.head) continue;
        const [destination, source] = beat.targets;
        const first = Array.from({length: beat.until - beat.frame}, (_, k) => beat.head!(beat.frame + k)).find((point) => point !== null);
        const last = beat.head(beat.until - 1);
        if (!first || !last || !destination || !source || beat.targets.length < 3) continue;
        // It sets off at the edge of the box it leaves and stops short of the one it reaches.
        const near = (point: {x: number; y: number}, box: Box): number => Math.hypot(Math.max(0, Math.abs(point.x - box.cx) - box.w / 2), Math.max(0, Math.abs(point.y - box.cy) - box.h / 2));
        const path = beat.targets.filter((target) => target.kind === 'box');
        expect(Math.min(...path.map((box) => near(first, box.box))), `${topic}: send at ${beat.frame} starts by a box`).toBeLessThan(40);
        expect(near(last, destination.box), `${topic}: send at ${beat.frame} ends at ${destination.id}`).toBeLessThan(60);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('agrees with the board schedule about which scenes carry a picture on and when the strip is busy', () => {
    for (const {topic, props, plan} of boards) {
      const schedule = shortSchedule(props, STAGE_WITH_CAST);
      plan.scenes.forEach((scene, index) => {
        expect(scene.carried, `${topic} ${scene.id}`).toBe(schedule.runs[index]!.carried);
        expect(scene.continues, `${topic} ${scene.id}`).toBe(schedule.runs[index]!.continues);
        expect(scene.newPart, `${topic} ${scene.id}`).toBe(schedule.opens[index]);
      });
      expect(plan.subscribe.map(({from, durationInFrames, size}) => ({from, durationInFrames, size}))).toEqual(schedule.subscribe.map(({from, durationInFrames, size}) => ({from, durationInFrames, size})));
      // Beats are in the order they happen.
      for (let i = 1; i < plan.beats.length; i++) expect(plan.beats[i]!.frame).toBeGreaterThanOrEqual(plan.beats[i - 1]!.frame);
      expect(plan.words.length, topic).toBeGreaterThan(200);
    }
  });

  it('shows, at a frame, only what is on the stage or in the strip', () => {
    for (const {topic, props, plan} of boards) {
      for (let frame = 0; frame < plan.frames; frame += 9) {
        const view = boardAt(plan, frame, props, theme.tempo);
        for (const shown of view.shown) expect(onBoard(shown.box, topFor(shown)), `${topic} at ${frame}: ${shown.id}`).toBe(true);
      }
    }
  });
});

/**
 * Video 1 as it was handed over, kept as a fixture: its `answer` scene sends a message from the server to the database
 * on {finds}. The camera is tried on it, not on the storyboard in content/shorts3, which is rewritten as the series is.
 */
const HANDED_OVER = 'tests/fixtures/shorts3/handed-over/what-is-mcp.json';
type Written = {scenes: Array<{id: string; visual: {steps: unknown[]}}>};
/** The fixture as written, and the place of its `answer` scene. */
const handedOver = (): {written: Written; answer: number} => {
  const written = JSON.parse(fs.readFileSync(HANDED_OVER, 'utf8')) as Written;
  return {written, answer: written.scenes.findIndex((scene) => scene.id === 'answer')};
};
/** The board's plan of the fixture, with steps put before and after the `answer` scene's own. */
const planWith = (before: unknown[] = [], after: unknown[] = []): BoardPlan => {
  const {written, answer} = handedOver();
  written.scenes[answer]!.visual.steps = [...before, ...written.scenes[answer]!.visual.steps, ...after];
  const storyboard = storyboardV2Schema.parse(written);
  const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: 'placeholder'}}, episode: 1});
  return planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
};

describe('planBoard with the camera pushed in (style 2)', () => {
  const {answer} = handedOver();
  // The first message of the scene, from the server to the database.
  const sent = (plan: BoardPlan) => plan.beats.find((beat) => beat.scene === answer && beat.does === 'send' && beat.head !== undefined)!;

  it("follows a message's head where the camera draws it", () => {
    expect(answer).toBeGreaterThan(0);
    const zoomed = planWith([{at: 'finds', do: 'zoom', ids: ['db']}]);
    const plain = planWith();
    // That message comes while the camera is on the database.
    const [beat, was] = [sent(zoomed), sent(plain)];
    expect(beat.frame).toBe(was.frame);
    const frames = Array.from({length: beat.until - beat.frame}, (_, k) => beat.frame + k);
    for (const frame of frames) {
      const point = beat.head!(frame);
      if (point) expect(onBoard({cx: point.x, cy: point.y, w: 0, h: 0}), `head at ${frame}`).toBe(true);
    }
    // It ends by the database where that is drawn, which is not where the layout has it.
    const destination = beat.targets[0]!;
    expect(destination.id).toBe('box:db');
    expect(destination.box.w).toBeGreaterThan(was.targets[0]!.box.w * 1.5);
    const last = beat.head!(beat.until - 1)!;
    const near = Math.hypot(Math.max(0, Math.abs(last.x - destination.box.cx) - destination.box.w / 2), Math.max(0, Math.abs(last.y - destination.box.cy) - destination.box.h / 2));
    expect(near).toBeLessThan(60 * 1.8);
    const moved = was.head!(was.until - 1)!;
    expect(Math.hypot(last.x - moved.x, last.y - moved.y)).toBeGreaterThan(20);
  });

  it('makes a beat of a zoom on its word, of what it frames where the camera draws it, and of a zoom back out, which names nothing', () => {
    const plain = planWith();
    const laidOut = (id: string): Box => plain.scenes[answer]!.targets.find((target) => target.id === id)!.box;
    const zoomed = planWith([{at: 'finds', do: 'zoom', ids: ['db']}], [{at: 'result', do: 'zoom', ids: []}]);
    const zooms = zoomed.beats.filter((beat) => beat.scene === answer && beat.does === 'zoom');
    expect(zooms).toHaveLength(2);
    const [into, out] = zooms as [(typeof zooms)[number], (typeof zooms)[number]];
    // On its word: the frame of the message cued on the same word.
    expect(into.frame).toBe(sent(zoomed).frame);
    expect(into.targets.map((target) => target.id)).toEqual(['box:db']);
    expect(into.namesBox).toBe(true);
    // Where the settled framing draws the database: larger than it is laid out, and on the stage.
    expect(into.targets[0]!.box.w).toBeGreaterThan(laidOut('box:db').w * 1.5);
    expect(onBoard(into.targets[0]!.box)).toBe(true);
    // Back at the whole picture there is nothing to look at.
    expect(out.frame).toBeGreaterThan(into.frame);
    expect(out.targets).toEqual([]);
    expect(out.namesBox).toBeUndefined();
    // A zoom on an arrow frames both its boxes, as the camera reads it.
    const along = planWith([{at: 'finds', do: 'zoom', ids: ['srv>db']}]).beats.find((beat) => beat.scene === answer && beat.does === 'zoom')!;
    expect(along.targets.map((target) => target.id)).toEqual(['box:srv', 'box:db']);
    // And nothing else of the plan moves for it: the beats of the other steps are where they were.
    const others = (plan: BoardPlan) => plan.beats.filter((beat) => beat.does !== 'zoom').map(({frame, scene, does}) => ({frame, scene, does}));
    expect(others(zoomed)).toEqual(others(plain));
  });
});

describe('planBoard with the subscribe tap on its word (style 2)', () => {
  it('presses each button, in the strip, on the card and in his lane, on the frame its window says', () => {
    const written = JSON.parse(fs.readFileSync('content/shorts3/what-is-mcp.json', 'utf8'));
    const storyboard = storyboardV2Schema.parse({...written, style: 2});
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: 'placeholder'}}, episode: 1});
    const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
    expect(plan.subscribe.map((window) => window.size)).toEqual(['small', 'full']);
    for (const window of plan.subscribe) {
      expect(window.tap, window.size).toBeGreaterThan(0);
      expect(window.press, window.size).toBe(window.from + window.tap!);
      expect(plan.beats.find((beat) => beat.does === 'subscribe' && beat.frame === window.press), window.size).toBeDefined();
    }
  });
});
