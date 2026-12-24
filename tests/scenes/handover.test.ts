/**
 * Style 2: scenes that draw another picture cross-dissolve, and the boxes the two share are handed over, solid, from
 * where they stood to where they stand (scenes/transition.ts, scenes/handover.ts).
 */
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import type {ResolvedDiagram} from '../../src/core/resolve';
import type {NodeCardProps} from '../../src/video/kit/NodeCard';
import {BOARD_TEMPO} from '../../src/video/templates/tempo';
import {sceneActing} from '../../src/video/scenes/acting';
import {cameraBounds} from '../../src/video/scenes/diagram/camera';
import {DiagramScene} from '../../src/video/scenes/diagram/DiagramScene';
import {layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {handovers, turning} from '../../src/video/scenes/handover';
import {playScene} from '../../src/video/scenes/play';
import {sceneRuns} from '../../src/video/scenes/runs';
import {computeDiagramState} from '../../src/video/scenes/diagram/state';
import {SceneVisual} from '../../src/video/scenes/SceneVisual';
import {DISSOLVE_FRAMES, sceneFade} from '../../src/video/scenes/transition';
import {STAGE, applyTemplate, theme} from '../../src/video/theme';

const clock = vi.hoisted(() => ({frame: 0}));
/** The props of every card drawn since it was last cleared. */
const cards = vi.hoisted(() => [] as unknown[]);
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
vi.mock('../../src/video/kit/NodeCard', async (importOriginal) => {
  const kit = await importOriginal<typeof import('../../src/video/kit/NodeCard')>();
  const {createElement} = await import('react');
  const NodeCard = (props: NodeCardProps) => {
    cards.push({...props});
    return createElement(kit.NodeCard, props);
  };
  return {...kit, NodeCard};
});

const picture = (overrides: Partial<ResolvedDiagram> = {}): ResolvedDiagram => ({
  type: 'diagram',
  style: 2,
  rows: [['users'], ['db']],
  nodes: [
    {id: 'users', kind: 'user', label: 'You'},
    {id: 'db', kind: 'database', label: 'Orders DB'},
  ],
  edges: [{from: 'users', to: 'db'}],
  steps: [],
  ...overrides,
});

const shop = picture({
  rows: [['users', 'shop'], ['db']],
  nodes: [
    {id: 'users', kind: 'user', label: 'You'},
    {id: 'shop', kind: 'client', label: 'Chat App'},
    {id: 'db', kind: 'database', label: 'Orders DB'},
  ],
});

const scenes = (second: ResolvedDiagram) => [
  {visual: picture(), durationInFrames: 120},
  {visual: second, durationInFrames: 150},
];
const runsOf = (list: ReturnType<typeof scenes>) => sceneRuns(list.map((scene) => scene.visual), STAGE);
const handedOf = (second: ResolvedDiagram) => handovers(scenes(second), runsOf(scenes(second)), STAGE, BOARD_TEMPO);

describe('the cross-dissolve of style 2', () => {
  it('runs over the first frames of the new scene and past the end of the old, the two always adding up to the whole', () => {
    const runs = runsOf(scenes(shop));
    expect(runs[0]!.dissolveOut).toBe(true);
    expect(runs[1]!.dissolveIn).toBe(true);
    for (let f = 0; f <= DISSOLVE_FRAMES; f++) {
      const old = sceneFade(120 + f, 120, {isFirst: false, isLast: false, carried: false, continues: false, dissolveOut: true}, BOARD_TEMPO.change, BOARD_TEMPO.board);
      const next = sceneFade(f, 150, {isFirst: false, isLast: false, carried: false, continues: false, dissolveIn: true}, BOARD_TEMPO.change, BOARD_TEMPO.board);
      expect(old.opacity + next.opacity, `frame ${f}`).toBeCloseTo(1, 6);
      expect(next.additive).toBe(f < DISSOLVE_FRAMES);
      expect(old.slide).toBe(0);
      expect(next.slide).toBe(0);
    }
    // Only style 2 dissolves: any other picture leaves and comes in as it always has.
    const plain = scenes({...shop, style: undefined});
    expect(sceneRuns(plain.map((scene) => ({...scene.visual, style: undefined})), STAGE).some((run) => run.dissolveIn || run.dissolveOut)).toBe(false);
  });

  it('plays a scene that dissolves in from before its first frame, so that its boxes are whole, and still shows a drop cued at its start', () => {
    const dropping = picture({
      rows: [['users'], ['db', 'log']],
      nodes: [...picture().nodes, {id: 'log', kind: 'database', label: 'Log', hidden: true}],
      steps: [{frame: 0, do: 'drop', ids: ['log'], lead: 0}],
    });
    const play = playScene(dropping, 150, {isFirst: false, isLast: true, carried: false, dissolveIn: true});
    expect(play.early).toBeGreaterThan(0);
    const layout = layoutDiagram(play.visual, STAGE);
    const at = computeDiagramState(play.visual, play.early + 1, {tempo: BOARD_TEMPO, hopLength: () => layout.boxes['log']!.h});
    expect(at.nodes.find((node) => node.id === 'users')!.appear).toBe(1);
    expect(at.nodes.find((node) => node.id === 'log')!.drop).toBeDefined();
  });
});

describe('handovers', () => {
  it('hands a box both pictures draw alike from where it stood to where it stands', () => {
    const handed = handedOf(shop);
    expect(handed[0]!.out).toEqual(['users', 'db']);
    expect(Object.keys(handed[1]!.in!)).toEqual(['users', 'db']);
    const from = layoutDiagram(picture(), STAGE).boxes;
    expect(handed[1]!.in!['users']!.box).toEqual(from['users']);
    expect(handed[1]!.in!['db']!.box).toEqual(from['db']);
  });

  it('hands over a box whose badge and mark the new picture does not have, and leaves them to go on the way', () => {
    const first = picture({steps: [{frame: 10, do: 'stamp', id: 'db', stamp: 'ok'}, {frame: 10, do: 'badge', id: 'users', text: 'waiting'}]});
    const run = [
      {visual: first, durationInFrames: 120},
      {visual: shop, durationInFrames: 150},
    ];
    const handed = handovers(run, runsOf(run as never), STAGE, BOARD_TEMPO)[1]!.in!;
    expect(Object.keys(handed)).toEqual(['users', 'db']);
    expect(handed['db']!.mark?.type).toBe('ok');
    expect(handed['users']!.badge?.text).toBe('waiting');
    // A badge the new picture adds would pop onto a box already there: that box fades in with the rest instead.
    const badged = picture({...shop, steps: [{frame: 0, do: 'badge', id: 'users', text: 'new'}]});
    expect(Object.keys(handedOf(badged)[1]!.in!)).toEqual(['db']);
  });

  it('keeps an old badge on its way out until the new picture puts another up, which is then drawn at once', () => {
    const first = picture({steps: [{frame: 10, do: 'badge', id: 'users', text: 'waiting'}]});
    const run = [
      {visual: first, durationInFrames: 120},
      {visual: shop, durationInFrames: 150},
    ];
    const from = handovers(run, runsOf(run as never), STAGE, BOARD_TEMPO)[1]!.in!['users']!;
    const bare = computeDiagramState(shop, 0, {tempo: BOARD_TEMPO}).nodes[0]!;
    expect(turning(bare, from, 0).badge).toMatchObject({text: 'waiting', appear: from.badge!.appear});
    const badged = computeDiagramState(picture({...shop, steps: [{frame: 3, do: 'badge', id: 'users', text: 'done'}]}), 3, {tempo: BOARD_TEMPO}).nodes[0]!;
    expect(turning(badged, from, 0.2).badge?.text).toBe('done');
  });

  it('leaves to fade a box the corner under the player buttons cut from the old picture while the header was up', () => {
    const first = picture({steps: [{frame: 30, do: 'zoom', ids: ['users', 'db'], scale: 1.1}]});
    const run = [
      {visual: first, from: 0, durationInFrames: 120},
      {visual: shop, from: 120, durationInFrames: 150},
    ];
    const db = layoutDiagram(first, STAGE).boxes['db']!;
    const handedWith = (column?: {until: number; x: number; y: number}) => Object.keys(handovers(run, runsOf(run as never), STAGE, BOARD_TEMPO, undefined, column)[1]!.in!);
    expect(handedWith()).toEqual(['users', 'db']);
    // A corner from the middle of the database down and right.
    const corner = {x: db.cx, y: db.cy};
    expect(handedWith({...corner, until: Infinity})).toEqual(['users']);
    // Once the header has gone, on the video's clock, there is no corner to keep out of.
    expect(handedWith({...corner, until: 100})).toEqual(['users', 'db']);
  });

  it('leaves to fade a box whose words changed, one not yet shown, and one the old scene took off', () => {
    const renamed = picture({...shop, nodes: shop.nodes.map((node) => (node.id === 'db' ? {...node, label: 'Shop DB'} : node))});
    expect(Object.keys(handedOf(renamed)[1]!.in!)).toEqual(['users']);
    const later = picture({...shop, build: true, kept: ['users'], steps: [{frame: 40, do: 'show', ids: ['db']}]});
    expect(Object.keys(handedOf(later)[1]!.in!)).toEqual(['users']);
    const gone = [
      {visual: picture({steps: [{frame: 60, do: 'hide', ids: ['db']}]}), durationInFrames: 120},
      {visual: shop, durationInFrames: 150},
    ];
    expect(Object.keys(handovers(gone, runsOf(gone as never), STAGE, BOARD_TEMPO)[1]!.in!)).toEqual(['users']);
  });
});

describe('a box handed over, drawn', () => {
  beforeAll(() => applyTemplate('sketch', 'short3'));
  afterAll(() => applyTemplate(DEFAULT_BRAND.template));

  const users = {id: 'users', kind: 'user', label: 'You'} as const;
  const centre = {id: 'dc', kind: 'server', label: 'Data Center'} as const;
  const orders = {id: 'db', kind: 'database', label: 'Orders DB'} as const;
  /** Four narrow boxes under the person: "Data Center" takes two lines, and the camera is in on the person and it. */
  const narrow = picture({
    rows: [['users'], ['dc', 'db', 'c', 'e']],
    nodes: [users, centre, orders, {id: 'c', kind: 'database', label: 'Files'}, {id: 'e', kind: 'database', label: 'Logs'}],
    edges: [{from: 'users', to: 'dc'}],
    steps: [
      {frame: 10, do: 'stamp', id: 'dc', stamp: 'ok'},
      {frame: 10, do: 'badge', id: 'users', text: 'waiting'},
      {frame: 40, do: 'zoom', ids: ['users', 'dc']},
    ],
  });
  /** The same boxes, two to a row and wider: "Data Center" takes one line, larger. */
  const wider = picture({rows: [['users'], ['log'], ['dc', 'db']], nodes: [users, {id: 'log', kind: 'database', label: 'Log'}, centre, orders], edges: [{from: 'users', to: 'dc'}]});

  /** Two pictures, the second dissolving over the first after `wait` frames, wired as `ShortBoard` wires them. */
  const board = (first: ResolvedDiagram, second: ResolvedDiagram, wait = 0) => {
    const list = [
      {visual: first, from: 0, durationInFrames: 120},
      {visual: second, from: 120, durationInFrames: 150},
    ];
    const runs = sceneRuns(list.map((scene) => scene.visual), STAGE).map((run, index) => (wait === 0 ? run : index === 1 ? {...run, wait} : {...run, holds: wait}));
    return {list, runs, handed: handovers(list, runs, STAGE, theme.tempo), acting: sceneActing(list, runs, STAGE, theme.tempo)};
  };
  /** What scene `index` draws at its own `frame`: the markup, and each card's props by the id of its box. */
  const drawnAt = ({list, runs, handed, acting}: ReturnType<typeof board>, index: number, frame: number, handover = handed[index]!) => {
    cards.length = 0;
    clock.frame = frame;
    const scene = list[index]!;
    const markup = renderToStaticMarkup(
      React.createElement(SceneVisual, {visual: scene.visual, stage: STAGE, durationInFrames: scene.durationInFrames, isFirst: index === 0, isLast: index === list.length - 1, ...runs[index]!, handover, acting: acting[index]!}),
    );
    return {markup, cards: Object.fromEntries((cards as NodeCardProps[]).map((card) => [card.id!, card]))};
  };
  /** The transform a glided box is drawn under, and the one the camera draws the picture under. */
  const glideView = (markup: string, id: string): string | undefined => markup.match(new RegExp(`data-glide="${id}" style="[^"]*?transform:([^;"]*)`))?.[1];
  const cameraView = (markup: string): string | undefined => markup.match(/data-camera="[^"]*" style="[^"]*"><div style="[^"]*?transform:([^;"]*)/)?.[1];

  it('starts exactly as the old picture drew it: its place, size, lines, mark and camera', () => {
    const shown = board(narrow, wider);
    const ids = Object.keys(shown.handed[1]!.in!);
    expect(ids).toEqual(['users', 'dc', 'db']);
    // The old picture as it would draw the frame it hands them on, and the new one as it takes them.
    const before = drawnAt(shown, 0, 120, {});
    const after = drawnAt(shown, 1, 0);
    // Narrow, and stamped: the lines and the mark the wider picture draws otherwise or not at all.
    expect(before.cards['dc']!.box.w).toBeLessThan(200);
    expect(before.cards['dc']!.mark?.type).toBe('ok');
    for (const id of ids) expect(after.cards[id], id).toEqual(before.cards[id]);
    const view = cameraView(before.markup);
    expect(view).toMatch(/scale\(1\.[1-9]/);
    for (const id of ids) expect(glideView(after.markup, id), id).toBe(view);
  });

  it('changes over after a wait as the old picture stands then, leaving to fade what the new one hid by then', () => {
    const rising = picture({steps: [{frame: 118, do: 'highlight', ids: ['users']}]});
    const hiding = picture({...shop, steps: [{frame: 10, do: 'hide', ids: ['db']}]});
    const shown = board(rising, hiding, 22);
    expect(Object.keys(shown.handed[1]!.in!)).toEqual(['users']);
    // The highlight cued as the old scene ends is full by the time the two change over, and is handed over full.
    expect(shown.handed[1]!.in!['users']!.glow).toBe(1);
    const before = drawnAt(shown, 0, 120 + 22, {});
    const after = drawnAt(shown, 1, 22);
    expect(after.cards['users']).toEqual(before.cards['users']);
  });

  it('keeps to the view of the new camera, and leaves to fade what that camera cuts', () => {
    const two = picture({rows: [['users'], ['dc']], nodes: [users, centre], edges: [{from: 'users', to: 'dc'}]});
    // A zoom as the new scene starts cuts the data centre: it is not handed over, to glide where it is never shown.
    const onOne = board(narrow, {...two, steps: [{frame: 0, do: 'zoom', ids: ['users']}]});
    expect(Object.keys(onOne.handed[1]!.in!)).toEqual(['users']);
    // On both, the camera is in by the end of the way, and the boxes end where the picture shows them.
    const second = {...two, steps: [{frame: 0, do: 'zoom' as const, ids: ['users', 'dc']}]};
    const onBoth = board(wider, second);
    const handed = onBoth.handed[1]!.in!;
    expect(Object.keys(handed)).toEqual(['users', 'dc']);
    const play = playScene(second, 150, {isFirst: false, isLast: true, carried: false, dissolveIn: true});
    if (play.visual.type !== 'diagram') throw new Error('a diagram');
    const at = (glide?: {from: typeof handed; t: number}) => {
      cards.length = 0;
      clock.frame = play.early + DISSOLVE_FRAMES + 12;
      const markup = renderToStaticMarkup(
        React.createElement(DiagramScene, {visual: play.visual as ResolvedDiagram, stage: STAGE, entranceLead: play.entranceLead, sceneFrames: play.sceneFrames, camera: cameraBounds(150, play.early), ...(glide ? {glide} : {})}),
      );
      return {markup, cards: Object.fromEntries((cards as NodeCardProps[]).map((card) => [card.id!, card]))};
    };
    const still = at();
    const gliding = at({from: handed, t: 1});
    expect(cameraView(still.markup)).toMatch(/scale\(1\.[1-9]/);
    for (const id of ['users', 'dc']) {
      expect(gliding.cards[id], id).toEqual(still.cards[id]);
      expect(glideView(gliding.markup, id), id).toBe(cameraView(still.markup));
    }
  });
});
