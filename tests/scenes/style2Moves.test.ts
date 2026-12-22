/**
 * Style 2, the second round: a message stopped halfway and crossed out, things that land and stay a moment, notes that
 * stay, boxes that go as one or come out of another, stamps on from the first frame, arrows that do not share one head,
 * a camera that fades what it would cut, holds into a dissolve and steps back for what arrives, a code band that waits
 * for its line, and a change of picture that waits for the prescription to go.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import type {CaseNote, ResolvedCode, ResolvedDiagram, ResolvedDiagramStep} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {validateStoryboard} from '../../src/core/validate';
import {casePlan, type CasePlan} from '../../src/video/chrome/caseNote';
import {subscribeBox} from '../../src/video/chrome/Subscribe';
import {computeCodeState} from '../../src/video/scenes/code/state';
import {cameraAlpha, cameraAt, cameraBounds, cameraPlan} from '../../src/video/scenes/diagram/camera';
import {DiagramScene} from '../../src/video/scenes/diagram/DiagramScene';
import {curveBetween, hopLengths, layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {DROP} from '../../src/video/scenes/diagram/moves';
import {BLOCKED_HOLD, CARGO_HOLD, CARGO_STAGGER, EMERGE_FRAMES, computeDiagramState} from '../../src/video/scenes/diagram/state';
import type {SceneRun} from '../../src/video/scenes/runs';
import {waitingForPrescriptions} from '../../src/video/scenes/schedule';
import {DISSOLVE_FRAMES, sceneFade} from '../../src/video/scenes/transition';
import {BOARD_TEMPO} from '../../src/video/templates/tempo';
import type {NodeCardProps} from '../../src/video/kit/NodeCard';
import {STAGE_WITH_CAST, applyTemplate} from '../../src/video/theme';

const STAGE = STAGE_WITH_CAST;

const clock = vi.hoisted(() => ({frame: 0}));
/** The props of every card drawn since it was last cleared. */
const cards = vi.hoisted(() => [] as unknown[]);
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));
vi.mock('../../src/video/kit/NodeCard', async (importOriginal) => {
  const kit = await importOriginal<typeof import('../../src/video/kit/NodeCard')>();
  const {createElement} = await import('react');
  const NodeCard = (props: NodeCardProps) => {
    cards.push({...props});
    return createElement(kit.NodeCard, props);
  };
  return {...kit, NodeCard};
});

const board = (steps: ResolvedDiagramStep[], overrides: Partial<ResolvedDiagram> = {}): ResolvedDiagram => ({
  type: 'diagram',
  style: 2,
  layout: 'rows',
  rows: [['chat'], ['db', 'log']],
  nodes: [
    {id: 'chat', kind: 'client', label: 'Chat App'},
    {id: 'db', kind: 'database', label: 'Orders DB'},
    {id: 'log', kind: 'database', label: 'Files'},
  ],
  edges: [
    {from: 'chat', to: 'db'},
    {from: 'chat', to: 'log'},
  ],
  steps,
  ...overrides,
});

const stateOf = (visual: ResolvedDiagram, frame: number) => {
  const layout = layoutDiagram(visual, STAGE);
  return computeDiagramState(visual, frame, {tempo: BOARD_TEMPO, hopLength: hopLengths(visual, layout)});
};

/** The frames, of the first `frames`, on which the step's messages are on the board. */
const framesWithPackets = (visual: ResolvedDiagram, frames = 200): number[] => Array.from({length: frames}, (_, f) => f).filter((f) => stateOf(visual, f).packets.length > 0);

describe('messages of style 2', () => {
  it('stops a blocked message halfway along its arrow, crosses it out there, and never lets it arrive', () => {
    const visual = board([{frame: 10, do: 'send', path: ['chat', 'db'], cargo: 'question', blocked: true}]);
    const on = framesWithPackets(visual);
    const furthest = Math.max(...on.flatMap((f) => stateOf(visual, f).packets.map((packet) => packet.t)));
    expect(furthest).toBeGreaterThan(0.4);
    expect(furthest).toBeLessThan(0.55);
    expect(on.some((f) => (stateOf(visual, f).crosses?.[0]?.strength ?? 0) === 1)).toBe(true);
    expect(on[on.length - 1]!).toBeLessThan(10 + 16 + BLOCKED_HOLD + 2);
    expect(stateOf(visual, on[on.length - 1]!).nodes.find((node) => node.id === 'db')!.mark).toBeFalsy();
  });

  it('holds a large thing at the box it reaches, but not where a tick answers it there', () => {
    const send = (extra: Partial<Extract<ResolvedDiagramStep, {do: 'send'}>>, style: 2 | undefined): number[] =>
      framesWithPackets(board([{frame: 10, do: 'send', path: ['chat', 'db'], cargo: 'slip', ...extra}], {style}));
    const plain = send({}, undefined);
    expect(send({}, 2)[send({}, 2).length - 1]).toBe(plain[plain.length - 1]! + CARGO_HOLD);
    expect(send({outcome: 'ok'}, 2)[send({outcome: 'ok'}, 2).length - 1]).toBe(plain[plain.length - 1]);
  });

  it('sets the things of a broadcast off one after the other', () => {
    const visual = board([{frame: 10, do: 'broadcast', from: 'chat', to: ['db', 'log'], cargo: 'envelope'}]);
    const first = (to: string) => Array.from({length: 60}, (_, f) => f).find((f) => stateOf(visual, f).packets.some((packet) => packet.to === to))!;
    expect(first('log') - first('db')).toBe(CARGO_STAGGER);
  });
});

