import fs from 'node:fs';
import path from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {LANGUAGES} from '../../src/core/languages';
import {caseNotesOf, resolveStoryboard, type ResolvedDiagram} from '../../src/core/resolve';
import {storyboardV2Schema, type Storyboard, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard, type Issue} from '../../src/core/validate';
import {brandFor, loadConfig} from '../../src/pipeline/config';
import {sketchHeaderLayout} from '../../src/video/design/sketch/Header';
import {LIT_HEAD, barbs, headLength, headSideReach} from '../../src/video/design/sketch/Wire';
import {badgeBox, fitCardText} from '../../src/video/kit/card';
import {angleOn, arrowHeadCorners, distanceToSegment, route, segmentDistance, type Point} from '../../src/video/kit/geometry';
import {unit} from '../../src/video/kit/seed';
import {LOW_CAPTION_ROWS, HEADER_BOTTOM, lintStoryboard} from '../../src/video/lint';
import {ARROW_HEAD, bubbleBox, bubbleTail, layoutDiagram, noteBox} from '../../src/video/scenes/diagram/layout';
import {HEAD_REACH, headInk, headStrokeEnds, inkDistance} from '../../src/video/scenes/diagram/overlaps';
import {computeDiagramState} from '../../src/video/scenes/diagram/state';
import {TEMPLATES} from '../../src/video/templates';
import {HEADER, STAGE, STAGE_WITH_CAPTIONS, STAGE_LOW_CAPTIONS, applyTemplate, stageFor, tempoOf} from '../../src/video/theme';

type Visual = Storyboard['scenes'][number]['visual'];

/** A two-scene storyboard around one visual, valid apart from whatever the test puts in it. */
const around = (visual: Visual): Storyboard => {
  const result = validateStoryboard({
    schemaVersion: 1,
    topicId: 'lint-probe',
    title: 'Lint Probe',
    scenes: [
      {id: 'a', visual, narration: {en: 'One sentence for the first scene, long enough to give it some time on screen.'}},
      {id: 'b', visual: {type: 'diagram', rows: [['x']], nodes: [{id: 'x', kind: 'box', label: 'End'}]}, narration: {en: 'And a second sentence that closes the probe.'}},
    ],
    youtube: {en: {title: 'Lint probe', description: 'Probe.', tags: [], hashtags: []}},
  });
  if (!result.ok) throw new Error(`probe is not a valid storyboard: ${JSON.stringify(result.issues)}`);
  return result.storyboard;
};

const lint = (visual: Visual): Issue[] => lintStoryboard(around(visual)).filter((issue) => issue.path.startsWith('scenes[0]'));
const errors = (visual: Visual): string[] => lint(visual).filter((issue) => issue.level === 'error').map((issue) => `${issue.path}: ${issue.message}`);
const warnings = (visual: Visual): string[] => lint(visual).filter((issue) => issue.level === 'warning').map((issue) => `${issue.path}: ${issue.message}`);

const tools = ['t1', 't2', 't3', 't4'];
const fourTools = (labels: string[], extra: Partial<Extract<Visual, {type: 'diagram'}>> = {}): Visual => ({
  type: 'diagram',
  rows: [['agent'], tools],
  nodes: [{id: 'agent', kind: 'agent', label: 'Agent'}, ...tools.map((id, index) => ({id, kind: 'tool' as const, label: labels[index]!}))],
  edges: tools.map((id) => ({from: 'agent', to: id})),
  ...extra,
});

const stack: Extract<Visual, {type: 'diagram'}> = {
  type: 'diagram',
  rows: [['user', 'llm'], ['host'], ['tool', 'db']],
  nodes: [
    {id: 'user', kind: 'user', label: 'User'},
    {id: 'llm', kind: 'llm', label: 'LLM'},
    {id: 'host', kind: 'agent', label: 'Host'},
    {id: 'tool', kind: 'tool', label: 'Tool'},
    {id: 'db', kind: 'database', label: 'Orders DB'},
  ],
  edges: [
    {from: 'user', to: 'llm'},
    {from: 'llm', to: 'host'},
    {from: 'host', to: 'tool'},
    {from: 'host', to: 'db'},
  ],
};

