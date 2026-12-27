/**
 * Carrying a picture across a scene boundary: when it happens, and that a scene
 * started early shows exactly what it would have shown, only without its opening.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type ResolvedDiagram, type ResolvedLog, type ResolvedRing, type ResolvedScene, type ResolvedSequence, type ResolvedVisual} from '../../src/core/resolve';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {CARRY_PRE_ROLL, NEAR_ENOUGH, changesAtStart, playedWhenCarried, preRoll, sameBox, samePicture, sameTextSize} from '../../src/video/scenes/carry';
import {layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {computeDiagramState} from '../../src/video/scenes/diagram/state';
import {computeLogState} from '../../src/video/scenes/log/state';
import {layoutRing} from '../../src/video/scenes/ring/layout';
import {computeRingState} from '../../src/video/scenes/ring/state';
import {layoutSequence} from '../../src/video/scenes/sequence/layout';
import {computeSequenceState} from '../../src/video/scenes/sequence/state';
import {CARRY_FRAMES, ENTER_FRAMES, EXIT_FRAMES, sceneFade, type SceneRole} from '../../src/video/scenes/transition';
import {STAGE} from '../../src/video/theme';

const ROOT = path.resolve(__dirname, '../..');

function scenesOf(file: string): ResolvedScene[] {
  const result = validateStoryboard(JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')));
  if (!result.ok) throw new Error(`${file} is not a valid storyboard`);
  return resolveStoryboard(result.storyboard, estimateTiming(result.storyboard, 'en'), {brand: DEFAULT_BRAND}).scenes;
}

/** Which scenes of a storyboard continue the one before them, by scene id. */
const carriedScenes = (file: string): string[] => {
  const scenes = scenesOf(file);
  return scenes.filter((scene, index) => index > 0 && samePicture(scenes[index - 1]!.visual, scene.visual, STAGE)).map((scene) => scene.id);
};

const diagram = (overrides: Partial<ResolvedDiagram> = {}): ResolvedDiagram => ({
  type: 'diagram',
  rows: [['users'], ['lb'], ['s1', 's2']],
  nodes: [
    {id: 'users', kind: 'user', label: 'Users'},
    {id: 'lb', kind: 'loadbalancer', label: 'Load Balancer'},
    {id: 's1', kind: 'server', label: 'Server 1'},
    {id: 's2', kind: 'server', label: 'Server 2'},
  ],
  edges: [
    {from: 'users', to: 'lb'},
    {from: 'lb', to: 's1'},
    {from: 'lb', to: 's2'},
  ],
  steps: [],
  ...overrides,
});

const sequence = (messages: ResolvedSequence['messages'], actors = ['host', 'server']): ResolvedSequence => ({
  type: 'sequence',
  actors: actors.map((id) => ({id, kind: 'server', label: id})),
  messages,
});

