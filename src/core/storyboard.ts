/**
 * The storyboard is the single source of truth for one topic.
 *
 * One storyboard = one animated diagram script shared by every language, plus
 * one narration per language. Narration text carries inline cue markers such as
 * `{lb}`; a visual step with `"at": "lb"` fires at the moment the word after the
 * marker is spoken, in whichever language is being rendered. That is how the
 * same animation stays in sync with an English, a Hindi and a Telugu voice.
 *
 * There are two versions of the format. Version 1 is the 59-second Short, and
 * every storyboard in content/storyboards: `storyboardSchema` and `Storyboard`
 * are that version, unchanged. Version 2 is the 3-minute Short, kept in
 * content/shorts3: the same pictures and narration, in scenes that each play a
 * role in the video's template, grouped into parts (see the end of this file).
 * `anyStoryboardSchema` reads either, by its `schemaVersion`.
 *
 * This file must stay free of Node APIs: it is bundled into the browser by
 * Remotion as well as imported by the pipeline.
 */
import {z} from 'zod';
import type {FormatId} from './format';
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
  'tower',
  'router',
  'datacenter',
  'gpu',
  'cpu',
  'stopwatch',
  'box',
] as const;
export const nodeKindSchema = z.enum(NODE_KINDS);
export type NodeKind = (typeof NODE_KINDS)[number];

/**
 * The hardware a request crosses, and the clock that times it: the kinds drawn for the videos that follow a request
 * through the air, the glass and the chips. A `set` that changes a box to or from one of them, on the whiteboard of a
 * 3-minute Short, draws the box again (a zoom into a machine or back out of it); any other change of kind is made at once.
 */
export const HARDWARE_KINDS = ['tower', 'router', 'datacenter', 'gpu', 'cpu', 'stopwatch'] as const satisfies readonly NodeKind[];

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

/** What a message along existing edges says, in both versions of the storyboard. */
const sendShape = {
  path: z.array(idSchema).min(2).max(6),
  label: z.string().max(14).optional(),
  color: colorSchema.optional(),
  /** Number of messages in the burst. */
  count: z.number().int().min(1).max(8).optional(),
  /** Tick or cross shown when the last message arrives. */
  outcome: z.enum(['ok', 'fail']).optional(),
  /**
   * Whether its sender waits for an answer, as a person who has asked does, until the next message that reaches it,
   * however many scenes later (the default). `false` for a message that asks for nothing back: a reply, a "yes".
   */
  wait: z.boolean().optional(),
};

/** What one message from a node to several others at once says, in both versions of the storyboard. */
const broadcastShape = {
  from: idSchema,
  to: z.array(idSchema).min(2).max(6),
  label: z.string().max(14).optional(),
  color: colorSchema.optional(),
  outcome: z.enum(['ok', 'fail']).optional(),
  /** As on `send`. */
  wait: z.boolean().optional(),
};

/** What a node going down says, in both versions of the storyboard. */
const failShape = {ids: z.array(idSchema).min(1).max(6)};

/** What a note says, in both versions of the storyboard. */
const noteShape = {text: z.string().min(1).max(36), near: idSchema.optional(), color: colorSchema.optional()};

/**
 * The steps of a diagram, one schema each, so that the steps of version 2 (below) are those of version 1 but where
 * they add to one.
 */
/** What a `set` changes of a box, in both versions of the storyboard. */
const setShape = {
  id: idSchema,
  label: z.string().min(1).max(14).optional(),
  sub: z.string().max(16).optional(),
  kind: nodeKindSchema.optional(),
  color: colorSchema.optional(),
};