describe('lintStoryboard: diagrams', () => {
  it('has nothing to say about a diagram that fits', () => {
    expect(lint(fourTools(['search', 'get_order', 'refund', 'Grader']))).toEqual([]);
  });

  it('reports a label that cannot fit its box, with how long it may be', () => {
    const found = errors(fourTools(['search', 'get_customer_orders'.slice(0, 14), 'refund', 'Grader']));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^scenes\[0\]\.visual\.nodes\[2\]: label "get_customer_o" is too wide for its box/);
    expect(found[0]).toMatch(/about \d+ characters/);
  });

  it('reports a second line that is too long, including one a set step introduces', () => {
    const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
    if (base.type !== 'diagram') throw new Error('expected a diagram');
    const withSub: Visual = {...base, nodes: base.nodes.map((node) => (node.id === 't4' ? {...node, sub: 'pass rate 2 of 3'} : node))};
    expect(errors(withSub).join('\n')).toMatch(/nodes\[4\]: the second line "pass rate 2 of 3" of "Grader" is too long for its box: at most \d+ characters/);
    const viaStep: Visual = {...base, steps: [{at: '@start', do: 'set', id: 't4', sub: 'pass rate 2 of 3'}]};
    expect(errors(viaStep).join('\n')).toMatch(/second line "pass rate 2 of 3"/);
    expect(errors({...base, steps: [{at: '@start', do: 'set', id: 't4', sub: '2 of 3'}]})).toEqual([]);
  });

  it('warns when one long label drags every label of the scene down', () => {
    const found = warnings(fourTools(['search', 'Orchestrator', 'refund', 'Grader']));
    expect(found.join('\n')).toMatch(/every label in this scene is drawn at \d+ px because "Orchestrator" has so little room/);
  });

  it('warns when a label takes two lines beside one that a card could break as well and does not', () => {
    // Episode 21's row of checks: at the size the scene shares, "Schema Check" is too long for a line of its box and is
    // broken alone, while "Value Check" beside it, which could be broken the same way, stays whole.
    const checks = (label: string): Visual => ({
      type: 'diagram',
      rows: [['task', 'llm'], ['name'], ['schema', 'value']],
      nodes: [
        {id: 'task', kind: 'file', label: 'Eval Task', sub: 'refund 42, $30'},
        {id: 'llm', kind: 'llm', label: 'LLM'},
        {id: 'name', kind: 'gateway', label: 'Name Check'},
        {id: 'schema', kind: 'gateway', label, sub: 'level 1'},
        {id: 'value', kind: 'gateway', label: 'Value Check', sub: 'level 2'},
      ],
      edges: [
        {from: 'task', to: 'llm'},
        {from: 'llm', to: 'name'},
        {from: 'name', to: 'schema'},
        {from: 'schema', to: 'value'},
      ],
    });
    expect(warnings(checks('Schema Check'))).toEqual([
      'scenes[0].visual.nodes[3]: "Schema Check" takes two lines while "Value Check" next to it takes one. Shorten it to about 10 characters so it fits on one line too.',
    ]);
    // A label of the length it advises keeps every label of the scene on one line.
    expect(lint(checks('Schema Fit'))).toEqual([]);
  });

  it('says nothing of a label broken alone in its row, or beside labels a card cannot break', () => {
    const balancer = (rows: string[][]): Extract<Visual, {type: 'diagram'}> => ({
      type: 'diagram',
      rows,
      nodes: [
        {id: 'users', kind: 'user', label: 'Users'},
        {id: 'api', kind: 'service', label: 'Orders API'},
        {id: 'lb', kind: 'loadbalancer', label: 'Load Balancer'},
        {id: 's1', kind: 'server', label: 'Server 1'},
        {id: 's2', kind: 'server', label: 'Server 2'},
      ],
    });
    // "Orders API" stays whole in the row above; "Server 1" is never broken, since it would leave "1" alone on a line.
    for (const rows of [[['users', 'api'], ['lb'], ['s1', 's2']], [['users', 'api'], ['lb', 's1', 's2']]]) {
      const visual = balancer(rows);
      const layout = layoutDiagram({...visual, steps: []}, STAGE);
      const box = layout.boxes.lb!;
      expect(fitCardText('Load Balancer', box.w, undefined, {labelMax: layout.labelSize, height: box.h}).label.lines, rows.join(' / ')).toEqual(['Load', 'Balancer']);
      expect(lint(visual), rows.join(' / ')).toEqual([]);
    }
  });

  it('reports boxes that overlap on a crowded circle', () => {
    const ids = Array.from({length: 14}, (_, index) => `n${index}`);
    // On a circle, `rows` only gives the clockwise order; a row still holds at most four ids.
    const circle = (count: number): Visual => ({
      type: 'diagram',
      layout: 'circle',
      rows: [0, 4, 8, 12].map((start) => ids.slice(start, Math.min(count, start + 4))).filter((row) => row.length > 0),
      nodes: ids.slice(0, count).map((id, index) => ({id, kind: 'server', label: `N${index}`})),
    });
    expect(errors(circle(14)).join('\n')).toMatch(/14 boxes do not fit on a circle without overlapping/);
    expect(errors(circle(8))).toEqual([]);
  });

  it('reports a group whose frame is drawn through a box that is not in it', () => {
    const visual: Visual = {
      type: 'diagram',
      rows: [['a'], ['b'], ['c']],
      nodes: [
        {id: 'a', kind: 'server', label: 'A'},
        {id: 'b', kind: 'server', label: 'B'},
        {id: 'c', kind: 'server', label: 'C'},
      ],
      groups: [{id: 'g', label: 'Region', members: ['a', 'c']}],
    };
    expect(errors(visual).join('\n')).toMatch(/groups\[0\]: the frame of group "Region" is drawn through "b", which is not in it/);
    expect(errors({...visual, groups: [{id: 'g', label: 'Region', members: ['a', 'b']}]})).toEqual([]);
  });

  it('warns about the frames of two groups that run into each other, and says how to part them', () => {
    // The review's probe: two groups side by side in a row of three, 44 px apart, which is less than their two paddings.
    const sideBySide: Extract<Visual, {type: 'diagram'}> = {
      type: 'diagram',
      rows: [['src'], ['a', 'b', 'c']],
      nodes: ['src', 'a', 'b', 'c'].map(server),
      edges: [
        {from: 'src', to: 'a'},
        {from: 'src', to: 'b'},
        {from: 'b', to: 'c'},
      ],
      groups: [
        {id: 'g', label: 'AWS', members: ['a', 'b']},
        {id: 'h', label: 'Database', members: ['c']},
      ],
    };
    expect(warnings(sideBySide)).toEqual([
      'scenes[0].visual.groups[1]: the frames of the groups "AWS" and "Database" run into each other. Put a box that is in neither group between them in their row, or give the row fewer boxes.',
    ]);
    // A box that is in neither group between them parts them, and so does a row of two.
    expect(warnings({...sideBySide, rows: [['src'], ['a', 'b', 'x', 'c']], nodes: ['src', 'a', 'b', 'x', 'c'].map(server), edges: [{from: 'b', to: 'x'}, {from: 'x', to: 'c'}]})).toEqual([]);
    expect(warnings({...sideBySide, rows: [['src', 'b'], ['a', 'c']], groups: [{id: 'g', label: 'AWS', members: ['a']}, {id: 'h', label: 'Database', members: ['c']}]})).toEqual([]);

    // One above the other: in four rows the room between two rows is less than a frame's padding and its title.
    const stacked = (rows: string[][]): Extract<Visual, {type: 'diagram'}> => ({
      type: 'diagram',
      rows,
      nodes: rows.flat().map(server),
      groups: [
        {id: 'g', label: 'Edge', members: ['b']},
        {id: 'h', label: 'Core', members: ['c']},
      ],
    });
    expect(warnings(stacked([['a'], ['b'], ['c'], ['d']]))).toEqual([
      'scenes[0].visual.groups[1]: the frames of the groups "Edge" and "Core" run into each other. Put a row of boxes that are in neither group between them, or use fewer rows.',
    ]);
    expect(warnings(stacked([['a'], ['b'], ['c']]))).toEqual([]);

    // A box in two groups is inside two frames, which are then drawn over each other.
    const shared: Visual = {...stacked([['b'], ['c']]), groups: [{id: 'g', label: 'Edge', members: ['b']}, {id: 'h', label: 'Core', members: ['b', 'c']}]};
    expect(warnings(shared)).toEqual(['scenes[0].visual.groups[1]: the frames of the groups "Edge" and "Core" run into each other. A box is drawn inside one frame only: take "b" out of one of them.']);
  });

  it('warns about a group title wider than the group', () => {
    const visual: Visual = {
      type: 'diagram',
      rows: [['a', 'b', 'c', 'd']],
      nodes: ['a', 'b', 'c', 'd'].map((id) => ({id, kind: 'server' as const, label: id.toUpperCase()})),
      groups: [{id: 'g', label: 'Availability zone', members: ['a']}],
    };
    expect(warnings(visual).join('\n')).toMatch(/the title "Availability zone" is wider than the group it names/);
  });

  it('warns about arrow labels drawn on top of each other', () => {
    const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
    if (base.type !== 'diagram') throw new Error('expected a diagram');
    const labelled: Visual = {...base, edges: tools.map((id) => ({from: 'agent', to: id, label: 'tools/call 1'}))};
    expect(warnings(labelled).join('\n')).toMatch(/the arrow labels "tools\/call 1" and "tools\/call 1" are drawn on top of each other/);
    expect(warnings({...base, edges: [{from: 'agent', to: 't1', label: 'call'}, ...tools.slice(1).map((id) => ({from: 'agent', to: id}))]})).toEqual([]);
  });

  it('warns about an arrow label that hides the head of its own arrow, and says how long it may be', () => {
    // The review's probe: two boxes in a row, and a label on the arrow between them.
    const pair = (label: string): Visual => ({
      type: 'diagram',
      rows: [['client', 'server'], ['db']],
      nodes: [
        {id: 'client', kind: 'client', label: 'Client'},
        {id: 'server', kind: 'server', label: 'Server'},
        {id: 'db', kind: 'database', label: 'Database'},
      ],
      edges: [
        {from: 'client', to: 'server', label},
        {from: 'server', to: 'db'},
      ],
    });
    expect(warnings(pair('updates'))).toEqual(['scenes[0].visual.edges[0]: the arrow label "updates" between "client" and "server" hides the head of its arrow. Keep it to 4 characters.']);
    // At that length the point and the front of the head still show which way the arrow goes; one more covers most of it.
    expect(warnings(pair('HTTP'))).toEqual([]);
    expect(warnings(pair('HTTPS'))).toHaveLength(1);
    // Both ways, both heads count.
    const both = pair('HTTPS');
    if (both.type !== 'diagram') throw new Error('expected a diagram');
    expect(warnings({...both, edges: [{from: 'client', to: 'server', label: 'HTTP', both: true}, {from: 'server', to: 'db'}]})).toEqual([]);
    expect(warnings({...both, edges: [{from: 'client', to: 'server', label: 'HTTPS', both: true}, {from: 'server', to: 'db'}]})).toHaveLength(1);

    // Between two of three boxes in a row there is no room for any label: it hides the whole arrow.
    const three = (label: string): Visual => ({
      type: 'diagram',
      rows: [['lb'], ['s1', 's2', 's3']],
      nodes: [{id: 'lb', kind: 'loadbalancer', label: 'Balancer'}, ...['s1', 's2', 's3'].map(server)],
      edges: [{from: 's1', to: 's2', label}],
    });
    const none = 'No label fits on this arrow: leave it off, or say it with a note.';
    expect(warnings(three('ok'))).toEqual([`scenes[0].visual.edges[0]: the arrow label "ok" between "s1" and "s2" hides the head of its arrow. ${none}`]);
    // A longer one lies on the boxes too, and the advice for that is the same.
    expect(warnings(three('ack'))).toEqual([
      `scenes[0].visual.edges[0]: the arrow label "ack" is drawn over the box "s1". ${none}`,
      `scenes[0].visual.edges[0]: the arrow label "ack" between "s1" and "s2" hides the head of its arrow. ${none}`,
    ]);
  });

  it('warns about stored rows and badges that do not fit where they are drawn', () => {
    const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
    if (base.type !== 'diagram') throw new Error('expected a diagram');
    expect(warnings({...base, steps: [{at: '@start', do: 'store', id: 't1', text: 'order 42 refunded'.slice(0, 16)}]}).join('\n')).toMatch(/steps\[0\]: the stored row "order 42 refunde" is wider than the room under "t1"/);
    expect(warnings({...base, steps: [{at: '@start', do: 'store', id: 't1', text: 'run 1 pass'}]})).toEqual([]);
    expect(warnings({...base, steps: [{at: '@start', do: 'badge', id: 't1', text: 'pass'}]})).toEqual([]);
  });

  it('warns about a badge that covers the head of an arrow entering its box, and says how long it may be', () => {
    const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
    if (base.type !== 'diagram') throw new Error('expected a diagram');
    const found = warnings({...base, steps: [{at: '@start', do: 'badge', id: 't2', text: 'wrong tool'}]});
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/steps\[0\]: the badge "wrong tool" on "t2" covers the head of the arrow between it and "agent"\. Keep it to (\d) characters/);
    // The advice is one the author can follow: a badge of that length is accepted, one character more is not.
    const room = Number(/Keep it to (\d) characters/.exec(found[0]!)![1]);
    expect(room).toBeGreaterThanOrEqual(4);
    expect(room).toBeLessThan('wrong tool'.length);
    expect(warnings({...base, steps: [{at: '@start', do: 'badge', id: 't2', text: 'wrong tool'.slice(0, room)}]})).toEqual([]);
    expect(warnings({...base, steps: [{at: '@start', do: 'badge', id: 't2', text: 'wrong tool'.slice(0, room + 1)}]})).toHaveLength(1);
    // Nothing arrives at the top of the first row, so its badge can be long.
    expect(warnings({...base, steps: [{at: '@start', do: 'badge', id: 'agent', text: 'wrong tool'}]})).toEqual([]);
  });

  it('takes the ink of an arrowhead to reach past the sides of its triangle and round its point, never past its back', () => {
    // Every design's heads stay within it: the whiteboard's strokes, gone over bolder while a message is on the arrow,
    // reach their half width and their bow past the sides (Wire.tsx); the first design fills the triangle exactly.
    for (const look of Object.values(TEMPLATES)) {
      if (look.design === 'sketch') {
        expect(headSideReach(look.stroke.width * LIT_HEAD), look.id).toBeLessThanOrEqual(HEAD_REACH);
        expect(headSideReach(look.stroke.width * LIT_HEAD), look.id).toBeGreaterThan(HEAD_REACH - 0.05);
      } else {
        expect(look.stroke.head, look.id).toBeLessThanOrEqual(1);
      }
    }
    // A head pointing down, its point at the origin and its back 16 px above it.
    const corners = arrowHeadCorners({x: 0, y: 0}, 90, ARROW_HEAD);
    const [tip, left] = corners;
    const ink = headInk(corners);
    const inked = (p: Point): boolean => inkDistance(p, p, ink) === 0;
    // Beside a side, out to the reach; round the point, as far; behind the back, not at all, even beside a corner.
    const length = Math.hypot(left.x - tip.x, left.y - tip.y);
    const outward = {x: (left.y - tip.y) / length, y: -(left.x - tip.x) / length};
    const besideSide = (out: number): Point => ({x: (tip.x + left.x) / 2 + outward.x * out, y: (tip.y + left.y) / 2 + outward.y * out});
    expect(outward.x).toBeLessThan(0);
    expect(inked(besideSide(HEAD_REACH - 0.1))).toBe(true);
    expect(inked(besideSide(HEAD_REACH + 0.1))).toBe(false);
    expect(inked({x: 0, y: HEAD_REACH - 0.1})).toBe(true);
    expect(inked({x: 0, y: HEAD_REACH + 0.1})).toBe(false);
    expect(inked({x: left.x - 1, y: left.y + 0.5})).toBe(true);
    expect(inked({x: left.x, y: left.y - 0.5})).toBe(false);
    expect(inked({x: left.x - 1, y: left.y - 0.5})).toBe(false);
  });

  it('counts a badge as over an arrowhead where it covers the ink a design draws past the triangle of the head', () => {
    const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
    if (base.type !== 'diagram') throw new Error('expected a diagram');
    // In a row of four, a badge of five letters keeps less than a pixel clear of the triangle of the head of the
    // arrow into its box: it covers the outer edge of the stroke beside it.
    const layout = layoutDiagram({...base, steps: []}, STAGE);
    const curve = route(layout.boxes.agent!, layout.boxes.t2!, layout.routeStyle);
    const [tip, left, right] = arrowHeadCorners(curve.p1, angleOn(curve, 1), ARROW_HEAD);
    const pill = badgeBox('retry', layout.boxes.t2!);
    const r = pill.h / 2;
    const ends = [{x: pill.cx - (pill.w / 2 - r), y: pill.cy}, {x: pill.cx + (pill.w / 2 - r), y: pill.cy}] as const;
    const clear = Math.min(...[[tip, left], [left, right], [right, tip]].map(([p, q]) => segmentDistance(ends[0], ends[1], p!, q!))) - r;
    expect(clear).toBeGreaterThan(0);
    expect(clear).toBeLessThan(1);
    expect(warnings({...base, steps: [{at: '@start', do: 'badge', id: 't2', text: 'retry'}]})).toEqual([
      'scenes[0].visual.steps[0]: the badge "retry" on "t2" covers the head of the arrow between it and "agent". Keep it to 4 characters, or say it with the box\'s second line.',
    ]);
    expect(warnings({...base, steps: [{at: '@start', do: 'badge', id: 't2', text: 'next'}]})).toEqual([]);
  });

  it('takes the strokes of a whiteboard head to keep inside its triangle, or near the lines from its point to where they end', () => {
    // Every head the whiteboard can draw, black and gone over bolder while a message is on its arrow: each point of
    // its ink is inside the triangle the layout gives the head, or within HEAD_REACH of a line from the point to where
    // its strokes end at the furthest (`headStrokeEnds`). None of it is beside a back corner.
    const insideTriangle = (p: Point, [a, b, c]: readonly [Point, Point, Point]): boolean => {
      const turns = [
        [a, b],
        [b, c],
        [c, a],
      ].map(([from, to]) => Math.sign((to!.x - from!.x) * (p.y - from!.y) - (to!.y - from!.y) * (p.x - from!.x)));
      return !turns.includes(1) || !turns.includes(-1);
    };
    // The ink of a head depends on nothing of its look but the stroke width, so each width is checked once, for every
    // look that draws with it: the dark board takes the whiteboard's strokes, and checking both doubled the time.
    const sketchLooks = Object.values(TEMPLATES).filter((each) => each.design === 'sketch');
    const byWidth = new Map<number, string[]>();
    for (const each of sketchLooks) byWidth.set(each.stroke.width, [...(byWidth.get(each.stroke.width) ?? []), each.id]);
    expect(byWidth.size).toBeGreaterThan(0);
    for (const [width, ids] of byWidth) {
      const look = {id: ids.join(', ')};
      let least = Infinity;
      let worst: {room: number; where: string} | undefined;
      for (let seed = 0; seed < 3000; seed++) {
        const tip = {x: 500, y: 900};
        const angle = 360 * unit(seed, 3);
        const corners = arrowHeadCorners(tip, angle, ARROW_HEAD);
        const ends = headStrokeEnds(corners);
        for (const strokeWidth of [width, width * LIT_HEAD]) {
          for (const {d} of barbs(tip, angle, headLength(width), seed, seed % 3, strokeWidth, width)) {
            const n = d.match(/-?\d*\.?\d+/g)!.map(Number) as [number, number, number, number, number, number];
            for (let k = 0; k <= 40; k++) {
              const [t, u] = [k / 40, 1 - k / 40];
              const p = {x: u * u * n[0] + 2 * u * t * n[2] + t * t * n[4], y: u * u * n[1] + 2 * u * t * n[3] + t * t * n[5]};
              for (let turn = 0; turn < 24; turn++) {
                const a = (turn * Math.PI) / 12;
                const edge = {x: p.x + (Math.cos(a) * strokeWidth) / 2, y: p.y + (Math.sin(a) * strokeWidth) / 2};
                if (insideTriangle(edge, corners)) continue;
                const room = HEAD_REACH - Math.min(...ends.map((end) => distanceToSegment(edge, tip, end)));
                // One expect for the whole sweep: calling it for each of the millions of points made the test slow.
                if (room < -1e-9 && worst === undefined) worst = {room, where: `${look.id} ${strokeWidth} px, seed ${seed}`};
                least = Math.min(least, room);
              }
            }
          }
        }
      }
      expect(worst, worst?.where).toBeUndefined();
      // And that is where they end: the ink of some head comes within a tenth of a pixel of that reach.
      expect(least, look.id).toBeLessThan(0.1);
    }
  });

  it('counts a note as over an arrowhead where its sheet covers the triangle or the ink of a stroke beside it, not beside a back corner', () => {
    // Two boxes over two, and a note about the lower left one whose box ends 2.9 px short of a back corner of the head
    // of the arrow into the box beside it: within the reach of a stroke of a head from its triangle, but beside the
    // back corner, where the strokes end short of the back and the note's sheet is rounded. Drawn, 6 px of board stay
    // between them, so the note is not over the head.
    const note = (text: string): Extract<Visual, {type: 'diagram'}> => ({
      type: 'diagram',
      rows: [
        ['a', 'b'],
        ['c', 'd'],
      ],
      nodes: ['a', 'b', 'c', 'd'].map(server),
      edges: [{from: 'b', to: 'd'}],
      steps: [{at: '@50%', do: 'note', text, near: 'c'}],
    });
    const layout = layoutDiagram({...note('x'), steps: []}, STAGE);
    const box = noteBox('Hot data stays here in memory', layout.boxes.c!, STAGE);
    const curve = route(layout.boxes.b!, layout.boxes.d!, layout.routeStyle);
    const [, left] = arrowHeadCorners(curve.p1, angleOn(curve, 1), ARROW_HEAD);
    expect(left.x - (box.cx + box.w / 2)).toBeGreaterThan(0);
    expect(left.x - (box.cx + box.w / 2)).toBeLessThan(HEAD_REACH);
    expect(warnings(note('Hot data stays here in memory'))).toEqual([]);
    // A note over a corner of the head is over it.
    const over = (near: string, from: string, to: string): string =>
      `scenes[0].visual.steps[0]: the note near "${near}" is drawn over the head of the arrow between ${from === near ? 'it' : `"${from}"`} and ${to === near ? 'it' : `"${to}"`}. Leave out "near", so that the note goes in the strip under the diagram. If it has to stay by a box, pick one with nothing in the space above it: no arrowhead, label, title, badge or stored row.`;
    expect(warnings(note('Hot data stays right here in memory'))).toEqual([over('c', 'b', 'd')]);

    // On a circle of eight, a note about c6 whose box takes in no corner of the head of the arrow from c3 to c7: a
    // corner of the box reaches 0.16 px into the triangle by its side, where the sheet is rounded, and the sheet
    // covers the outer edge of the stroke beside that side, bolder while a message is on the arrow.
    const circle = (text: string): Visual => ({
      type: 'diagram',
      layout: 'circle',
      rows: [
        ['c0', 'c1', 'c2', 'c3'],
        ['c4', 'c5', 'c6', 'c7'],
      ],
      nodes: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'].map(server),
      edges: [{from: 'c3', to: 'c7'}],
      steps: [
        {at: '@40%', do: 'note', text, near: 'c6'},
        {at: '@45%', do: 'send', path: ['c3', 'c7']},
      ],
    });
    const round = layoutDiagram({...(circle('x') as Extract<Visual, {type: 'diagram'}>), steps: []}, STAGE);
    const head = arrowHeadCorners(route(round.boxes.c3!, round.boxes.c7!, round.routeStyle).p1, angleOn(route(round.boxes.c3!, round.boxes.c7!, round.routeStyle), 1), ARROW_HEAD);
    const sheet = noteBox('Vote replica', round.boxes.c6!, STAGE);
    expect(head.some((corner) => Math.abs(corner.x - sheet.cx) <= sheet.w / 2 && Math.abs(corner.y - sheet.cy) <= sheet.h / 2)).toBe(false);
    expect(warnings(circle('Vote replica'))).toEqual([over('c6', 'c3', 'c7')]);
    // Without the arrow there is nothing for it to be over.
    expect(warnings({...(circle('Vote replica') as Extract<Visual, {type: 'diagram'}>), edges: [], steps: [{at: '@40%', do: 'note', text: 'Vote replica', near: 'c6'}]})).toEqual([]);
  });

  it('never advises the length a badge already has, on any row the schema allows', () => {
    for (const count of [1, 2, 3, 4]) {
      const ids = tools.slice(0, count);
      for (const length of [3, 5, 6, 7, 8, 9, 10, 12]) {
        for (const id of ids) {
          const visual: Visual = {
            type: 'diagram',
            rows: [['agent'], ids],
            nodes: [{id: 'agent', kind: 'agent', label: 'Agent'}, ...ids.map((tool) => ({id: tool, kind: 'tool' as const, label: 'Tool'}))],
            edges: ids.map((tool) => ({from: 'agent', to: tool})),
            steps: [{at: '@start', do: 'badge', id, text: 'x'.repeat(length)}],
          };
          for (const warning of warnings(visual).filter((text) => text.includes('covers the head'))) {
            const advised = /Keep it to (\d+) characters/.exec(warning);
            if (advised) expect(Number(advised[1]), `${count} boxes, ${length} characters on ${id}`).toBeLessThan(length);
          }
        }
      }
    }
  });

  it('leaves a badge alone when the arrow under it is never drawn', () => {
    const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
    if (base.type !== 'diagram') throw new Error('expected a diagram');
    const badge = {at: '@start', do: 'badge', id: 't2', text: 'wrong tool'} as const;
    const hidden = base.edges!.map((edge) => (edge.to === 't2' ? {...edge, hidden: true} : edge));
    expect(warnings({...base, edges: hidden, steps: [badge]})).toEqual([]);
    // A message that travels over the hidden arrow draws it.
    expect(warnings({...base, edges: hidden, steps: [badge, {at: '@60%', do: 'send', path: ['agent', 't2']}]}).join('\n')).toMatch(/covers the head of the arrow/);
  });

  it('says when an arrow that leaves a badged box upwards starts under the badge, and how long the badge may be', () => {
    const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
    if (base.type !== 'diagram') throw new Error('expected a diagram');
    const badge = (text: string) => ({at: '@start', do: 'badge', id: 't2', text}) as const;
    const upward = base.edges!.map((edge) => (edge.to === 't2' ? {from: 't2', to: 'agent'} : edge));
    const found = warnings({...base, edges: upward, steps: [badge('wrong tool')]});
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^scenes\[0\]\.visual\.steps\[0\]: the arrow between "t2" and "agent" starts under the badge "wrong tool" on "t2"\. Keep it to (\d) characters, or say it with the box's second line\.$/);
    const room = Number(/Keep it to (\d) characters/.exec(found[0]!)![1]);
    expect(warnings({...base, edges: upward, steps: [badge('wrong tool'.slice(0, room))]})).toEqual([]);
    // With a head at that end too, it is the head the badge covers.
    expect(warnings({...base, edges: upward.map((edge) => (edge.from === 't2' ? {...edge, both: true} : edge)), steps: [badge('wrong tool')]}).join('\n')).toMatch(/covers the head of the arrow between it and "agent"/);
  });


  it('has nothing to say about labelled messages between rows', () => {
    expect(
      lint({
        ...stack,
        steps: [
          {at: '@20%', do: 'send', path: ['llm', 'host'], label: 'pick'},
          {at: '@50%', do: 'send', path: ['host', 'tool'], label: 'tools/call'},
          {at: '@80%', do: 'send', path: ['tool', 'host'], label: 'result'},
        ],
      }),
    ).toEqual([]);
  });

  it('warns about a message label drawn over a box, which is what happens between two boxes of one row', () => {
    const found = warnings({...stack, steps: [{at: '@50%', do: 'send', path: ['user', 'llm'], label: 'hello'}]});
    expect(found).toHaveLength(1);
    // The label rides on the side with more room where the message arrives, which here is over the box it left.
    expect(found[0]).toMatch(/steps\[0\]: the message label "hello" is drawn over the box "(user|llm)" on its way from "user" to "llm"\. A label rides beside its dot/);
    expect(warnings({...stack, steps: [{at: '@50%', do: 'send', path: ['user', 'llm']}]})).toEqual([]);
  });

  it('warns about a message label drawn over the label of an arrow, its own or a neighbour', () => {
    const labelled = {...stack, edges: stack.edges!.map((edge) => (edge.to === 'tool' ? {...edge, label: 'MCP'} : edge))};
    const own = warnings({...labelled, steps: [{at: '@50%', do: 'send', path: ['tool', 'host'], label: 'result'}]});
    expect(own).toHaveLength(1);
    expect(own[0]).toMatch(/steps\[0\]: the message label "result" is drawn over the arrow label "MCP" between "host" and "tool" on its way from "tool" to "host"\. Label the message or the arrow, not both\./);
    // On an arrow that runs straight down, a label of one or two characters is narrower than the gap between a dot and its label.
    const tower = (label: string): Visual => ({
      type: 'diagram',
      rows: [['a'], ['b']],
      nodes: [
        {id: 'a', kind: 'agent', label: 'Host'},
        {id: 'b', kind: 'mcp', label: 'Server'},
      ],
      edges: [{from: 'a', to: 'b', label}],
      steps: [{at: '@50%', do: 'send', path: ['a', 'b'], label: 'tools/call'}],
    });
    expect(warnings(tower('A'))).toEqual([]);
    expect(warnings(tower('MCP'))).toHaveLength(1);
    // The message on the arrow next to it rides towards the labelled one.
    const neighbour = warnings({...labelled, steps: [{at: '@50%', do: 'send', path: ['host', 'db'], label: 'run_query now'}]});
    expect(neighbour.join('\n')).toMatch(/the message label "run_query now" is drawn over the arrow label "MCP"/);
  });

  it('knows when a badge is in the way of a message label: only while both are on screen', () => {
    const send: {do: 'send'; path: string[]; label: string} = {do: 'send', path: ['host', 'tool'], label: 'tools/call'};
    const badge: {do: 'badge'; id: string; text: string} = {do: 'badge', id: 'tool', text: 'slow'};
    const early = warnings({...stack, steps: [{at: '@20%', ...badge}, {at: '@60%', ...send}]});
    expect(early).toHaveLength(1);
    expect(early[0]).toMatch(/steps\[1\]: the message label "tools\/call" is drawn over the badge "slow" on "tool" on its way from "host" to "tool"\. Set the badge from a later cue/);
    // The same badge set once the message has landed is not in its way.
    expect(warnings({...stack, steps: [{at: '@20%', ...send}, {at: '@60%', ...badge}]})).toEqual([]);
  });

  it('warns about two message labels drawn over each other', () => {
    const found = warnings({
      ...stack,
      steps: [
        {at: '@50%', do: 'send', path: ['host', 'tool'], label: 'tools/call'},
        {at: '@50%', do: 'send', path: ['host', 'db'], label: 'run_query'},
      ],
    });
    expect(found.join('\n')).toMatch(/steps\[0\]: the message label "tools\/call" is drawn over the message label "run_query"/);
    expect(found.join('\n')).toMatch(/Label only one of the two messages, or send them from different cues\./);
  });

  it('warns about an arrow that runs behind a box', () => {
    const row: Visual = {
      type: 'diagram',
      rows: [['a', 'b', 'c']],
      nodes: ['a', 'b', 'c'].map((id) => ({id, kind: 'server' as const, label: `Node ${id}`})),
      edges: [
        {from: 'a', to: 'b'},
        {from: 'a', to: 'c'},
      ],
    };
    const found = warnings(row);
    expect(found).toEqual(['scenes[0].visual.edges[1]: the arrow between "a" and "c" runs behind the box "b". Join boxes that are next to each other in one row, or roughly one above the other in neighbouring rows.']);
  });

  it('warns about an arrow drawn through the title of a group, and about a note placed on an arrow', () => {
    const grouped: Visual = {...stack, groups: [{id: 'servers', label: 'MCP servers here', members: ['tool', 'db']}]};
    expect(warnings(grouped).join('\n')).toMatch(/groups\[0\]: the arrow between "host" and "tool" is drawn through the title "MCP servers here" of its group/);
    expect(warnings({...stack, groups: [{id: 'servers', label: 'MCP', members: ['tool', 'db']}]})).toEqual([]);

    const noted = warnings({...stack, steps: [{at: '@50%', do: 'note', text: 'Single point of failure', near: 'host'}]});
    expect(noted).toHaveLength(1);
    expect(noted[0]).toMatch(/steps\[0\]: the note near "host" is drawn over the head of the arrow between it and "llm"\. Leave out "near"/);
    // Nothing enters a box of the first row from above.
    expect(warnings({...stack, steps: [{at: '@50%', do: 'note', text: 'Single point of failure', near: 'user'}]})).toEqual([]);
    expect(warnings({...stack, steps: [{at: '@50%', do: 'note', text: 'Single point of failure'}]})).toEqual([]);
  });
});

