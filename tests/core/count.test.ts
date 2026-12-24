/**
 * A count of a 3-minute Short's diagram that reads seconds: written with its `decimals`, on its box's badge corner or
 * (`"where": "sub"`) as its second line, where it is a reading that also turns a stopwatch's hand once round every
 * `turn`. What the resolver hands the renderer, what the board shows at each frame, what the layout and the checks
 * measure, and what validate holds the fields to. Tried on tests/fixtures/shorts3/hardware.json, whose stopwatch reads
 * 0.00 s to 2.00 s across its scenes.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {countFigure, resolveStoryboard, type Counting, type ResolvedDiagram, type ResolvedReading} from '../../src/core/resolve';
import {storyboardV2Schema, type DiagramVisualV2, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard, type Issue} from '../../src/core/validate';
import {inspectStoryboard} from '../../src/pipeline/inspect';
import {cssEase} from '../../src/video/kit/anim';
import {nodeTexts} from '../../src/video/scenes/diagram/layout';
import {CROWN_PRESS, READING_SETTLE, computeDiagramState, countText, countValue} from '../../src/video/scenes/diagram/state';
import {BOARD_TEMPO} from '../../src/video/templates/tempo';

const FIXTURE = 'tests/fixtures/shorts3/hardware.json';
const read = (): unknown => JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const fixture = (): StoryboardV2 => storyboardV2Schema.parse(read());
const changed = (change: (board: StoryboardV2) => void): StoryboardV2 => {
  const board = fixture();
  change(board);
  return board;
};
const diagramOf = (board: StoryboardV2, id: string): DiagramVisualV2 => board.scenes.find((scene) => scene.id === id)!.visual as DiagramVisualV2;
/** The errors the channel's checks find in a storyboard: the validator's, with the channel's voices and series, then the layout's. */
const errorsOf = (board: unknown): Issue[] => inspectStoryboard(board, ['en'], {format: 'short3', voiced: () => false}).issues.filter((issue) => issue.level === 'error');

/** A board of one stopwatch that reads on its second line. */
const watch = (steps: ResolvedDiagram['steps'], sub = '0.00 s'): ResolvedDiagram => ({
  type: 'diagram',
  rows: [['watch']],
  nodes: [{id: 'watch', kind: 'stopwatch', label: 'Clock', sub}],
  edges: [],
  steps,
  build: true,
});
const reading = (frame: number, from: number, to: number, more: Partial<ResolvedReading> = {}): ResolvedReading => ({
  do: 'count',
  id: 'watch',
  frame,
  count: {from, to, unit: ' s', decimals: 2, turn: 2},
  ...more,
});
const at = (visual: ResolvedDiagram, frame: number) => computeDiagramState(visual, frame, {sceneFrames: 600, tempo: BOARD_TEMPO}).nodes[0]!;

describe('the figures of a count', () => {
  it('are whole unless the count gives decimals, and then always that many, with the unit straight after', () => {
    const whole: Counting = {from: 0, to: 2000, unit: 'ms'};
    expect(countFigure(1234.4, whole)).toBe('1234ms');
    expect(countFigure(1234.5, whole)).toBe('1235ms');
    const seconds: Counting = {from: 0, to: 2, unit: ' s', decimals: 2};
    expect(countFigure(2, seconds)).toBe('2.00 s');
    expect(countFigure(0.03, seconds)).toBe('0.03 s');
    expect(countFigure(0.8849, seconds)).toBe('0.88 s');
    expect(countFigure(1.5, {...seconds, decimals: 1})).toBe('1.5 s');
    expect(countFigure(0.0304, {...seconds, decimals: 3})).toBe('0.030 s');
    expect(countFigure(7, {...seconds, decimals: 0})).toBe('7 s');
  });

  it('keep one width at every frame of the count, padded to what it ends on, so that set in mono they stand still', () => {
    for (const count of [
      {from: 0.03, to: 0.88, unit: ' s', decimals: 2},
      {from: 0, to: 12.5, unit: ' s', decimals: 1},
      {from: 0, to: 1.972, unit: 's', decimals: 3},
      {from: 100, to: 10000, unit: '/s'},
    ] satisfies Counting[]) {
      const final = countFigure(count.to, count);
      const seen = new Set<string>();
      for (let elapsed = -5; elapsed <= 80; elapsed++) {
        const text = countText(count, elapsed, 66);
        expect(text, JSON.stringify(count)).toHaveLength(final.length);
        seen.add(text);
      }
      expect(countText(count, 66, 66)).toBe(final);
      expect(countText(count, 0, 66).trim()).toBe(countFigure(count.from, count));
      expect(seen.size).toBeGreaterThan(5);
    }
    // Along the curve browsers call "ease": quickly at first, slowing into the last figures.
    const count: Counting = {from: 0.03, to: 0.88, unit: ' s', decimals: 2};
    expect(countValue(count, 33, 66)).toBeCloseTo(0.03 + 0.85 * cssEase(0.5), 12);
  });
});

