/**
 * A stamp: a mark that stays by a box of a 3-minute Short's diagram, where a message's tick or cross lands (`{"do":
 * "stamp", "id", "stamp": "ok" | "fail" | "locked" | "unlocked" | "none"}`).
 *
 *  - It comes in, holds until a `clear`, another stamp on its box or "none", and goes.
 *  - An open padlock always springs open: stamped alone it comes in closed and opens; over a closed one that stands
 *    there it opens at once (the critic's B2).
 *  - A message's own tick or cross shows over it only while it is the stronger.
 *  - It is drawn inside the box the layout gives a mark, a padlock in the green of what is safe (B3).
 *  - It is a step of version 2 only, it names its box, it is state at the start of a carried scene, it counts among
 *    the small things a picture holds at once, and a message label passing over it is warned of (B4).
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {namedBy} from '../../src/core/build';
import type {ResolvedDiagram} from '../../src/core/resolve';
import {diagramStepSchema, diagramStepV2Schema, storyboardV2Schema, type DiagramVisualV2, type StoryboardV2} from '../../src/core/storyboard';
import {inspectStoryboard} from '../../src/pipeline/inspect';
import {ClassicMark} from '../../src/video/design/classic/Writing';
import {PADLOCK, SketchMark, shacklePoints} from '../../src/video/design/sketch/Writing';
import {MARK, markShown, markSize} from '../../src/video/kit/card';
import {lintStoryboard} from '../../src/video/lint';
import {CARRY_PRE_ROLL, changesAtStart, preRoll} from '../../src/video/scenes/carry';
import {STAMP, computeDiagramState, type MarkType} from '../../src/video/scenes/diagram/state';
import {BOARD_TEMPO} from '../../src/video/templates/tempo';
import {STAGE, applyTemplate, theme, tempoOf} from '../../src/video/theme';
import {TEMPLATES} from '../../src/video/templates';
import {inkedIn} from './inked';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

beforeAll(() => applyTemplate('sketch', 'short3'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

/** A board of a phone and a tower, stamped and sent between as the test asks. */
const board = (steps: ResolvedDiagram['steps']): ResolvedDiagram => ({
  type: 'diagram',
  rows: [['phone'], ['tower']],
  nodes: [
    {id: 'phone', kind: 'mobile', label: 'Phone'},
    {id: 'tower', kind: 'tower', label: 'Cell Tower'},
  ],
  edges: [{from: 'phone', to: 'tower', medium: 'radio'}],
  steps,
  build: true,
});
const markAt = (visual: ResolvedDiagram, frame: number, id = 'phone') => computeDiagramState(visual, frame, {sceneFrames: 900, tempo: BOARD_TEMPO}).nodes.find((node) => node.id === id)!.mark;