type Narration = {en: string; hi?: string};

const LONG = 'One sentence for the first scene, long enough to give it some time on screen.';

/** A storyboard of these scenes and a closing one, in English and, when the first scene has it, in Hindi. */
const story = (scenes: Array<{visual: Visual; narration?: Narration}>): Storyboard => {
  const hindi = scenes[0]?.narration?.hi !== undefined;
  const result = validateStoryboard({
    schemaVersion: 1,
    topicId: 'lint-probe',
    title: 'Lint Probe',
    scenes: [
      ...scenes.map((scene, index) => ({id: `s${index}`, visual: scene.visual, narration: scene.narration ?? {en: LONG}})),
      {
        id: 'end',
        visual: {type: 'diagram', rows: [['x']], nodes: [{id: 'x', kind: 'box', label: 'End'}]},
        narration: {en: 'And a second sentence that closes the probe.', ...(hindi ? {hi: 'और एक आख़िरी वाक्य, जो इसे ख़त्म करता है।'} : {})},
      },
    ],
    youtube: {en: {title: 'Lint probe', description: 'Probe.', tags: [], hashtags: []}, ...(hindi ? {hi: {title: 'Lint probe', description: 'Probe.', tags: [], hashtags: []}} : {})},
  });
  if (!result.ok) throw new Error(`probe is not a valid storyboard: ${JSON.stringify(result.issues)}`);
  return result.storyboard;
};

/** What the lint says about one scene of a storyboard, path first. */
const said = (board: Storyboard, scene = 0, options = {}): string[] =>
  lintStoryboard(board, options)
    .filter((issue) => issue.path.startsWith(`scenes[${scene}]`))
    .map((issue) => `${issue.path}: ${issue.message}`);

const server = (id: string) => ({id, kind: 'server' as const, label: id.toUpperCase()});