const diagramSteps = {
  /** Reveal hidden nodes, groups or edges. */
  show: step('show', {ids: z.array(refSchema).min(1).max(8)}),
  hide: step('hide', {ids: z.array(refSchema).min(1).max(8)}),
  /** A message travels node to node along existing edges. */
  send: step('send', sendShape),
  /** One message from a node to several others at once. */
  broadcast: step('broadcast', broadcastShape),
  /** Sticky glow until `clear`. */
  highlight: step('highlight', {ids: z.array(refSchema).min(1).max(8), color: colorSchema.optional()}),
  /** One-off attention ping. */
  pulse: step('pulse', {ids: z.array(refSchema).min(1).max(8)}),
  /** Fade into the background until `clear`. */
  dim: step('dim', {ids: z.array(refSchema).min(1).max(10)}),
  /** Remove every highlight, dim and note. */
  clear: step('clear', {}),
  /** Node goes down. Messages sent to it fail. */
  fail: step('fail', failShape),
  recover: step('recover', {ids: z.array(idSchema).min(1).max(6)}),
  /** Small chip on a node's corner (a role, a count, a status). Empty text removes it. */
  badge: step('badge', {id: idSchema, text: z.string().max(12), color: colorSchema.optional()}),
  /** Change what a node is or says (follower becomes leader). */
  set: step('set', setShape),
  /** A row of data lands inside a node (a database, cache or queue). Newest three are shown. */
  store: step('store', {id: idSchema, text: z.string().min(1).max(16)}),
  /** A short callout. Keep it to a few words; the voice does the explaining. */
  note: step('note', noteShape),
};

