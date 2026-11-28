import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import {diagramStepSchema, diagramVisualSchema, logVisualSchema, sequenceVisualSchema, VISUAL_TYPES} from '../src/core/storyboard';
import {PATHS} from '../src/pipeline/paths';
import {loadCurriculum, type Topic} from '../src/pipeline/topics';

// loadCurriculum already enforces the schema (length limits, three to five key points) and unique ids.
const curriculum = loadCurriculum();
const topics = curriculum.topics;

const duplicates = (values: readonly string[]): string[] => [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];

const position = (id: string): number => topics.findIndex((topic) => topic.id === id);

const prose = (topic: Topic): string => [topic.summary, ...topic.keyPoints, topic.visualHint].join(' ');

// ---------------------------------------------------------------------------
// Limits, read from the storyboard schema so that these checks follow it
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** One number out of a schema's JSON Schema form. Throws when the schema changed shape, so a limit is never skipped silently. */
function schemaNumber(schema: z.ZodType, ...keys: string[]): number {
  let node: unknown = z.toJSONSchema(schema);
  for (const key of keys) node = isJson(node) ? node[key] : undefined;
  if (typeof node !== 'number') throw new Error(`The storyboard schema has no number at ${keys.join('.')}. Update tests/curriculum.test.ts.`);
  return node;
}

/** The maximum length of one text field of one diagram step, for example the text of a `badge`. */
function diagramStepLimit(step: string, field: string): number {
  const union: unknown = z.toJSONSchema(diagramStepSchema);
  const variants = isJson(union) && Array.isArray(union.oneOf) ? union.oneOf : [];
  for (const variant of variants) {
    const properties = isJson(variant) && isJson(variant.properties) ? variant.properties : {};
    const name = isJson(properties.do) ? properties.do.const : undefined;
    const limit = isJson(properties[field]) ? properties[field].maxLength : undefined;
    if (name === step && typeof limit === 'number') return limit;
  }
  throw new Error(`The storyboard schema has no "${step}" step with a limited "${field}". Update tests/curriculum.test.ts.`);
}

const LIMITS = {
  note: diagramStepLimit('note', 'text'),
  badge: diagramStepLimit('badge', 'text'),
  storedRow: diagramStepLimit('store', 'text'),
  messageLabel: diagramStepLimit('send', 'label'),
  subLine: schemaNumber(diagramVisualSchema, 'properties', 'nodes', 'items', 'properties', 'sub', 'maxLength'),
  groupLabel: schemaNumber(diagramVisualSchema, 'properties', 'groups', 'items', 'properties', 'label', 'maxLength'),
  sequenceLabel: schemaNumber(sequenceVisualSchema, 'properties', 'messages', 'items', 'properties', 'label', 'maxLength'),
  actors: schemaNumber(sequenceVisualSchema, 'properties', 'actors', 'maxItems'),
  lanes: schemaNumber(logVisualSchema, 'properties', 'lanes', 'maxItems'),
};

// ---------------------------------------------------------------------------
// Reading a visual hint
// ---------------------------------------------------------------------------

interface Quoted {
  text: string;
  /** The words just before and just after the quotation, which say what kind of on-screen text it is. */
  before: string;
  after: string;
}

/**
 * Text that a hint puts in single quotes is meant to be drawn as written. An
 * apostrophe after a letter ("the Resolver's row") does not open a quotation.
 */
function quotedTexts(hint: string): Quoted[] {
  return [...hint.matchAll(/(?<![A-Za-z0-9])'([^']+)'(?![A-Za-z])/g)].map((match) => {
    const start = match.index;
    const end = start + match[0].length;
    return {text: match[1] ?? '', before: hint.slice(Math.max(0, start - 40), start), after: hint.slice(end, end + 12)};
  });
}

const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** "Sequence with four actors" gives 4; a hint that does not say gives null. */
function statedCount(hint: string, pattern: RegExp): number | null {
  const word = pattern.exec(hint)?.[1]?.toLowerCase();
  if (word === undefined) return null;
  const index = COUNT_WORDS.indexOf(word);
  return index >= 0 ? index : Number(word);
}

const isSequenceOnly = (topic: Topic): boolean => topic.visuals.length === 1 && topic.visuals[0] === 'sequence';

// ---------------------------------------------------------------------------

