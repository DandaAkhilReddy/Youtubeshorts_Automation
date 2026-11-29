import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import type {Storyboard} from '../../src/core/storyboard';
import {validateStoryboard, type Issue} from '../../src/core/validate';
import {lintStoryboard} from '../../src/video/lint';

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
    expect(found[0]).toMatch(/steps\[0\]: the badge "wrong tool" on "t2" covers the end of the arrow between it and "agent"\. Keep it to (\d) characters/);
    // The advice is one the author can follow: a badge of that length is accepted.
    const room = Number(/Keep it to (\d) characters/.exec(found[0]!)![1]);
    expect(room).toBeGreaterThanOrEqual(4);
    expect(warnings({...base, steps: [{at: '@start', do: 'badge', id: 't2', text: 'wrong tool'.slice(0, room)}]})).toEqual([]);
    expect(warnings({...base, steps: [{at: '@start', do: 'badge', id: 't2', text: 'wrong tool'.slice(0, room + 1)}]})).toHaveLength(1);
    // Nothing arrives at the top of the first row, so its badge can be long.
    expect(warnings({...base, steps: [{at: '@start', do: 'badge', id: 'agent', text: 'wrong tool'}]})).toEqual([]);
  });

  it('warns about a message label that would be drawn over a box or over an arrow label', () => {
    const visual: Visual = {
      type: 'diagram',
      rows: [['user', 'llm'], ['host'], ['tool']],
      nodes: [
        {id: 'user', kind: 'user', label: 'User'},
        {id: 'llm', kind: 'llm', label: 'LLM'},
        {id: 'host', kind: 'agent', label: 'Host'},
        {id: 'tool', kind: 'tool', label: 'Tool'},
      ],
      edges: [
        {from: 'user', to: 'llm'},
        {from: 'llm', to: 'host'},
        {from: 'host', to: 'tool', label: 'MCP'},
      ],
      steps: [
        {at: '@start', do: 'send', path: ['user', 'llm'], label: 'hello'},
        {at: '@start', do: 'send', path: ['tool', 'host'], label: 'result'},
        {at: '@start', do: 'send', path: ['llm', 'host'], label: 'pick'},
        {at: '@start', do: 'send', path: ['user', 'llm']},
      ],
    };
    const found = warnings(visual);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatch(/steps\[0\]: the message label "hello" is drawn over a box: "user" and "llm" sit side by side/);
    expect(found[1]).toMatch(/steps\[1\]: the message label "result" travels over the arrow label "MCP" between "tool" and "host"/);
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

describe('lintStoryboard: the storyboards in the repository', () => {
  const dir = path.resolve(__dirname, '../../content/storyboards');
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    it(`${file} has nothing that will not fit`, () => {
      const result = validateStoryboard(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(lintStoryboard(result.storyboard).filter((issue) => issue.level === 'error')).toEqual([]);
    });
  }
});
