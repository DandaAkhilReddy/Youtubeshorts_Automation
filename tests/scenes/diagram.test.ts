import {describe, expect, it} from 'vitest';
import type {ResolvedDiagram} from '../../src/core/resolve';
import {CARD, fitCardText} from '../../src/video/kit/card';
import {pointOn, reverseCurve, route, type Box} from '../../src/video/kit/geometry';
import {MARK} from '../../src/video/kit/card';
import {BIG_WORD, MAX_DATA_ROWS, MESSAGE_LABEL_HALF, bigWordPlace, layoutDiagram, messageLabelY, nodeTexts} from '../../src/video/scenes/diagram/layout';
import {DROP, PLUG, SNAP, moveFrames} from '../../src/video/scenes/diagram/moves';
import {BURST_STAGGER, HOP_FRAMES, LATE_RESERVE, MIN_HOP_FRAMES, REVEAL_LEAD, computeDiagramState} from '../../src/video/scenes/diagram/state';
import {COLOR_HEX, STAGE, STAGE_WITH_CAPTIONS, theme} from '../../src/video/theme';

const visual: ResolvedDiagram = {
  type: 'diagram',
  rows: [['users'], ['lb'], ['s1', 's2', 's3']],
  nodes: [
    {id: 'users', kind: 'user', label: 'Users'},
    {id: 'lb', kind: 'loadbalancer', label: 'Load Balancer'},
    {id: 's1', kind: 'server', label: 'Server 1'},
    {id: 's2', kind: 'server', label: 'Server 2'},
    {id: 's3', kind: 'server', label: 'Server 3', hidden: true},
  ],
  edges: [
    {from: 'users', to: 'lb'},
    {from: 'lb', to: 's1'},
    {from: 'lb', to: 's2'},
    {from: 'lb', to: 's3'},
  ],
  steps: [
    {frame: 30, do: 'send', path: ['users', 'lb', 's1'], label: 'req', count: 2, outcome: 'ok'},
    {frame: 60, do: 'highlight', ids: ['lb', 'lb>s2'], color: 'green'},
    {frame: 80, do: 'fail', ids: ['s2']},
    {frame: 90, do: 'send', path: ['lb', 's2']},
    {frame: 100, do: 'show', ids: ['s3']},
    {frame: 110, do: 'badge', id: 's3', text: 'new'},
    {frame: 120, do: 'store', id: 's1', text: 'a=1'},
    {frame: 130, do: 'note', text: 'Round robin'},
    {frame: 150, do: 'clear'},
    {frame: 160, do: 'recover', ids: ['s2']},
    {frame: 170, do: 'set', id: 's2', label: 'Leader', color: 'amber'},
  ],
};

const node = (frame: number, id: string) => computeDiagramState(visual, frame).nodes.find((n) => n.id === id)!;

describe('computeDiagramState', () => {
  it('is a pure function of the frame', () => {
    expect(computeDiagramState(visual, 97)).toEqual(computeDiagramState(visual, 97));
  });

  it('pops visible nodes in at the start and keeps hidden ones out until shown', () => {
    expect(node(0, 'users').appear).toBeLessThan(0.5);
    expect(node(40, 'users').appear).toBeCloseTo(1, 1);
    expect(node(99, 's3').appear).toBe(0);
    expect(node(130, 's3').appear).toBeCloseTo(1, 1);
  });

  it('starts the entrance early when asked, so frame 0 is not empty', () => {
    const early = computeDiagramState(visual, 0, {entranceLead: 9}).nodes.find((n) => n.id === 'users')!;
    expect(early.appear).toBeGreaterThan(0.5);
  });

  it('moves a message along each hop in turn and staggers a burst', () => {
    const firstHop = computeDiagramState(visual, 30 + HOP_FRAMES / 2).packets;
    expect(firstHop.map((p) => `${p.from}>${p.to}`)).toContain('users>lb');
    expect(firstHop.find((p) => p.from === 'users')!.t).toBeGreaterThan(0.2);
    expect(firstHop.find((p) => p.from === 'users')!.t).toBeLessThan(0.8);

    const secondHop = computeDiagramState(visual, 30 + HOP_FRAMES + 2).packets;
    expect(secondHop.some((p) => p.from === 'lb' && p.to === 's1')).toBe(true);
    // The second message of the burst is still on the first hop.
    expect(secondHop.some((p) => p.from === 'users' && p.to === 'lb')).toBe(true);

    const done = computeDiagramState(visual, 30 + 2 * HOP_FRAMES + BURST_STAGGER + 1).packets;
    expect(done).toEqual([]);
  });

  it('labels only the first message of a burst', () => {
    const packets = computeDiagramState(visual, 30 + BURST_STAGGER + 2).packets;
    expect(packets.filter((p) => p.label === 'req')).toHaveLength(1);
  });

  it('marks a successful delivery on the last node when the burst has arrived', () => {
    const arrival = 30 + BURST_STAGGER + 2 * HOP_FRAMES;
    expect(node(arrival + 8, 's1').mark).toMatchObject({type: 'ok'});
    expect(node(arrival - 20, 's1').mark).toBeNull();
  });

  it('fails a node, kills messages sent to it, and recovers it', () => {
    expect(node(79, 's2').failed).toBe(0);
    expect(node(95, 's2').failed).toBeCloseTo(1, 1);
    expect(node(90 + HOP_FRAMES + 8, 's2').mark).toMatchObject({type: 'fail'});
    expect(node(200, 's2').failed).toBe(0);
  });

  it('keeps highlights until clear, including on edges given as from>to', () => {
    const lit = computeDiagramState(visual, 100);
    expect(lit.nodes.find((n) => n.id === 'lb')!.glow).toBeCloseTo(1, 1);
    expect(lit.edges.find((e) => e.key === 'lb>s2')!.glow).toBeCloseTo(1, 1);
    const cleared = computeDiagramState(visual, 175);
    expect(cleared.nodes.find((n) => n.id === 'lb')!.glow).toBe(0);
    expect(cleared.notes).toEqual([]);
  });

  it('applies badges, stored rows, notes and set', () => {
    expect(node(125, 's3').badge).toMatchObject({text: 'new'});
    expect(node(125, 's1').rows.map((r) => r.text)).toEqual(['a=1']);
    expect(computeDiagramState(visual, 140).notes.map((n) => n.text)).toEqual(['Round robin']);
    expect(node(169, 's2').label).toBe('Server 2');
    expect(node(171, 's2').label).toBe('Leader');
  });

  it('draws an edge only once both of its nodes are there', () => {
    expect(computeDiagramState(visual, 90).edges.find((e) => e.key === 'lb>s3')!.draw).toBe(0);
    expect(computeDiagramState(visual, 140).edges.find((e) => e.key === 'lb>s3')!.draw).toBeCloseTo(1, 1);
  });
});