describe('samePicture', () => {
  it('holds when the same boxes stand in the same places, whatever they say and whatever happens in them', () => {
    const before = diagram({steps: [{frame: 30, do: 'send', path: ['users', 'lb', 's1']}]});
    const after = diagram({
      nodes: diagram().nodes.map((node) => (node.id === 's2' ? {...node, label: 'Replica', sub: 'eu-west'} : node)),
      steps: [
        {frame: 0, do: 'badge', id: 's1', text: 'busy'},
        {frame: 50, do: 'fail', ids: ['s2']},
      ],
    });
    expect(samePicture(before, after, STAGE)).toBe(true);
  });

  it('does not hold when a box is added, moved or renamed', () => {
    const base = diagram();
    const third = diagram({rows: [['users'], ['lb'], ['s1', 's2', 's3']], nodes: [...base.nodes, {id: 's3', kind: 'server', label: 'Server 3'}]});
    const swapped = diagram({rows: [['users'], ['lb'], ['s2', 's1']]});
    const renamed = diagram({
      rows: [['users'], ['lb'], ['s1', 'db']],
      nodes: base.nodes.map((node) => (node.id === 's2' ? {...node, id: 'db'} : node)),
      edges: [
        {from: 'users', to: 'lb'},
        {from: 'lb', to: 's1'},
        {from: 'lb', to: 'db'},
      ],
    });
    for (const other of [third, swapped, renamed]) expect(samePicture(base, other, STAGE)).toBe(false);
  });

  it('does not hold when the same boxes are laid out differently', () => {
    const base = diagram();
    // Room is kept under the last row for the data it will be given, which moves every row up.
    const storing = diagram({steps: [{frame: 40, do: 'store', id: 's1', text: 'order 42'}]});
    const framed = diagram({groups: [{id: 'pool', label: 'Pool', members: ['s1', 's2']}]});
    const circle = diagram({layout: 'circle'});
    for (const other of [storing, framed, circle]) expect(samePicture(base, other, STAGE)).toBe(false);
  });

  it('does not hold when a longer label makes every label of the second scene smaller', () => {
    const row = (label: string): ResolvedDiagram => ({
      type: 'diagram',
      rows: [['agent'], ['t1', 't2', 't3', 't4']],
      nodes: [{id: 'agent', kind: 'agent', label: 'Agent'}, ...['search', 'refund', 'cancel', label].map((text, index) => ({id: `t${index + 1}`, kind: 'tool' as const, label: text}))],
      steps: [],
    });
    expect(samePicture(row('grade'), row('audit'), STAGE)).toBe(true);
    // The boxes do not move, but all five labels would change size at the cut.
    expect(samePicture(row('grade'), row('Orchestrator'), STAGE)).toBe(false);
    expect(samePicture(row('grade'), {...row('grade'), steps: [{frame: 90, do: 'set', id: 't4', label: 'Orchestrator'}]}, STAGE)).toBe(false);
  });

  it('never holds between two kinds of scene', () => {
    expect(samePicture(diagram(), sequence([{frame: 10, from: 'host', to: 'server', label: 'call'}]), STAGE)).toBe(false);
  });

  it('holds for a sequence with the same actors and as many messages, whatever the messages are', () => {
    const first = sequence([
      {frame: 10, from: 'host', to: 'server', label: 'tools/list'},
      {frame: 40, from: 'server', to: 'host', label: 'tools', kind: 'reply'},
    ]);
    const second = sequence([
      {frame: 10, from: 'host', to: 'server', label: 'tools/call'},
      {frame: 40, from: 'server', to: 'host', label: 'result', kind: 'reply'},
    ]);
    expect(samePicture(first, second, STAGE)).toBe(true);
    expect(samePicture(first, sequence(second.messages, ['host', 'server', 'llm']), STAGE)).toBe(false);
    // A longer conversation gets smaller actor cards, so it is another picture.
    const longer = sequence([...second.messages, ...[70, 100, 130, 160, 190, 220].map((frame) => ({frame, from: 'host', to: 'server', label: `call ${frame}`}))]);
    expect(samePicture(first, longer, STAGE)).toBe(false);
  });

  it('holds for a ring with the same nodes, and for a log with the same lanes and length', () => {
    const ring = (pos: number): ResolvedRing => ({
      type: 'ring',
      nodes: [
        {id: 'a', label: 'Cache A', pos: 40},
        {id: 'b', label: 'Cache B', pos},
        {id: 'c', label: 'Cache C', pos: 280},
      ],
      steps: [],
    });
    expect(samePicture(ring(160), {...ring(160), steps: [{frame: 20, do: 'note', text: 'Only one arc moves'}]}, STAGE)).toBe(true);
    expect(samePicture(ring(160), ring(200), STAGE)).toBe(false);

    const log = (capacity: number): ResolvedLog => ({
      type: 'log',
      lanes: [
        {id: 'leader', label: 'Leader'},
        {id: 'follower', label: 'Follower'},
      ],
      capacity,
      steps: [],
    });
    const appends = (text: string): ResolvedLog => ({...log(6), steps: [{frame: 20, do: 'append', lane: 'leader', text}]});
    expect(samePicture(appends('x=1'), appends('y=2'), STAGE)).toBe(true);
    expect(samePicture(log(6), log(8), STAGE)).toBe(false);
  });

  it('takes a conversation of one or two messages, and a log that reads or commits, for pictures of their own, as the guide says', () => {
    const talk = (count: number): ResolvedSequence => sequence(Array.from({length: count}, (_, index) => ({frame: 30 * index, from: 'host', to: 'server', label: `call ${index}`})));
    // A short conversation is centred on the stage, so its actors stand lower than those of a longer one.
    const actorAt = (count: number): number => layoutSequence(talk(count), STAGE).boxes.host!.cy;
    expect(actorAt(1)).toBeGreaterThan(actorAt(2) + 50);
    expect(actorAt(2)).toBeGreaterThan(actorAt(3) + 50);
    expect(samePicture(talk(1), talk(2), STAGE)).toBe(false);
    expect(samePicture(talk(2), talk(3), STAGE)).toBe(false);
    expect(samePicture(talk(3), talk(4), STAGE)).toBe(true);

    // Room is kept under the lanes for a read pointer, and above them for the commit marker, only in a scene that uses it.
    const log = (...extra: ResolvedLog['steps']): ResolvedLog => ({
      type: 'log',
      lanes: [
        {id: 'leader', label: 'Leader'},
        {id: 'follower', label: 'Follower'},
      ],
      steps: [{frame: 0, do: 'append', lane: 'leader', text: 'x=1'}, ...extra],
    });
    const read = {frame: 40, do: 'read' as const, lane: 'follower', index: 1};
    const commit = {frame: 60, do: 'commit' as const, index: 1};
    expect(samePicture(log(), log(read), STAGE)).toBe(false);
    expect(samePicture(log(), log(commit), STAGE)).toBe(false);
    expect(samePicture(log(read), log(commit), STAGE)).toBe(false);
    expect(samePicture(log(read), log({...read, frame: 0, index: 3}), STAGE)).toBe(true);
    expect(samePicture(log(read, commit), log({...commit, frame: 0}, read), STAGE)).toBe(true);
  });

  it('compares where the keys of a ring are drawn, not how they are declared', () => {
    const nodes = [
      {id: 'a', label: 'Cache A', pos: 40},
      {id: 'b', label: 'Cache B', pos: 160},
      {id: 'c', label: 'Cache C', pos: 280},
    ];
    const keys = [
      {id: 'k1', label: 'user:7', pos: 10},
      {id: 'k2', label: 'cart:3', pos: 75},
      {id: 'k3', label: 'img:42', pos: 120},
      {id: 'k4', label: 'sess:9', pos: 200},
    ];
    const ring = (declared: NonNullable<ResolvedRing['keys']>): ResolvedRing => ({type: 'ring', nodes, keys: declared, steps: []});
    const change = (id: string, to: Partial<(typeof keys)[number]>): ResolvedRing => ring(keys.map((key) => (key.id === id ? {...key, ...to} : key)));

    // No key that both scenes have moves: one key more, the same keys listed in another order, another label of the same length.
    expect(samePicture(ring(keys.slice(0, 3)), ring(keys), STAGE)).toBe(true);
    expect(samePicture(ring(keys), ring([keys[2]!, keys[0]!, keys[3]!, keys[1]!]), STAGE)).toBe(true);
    expect(samePicture(ring(keys), change('k1', {label: 'user:9'}), STAGE)).toBe(true);

    // A key at another position, a label that needs a wider pill, a key so close that the markers make room for each other.
    expect(samePicture(ring(keys), change('k2', {pos: 60}), STAGE)).toBe(false);
    expect(samePicture(ring(keys), change('k2', {label: 'cart:345'}), STAGE)).toBe(false);
    expect(samePicture(ring(keys), ring([...keys, {id: 'k5', label: 'feed:1', pos: 77}]), STAGE)).toBe(false);
    // A seventh key makes the labels of all of them smaller.
    const six = [...keys, {id: 'k5', label: 'feed:1', pos: 245}, {id: 'k6', label: 'user:8', pos: 320}];
    expect(samePicture(ring(six.slice(0, 5)), ring(six), STAGE)).toBe(true);
    expect(samePicture(ring(six), ring([...six, {id: 'k7', label: 'tmp:4', pos: 300}]), STAGE)).toBe(false);
  });

  it('does not hold for a ring a node joined when the next scene, which just declares that node, draws a key label somewhere else', () => {
    const nodes = [
      {id: 'a', label: 'Cache A', pos: 40},
      {id: 'b', label: 'Cache B', pos: 160},
      {id: 'c', label: 'Cache C', pos: 280},
      {id: 'd', label: 'Cache D', pos: 220},
    ];
    const joining = nodes.map((node) => (node.id === 'd' ? {...node, hidden: true} : node));
    const place = {frame: 0, do: 'place' as const, keys: ['k1']};
    /** A scene in which the fourth node joins, the same ring with that node simply there, and with the node joining again as the scene starts. */
    const scenes = (keyAt: number): {join: ResolvedRing; declared: ResolvedRing; joinedAgain: ResolvedRing} => {
      const keys = [{id: 'k1', label: 'user:7', pos: keyAt}];
      return {
        join: {type: 'ring', nodes: joining, keys, steps: [place, {frame: 90, do: 'add', node: 'd'}]},
        declared: {type: 'ring', nodes, keys, steps: [place]},
        joinedAgain: {type: 'ring', nodes: joining, keys, steps: [place, {frame: 0, do: 'add', node: 'd'}]},
      };
    };
    const pill = (visual: ResolvedRing) => layoutRing(visual, STAGE).keys.k1!.pill;

    // Key labels keep clear of the "new" badge a node wears as it joins. A node that is just declared
    // has no badge, and the label of a key beside it takes the place the badge kept free.
    const near = scenes(195);
    expect(Math.hypot(pill(near.join).cx - pill(near.declared).cx, pill(near.join).cy - pill(near.declared).cy)).toBeGreaterThan(100);
    expect(samePicture(near.join, near.declared, STAGE)).toBe(false);
    // Declared hidden and added again as the scene starts, the node keeps the room for its badge and the label stays.
    expect(pill(near.joinedAgain)).toEqual(pill(near.join));
    expect(samePicture(near.join, near.joinedAgain, STAGE)).toBe(true);

    // A key on the other side of the ring was never near the badge: that ring carries on either way.
    const far = scenes(100);
    expect(pill(far.declared)).toEqual(pill(far.join));
    expect(samePicture(far.join, far.declared, STAGE)).toBe(true);
  });

  it('allows for a difference too small to see', () => {
    // One box renamed: no box moves, and every label of the picture is 0.8 px larger.
    const labelled = (last: string): ResolvedDiagram => ({
      type: 'diagram',
      rows: [['a'], ['b'], ['c', 'd', 'e']],
      nodes: ['Orders DB', 'refund_order', 'API', 'Coordinator', last].map((label, index) => ({id: 'abcde'[index]!, kind: 'service' as const, label})),
      steps: [],
    });
    const apart = Math.abs(layoutDiagram(labelled('Conversation'), STAGE).labelSize - layoutDiagram(labelled('Database'), STAGE).labelSize);
    expect(apart).toBeGreaterThan(0.5);
    expect(apart).toBeLessThan(NEAR_ENOUGH.text);
    expect(samePicture(labelled('Conversation'), labelled('Database'), STAGE)).toBe(true);

    // A ninth message between four actors: their cards are one pixel shorter.
    const actors = ['User', 'LLM', 'Host', 'MCP Server'].map((label, index) => ({id: `a${index}`, kind: 'service' as const, label}));
    const talk = (count: number): ResolvedSequence => ({
      type: 'sequence',
      actors,
      messages: Array.from({length: count}, (_, index) => ({frame: 30 * index, from: `a${index % 4}`, to: `a${(index + 1) % 4}`, label: `call ${index}`})),
    });
    const card = (count: number) => layoutSequence(talk(count), STAGE).boxes.a0!;
    expect(card(8).h - card(9).h).toBe(1);
    expect(samePicture(talk(8), talk(9), STAGE)).toBe(true);
    // The eighth made them ten pixels shorter, and that shows.
    expect(card(7).h - card(8).h).toBeGreaterThan(5);
    expect(samePicture(talk(7), talk(8), STAGE)).toBe(false);
  });

  it('measures near enough by how far a side of a box moves and by the size of the text', () => {
    const box = {cx: 300, cy: 500, w: 240, h: 180};
    expect(sameBox(box, {...box, cx: box.cx + NEAR_ENOUGH.box})).toBe(true);
    expect(sameBox(box, {...box, cy: box.cy - NEAR_ENOUGH.box - 0.25})).toBe(false);
    // A box that grows about its middle moves each side by half of what it grows.
    expect(sameBox(box, {...box, h: box.h + 2 * NEAR_ENOUGH.box})).toBe(true);
    expect(sameBox(box, {...box, w: box.w + 2 * NEAR_ENOUGH.box + 0.5})).toBe(false);
    expect(sameTextSize(40, 40 + NEAR_ENOUGH.text)).toBe(true);
    expect(sameTextSize(40, 39.75 - NEAR_ENOUGH.text)).toBe(false);
  });

  it('finds the scenes of the committed storyboards that keep their picture', () => {
    expect(carriedScenes('content/storyboards/mcp-host-client-server.json')).toEqual(['client', 'three', 'wall']);
    expect(carriedScenes('content/storyboards/what-is-mcp.json')).toEqual(['standard', 'scope']);
    // 'runs' starts to store rows under its last row, which 'eval' kept no room for: a new picture.
    expect(carriedScenes('content/storyboards/tool-call-evals.json')).toEqual(['start']);
    expect(carriedScenes('content/storyboards/load-balancing.json')).toEqual(['failure']);
    expect(carriedScenes('content/storyboards/mcp-tool-call-flow.json')).toEqual(['call']);
    expect(carriedScenes('tests/fixtures/ring-consistent-hashing.json')).toEqual(['leave']);
  });
});

