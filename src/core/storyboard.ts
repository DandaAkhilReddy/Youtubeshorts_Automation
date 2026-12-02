/**
 * The storyboard is the single source of truth for one topic.
 *
 * One storyboard = one animated diagram script shared by every language, plus
 * one narration per language. Narration text carries inline cue markers such as
 * `{lb}`; a visual step with `"at": "lb"` fires at the moment the word after the
 * marker is spoken, in whichever language is being rendered. That is how the
 * same animation stays in sync with an English, a Hindi and a Telugu voice.
 *
 * This file must stay free of Node APIs: it is bundled into the browser by
 * Remotion as well as imported by the pipeline.
 */
import {z} from 'zod';
import {LANGUAGES} from './languages';

// ---------------------------------------------------------------------------
// Small shared pieces
// ---------------------------------------------------------------------------

const ID_PATTERN = '[a-z][a-z0-9_-]{0,23}';

/** Lowercase identifier for nodes, groups, actors, lanes, keys and cues. */
export const idSchema = z
  .string()
  .regex(new RegExp(`^${ID_PATTERN}$`), 'must be a lowercase id: letters, digits, "-" or "_", max 24 chars');

/** A node/group id, or an edge written as "from>to". */
export const refSchema = z
  .string()
  .regex(new RegExp(`^${ID_PATTERN}(>${ID_PATTERN})?$`), 'must be an id, or an edge written as "from>to"');

/**
 * When a step fires, relative to its scene's narration:
 *  - a cue id            the moment the word after `{cueId}` is spoken
 *  - "@start" / "@end"   when the scene's narration starts / ends
 *  - "@40%"              that fraction of the way through the scene's narration
 */
export const atSchema = z
  .string()
  .regex(
    new RegExp(`^(@start|@end|@(100|[1-9]?\\d)%|${ID_PATTERN})$`),
    'must be a cue id from the narration, "@start", "@end" or a percentage like "@40%"',
  );

export const COLORS = ['cyan', 'violet', 'amber', 'green', 'red', 'pink', 'blue', 'slate'] as const;
export const colorSchema = z.enum(COLORS);
export type ColorName = (typeof COLORS)[number];

/** What a box in a diagram is. Picks its icon and default colour. */
export const NODE_KINDS = [
  'user',
  'client',
  'mobile',
  'server',
  'service',
  'database',
  'cache',
  'queue',
  'loadbalancer',
  'gateway',
  'cdn',
  'storage',
  'worker',
  'broker',
  'lock',
  'clock',
  'cloud',
  'dns',
  'llm',
  'agent',
  'mcp',
  'tool',
  'file',
  'key',
  'box',
] as const;
export const nodeKindSchema = z.enum(NODE_KINDS);
export type NodeKind = (typeof NODE_KINDS)[number];

const step = <Do extends string, Shape extends z.ZodRawShape>(name: Do, shape: Shape) =>
  z.strictObject({at: atSchema, do: z.literal(name), ...shape});

// ---------------------------------------------------------------------------
// diagram: boxes, arrows and messages moving between them
// ---------------------------------------------------------------------------

export const diagramNodeSchema = z.strictObject({
  id: idSchema,
  kind: nodeKindSchema,
  /** Short English label shown under the icon. */
  label: z.string().min(1).max(14),
  /** Optional second line (role, address, version). */
  sub: z.string().max(16).optional(),
  color: colorSchema.optional(),
  /** Start invisible; a `show` step brings it in. */
  hidden: z.boolean().optional(),
});

export const diagramEdgeSchema = z.strictObject({
  from: idSchema,
  to: idSchema,
  label: z.string().max(12).optional(),
  dashed: z.boolean().optional(),
  /** Arrowheads on both ends. */
  both: z.boolean().optional(),
  hidden: z.boolean().optional(),
});

/** A labelled dashed container drawn around some nodes (a region, a cluster, an MCP host). */
export const diagramGroupSchema = z.strictObject({
  id: idSchema,
  label: z.string().min(1).max(18),
  members: z.array(idSchema).min(1).max(8),
  color: colorSchema.optional(),
  hidden: z.boolean().optional(),
});