export const diagramStepSchema = z.discriminatedUnion('do', [
  diagramSteps.show,
  diagramSteps.hide,
  diagramSteps.send,
  diagramSteps.broadcast,
  diagramSteps.highlight,
  diagramSteps.pulse,
  diagramSteps.dim,
  diagramSteps.clear,
  diagramSteps.fail,
  diagramSteps.recover,
  diagramSteps.badge,
  diagramSteps.set,
  diagramSteps.store,
  diagramSteps.note,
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

/** What both versions of a storyboard say about the video as a whole, each field as version 1 has always had it. */
const head = {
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
};

const youtubeSchema = z.strictObject({
  en: youtubeMetaSchema,
  hi: youtubeMetaSchema.optional(),
  te: youtubeMetaSchema.optional(),
});

export const storyboardSchema = z.strictObject({
  schemaVersion: z.literal(1),
  ...head,
  scenes: z.array(sceneSchema).min(2).max(8),
  youtube: youtubeSchema,
});

export type Storyboard = z.infer<typeof storyboardSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export type Visual = z.infer<typeof visualSchema>;
export type VisualType = Visual['type'];
export type DiagramVisual = z.infer<typeof diagramVisualSchema>;
export type DiagramNode = z.infer<typeof diagramNodeSchema>;
export type DiagramNodeV2 = z.infer<typeof diagramNodeV2Schema>;
export type DiagramEdge = z.infer<typeof diagramEdgeSchema>;
export type DiagramGroup = z.infer<typeof diagramGroupSchema>;
export type DiagramStep = z.infer<typeof diagramStepSchema>;
export type SequenceVisual = z.infer<typeof sequenceVisualSchema>;
export type RingVisual = z.infer<typeof ringVisualSchema>;
export type RingStep = z.infer<typeof ringStepSchema>;
export type LogVisual = z.infer<typeof logVisualSchema>;
export type LogStep = z.infer<typeof logStepSchema>;
export type YoutubeMeta = z.infer<typeof youtubeMetaSchema>;

// ---------------------------------------------------------------------------
// Version 2: the 3-minute Short
// ---------------------------------------------------------------------------

/**
 * What a scene is for in the template every 3-minute Short follows, in the order the template has them: the `hook`
 * that asks the question the video answers, the `teach` scenes that answer it a step at a time, one `subscribe` line
 * about fifty seconds in, the `why` scene that asks the hook's question back, the `recap` that answers it, the `next`
 * line that leads into the next topic, and the `outro` that asks to subscribe. The `agenda`, which named the parts
 * after the hook, is in the storyboards made before the template of 14 December 2026, as their second scene.
 * src/core/validate.ts holds a storyboard to that order.
 */
export const SCENE_ROLES = ['hook', 'agenda', 'teach', 'subscribe', 'why', 'recap', 'next', 'outro'] as const;
export const sceneRoleSchema = z.enum(SCENE_ROLES);
export type SceneRole = (typeof SCENE_ROLES)[number];

/**
 * A section of a 3-minute Short: the header's chapter line names the one being taught, by its title and never by a
 * number, and the cards of an `agenda` or a `recap` (older storyboards) list them all.
 */
export const partSchema = z.strictObject({
  id: idSchema,
  /** A few plain English words, drawn on screen. */
  title: z.string().min(1).max(22),
});

// The pictures only a 3-minute Short has. None of them is in `visualSchema`: a 59-second storyboard cannot use one.

/** Where a count is written: on the badge corner of its box, or as its second line (a reading, such as a stopwatch's). */
export const COUNT_PLACES = ['badge', 'sub'] as const;
export type CountPlace = (typeof COUNT_PLACES)[number];

/**
 * A number on a box that counts up while it is watched (requests served, tokens used, tools found, seconds gone by).
 * It is written where a badge is, and replaces the badge of its box; or, with `"where": "sub"`, as the box's second
 * line: a reading, which also turns the hand of a stopwatch. Whole numbers unless `decimals` says how many it is written
 * with (src/core/validate.ts holds `from` and `to` to that: a discriminated union cannot hold a refined object).
 */
export const countStepSchema = step('count', {
  id: idSchema,
  /** Where the count ends. */
  to: z.number().min(0).max(999999),
  /** Where it starts: 0 unless given. A reading may stand still (`from` equal to `to`): it is then in place at once. */
  from: z.number().min(0).max(999999).optional(),
  /** Written straight after the number: "ms", "%", "/s", "x". */
  unit: z.string().max(4).optional(),
  color: colorSchema.optional(),
  /** How many decimals the number is written with, 0 to 3: "0.88 s" has 2. Whole numbers when left out. */
  decimals: z.number().int().min(0).max(3).optional(),
  /** Where it is written: on the badge corner (the default), or as the box's second line, which it replaces. */
  where: z.enum(COUNT_PLACES).optional(),
  /**
   * For a reading on a stopwatch: the reading at which its hand has gone once round (1 unless given). Every count on
   * one box has the same `turn`, so that the dial means the same all through the video.
   */
  turn: z.number().gt(0).max(999999).optional(),
});

/** What travels an arrow of a 3-minute Short's diagram: radio waves through the air, or light in a glass fiber. */
export const MEDIA = ['radio', 'fiber'] as const;
export type Medium = (typeof MEDIA)[number];

/**
 * An arrow of a diagram in a 3-minute Short: the arrow of version 1, which may be a medium. A medium is drawn as what
 * it is (no line through the air for radio, a cable for a fiber) and carries both ways, so it has no arrowheads; every
 * message that crosses it takes its look.
 */
export const diagramEdgeV2Schema = diagramEdgeSchema.extend({medium: z.enum(MEDIA).optional()});

/** What a box of a 3-minute Short's diagram may be drawn as, in place of its kind's symbol ("style 2"): a power plug, a USB-C plug. */
export const NODE_ART = ['plug', 'usbc', 'barrel', 'wide', 'shop'] as const;
export type NodeArt = (typeof NODE_ART)[number];

/** A box of a 3-minute Short's diagram: the box of version 1, which may be drawn as a thing of its own. */
export const diagramNodeV2Schema = z.strictObject({
  ...diagramNodeSchema.shape,
  /** Drawn as this instead of its kind's symbol ("style 2"). */
  art: z.enum(NODE_ART).optional(),
});

/** A message of a 3-minute Short's diagram may travel locked. */
const locked = {
  /** The message travels locked (encrypted): its head is drawn as a padlock, whatever it crosses. */
  lock: z.boolean().optional(),
};
/**
 * A step of a 3-minute Short's diagram may jolt the board ("style 2"): a few frames of shake, on its cue, or for a
 * message as it lands.
 */
const shaken = {
  /** The board jolts as this happens: 8 frames, a few px, dying away. */
  shake: z.boolean().optional(),
};

/** What a message of a 3-minute Short's diagram may travel as, instead of a dot ("style 2"). */
export const CARGOES = ['envelope', 'slip', 'question'] as const;
export type Cargo = (typeof CARGOES)[number];
const carried = {
  /** The message's head is this thing, about 64 px across, in place of the dot, and it takes no step number. */
  cargo: z.enum(CARGOES).optional(),
};

/**
 * A message of a 3-minute Short: as in version 1, and it may travel locked or as a thing, jolt the board as it lands, or
 * be stopped halfway along its last arrow and crossed out there ("style 2"), never arriving.
 */
export const sendStepV2Schema = step('send', {...sendShape, ...locked, ...carried, ...shaken, blocked: z.boolean().optional()});
export const broadcastStepV2Schema = step('broadcast', {...broadcastShape, ...locked, ...carried});

/** What a stamp leaves by a box: a tick, a cross, a closed padlock or an open one; "none" takes it off. */
export const STAMPS = ['ok', 'fail', 'locked', 'unlocked', 'none'] as const;
export type StampType = Exclude<(typeof STAMPS)[number], 'none'>;

/**
 * A mark that stays by a box, where a message's tick or cross lands, until a `clear`, another stamp on the box, or
 * "none": "found it" (a tick), "not here" (a cross), "locked" (a closed padlock) and "unlocked" (a padlock that springs
 * open as it is stamped).
 */
export const stampStepSchema = step('stamp', {id: idSchema, stamp: z.enum(STAMPS), ...shaken});

/** A node of a 3-minute Short going down, which may jolt the board. */
export const failStepV2Schema = step('fail', {...failShape, ...shaken});

/** The most characters a big word may have. */
export const BIG_WORD_CHARS = 14;

/**
 * A note of a 3-minute Short: the note of version 1, a big word ("style 2"), which is written large in the middle of
 * the stage over the picture dimmed under it, pops in, and leaves a second later: a keyword or a number; or a speech
 * bubble ("style 2") with a tail to the box "near" names, its words written as the voice says them.
 */
export const noteStepV2Schema = step('note', {...noteShape, big: z.boolean().optional(), bubble: z.enum(['speech']).optional(), stay: z.boolean().optional()});

/** A `show` of a 3-minute Short, whose boxes may come out of another box ("style 2"), which stays where it is. */
export const showStepV2Schema = step('show', {ids: z.array(refSchema).min(1).max(8), from: idSchema.optional()});

/** A `set` of a 3-minute Short, which may also give a box a port: a socket on its foot with a word on it ("style 2"). */
export const setStepV2Schema = step('set', {...setShape, port: z.string().min(1).max(8).optional()});

/**
 * The camera of a 3-minute Short's diagram ("style 2"): from its cue it pushes in to the named things (boxes, groups or
 * "a>b" arrows) and holds them until the next zoom; no ids is the whole board again. It is back at the whole board
 * before the scene ends. `scale` says how far to push in; left out, as far as fits the named things, at most 1.8x.
 */
export const zoomStepSchema = step('zoom', {ids: z.array(refSchema).max(6), scale: z.number().min(1.2).max(2).optional()});

/**
 * The moves of a 3-minute Short's diagram ("style 2"), each landing on its cue word: it starts early by its own length,
 * never before its scene. `drop`: its boxes fall into place and squash as they land; it brings them in, as a `show` does.
 * `snap`: each arrow ("a>b") breaks in the middle and its halves spring apart; it stays broken until a `clear` (or a
 * `plug` that mends it), and a later scene draws it whole again unless it snaps it at "@start". `plug`: each arrow's line
 * grows from "a" with a plug at its head, which seats into "b" with a push and a spark; it brings the arrow in, and one
 * there already is drawn again, solid.
 */
export const dropStepSchema = step('drop', {ids: z.array(idSchema).min(1).max(6)});
export const snapStepSchema = step('snap', {ids: z.array(refSchema).min(1).max(6), ...shaken});
export const plugStepSchema = step('plug', {ids: z.array(refSchema).min(1).max(6)});

/**
 * The steps of a diagram in a 3-minute Short: those of version 1, a message that may be locked, `count`, `stamp`,
 * `zoom`, `drop`, `snap` and `plug`; a `send`, `fail`, `stamp` or `snap` may jolt the board, and a `note` may be a big
 * word. Each is listed under the name its `do` has.
 */
export const diagramStepV2Schema = z.discriminatedUnion('do', [
  showStepV2Schema,
  diagramSteps.hide,
  sendStepV2Schema,
  broadcastStepV2Schema,
  diagramSteps.highlight,
  diagramSteps.pulse,
  diagramSteps.dim,
  diagramSteps.clear,
  failStepV2Schema,
  diagramSteps.recover,
  diagramSteps.badge,
  setStepV2Schema,
  diagramSteps.store,
  noteStepV2Schema,
  countStepSchema,
  stampStepSchema,
  zoomStepSchema,
  dropStepSchema,
  snapStepSchema,
  plugStepSchema,
]);

/**
 * A diagram in a 3-minute Short: the diagram of version 1, which may count, stamp, carry its messages by radio or by
 * light and lock them, and which is built as it is explained.
 */
export const diagramVisualV2Schema = z.strictObject({
  ...diagramVisualSchema.shape,
  nodes: z.array(diagramNodeV2Schema).min(1).max(14),
  edges: z.array(diagramEdgeV2Schema).max(20).optional(),
  /**
   * Whether the picture is built as it is explained: nothing is on the stage until a step names it (a `show`, a
   * message, a highlight, a badge), and what the scene before left standing in the same picture stays. Left out, a
   * `teach` scene is built and any other scene shows its whole picture at once; `false` shows a `teach` scene's
   * picture at once too.
   */
  build: z.boolean().optional(),
  steps: z.array(diagramStepV2Schema).max(28).optional(),
});

/** One or more line numbers of a listing, counted from 1. */
const lineNumbersSchema = z.array(z.number().int().min(1).max(8));

/**
 * The parts of the video on cards, one under the other: its number, its title from `parts`, and a few words about
 * it. Each card is drawn in on its cue, and a highlighter is then pulled over the titles.
 */
export const agendaVisualSchema = z.strictObject({
  type: z.literal('agenda'),
  /** One card for each part, in the order of `parts`. */
  cards: z
    .array(
      z.strictObject({
        part: idSchema,
        /** When the card is drawn in: about a second after the one before it. */
        at: atSchema,
        /** One to three plain words under the title. */
        tag: z.string().min(1).max(20).optional(),
        /** When the tag is written, for a card that is talked about for a while. Left out, straight after the title. */
        tagAt: atSchema.optional(),
      }),
    )
    .min(2)
    .max(4),
  /** When the highlighter is pulled over the cards. Left out, straight after the last card is drawn. */
  sweep: atSchema.optional(),
});

/**
 * The same cards at the end of the video. They are all drawn in as the scene starts; each is then ticked on its
 * cue, and what to remember of it is written on it.
 */
export const recapVisualSchema = z.strictObject({
  type: z.literal('recap'),
  /** One card for each part, in the order of `parts`. */
  cards: z
    .array(
      z.strictObject({
        part: idSchema,
        /** When the card is ticked. */
        at: atSchema,
        /** What to remember of the part, in a few plain words. */
        takeaway: z.string().min(1).max(30),
        /** When the takeaway is written, if not with the tick: as it is said, with the tick to close the sentence, or after it. */
        takeawayAt: atSchema.optional(),
      }),
    )
    .min(2)
    .max(4),
});

export const codeStepSchema = z.discriminatedUnion('do', [
  /** Write these lines of the listing in. */
  step('show', {lines: lineNumbersSchema.min(1).max(8)}),
  /** Pull the highlighter band over these lines; it moves there from where it was. No lines takes it off. */
  step('mark', {lines: lineNumbersSchema.max(8)}),
  /** A short callout in the strip under the panel. */
  step('note', {text: z.string().min(1).max(36), color: colorSchema.optional()}),
]);

/** A panel of code: a few short lines that are written in as they are explained, with a highlighter band over the ones being talked about. */
export const codeVisualSchema = z.strictObject({
  type: z.literal('code'),
  /** What the listing is, on the tab of the panel: a file name, a command, a format. */
  title: z.string().min(1).max(24),
  /** The listing, top to bottom, with its indentation. An empty string is a blank line. */
  lines: z.array(z.string().max(34)).min(1).max(8),
  steps: z.array(codeStepSchema).max(18).optional(),
});

/**
 * What a scene of a version 2 storyboard may draw: the four pictures of version 1 (its diagram with `count` and
 * `build`), and three of its own: the `agenda` and the `recap` of its parts, and a panel of `code`.
 *
 * THE SEAM FOR NEW PICTURES. A picture only the 3-minute Short has is added here, as one more schema of this union,
 * and nowhere in version 1: `visualSchema`, `Visual` and the 59-second storyboards stay as they are. Everything
 * that handles a scene of either version takes `AnyVisual`, so the compiler then names each place that has to learn
 * the new picture: `resolveVisual` (src/core/resolve.ts), the checks of its references and `cuedOf` (below), its
 * layout and lint (src/video/lint.ts) and the scene that draws it (src/video/scenes/SceneVisual.tsx).
 */
export const visualV2Schema = z.discriminatedUnion('type', [
  diagramVisualV2Schema,
  sequenceVisualSchema,
  ringVisualSchema,
  logVisualSchema,
  agendaVisualSchema,
  recapVisualSchema,
  codeVisualSchema,
]);

/** The pictures of a version 2 storyboard, by name. */
export const VISUAL_V2_TYPES = ['diagram', 'sequence', 'ring', 'log', 'agenda', 'recap', 'code'] as const;

/**
 * How the photo behind a scene moves while the scene is on: slowly in towards its focus ("push"), slowly out from it
 * ("pull"), across from right to left or from left to right ("pan-left", "pan-right", named for the way the camera
 * turns), in a little with a slight roll of the camera, as if held by hand ("drift"), or not at all ("still").
 */
export const PHOTO_MOTIONS = ['push', 'pull', 'pan-left', 'pan-right', 'drift', 'still'] as const;
export type PhotoMotion = (typeof PHOTO_MOTIONS)[number];

/** How far a photo moves: a little ("soft"), clearly ("medium", the default) or a lot ("strong"). src/core/photo.ts says how far each is. */
export const PHOTO_STRENGTHS = ['soft', 'medium', 'strong'] as const;
export type PhotoStrength = (typeof PHOTO_STRENGTHS)[number];

/**
 * What moves over a photo, between it and its foreground: rain falling ("rain"), soft out-of-focus lights drifting
 * ("lights"), the slow pulse of a screen's light ("glow"), specks of dust floating in the light ("dust"), or nothing
 * ("none", the default).
 */
export const PHOTO_AMBIENTS = ['rain', 'lights', 'glow', 'dust', 'none'] as const;
export type PhotoAmbient = (typeof PHOTO_AMBIENTS)[number];

/**
 * A file of a photo: a plain file name under public/photos/<topicId>/ (letters, digits, "-", "_", "."), a JPEG, PNG or
 * WebP picture, or an MP4 or WebM clip (H.264 or VP9) that plays under the scene as a living photo.
 */
export const photoFileSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_.-]{0,63}\.(jpe?g|png|webp|mp4|webm)$/i, 'must be a file name under public/photos/<topicId>/, ending in .jpg, .jpeg, .png, .webp, .mp4 or .webm');