describe('preRoll', () => {
  const BY = CARRY_PRE_ROLL;

  it('leaves what a diagram sets up at the start in place, and moves everything that is watched', () => {
    const visual = diagram({
      steps: [
        {frame: 0, do: 'badge', id: 's1', text: 'busy'},
        {frame: 0, do: 'fail', ids: ['s2']},
        {frame: 0, do: 'send', path: ['users', 'lb']},
        {frame: 0, do: 'note', text: 'Round robin'},
        {frame: 0, do: 'pulse', ids: ['lb']},
        {frame: 40, do: 'highlight', ids: ['s1']},
      ],
    });
    const rolled = preRoll(visual, BY) as ResolvedDiagram;
    expect(rolled.steps.map((step) => `${step.do}@${step.frame}`)).toEqual(['badge@0', 'fail@0', `send@${BY}`, `note@${BY}`, `pulse@${BY}`, `highlight@${40 + BY}`]);
    // The scene it was made from is untouched.
    expect(visual.steps.map((step) => step.frame)).toEqual([0, 0, 0, 0, 0, 40]);
  });

  it('has state cued at the start in place wherever it is listed, also after a note, a pulse or a message', () => {
    const state: ResolvedDiagram['steps'] = [
      {frame: 0, do: 'badge', id: 's1', text: 'busy'},
      {frame: 0, do: 'fail', ids: ['s2']},
      {frame: 0, do: 'highlight', ids: ['lb']},
    ];
    const watched: ResolvedDiagram['steps'] = [
      {frame: 0, do: 'note', text: 'Round robin'},
      {frame: 0, do: 'pulse', ids: ['users']},
      {frame: 0, do: 'send', path: ['users', 'lb']},
      {frame: 0, do: 'broadcast', from: 'lb', to: ['s1', 's2']},
    ];
    for (const first of watched) {
      const rolled = preRoll(diagram({steps: [first, ...state]}), BY) as ResolvedDiagram;
      expect(rolled.steps.map((step) => `${step.do}@${step.frame}`)).toEqual([`${first.do}@${BY}`, 'badge@0', 'fail@0', 'highlight@0']);
      // From the scene's first frame on the badge is there, the box is down and the glow is on: nothing
      // pops in, shakes or fades in a second time over what the scene before left standing.
      for (const frame of [0, 1, 2, 4, 8, 14]) {
        const node = (id: string) => computeDiagramState(rolled, BY + frame).nodes.find((entry) => entry.id === id)!;
        expect(node('s1').badge!.appear, `${first.do}, frame ${frame}`).toBeCloseTo(1, 3);
        expect(node('s2').failed, `${first.do}, frame ${frame}`).toBe(1);
        expect(Math.abs(node('s2').shake), `${first.do}, frame ${frame}`).toBe(0);
        expect(node('lb').glow, `${first.do}, frame ${frame}`).toBe(1);
      }
    }

    // The keys of a ring and the entries of a log, listed after a note: seated and landed, with no walk and no flash.
    const ring: ResolvedRing = {
      type: 'ring',
      nodes: [
        {id: 'a', label: 'A', pos: 40},
        {id: 'b', label: 'B', pos: 200},
      ],
      keys: [{id: 'k', label: 'user:7', pos: 100}],
      steps: [
        {frame: 0, do: 'note', text: 'Clockwise'},
        {frame: 0, do: 'place', keys: ['k']},
      ],
    };
    const log: ResolvedLog = {
      type: 'log',
      lanes: [{id: 'leader', label: 'Leader'}],
      steps: [
        {frame: 0, do: 'note', text: 'Append only'},
        {frame: 0, do: 'append', lane: 'leader', text: 'x=1'},
      ],
    };
    for (const frame of [0, 5, 10, 20]) {
      const onRing = computeRingState(preRoll(ring, BY) as ResolvedRing, BY + frame);
      expect(onRing.keys[0]).toMatchObject({seat: 1, owner: 'b', flash: 0});
      expect(onRing.keys[0]!.appear).toBeCloseTo(1, 3);
      expect(onRing.walks).toEqual([]);
      const entry = computeLogState(preRoll(log, BY) as ResolvedLog, BY + frame).lanes[0]!.cells[0]!.entry!;
      expect(entry.appear).toBeCloseTo(1, 3);
      expect(entry.flash).toBe(0);
    }
  });

  it('keeps a clear in its place in the list: after a watched step at the start it plays, and so does what is listed after it', () => {
    const visual = diagram({
      steps: [
        {frame: 0, do: 'highlight', ids: ['lb']},
        {frame: 0, do: 'note', text: 'Round robin'},
        {frame: 0, do: 'clear'},
        {frame: 0, do: 'badge', id: 's1', text: 'busy'},
      ],
    });
    const rolled = preRoll(visual, BY) as ResolvedDiagram;
    expect(rolled.steps.map((step) => `${step.do}@${step.frame}`)).toEqual(['highlight@0', `note@${BY}`, `clear@${BY}`, `badge@${BY}`]);
    // A note cleared in the same breath never shows, carried or not.
    for (const frame of [0, 10, 40]) {
      expect(computeDiagramState(rolled, frame + BY).notes).toEqual([]);
      expect(computeDiagramState(visual, frame).notes).toEqual([]);
    }

    // A clear with no watched step before it is state like the rest: what it clears was never seen.
    const tidy = preRoll(
      diagram({
        steps: [
          {frame: 0, do: 'highlight', ids: ['lb']},
          {frame: 0, do: 'clear'},
          {frame: 0, do: 'highlight', ids: ['s1']},
          {frame: 0, do: 'note', text: 'Round robin'},
        ],
      }),
      BY,
    ) as ResolvedDiagram;
    expect(tidy.steps.map((step) => `${step.do}@${step.frame}`)).toEqual(['highlight@0', 'clear@0', 'highlight@0', `note@${BY}`]);
    const glow = (id: string): number => computeDiagramState(tidy, BY).nodes.find((node) => node.id === id)!.glow;
    expect(glow('lb')).toBe(0);
    expect(glow('s1')).toBe(1);

    const start = (count: number): boolean[] => Array.from({length: count}, () => true);
    expect(playedWhenCarried('diagram', ['pulse', 'badge', 'clear', 'badge'], start(4))).toEqual([true, false, true, true]);
    expect(playedWhenCarried('diagram', ['badge', 'clear', 'note', 'badge'], start(4))).toEqual([false, false, true, false]);
    expect(playedWhenCarried('ring', ['note', 'place', 'add', 'clear', 'highlight'], start(5))).toEqual([true, false, false, true, true]);
    expect(playedWhenCarried('log', ['append', 'note', 'append'], start(3))).toEqual([false, true, false]);
    // Only what is cued at the start can be in place, and a message cued later is not a watched step of the start.
    expect(playedWhenCarried('diagram', ['send', 'badge', 'clear', 'highlight'], [false, true, true, true])).toEqual([true, false, false, false]);
    expect(playedWhenCarried('sequence', ['message', 'message'], [true, false])).toEqual([true, true]);
  });

  it('keeps a box that the scene hides at its start out of the picture', () => {
    const visual = diagram({
      steps: [
        {frame: 0, do: 'hide', ids: ['s2']},
        {frame: 60, do: 'show', ids: ['s2']},
      ],
    });
    const appear = (rolledFrame: number): number => computeDiagramState(preRoll(visual, BY) as ResolvedDiagram, rolledFrame + BY).nodes.find((node) => node.id === 's2')!.appear;
    expect(appear(0)).toBe(0);
    expect(appear(59)).toBe(0);
    expect(appear(90)).toBeCloseTo(1, 1);
  });

  it('shows the badge of a carried scene fully there on its first frame, while a message cued there only sets off', () => {
    const visual = diagram({
      steps: [
        {frame: 0, do: 'badge', id: 's1', text: 'busy'},
        {frame: 0, do: 'send', path: ['users', 'lb']},
      ],
    });
    const first = computeDiagramState(preRoll(visual, BY) as ResolvedDiagram, BY);
    expect(first.nodes.find((node) => node.id === 's1')!.badge!.appear).toBeCloseTo(1, 3);
    expect(first.nodes.every((node) => Math.abs(node.appear - 1) < 0.001)).toBe(true);
    expect(first.edges.every((edge) => edge.draw === 1)).toBe(true);
    expect(first.packets).toHaveLength(1);
    expect(first.packets[0]!.t).toBe(0);
    // Without the early start the same frame is the middle of the opening pop-in.
    expect(computeDiagramState(visual, 0).nodes.some((node) => node.appear < 0.5)).toBe(true);
  });

  it('moves every message of a sequence, and only the notes cued at the start of a ring or a log', () => {
    const rolled = preRoll(sequence([{frame: 0, from: 'host', to: 'server', label: 'call'}]), BY) as ResolvedSequence;
    expect(rolled.messages[0]!.frame).toBe(BY);

    const ring = preRoll(
      {
        type: 'ring',
        nodes: [
          {id: 'a', label: 'A', pos: 40},
          {id: 'b', label: 'B', pos: 200},
        ],
        keys: [{id: 'k', label: 'user:7', pos: 10}],
        steps: [
          {frame: 0, do: 'place', keys: ['k']},
          {frame: 0, do: 'note', text: 'Clockwise'},
        ],
      },
      BY,
    ) as ResolvedRing;
    expect(ring.steps.map((step) => `${step.do}@${step.frame}`)).toEqual(['place@0', `note@${BY}`]);

    const log = preRoll(
      {
        type: 'log',
        lanes: [{id: 'leader', label: 'Leader'}],
        steps: [
          {frame: 0, do: 'append', lane: 'leader', text: 'x=1'},
          {frame: 0, do: 'note', text: 'Append only'},
        ],
      },
      BY,
    ) as ResolvedLog;
    expect(log.steps.map((step) => `${step.do}@${step.frame}`)).toEqual(['append@0', `note@${BY}`]);
  });
});

