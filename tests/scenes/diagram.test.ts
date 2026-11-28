import {describe, expect, it} from 'vitest';
import type {ResolvedDiagram} from '../../src/core/resolve';
import {layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {BURST_STAGGER, HOP_FRAMES, computeDiagramState} from '../../src/video/scenes/diagram/state';
import {STAGE} from '../../src/video/theme';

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