/** The foreground of a photo: a cut-out of its subject with the rest clear, a PNG or WebP the same size in pixels as the photo. */
export const photoForegroundSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_.-]{0,63}\.(png|webp)$/i, 'must be a file name under public/photos/<topicId>/, a PNG or WebP with a clear background, ending in .png or .webp');

/** What a photo says besides its file: where its subject is, how it moves and how far, what it is dimmed by, what floats over it. */
const photoLook = {
  /** The point of the photo that stays in the frame when it is cropped to fill it, and that a push or pull moves towards: 0 to 1 across and down. */
  focus: z.strictObject({x: z.number().min(0).max(1), y: z.number().min(0).max(1)}).optional(),
  motion: z.enum(PHOTO_MOTIONS).optional(),
  /** How far it moves (`PHOTO_STRENGTHS`). */
  strength: z.enum(PHOTO_STRENGTHS).optional(),
  /** How far the photo is darkened under the pictures drawn over it: 0 (not at all) to 0.6. */
  dim: z.number().min(0).max(0.6).optional(),
  /**
   * A cut-out of the photo's subject (`photoForegroundSchema`), drawn over it and moved further than it by the same
   * motion, so that the subject stands out from what is behind it (parallax). Made for a still picture: over a clip whose
   * subject moves it is checked with a warning (src/pipeline/photos.ts).
   */
  fg: photoForegroundSchema.optional(),
  /** What floats between the photo and its foreground (`PHOTO_AMBIENTS`). */
  ambient: z.enum(PHOTO_AMBIENTS).optional(),
  /** A clip shorter than its scene starts again from its first frame (true) instead of holding its last (false, the default). */
  loop: z.boolean().optional(),
};