describe('changesAtStart', () => {
  const before = diagram({
    steps: [
      {frame: 30, do: 'badge', id: 's1', text: 'busy', color: 'red'},
      {frame: 60, do: 'fail', ids: ['s2']},
      {frame: 80, do: 'highlight', ids: ['lb', 'users>lb'], color: 'green'},
      {frame: 90, do: 'send', path: ['users', 'lb', 's1'], outcome: 'ok'},
      {frame: 100, do: 'note', text: 'Round robin'},
    ],
  });
  /** What a scene that continues `before` sets again as it starts, to open as `before` ended. */
  const kept: ResolvedDiagram['steps'] = [
    {frame: 0, do: 'badge', id: 's1', text: 'busy', color: 'red'},
    {frame: 0, do: 'fail', ids: ['s2']},
    {frame: 0, do: 'highlight', ids: ['lb', 'users>lb'], color: 'green'},
  ];

  it('is true when a box is drawn as another thing (art, style 2), and false when it stays the same thing', () => {
    const plugged = diagram({nodes: diagram().nodes.map((node) => (node.id === 's1' ? {...node, art: 'plug' as const} : node))});
    expect(changesAtStart(plugged, plugged, STAGE)).toBe(false);
    expect(changesAtStart(plugged, diagram(), STAGE)).toBe(true);
    expect(changesAtStart(diagram(), plugged, STAGE)).toBe(true);
  });

  it('is false when the scene opens as the one before it ended, whatever plays at its start or happens later', () => {
    expect(changesAtStart(before, diagram({steps: kept}), STAGE)).toBe(false);
    const busier = diagram({
      steps: [{frame: 0, do: 'note', text: 'Still busy'}, {frame: 0, do: 'pulse', ids: ['lb']}, ...[...kept].reverse(), {frame: 50, do: 'recover', ids: ['s2']}, {frame: 70, do: 'clear'}],
    });
    expect(changesAtStart(before, busier, STAGE)).toBe(false);
    // The message, its tick and the note of the scene before only passed through: nothing of them is left to differ.
    expect(changesAtStart(diagram(), diagram({steps: [{frame: 40, do: 'send', path: ['users', 'lb'], outcome: 'ok'}]}), STAGE)).toBe(false);
  });

  it('is true when the scene opens on anything else', () => {
    const opens = (steps: ResolvedDiagram['steps'], overrides: Partial<ResolvedDiagram> = {}): boolean => changesAtStart(before, diagram({steps, ...overrides}), STAGE);
    // State the scene before ended with that is not set again: the badge, the failure and the glow go out.
    expect(opens([])).toBe(true);
    for (const dropped of kept) expect(opens(kept.filter((step) => step !== dropped)), dropped.do).toBe(true);
    // State it did not have.
    expect(opens([...kept, {frame: 0, do: 'badge', id: 's2', text: 'down'}])).toBe(true);
    expect(opens([...kept, {frame: 0, do: 'dim', ids: ['users']}])).toBe(true);
    expect(opens([...kept, {frame: 0, do: 'hide', ids: ['s1']}])).toBe(true);
    expect(opens([...kept, {frame: 0, do: 'set', id: 'lb', sub: 'round robin'}])).toBe(true);
    // The same state, said differently.
    expect(opens(kept.map((step) => (step.do === 'badge' ? {...step, text: 'idle'} : step)))).toBe(true);
    expect(opens(kept.map((step) => (step.do === 'highlight' ? {...step, color: 'amber' as const} : step)))).toBe(true);
    expect(opens(kept, {nodes: diagram().nodes.map((node) => (node.id === 'users' ? {...node, label: 'Clients'} : node))})).toBe(true);
    expect(opens(kept, {edges: diagram().edges!.map((edge) => (edge.to === 's1' ? {...edge, label: 'HTTP'} : edge))})).toBe(true);
  });

  it('does not count a colour that is not showing, or a row of data too old to be shown', () => {
    // A highlight that was cleared leaves its colour behind in the state, but no glow on screen.
    const cleared = diagram({
      steps: [
        {frame: 20, do: 'highlight', ids: ['s1'], color: 'green'},
        {frame: 60, do: 'clear'},
      ],
    });
    expect(changesAtStart(cleared, diagram(), STAGE)).toBe(false);

    const stores = (texts: string[], frame: number): ResolvedDiagram => diagram({steps: texts.map((text) => ({frame, do: 'store' as const, id: 's1', text}))});
    // Only the newest three rows are under the box at the end, so those three are all a scene has to store again.
    expect(changesAtStart(stores(['run 1', 'run 2', 'run 3', 'run 4'], 40), stores(['run 2', 'run 3', 'run 4'], 0), STAGE)).toBe(false);
    expect(changesAtStart(stores(['run 1', 'run 2', 'run 3', 'run 4'], 40), stores(['run 1', 'run 2', 'run 3'], 0), STAGE)).toBe(true);
  });

  it('does not tell what is drawn apart by the order it is declared in', () => {
    const reordered = diagram({nodes: [...diagram().nodes].reverse(), edges: [...diagram().edges!].reverse(), steps: [...kept].reverse()});
    expect(samePicture(before, reordered, STAGE)).toBe(true);
    expect(changesAtStart(before, reordered, STAGE)).toBe(false);

    // The nodes of a ring keep their order: a node with no colour of its own takes one by its place in the list.
    const nodes = [
      {id: 'a', label: 'Cache A', pos: 40},
      {id: 'b', label: 'Cache B', pos: 160},
      {id: 'c', label: 'Cache C', pos: 280},
    ];
    const keys = [
      {id: 'k1', label: 'user:7', pos: 100},
      {id: 'k2', label: 'cart:3', pos: 200},
    ];
    const lit: ResolvedRing = {
      type: 'ring',
      nodes,
      keys,
      steps: [
        {frame: 0, do: 'place', keys: ['k1', 'k2']},
        {frame: 30, do: 'highlight', ids: ['k1', 'b']},
        {frame: 30, do: 'arc', from: 40, to: 160},
        {frame: 30, do: 'arc', from: 160, to: 280, color: 'green'},
      ],
    };
    const again: ResolvedRing = {
      type: 'ring',
      nodes,
      keys: [...keys].reverse(),
      steps: [
        {frame: 0, do: 'arc', from: 160, to: 280, color: 'green'},
        {frame: 0, do: 'highlight', ids: ['b', 'k1']},
        {frame: 0, do: 'place', keys: ['k2', 'k1']},
        {frame: 0, do: 'arc', from: 40, to: 160},
      ],
    };
    expect(samePicture(lit, again, STAGE)).toBe(true);
    expect(changesAtStart(lit, again, STAGE)).toBe(false);
    expect(changesAtStart(lit, {...again, nodes: [...nodes].reverse()}, STAGE)).toBe(true);
  });

  it('is always true for a sequence, whose messages are cleared when the next scene takes over', () => {
    const talk = sequence([{frame: 10, from: 'host', to: 'server', label: 'tools/list'}]);
    expect(changesAtStart(talk, talk, STAGE)).toBe(true);
  });

  it('compares a ring and a log by what is left standing in them', () => {
    const nodes = [
      {id: 'a', label: 'Cache A', pos: 40},
      {id: 'b', label: 'Cache B', pos: 160},
      {id: 'c', label: 'Cache C', pos: 280},
      {id: 'd', label: 'Cache D', pos: 220},
    ];
    const keys = [
      {id: 'k1', label: 'user:7', pos: 100},
      {id: 'k2', label: 'cart:3', pos: 195},
    ];
    const place = {frame: 0, do: 'place' as const, keys: ['k1', 'k2']};
    const joining = nodes.map((node) => (node.id === 'd' ? {...node, hidden: true} : node));
    const join: ResolvedRing = {type: 'ring', nodes: joining, keys, steps: [place, {frame: 90, do: 'add', node: 'd'}, {frame: 120, do: 'note', text: 'Only one key moved'}]};
    // The node that joined is there, and the key it took has its colour: declared plainly, or joined again as the scene starts.
    expect(changesAtStart(join, {type: 'ring', nodes, keys, steps: [place]}, STAGE)).toBe(false);
    expect(changesAtStart(join, {type: 'ring', nodes: joining, keys, steps: [place, {frame: 0, do: 'add', node: 'd'}]}, STAGE)).toBe(false);
    // Left hidden, the node is gone again; without the place step, so are the keys.
    expect(changesAtStart(join, {type: 'ring', nodes: joining, keys, steps: [place]}, STAGE)).toBe(true);
    expect(changesAtStart(join, {type: 'ring', nodes, keys, steps: []}, STAGE)).toBe(true);
    expect(changesAtStart(join, {type: 'ring', nodes, keys, steps: [place, {frame: 0, do: 'arc', from: 160, to: 220}]}, STAGE)).toBe(true);

    const lanes = [
      {id: 'leader', label: 'Leader'},
      {id: 'follower', label: 'Follower'},
    ];
    const log = (steps: ResolvedLog['steps']): ResolvedLog => ({type: 'log', lanes, steps});
    const written = log([
      {frame: 10, do: 'append', lane: 'leader', text: 'x=1'},
      {frame: 40, do: 'replicate', from: 'leader', to: ['follower']},
      {frame: 70, do: 'commit', index: 1},
    ]);
    const again: ResolvedLog['steps'] = [
      {frame: 0, do: 'append', lane: 'leader', text: 'x=1'},
      {frame: 0, do: 'replicate', from: 'leader', to: ['follower']},
      {frame: 0, do: 'commit', index: 1},
    ];
    expect(changesAtStart(written, log(again), STAGE)).toBe(false);
    expect(changesAtStart(written, log([...again, {frame: 30, do: 'append', lane: 'leader', text: 'y=2'}]), STAGE)).toBe(false);
    // An entry more, a follower that was not brought up to date, a commit that is missing.
    expect(changesAtStart(written, log([...again, {frame: 0, do: 'append', lane: 'leader', text: 'y=2'}]), STAGE)).toBe(true);
    expect(changesAtStart(written, log(again.filter((step) => step.do !== 'replicate')), STAGE)).toBe(true);
    expect(changesAtStart(written, log(again.filter((step) => step.do !== 'commit')), STAGE)).toBe(true);
  });
});