describe('lintStoryboard: what is drawn over what, as the scene is played', () => {
  const services: Extract<Visual, {type: 'diagram'}> = {
    type: 'diagram',
    rows: [
      ['web', 'app', 'cli'],
      ['auth', 'orders', 'search'],
    ],
    nodes: [
      {id: 'web', kind: 'client', label: 'Web'},
      {id: 'app', kind: 'mobile', label: 'App'},
      {id: 'cli', kind: 'client', label: 'CLI'},
      {id: 'auth', kind: 'service', label: 'Auth'},
      {id: 'orders', kind: 'service', label: 'Orders'},
      {id: 'search', kind: 'service', label: 'Search'},
    ],
    edges: [
      {from: 'app', to: 'auth'},
      {from: 'app', to: 'orders', label: 'gRPC'},
      {from: 'app', to: 'search', label: 'REST'},
      {from: 'orders', to: 'search'},
    ],
  };

  it('plays the first scene with its boxes in from the first frame, so a message at "@start" is checked like any other', () => {
    // The seventh box pops in last but one, while the message from it is already on its way.
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const eight: Visual = {type: 'diagram', rows: [ids.slice(0, 4), ids.slice(4)], nodes: ids.map(server), edges: [{from: 'g', to: 'h'}]};
    const at = (cue: string): string[] => said(story([{visual: {...eight, steps: [{at: cue, do: 'send', path: ['g', 'h'], label: 'sync'}]}}]));
    expect(at('@start')).toEqual([
      'scenes[0].visual.steps[0]: the message label "sync" is drawn over the box "g" on its way from "g" to "h". A label rides beside its dot, so it only has room between two neighbouring rows, on an arrow from a box to one roughly below or above it. Send this message without a label, or say it with a note.',
    ]);
    expect(at('@50%')).toEqual(at('@start'));
  });

  it('plays a carried scene from before its first frame, with its arrows standing, so a message at "@start" is checked like any other', () => {
    const at = (cue: string): string[] => said(story([{visual: services}, {visual: {...services, steps: [{at: cue, do: 'send', path: ['app', 'orders'], label: 'order 42'}]}}]), 1);
    const advice = 'Label the message or the arrow, not both.';
    expect(at('@start')).toEqual([
      `scenes[1].visual.steps[0]: the message label "order 42" is drawn over the arrow label "gRPC" between "app" and "orders" on its way from "app" to "orders". ${advice}`,
      `scenes[1].visual.steps[0]: the message label "order 42" is drawn over the arrow label "REST" between "app" and "search" on its way from "app" to "orders". ${advice}`,
    ]);
    expect(at('@60%')).toEqual(at('@start'));
  });

  it('plays every scene in every language the storyboard has, and names the languages a warning holds in when not all', () => {
    const visual: Visual = {
      type: 'diagram',
      rows: [['client'], ['server']],
      nodes: [
        {id: 'client', kind: 'client', label: 'Client'},
        {id: 'server', kind: 'server', label: 'Server'},
      ],
      edges: [{from: 'client', to: 'server'}],
      steps: [
        {at: 'send', do: 'send', path: ['client', 'server'], label: 'GET /cart'},
        {at: 'busy', do: 'badge', id: 'server', text: 'busy', color: 'amber'},
      ],
    };
    // Hindi says "busy" right after "GET": the badge pops up while the message is still on its way.
    const board = story([
      {
        visual,
        narration: {
          en: 'Here is a client above one server. The client {send}sends a GET to the {busy}busy server, and then it waits a long while for the answer to come back up.',
          hi: 'यहाँ एक client है और उसके नीचे एक server है। Client एक {send}GET {busy}busy server को भेजता है, और फिर जवाब आने का काफ़ी देर इंतज़ार करता है।',
        },
      },
    ]);
    const fact = 'scenes[0].visual.steps[0]: the message label "GET /cart" is drawn over the badge "busy" on "server" on its way from "client" to "server"';
    const advice = 'Set the badge from a later cue, once the message has arrived, or send the message without a label.';
    expect(said(board)).toEqual([`${fact} (in Hindi). ${advice}`]);
    // Given the timing of one language, such as that of a recorded take, it plays that language alone.
    expect(said(board, 0, {timing: estimateTiming(board, 'en')})).toEqual([]);
    expect(said(board, 0, {timing: estimateTiming(board, 'hi')})).toEqual([`${fact}. ${advice}`]);
  });

  it('says nothing about two things the layout puts together but that are never on screen together', () => {
    // The guide's way to prepare a picture for the next scene: the box that comes later is declared hidden.
    const direct: Visual = {
      type: 'diagram',
      rows: [['app'], ['cache'], ['db']],
      nodes: [
        {id: 'app', kind: 'server', label: 'App'},
        {id: 'cache', kind: 'cache', label: 'Cache', hidden: true},
        {id: 'db', kind: 'database', label: 'Orders DB'},
      ],
      edges: [
        {from: 'app', to: 'db'},
        {from: 'app', to: 'cache', hidden: true},
        {from: 'cache', to: 'db', hidden: true},
      ],
      steps: [{at: '@40%', do: 'send', path: ['app', 'db'], count: 3}],
    };
    if (direct.type !== 'diagram') throw new Error('expected a diagram');
    const cached: Visual = {
      ...direct,
      nodes: direct.nodes.map(({hidden: _, ...node}) => node),
      edges: [
        {from: 'app', to: 'db', hidden: true},
        {from: 'app', to: 'cache'},
        {from: 'cache', to: 'db'},
      ],
      steps: [{at: '@40%', do: 'send', path: ['app', 'cache', 'db']}],
    };
    expect(lintStoryboard(story([{visual: direct}, {visual: cached}]))).toEqual([]);
    // With the cache shown, the direct arrow does run behind it.
    expect(warnings({...direct, nodes: direct.nodes.map(({hidden: _, ...node}) => node)})).toEqual([
      'scenes[0].visual.edges[0]: the arrow between "app" and "db" runs behind the box "cache". Join boxes that are next to each other in one row, or roughly one above the other in neighbouring rows.',
    ]);

    // An arrow hidden as the scene starts.
    const row: Visual = {type: 'diagram', rows: [['a', 'b', 'c']], nodes: ['a', 'b', 'c'].map(server), edges: [{from: 'a', to: 'c'}]};
    expect(warnings({...row, steps: [{at: '@start', do: 'hide', ids: ['a>c']}]})).toEqual([]);

    // A badge taken off before the arrow under it is shown.
    const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
    if (base.type !== 'diagram') throw new Error('expected a diagram');
    const hidden = base.edges!.map((edge) => (edge.to === 't2' ? {...edge, hidden: true} : edge));
    const badge = {at: '@start', do: 'badge', id: 't2', text: 'wrong tool'} as const;
    expect(warnings({...base, edges: hidden, steps: [badge, {at: '@30%', do: 'badge', id: 't2', text: ''}, {at: '@80%', do: 'show', ids: ['agent>t2']}]})).toEqual([]);
    expect(warnings({...base, edges: hidden, steps: [badge, {at: '@80%', do: 'show', ids: ['agent>t2']}]}).join('\n')).toMatch(/covers the head of the arrow/);

    // A group that is never shown, and a note that is gone before the arrow under it is drawn.
    expect(warnings({...stack, groups: [{id: 'servers', label: 'MCP servers here', members: ['tool', 'db'], hidden: true}]})).toEqual([]);
    const late = {...stack, edges: stack.edges!.map((edge) => (edge.to === 'host' ? {...edge, hidden: true} : edge))};
    expect(warnings({...late, steps: [{at: '@5%', do: 'note', text: 'Single point of failure', near: 'host'}, {at: '@95%', do: 'show', ids: ['llm>host']}]})).toEqual([]);
  });

  it('measures a badge against the arrowhead as both are drawn, so a badge clear of the head is not reported', () => {
    // One box above two: each badge stands about 10 px clear of the head of the arrow into its box.
    const diamond: Visual = {
      type: 'diagram',
      rows: [['a'], ['b', 'c'], ['d']],
      nodes: ['a', 'b', 'c', 'd'].map(server),
      edges: [
        {from: 'a', to: 'b'},
        {from: 'a', to: 'c'},
      ],
      steps: [
        {at: '@start', do: 'badge', id: 'b', text: 'primary'},
        {at: '@start', do: 'badge', id: 'c', text: 'primary'},
      ],
    };
    expect(warnings(diamond)).toEqual([]);
  });

  it('says a badge crowds an arrow when it only reaches it while its box is drawn larger, and how long it may be then', () => {
    const tight: Extract<Visual, {type: 'diagram'}> = {
      type: 'diagram',
      rows: [['a1', 'b1'], ['c1', 'd1'], ['e1'], ['f1']],
      nodes: ['a1', 'b1', 'c1', 'd1', 'e1', 'f1'].map(server),
      edges: [
        {from: 'b1', to: 'c1'},
        {from: 'c1', to: 'e1'},
        {from: 'd1', to: 'e1'},
        {from: 'e1', to: 'f1'},
      ],
    };
    const badge = (text: string) => ({at: '@start', do: 'badge', id: 'c1', text}) as const;
    // A ping swells the box for a moment; a highlight never does.
    const ping = {at: '@40%', do: 'pulse' as const, ids: ['c1']};
    const glow = {at: '@40%', do: 'highlight' as const, ids: ['c1']};
    expect(warnings({...tight, steps: [badge('leader')]})).toEqual([]);
    expect(warnings({...tight, steps: [badge('leader'), glow]})).toEqual([]);
    const found = warnings({...tight, steps: [badge('leader'), ping]});
    expect(found).toHaveLength(1);
    // What is drawn over what is said first; how far the box takes the badge, and what draws it larger, explain it.
    expect(found[0]).toMatch(
      /^scenes\[0\]\.visual\.steps\[0\]: the badge "leader" on "c1" crowds the arrow between it and "b1": it covers its line just behind the head while the box is drawn a little larger, as it is for a moment when a pulse step pings it\. Keep it to (\d) characters, or say it with the box's second line\.$/,
    );
    const room = Number(/Keep it to (\d) characters/.exec(found[0]!)![1]);
    expect(warnings({...tight, steps: [badge('leader'.slice(0, room)), ping]})).toEqual([]);
  });

  it('names what draws the box of a crowding badge larger, so that the author can find the step', () => {
    const tight: Extract<Visual, {type: 'diagram'}> = {
      type: 'diagram',
      rows: [['a1', 'b1'], ['c1', 'd1'], ['e1'], ['f1']],
      nodes: ['a1', 'b1', 'c1', 'd1', 'e1', 'f1'].map(server),
      edges: [
        {from: 'b1', to: 'c1'},
        {from: 'c1', to: 'e1'},
        {from: 'd1', to: 'e1'},
        {from: 'e1', to: 'f1'},
      ],
    };
    const badge = {at: '@start', do: 'badge', id: 'c1', text: 'leader'} as const;
    const why = (...steps: NonNullable<Extract<Visual, {type: 'diagram'}>['steps']>): string[] =>
      warnings({...tight, steps: [badge, ...steps]}).map((warning) => /as it is for a moment (when .*?)\. Keep it/.exec(warning)?.[1] ?? warning);
    expect(why({at: '@40%', do: 'send', path: ['b1', 'c1']})).toEqual(['when a message reaches it']);
    expect(why({at: '@30%', do: 'fail', ids: ['c1']}, {at: '@60%', do: 'recover', ids: ['c1']})).toEqual(['when a recover step brings it back up']);
    expect(why({at: '@40%', do: 'set', id: 'c1', color: 'amber'})).toEqual(['when a set step changes it']);
    // A fail alone draws nothing larger, and two moments are both named.
    expect(why({at: '@30%', do: 'fail', ids: ['c1']})).toEqual([]);
    expect(why({at: '@30%', do: 'pulse', ids: ['c1']}, {at: '@70%', do: 'send', path: ['b1', 'c1']})).toEqual(['when a message reaches it and when a pulse step pings it']);
  });

  it('says a crowding badge once on a board in several languages, with what draws its box larger in any of them', () => {
    // The review's board: Hindi says "leader" right after the message is sent, so the badge is up when the message
    // lands; English says it long after. Both ping the box later.
    const board = story([
      {
        visual: {
          type: 'diagram',
          rows: [['a1', 'b1'], ['c1', 'd1'], ['e1'], ['f1']],
          nodes: ['a1', 'b1', 'c1', 'd1', 'e1', 'f1'].map(server),
          edges: [
            {from: 'b1', to: 'c1'},
            {from: 'c1', to: 'e1'},
            {from: 'd1', to: 'e1'},
            {from: 'e1', to: 'f1'},
          ],
          steps: [
            {at: 'go', do: 'send', path: ['b1', 'c1']},
            {at: 'mark', do: 'badge', id: 'c1', text: 'leader'},
            {at: 'ping', do: 'pulse', ids: ['c1']},
          ],
        },
        narration: {
          en: 'B1 {go}sends its log to C1, and a long while later, after a good many more words in this sentence, C1 is {mark}marked as the leader, and then, after a few more words, it is {ping}pinged.',
          hi: 'B1 अपना log C1 को भेजता है {go}और {mark}C1 leader बन जाता है, फिर बहुत देर बाद, कई और शब्दों के बाद, उसे {ping}ping किया जाता है।',
        },
      },
    ]);
    const crowds = 'scenes[0].visual.steps[1]: the badge "leader" on "c1" crowds the arrow between it and "b1": it covers its line just behind the head while the box is drawn a little larger, as it is for a moment';
    const advice = "Keep it to 4 characters, or say it with the box's second line.";
    // Each language alone tells it its own way.
    expect(said(board, 0, {timing: estimateTiming(board, 'en')})).toEqual([`${crowds} when a pulse step pings it. ${advice}`]);
    expect(said(board, 0, {timing: estimateTiming(board, 'hi')})).toEqual([`${crowds} when a message reaches it and when a pulse step pings it. ${advice}`]);
    // Together they are one problem, said once, true in both: it holds in every language, so none is named.
    expect(said(board)).toEqual([`${crowds} when a message reaches it and when a pulse step pings it. ${advice}`]);
  });

  it('warns about a stored row that hides the head of an arrow, and says how many rows leave it', () => {
    // The review's probe: four rows, two rows stored under the cache, and the arrow from the cache to the database.
    const tower = (stored: number, edges: Array<{from: string; to: string; both?: boolean}>, rows = [['app'], ['cache'], ['db'], ['disk']]): Visual => ({
      type: 'diagram',
      rows,
      nodes: (
        [
          {id: 'app', kind: 'server', label: 'App'},
          {id: 'cache', kind: 'cache', label: 'Session Cache'},
          {id: 'db', kind: 'database', label: 'Users DB'},
          {id: 'disk', kind: 'storage', label: 'Disk'},
        ] as const
      ).filter((node) => rows.flat().includes(node.id)),
      edges,
      steps: ['sess:41 Mia', 'sess:42 Raj'].slice(0, stored).map((text) => ({at: '@start', do: 'store' as const, id: 'cache', text})),
    });
    const down = [{from: 'app', to: 'cache'}, {from: 'cache', to: 'db'}, {from: 'db', to: 'disk'}];
    expect(warnings(tower(2, down))).toEqual([
      'scenes[0].visual.steps[1]: the stored row "sess:42 Raj" under "cache" hides the head of the arrow between "cache" and "db". Keep to 1 stored row under "cache", or store them under a box in the bottom row, which no arrow enters from below.',
    ]);
    // One row leaves the head of that arrow to show, and so do two in three rows, which stand further apart.
    expect(warnings(tower(1, down))).toEqual([]);
    expect(warnings(tower(2, down.slice(0, 2), [['app'], ['cache'], ['db']]))).toEqual([]);
    // An arrow that comes up into the box ends under its first row, and one that points both ways has a head there too.
    const advice = 'Store the rows under a box in the bottom row, which no arrow enters from below.';
    expect(warnings(tower(1, [{from: 'app', to: 'cache'}, {from: 'db', to: 'cache'}], [['app'], ['cache'], ['db']]))).toEqual([
      `scenes[0].visual.steps[0]: the stored row "sess:41 Mia" under "cache" hides the head of the arrow between "db" and "cache". ${advice}`,
    ]);
    expect(warnings(tower(1, [{from: 'app', to: 'cache'}, {from: 'cache', to: 'db', both: true}], [['app'], ['cache'], ['db']]))).toEqual([
      `scenes[0].visual.steps[0]: the stored row "sess:41 Mia" under "cache" hides the head of the arrow between "cache" and "db". ${advice}`,
    ]);
    // Under the bottom row nothing comes in from below, and an arrow that is never shown has no head to hide.
    expect(warnings(tower(2, [{from: 'app', to: 'db'}, {from: 'db', to: 'cache'}], [['app'], ['db'], ['cache']]))).toEqual([]);
    expect(warnings(tower(2, down.map((edge) => (edge.to === 'db' ? {...edge, hidden: true} : edge))))).toEqual([]);
  });

  it('warns about a stored row that hides the head of an arrow only while its box swells, and names what swells it', () => {
    // The review's probe: three rows, two jobs stored under the queue, and a message from the API landing on it. A
    // row is drawn with its box, so while the box swells the second row hangs lower, over the head of the arrow down.
    const queue = (stored: number, ...steps: NonNullable<Extract<Visual, {type: 'diagram'}>['steps']>): Visual => ({
      type: 'diagram',
      rows: [['p'], ['q'], ['r']],
      nodes: [
        {id: 'p', kind: 'server', label: 'API'},
        {id: 'q', kind: 'server', label: 'Queue'},
        {id: 'r', kind: 'server', label: 'Worker'},
      ],
      edges: [
        {from: 'p', to: 'q'},
        {from: 'q', to: 'r'},
      ],
      steps: [...['job 17', 'job 18'].slice(0, stored).map((text) => ({at: '@start', do: 'store' as const, id: 'q', text})), ...steps],
    });
    const lands = {at: '@40%', do: 'send' as const, path: ['p', 'q']};
    expect(warnings(queue(2, lands))).toEqual([
      'scenes[0].visual.steps[1]: the stored row "job 18" under "q" crowds the head of the arrow between "q" and "r": it hides the head while "q" is drawn a little larger, as it is for a moment when a message reaches it. Keep to 1 stored row under "q", or store them under a box in the bottom row, which no arrow enters from below.',
    ]);
    // At rest the head shows, and the advice works: with one row it shows while the box swells too.
    expect(warnings(queue(2))).toEqual([]);
    expect(warnings(queue(1, lands))).toEqual([]);
    // Whatever swells the box is named; a message that only leaves it swells nothing there.
    expect(warnings(queue(2, {at: '@40%', do: 'pulse', ids: ['q']})).join('\n')).toMatch(/hides the head while "q" is drawn a little larger, as it is for a moment when a pulse step pings it\./);
    expect(warnings(queue(2, {at: '@40%', do: 'set', id: 'q', color: 'amber'})).join('\n')).toMatch(/hides the head while "q" is drawn a little larger, as it is for a moment when a set step changes it\./);
    expect(warnings(queue(2, {at: '@40%', do: 'send', path: ['q', 'r']}))).toEqual([]);
  });

  it('says once for a box and an arrow that its rows hide the head while the box swells, however many rows do it', () => {
    // The review's probe: three jobs stored under the queue one after another, two of them shown, and a message landing
    // after each new one. "job 18" and then "job 19" hang second under the queue while it swells: one problem, said
    // once for the box and the arrow, as a head the rows hide at rest is, naming the first row that did it.
    const steps: NonNullable<Extract<Visual, {type: 'diagram'}>['steps']> = [
      {at: '@start', do: 'store', id: 'q', text: 'job 17'},
      {at: '@10%', do: 'store', id: 'q', text: 'job 18'},
      {at: '@30%', do: 'send', path: ['p', 'q']},
      {at: '@50%', do: 'store', id: 'q', text: 'job 19'},
      {at: '@70%', do: 'send', path: ['p', 'q']},
    ];
    const visual: Visual = {
      type: 'diagram',
      rows: [['p'], ['q'], ['r']],
      nodes: [
        {id: 'p', kind: 'server', label: 'API'},
        {id: 'q', kind: 'server', label: 'Queue'},
        {id: 'r', kind: 'server', label: 'Worker'},
      ],
      edges: [
        {from: 'p', to: 'q'},
        {from: 'q', to: 'r'},
      ],
      steps,
    };
    expect(warnings(visual)).toEqual([
      'scenes[0].visual.steps[1]: the stored row "job 18" under "q" crowds the head of the arrow between "q" and "r": it hides the head while "q" is drawn a little larger, as it is for a moment when a message reaches it. Keep to 1 stored row under "q", or store them under a box in the bottom row, which no arrow enters from below.',
    ]);
    // Listed in another order, the first row the author listed is named, whichever came first on screen.
    expect(warnings({...visual, steps: [steps[0]!, steps[3]!, steps[2]!, steps[1]!, steps[4]!]})).toEqual([
      expect.stringMatching(/^scenes\[0\]\.visual\.steps\[1\]: the stored row "job 19" under "q" crowds the head of the arrow between "q" and "r": .* Keep to 1 stored row under "q"/),
    ]);
  });

  it('says when a box drawn larger reaches a message label passing it, and what to move', () => {
    // Two rows of the largest boxes; the server is told of its new tool as the request for its tools comes down.
    const pair = (...steps: NonNullable<Extract<Visual, {type: 'diagram'}>['steps']>): Visual => ({
      type: 'diagram',
      rows: [['c2'], ['db']],
      nodes: [
        {id: 'c2', kind: 'mcp', label: 'Client 2'},
        {id: 'db', kind: 'mcp', label: 'Database', sub: 'MCP server'},
      ],
      edges: [{from: 'c2', to: 'db', both: true}],
      steps: [{at: '@40%', do: 'send', path: ['c2', 'db'], label: 'tools/list'}, ...steps],
    });
    const crowds = 'scenes[0].visual.steps[0]: the message label "tools/list" crowds the box "db": on its way from "c2" to "db" it is drawn over the edge of it while the box is drawn a little larger, as it is for a moment';
    expect(warnings(pair({at: '@40%', do: 'set', id: 'db', sub: 'run_query'}))).toEqual([
      `${crowds} when a set step changes it. Cue the set step that changes it about a second before or after this message, or send this message without a label.`,
    ]);
    expect(warnings(pair({at: '@40%', do: 'set', id: 'db', sub: 'run_query'}, {at: '@40%', do: 'pulse', ids: ['db']}))).toEqual([
      `${crowds} when a pulse step pings it and when a set step changes it. Cue the pulse step that pings it or the set step that changes it about a second before or after this message, or send this message without a label.`,
    ]);
    // The advice works: a second later the box swells after the message has landed. A ping alone stays within a touch.
    expect(warnings(pair({at: '@70%', do: 'set', id: 'db', sub: 'run_query'}))).toEqual([]);
    expect(warnings(pair({at: '@40%', do: 'pulse', ids: ['db']}))).toEqual([]);
  });

  it('never blames a message for its own landing: the box it reaches swells once its label is gone', () => {
    // The state functions: a message is drawn, label and all, until the frame it arrives; its box swells from then on.
    const visual: ResolvedDiagram = {
      type: 'diagram',
      rows: [['a'], ['b'], ['c']],
      nodes: ['a', 'b', 'c'].map(server),
      edges: [
        {from: 'a', to: 'b'},
        {from: 'b', to: 'c'},
      ],
      steps: [{do: 'send', path: ['a', 'b', 'c'], label: 'req 1', frame: 30}],
    };
    // With the time a hop takes, and hurried to land before the scene ends.
    for (const sceneFrames of [undefined, 52]) {
      let landed = 0;
      for (let frame = 0; frame < 120; frame++) {
        const state = computeDiagramState(visual, frame, {sceneFrames});
        const pulse = (id: string): number => state.nodes.find((node) => node.id === id)!.pulse;
        for (const packet of state.packets.filter((each) => each.label)) expect(pulse(packet.to), `frame ${frame}`).toBe(0);
        const before = computeDiagramState(visual, frame - 1, {sceneFrames}).packets.find((each) => each.to === 'c');
        if (before && !state.packets.some((each) => each.to === 'c') && pulse('c') > 0) landed++;
      }
      // And it does swell, on the very frame the message is gone.
      expect(landed, String(sceneFrames)).toBe(1);
    }

    // So the label is never crowded by the box it reaches. Leaving the box it landed on for the next hop, it is,
    // but by no more than a touch, even next to the tallest box a storyboard can ask for: a label so wide that it
    // takes two lines at the largest size, a second line and the largest icon.
    const tallest = (id: string) => ({id, kind: 'server' as const, label: 'WWWWWW WWWWWWW', sub: 'replica set'});
    const hops: Visual = {
      type: 'diagram',
      rows: [['a', 'c'], ['b']],
      nodes: [tallest('a'), tallest('b'), tallest('c')],
      edges: [
        {from: 'a', to: 'b'},
        {from: 'b', to: 'c'},
      ],
      steps: [{at: '@40%', do: 'send', path: ['a', 'b', 'c'], label: 'write 7'}],
    };
    if (hops.type !== 'diagram') throw new Error('expected a diagram');
    const layout = layoutDiagram({...hops, steps: []}, STAGE);
    expect(layout.boxes.b!.h).toBeGreaterThan(267);
    expect(warnings(hops)).toEqual([]);
    // What else swells that box as the message goes on is named, and the message itself is not.
    expect(warnings({...hops, steps: [...hops.steps!, {at: '@42%', do: 'set', id: 'b', color: 'amber'}]})).toEqual([
      'scenes[0].visual.steps[0]: the message label "write 7" crowds the box "b": on its way from "a" to "b" it is drawn over the edge of it while the box is drawn a little larger, as it is for a moment when a set step changes it. Cue the set step that changes it about a second before or after this message, or send this message without a label.',
    ]);
  });

  it('says a label crowding once on a board in several languages, whichever leg of its way it happens on in each', () => {
    // The review's board: a message from a through the tall box b to c, and b is changed and pinged at {flip}. English
    // says {flip} with {go}, so b swells as the label comes down to it; Hindi says it a word later, as the label leaves.
    const db = (id: string, label: string) => ({id, kind: 'database' as const, label, sub: 'primary node'});
    const board = story([
      {
        visual: {
          type: 'diagram',
          rows: [['a', 'c'], ['b']],
          nodes: [db('a', 'Writer'), db('b', 'Relay'), db('c', 'Reader')],
          edges: [
            {from: 'a', to: 'b'},
            {from: 'b', to: 'c'},
          ],
          steps: [
            {at: 'go', do: 'send', path: ['a', 'b', 'c'], label: 'write 7'},
            {at: 'flip', do: 'set', id: 'b', color: 'amber'},
            {at: 'flip', do: 'pulse', ids: ['b']},
          ],
        },
        narration: {
          en: 'The writer {go}{flip}sends write seven through the relay to the reader, and the reader keeps it, and that is all for now.',
          hi: 'Writer {go}भेजता {flip}है write seven relay के ज़रिए reader तक, और reader उसे रख लेता है, बस इतना ही।',
        },
      },
    ]);
    const leg = (options = {}): string[] => said(board, 0, options).map((warning) => /: (on its way from "\w" to "\w")/.exec(warning)?.[1] ?? warning);
    // Each language alone names the leg it happens on in that language.
    expect(leg({timing: estimateTiming(board, 'en')})).toEqual(['on its way from "a" to "b"']);
    expect(leg({timing: estimateTiming(board, 'hi')})).toEqual(['on its way from "b" to "c"']);
    // Together it is one problem, said once in words true of both: the first leg it happens on, and every cause.
    expect(said(board)).toEqual([
      'scenes[0].visual.steps[0]: the message label "write 7" crowds the box "b": on its way from "a" to "b" it is drawn over the edge of it while the box is drawn a little larger, as it is for a moment when a pulse step pings it and when a set step changes it. Cue the pulse step that pings it or the set step that changes it about a second before or after this message, or send this message without a label.',
    ]);
  });

  it('warns about a message label drawn over the tick a message before it left', () => {
    const visual: Visual = {
      type: 'diagram',
      rows: [['client'], ['api'], ['db', 'cache']],
      nodes: [
        {id: 'client', kind: 'client', label: 'Client'},
        {id: 'api', kind: 'server', label: 'API'},
        {id: 'db', kind: 'database', label: 'Orders DB'},
        {id: 'cache', kind: 'cache', label: 'Cache'},
      ],
      edges: [
        {from: 'client', to: 'api'},
        {from: 'api', to: 'db'},
        {from: 'api', to: 'cache'},
      ],
      steps: [
        {at: 'ask', do: 'send', path: ['client', 'api'], label: 'GET /cart', outcome: 'ok'},
        {at: 'read', do: 'send', path: ['api', 'cache'], label: 'lookup cart'},
      ],
    };
    const narration = {en: 'A shopper opens the cart page, so the client {ask}asks the API. It {read}reads the cache first, because the cache is much faster than the database behind it.'};
    expect(said(story([{visual, narration}]))).toEqual([
      'scenes[0].visual.steps[1]: the message label "lookup cart" is drawn over the tick on "api" on its way from "api" to "cache". Send this message from a later cue, about a second after the one before it has arrived, or without a label.',
    ]);
  });

  it('tests a note about a box against everything drawn where it stands while it is up', () => {
    const advice = 'Leave out "near", so that the note goes in the strip under the diagram. If it has to stay by a box, pick one with nothing in the space above it: no arrowhead, label, title, badge or stored row.';
    // A long note above a box no arrow enters reaches the head of the arrow into the box beside it, and the label of a message on its way there.
    const wide: Visual = {
      type: 'diagram',
      rows: [['lb'], ['cache', 's1', 's2']],
      nodes: [
        {id: 'lb', kind: 'loadbalancer', label: 'Balancer'},
        {id: 'cache', kind: 'cache', label: 'Cache'},
        {id: 's1', kind: 'server', label: 'Server 1'},
        {id: 's2', kind: 'server', label: 'Server 2'},
      ],
      edges: [
        {from: 'lb', to: 's1'},
        {from: 'lb', to: 's2'},
        {from: 's1', to: 'cache'},
      ],
      steps: [
        {at: 'note', do: 'note', text: 'Cache answers most reads', near: 'cache'},
        {at: 'go', do: 'send', path: ['lb', 's1'], label: 'req 7'},
      ],
    };
    const narration = {en: 'The balancer feeds two servers, and beside them a {note}cache answers most reads. One {go}request comes down to the first server while the note is still up there.'};
    expect(said(story([{visual: wide, narration}]))).toEqual([
      `scenes[0].visual.steps[0]: the note near "cache" is drawn over the head of the arrow between "lb" and "s1". ${advice}`,
      'scenes[0].visual.steps[1]: the message label "req 7" is drawn under the note "Cache answers most reads" near "cache" on its way from "lb" to "s1". Leave out "near", so that the note goes in the strip under the diagram, or send the message without a label.',
    ]);

    // The title of a group and a badge above the box.
    const grouped: Visual = {
      type: 'diagram',
      rows: [['host'], ['search', 'refund']],
      nodes: [
        {id: 'host', kind: 'agent', label: 'Host'},
        {id: 'search', kind: 'tool', label: 'search'},
        {id: 'refund', kind: 'tool', label: 'refund'},
      ],
      edges: [{from: 'host', to: 'refund'}],
      groups: [{id: 'g', label: 'Server', members: ['search', 'refund']}],
      steps: [
        {at: '@20%', do: 'badge', id: 'search', text: 'new'},
        {at: '@50%', do: 'note', text: 'Single point of failure', near: 'search'},
      ],
    };
    expect(warnings(grouped)).toEqual([
      `scenes[0].visual.steps[1]: the note near "search" is drawn over the badge "new" on "search". ${advice}`,
      `scenes[0].visual.steps[1]: the note near "search" is drawn over the title of the group "Server". ${advice}`,
    ]);

    // The label of the arrow that comes down to the box.
    const tower: Visual = {
      type: 'diagram',
      rows: [['a'], ['b']],
      nodes: ['a', 'b'].map(server),
      edges: [{from: 'a', to: 'b', label: 'HTTP'}],
      steps: [{at: '@40%', do: 'note', text: 'Plain text', near: 'b'}],
    };
    expect(warnings(tower)).toEqual([
      `scenes[0].visual.steps[0]: the note near "b" is drawn over the head of the arrow between it and "a". ${advice}`,
      `scenes[0].visual.steps[0]: the note near "b" is drawn over the arrow label "HTTP" between "a" and "b". ${advice}`,
    ]);
  });

  it('names the step as the author listed it, also when identical steps are listed out of time order', () => {
    const visual: Visual = {
      type: 'diagram',
      rows: [['lb'], ['s1', 's2']],
      nodes: [
        {id: 'lb', kind: 'loadbalancer', label: 'Balancer'},
        {id: 's1', kind: 'server', label: 'Server 1'},
        {id: 's2', kind: 'server', label: 'Server 2'},
      ],
      edges: [
        {from: 'lb', to: 's1'},
        {from: 'lb', to: 's2'},
      ],
      // Listed first, sent last, after the badge has gone; listed third, sent first, while the badge is up.
      steps: [
        {at: 'late', do: 'send', path: ['lb', 's1'], label: 'write 7'},
        {at: '@start', do: 'badge', id: 's1', text: 'primary', color: 'green'},
        {at: 'early', do: 'send', path: ['lb', 's1'], label: 'write 7'},
        {at: 'gone', do: 'badge', id: 's1', text: ''},
      ],
    };
    const narration = {en: 'The first machine is the primary, so an {early}early write goes to it. Then its badge is {gone}gone for good, and a much {late}later write follows the same road once more.'};
    expect(said(story([{visual, narration}]))).toEqual([
      'scenes[0].visual.steps[2]: the message label "write 7" is drawn over the badge "primary" on "s1" on its way from "lb" to "s1". Set the badge from a later cue, once the message has arrived, or send the message without a label.',
    ]);
  });

  it('reports a chord of a circle that runs behind a box, however little of the box it crosses', () => {
    const ids = Array.from({length: 10}, (_, index) => `n${index}`);
    const ring: Visual = {
      type: 'diagram',
      layout: 'circle',
      rows: [ids.slice(0, 4), ids.slice(4, 8), ids.slice(8)],
      nodes: ids.map(server),
      edges: [
        {from: 'n1', to: 'n9'},
        {from: 'n4', to: 'n6'},
        {from: 'n2', to: 'n3'},
      ],
    };
    const advice = 'Join boxes that are next to each other on the circle, or use fewer boxes.';
    expect(warnings(ring)).toEqual([
      `scenes[0].visual.edges[0]: the arrow between "n1" and "n9" runs behind the box "n0". ${advice}`,
      `scenes[0].visual.edges[1]: the arrow between "n4" and "n6" runs behind the box "n5". ${advice}`,
    ]);
  });

  it('says how long a group title may be, and which member could stand under it instead, and both work', () => {
    const tools: Extract<Visual, {type: 'diagram'}> = {
      type: 'diagram',
      rows: [['host'], ['search', 'refund', 'cancel']],
      nodes: [{id: 'host', kind: 'agent', label: 'Host'}, ...['search', 'refund', 'cancel'].map((id) => ({id, kind: 'tool' as const, label: id}))],
      edges: [{from: 'host', to: 'search'}],
      groups: [{id: 'g', label: 'MCP Server', members: ['search', 'refund', 'cancel']}],
    };
    expect(warnings(tools)).toEqual([
      'scenes[0].visual.groups[0]: the arrow between "host" and "search" is drawn through the title "MCP Server" of its group. Keep the title to 7 characters, or list "refund" before "search" in its row.',
    ]);
    expect(warnings({...tools, groups: [{id: 'g', label: 'Servers', members: ['search', 'refund', 'cancel']}]})).toEqual([]);
    expect(warnings({...tools, rows: [['host'], ['refund', 'search', 'cancel']]})).toEqual([]);
    // With an arrow into every member, only the length is left to change.
    expect(warnings({...tools, edges: ['search', 'refund', 'cancel'].map((id) => ({from: 'host', to: id}))})).toEqual([
      'scenes[0].visual.groups[0]: the arrow between "host" and "search" is drawn through the title "MCP Server" of its group. Keep the title to 7 characters.',
    ]);
  });

  it('advises taking a badge off before a message leaves the badged box', () => {
    const visual: Extract<Visual, {type: 'diagram'}> = {
      type: 'diagram',
      rows: [['u1'], ['v1']],
      nodes: [
        {id: 'u1', kind: 'client', label: 'Client'},
        {id: 'v1', kind: 'server', label: 'Server'},
      ],
      edges: [{from: 'u1', to: 'v1'}],
      steps: [
        {at: '@start', do: 'badge', id: 'v1', text: 'busy', color: 'amber'},
        {at: '@60%', do: 'send', path: ['v1', 'u1'], label: 'reply'},
      ],
    };
    expect(warnings(visual)).toEqual([
      'scenes[0].visual.steps[1]: the message label "reply" is drawn over the badge "busy" on "v1" on its way from "v1" to "u1". Take the badge off before the message leaves (a badge step with an empty text), or send the message without a label.',
    ]);
    expect(warnings({...visual, steps: [...(visual.steps ?? []), {at: '@40%', do: 'badge', id: 'v1', text: ''}]})).toEqual([]);
  });

  it('warns about a message label on a circle where it lies on a box, and not where it has room', () => {
    const ring = (from: string, to: string): Visual => ({
      type: 'diagram',
      layout: 'circle',
      rows: [['n0', 'n1', 'n2', 'n3']],
      nodes: ['n0', 'n1', 'n2', 'n3'].map(server),
      edges: [{from, to}],
      steps: [{at: '@50%', do: 'send', path: [from, to], label: 'ok'}],
    });
    const found = warnings(ring('n0', 'n1'));
    expect(found.length).toBeGreaterThan(0);
    for (const warning of found) {
      expect(warning).toMatch(/^scenes\[0\]\.visual\.steps\[0\]: the message label "ok" is drawn over the box "n[01]" on its way from "n0" to "n1"\. On a circle the boxes leave no room for a label beside an arrow\./);
    }
    // Straight down the middle of the circle there is room.
    expect(warnings(ring('n0', 'n2'))).toEqual([]);
  });

  it('warns about the label of a broadcast only where it rides: beside the message to the first box it names', () => {
    const fan: Extract<Visual, {type: 'diagram'}> = {
      type: 'diagram',
      rows: [['a', 'b'], ['c', 'd']],
      nodes: ['a', 'b', 'c', 'd'].map(server),
      edges: [
        {from: 'a', to: 'b'},
        {from: 'a', to: 'c'},
        {from: 'a', to: 'd'},
      ],
    };
    expect(warnings({...fan, steps: [{at: '@50%', do: 'broadcast', from: 'a', to: ['c', 'b'], label: 'ping'}]})).toEqual([]);
    const sideways = warnings({...fan, steps: [{at: '@50%', do: 'broadcast', from: 'a', to: ['b', 'c'], label: 'ping'}]});
    expect(sideways.length).toBeGreaterThan(0);
    for (const warning of sideways) expect(warning).toMatch(/the message label "ping" is drawn over the box "[ab]" on its way from "a" to "b"/);
  });
});