describe('computeDiagramState: what a message travels over', () => {
  type Step = ResolvedDiagram['steps'][number];
  const tools = (steps: Step[]): ResolvedDiagram => ({
    type: 'diagram',
    rows: [['agent'], ['server'], ['t1', 't2']],
    nodes: [
      {id: 'agent', kind: 'agent', label: 'Agent'},
      {id: 'server', kind: 'mcp', label: 'MCP Server'},
      {id: 't1', kind: 'tool', label: 'search'},
      {id: 't2', kind: 'tool', label: 'run_eval', hidden: true},
    ],
    edges: [
      {from: 'agent', to: 'server'},
      {from: 'server', to: 't1'},
      {from: 'server', to: 't2', hidden: true},
    ],
    steps,
  });
  const at = (v: ResolvedDiagram, frame: number, options = {}) => {
    const state = computeDiagramState(v, frame, options);
    return {
      state,
      appear: (id: string) => state.nodes.find((n) => n.id === id)!.appear,
      edge: (key: string) => state.edges.find((e) => e.key === key)!,
    };
  };
  const call: Step = {frame: 100, do: 'send', path: ['agent', 'server', 't2'], label: 'run eval', outcome: 'ok'};
  const secondHop = 100 + HOP_FRAMES;

  it('brings a hidden box and its arrow on screen before the message sets off for them', () => {
    const v = tools([call]);
    expect(at(v, secondHop - REVEAL_LEAD - 1).appear('t2')).toBe(0);
    // By the time the message leaves the server, the tool is in and the arrow is drawn.
    expect(at(v, secondHop).appear('t2')).toBeGreaterThan(0.95);
    expect(at(v, secondHop).edge('server>t2').draw).toBeGreaterThan(0.95);
    expect(at(v, secondHop + HOP_FRAMES + 6).state.nodes.find((n) => n.id === 't2')!.mark).toMatchObject({type: 'ok'});
  });

  it('does not pop a box in again when the step that shows it comes after the message, as it can in another language', () => {
    const v = tools([call, {frame: 140, do: 'show', ids: ['t2', 'server>t2']}]);
    for (const frame of [130, 139, 140, 141, 144, 150]) {
      expect(at(v, frame).appear('t2')).toBeCloseTo(1, 2);
      expect(at(v, frame).edge('server>t2').draw).toBeCloseTo(1, 2);
    }
  });

  it('leaves the opening entrance of a scene alone when a message is cued on its first frames', () => {
    const quiet = tools([]);
    const eager = tools([{frame: 2, do: 'send', path: ['agent', 'server', 't1']}]);
    for (const frame of [0, 3, 6, 9]) {
      for (const id of ['agent', 'server', 't1']) expect(at(eager, frame).appear(id)).toBe(at(quiet, frame).appear(id));
    }
  });

  it('hides a box and shows it again', () => {
    const v = tools([
      {frame: 50, do: 'hide', ids: ['t1']},
      {frame: 90, do: 'show', ids: ['t1']},
    ]);
    expect(at(v, 49).appear('t1')).toBeCloseTo(1, 2);
    expect(at(v, 70).appear('t1')).toBe(0);
    expect(at(v, 110).appear('t1')).toBeCloseTo(1, 2);
    // A message to a box that was hidden brings it back as well.
    const back = tools([{frame: 50, do: 'hide', ids: ['t1']}, {frame: 120, do: 'send', path: ['server', 't1']}]);
    expect(at(back, 99).appear('t1')).toBe(0);
    expect(at(back, 120).appear('t1')).toBeGreaterThan(0.95);
  });

  it('hurries a message cued on the last words of a scene so that it lands before the scene leaves', () => {
    const sceneFrames = 300;
    const late = tools([{frame: sceneFrames - 26, do: 'send', path: ['agent', 'server', 't1'], outcome: 'ok'}]);
    const deadline = sceneFrames - LATE_RESERVE;
    expect(at(late, deadline, {sceneFrames}).state.packets).toEqual([]);
    expect(at(late, deadline + 2, {sceneFrames}).state.nodes.find((n) => n.id === 't1')!.mark).toMatchObject({type: 'ok'});
    // Without knowing where the scene ends it would still be on its way.
    expect(at(late, deadline).state.packets).not.toEqual([]);
    // A message with time to spare is not hurried, and none crosses faster than the minimum.
    const early = tools([{frame: 100, do: 'send', path: ['agent', 'server']}]);
    expect(computeDiagramState(early, 100 + HOP_FRAMES - 1, {sceneFrames}).packets).toHaveLength(1);
    const hopeless = tools([{frame: sceneFrames - 2, do: 'send', path: ['agent', 'server', 't1']}]);
    expect(computeDiagramState(hopeless, sceneFrames - 2 + MIN_HOP_FRAMES - 1, {sceneFrames}).packets[0]).toMatchObject({from: 'agent', to: 'server'});
  });
});

describe('computeDiagramState: steps that change nothing', () => {
  type Step = ResolvedDiagram['steps'][number];
  const withSteps = (steps: Step[]): ResolvedDiagram => ({...visual, steps});
  const s2 = (v: ResolvedDiagram, frame: number) => computeDiagramState(v, frame).nodes.find((n) => n.id === 's2')!;

  it('does not flash a node as failed when it is recovered without having failed', () => {
    const v = withSteps([{frame: 40, do: 'recover', ids: ['s2']}]);
    for (const frame of [40, 41, 45, 50]) {
      expect(s2(v, frame).failed).toBe(0);
      expect(s2(v, frame).pulse).toBe(0);
    }
  });

  it('does not shake a node again when it fails while already down', () => {
    const once = withSteps([{frame: 60, do: 'fail', ids: ['s2']}]);
    const twice = withSteps([
      {frame: 60, do: 'fail', ids: ['s2']},
      {frame: 90, do: 'fail', ids: ['s2']},
    ]);
    for (const frame of [90, 92, 96]) expect(s2(twice, frame)).toEqual(s2(once, frame));
  });

  it('keeps a highlight steady when the same thing is highlighted again', () => {
    const v = withSteps([
      {frame: 50, do: 'highlight', ids: ['lb'], color: 'green'},
      {frame: 70, do: 'highlight', ids: ['lb', 's1'], color: 'amber'},
    ]);
    const lb = (frame: number) => computeDiagramState(v, frame).nodes.find((n) => n.id === 'lb')!;
    for (const frame of [69, 70, 71, 74]) expect(lb(frame).glow).toBeCloseTo(1, 2);
    // It takes the new colour, and the newly highlighted node fades in as usual.
    expect(lb(69).glowColor).not.toBe(lb(71).glowColor);
    expect(computeDiagramState(v, 70).nodes.find((n) => n.id === 's1')!.glow).toBe(0);
  });
});