/**
 * A photo-real picture behind a scene of a 3-minute Short: it fills the whole frame, under the header and the cast,
 * and the scene's picture is drawn over it as clean overlays. A scene without one is drawn on the board as before.
 */
export const photoSchema = z.strictObject({src: photoFileSchema, ...photoLook});

/**
 * What every scene's photo has unless it says otherwise. With a `src`, it is also the photo of every scene that names
 * none; a scene that writes `"photo": false` keeps the board.
 */
export const photoDefaultSchema = z.strictObject({src: photoFileSchema.optional(), ...photoLook});

export const sceneV2Schema = z.strictObject({
  id: idSchema,
  /** What the scene is for in the template. */
  role: sceneRoleSchema,
  /** The part a scene belongs to, by its id in `parts`: every `teach` scene names one. */
  part: idSchema.optional(),
  visual: visualV2Schema,
  narration: narrationSchema,
  /** The photo behind the scene, or `false` for the board where the storyboard names a photo for every scene. */
  photo: z.union([photoSchema, z.literal(false)]).optional(),
});

export const storyboardV2Schema = z.strictObject({
  schemaVersion: z.literal(2),
  /** The format of the video. One for now; a storyboard of version 1 names none and is a 59-second Short. */
  format: z.literal('short3'),
  /**
   * "style 2": the behaviours that change how a whole video is timed rather than what one step draws, which a
   * storyboard asks for here. For now one: the subscribe buttons are tapped on the narration's word "subscribe".
   */
  style: z.literal(2).optional(),
  ...head,
  /**
   * How the written question (`hook`) comes on ("style 2"): "spoken" (the default), written word by word as the voice
   * says it, or "whole", the whole question on its note from the first frame, a highlighter run under each word as the
   * voice says it.
   */
  hookWritten: z.enum(['spoken', 'whole']).optional(),
  /** Words of `hook` held in the accent colour wherever the question is written, as they stand in it ("real order"). */
  hookKey: z.string().min(1).max(24).optional(),
  /** The sections of the video, in the order they are taught. */
  parts: z.array(partSchema).min(2).max(4),
  /**
   * The words the video teaches, as its narration says them ("server", "protocol", "MCP"): ten at most. A series asks
   * its hook in words a viewer already has, so the hook's question says none of them, and a teach scene says every one
   * (src/core/validate.ts). Nothing draws them.
   */
  terms: z.array(z.string().min(1).max(24)).max(10).optional(),
  /** What the photos behind its scenes have unless a scene says otherwise (`photoDefaultSchema`). */
  photo: photoDefaultSchema.optional(),
  /**
   * The fewest the template can be told in is eight: a hook, a scene for each of two parts, the subscribe scene, and the
   * four that close it (why, recap, next and outro).
   */
  scenes: z.array(sceneV2Schema).min(8).max(28),
  youtube: youtubeSchema,
});