export const diagramStepSchema = z.discriminatedUnion('do', [
  /** Reveal hidden nodes, groups or edges. */
  step('show', {ids: z.array(refSchema).min(1).max(8)}),
  step('hide', {ids: z.array(refSchema).min(1).max(8)}),
  /** A message travels node to node along existing edges. */
  step('send', {
    path: z.array(idSchema).min(2).max(6),
    label: z.string().max(14).optional(),
    color: colorSchema.optional(),
    /** Number of messages in the burst. */
    count: z.number().int().min(1).max(8).optional(),
    /** Tick or cross shown when the last message arrives. */
    outcome: z.enum(['ok', 'fail']).optional(),
  }),
  /** One message from a node to several others at once. */
  step('broadcast', {
    from: idSchema,
    to: z.array(idSchema).min(2).max(6),
    label: z.string().max(14).optional(),
    color: colorSchema.optional(),
    outcome: z.enum(['ok', 'fail']).optional(),
  }),
  /** Sticky glow until `clear`. */
  step('highlight', {ids: z.array(refSchema).min(1).max(8), color: colorSchema.optional()}),
  /** One-off attention ping. */
  step('pulse', {ids: z.array(refSchema).min(1).max(8)}),
  /** Fade into the background until `clear`. */
  step('dim', {ids: z.array(refSchema).min(1).max(10)}),
  /** Remove every highlight, dim and note. */
  step('clear', {}),
  /** Node goes down. Messages sent to it fail. */
  step('fail', {ids: z.array(idSchema).min(1).max(6)}),
  step('recover', {ids: z.array(idSchema).min(1).max(6)}),
  /** Small chip on a node's corner (a role, a count, a status). Empty text removes it. */
  step('badge', {id: idSchema, text: z.string().max(12), color: colorSchema.optional()}),
  /** Change what a node is or says (follower becomes leader). */
  step('set', {
    id: idSchema,
    label: z.string().min(1).max(14).optional(),
    sub: z.string().max(16).optional(),
    kind: nodeKindSchema.optional(),
    color: colorSchema.optional(),
  }),
  /** A row of data lands inside a node (a database, cache or queue). Newest three are shown. */
  step('store', {id: idSchema, text: z.string().min(1).max(16)}),
  /** A short callout. Keep it to a few words; the voice does the explaining. */
  step('note', {text: z.string().min(1).max(36), near: idSchema.optional(), color: colorSchema.optional()}),
]);

export const diagramVisualSchema = z.strictObject({
  type: z.literal('diagram'),
  /**
   * Layout. "rows" stacks tiers top to bottom (a request flows down the screen);
   * "circle" places every node on a ring (clusters, gossip, quorums).
   */
  layout: z.enum(['rows', 'circle']).optional(),
  /**
   * Node ids arranged top to bottom, each row left to right. Every node appears exactly once.
   * Four rows of four is the most a phone screen holds with icons and readable labels.
   */
  rows: z.array(z.array(idSchema).min(1).max(4)).min(1).max(4),
  nodes: z.array(diagramNodeSchema).min(1).max(14),
  edges: z.array(diagramEdgeSchema).max(20).optional(),
  groups: z.array(diagramGroupSchema).max(4).optional(),
  steps: z.array(diagramStepSchema).max(18).optional(),
});

// ---------------------------------------------------------------------------
// sequence: who says what to whom, in order
// ---------------------------------------------------------------------------

export const sequenceVisualSchema = z.strictObject({
  type: z.literal('sequence'),
  actors: z
    .array(
      z.strictObject({
        id: idSchema,
        kind: nodeKindSchema,
        label: z.string().min(1).max(12),
        color: colorSchema.optional(),
      }),
    )
    .min(2)
    .max(4),
  messages: z
    .array(
      z.strictObject({
        at: atSchema,
        from: idSchema,
        /** Same as `from` for a step the actor does on its own. */
        to: idSchema,
        label: z.string().min(1).max(20),
        kind: z.enum(['call', 'reply', 'async', 'fail']).optional(),
      }),
    )
    .min(1)
    .max(9),
});

// ---------------------------------------------------------------------------
// ring: a hash ring with nodes and keys
// ---------------------------------------------------------------------------

/** Degrees clockwise from the top of the ring, 0 to 359. */
const ringPositionSchema = z.number().min(0).max(359);

export const ringStepSchema = z.discriminatedUnion('do', [
  /** Keys drop onto the ring and walk clockwise to the node that owns them. */
  step('place', {keys: z.array(idSchema).min(1).max(8)}),
  /** A hidden node joins; only the keys in its arc move to it. */
  step('add', {node: idSchema}),
  /** A node leaves; only its keys walk on to the next node. */
  step('remove', {node: idSchema}),
  step('highlight', {ids: z.array(idSchema).min(1).max(8), color: colorSchema.optional()}),
  /** Light up a stretch of the ring. */
  step('arc', {from: ringPositionSchema, to: ringPositionSchema, color: colorSchema.optional()}),
  step('clear', {}),
  step('note', {text: z.string().min(1).max(36), color: colorSchema.optional()}),
]);

export const ringVisualSchema = z.strictObject({
  type: z.literal('ring'),
  nodes: z
    .array(
      z.strictObject({
        id: idSchema,
        label: z.string().min(1).max(8),
        pos: ringPositionSchema,
        color: colorSchema.optional(),
        hidden: z.boolean().optional(),
      }),
    )
    .min(2)
    .max(8),
  /** Keys are invisible until a `place` step. */
  keys: z
    .array(z.strictObject({id: idSchema, label: z.string().min(1).max(8), pos: ringPositionSchema}))
    .max(10)
    .optional(),
  steps: z.array(ringStepSchema).max(14).optional(),
});

// ---------------------------------------------------------------------------
// log: append-only logs side by side (replication, partitions, WAL)
// ---------------------------------------------------------------------------