describe('layoutDiagram: text and data', () => {
  it('sets every label of a scene at one size, including labels a step changes later', () => {
    const layout = layoutDiagram(visual, STAGE);
    const sizes = nodeTexts(visual).map(({id, label, sub}) => {
      const box = layout.boxes[id]!;
      const text = fitCardText(label, box.w, sub, {labelMax: layout.labelSize, height: box.h});
      expect(text.fits).toBe(true);
      return text.label.fontSize;
    });
    expect(new Set(sizes)).toEqual(new Set([layout.labelSize]));
    expect(nodeTexts(visual).map((t) => t.label)).toContain('Leader');
    expect(layout.labelSize).toBeGreaterThanOrEqual(CARD.labelMin);
  });

  it('leaves room for an icon in every box of a four-row diagram, with and without burned-in captions', () => {
    const rows = [['a'], ['b', 'c'], ['d', 'e', 'f', 'g'], ['h']];
    const nodes = rows.flat().map((id) => ({id, kind: 'server' as const, label: 'Service', sub: 'us-east-1'}));
    for (const stage of [STAGE, STAGE_WITH_CAPTIONS]) {
      const layout = layoutDiagram({rows, layout: 'rows', nodes}, stage);
      const tops = rows.map((row) => layout.boxes[row[0]!]!);
      for (let r = 1; r < tops.length; r++) {
        // Enough room between rows for an arrow and its head.
        expect(tops[r]!.cy - tops[r]!.h / 2 - (tops[r - 1]!.cy + tops[r - 1]!.h / 2)).toBeGreaterThanOrEqual(64 - 1e-6);
      }
      for (const node of nodes) {
        const box = layout.boxes[node.id]!;
        const text = fitCardText(node.label, box.w, node.sub, {labelMax: layout.labelSize, height: box.h});
        expect(text.fits).toBe(true);
        expect(box.h - text.height - CARD.chrome).toBeGreaterThanOrEqual(CARD.iconMin);
      }
    }
  });

  it('keeps room for the data a storyboard stores under a box', () => {
    const rows = [['a'], ['b', 'c'], ['d']];
    const bottomOf = (layout: ReturnType<typeof layoutDiagram>, id: string): number => layout.boxes[id]!.cy + layout.boxes[id]!.h / 2;
    const plain = layoutDiagram({rows, layout: 'rows'}, STAGE);
    for (const count of Object.values(plain.dataRows)) expect(count).toBeGreaterThanOrEqual(1);

    // Three rows written into the bottom box: the diagram moves up so all three stay inside the stage.
    const store = (id: string, frame: number) => ({frame, do: 'store' as const, id, text: 'x=1'});
    const bottom = layoutDiagram({rows, layout: 'rows', steps: [store('d', 10), store('d', 20), store('d', 30), store('d', 40)]}, STAGE);
    expect(bottom.dataRows.d).toBe(MAX_DATA_ROWS);
    expect(bottomOf(bottom, 'd')).toBeLessThan(bottomOf(plain, 'd'));
    expect(STAGE.y + STAGE.height - bottomOf(bottom, 'd')).toBeGreaterThanOrEqual(3 * 45 + 4);

    // Two rows written into a box with another row below it: where the rows are close, they move apart to make room.
    const tight = [['a'], ['b', 'c'], ['d'], ['e', 'f']];
    const gap = (layout: ReturnType<typeof layoutDiagram>): number => layout.boxes.b!.cy - layout.boxes.b!.h / 2 - bottomOf(layout, 'a');
    const closed = layoutDiagram({rows: tight, layout: 'rows'}, STAGE);
    const opened = layoutDiagram({rows: tight, layout: 'rows', steps: [store('a', 10), store('a', 20)]}, STAGE);
    expect(closed.dataRows.a).toBe(1);
    expect(opened.dataRows.a).toBe(2);
    expect(gap(opened)).toBeGreaterThan(gap(closed));
    expect(gap(opened)).toBeGreaterThanOrEqual(8 + 2 * 45);
  });

  it('keeps a group and its title inside the stage, shrinking the diagram to make room', () => {
    const rows = [['a', 'b', 'c', 'd'], ['e']];
    const layout = layoutDiagram({rows, layout: 'rows', groups: [{id: 'g', label: 'MCP host', members: ['a', 'b', 'c', 'd']}]}, STAGE);
    const frame = layout.groups[0]!.box;
    expect(frame.cx - frame.w / 2).toBeGreaterThanOrEqual(STAGE.x - 0.5);
    expect(frame.cx + frame.w / 2).toBeLessThanOrEqual(STAGE.x + STAGE.width + 0.5);
    expect(frame.cy - frame.h / 2).toBeGreaterThanOrEqual(STAGE.y - 0.5);
    // Without the group the same boxes are wider.
    expect(layoutDiagram({rows, layout: 'rows'}, STAGE).boxes.a!.w).toBeGreaterThan(layout.boxes.a!.w);
  });
});