/** A storyboard of either version, told apart by its `schemaVersion`. */
export const anyStoryboardSchema = z.discriminatedUnion('schemaVersion', [storyboardSchema, storyboardV2Schema]);

export type StoryboardV2 = z.infer<typeof storyboardV2Schema>;
export type SceneV2 = z.infer<typeof sceneV2Schema>;
export type VisualV2 = z.infer<typeof visualV2Schema>;
export type Part = z.infer<typeof partSchema>;
export type DiagramVisualV2 = z.infer<typeof diagramVisualV2Schema>;
export type DiagramEdgeV2 = z.infer<typeof diagramEdgeV2Schema>;
export type DiagramStepV2 = z.infer<typeof diagramStepV2Schema>;
export type CountStep = z.infer<typeof countStepSchema>;
export type StampStep = z.infer<typeof stampStepSchema>;
export type ZoomStep = z.infer<typeof zoomStepSchema>;
export type DropStep = z.infer<typeof dropStepSchema>;
export type SnapStep = z.infer<typeof snapStepSchema>;
export type PlugStep = z.infer<typeof plugStepSchema>;
export type AgendaVisual = z.infer<typeof agendaVisualSchema>;
export type RecapVisual = z.infer<typeof recapVisualSchema>;
export type CodeVisual = z.infer<typeof codeVisualSchema>;
export type CodeStep = z.infer<typeof codeStepSchema>;
export type Photo = z.infer<typeof photoSchema>;
export type PhotoDefault = z.infer<typeof photoDefaultSchema>;