describe('boxes and notes of style 2', () => {
  it('keeps a note that stays up until another one takes its place', () => {
    const visual = board([
      {frame: 0, do: 'note', text: 'Who fetches it?', stay: true},
      {frame: 500, do: 'note', text: 'The server does'},
    ]);
    const texts = (f: number) => stateOf(visual, f).notes.filter((note) => note.appear > 0.5).map((note) => note.text);
    expect(texts(480)).toEqual(['Who fetches it?']);
    expect(texts(530)).toEqual(['The server does']);
  });

  it('takes a hidden box off as one, its strokes and its badge with it', () => {
    const visual = board([
      {frame: 0, do: 'badge', id: 'db', text: '1?'},
      {frame: 40, do: 'hide', ids: ['db']},
    ]);
    const node = stateOf(visual, 43).nodes.find((each) => each.id === 'db')!;
    expect(node.going!.appear).toBe(1);
    expect(node.going!.fade).toBeGreaterThan(0);
    expect(node.going!.fade).toBeLessThan(1);
    expect(stateOf(visual, 80).nodes.find((each) => each.id === 'db')!.appear).toBe(0);
  });

  it('brings a box out of another one, which stays', () => {
    const visual = board([{frame: 20, do: 'show', ids: ['db'], from: 'chat'}], {
      nodes: board([]).nodes.map((node) => (node.id === 'db' ? {...node, hidden: true} : node)),
    });
    const half = stateOf(visual, 20 + Math.floor(EMERGE_FRAMES / 2)).nodes.find((node) => node.id === 'db')!;
    expect(half.emerge!.from).toBe('chat');
    expect(half.emerge!.t).toBeGreaterThan(0);
    expect(half.emerge!.t).toBeLessThan(1);
    expect(stateOf(visual, 20 + EMERGE_FRAMES + 2).nodes.find((node) => node.id === 'db')!.emerge).toBeUndefined();
  });

  it('has a stamp cued on the first frame up on the first frame, a padlock drawn large', () => {
    const visual = board([{frame: 0, do: 'stamp', id: 'db', stamp: 'locked'}]);
    const mark = stateOf(visual, 0).nodes.find((node) => node.id === 'db')!.mark!;
    expect(mark.strength).toBe(1);
    expect(mark.big).toBe(true);
    expect(stateOf({...visual, style: undefined}, 0).nodes.find((node) => node.id === 'db')!.mark?.strength ?? 0).toBeLessThan(1);
  });

  it('keeps apart the heads of the arrows that come into one side of a box', () => {
    const visual = board([], {
      rows: [['a', 'b'], ['srv']],
      nodes: [
        {id: 'a', kind: 'client', label: 'Chat App'},
        {id: 'b', kind: 'client', label: 'Code Helper'},
        {id: 'srv', kind: 'server', label: 'Server'},
      ],
      edges: [
        {from: 'a', to: 'srv'},
        {from: 'b', to: 'srv'},
      ],
    });
    const layout = layoutDiagram(visual, STAGE);
    expect(Math.abs(curveBetween(layout, 'a', 'srv')!.p1.x - curveBetween(layout, 'b', 'srv')!.p1.x)).toBeGreaterThan(20);
  });
});