describe('layoutDiagram', () => {
  it('keeps every box inside the stage', () => {
    for (const rows of [[['a']], [['a'], ['b', 'c']], [['a'], ['b'], ['c', 'd', 'e', 'f']], [['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h'], ['i']]]) {
      const layout = layoutDiagram({rows, layout: 'rows'}, STAGE);
      for (const box of Object.values(layout.boxes)) {
        expect(box.cx - box.w / 2).toBeGreaterThanOrEqual(STAGE.x - 0.5);
        expect(box.cx + box.w / 2).toBeLessThanOrEqual(STAGE.x + STAGE.width + 0.5);
        expect(box.cy - box.h / 2).toBeGreaterThanOrEqual(STAGE.y - 0.5);
        expect(box.cy + box.h / 2).toBeLessThanOrEqual(STAGE.y + STAGE.height + 0.5);
      }
    }
  });

  it('never overlaps boxes in a row and keeps rows apart', () => {
    const layout = layoutDiagram({rows: [['a'], ['b', 'c', 'd', 'e'], ['f', 'g']], layout: 'rows'}, STAGE);
    const {b, c, a} = layout.boxes as Record<string, {cx: number; cy: number; w: number; h: number}>;
    expect(c!.cx - c!.w / 2).toBeGreaterThan(b!.cx + b!.w / 2);
    expect(b!.cy - b!.h / 2).toBeGreaterThan(a!.cy + a!.h / 2 + 40);
  });

  it('places circle layouts around the centre of the stage', () => {
    const layout = layoutDiagram({rows: [['a', 'b', 'c', 'd', 'e']], layout: 'circle'}, STAGE);
    const xs = Object.values(layout.boxes).map((box) => box.cx);
    const centre = STAGE.x + STAGE.width / 2;
    expect(Math.min(...xs)).toBeLessThan(centre);
    expect(Math.max(...xs)).toBeGreaterThan(centre);
    expect(layout.routeStyle).toBe('straight');
  });
});

describe('messageLabelY', () => {
  const upper: Box = {cx: 300, cy: 300, w: 240, h: 180};
  const lower: Box = {cx: 560, cy: 620, w: 240, h: 180};
  const floorOfUpper = upper.cy + upper.h / 2;
  const roofOfLower = lower.cy - lower.h / 2;

  it('keeps a label between two rows clear of both rows, whichever way the message travels', () => {
    const down = route(upper, lower);
    for (const curve of [down, reverseCurve(down)]) {
      for (const t of [0, 0.05, 0.3, 0.5, 0.7, 0.95, 1]) {
        const y = messageLabelY(curve, pointOn(curve, t).y);
        expect(y - MESSAGE_LABEL_HALF).toBeGreaterThan(floorOfUpper + 3.9);
        expect(y + MESSAGE_LABEL_HALF).toBeLessThan(roofOfLower - 3.9);
      }
    }
  });

  it('leaves the label level with its dot in the middle of the way', () => {
    const curve = route(upper, lower);
    const middle = pointOn(curve, 0.5).y;
    expect(messageLabelY(curve, middle)).toBeCloseTo(middle);
  });

  it('centres the label when the rows are too close for it to move at all', () => {
    const close: Box = {...lower, cy: upper.cy + upper.h / 2 + 50 + lower.h / 2};
    const curve = route(upper, close);
    const centre = (floorOfUpper + close.cy - close.h / 2) / 2;
    for (const t of [0, 0.5, 1]) expect(messageLabelY(curve, pointOn(curve, t).y)).toBeCloseTo(centre);
  });

  it('does not move a label on an arrow between neighbours in a row, or on a slanted chord', () => {
    const beside: Box = {...upper, cx: upper.cx + 400};
    expect(messageLabelY(route(upper, beside), 300)).toBe(300);
    const chord = route(upper, lower, 'straight');
    expect(messageLabelY(chord, pointOn(chord, 0).y)).toBe(pointOn(chord, 0).y);
  });
});

describe('computeDiagramState: hiding at the start', () => {
  const hides = (id: string, more: ResolvedDiagram['steps'] = []): ResolvedDiagram => ({...visual, steps: [{frame: 0, do: 'hide', ids: [id]}, ...more]});

  it('keeps a box hidden at the start out of every frame, wherever it is in the list of nodes', () => {
    for (const id of ['users', 'lb', 's1', 's2']) {
      for (const frame of [0, 3, 9, 30, 200]) {
        for (const entranceLead of [0, 9]) {
          expect(computeDiagramState(hides(id), frame, {entranceLead}).nodes.find((n) => n.id === id)!.appear, `${id} at ${frame}`).toBe(0);
        }
      }
    }
  });

  it('pops it in when a later step shows it, and draws its arrow only then', () => {
    const scene = hides('s2', [{frame: 60, do: 'show', ids: ['s2']}]);
    const at = (frame: number) => computeDiagramState(scene, frame);
    expect(at(59).nodes.find((n) => n.id === 's2')!.appear).toBe(0);
    expect(at(59).edges.find((e) => e.key === 'lb>s2')!.draw).toBe(0);
    expect(at(64).nodes.find((n) => n.id === 's2')!.appear).toBeGreaterThan(0.3);
    expect(at(100).nodes.find((n) => n.id === 's2')!.appear).toBeCloseTo(1, 2);
    expect(at(100).edges.find((e) => e.key === 'lb>s2')!.draw).toBe(1);
  });

  it('does the same for a group and for an arrow', () => {
    const grouped: ResolvedDiagram = {...visual, groups: [{id: 'pool', label: 'Pool', members: ['s1', 's2']}], steps: [{frame: 0, do: 'hide', ids: ['pool', 'users>lb']}]};
    for (const frame of [0, 5, 80]) {
      const state = computeDiagramState(grouped, frame);
      expect(state.groups[0]!.appear).toBe(0);
      expect(state.edges.find((e) => e.key === 'users>lb')!.draw).toBe(0);
    }
  });

  it('lets a message bring it in, however soon after the start the message is cued', () => {
    const box = (scene: ResolvedDiagram, frame: number) => computeDiagramState(scene, frame).nodes.find((n) => n.id === 's2')!;
    const arrow = (scene: ResolvedDiagram, frame: number) => computeDiagramState(scene, frame).edges.find((e) => e.key === 'lb>s2')!;
    // The first word of a scene is 18 frames in: sooner than a message shows its way ahead of itself,
    // so the box comes in from before the first frame, where the hide must not take it away again.
    for (const cue of [0, 1, 5, 18, REVEAL_LEAD - 1, REVEAL_LEAD, 60]) {
      const send: ResolvedDiagram['steps'][number] = {frame: cue, do: 'send', path: ['lb', 's2'], outcome: 'ok'};
      const declaredHidden: ResolvedDiagram = {...visual, nodes: visual.nodes.map((n) => (n.id === 's2' ? {...n, hidden: true} : n)), steps: [send]};
      // The hide says how the scene starts, whether it is listed before the message or after it.
      for (const scene of [hides('s2', [send]), {...visual, steps: [send, {frame: 0, do: 'hide' as const, ids: ['s2']}]}]) {
        // On every frame the box and its arrow do exactly what a box declared hidden does when a message needs it.
        for (const frame of [0, 2, 4, cue, cue + HOP_FRAMES, cue + 40, cue + 200]) {
          expect(box(scene, frame), `cue ${cue}, frame ${frame}`).toEqual(box(declaredHidden, frame));
          expect(arrow(scene, frame), `cue ${cue}, frame ${frame}`).toEqual(arrow(declaredHidden, frame));
        }
        // The message arrives at a box that is there, along an arrow that is drawn, and both stay.
        expect(box(scene, cue + HOP_FRAMES).appear, `cue ${cue}`).toBeGreaterThan(0.9);
        expect(arrow(scene, cue + HOP_FRAMES).draw * arrow(scene, cue + HOP_FRAMES).opacity, `cue ${cue}`).toBeGreaterThan(0.9);
        expect(box(scene, cue + 200).appear, `cue ${cue}`).toBeCloseTo(1, 3);
      }
    }
  });

  it('takes the last word of the show and hide steps cued at the start', () => {
    const appear = (steps: ResolvedDiagram['steps'], frame: number): number => computeDiagramState({...visual, steps}, frame).nodes.find((n) => n.id === 's2')!.appear;
    const show = {frame: 0, do: 'show' as const, ids: ['s2']};
    const hide = {frame: 0, do: 'hide' as const, ids: ['s2']};
    // Shown and then hidden: never there, not even for the few frames a fade would take.
    for (const frame of [0, 1, 2, 4, 8, 60]) expect(appear([show, hide], frame), `frame ${frame}`).toBe(0);
    // Hidden and then shown: it comes in on the first frame.
    expect(appear([hide, show], 0)).toBe(0);
    expect(appear([hide, show], 4)).toBeGreaterThan(0.5);
    expect(appear([hide, show], 60)).toBeCloseTo(1, 3);
  });
});