/** A storyboard, a scene or a picture of either version: what the code that both formats share is written for. */
export type AnyStoryboard = Storyboard | StoryboardV2;
export type AnyScene = Scene | SceneV2;
export type AnyVisual = Visual | VisualV2;

/** The storyboard a format is written as: version 2 for the 3-minute Short, version 1 for the 59-second one. */
export type StoryboardOf<F extends FormatId> = F extends 'short3' ? StoryboardV2 : Storyboard;

/**
 * Everything in a picture that happens on a cue: the steps of a diagram, a ring, a log or a panel of code and the
 * messages of a sequence, in the order they are written; of an agenda or a recap its cards, then the tags or the
 * takeaways that have a cue of their own, then the sweep over an agenda. `path` is where it is in the visual, for a
 * message about it. A resolved step says its place in this list (`listed`).
 */
export function cuedOf(visual: AnyVisual): Array<{at: string; path: string}> {
  switch (visual.type) {
    case 'sequence':
      return visual.messages.map((message, index) => ({at: message.at, path: `messages[${index}]`}));
    case 'agenda':
      return [
        ...visual.cards.map((card, index) => ({at: card.at, path: `cards[${index}]`})),
        ...visual.cards.flatMap((card, index) => (card.tagAt !== undefined ? [{at: card.tagAt, path: `cards[${index}].tagAt`}] : [])),
        ...(visual.sweep !== undefined ? [{at: visual.sweep, path: 'sweep'}] : []),
      ];
    case 'recap':
      return [
        ...visual.cards.map((card, index) => ({at: card.at, path: `cards[${index}]`})),
        ...visual.cards.flatMap((card, index) => (card.takeawayAt !== undefined ? [{at: card.takeawayAt, path: `cards[${index}].takeawayAt`}] : [])),
      ];
    default:
      return (visual.steps ?? []).map((entry, index) => ({at: entry.at, path: `steps[${index}]`}));
  }
}

/** The format a storyboard's video is made in: the one it names, or the 59-second Short for version 1, which names none. */
export const formatIdOf = (storyboard: {schemaVersion: 1 | 2; format?: FormatId}): FormatId => storyboard.format ?? 'short59';

/** The schema a storyboard of a format has to match. */
export const schemaOf = (format: FormatId): typeof storyboardSchema | typeof storyboardV2Schema => (format === 'short3' ? storyboardV2Schema : storyboardSchema);

export {LANGUAGES};