describe('content/curriculum.json', () => {
  it('loads and names the series', () => {
    expect(curriculum.series.trim()).not.toBe('');
  });

  it('holds a backlog of at least 100 topics', () => {
    expect(topics.length).toBeGreaterThanOrEqual(100);
  });

  it('starts with load balancing, whose storyboard already exists', () => {
    expect(topics[0]).toMatchObject({id: 'load-balancing', title: 'Load Balancing', kicker: 'Scalability'});
  });

  it('uses unique kebab-case ids', () => {
    const ids = topics.map((topic) => topic.id);
    expect(duplicates(ids)).toEqual([]);
    expect(ids.filter((id) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))).toEqual([]);
  });

  it('never repeats a title, ignoring case', () => {
    expect(duplicates(topics.map((topic) => topic.title.trim().toLowerCase()))).toEqual([]);
  });

  it('gives every topic at least one known visual type, each listed once', () => {
    for (const topic of topics) {
      expect(topic.visuals.length, topic.id).toBeGreaterThanOrEqual(1);
      expect(topic.visuals.filter((visual) => !VISUAL_TYPES.includes(visual)), topic.id).toEqual([]);
      expect(duplicates(topic.visuals), topic.id).toEqual([]);
    }
  });

  it('never repeats a summary, a key point or a visual hint', () => {
    expect(duplicates(topics.map((topic) => topic.summary))).toEqual([]);
    expect(duplicates(topics.flatMap((topic) => topic.keyPoints))).toEqual([]);
    expect(duplicates(topics.map((topic) => topic.visualHint))).toEqual([]);
  });

  // The script writer copies title and kicker from the topic, so a storyboard that disagrees with
  // its topic was written for an older version of the curriculum.
  it('agrees with the storyboards that already exist', () => {
    if (!fs.existsSync(PATHS.storyboards)) return;
    const byId = new Map(topics.map((topic) => [topic.id, topic]));
    const mismatches: string[] = [];
    for (const file of fs.readdirSync(PATHS.storyboards).filter((name) => name.endsWith('.json'))) {
      let storyboard: {topicId?: unknown; title?: unknown; kicker?: unknown};
      try {
        storyboard = JSON.parse(fs.readFileSync(path.join(PATHS.storyboards, file), 'utf8'));
      } catch {
        continue; // A storyboard that is not valid JSON is the storyboard validator's finding, not this test's.
      }
      const topic = typeof storyboard.topicId === 'string' ? byId.get(storyboard.topicId) : undefined;
      if (!topic) continue; // Storyboards outside the curriculum can still be rendered by hand.
      if (storyboard.title !== topic.title) mismatches.push(`${file}: title "${String(storyboard.title)}" but the curriculum says "${topic.title}"`);
      if (storyboard.kicker !== undefined && storyboard.kicker !== topic.kicker) {
        mismatches.push(`${file}: kicker "${String(storyboard.kicker)}" but the curriculum says "${topic.kicker}"`);
      }
    }
    expect(mismatches).toEqual([]);
  });
});