describe('layoutDiagram: where the tick or cross of a card goes', () => {
  const reach = (MARK.size / 2) * 1.1;
  /** Centre of a card's mark on the stage. */
  const markOf = (layout: ReturnType<typeof layoutDiagram>, id: string): {x: number; y: number} => {
    const box = layout.boxes[id]!;
    return {x: box.cx - box.w / 2 + layout.marks[id]!.x, y: box.cy - box.h / 2 + layout.marks[id]!.y};
  };

  it('is just outside the bottom left corner of the card', () => {
    const layout = layoutDiagram({rows: [['a'], ['b', 'c', 'd']], layout: 'rows'}, STAGE);
    for (const id of ['a', 'c', 'd']) {
      expect(layout.marks[id]!.x).toBe(-MARK.out);
      expect(layout.marks[id]!.y).toBeCloseTo(layout.boxes[id]!.h + MARK.out);
    }
  });

  it('is pulled in, and lowered a little, for a card at the left edge of the stage', () => {
    // A row of four fills the stage: its first box has no room on its left.
    const layout = layoutDiagram({rows: [['a'], ['b', 'c', 'd', 'e']], layout: 'rows'}, STAGE);
    const box = layout.boxes.b!;
    expect(box.cx - box.w / 2).toBeCloseTo(STAGE.x);
    expect(markOf(layout, 'b').x - reach).toBeCloseTo(STAGE.x);
    // Lower than a mark at its corner, so that its top stays under the card's text, which ends 17 px above the border.
    expect(layout.marks.b!.y).toBeGreaterThan(box.h + MARK.out);
    expect(layout.marks.b!.y - MARK.size / 2).toBeGreaterThanOrEqual(box.h - 17);
    for (const id of ['c', 'd', 'e']) expect(layout.marks[id]!.x).toBe(-MARK.out);
  });

  it('never meets the mark of the card beside it, and stays inside the stage, on every layout the schema allows', () => {
    const shapes = [[['a']], [['a', 'b']], [['a', 'b', 'c']], [['a', 'b', 'c', 'd']], [['a'], ['b'], ['c'], ['d']], [['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h']]];
    for (const rows of shapes) {
      for (const kind of ['rows', 'circle'] as const) {
        const layout = layoutDiagram({rows, layout: kind}, STAGE);
        const ids = Object.keys(layout.boxes);
        for (const id of ids) {
          const mark = markOf(layout, id);
          expect(mark.x - reach, `${kind} ${JSON.stringify(rows)} ${id}`).toBeGreaterThanOrEqual(STAGE.x - 0.5);
          expect(mark.x + reach, `${kind} ${JSON.stringify(rows)} ${id}`).toBeLessThanOrEqual(STAGE.x + STAGE.width + 0.5);
          for (const other of ids) {
            if (other === id) continue;
            const theirs = markOf(layout, other);
            expect(Math.hypot(mark.x - theirs.x, mark.y - theirs.y), `${kind} ${JSON.stringify(rows)} ${id}/${other}`).toBeGreaterThan(2 * reach);
          }
        }
      }
    }
  });

  it('moves to the other corner on a circle when an arrow ends on the left one', () => {
    // Eight boxes on a circle, clockwise from the top: b is at the upper right, f straight across at the lower left.
    const rows = [['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h']];
    const alone = layoutDiagram({rows, layout: 'circle'}, STAGE);
    expect(alone.marks.b!.x).toBe(-MARK.out);

    // The chord from b to f leaves b through its bottom edge, right beside the bottom left corner.
    const joined = layoutDiagram({rows, layout: 'circle', edges: [{from: 'b', to: 'f'}]}, STAGE);
    const box = joined.boxes.b!;
    const end = route(box, joined.boxes.f!, 'straight').p0;
    const leftCorner = {x: box.cx - box.w / 2 - MARK.out, y: box.cy + box.h / 2 + MARK.out};
    expect(Math.hypot(end.x - leftCorner.x, end.y - leftCorner.y)).toBeLessThan(reach);
    expect(joined.marks.b!.x).toBeCloseTo(box.w + MARK.out);
    expect(joined.marks.b!.y).toBeCloseTo(box.h + MARK.out);
    // f is entered through its top edge, far from both bottom corners: it keeps the left one.
    expect(joined.marks.f!.x).toBe(-MARK.out);
  });
});