describe('a reading on the second line', () => {
  it('is resolved as a count with its reading, not as a badge; a count on the badge corner is resolved as before, with its decimals', () => {
    const board = changed((story) => {
      diagramOf(story, 'tower').steps!.push({at: 'each', do: 'count', id: 'tower', from: 0, to: 2.5, decimals: 1, unit: ' s', color: 'amber'});
    });
    const props = resolveStoryboard(board, estimateTiming(board, 'en'), {brand: DEFAULT_BRAND, episode: 1});
    const steps = (id: string): ResolvedDiagram['steps'] => (props.scenes.find((scene) => scene.id === id)!.visual as ResolvedDiagram).steps;
    expect(steps('radio').find((step) => step.do === 'count')).toMatchObject({do: 'count', id: 'watch', count: {from: 0, to: 0, unit: ' s', decimals: 2, turn: 2}});
    expect(steps('radio').some((step) => step.do === 'badge' && step.id === 'watch')).toBe(false);
    expect(steps('tower').find((step) => step.do === 'badge' && step.id === 'tower' && step.count)).toMatchObject({text: '2.5 s', count: {from: 0, to: 2.5, unit: ' s', decimals: 1}});
  });

  it('counts on the second line, with no badge and no flash, and keeps the last reading until another count or a set of the second line', () => {
    const visual = watch([reading(30, 0.03, 0.88), {frame: 200, do: 'set', id: 'watch', sub: 'stopped'}, reading(260, 1.2, 1.2)]);
    expect(at(visual, 10).sub).toBe('0.00 s');
    expect(at(visual, 10).reading).toBeUndefined();
    expect(at(visual, 10).dial).toBeUndefined();
    // It counts from its first frame: a reading does not fade in.
    expect(at(visual, 30).sub).toBe('0.03 s');
    expect(at(visual, 30).reading).toBe(true);
    const mid = at(visual, 30 + 33);
    expect(mid.sub).toBe(countFigure(0.03 + 0.85 * cssEase(0.5), {unit: ' s', decimals: 2}));
    expect(at(visual, 30 + BOARD_TEMPO.count).sub).toBe('0.88 s');
    expect(at(visual, 199).sub).toBe('0.88 s');
    for (let frame = 30; frame < 200; frame++) {
      const node = at(visual, frame);
      expect(node.badge).toBeNull();
      expect(node.changed).toBe(0);
      expect(node.sub).toHaveLength('0.88 s'.length);
    }
    // A set of the second line writes over it; the next count writes it again, standing still at once.
    expect(at(visual, 230).sub).toBe('stopped');
    expect(at(visual, 230).reading).toBeUndefined();
    expect(at(visual, 260).sub).toBe('1.20 s');
    expect(at(visual, 260).reading).toBe(true);
  });

  it('stands at once when it starts where it ends: nothing counted, no slice on the dial, the crown not pressed', () => {
    const visual = watch([reading(0, 0.88, 0.88), reading(100, 0.88, 1.97, {color: 'violet'})]);
    for (const frame of [0, 1, 5, 50, 99]) {
      const node = at(visual, frame);
      expect(node.sub, `${frame}`).toBe('0.88 s');
      expect(node.dial, `${frame}`).toMatchObject({reading: 0.88, from: 0.88, run: 0, turn: 2, press: 0});
    }
    // A count that runs presses the crown for its first frames, runs its slice, and settles after it ends.
    expect(at(visual, 100).dial).toMatchObject({reading: 0.88, from: 0.88, run: 1, press: 1});
    expect(at(visual, 100 + CROWN_PRESS).dial!.press).toBe(0);
    expect(at(visual, 100 + BOARD_TEMPO.count).dial).toMatchObject({reading: 1.97, run: 1});
    expect(at(visual, 100 + BOARD_TEMPO.count + READING_SETTLE / 2).dial!.run).toBeCloseTo(0.5, 6);
    expect(at(visual, 100 + BOARD_TEMPO.count + READING_SETTLE).dial!.run).toBe(0);
    expect(at(visual, 120).dial!.color).not.toBe(at(visual, 50).dial!.color);
  });

  it('is measured by the layout from where it starts to where it ends, as it is drawn, so the box is sized for its every reading', () => {
    const visual = watch([reading(0, 0.03, 0.88), reading(100, 0.88, 12.5)]);
    const subs = nodeTexts(visual).map((text) => text.sub);
    expect(subs).toEqual(['0.00 s', '0.03 s', '0.88 s', ' 0.88 s', '12.50 s']);
  });

  it('is checked against its box: a reading too long for it is an error of the box, as a second line is', () => {
    const tooLong = changed((story) => {
      // Four boxes in a row leave a second line about 8 characters: the clock's last reading has 10.
      const cpu = diagramOf(story, 'cpu');
      cpu.rows = [['dc', 'watch', 'cpu', 'gpu']];
      cpu.steps!.push({at: 'how', do: 'count', id: 'watch', from: 0.03, to: 1234.567, decimals: 3, unit: ' s', where: 'sub', turn: 2});
    });
    const inspection = inspectStoryboard(tooLong, ['en'], {format: 'short3', voiced: () => false});
    expect(inspection.issues.filter((issue) => issue.level === 'error').map((issue) => issue.message)).toContainEqual(expect.stringMatching(/^the second line "1234\.567 s" of "Clock" is too long for its box: at most \d characters fit here\.$/));
    expect(inspection.ok).toBe(false);
  });
});