describe('a stamp, as the board holds it', () => {
  it('comes in, holds until a clear, another stamp on its box or "none", and fades out over STAMP.leave frames', () => {
    const visual = board([
      {frame: 10, do: 'stamp', id: 'phone', stamp: 'ok'},
      {frame: 200, do: 'stamp', id: 'phone', stamp: 'fail'},
      {frame: 400, do: 'stamp', id: 'phone', stamp: 'none'},
      {frame: 500, do: 'stamp', id: 'phone', stamp: 'locked'},
      {frame: 700, do: 'clear'},
    ]);
    expect(markAt(visual, 9)).toBeNull();
    expect(markAt(visual, 10)).toBeNull();
    expect(markAt(visual, 10 + STAMP.enter / 2)).toMatchObject({type: 'ok', held: true});
    expect(markAt(visual, 10 + STAMP.enter)).toEqual({type: 'ok', strength: 1, held: true});
    for (const frame of [30, 100, 199]) expect(markAt(visual, frame)).toEqual({type: 'ok', strength: 1, held: true});
    // Another stamp takes its place.
    expect(markAt(visual, 200 + STAMP.enter)).toEqual({type: 'fail', strength: 1, held: true});
    // "none" takes it off: it fades, and then there is none.
    const going = [400, 402, 404, 406].map((frame) => markAt(visual, frame)!.strength);
    expect(going[0]).toBe(1);
    for (let k = 1; k < going.length; k++) expect(going[k]!).toBeLessThan(going[k - 1]!);
    expect(markAt(visual, 400 + STAMP.leave)).toBeNull();
    // A clear ends it as it ends a highlight.
    expect(markAt(visual, 699)).toEqual({type: 'locked', strength: 1, held: true});
    expect(markAt(visual, 700 + STAMP.leave)).toBeNull();
  });

  it('always springs an open padlock open: alone it comes in closed and opens; over a closed one standing there, at once', () => {
    const alone = board([{frame: 20, do: 'stamp', id: 'phone', stamp: 'unlocked'}]);
    const opens = STAMP.shut + Math.ceil(STAMP.enter / 2);
    // In closed: whole before it opens.
    expect(markShown(markAt(alone, 20 + opens)!.strength)).toBe(1);
    for (let frame = 20; frame <= 20 + opens; frame++) expect(markAt(alone, frame)?.open ?? 0, `${frame}`).toBe(0);
    // Then open, over STAMP.opens frames, and open it stays.
    expect(markAt(alone, 20 + opens + 2)!.open).toBeGreaterThan(0);
    expect(markAt(alone, 20 + opens + STAMP.opens)!.open).toBe(1);
    expect(markAt(alone, 300)).toEqual({type: 'unlocked', strength: 1, held: true, open: 1});

    // Over a closed padlock it is the same padlock, opening from the frame it is stamped.
    const over = board([
      {frame: 20, do: 'stamp', id: 'phone', stamp: 'locked'},
      {frame: 100, do: 'stamp', id: 'phone', stamp: 'unlocked'},
    ]);
    expect(markAt(over, 99)).toEqual({type: 'locked', strength: 1, held: true});
    expect(markAt(over, 100)).toEqual({type: 'unlocked', strength: 1, held: true, open: 0});
    expect(markAt(over, 100 + STAMP.opens / 2)!.open).toBeGreaterThan(0.5);
    expect(markAt(over, 100 + STAMP.opens)!.open).toBe(1);
  });

  it("lets a message's own tick or cross show over it only while that is the stronger: while the stamp comes in, not once it is whole", () => {
    const sent = board([{frame: 60, do: 'send', path: ['phone', 'tower'], color: 'green', outcome: 'ok'}]);
    const ticks = Array.from({length: 240}, (_, frame) => ({frame, mark: markAt(sent, frame, 'tower')})).filter(({mark}) => mark !== null);
    expect(ticks.length).toBeGreaterThan(10);
    const peak = ticks.reduce((a, b) => (b.mark!.strength > a.mark!.strength ? b : a));
    const stamped = board([...sent.steps, {frame: peak.frame - 1, do: 'stamp', id: 'tower', stamp: 'locked'}]);
    expect(markAt(stamped, peak.frame, 'tower')).toEqual(peak.mark);
    expect(markAt(stamped, peak.frame - 1 + STAMP.enter, 'tower')).toEqual({type: 'locked', strength: 1, held: true});
    expect(markAt(stamped, 239, 'tower')).toEqual({type: 'locked', strength: 1, held: true});
  });

  it('is state at the start of a carried scene: restated at "@start", it stands there whole on the first frame', () => {
    // What the scene before left standing: both boxes and the link between them.
    const visual = {
      ...board([
        {frame: 0, do: 'stamp', id: 'phone', stamp: 'locked'},
        {frame: 0, do: 'stamp', id: 'tower', stamp: 'unlocked'},
        {frame: 40, do: 'send', path: ['phone', 'tower'], color: 'amber', lock: true},
      ]),
      kept: ['phone', 'tower', 'phone>tower'],
    };
    const rolled = preRoll(visual, CARRY_PRE_ROLL);
    expect(rolled.steps.map((step) => step.frame)).toEqual([0, 0, 40 + CARRY_PRE_ROLL]);
    const first = computeDiagramState(rolled, CARRY_PRE_ROLL, {sceneFrames: 900, tempo: BOARD_TEMPO}).nodes;
    expect(first.find((node) => node.id === 'phone')!.mark).toEqual({type: 'locked', strength: 1, held: true});
    expect(first.find((node) => node.id === 'tower')!.mark).toEqual({type: 'unlocked', strength: 1, held: true, open: 1});
    // And a scene that ends with a stamp, followed by one that restates it, starts with nothing new; one that does not, does.
    const ending = board([{frame: 30, do: 'stamp', id: 'phone', stamp: 'locked'}]);
    const next = (steps: ResolvedDiagram['steps']): ResolvedDiagram => ({...board(steps), kept: ['phone']});
    expect(changesAtStart(ending, next([{frame: 0, do: 'stamp', id: 'phone', stamp: 'locked'}]), STAGE)).toBe(false);
    expect(changesAtStart(ending, next([{frame: 0, do: 'pulse', ids: ['phone']}]), STAGE)).toBe(true);
  });
});