/** What a scene draws at a frame, with its numbers rounded so that two ways of getting there can be compared. */
function drawn(visual: ResolvedVisual, frame: number, options: {entranceLead?: number; sceneFrames?: number}): string {
  const state =
    visual.type === 'diagram'
      ? computeDiagramState(visual, frame, options)
      : visual.type === 'sequence'
        ? computeSequenceState(visual, frame, options)
        : visual.type === 'ring'
          ? computeRingState(visual, frame, options)
          : computeLogState(visual, frame, options);
  // `key` only tells React which element is which; some are built from frame numbers.
  return JSON.stringify(state, (key, value: unknown) => (key === 'key' ? undefined : typeof value === 'number' ? Math.round(value * 1000) / 1000 + 0 : value));
}

/** The scene without the steps cued at its very start, which a carried scene treats differently on purpose. */
function withoutStartSteps(visual: ResolvedVisual): ResolvedVisual {
  switch (visual.type) {
    case 'diagram':
      return {...visual, steps: visual.steps.filter((step) => step.frame > 0)};
    case 'sequence':
      return visual;
    case 'ring':
      return {...visual, steps: visual.steps.filter((step) => step.frame > 0)};
    case 'log':
      return {...visual, steps: visual.steps.filter((step) => step.frame > 0)};
  }
}