describe('validate, on the fields of a count', () => {
  it('takes the fixture, whose clock reads 0.00 s to 2.00 s with two decimals and a turn of 2 s', () => {
    expect(errorsOf(read())).toEqual([]);
  });

  it('holds "from" and "to" to the decimals the count is written with', () => {
    const errors = errorsOf(
      changed((story) => {
        const steps = diagramOf(story, 'radio').steps!;
        steps.push({at: 'fly', do: 'count', id: 'watch', from: 0.035, to: 0.04, decimals: 2, unit: ' s', where: 'sub', turn: 2});
        steps.push({at: 'wifi', do: 'count', id: 'stranger', to: 2.5});
      }),
    );
    expect(errors.map((issue) => `${issue.path}: ${issue.message}`)).toEqual([
      'scenes[1].visual.steps[12].from: 0.035 has more decimals than the count is written with (2): write it with at most 2, or give the count more "decimals".',
      'scenes[1].visual.steps[13].to: 2.5 has more decimals than the count is written with (0): give the count "decimals".',
    ]);
  });

  it('lets a reading stand still but not run down, and a count on the badge corner only run up', () => {
    const errors = (step: object): string[] =>
      errorsOf(
        changed((story) => {
          diagramOf(story, 'radio').steps!.push({at: 'fly', do: 'count', id: 'watch', ...step} as never);
        }),
      ).map((issue) => issue.message);
    expect(errors({from: 0.5, to: 0.5, decimals: 2, unit: ' s', where: 'sub', turn: 2})).toEqual([]);
    expect(errors({from: 0.5, to: 0.4, decimals: 2, unit: ' s', where: 'sub', turn: 2})).toEqual(['a count runs up: "to" (0.4) has to be at least "from" (0.5)']);
    expect(errors({from: 5, to: 5})).toEqual(['a count runs up: "to" (5) has to be more than "from" (5)']);
  });

  it('asks a reading for a box with a second line, and "turn" for a reading', () => {
    const errors = errorsOf(
      changed((story) => {
        const steps = diagramOf(story, 'radio').steps!;
        steps.push({at: 'fly', do: 'count', id: 'tower', from: 0, to: 1, where: 'sub'});
        steps.push({at: 'wifi', do: 'count', id: 'watch', to: 3, turn: 2});
      }),
    ).map((issue) => `${issue.path}: ${issue.message}`);
    expect(errors).toEqual([
      'scenes[1].visual.steps[12]: a reading replaces the second line of "tower", which has none: declare it with the reading it starts at (such as "sub": "0.00 s"), so that the box is measured with a second line in every scene that draws it.',
      'scenes[1].visual.steps[13].turn: "turn" says how far a reading turns the hand of a stopwatch, and a reading is written as the second line: add "where": "sub", or leave "turn" out.',
    ]);
  });

  it('holds every reading of one box to one turn, all through the video', () => {
    const errors = errorsOf(
      changed((story) => {
        diagramOf(story, 'light').steps!.push({at: 'blink', do: 'count', id: 'watch', from: 0.03, to: 0.05, decimals: 2, unit: ' s', where: 'sub', turn: 1});
      }),
    ).map((issue) => `${issue.path}: ${issue.message}`);
    expect(errors).toEqual([
      // (The thirteenth step, after the one the fixture gained on 21 December 2026, its fibers under the sea.)
      'scenes[4].visual.steps[13].turn: the readings of "watch" turn its hand once round every 2 (scenes[0].visual.steps[4]), and this one every 1: give every count on one box the same "turn", so that its dial means the same all through the video.',
    ]);
  });

  it('refuses the fields of a reading in a 59-second storyboard, which has no count at all', () => {
    const v1 = JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8'));
    v1.scenes[0].visual.steps = [...(v1.scenes[0].visual.steps ?? []), {at: '@start', do: 'count', id: v1.scenes[0].visual.nodes[0].id, to: 2, decimals: 2, where: 'sub'}];
    expect(validateStoryboard(v1).ok).toBe(false);
  });
});