// A hint the scenes cannot draw costs a failed generation on the day the topic comes up, so the
// mechanical part of "can this be drawn" is checked here. Hints quote on-screen text in single quotes.
describe('visual hints', () => {
  it('open with the visual type listed first', () => {
    const mismatches = topics
      .filter((topic) => topic.visualHint.split(/[^A-Za-z]/)[0]?.toLowerCase() !== topic.visuals[0])
      .map((topic) => `${topic.id}: the hint starts "${topic.visualHint.slice(0, 20)}" but visuals lists ${topic.visuals[0]} first`);
    expect(mismatches).toEqual([]);
  });

  it('quote no on-screen text longer than a note, the longest text a scene can draw', () => {
    const tooLong = topics.flatMap((topic) =>
      quotedTexts(topic.visualHint)
        .filter(({text}) => text.length > LIMITS.note)
        .map(({text}) => `${topic.id}: '${text}' is ${text.length} characters, the limit is ${LIMITS.note}`),
    );
    expect(tooLong).toEqual([]);
  });

  it('keep badges, sub lines, message labels, group labels and stored rows within the diagram limits', () => {
    const rules: Array<{what: string; limit: number; applies: (quoted: Quoted) => boolean}> = [
      {what: 'badge', limit: LIMITS.badge, applies: ({before, after}) => /badges?( \w+){0,3} $/.test(before) || /^ badge/.test(after)},
      {what: 'sub line', limit: LIMITS.subLine, applies: ({before}) => /sub lines?( \w+){0,4} $/.test(before)},
      {what: 'message label', limit: LIMITS.messageLabel, applies: ({before}) => /labelled $/.test(before)},
      {what: 'group label', limit: LIMITS.groupLabel, applies: ({after}) => /^ group/.test(after)},
      {what: 'stored row', limit: LIMITS.storedRow, applies: ({before}) => /\b(store|stores|stored) $/.test(before)},
    ];
    const tooLong = topics.flatMap((topic) =>
      quotedTexts(topic.visualHint).flatMap((quoted) =>
        rules
          .filter((rule) => rule.applies(quoted) && quoted.text.length > rule.limit)
          .map((rule) => `${topic.id}: ${rule.what} '${quoted.text}' is ${quoted.text.length} characters, the limit is ${rule.limit}`),
      ),
    );
    expect(tooLong).toEqual([]);
  });

  // A sequence draws actors and labelled arrows and nothing else: no notes, no badges, no failed actors.
  it('ask a sequence-only topic for nothing but labelled messages', () => {
    const problems = topics.filter(isSequenceOnly).flatMap((topic) => {
      const found: string[] = [];
      const extra = /\b(note|notes|badge|badges|sub line)\b/i.exec(topic.visualHint);
      if (extra) found.push(`${topic.id}: mentions a ${extra[0].toLowerCase()}, which a sequence cannot draw`);
      for (const {text} of quotedTexts(topic.visualHint)) {
        if (text.length > LIMITS.sequenceLabel) found.push(`${topic.id}: message '${text}' is ${text.length} characters, the limit is ${LIMITS.sequenceLabel}`);
      }
      return found;
    });
    expect(problems).toEqual([]);
  });

  it('never ask for more actors or lanes than a scene has room for', () => {
    const problems = topics.flatMap((topic) => {
      const found: string[] = [];
      const actors = statedCount(topic.visualHint, /sequences? with (\w+) actors/i);
      const lanes = statedCount(topic.visualHint, /log with (\w+) lanes?/i);
      if (actors !== null && !(actors <= LIMITS.actors)) found.push(`${topic.id}: ${actors} actors, the limit is ${LIMITS.actors}`);
      if (lanes !== null && !(lanes <= LIMITS.lanes)) found.push(`${topic.id}: ${lanes} lanes, the limit is ${LIMITS.lanes}`);
      return found;
    });
    expect(problems).toEqual([]);
  });
});