/**
 * A head start after which every opening is long over. Not longer than it has to be: a spring is
 * worked out frame by frame from where it started, and a test that waits for it can time out on a busy machine.
 */
const LONG_AGO = 1000;

describe('a scene started early', () => {
  const files = [
    ...fs.readdirSync(path.join(ROOT, 'content/storyboards')).map((name) => `content/storyboards/${name}`),
    ...fs.readdirSync(path.join(ROOT, 'tests/fixtures')).map((name) => `tests/fixtures/${name}`),
  ].filter((file) => file.endsWith('.json'));

  // The whole idea rests on this: a scene's state depends on how long ago things happened, never on
  // the number of the frame. Every kind of scene is checked on every storyboard in the repository.
  for (const file of files) {
    it(`draws what it would have drawn, minus its opening: ${file}`, () => {
      const kinds = new Set<string>();
      for (const scene of scenesOf(file)) {
        const visual = withoutStartSteps(scene.visual);
        const rolled = preRoll(visual, CARRY_PRE_ROLL);
        kinds.add(visual.type);
        for (let frame = 0; frame < scene.durationInFrames; frame += 7) {
          const early = drawn(rolled, frame + CARRY_PRE_ROLL, {sceneFrames: scene.durationInFrames + CARRY_PRE_ROLL});
          // The same scene with an opening that ended long ago.
          const settled = drawn(visual, frame, {entranceLead: LONG_AGO, sceneFrames: scene.durationInFrames});
          expect(early, `${scene.id}, frame ${frame}`).toBe(settled);
        }
      }
      expect(kinds.size).toBeGreaterThan(0);
    });
  }
});