/** A storyboard of two diagram scenes, to see what the lint says about how the second follows the first. */
const pair = (first: Visual, second: Visual): string[] => {
  const result = validateStoryboard({
    schemaVersion: 1,
    topicId: 'lint-probe',
    title: 'Lint Probe',
    scenes: [
      {id: 'a', visual: first, narration: {en: 'One sentence for the first scene, long enough to give it some time on screen.'}},
      {id: 'b', visual: second, narration: {en: 'And a second sentence, just as long, that carries the same picture on.'}},
    ],
    youtube: {en: {title: 'Lint probe', description: 'Probe.', tags: [], hashtags: []}},
  });
  if (!result.ok) throw new Error(`probe is not a valid storyboard: ${JSON.stringify(result.issues)}`);
  return lintStoryboard(result.storyboard)
    .filter((issue) => issue.path === 'scenes[1].visual')
    .map((issue) => issue.message);
};

describe('lintStoryboard: a scene that repeats the boxes of the one before', () => {
  const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
  if (base.type !== 'diagram') throw new Error('expected a diagram');

  it('has nothing to say when the picture carries on', () => {
    expect(pair(base, {...base, steps: [{at: '@start', do: 'badge', id: 't1', text: 'busy'}]})).toEqual([]);
  });

  it('says why the picture is rebuilt when stored rows are dropped, and how to keep it', () => {
    const storing: Visual = {...base, steps: [{at: '@50%', do: 'store', id: 't1', text: 'run 1 pass'}]};
    const found = pair(storing, base);
    expect(found).toHaveLength(1);
    expect(found[0]).toBe(
      'this scene shows the same boxes as the scene before it, but the picture fades out and is built again instead of carrying on: the scene before keeps room for 1 stored row under its last row, for "t1", and this one for none, which moves every box. Store that row under "t1" again in this scene, at "@start".',
    );
    expect(pair(storing, {...base, steps: [{at: '@start', do: 'store', id: 't1', text: 'run 1 pass'}]})).toEqual([]);
    // A scene that starts to store rows needs room the scene before did not keep: nothing to be done, nothing said.
    expect(pair(base, storing)).toEqual([]);
  });

  it('says so when a longer label changes the size of every label', () => {
    const renamed: Visual = {...base, nodes: base.nodes.map((node) => (node.id === 't4' ? {...node, label: 'Orchestrator'} : node))};
    const found = pair(base, renamed).filter((message) => message.startsWith('this scene shows the same boxes'));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/its labels are drawn at \d+\.\d px and those before at 42\.0 px, because the label "Orchestrator" in this scene has the least room of all\. Use that label in both scenes, or shorten it until the size is the same\.$/);
  });

  it('has nothing to say about a scene with other boxes', () => {
    const other: Visual = {...base, rows: [['agent'], ['t2', 't1', 't3', 't4']]};
    expect(pair(base, other)).toEqual([]);
  });

  it('counts the stored rows each scene keeps room for, and keeps quiet when the later one needs more', () => {
    const db: Extract<Visual, {type: 'diagram'}> = {
      type: 'diagram',
      rows: [['app'], ['db']],
      nodes: [
        {id: 'app', kind: 'server', label: 'App'},
        {id: 'db', kind: 'database', label: 'Orders DB'},
      ],
      edges: [{from: 'app', to: 'db'}],
    };
    const stored = (count: number, at: string): Visual => ({...db, steps: Array.from({length: count}, (_, index) => ({at, do: 'store' as const, id: 'db', text: `order ${index + 1}`}))});
    expect(pair(stored(3, '@50%'), stored(1, '@start'))).toEqual([
      'this scene shows the same boxes as the scene before it, but the picture fades out and is built again instead of carrying on: the scene before keeps room for 3 stored rows under its last row, for "db", and this one for 1, which moves every box. Store those 3 rows under "db" again in this scene, at "@start".',
    ]);
    expect(pair(stored(3, '@50%'), stored(3, '@start'))).toEqual([]);
    // Room the scene before did not keep cannot be made without moving its boxes: there is nothing to advise.
    expect(pair(stored(1, '@50%'), stored(3, '@start'))).toEqual([]);
  });

  it('names a label whose second line changes the height of the boxes', () => {
    const renamed: Visual = {...base, nodes: base.nodes.map((node) => (node.id === 't2' ? {...node, label: 'Refund Orders'} : node))};
    const found = pair(base, renamed);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/: its boxes are not the size of those before \("t\d" is \d+\.\d px tall and was \d+\.\d\), because the label "Refund Orders" takes two lines in this scene\. Use that label in both scenes, or shorten it until it fits on one line\.$/);
  });

  it('says in numbers why a sequence, a ring or a log that keeps its boxes is built again, and the advice works', () => {
    const actors = (label: string): Visual => ({
      type: 'sequence',
      actors: [
        {id: 'u', kind: 'user', label: 'User'},
        {id: 'h', kind: 'agent', label: 'Host'},
        {id: 'c', kind: 'client', label: 'Client'},
        {id: 's', kind: 'mcp', label},
      ],
      messages: [{at: '@start', from: 'u', to: 'h', label: 'ask'}],
    });
    expect(pair(actors('Server'), actors('MCP Server'))).toEqual([
      expect.stringMatching(
        /^this scene shows the same actors as the scene before it, but the picture fades out and is built again instead of carrying on: its actor cards are \d+\.\d px taller and stand \d+\.\d px higher than before, because the actor "s" is called "MCP Server" here and "Server" before\. Give the actors the same labels in both scenes\.$/,
      ),
    ]);
    expect(pair(actors('MCP Server'), actors('MCP Server'))).toEqual([]);

    const ring = (keys: Array<{id: string; label: string; pos: number}>): Visual => ({
      type: 'ring',
      nodes: [
        {id: 'a', label: 'Cache A', pos: 10},
        {id: 'b', label: 'Cache B', pos: 130},
        {id: 'c', label: 'Cache C', pos: 250},
      ],
      keys,
    });
    const key = {id: 'k1', label: 'user:1', pos: 60};
    // A key that keeps its place is no reason to rebuild the ring; three more crowded next to it push its label away.
    expect(pair(ring([key]), ring([key, {id: 'k2', label: 'user:2', pos: 80}]))).toEqual([]);
    const crowd = [key, ...[61, 64, 67].map((pos, index) => ({id: `m${index}`, label: `user:${index + 2}`, pos}))];
    expect(pair(ring([key]), ring(crowd))).toEqual([
      expect.stringMatching(
        /^this scene shows the same ring nodes as the scene before it, but the picture fades out and is built again instead of carrying on: key labels make room for one another and for the cards around them, and in this scene they are placed differently: the label of the key "k1" is drawn \d+\.\d px from where it was\. Declare the same keys, with the same labels and positions, in both scenes: a key stays out of sight until a place step puts it on the ring\.$/,
      ),
    ]);
    expect(pair(ring(crowd), ring(crowd))).toEqual([]);
  });

  it('says why a log that drops its reader is built again, in a fixture, and that repeating the read keeps it', () => {
    const file = path.resolve(__dirname, '../fixtures/log-replication.json');
    const result = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (!result.ok) throw new Error('the fixture is not valid');
    const about = (board: Storyboard): string[] => lintStoryboard(board).filter((issue) => issue.path === 'scenes[2].visual').map((issue) => issue.message);
    expect(about(result.storyboard)).toEqual([
      'this scene shows the same lanes as the scene before it, but the picture fades out and is built again instead of carrying on: its lane blocks stand 28.5 px lower than before, because the scene before keeps room for the marker of its read step and this one has no such step. Repeat the read step in this scene, at "@start": its marker then stays where it was.',
    ]);
    const scenes = result.storyboard.scenes.map((scene, index) =>
      index === 2 && scene.visual.type === 'log' ? {...scene, visual: {...scene.visual, steps: [{at: '@start', do: 'read' as const, lane: 'f1', index: 3}, ...(scene.visual.steps ?? [])]}} : scene,
    );
    expect(about({...result.storyboard, scenes})).toEqual([]);
  });
});