describe('computeDiagramState: a big word ("style 2")', () => {
  const big: ResolvedDiagram = {
    ...visual,
    steps: [
      {frame: 10, do: 'note', text: 'Round robin'},
      {frame: 30, do: 'note', text: '50,000', big: true},
      {frame: 50, do: 'note', text: '99.9%', big: true, color: 'red'},
    ],
  };
  const notes = (frame: number) => computeDiagramState(big, frame).notes;
  const of = (frame: number, text: string) => notes(frame).find((note) => note.text === text);

  it('pops in over 6 frames beside the note in the strip, and leaves 1.2 s later', () => {
    expect(of(29, '50,000')).toBeUndefined();
    expect(of(30, '50,000')!.big!.scale).toBeCloseTo(0.6, 5);
    expect(of(36, '50,000')!.big!.scale).toBeCloseTo(1, 5);
    expect(of(36, '50,000')!.appear).toBe(1);
    // The note under the stage is neither taken down by it nor dimmed by the state: it stands as long as it always did.
    expect(of(36, 'Round robin')!.appear).toBeGreaterThan(0.99);
    expect(of(90, 'Round robin')!.appear).toBeGreaterThan(0.99);
    expect(of(36, 'Round robin')).not.toHaveProperty('big');
    // Another big word takes its place, and the last one leaves 36 frames after it came, over 8.
    expect(of(52, '50,000')!.appear).toBeLessThan(1);
    expect(of(60, '50,000')).toBeUndefined();
    expect(of(50 + 36, '99.9%')!.appear).toBe(1);
    expect(of(50 + 36 + 8, '99.9%')).toBeUndefined();
  });

  it('is written in its own colour, or else in the ink of the look', () => {
    expect(of(36, '50,000')!.color).toBe(theme.text);
    expect(of(56, '99.9%')!.color).toBe(COLOR_HEX.red);
  });

  it('stands in the middle of the stage, as large as it fits up to 160 px', () => {
    for (const stage of [STAGE, STAGE_WITH_CAPTIONS]) {
      for (const text of ['O(1)', '50,000 QPS', 'CONSISTENCY']) {
        const {box, size} = bigWordPlace(text, stage);
        expect(box.cx).toBe(stage.x + stage.width / 2);
        expect(box.cy).toBe(stage.y + stage.height / 2);
        expect(box.w).toBeLessThanOrEqual(stage.width - 2 * BIG_WORD.side + 0.01);
        expect(size).toBeGreaterThanOrEqual(BIG_WORD.least);
        expect(size).toBeLessThanOrEqual(BIG_WORD.most);
      }
      expect(bigWordPlace('O(1)', stage).size).toBe(BIG_WORD.most);
    }
  });
});