describe('what a carried scene sets up at its start', () => {
  const tenKeys = Array.from({length: 10}, (_, index) => ({id: `k${index}`, label: `key:${index}`, pos: 2 + index * 6}));
  /** Ten keys on the ring from the start: a step places at most eight. */
  const placeAll: ResolvedRing['steps'] = [
    {frame: 0, do: 'place', keys: tenKeys.slice(0, 8).map((key) => key.id)},
    {frame: 0, do: 'place', keys: tenKeys.slice(8).map((key) => key.id)},
  ];
  const lanes = ['a', 'b', 'c', 'd'].map((id) => ({id, label: id.toUpperCase()}));
  const eight = Array.from({length: 8}, (_, index): ResolvedLog['steps'][number] => ({frame: 0, do: 'append', lane: 'a', text: `e${index}`}));
  const rows = [
    ['n0', 'n1', 'n2', 'n3'],
    ['n4', 'n5', 'n6', 'n7'],
    ['n8', 'n9', 'n10', 'n11'],
    ['n12', 'n13'],
  ];

  /**
   * The starts that take longest to come to rest, for each kind of scene and within what the schema
   * allows. On a ring it is a node that leaves, or joins, and takes every key with it: up to ten dots
   * walk to their new owner one after the other, the last of them nearly all the way round, and the
   * count of keys that moved stays up for a while. In a log it is entries copied from lane to lane
   * down all four lanes. A diagram has nothing that lasts as long.
   */
  const slowest: Array<[string, ResolvedVisual]> = [
    [
      'a node leaves the ring and its ten keys walk round to the other one',
      {
        type: 'ring',
        nodes: [
          {id: 'a', label: 'A', pos: 0},
          {id: 'b', label: 'B', pos: 300},
        ],
        keys: tenKeys,
        steps: [...placeAll, {frame: 0, do: 'remove', node: 'b'}],
      },
    ],
    [
      'a node joins the ring and takes all ten keys',
      {
        type: 'ring',
        nodes: [
          {id: 'a', label: 'A', pos: 0},
          {id: 'b', label: 'B', pos: 300, hidden: true},
        ],
        keys: tenKeys,
        steps: [...placeAll, {frame: 0, do: 'add', node: 'b'}],
      },
    ],
    [
      'eight entries copied down four lanes, committed and read',
      {
        type: 'log',
        lanes,
        capacity: 8,
        steps: [
          ...eight,
          {frame: 0, do: 'replicate', from: 'a', to: ['b']},
          {frame: 0, do: 'replicate', from: 'b', to: ['c']},
          {frame: 0, do: 'replicate', from: 'c', to: ['d']},
          {frame: 0, do: 'commit', index: 8},
          {frame: 0, do: 'read', lane: 'd', index: 8},
        ],
      },
    ],
    [
      'a lane emptied, then filled again and passed down the lanes',
      {
        type: 'log',
        lanes,
        capacity: 8,
        steps: [
          ...eight.slice(0, 4).map((step) => ({...step, lane: 'b'})),
          {frame: 0, do: 'truncate', lane: 'b', count: 4},
          ...eight,
          {frame: 0, do: 'replicate', from: 'a', to: ['b']},
          {frame: 0, do: 'replicate', from: 'b', to: ['c']},
          {frame: 0, do: 'replicate', from: 'c', to: ['d']},
        ],
      },
    ],
    [
      'a full diagram with every kind of state',
      {
        type: 'diagram',
        rows,
        nodes: rows.flat().map((id, index) => ({id, kind: 'service' as const, label: id, hidden: index > 6})),
        edges: [
          {from: 'n0', to: 'n4'},
          {from: 'n4', to: 'n8', hidden: true},
        ],
        steps: [
          {frame: 0, do: 'show', ids: ['n7', 'n8', 'n9', 'n10', 'n11', 'n12', 'n13', 'n4>n8']},
          {frame: 0, do: 'fail', ids: ['n1']},
          {frame: 0, do: 'recover', ids: ['n1']},
          {frame: 0, do: 'fail', ids: ['n2']},
          {frame: 0, do: 'badge', id: 'n3', text: 'busy'},
          {frame: 0, do: 'store', id: 'n13', text: 'row'},
          {frame: 0, do: 'set', id: 'n5', sub: 'v2'},
          {frame: 0, do: 'dim', ids: ['n6']},
          {frame: 0, do: 'highlight', ids: ['n0']},
          {frame: 0, do: 'hide', ids: ['n12']},
        ],
      },
    ],
  ];

  // A walk or a count that is made to last longer must not leave a carried scene half settled on its first frame.
  it(`has come to rest within the ${CARRY_PRE_ROLL} frames it is given, even where that takes longest`, () => {
    for (const [name, visual] of slowest) {
      const rolled = preRoll(visual, CARRY_PRE_ROLL);
      // Every step is state, set up before the first frame: nothing of it is left to play.
      expect(rolled, name).toEqual(visual);
      const atRest = drawn(rolled, CARRY_PRE_ROLL + 1000, {});
      for (let frame = CARRY_PRE_ROLL; frame <= CARRY_PRE_ROLL + 2 * CARRY_FRAMES; frame++) {
        expect(drawn(rolled, frame, {}), `${name}, frame ${frame - CARRY_PRE_ROLL} of the scene`).toBe(atRest);
      }
    }
  });
});

