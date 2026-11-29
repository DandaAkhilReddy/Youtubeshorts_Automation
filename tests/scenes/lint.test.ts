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

  it('leaves a badge alone when the arrow under it is never drawn, or has no head at that end', () => {
    const base = fourTools(['search', 'refund', 'cancel', 'Grader']);
    if (base.type !== 'diagram') throw new Error('expected a diagram');
    const badge = {at: '@start', do: 'badge', id: 't2', text: 'wrong tool'} as const;
    const hidden = base.edges!.map((edge) => (edge.to === 't2' ? {...edge, hidden: true} : edge));
    expect(warnings({...base, edges: hidden, steps: [badge]})).toEqual([]);
    // A message that travels over the hidden arrow draws it.
    expect(warnings({...base, edges: hidden, steps: [badge, {at: '@60%', do: 'send', path: ['agent', 't2']}]}).join('\n')).toMatch(/covers the head of the arrow/);
    // An arrow that leaves the badged box upwards starts under the badge, but its head is at the other end.
    const upward = base.edges!.map((edge) => (edge.to === 't2' ? {from: 't2', to: 'agent'} : edge));
    expect(warnings({...base, edges: upward, steps: [badge]})).toEqual([]);
    expect(warnings({...base, edges: upward.map((edge) => (edge.from === 't2' ? {...edge, both: true} : edge)), steps: [badge]})).toHaveLength(1);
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
    expect(found).toEqual(['scenes[0].visual.edges[1]: the arrow between "a" and "c" runs behind the box "b". Join boxes that are in neighbouring rows, or next to each other in one row.']);
  });

  it('warns about an arrow drawn through the title of a group, and about a note placed on an arrow', () => {
    const grouped: Visual = {...stack, groups: [{id: 'servers', label: 'MCP servers here', members: ['tool', 'db']}]};
    expect(warnings(grouped).join('\n')).toMatch(/groups\[0\]: the arrow between "host" and "tool" is drawn through the title "MCP servers here" of its group/);
    expect(warnings({...stack, groups: [{id: 'servers', label: 'MCP', members: ['tool', 'db']}]})).toEqual([]);

    const noted = warnings({...stack, steps: [{at: '@50%', do: 'note', text: 'Single point of failure', near: 'host'}]});
    expect(noted).toHaveLength(1);
    expect(noted[0]).toMatch(/steps\[0\]: the note near "host" is drawn over the end of the arrow between it and "llm"\. Leave out "near"/);
    // Nothing enters a box of the first row from above.
    expect(warnings({...stack, steps: [{at: '@50%', do: 'note', text: 'Single point of failure', near: 'user'}]})).toEqual([]);
    expect(warnings({...stack, steps: [{at: '@50%', do: 'note', text: 'Single point of failure'}]})).toEqual([]);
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
    expect(found[0]).toMatch(/^this scene shows the same boxes as the scene before it, but the picture fades out and is built again instead of carrying on: the scene before keeps room under its boxes for stored rows and this one stores none, which moves every box\. Store the rows that are still there again in this scene, at "@start"\.$/);
    expect(pair(storing, {...base, steps: [{at: '@start', do: 'store', id: 't1', text: 'run 1 pass'}]})).toEqual([]);
    // A scene that starts to store rows needs room the scene before did not keep: nothing to be done, nothing said.
    expect(pair(base, storing)).toEqual([]);
  });

  it('says so when a longer label changes the size of every label', () => {
    const renamed: Visual = {...base, nodes: base.nodes.map((node) => (node.id === 't4' ? {...node, label: 'Orchestrator'} : node))};
    const found = pair(base, renamed).filter((message) => message.startsWith('this scene shows the same boxes'));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/its labels are drawn at \d+ px and those before at \d+ px, because the label with the least room differs\. Keep that label the same in both scenes\./);
  });

  it('has nothing to say about a scene with other boxes', () => {
    const other: Visual = {...base, rows: [['agent'], ['t2', 't1', 't3', 't4']]};
    expect(pair(base, other)).toEqual([]);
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