describe('computeDiagramState: the moves ("style 2")', () => {
  type Step = ResolvedDiagram['steps'][number];
  // A move as the resolver hands it over: its cue, the word it lands on, and the lead it starts early by.
  const shop = (steps: Step[]): ResolvedDiagram => ({
    type: 'diagram',
    rows: [['you'], ['app'], ['db', 'files']],
    nodes: [
      {id: 'you', kind: 'user', label: 'You'},
      {id: 'app', kind: 'server', label: 'App'},
      {id: 'db', kind: 'database', label: 'Database'},
      {id: 'files', kind: 'tool', label: 'Files', hidden: true},
    ],
    edges: [
      {from: 'you', to: 'app'},
      {from: 'app', to: 'db', dashed: true, label: 'maybe'},
      {from: 'app', to: 'files'},
    ],
    steps,
  });
  const nodeOf = (v: ResolvedDiagram, frame: number, id: string) => computeDiagramState(v, frame).nodes.find((n) => n.id === id)!;
  const edgeOf = (v: ResolvedDiagram, frame: number, key: string) => computeDiagramState(v, frame).edges.find((e) => e.key === key)!;

  it('starts each move early by its own length, never before its scene', () => {
    expect(moveFrames({do: 'drop', frame: 30}, DROP.least)).toEqual({start: 20, land: 30});
    expect(moveFrames({do: 'plug', frame: 60, lead: 12}, PLUG.least)).toEqual({start: 48, land: 60});
    expect(moveFrames({do: 'snap', frame: 90}, SNAP.least)).toEqual({start: 85, land: 90});
    // Cued as the scene starts, it starts with it and lands as soon as it can.
    expect(moveFrames({do: 'drop', frame: 0, lead: 0}, DROP.least)).toEqual({start: 0, land: DROP.least});
    expect(moveFrames({do: 'plug', frame: 4, lead: 4}, PLUG.least)).toEqual({start: 0, land: PLUG.least});
  });

  it('drops a box into place on its word, squashing as it lands, and draws its arrows once it has', () => {
    const v = shop([{frame: 30, do: 'drop', ids: ['files'], lead: 10}]);
    expect(nodeOf(v, 19, 'files').appear).toBe(0);
    expect(nodeOf(v, 19, 'files').drop).toBeUndefined();
    // Whole from the moment it falls, high above its place and fading in.
    expect(nodeOf(v, 20, 'files').appear).toBe(1);
    expect(nodeOf(v, 20, 'files').drop).toEqual({lift: DROP.height, squash: 0, opacity: expect.closeTo(1 / DROP.fade, 5)});
    // Falling faster and faster.
    expect(nodeOf(v, 25, 'files').drop!.lift).toBeGreaterThan(0.7 * DROP.height);
    expect(nodeOf(v, 29, 'files').drop!.lift).toBeLessThan(0.2 * DROP.height);
    expect(edgeOf(v, 29, 'app>files').draw).toBe(0);
    // On the word: down, squashing.
    expect(nodeOf(v, 30, 'files').drop!.lift).toBe(0);
    expect(nodeOf(v, 30, 'files').drop!.squash).toBeGreaterThan(0.5);
    expect(edgeOf(v, 45, 'app>files').draw).toBeGreaterThan(0.9);
    expect(nodeOf(v, 30 + DROP.squash, 'files').drop).toBeUndefined();
    expect(nodeOf(v, 80, 'files').appear).toBe(1);
  });

  it('keeps a box that is still to be dropped off the stage until it falls, and drops nothing that stands there already', () => {
    // A message and a plug on the same word as the drop would each bring the box in early: the drop brings it.
    const same = shop([
      {frame: 30, do: 'drop', ids: ['files'], lead: 10},
      {frame: 30, do: 'send', path: ['app', 'files']},
      {frame: 30, do: 'plug', ids: ['app>files'], lead: 12},
    ]);
    expect(nodeOf(same, 19, 'files').appear).toBe(0);
    expect(nodeOf(same, 20, 'files').drop).toBeDefined();
    const standing = shop([{frame: 30, do: 'drop', ids: ['db'], lead: 10}]);
    for (const frame of [19, 20, 25, 30, 31]) {
      expect(nodeOf(standing, frame, 'db').drop, `${frame}`).toBeUndefined();
      expect(nodeOf(standing, frame, 'db').appear, `${frame}`).toBeGreaterThan(0.9);
    }
    const shown = shop([{frame: 10, do: 'show', ids: ['files']}, {frame: 30, do: 'drop', ids: ['files'], lead: 10}]);
    expect(nodeOf(shown, 20, 'files').drop).toBeUndefined();
  });

  it('grows a plug into its socket, which it reaches on its word, and draws a dashed arrow solid from then', () => {
    const v = shop([{frame: 60, do: 'plug', ids: ['app>db'], lead: 12}]);
    expect(edgeOf(v, 47, 'app>db')).toMatchObject({draw: 1, dashed: true});
    expect(edgeOf(v, 47, 'app>db').plug).toBeUndefined();
    const growing = edgeOf(v, 50, 'app>db');
    expect(growing.dashed).toBe(true);
    expect(growing.plug).toMatchObject({under: true, reverse: false, head: 1, seat: 0});
    expect(growing.plug!.grown).toBeGreaterThan(0);
    expect(edgeOf(v, 58, 'app>db').plug!.grown).toBeGreaterThan(growing.plug!.grown);
    expect(edgeOf(v, 59, 'app>db').plug!.grown).toBeLessThan(1);
    expect(nodeOf(v, 59, 'db').push).toBeUndefined();
    // On the word: seated, solid, with a spark at the socket and a push on the box.
    const seated = edgeOf(v, 60, 'app>db');
    expect(seated).toMatchObject({draw: 1, dashed: false});
    expect(seated.plug).toMatchObject({grown: 1});
    expect(seated.spark).toEqual({at: 1, t: 0, color: COLOR_HEX.amber});
    expect(nodeOf(v, 60, 'db').push).toMatchObject({edge: 'app>db', end: 'to'});
    expect(nodeOf(v, 60, 'db').push!.px).toBeGreaterThan(0);
    expect(nodeOf(v, 60 + PLUG.push.frames, 'db').push).toBeUndefined();
    expect(edgeOf(v, 60 + PLUG.spark, 'app>db').spark).toBeUndefined();
    const settled = edgeOf(v, 60 + Math.max(PLUG.seat + PLUG.head, PLUG.lit), 'app>db');
    expect(settled.plug).toBeUndefined();
    expect(settled.dashed).toBe(false);
  });

  it('plugs in an arrow that is not there yet, bringing it and its boxes, and grows it from either end', () => {
    const v = shop([{frame: 40, do: 'plug', ids: ['files>app'], lead: 12}]);
    expect(nodeOf(v, 27, 'files').appear).toBe(0);
    expect(edgeOf(v, 27, 'app>files').draw).toBe(0);
    const growing = edgeOf(v, 34, 'app>files');
    expect(growing.plug).toMatchObject({under: false, reverse: true});
    expect(growing.draw).toBe(growing.plug!.grown);
    expect(nodeOf(v, 34, 'files').appear).toBeGreaterThan(0);
    expect(edgeOf(v, 40, 'app>files')).toMatchObject({draw: 1, dashed: false});
    expect(edgeOf(v, 40, 'app>files').spark!.at).toBe(0);
    expect(nodeOf(v, 40, 'app').push).toMatchObject({edge: 'app>files', end: 'from'});
  });

  it('strains an arrow and snaps it on its word, red, until a clear mends it', () => {
    const v = shop([
      {frame: 90, do: 'snap', ids: ['you>app'], lead: 5},
      {frame: 120, do: 'clear'},
    ]);
    expect(edgeOf(v, 84, 'you>app').broken).toBeUndefined();
    const straining = edgeOf(v, 87, 'you>app').broken!;
    expect(straining.gap).toBe(0);
    expect(straining.strain).toBeGreaterThan(0);
    expect(edgeOf(v, 89, 'you>app').broken!.gap).toBe(0);
    const snapped = edgeOf(v, 90, 'you>app');
    expect(snapped.broken!.gap).toBeGreaterThan(0);
    expect(snapped.broken!.lit).toBe(1);
    expect(snapped.spark).toEqual({at: 0.5, t: 0, color: theme.fail});
    // Its halves spring out past where they come to rest, and stay apart.
    expect(Math.max(...[91, 92, 93, 94, 95].map((frame) => edgeOf(v, frame, 'you>app').broken!.gap))).toBeGreaterThan(1);
    expect(edgeOf(v, 90 + SNAP.recoil, 'you>app').broken!.gap).toBeCloseTo(1, 5);
    expect(edgeOf(v, 118, 'you>app').broken).toMatchObject({gap: 1, lit: 0});
    expect(edgeOf(v, 124, 'you>app').broken!.gap).toBeLessThan(1);
    expect(edgeOf(v, 120 + SNAP.mend, 'you>app').broken).toBeUndefined();
    expect(edgeOf(v, 200, 'you>app').draw).toBe(1);
  });

  it('mends a snapped arrow with a later plug, and forgets a snap once the arrow is taken off', () => {
    const replugged = shop([
      {frame: 30, do: 'snap', ids: ['app>db'], lead: 5},
      {frame: 60, do: 'plug', ids: ['app>db'], lead: 12},
    ]);
    // Broken until the plug sets off.
    expect(edgeOf(replugged, 47, 'app>db').broken).toBeDefined();
    expect(edgeOf(replugged, 60, 'app>db').broken).toBeUndefined();
    expect(edgeOf(replugged, 60, 'app>db').dashed).toBe(false);
    const hidden = shop([
      {frame: 30, do: 'snap', ids: ['you>app'], lead: 5},
      {frame: 60, do: 'hide', ids: ['you>app']},
      {frame: 90, do: 'show', ids: ['you>app']},
    ]);
    expect(edgeOf(hidden, 45, 'you>app').broken).toBeDefined();
    expect(edgeOf(hidden, 100, 'you>app').broken).toBeUndefined();
  });

  it('grows a plug into a snapped arrow as into a new one: its halves go as the line grows in from its end', () => {
    const v = shop([
      {frame: 30, do: 'snap', ids: ['app>db'], lead: 5},
      {frame: 60, do: 'plug', ids: ['app>db'], lead: 12},
    ]);
    // Half way through the plug: no halves, and the line is as long as the plug has grown it, with its head on it.
    const halfway = edgeOf(v, 54, 'app>db');
    expect(halfway.broken).toBeUndefined();
    expect(halfway.plug).toMatchObject({under: false, head: 1, seat: 0});
    expect(halfway.plug!.grown).toBeGreaterThan(0.3);
    expect(halfway.plug!.grown).toBeLessThan(0.8);
    expect(halfway.draw).toBe(halfway.plug!.grown);
    // Its label is drawn with the line, not held back as a snapped arrow's is.
    expect(edgeOf(v, 58, 'app>db').broken).toBeUndefined();
    expect(edgeOf(v, 48, 'app>db').draw).toBeLessThan(0.1);
    expect(edgeOf(v, 60, 'app>db')).toMatchObject({draw: 1, dashed: false});

    // Plugged back in right after it breaks, the halves are seen to spring apart first; the line is whole where they are.
    const quick = shop([
      {frame: 30, do: 'snap', ids: ['app>db'], lead: 5},
      {frame: 45, do: 'plug', ids: ['app>db'], lead: 12},
    ]);
    for (let frame = 30; frame < 30 + SNAP.recoil; frame++) {
      expect(edgeOf(quick, frame, 'app>db').broken, `${frame}`).toBeDefined();
      expect(edgeOf(quick, frame, 'app>db').draw, `${frame}`).toBe(1);
    }
    expect(edgeOf(quick, 30 + SNAP.recoil, 'app>db').broken).toBeUndefined();
    expect(edgeOf(quick, 30 + SNAP.recoil, 'app>db').draw).toBeLessThan(1);

    // Cleared first, the arrow is whole again, and the plug grows over it as over any arrow.
    const cleared = shop([
      {frame: 30, do: 'snap', ids: ['app>db'], lead: 5},
      {frame: 40, do: 'clear'},
      {frame: 80, do: 'plug', ids: ['app>db'], lead: 12},
    ]);
    expect(edgeOf(cleared, 74, 'app>db').plug).toMatchObject({under: true});
    expect(edgeOf(cleared, 74, 'app>db').draw).toBe(1);
  });
});