describe('lintStoryboard: sequences, rings and logs', () => {
  it('reports an actor label that cannot fit four across', () => {
    const visual: Visual = {
      type: 'sequence',
      actors: [
        {id: 'a', kind: 'user', label: 'User'},
        {id: 'b', kind: 'service', label: 'WWWWWWWWWWWW'},
        {id: 'c', kind: 'mcp', label: 'MCP Server'},
        {id: 'd', kind: 'tool', label: 'Tool'},
      ],
      messages: [{at: '@start', from: 'a', to: 'b', label: 'hello'}],
    };
    expect(errors(visual).join('\n')).toMatch(/actors\[1\]: actor label "WWWWWWWWWWWW" is too wide for its box/);
  });

  it('suggests a colour for a lock, whose red reads as failure in a sequence', () => {
    const visual = (color?: 'amber'): Visual => ({
      type: 'sequence',
      actors: [
        {id: 'a', kind: 'worker', label: 'Worker'},
        {id: 'l', kind: 'lock', label: 'Lock', ...(color ? {color} : {})},
      ],
      messages: [{at: '@start', from: 'a', to: 'l', label: 'acquire'}],
    });
    expect(warnings(visual()).join('\n')).toMatch(/actors\[1\]: "Lock" is a lock, which is drawn in red/);
    expect(warnings(visual('amber'))).toEqual([]);
  });

  it('warns about ring nodes that hash too close together', () => {
    const ring = (second: number): Visual => ({
      type: 'ring',
      nodes: [
        {id: 'a', label: 'Cache A', pos: 10},
        {id: 'b', label: 'Cache B', pos: second},
        {id: 'c', label: 'Cache C', pos: 200},
      ],
    });
    expect(warnings(ring(22)).join('\n')).toMatch(/nodes\[1\]: two ring nodes are only 12 degrees apart/);
    expect(lint(ring(110))).toEqual([]);
  });

  it('warns when a crowded ring, or a log of long names, leaves its labels small', () => {
    const ring = (labels: readonly string[]): Visual => ({type: 'ring', nodes: labels.map((label, index) => ({id: `n${index}`, label, pos: index * 45}))});
    expect(warnings(ring(['shard-01', 'shard-02', 'Cache-EU', 'shard-04', 'shard-05', 'shard-06', 'shard-07', 'shard-08']))).toEqual([
      expect.stringMatching(/^scenes\[0\]\.visual\.nodes: node labels are drawn at 2\d px to fit 8 boxes around the ring\. Shorter labels can be larger\.$/),
    ]);
    expect(lint(ring(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']))).toEqual([]);
    const log = (labels: readonly string[]): Visual => ({
      type: 'log',
      lanes: labels.map((label, index) => ({id: `l${index}`, kind: 'queue' as const, label})),
      capacity: 6,
      steps: [{at: '@start', do: 'append', lane: 'l0', text: 'x=1'}],
    });
    expect(warnings(log(['orders-eu-p0', 'Partition 01', 'Replica us-2', 'Follower two']))).toEqual([
      expect.stringMatching(/^scenes\[0\]\.visual\.lanes: lane labels are drawn at 2\d px to fit their blocks, which leave the cells their room\. Shorter labels can be larger\.$/),
    ]);
    expect(lint(log(['Leader', 'Follower 1', 'Follower 2', 'Follower 3']))).toEqual([]);
  });

  it('warns when a lane name takes two lines beside one that a card could break as well and does not', () => {
    // The review fixture's first scene: "Search index" is too long for a line of its block even at the smallest size.
    const log = (third: string): Visual => ({
      type: 'log',
      lanes: [
        {id: 'store', kind: 'database', label: 'Orders store'},
        {id: 'proj', kind: 'service', label: 'projection-a'},
        {id: 'search', kind: 'cache', label: third},
        {id: 'audit', label: 'audit-log-eu'},
      ],
      capacity: 8,
      steps: [{at: '@start', do: 'append', lane: 'store', text: 'x=1'}],
    });
    const breaks = (visual: Visual): string[] => warnings(visual).filter((warning) => warning.includes('takes two lines'));
    expect(breaks(log('Search index'))).toEqual([
      expect.stringMatching(/^scenes\[0\]\.visual\.lanes\[2\]: "Search index" takes two lines while "Orders store" next to it takes one\. Shorten it to about \d+ characters so it fits on one line too\.$/),
    ]);
    expect(breaks(log('Search'))).toEqual([]);
  });

  it('warns when a long log leaves its entries too small', () => {
    const log = (capacity: number): Visual => ({
      type: 'log',
      lanes: [
        {id: 'l', label: 'Leader'},
        {id: 'f', label: 'Follower'},
      ],
      capacity,
      steps: [{at: '@start', do: 'append', lane: 'l', text: 'ord-1'}],
    });
    expect(warnings(log(8)).join('\n')).toMatch(/capacity: entries are drawn at \d+ px to fit 8 cells per lane/);
    expect(lint(log(5))).toEqual([]);
  });
});

describe('lintStoryboard: a note against the header', () => {
  beforeAll(() => applyTemplate('sketch'));
  afterAll(() => applyTemplate(DEFAULT_BRAND.template));

  const tower = (near: string): Visual => ({
    type: 'diagram',
    rows: [['client'], ['api'], ['db'], ['disk']],
    nodes: ['client', 'api', 'db', 'disk'].map(server),
    edges: [
      {from: 'client', to: 'api'},
      {from: 'api', to: 'db'},
      {from: 'db', to: 'disk'},
    ],
    steps: [{at: '@40%', do: 'note', near, text: 'Starts here'}],
  });

  it('says a note above the top row of a full diagram reaches into the header, without naming a part only one design draws', () => {
    expect(warnings(tower('client'))).toEqual([
      'scenes[0].visual.steps[0]: the note near "client" reaches into the header: there is no room for a note above "client". Leave out "near", so that the note goes in the strip under the diagram. If it has to stay by a box, pick one with nothing in the space above it: no arrowhead, label, title, badge or stored row.',
    ]);
    // A note about a box further down stays out of the header, whatever else it covers.
    expect(warnings(tower('api')).join('\n')).not.toMatch(/header/);
  });

  it('puts the bottom of the header where the whiteboard header ends, within a few pixels, for every topic of the curriculum in every language', () => {
    // The first design's progress line runs along the lower edge of the header, 6 px tall: the bottom is its middle.
    // The whiteboard's lowest ink is its language tag, a sticky note tilted about its centre with a shadow 4 px under
    // it (src/video/design/sketch/Header.tsx), and below the line it shares with it, the descenders of the topic and
    // the mark, about 0.3 of their size.
    const topics = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../content/curriculum.json'), 'utf8')) as {topics: Array<{title: string; kicker: string | null}>}).topics;
    let lowest = -Infinity;
    for (const [index, topic] of topics.entries()) {
      for (const language of LANGUAGES) {
        const layout = sketchHeaderLayout({title: topic.title, kicker: topic.kicker, episode: index + 1, watermark: 'Akhilreddydanda', language});
        const {tag, line} = layout;
        const inks = [line.baseline + 0.3 * line.size];
        if (tag) {
          const turn = (tag.tilt * Math.PI) / 180;
          const [cx, cy] = [tag.x + tag.w / 2, tag.y + tag.h / 2];
          for (const [x, y] of [
            [tag.x, tag.y + tag.h],
            [tag.x + tag.w, tag.y + tag.h],
            [tag.x + 2, tag.y + 4 + tag.h],
            [tag.x + tag.w - 2, tag.y + 4 + tag.h],
          ] as const) {
            inks.push(cy + (x - cx) * Math.sin(turn) + (y - cy) * Math.cos(turn));
          }
        }
        const bottom = HEADER.y + Math.max(...inks);
        // A note that does not reach into the header covers none of its ink.
        expect(bottom, `${topic.title} / ${language}`).toBeLessThanOrEqual(HEADER_BOTTOM);
        lowest = Math.max(lowest, bottom);
      }
    }
    // And under the largest titles the header is drawn down to within a few pixels of its bottom.
    expect(lowest).toBeGreaterThan(HEADER_BOTTOM - 6);
  });
});

describe('lintStoryboard: the storyboards in the repository', () => {
  const dir = path.resolve(__dirname, '../../content/storyboards');
  // Laid out on the stage the channel's videos are drawn on, as `validate` lays them out: shorter if it burns captions in.
  const stage = stageFor(brandFor(loadConfig(), 'en'), 'short59');
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    it(`${file} has nothing to report, in any of its languages`, () => {
      const result = validateStoryboard(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(lintStoryboard(result.storyboard, {stage})).toEqual([]);
      for (const language of LANGUAGES.filter((language) => result.storyboard.scenes.every((scene) => scene.narration[language] !== undefined))) {
        expect(lintStoryboard(result.storyboard, {timing: estimateTiming(result.storyboard, language), stage}), language).toEqual([]);
      }
    });
  }
});

describe('lintStoryboard: on the stage of a channel that burns captions in', () => {
  const actors = [
    {id: 'user', kind: 'user' as const, label: 'User'},
    {id: 'llm', kind: 'llm' as const, label: 'LLM'},
    {id: 'host', kind: 'agent' as const, label: 'Host'},
    {id: 'server', kind: 'mcp' as const, label: 'Server'},
  ];
  const hops = [['user', 'host'], ['host', 'llm'], ['llm', 'host'], ['host', 'server'], ['server', 'host'], ['host', 'llm'], ['llm', 'user']] as const;
  /** Two scenes of one conversation between the same four actors, with `first` and then `second` messages. */
  const conversation = (first: number, second: number): Storyboard => {
    const messages = (count: number) => hops.slice(0, count).map(([from, to], index) => ({at: `@${10 + 10 * index}%`, from, to, label: `m${index + 1}`}));
    const result = validateStoryboard({
      schemaVersion: 1,
      topicId: 'lint-probe',
      title: 'Lint Probe',
      scenes: [
        {id: 'a', visual: {type: 'sequence', actors, messages: messages(first)}, narration: {en: 'One sentence for the first scene, long enough to give it some time on screen.'}},
        {id: 'b', visual: {type: 'sequence', actors, messages: messages(second)}, narration: {en: 'And a second sentence, just as long, that carries the same picture on.'}},
      ],
      youtube: {en: {title: 'Lint probe', description: 'Probe.', tags: [], hashtags: []}},
    });
    if (!result.ok) throw new Error(`probe is not a valid storyboard: ${JSON.stringify(result.issues)}`);
    return result.storyboard;
  };
  const said = (board: Storyboard, stage?: typeof STAGE): string[] => lintStoryboard(board, stage ? {stage} : {}).map((issue) => `${issue.path}: ${issue.message}`);

  it('lays the scenes out on the full stage unless it is given another', () => {
    for (const [first, second] of [[4, 7], [3, 4]] as const) expect(said(conversation(first, second))).toEqual(said(conversation(first, second), STAGE));
  });

  it('says what the shorter stage changes, as the renderer will draw it', () => {
    // Seven messages shrink the actor cards on the shorter stage only: there the picture is built again.
    expect(said(conversation(4, 7))).toEqual([]);
    const shorter = said(conversation(4, 7), STAGE_WITH_CAPTIONS);
    expect(shorter).toHaveLength(1);
    expect(shorter[0]).toMatch(/^scenes\[1\]\.visual: this scene shows the same actors as the scene before it, .*its actor cards are \d+\.\d px shorter than before, because it has 7 messages and the scene before 4\./);
    // And the other way round: on the shorter stage these cards stay where they were.
    expect(said(conversation(3, 4))).toHaveLength(1);
    expect(said(conversation(3, 4), STAGE_WITH_CAPTIONS)).toEqual([]);
  });

  // The channel's storyboards are held to the stage it draws on (above), never to one it does not: a storyboard
  // that is right for the channel must not be refused because of captions it does not burn in.
  it('says that the stage above low captions holds three rows, on that stage alone', () => {
    const rows = [['a'], ['b'], ['c'], ['d']];
    const picture = around({type: 'diagram', rows, nodes: rows.flat().map((id) => ({id, kind: 'server', label: id.toUpperCase()}))});
    const said = (stage: typeof STAGE): string[] => lintStoryboard(picture, {stage}).filter((issue) => /the stage above low captions/.test(issue.message)).map((issue) => `${issue.path}: ${issue.message}`);
    expect(said(STAGE_LOW_CAPTIONS)).toEqual([`scenes[0].visual.rows: the stage above low captions has room for ${LOW_CAPTION_ROWS} rows at a size that reads, and this picture has 4. Lay it out in ${LOW_CAPTION_ROWS} rows.`]);
    expect(said(STAGE)).toEqual([]);
    expect(said(STAGE_WITH_CAPTIONS)).toEqual([]);
    const three = around({type: 'diagram', rows: rows.slice(0, 3), nodes: rows.slice(0, 3).flat().map((id) => ({id, kind: 'server', label: id.toUpperCase()}))});
    expect(lintStoryboard(three, {stage: STAGE_LOW_CAPTIONS}).filter((issue) => /the stage above low captions/.test(issue.message))).toEqual([]);
  });

  it('refuses on the shorter stage a picture the full stage holds', () => {
    const ids = Array.from({length: 9}, (_, index) => `n${index}`);
    const circle = around({type: 'diagram', layout: 'circle', rows: [ids.slice(0, 4), ids.slice(4, 8), ids.slice(8)], nodes: ids.map((id, index) => ({id, kind: 'server', label: `Node ${index + 1}`}))});
    const errorsOn = (stage: typeof STAGE): string[] => lintStoryboard(circle, {stage}).filter((issue) => issue.level === 'error').map((issue) => `${issue.path}: ${issue.message}`);
    expect(errorsOn(STAGE)).toEqual([]);
    expect(errorsOn(STAGE_WITH_CAPTIONS)).toEqual(['scenes[0].visual.rows: 9 boxes do not fit on a circle without overlapping. Use at most 8, or lay them out in rows.']);
  });

  it('advises as many boxes on a circle as fit on the stage it lays the picture out on, with every smaller number fitting too', () => {
    // The boxes shrink in steps as a circle fills up, so on the shorter stage 9 boxes overlap where 10 do not.
    const ids = Array.from({length: 14}, (_, index) => `n${index}`);
    const circleOf = (count: number): Storyboard =>
      around({
        type: 'diagram',
        layout: 'circle',
        rows: [0, 4, 8, 12].map((start) => ids.slice(start, Math.min(count, start + 4))).filter((row) => row.length > 0),
        nodes: ids.slice(0, count).map((id, index) => ({id, kind: 'server', label: `Node ${index + 1}`})),
      });
    for (const [stage, most] of [
      [STAGE, 10],
      [STAGE_WITH_CAPTIONS, 8],
      [STAGE_LOW_CAPTIONS, 5],
    ] as const) {
      const found = new Map<number, string | undefined>();
      const crowded = (count: number): string | undefined => {
        if (!found.has(count)) found.set(count, lintStoryboard(circleOf(count), {stage}).find((issue) => issue.path === 'scenes[0].visual.rows' && /do not fit on a circle/.test(issue.message))?.message);
        return found.get(count);
      };
      const counts = Array.from({length: 13}, (_, index) => index + 2).filter((count) => crowded(count) !== undefined);
      expect(counts.length, `${stage.height} px`).toBeGreaterThan(0);
      for (const count of counts) {
        const advised = Number(/ Use at most (\d+), or lay them out in rows\.$/.exec(crowded(count)!)?.[1]);
        expect(advised, `${count} boxes on ${stage.height} px`).toBe(most);
        for (let fewer = 2; fewer <= advised; fewer++) expect(crowded(fewer), `${fewer} boxes on ${stage.height} px`).toBeUndefined();
        expect(crowded(advised + 1), `${advised + 1} boxes on ${stage.height} px`).toBeDefined();
      }
    }
  });

  it('lays out the fixed storyboards of the tests without an error on the shorter stage too', () => {
    // They do not change, unlike the channel's, and hold every kind of scene: a stage made too small for the
    // pictures the guide asks for shows here, whatever the channel burns in.
    const fixtures = path.resolve(__dirname, '../fixtures');
    const files = [...fs.readdirSync(fixtures).filter((name) => name.endsWith('.json')).map((name) => path.join(fixtures, name)), path.resolve(__dirname, '../llm/written-from-guide.json')];
    const kinds = new Set<string>();
    for (const file of files) {
      const result = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')));
      if (!result.ok) throw new Error(`${file} is not valid`);
      for (const scene of result.storyboard.scenes) kinds.add(scene.visual.type);
      expect(lintStoryboard(result.storyboard, {stage: STAGE_WITH_CAPTIONS}).filter((issue) => issue.level === 'error'), path.basename(file)).toEqual([]);
    }
    expect([...kinds].sort()).toEqual(['diagram', 'log', 'ring', 'sequence']);
  });
});

/** Video 1 of the 3-minute Shorts, to hang a "style 2" step on. */
const mcpShort = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
/** It, with steps added at the end of the steps of one of its scenes. */
const withSteps = (index: number, steps: unknown[], board = mcpShort()): StoryboardV2 => {
  const scene = board.scenes[index]!;
  if (scene.visual.type !== 'diagram') throw new Error(`scene ${index} is not a diagram`);
  return storyboardV2Schema.parse({...board, scenes: board.scenes.map((each, k) => (k === index ? {...each, visual: {...each.visual, steps: [...(scene.visual as {steps?: unknown[]}).steps!, ...steps]}} : each))});
};
const big = (at: string, text: string): unknown => ({at, do: 'note', text, big: true});
/** What a 3-minute Short's checks say about one of its steps, errors and warnings alike. */
const saidOf = (board: StoryboardV2, fragment: RegExp): string[] => {
  const validated = validateStoryboard(board, {format: 'short3'});
  const all = [...validated.issues, ...(validated.ok ? lintStoryboard(validated.storyboard, {stage: STAGE_LOW_CAPTIONS}) : [])];
  return all.filter((issue) => fragment.test(issue.message)).map((issue) => `${issue.level} ${issue.path}: ${issue.message}`);
};

describe('lintStoryboard: big words ("style 2")', () => {
  const recap = (): number => mcpShort().scenes.findIndex((scene) => scene.role === 'recap');

  it('has nothing to say about one that fits, well apart from any other', () => {
    expect(saidOf(withSteps(1, [big('@50%', '50,000')]), /big word/)).toEqual([]);
  });

  it('refuses one near a box, or longer than a keyword or a number', () => {
    expect(saidOf(withSteps(1, [{at: '@50%', do: 'note', text: '50,000', big: true, near: 'chat'}]), /big word/)).toEqual([expect.stringMatching(/^error scenes\[1\]\.visual\.steps\[\d+\]: .*not near a box/)]);
    expect(saidOf(withSteps(1, [big('@50%', 'A very long phrase')]), /big word/)).toEqual([expect.stringMatching(/^error .*at most 14 characters/)]);
  });

  it('says when one does not fit the middle of the stage, or comes on the heels of another', () => {
    expect(saidOf(withSteps(1, [big('@50%', 'WWWWWWWWWWWWWW')]), /big word/)).toEqual([expect.stringMatching(/^error .*does not fit the middle of the stage/)]);
    expect(saidOf(withSteps(1, [big('@50%', '50,000'), big('@60%', '99.9%')]), /big word/)).toEqual([expect.stringMatching(/^warning .*"99\.9%" comes less than 5 s after "50,000"/)]);
  });

  it('keeps a big word out of the summary and the next case: it is no note of the strip', () => {
    const plain = mcpShort();
    const board = withSteps(recap(), [big('@10%', 'MCP')], plain);
    const linesOf = (storyboard: StoryboardV2) => {
      const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: DEFAULT_BRAND});
      return caseNotesOf(storyboard, estimateTiming(storyboard, 'en'), props.scenes).flatMap((note) => note.summary?.lines.map((line) => line.text) ?? []);
    };
    expect(linesOf(plain)).toHaveLength(4);
    expect(linesOf(board)).toEqual(linesOf(plain));
    // Four notes of the recap and a big word are still a summary of four lines: nothing is over its four.
    expect(saidOf(board, /summary, which holds/)).toEqual([]);
  });
});

describe('lintStoryboard: the camera ("style 2")', () => {
  const zoom = (at: string, ids: string[], scale?: number): unknown => ({at, do: 'zoom', ids, ...(scale === undefined ? {} : {scale})});
  const CAMERA_SAID = /zoom|camera/;

  it('has nothing to say about a zoom that fits, on what the later steps name', () => {
    // After the question is asked: what is named from here on is the database.
    expect(saidOf(withSteps(1, [zoom('@80%', ['db'])]), CAMERA_SAID)).toEqual([]);
  });

  it('refuses a zoom as a scene starts that carries the picture on: every box would be drawn twice', () => {
    expect(saidOf(withSteps(1, [zoom('@start', ['db'])]), /double/)).toEqual([expect.stringMatching(/^error scenes\[1\]\.visual\.steps\[\d+\]: a zoom cued as the scene starts/)]);
  });

  it('says when what a zoom names does not fit at its scale, or a zoom comes too soon, too often or too late', () => {
    expect(saidOf(withSteps(1, [zoom('@50%', ['customer', 'db'], 2)]), CAMERA_SAID)).toContainEqual(expect.stringMatching(/^warning .*does not fit at 2x: it is shown at \d\.\d\dx/));
    expect(saidOf(withSteps(1, [zoom('@40%', ['db']), zoom('@45%', [])]), CAMERA_SAID)).toContainEqual(expect.stringMatching(/^warning .*less than 1\.5 s after/));
    const many = withSteps(1, [zoom('@20%', ['db']), zoom('@40%', ['you']), zoom('@60%', ['db']), zoom('@80%', ['you'])]);
    expect(saidOf(many, CAMERA_SAID)).toContainEqual(expect.stringMatching(/^warning .*more than 3 zooms/));
    expect(saidOf(withSteps(1, [zoom('@end', ['db'])]), CAMERA_SAID)).toContainEqual(expect.stringMatching(/^warning .*hardly seen/));
  });

  it('says when a later step names what the camera has left out of frame', () => {
    expect(saidOf(withSteps(1, [zoom('@10%', ['db'])]), /out of the camera/)).toContainEqual(expect.stringMatching(/^warning .*"customer" is named here/));
  });

  it('says so of an arrow too: a snap or a highlight of one out of frame, and a plug whose socket is', () => {
    const snap = saidOf(withSteps(1, [zoom('@80%', ['db']), {at: '@90%', do: 'snap', ids: ['customer>you']}]), /out of the camera/);
    expect(snap).toEqual([expect.stringMatching(/^warning scenes\[1\]\.visual\.steps\[\d+\]: "customer>you" is named here but out of the camera's frame/)]);
    expect(saidOf(withSteps(1, [zoom('@80%', ['db']), {at: '@90%', do: 'highlight', ids: ['you>customer']}]), /out of the camera/)).toEqual([expect.stringMatching(/"you>customer" is named here/)]);
    // The arrow in the frame is no matter, and an arrow with an end already said to be out of frame is not said twice.
    expect(saidOf(withSteps(1, [zoom('@80%', ['db', 'chat']), {at: '@90%', do: 'highlight', ids: ['chat>db']}]), /out of the camera/)).toEqual([]);
    expect(saidOf(withSteps(1, [zoom('@80%', ['db']), {at: '@90%', do: 'send', path: ['customer', 'you']}]), /out of the camera/)).toEqual([
      expect.stringMatching(/: "customer" and "you" are named here/),
    ]);
  });

  it('says when a zoom names only what is not on the board yet: it pushes in on blank board', () => {
    // The files are never brought onto this scene's board; the customer comes on only later, on "customer".
    for (const ids of [['files'], ['customer'], ['files', 'github']]) {
      expect(saidOf(withSteps(1, [zoom('@start', [])]), /blank board/)).toEqual([]);
      expect(saidOf(withSteps(1, [zoom('@10%', ids)]), /blank board/), ids.join()).toEqual([
        expect.stringMatching(/^warning scenes\[1\]\.visual\.steps\[\d+\]: what this zoom names is not on the board yet/),
      ]);
    }
    // One box there, or one that comes within the second (on the same word, say), is enough.
    expect(saidOf(withSteps(1, [zoom('@10%', ['files', 'db'])]), /blank board/)).toEqual([]);
    expect(saidOf(withSteps(1, [zoom('customer', ['customer'])]), /blank board/)).toEqual([]);
  });

  it('says when a speech bubble or a note by a box is cut off by a zoom that is on as it is said', () => {
    const said = (near: string, bubble: boolean): unknown => ({at: 'where', do: 'note', near, text: 'Where is order 42?', ...(bubble ? {bubble: 'speech'} : {})});
    // The zoom is on the database while the customer, out of its frame, speaks.
    expect(saidOf(withSteps(1, [zoom('@10%', ['db']), said('customer', true)]), /cut off/)).toEqual([
      expect.stringMatching(/^warning scenes\[1\]\.visual\.steps\[\d+\]: the speech bubble by "customer" is cut off by the zoom/),
    ]);
    expect(saidOf(withSteps(1, [zoom('@10%', ['db']), said('customer', false)]), /cut off/)).toEqual([expect.stringMatching(/^warning .*: the note by "customer" is cut off/)]);
    // A zoom on the speaker takes the bubble into its frame, above the top row as it is.
    expect(saidOf(withSteps(1, [zoom('where', ['customer', 'you', 'chat']), said('customer', true)]), /cut off|out of the camera/)).toEqual([]);
    expect(saidOf(withSteps(1, [zoom('where', ['customer']), said('customer', true)]), /cut off/)).toEqual([]);
    // Zoomed back out before it is said, nothing is cut off.
    expect(saidOf(withSteps(1, [zoom('@10%', ['db']), zoom('customer', []), said('customer', true)]), /cut off/)).toEqual([]);
  });
});

describe('lintStoryboard: the moves ("style 2")', () => {
  const move = (at: string, does: 'drop' | 'plug' | 'snap', ids: string[]): unknown => ({at, do: does, ids});
  const MOVE_SAID = /drop|snap|plug/;

  it('has nothing to say about a move that shows: a box brought in, an arrow plugged, an arrow drawn that snaps', () => {
    const board = mcpShort();
    const shop = board.scenes[1]!.visual as {nodes: Array<{id: string; hidden?: boolean}>; steps: Array<{do: string}>};
    shop.nodes.find((node) => node.id === 'customer')!.hidden = true;
    shop.steps = shop.steps.filter((step) => step.do !== 'show');
    expect(saidOf(withSteps(1, [move('customer', 'drop', ['customer']), move('@60%', 'plug', ['chat>db'])], board), MOVE_SAID)).toEqual([]);
    // Cued late in its scene, after every message across it; one restated as the next scene starts is in place.
    expect(saidOf(withSteps(2, [move('@95%', 'snap', ['chat>db'])]), MOVE_SAID)).toEqual([]);
    expect(saidOf(withSteps(2, [move('@start', 'snap', ['you>chat'])]), /not drawn/)).toEqual([]);
  });

  it('says when a drop or a plug cued as a new picture comes in is over before the picture is seen', () => {
    const drawn = (board: StoryboardV2): string[] => {
      const validated = validateStoryboard(board, {format: 'short3'});
      if (!validated.ok) return validated.issues.map((issue) => issue.message);
      return lintStoryboard(validated.storyboard, {stage: STAGE_LOW_CAPTIONS, tempo: tempoOf(TEMPLATES.sketch, 'short3')})
        .filter((issue) => /not seen/.test(issue.message))
        .map((issue) => `${issue.level} ${issue.path}: ${issue.message}`);
    };
    // The fifth scene, the pile-up, draws a new picture: it fades in after the drop and the plug are over.
    expect(drawn(withSteps(4, [move('@start', 'drop', ['helper'])]))).toEqual([
      expect.stringMatching(/^warning scenes\[4\]\.visual\.steps\[\d+\]: "helper" drops as the scene starts, while its new picture is still fading in, so the drop is not seen/),
    ]);
    expect(drawn(withSteps(4, [move('@start', 'plug', ['helper>github'])]))).toEqual([expect.stringMatching(/^warning .*the plug into "helper>github" .* not seen/)]);
    // Cued on a word, it is seen; so is one in the first scene, which is there from its first frame, and one in a
    // scene that carries the picture on.
    expect(drawn(withSteps(4, [move('helper', 'drop', ['helper']), move('@80%', 'plug', ['helper>github'])]))).toEqual([]);
    expect(drawn(withSteps(0, [move('@start', 'drop', ['files'])]))).toEqual([]);
    expect(drawn(withSteps(5, [move('@start', 'plug', ['chat>db'])]))).toEqual([]);
  });

  it('warns of a drop with nothing to drop, of a snap of an arrow not drawn yet, and of a message over a snapped arrow', () => {
    expect(saidOf(withSteps(1, [move('@60%', 'drop', ['you'])]), MOVE_SAID)).toEqual([expect.stringMatching(/^warning scenes\[1\]\.visual\.steps\[\d+\]: "you" is on the board already, so there is nothing to drop/)]);
    // The connector scene hides the arrow to the database as it starts and shows it on "custom".
    expect(saidOf(withSteps(3, [move('@5%', 'snap', ['chat>db'])]), /not drawn/)).toEqual([expect.stringMatching(/^warning scenes\[3\]\.visual\.steps\[\d+\]: "chat>db" is not drawn yet when it snaps/)]);
    // The message to the database comes after the arrow has broken, whichever way round the break names it.
    expect(saidOf(withSteps(2, [move('orders', 'snap', ['db>chat'])]), MOVE_SAID)).toEqual([expect.stringMatching(/^warning scenes\[2\]\.visual\.steps\[\d+\]: the message crosses "chat>db" while it is snapped/)]);
    // Mended by a plug before the message sets off, nothing is crossed.
    expect(saidOf(withSteps(2, [move('@5%', 'snap', ['chat>db']), move('orders', 'plug', ['chat>db'])]), MOVE_SAID)).toEqual([]);
  });
});

describe('lintStoryboard: speech bubbles and cargo ("style 2")', () => {
  const bubble = (at: string, near: string): unknown => ({at, do: 'note', near, text: 'Where is order 42?', bubble: 'speech'});
  /** What the layout check says about a picture put in the third scene of video 1, whose cues it takes. */
  const inScene2 = (visual: unknown): string[] => {
    const board = mcpShort();
    const changed = storyboardV2Schema.parse({...board, scenes: board.scenes.map((each, k) => (k === 2 ? {...each, visual} : each))});
    return lintStoryboard(changed, {stage: STAGE_LOW_CAPTIONS})
      .filter((issue) => issue.message.includes('travelling'))
      .map((issue) => `${issue.level} ${issue.path}: ${issue.message}`);
  };
  const box = (id: string) => ({id, kind: 'server', label: id.toUpperCase()});

  it('has nothing to say about a bubble with room over its box, and says what one without it is drawn over', () => {
    // The customer is at the top of the picture: the bubble stands over it.
    expect(saidOf(withSteps(1, [bubble('where', 'customer')]), /speech bubble/)).toEqual([]);
    // The files are in the bottom row, under the chat app, which their bubble would cover.
    expect(saidOf(withSteps(1, [bubble('fortytwo', 'files')]), /speech bubble/)).toEqual([expect.stringMatching(/^warning scenes\[1\]\.visual\.steps\[\d+\]: the speech bubble by "files" is drawn over the box "chat"/)]);
  });

  it('stands a bubble over its box, on a shorter tail where the header is near, or under a box too high even for that', () => {
    const ceiling = HEADER.y + HEADER.height - 3;
    const at = (top: number) => {
      const anchor = {cx: 540, cy: top + 75, w: 300, h: 150};
      const drawn = bubbleBox('Hello', anchor, STAGE);
      const [left, tip, right] = bubbleTail(drawn, anchor);
      return {top: drawn.cy - drawn.h / 2, over: drawn.cy < anchor.cy, tail: Math.abs(left.y - tip.y), foot: right.x - left.x, clear: Math.abs(tip.y - anchor.cy) - anchor.h / 2};
    };
    const low = at(600);
    expect(low).toMatchObject({over: true, foot: expect.closeTo(26, 6), clear: 4});
    expect(low.tail).toBeGreaterThan(14);
    // Close under the header, it keeps below it and its tail is shorter.
    const near = at(ceiling + 80);
    expect(near).toMatchObject({top: ceiling, over: true, clear: 4});
    expect(near.tail).toBeGreaterThanOrEqual(8);
    expect(near.tail).toBeLessThan(low.tail);
    // Higher still, it goes under its box, its tail up to it.
    const high = at(ceiling + 60);
    expect(high).toMatchObject({over: false, clear: 4, tail: low.tail});
  });

  it('says what a thing meets on its way that a dot slips past', () => {
    const pair = {type: 'diagram', rows: [['you'], ['app']], nodes: [box('you'), box('app')], edges: [{from: 'you', to: 'app', label: 'gRPC'}]};
    const send = (cargo?: string) => [{at: 'you', do: 'send', path: ['you', 'app'], ...(cargo ? {cargo} : {})}];
    expect(inScene2({...pair, steps: send()})).toEqual([]);
    expect(inScene2({...pair, steps: send('envelope')})).toEqual([
      'warning scenes[2].visual.steps[0]: the envelope travelling from "you" to "app" meets the arrow label "gRPC" between "you" and "app". Label the arrow or send the thing along it, not both.',
    ]);
    // Crossing another message, it meets that one's label.
    const cross = {type: 'diagram', rows: [['a', 'b'], ['c', 'd']], nodes: ['a', 'b', 'c', 'd'].map(box), edges: [{from: 'a', to: 'd'}, {from: 'b', to: 'c'}]};
    const both = [
      {at: 'you', do: 'send', path: ['a', 'd'], label: 'order 42?'},
      {at: 'you', do: 'send', path: ['b', 'c'], cargo: 'envelope'},
    ];
    expect(inScene2({...cross, steps: both})).toEqual([expect.stringMatching(/^warning scenes\[2\]\.visual\.steps\[1\]: the envelope travelling from "b" to "c" meets the message label "order 42\?"\. A thing is 64 px across/)]);
  });
});