describe('a stamp, drawn', () => {
  const TYPES: MarkType[] = ['ok', 'fail', 'locked', 'unlocked'];
  const drawn = (design: typeof SketchMark, type: MarkType, strength: number, open?: number): string => {
    const size = markSize(strength);
    const box = {cx: 100, cy: 100, w: size, h: size};
    return renderToStaticMarkup(React.createElement('div', {}, React.createElement(design, {type, strength, box, seed: 5, ...(open !== undefined ? {open} : {})})));
  };

  it('keeps every stroke inside the box the layout gives a mark, at every strength and every opening', () => {
    for (const type of TYPES) {
      for (const strength of [0.1, 0.3, 0.6, 1]) {
        for (const open of type === 'unlocked' ? [0, 0.5, 1] : [undefined]) {
          clock.frame = 37;
          const html = drawn(SketchMark, type, strength, open);
          const side = 2 * (markSize(strength) / 2);
          for (const shape of inkedIn(html)) {
            for (const p of shape.points) {
              const what = `${type} at ${strength}${open !== undefined ? `, open ${open}` : ''}: ${shape.what}`;
              expect(Math.min(p.x, side - p.x, p.y, side - p.y) - shape.half, what).toBeGreaterThanOrEqual(-0.3);
            }
          }
        }
      }
    }
    // The shackle of an open padlock is lifted and swung about its right foot, which stays where it was.
    const [closed, open] = [shacklePoints(0), shacklePoints(1)];
    expect(open.at(-1)!.x).toBeCloseTo(closed.at(-1)!.x, 9);
    expect(open.at(-1)!.y).toBeCloseTo(closed.at(-1)!.y - PADLOCK.lift, 9);
    // Its left leg comes up out of the body, higher than the lift alone takes it, and its arch leans over to the right.
    expect(open[0]!.y).toBeLessThan(closed[0]!.y - PADLOCK.lift - 0.1);
    const top = (points: readonly {x: number; y: number}[]) => points.reduce((a, b) => (b.y < a.y ? b : a));
    expect(top(open).x).toBeGreaterThan(top(closed).x + 0.1);
  });

  it('draws a padlock in the green of what is safe, never in the red of failure', () => {
    clock.frame = 12;
    for (const type of ['locked', 'unlocked'] as const) {
      const html = drawn(SketchMark, type, 1, 1);
      expect(html, type).toContain(theme.ok);
      expect(html, type).not.toContain(theme.fail);
    }
    expect(drawn(SketchMark, 'fail', 1)).toContain(theme.fail);
    expect(drawn(SketchMark, 'ok', 1)).toContain(theme.ok);
    // The classic design draws them plainly, in the same colours.
    applyTemplate('blueprint');
    try {
      for (const type of TYPES) {
        const html = drawn(ClassicMark, type, 1, 0.5);
        expect(html, type).toContain(type === 'fail' ? 'svg' : 'svg');
      }
      expect(drawn(ClassicMark, 'locked', 1)).not.toContain(theme.fail);
    } finally {
      applyTemplate('sketch', 'short3');
    }
  });

  it('is drawn the same at a frame whatever was drawn before it', () => {
    clock.frame = 40;
    const once = TYPES.map((type) => drawn(SketchMark, type, 1, 0.5));
    for (const frame of [3, 77, 1001]) {
      clock.frame = frame;
      for (const type of TYPES) drawn(SketchMark, type, 0.4, 0.2);
    }
    clock.frame = 40;
    expect(TYPES.map((type) => drawn(SketchMark, type, 1, 0.5))).toEqual(once);
    expect(MARK.size).toBe(60);
  });
});