describe('a drop under another box', () => {
  beforeAll(() => applyTemplate('sketch', 'short3'));
  afterAll(() => applyTemplate(DEFAULT_BRAND.template));

  /** Three boxes in a column, close enough that a full fall would run into the box above. */
  const column = (steps: ResolvedDiagramStep[], hidden: string[]): ResolvedDiagram =>
    board(steps, {
      rows: [['chat'], ['db'], ['log']],
      nodes: board([]).nodes.map((node) => (hidden.includes(node.id) ? {...node, hidden: true} : node)),
      edges: [],
    });
  /** The share of its fall the dropped box takes, at each frame of the fall that is drawn. */
  const shares = (visual: ResolvedDiagram): number[] =>
    Array.from({length: 10}, (_, f) => {
      clock.frame = 50 + f;
      cards.length = 0;
      renderToStaticMarkup(React.createElement(DiagramScene, {visual, stage: STAGE}));
      const fall = (cards as NodeCardProps[]).find((card) => card.id === 'log')!.drop!;
      return fall.lift / computeDiagramState(visual, clock.frame).nodes.find((node) => node.id === 'log')!.drop!.lift;
    });
  const drop: ResolvedDiagramStep = {frame: 60, do: 'drop', ids: ['log'], lead: 10};

  it('falls its full height under a box that has been taken off', () => {
    const visual = column([{frame: 10, do: 'hide', ids: ['db']}, drop], ['log']);
    clock.frame = 50;
    expect(computeDiagramState(visual, 50).nodes.find((node) => node.id === 'log')!.drop!.lift).toBe(DROP.height);
    for (const share of shares(visual)) expect(share).toBeCloseTo(1, 6);
  });

  it('stops short of a box that is taken off on its own word, which it would fall through', () => {
    const [first, ...rest] = shares(column([{frame: 50, do: 'hide', ids: ['db']}, drop], ['log']));
    expect(first).toBeLessThan(0.8);
    for (const share of rest) expect(share).toBeCloseTo(first!, 6);
  });

  it('keeps the same fall all the way down when the box above it comes while it falls', () => {
    const [first, ...rest] = shares(column([drop, {frame: 55, do: 'show', ids: ['db']}], ['db', 'log']));
    expect(first).toBeLessThan(0.8);
    for (const share of rest) expect(share).toBeCloseTo(first!, 6);
  });
});

describe('the camera of style 2', () => {
  const planOf = (visual: ResolvedDiagram, hold = false) => {
    const layout = layoutDiagram(visual, STAGE);
    return {layout, plan: cameraPlan(visual, layout, STAGE, cameraBounds(300, 0, undefined, hold), {tempo: BOARD_TEMPO})!};
  };

  it('fades out a box a zoom would cut rather than slicing it, and holds a framing the next picture dissolves over', () => {
    const visual = board([{frame: 60, do: 'zoom', ids: ['db'], scale: 2.2}]);
    const {layout, plan} = planOf(visual);
    expect(cameraAlpha(plan, 0, layout.boxes['log']!)).toBe(1);
    expect(cameraAlpha(plan, 120, layout.boxes['log']!)).toBe(0);
    expect(cameraAlpha(plan, 120, layout.boxes['db']!)).toBe(1);
    expect(cameraAt(plan, 299, true).scale).toBeCloseTo(1, 3);
    expect(cameraAt(planOf(visual, true).plan, 299, true).scale).toBeGreaterThan(1.5);
  });

  it('is back at the whole picture before a box drops in where the zoom would not show it', () => {
    const visual = board(
      [
        {frame: 30, do: 'zoom', ids: ['db'], scale: 2.2},
        {frame: 150, do: 'drop', ids: ['log']},
      ],
      {nodes: board([]).nodes.map((node) => (node.id === 'log' ? {...node, hidden: true} : node))},
    );
    const {plan} = planOf(visual, true);
    expect(cameraAt(plan, 120, true).scale).toBeGreaterThan(1.5);
    expect(cameraAt(plan, 149, true).scale).toBeCloseTo(1, 3);
  });
});

describe('the code band of style 2', () => {
  const code = (style: 2 | undefined): ResolvedCode => ({
    type: 'code',
    ...(style ? {style} : {}),
    title: 'tool',
    lines: ['name: find_order', 'input: order number'],
    steps: [
      {frame: 10, do: 'show', lines: [1]},
      {frame: 10, do: 'mark', lines: [1]},
    ],
  });

  it('is pulled across a line only once it is written', () => {
    expect(computeCodeState(code(2), 12, {tempo: BOARD_TEMPO}).band).toBeNull();
    expect(computeCodeState(code(undefined), 12, {tempo: BOARD_TEMPO}).band).not.toBeNull();
    expect(computeCodeState(code(2), 60, {tempo: BOARD_TEMPO}).band).not.toBeNull();
  });
});