describe('the learning path', () => {
  // [earlier, later]: the later topic uses an idea that the earlier one introduces. A pair is skipped
  // when one of its topics has been removed from the curriculum.
  const PREREQUISITES: ReadonlyArray<readonly [string, string]> = [
    ['load-balancing', 'least-connections'],
    ['tcp-handshake', 'tls-handshake'],
    ['tls-handshake', 'mutual-tls'],
    ['http2-multiplexing', 'http3-quic'],
    ['reverse-proxy', 'api-gateway'],
    ['cache-aside', 'cache-invalidation'],
    ['cache-aside', 'cache-stampede'],
    ['latency-percentiles', 'timeouts'],
    ['latency-percentiles', 'load-shedding'],
    ['latency-percentiles', 'hedged-requests'],
    ['timeouts', 'retries-with-backoff'],
    ['retries-with-backoff', 'idempotency-keys'],
    ['token-bucket', 'token-rate-limiting'],
    ['what-is-mcp', 'mcp-host-client-server'],
    ['mcp-host-client-server', 'mcp-tool-call-flow'],
    ['mcp-json-rpc', 'mcp-tool-errors'],
    ['mcp-json-rpc', 'mcp-initialize-handshake'],
    ['mcp-tools-list', 'mcp-tool-schema'],
    ['mcp-transports', 'mcp-authorization'],
    ['mcp-tool-call-flow', 'agent-loop'],
    ['agent-loop', 'how-model-picks-tool'],
    ['how-model-picks-tool', 'too-many-tools'],
    ['tool-call-tracing', 'tool-call-evals'],
    ['tool-call-evals', 'tool-selection-evals'],
    ['tool-selection-evals', 'tool-argument-evals'],
    ['tool-call-evals', 'trajectory-evals'],
    ['tool-call-evals', 'model-graded-evals'],
    ['tool-selection-evals', 'evals-fix-tool-descriptions'],
    ['tool-call-evals', 'evals-in-ci'],
    ['agent-loop', 'context-window'],
    ['api-gateway', 'llm-gateway'],
    ['text-embeddings', 'vector-index-hnsw'],
    ['vector-index-hnsw', 'retrieval-augmented-generation'],
    ['acid-transactions', 'isolation-levels'],
    ['isolation-levels', 'mvcc'],
    ['write-ahead-log', 'lsm-tree'],
    ['lsm-tree', 'sstable-compaction'],
    ['lsm-tree', 'bloom-filters'],
    ['leader-follower-replication', 'replication-lag'],
    ['leader-follower-replication', 'database-failover'],
    ['quorum-reads-and-writes', 'merkle-trees'],
    ['database-sharding', 'range-vs-hash-partitioning'],
    ['consistent-hashing', 'virtual-nodes'],
    ['database-sharding', 'scatter-gather-queries'],
    ['clock-skew', 'last-write-wins'],
    ['lamport-timestamps', 'vector-clocks'],
    ['failure-detection', 'raft-leader-election'],
    ['raft-leader-election', 'raft-log-replication'],
    ['distributed-locks', 'fencing-tokens'],
    ['message-queues', 'dead-letter-queues'],
    ['at-least-once-delivery', 'exactly-once-processing'],
    ['append-only-log', 'topic-partitions'],
    ['topic-partitions', 'consumer-groups'],
    ['two-phase-commit', 'saga-pattern'],
    ['transactional-outbox', 'change-data-capture'],
    ['event-sourcing', 'cqrs'],
    ['rolling-updates', 'blue-green-deployment'],
  ];

  it('puts each prerequisite before the topic that builds on it', () => {
    const outOfOrder = PREREQUISITES.filter(([earlier, later]) => position(earlier) >= 0 && position(later) >= 0 && position(earlier) > position(later)).map(
      ([earlier, later]) => `"${earlier}" must come before "${later}"`,
    );
    expect(outOfOrder).toEqual([]);
  });

  // The channel owner builds MCP servers and asked for the videos after the first one to be about
  // them: building a server, its tools, how a tool call flows, and evals of which tools get called.
  // Those videos stand on their own, so they come before the general topics some of them touch
  // (OAuth, server-sent events).
  it('runs the MCP, tool-call and evals series straight after the first episode', () => {
    const series = topics.slice(1, 25);
    expect(series[0]?.id).toBe('what-is-mcp');
    expect(series.at(-1)?.id).toBe('evals-in-ci');
    expect(series.filter((topic) => !['MCP', 'Tool Calls', 'AI Agents', 'Evals'].includes(topic.kicker)).map((topic) => topic.id)).toEqual([]);
    for (const kicker of ['MCP', 'Tool Calls', 'Evals']) expect(series.filter((topic) => topic.kicker === kicker).length).toBeGreaterThanOrEqual(5);
    // No second video on the same subject further down the list.
    const later = topics.slice(25).filter((topic) => ['MCP', 'Tool Calls', 'Evals'].includes(topic.kicker));
    expect(later.map((topic) => topic.id)).toEqual([]);
  });

  // The 2026-07-28 revision of MCP removed the initialize handshake, sessions and ping. A topic may
  // still describe them, but only as the older flow.
  it('does not teach removed MCP features as current', () => {
    const removedFeature = /\binitializ(e|ed|ation)\b|\bsession ids?\b|mcp-session-id|'ping'/i;
    const saysItIsOld = /\b(removed|older|old flow)\b/i;
    const offenders = topics
      .filter((topic) => ['MCP', 'Tool Calls'].includes(topic.kicker))
      .filter((topic) => removedFeature.test(prose(topic)) && !saysItIsOld.test(prose(topic)))
      .map((topic) => topic.id);
    expect(offenders).toEqual([]);
  });

  // YouTube limits channels whose videos look alike. The first-listed visual type decides what a
  // video mostly looks like, so a week of the same one in a row is the most this allows.
  it('never shows the same kind of picture more than seven days running', () => {
    const MAX_RUN = 7;
    const runs: string[] = [];
    let start = 0;
    topics.forEach((topic, index) => {
      if (topic.visuals[0] !== topics[start]?.visuals[0]) start = index;
      if (index - start + 1 === MAX_RUN + 1) runs.push(`${MAX_RUN + 1} ${topic.visuals[0]} topics in a row from "${topics[start]?.id}"`);
    });
    expect(runs).toEqual([]);
  });
});