describe('a stamp in a storyboard', () => {
  const FIXTURE = 'tests/fixtures/shorts3/hardware.json';
  const fixture = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));
  const diagramOf = (story: StoryboardV2, id: string): DiagramVisualV2 => story.scenes.find((scene) => scene.id === id)!.visual as DiagramVisualV2;
  const tempo = tempoOf(TEMPLATES.sketch, 'short3');

  it('is a step of version 2 only, which names its box and is held to a box of its scene', () => {
    const step = {at: '@start', do: 'stamp', id: 'phone', stamp: 'locked'};
    expect(diagramStepV2Schema.safeParse(step).success).toBe(true);
    for (const stamp of ['ok', 'fail', 'locked', 'unlocked', 'none']) expect(diagramStepV2Schema.safeParse({...step, stamp}).success, stamp).toBe(true);
    expect(diagramStepV2Schema.safeParse({...step, stamp: 'maybe'}).success).toBe(false);
    expect(diagramStepV2Schema.safeParse({at: '@start', do: 'mark', id: 'phone', mark: 'locked'}).success).toBe(false);
    expect(diagramStepSchema.safeParse(step).success).toBe(false);
    expect(namedBy({do: 'stamp', id: 'phone'})).toEqual(['phone']);
    const story = fixture();
    diagramOf(story, 'lock').steps!.push({at: 'key', do: 'stamp', id: 'nobody', stamp: 'ok'});
    expect(inspectStoryboard(story, ['en'], {format: 'short3', voiced: () => false}).issues.filter((issue) => issue.level === 'error').map((issue) => issue.path)).toEqual(['scenes[3].visual.steps[10]']);
  });

  it('counts among the small things a picture holds at once', () => {
    const story = fixture();
    // The scene of the lock ends on four: the padlock by the phone, the cross by the stranger and a badge on each.
    expect(lintStoryboard(story, {tempo}).filter((issue) => issue.path === 'scenes[3].visual.steps')).toEqual([]);
    // One more stamp is one too many.
    diagramOf(story, 'lock').steps!.push({at: 'key', do: 'stamp', id: 'tower', stamp: 'ok'});
    expect(lintStoryboard(story, {tempo}).filter((issue) => issue.path === 'scenes[3].visual.steps').map((issue) => issue.message)).toEqual([
      'this scene shows 5 badge, stamp, stored row, label or notes at once, and a picture reads best with at most 4. Take some off before more are added (a badge with empty text removes it), or leave the labels off arrows the narration already names.',
    ]);
  });

  it('is warned of when a message label passes over it, with what to do about a stamp, on both stages', () => {
    // The critic's certain hit, from the plan of video 2: the retry rides over the cross held by the clock.
    const story = fixture();
    const scene = story.scenes.find((each) => each.id === 'lock')!;
    scene.visual = {
      type: 'diagram',
      rows: [['phone', 'dc', 'watch'], ['net'], ['mcp', 'db']],
      nodes: [
        {id: 'phone', kind: 'mobile', label: 'Phone'},
        {id: 'dc', kind: 'datacenter', label: 'Data Center'},
        {id: 'watch', kind: 'stopwatch', label: 'Clock', sub: '0.00 s'},
        {id: 'net', kind: 'cloud', label: 'Internet'},
        {id: 'mcp', kind: 'mcp', label: 'MCP Server'},
        {id: 'db', kind: 'database', label: 'Orders DB'},
      ],
      edges: [
        {from: 'phone', to: 'dc', both: true},
        {from: 'dc', to: 'net', medium: 'fiber'},
        {from: 'net', to: 'mcp', medium: 'fiber'},
        {from: 'mcp', to: 'db', both: true},
      ],
      steps: [
        {at: '@start', do: 'show', ids: ['dc', 'watch', 'net', 'mcp', 'db', 'dc>net', 'net>mcp', 'mcp>db']},
        {at: 'but', do: 'stamp', id: 'watch', stamp: 'fail'},
        {at: 'so', do: 'send', path: ['dc', 'net', 'mcp'], label: 'find_order 42', color: 'amber'},
      ],
    };
    const said = 'the message label "find_order 42" is drawn over the cross stamped by "watch" on its way from "dc" to "net". Send the message without a label, or stamp after it has passed.';
    for (const stage of [STAGE, {...STAGE, height: 656}]) {
      expect(lintStoryboard(story, {stage, tempo}).filter((issue) => issue.path === 'scenes[3].visual.steps[2]').map((issue) => issue.message), `${stage.height}`).toEqual([said]);
    }
    // Without its label, the retry passes it by.
    (scene.visual as DiagramVisualV2).steps![2] = {at: 'so', do: 'send', path: ['dc', 'net', 'mcp'], color: 'amber'};
    expect(lintStoryboard(story, {tempo}).filter((issue) => issue.path === 'scenes[3].visual.steps[2]')).toEqual([]);
  });
});