describe('a picture under a prescription', () => {
  const runs: SceneRun[] = [
    {carried: false, continues: false, alike: {texts: [], rows: {}}, dissolveOut: true},
    {carried: false, continues: false, alike: {texts: [], rows: {}}, dissolveIn: true},
  ];
  const scenes = [
    {from: 0, durationInFrames: 300},
    {from: 300, durationInFrames: 200},
  ];
  // A prescription written in the first scene, `rx.from` of the note, and on until `leave`.
  const cases = (leave: number): CasePlan => ({notes: [{note: {kind: 'question', rx: {from: 150, lines: []}}, enter: 100, leave, rx: {}} as never], levels: [], origin: {x: 0, y: 0}, dims: []});

  it('comes in as the paper goes, the picture before staying under it until then', () => {
    const waiting = waitingForPrescriptions(runs, scenes, cases(322));
    expect(waiting[1]!.wait).toBe(22);
    expect(waiting[0]!.holds).toBe(22);
    expect(waitingForPrescriptions(runs, scenes, cases(296))).toEqual(runs);
    for (let f = 0; f <= 22 + DISSOLVE_FRAMES; f++) {
      const old = sceneFade(300 + f, 300, {isFirst: false, isLast: false, carried: false, continues: false, dissolveOut: true, holds: 22}, BOARD_TEMPO.change, BOARD_TEMPO.board);
      const next = sceneFade(f, 200, {isFirst: false, isLast: false, carried: false, continues: false, dissolveIn: true, wait: 22}, BOARD_TEMPO.change, BOARD_TEMPO.board);
      expect(old.opacity + next.opacity, `frame ${f}`).toBeCloseTo(1, 6);
      if (f < 22) expect(next.opacity).toBe(0);
    }
  });

  it('does not hold a recap back for the prescription the recap itself writes, only the scene it leaves into', () => {
    // The question asked back in the why scene grows into the recap's prescription, which stays on to the recap's end
    // and, its last line cued late, a moment into the next case.
    const why = {from: 300, durationInFrames: 300, visual: board([])};
    const recap = {from: 600, durationInFrames: 300, visual: board([])};
    const next = {from: 900, durationInFrames: 200, visual: board([])};
    const note: CaseNote = {
      kind: 'question',
      size: 'asked',
      from: why.from,
      to: recap.from + recap.durationInFrames,
      words: [{text: 'Why?', frame: why.from + 20}],
      rx: {from: recap.from, lines: [{text: 'Cache the answer', frame: recap.from + 280}]},
    };
    const plan = casePlan({scenes: [why, recap, next] as never, caseNotes: [note], brand: {}, durationInFrames: 1100, style: 2}, STAGE);
    const {leave} = plan.notes[0]!;
    // The note is on as the recap starts and leaves just after it ends.
    expect(plan.notes[0]!.enter).toBeLessThan(recap.from);
    expect(leave).toBeGreaterThan(next.from);
    const chain: SceneRun[] = [
      {carried: false, continues: false, alike: {texts: [], rows: {}}, dissolveOut: true},
      {carried: false, continues: false, alike: {texts: [], rows: {}}, dissolveIn: true, dissolveOut: true},
      {carried: false, continues: false, alike: {texts: [], rows: {}}, dissolveIn: true},
    ];
    const waiting = waitingForPrescriptions(chain, [why, recap, next], plan);
    expect(waiting[0]!.holds).toBeUndefined();
    expect(waiting[1]!.wait).toBeUndefined();
    expect(waiting[1]!.holds).toBe(leave - next.from);
    expect(waiting[2]!.wait).toBe(leave - next.from);
  });

  it('keeps the closing card under the note of the next case', () => {
    const middle = subscribeBox('full', STAGE);
    const lower = subscribeBox('full', STAGE, middle.cy - middle.h / 2 + 100);
    expect(lower.cy).toBeGreaterThan(middle.cy);
    expect(lower.cy + lower.h / 2).toBeLessThanOrEqual(STAGE.y + STAGE.height);
  });
});

describe('what a storyboard of style 2 may not ask for', () => {
  const errorsOf = (steps: unknown[]): string[] => {
    const file = JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')) as {style?: number; scenes: Array<{visual: {nodes?: Array<{id: string}>; steps: unknown[]}}>};
    file.style = 2;
    file.scenes.find((scene) => scene.visual.nodes?.some((node) => node.id === 'lb'))!.visual.steps.push(...steps);
    const board = storyboardV2Schema.parse(file);
    return validateStoryboard(board, {format: 'short3'}).issues.filter((issue) => issue.level === 'error').map((issue) => issue.message);
  };

  it('refuses a blocked message with an outcome, a box out of itself, and a big word that stays', () => {
    const issues = errorsOf([
      {at: '@start', do: 'send', path: ['users', 'lb'], outcome: 'ok', blocked: true},
      {at: '@start', do: 'show', ids: ['lb'], from: 'lb'},
      {at: '@start', do: 'note', text: 'SIX', big: true, stay: true},
    ]);
    expect(issues.some((message) => message.includes('never arrives'))).toBe(true);
    expect(issues.some((message) => message.includes('come out of itself'))).toBe(true);
    expect(issues.some((message) => message.includes('leave out "stay"'))).toBe(true);
  });
});