export const logStepSchema = z.discriminatedUnion('do', [
  /** A new entry is appended to the end of a lane. */
  step('append', {lane: idSchema, text: z.string().min(1).max(5), color: colorSchema.optional()}),
  /** Entries the source has and the targets lack are copied across. */
  step('replicate', {from: idSchema, to: z.array(idSchema).min(1).max(3)}),
  /** Everything up to and including this 1-based position is committed in every lane. */
  step('commit', {index: z.number().int().min(1).max(8)}),
  /** A reader's offset pointer moves to this 1-based position. */
  step('read', {lane: idSchema, index: z.number().int().min(1).max(8)}),
  /** Drop the last `count` entries of a lane. */
  step('truncate', {lane: idSchema, count: z.number().int().min(1).max(8)}),
  step('fail', {lane: idSchema}),
  step('recover', {lane: idSchema}),
  step('highlight', {lanes: z.array(idSchema).min(1).max(4), color: colorSchema.optional()}),
  step('clear', {}),
  step('note', {text: z.string().min(1).max(36), color: colorSchema.optional()}),
]);

export const logVisualSchema = z.strictObject({
  type: z.literal('log'),
  lanes: z
    .array(
      z.strictObject({
        id: idSchema,
        label: z.string().min(1).max(12),
        kind: nodeKindSchema.optional(),
        color: colorSchema.optional(),
      }),
    )
    .min(1)
    .max(4),
  /** Cells per lane. */
  capacity: z.number().int().min(4).max(8).optional(),
  steps: z.array(logStepSchema).max(16).optional(),
});

// ---------------------------------------------------------------------------
// Storyboard
// ---------------------------------------------------------------------------

export const visualSchema = z.discriminatedUnion('type', [
  diagramVisualSchema,
  sequenceVisualSchema,
  ringVisualSchema,
  logVisualSchema,
]);

export const VISUAL_TYPES = ['diagram', 'sequence', 'ring', 'log'] as const;

const narrationTextSchema = z.string().min(1).max(900);

/** What is spoken during a scene, per language, with `{cue}` markers. English is required. */
export const narrationSchema = z.strictObject({
  en: narrationTextSchema,
  hi: narrationTextSchema.optional(),
  te: narrationTextSchema.optional(),
});

export const sceneSchema = z.strictObject({
  id: idSchema,
  visual: visualSchema,
  narration: narrationSchema,
});

export const youtubeMetaSchema = z.strictObject({
  /** YouTube allows 100 characters; staying under 70 keeps it readable in the Shorts feed. */
  title: z.string().min(1).max(95),
  description: z.string().min(1).max(2000),
  tags: z.array(z.string().min(1).max(30)).max(15),
  hashtags: z.array(z.string().regex(/^#[^\s#]+$/, 'hashtags start with # and contain no spaces')).max(5),
});

export const storyboardSchema = z.strictObject({
  schemaVersion: z.literal(1),
  /** Matches the id in content/curriculum.json. */
  topicId: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/, 'must be a kebab-case topic id'),
  /** The concept name shown in the header, in English. */
  title: z.string().min(1).max(28),
  /** Small label above the title, e.g. the area of system design. */
  kicker: z.string().max(24).optional(),
  /**
   * A stake line of at most six words shown large for the first two and a half
   * seconds, over the opening diagram ("1 server. 1 million users."). English.
   */
  hook: z.string().min(1).max(34).optional(),
  /**
   * Who narrates each language: the id of a narrator persona in
   * config/channel.json (`voice.personas`). A language it does not name is
   * narrated by the channel's default voice. The narration of a language is
   * written in its persona's tone and recorded with its persona's voice, so the
   * two always match.
   */
  persona: z
    .strictObject({
      en: idSchema.optional(),
      hi: idSchema.optional(),
      te: idSchema.optional(),
    })
    .optional(),
  scenes: z.array(sceneSchema).min(2).max(8),
  youtube: z.strictObject({
    en: youtubeMetaSchema,
    hi: youtubeMetaSchema.optional(),
    te: youtubeMetaSchema.optional(),
  }),
});

export type Storyboard = z.infer<typeof storyboardSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export type Visual = z.infer<typeof visualSchema>;
export type VisualType = Visual['type'];
export type DiagramVisual = z.infer<typeof diagramVisualSchema>;
export type DiagramNode = z.infer<typeof diagramNodeSchema>;
export type DiagramEdge = z.infer<typeof diagramEdgeSchema>;
export type DiagramGroup = z.infer<typeof diagramGroupSchema>;
export type DiagramStep = z.infer<typeof diagramStepSchema>;
export type SequenceVisual = z.infer<typeof sequenceVisualSchema>;
export type RingVisual = z.infer<typeof ringVisualSchema>;
export type RingStep = z.infer<typeof ringStepSchema>;
export type LogVisual = z.infer<typeof logVisualSchema>;
export type LogStep = z.infer<typeof logStepSchema>;
export type YoutubeMeta = z.infer<typeof youtubeMetaSchema>;

export {LANGUAGES};