describe('computeDiagramState: cargo, a speech bubble and art ("style 2")', () => {
  type Step = ResolvedDiagram['steps'][number];
  const shop = (steps: Step[]): ResolvedDiagram => ({
    type: 'diagram',
    rows: [['you'], ['app'], ['db']],
    nodes: [
      {id: 'you', kind: 'user', label: 'You'},
      {id: 'app', kind: 'server', label: 'App'},
      {id: 'db', kind: 'database', label: 'Database', art: 'usbc'},
    ],
    edges: [
      {from: 'you', to: 'app'},
      {from: 'app', to: 'db'},
    ],
    steps,
  });
  /** Every message seen on its way at any frame: its key, what it travels as and its number. */
  const flown = (steps: Step[]) => {
    const seen = new Map<string, {cargo: string | undefined; n: number | undefined; reply: boolean | undefined}>();
    for (let frame = 0; frame < 200; frame++) {
      for (const packet of computeDiagramState(shop(steps), frame).packets) seen.set(packet.key, {cargo: packet.cargo, n: packet.step?.n, reply: packet.step?.reply});
    }
    return Object.fromEntries(seen);
  };

  it('carries a thing in place of the dot, with no number, and numbers the dots without a gap', () => {
    const request: Step = {frame: 10, do: 'send', path: ['you', 'app']};
    const envelope: Step = {frame: 50, do: 'send', path: ['app', 'db'], cargo: 'envelope'};
    const answer: Step = {frame: 90, do: 'send', path: ['db', 'app']};
    expect(flown([request, envelope, answer])).toEqual({
      '0-0-0': {cargo: undefined, n: 1, reply: false},
      '1-0-0': {cargo: 'envelope', n: undefined, reply: undefined},
      // The answer comes back along the envelope's way: a reply, and the second of the numbered ones.
      '2-0-0': {cargo: undefined, n: 2, reply: true},
    });
    // One dot and one thing: nothing to number.
    expect(flown([request, envelope])['0-0-0']!.n).toBeUndefined();
    // A broadcast takes the thing to each.
    const all = flown([{frame: 10, do: 'broadcast', from: 'app', to: ['you', 'db'], cargo: 'slip'}]);
    expect(Object.values(all).map((packet) => packet.cargo)).toEqual(['slip', 'slip']);
  });

  it('writes the words of a speech bubble as they are said, and keeps it up until they have been read', () => {
    const words = [
      {text: 'Where', after: 0},
      {text: 'is', after: 10},
      {text: 'it', after: 100},
    ];
    const v = shop([{frame: 30, do: 'note', text: 'Where is it', near: 'you', bubble: 'speech', words}]);
    const written = (frame: number) => computeDiagramState(v, frame).notes[0]?.bubble?.words.map((word) => word.appear);
    expect(written(29)).toBeUndefined();
    expect(written(31)![1]).toBe(0);
    expect(written(33)).toEqual([1, 0, 0]);
    expect(written(40)).toEqual([1, 0.25, 0]);
    expect(written(43)).toEqual([1, 1, 0]);
    expect(written(133)).toEqual([1, 1, 1]);
    // A note leaves after 84 frames, but a bubble stays until its last word has been up long enough to read.
    const appear = (frame: number) => computeDiagramState(v, frame).notes[0]?.appear ?? 0;
    expect(appear(30 + 100 + 36)).toBeGreaterThan(0.9);
    expect(appear(30 + 100 + 36 + 10)).toBe(0);
    const note = shop([{frame: 30, do: 'note', text: 'Where is it', near: 'you'}]);
    expect(computeDiagramState(note, 30 + 84 + 10).notes).toEqual([]);
    expect(computeDiagramState(note, 40).notes[0]!.bubble).toBeUndefined();
  });

  it('draws a box as its art says', () => {
    const nodes = computeDiagramState(shop([]), 10).nodes;
    expect(nodes.find((node) => node.id === 'db')!.art).toBe('usbc');
    expect(nodes.find((node) => node.id === 'app')).not.toHaveProperty('art');
  });
});
