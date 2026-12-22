/**
 * Style 2: scenes that draw another picture cross-dissolve, and the boxes the two share are handed over, solid, from
 * where they stood to where they stand (scenes/transition.ts, scenes/handover.ts).
 */
import {describe, expect, it} from 'vitest';
import type {ResolvedDiagram} from '../../src/core/resolve';
import {BOARD_TEMPO} from '../../src/video/templates/tempo';
import {layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {handovers} from '../../src/video/scenes/handover';
import {playScene} from '../../src/video/scenes/play';
import {sceneRuns} from '../../src/video/scenes/runs';
import {computeDiagramState} from '../../src/video/scenes/diagram/state';
import {DISSOLVE_FRAMES, sceneFade} from '../../src/video/scenes/transition';
import {STAGE} from '../../src/video/theme';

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