describe('sceneFade', () => {
  const plain: SceneRole = {isFirst: false, isLast: false, carried: false, continues: false};
  const LENGTH = 300;

  it('lets a new picture rise in and an old one sink away, as before', () => {
    expect(sceneFade(0, LENGTH, plain)).toMatchObject({opacity: 0, additive: false});
    expect(sceneFade(0, LENGTH, plain).slide).toBeGreaterThan(0);
    expect(sceneFade(ENTER_FRAMES, LENGTH, plain)).toMatchObject({opacity: 1, additive: false});
    expect(Math.abs(sceneFade(ENTER_FRAMES, LENGTH, plain).slide)).toBe(0);
    expect(sceneFade(LENGTH - EXIT_FRAMES, LENGTH, plain).opacity).toBe(1);
    expect(sceneFade(LENGTH, LENGTH, plain).opacity).toBe(0);
    expect(sceneFade(LENGTH - 1, LENGTH, plain).slide).toBeLessThan(0);
  });

  it('shows the first scene whole on frame 0 and never takes the last one away', () => {
    expect(sceneFade(0, LENGTH, {...plain, isFirst: true})).toMatchObject({opacity: 1, additive: false});
    expect(Math.abs(sceneFade(0, LENGTH, {...plain, isFirst: true}).slide)).toBe(0);
    expect(sceneFade(LENGTH + 500, LENGTH, {...plain, isLast: true}).opacity).toBe(1);
  });

  it('dissolves a scene into the one that continues it: the two opacities always add up to one, and neither moves', () => {
    const leaving: SceneRole = {...plain, continues: true};
    const arriving: SceneRole = {...plain, carried: true};
    // The scene that leaves is whole up to its last frame of its own.
    expect(sceneFade(LENGTH - 1, LENGTH, leaving)).toMatchObject({opacity: 1, additive: false});
    for (let t = 0; t <= CARRY_FRAMES + 3; t++) {
      const out = sceneFade(LENGTH + t, LENGTH, leaving);
      const into = sceneFade(t, 200, arriving);
      expect(out.opacity + into.opacity).toBeCloseTo(1, 10);
      expect(Math.abs(out.slide)).toBe(0);
      expect(Math.abs(into.slide)).toBe(0);
      // Added to the scene underneath while that one is still there, painted normally afterwards.
      expect(into.additive).toBe(t < CARRY_FRAMES);
      expect(out.additive).toBe(false);
    }
    expect(sceneFade(CARRY_FRAMES, 200, arriving).opacity).toBe(1);
    expect(sceneFade(LENGTH + CARRY_FRAMES, LENGTH, leaving).opacity).toBe(0);
  });

  it('handles a scene that both continues the one before and is continued by the next', () => {
    const middle: SceneRole = {...plain, carried: true, continues: true};
    expect(sceneFade(CARRY_FRAMES, LENGTH, middle).opacity).toBe(1);
    expect(sceneFade(LENGTH + CARRY_FRAMES / 2, LENGTH, middle).opacity).toBeCloseTo(0.5);
    expect(sceneFade(LENGTH + CARRY_FRAMES / 2, LENGTH, middle).additive).toBe(false);
  });
});

describe('a reading on the second line, carried into a scene (the critic\'s B5)', () => {
  /** The clock of a 3-minute Short's trip board, carried from the scene before: it stands there, reading what that scene left. */
  const clock = (steps: ResolvedDiagram['steps']): ResolvedDiagram => ({
    type: 'diagram',
    rows: [['phone', 'watch']],
    nodes: [
      {id: 'phone', kind: 'mobile', label: 'Phone'},
      {id: 'watch', kind: 'stopwatch', label: 'Clock', sub: '0.00 s'},
    ],
    edges: [],
    steps,
    build: true,
    kept: ['phone', 'watch'],
  });
  const reading = (frame: number, from: number, to: number): ResolvedDiagram['steps'][number] => ({do: 'count', id: 'watch', frame, count: {from, to, unit: ' s', decimals: 2, turn: 2}});
  const watch = (visual: ResolvedDiagram, frame: number) => computeDiagramState(preRoll(visual, CARRY_PRE_ROLL), CARRY_PRE_ROLL + frame).nodes.find((node) => node.id === 'watch')!;

  it('stands in place from the first frame when it starts where it ends: it is how a reading is carried on', () => {
    const carried = clock([reading(0, 0.88, 0.88), {frame: 0, do: 'pulse', ids: ['phone']}]);
    expect(preRoll(carried, CARRY_PRE_ROLL).steps.map((step) => step.frame)).toEqual([0, CARRY_PRE_ROLL]);
    for (const frame of [0, 1, 10]) {
      expect(watch(carried, frame).sub).toBe('0.88 s');
      expect(watch(carried, frame).dial).toMatchObject({reading: 0.88, run: 0, press: 0});
    }
    // So the scene that ended on 0.88 s opens on nothing new.
    const before = clock([reading(30, 0.03, 0.88)]);
    expect(changesAtStart(before, carried, STAGE)).toBe(false);
    expect(changesAtStart(before, clock([reading(0, 0.03, 0.03)]), STAGE)).toBe(true);
  });

  it('is watched counting from the first frame when it runs: it is not in place, as a counting badge is not', () => {
    const running = clock([reading(0, 0.03, 0.88)]);
    expect(preRoll(running, CARRY_PRE_ROLL).steps.map((step) => step.frame)).toEqual([CARRY_PRE_ROLL]);
    expect(watch(running, 0).sub).toBe('0.03 s');
    expect(watch(running, 0).dial).toMatchObject({reading: 0.03, run: 1, press: 1});
    expect(watch(running, 200).sub).toBe('0.88 s');
    // At its start the scene shows the second line it declares, not what the scene before left: a change at the cut.
    expect(changesAtStart(clock([reading(30, 0.03, 0.88)]), running, STAGE)).toBe(true);
  });
});
