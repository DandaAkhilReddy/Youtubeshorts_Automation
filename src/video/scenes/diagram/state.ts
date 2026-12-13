/**
 * What a diagram looks like at a given frame.
 *
 * `computeDiagramState` replays every step that has started by `frame` and
 * returns plain numbers (how visible, how bright, where each message is). It is a
 * pure function of its arguments, which is what makes renders deterministic and
 * lets any frame be drawn without having drawn the ones before it.
 */
import {keyOf, namedBy, withEnds} from '../../../core/build';
import type {Counting, ResolvedDiagram} from '../../../core/resolve';
import type {ColorName, NodeKind} from '../../../core/storyboard';
import {bell, clamp01, cssEase, easeInOut, easeOut, pop, ramp, shake, swell} from '../../kit/anim';
import {STEADY_TEMPO, type Tempo} from '../../templates';
import {COLOR_HEX, KIND_COLOR, theme} from '../../theme';
import {EXIT_FRAMES} from '../transition';

/** Frames a message takes to cross one arrow. */
export const HOP_FRAMES = 16;
/** Fastest a message crosses one arrow, when its scene is about to end. */
export const MIN_HOP_FRAMES = 6;
/** Frames between two messages of the same burst. */
export const BURST_STAGGER = 5;
/**
 * A box or arrow that a message is about to use is on screen this long before
 * the message sets off: long enough for the box to pop in and the arrow to be
 * drawn, so a message never flies into empty space.
 */
export const REVEAL_LEAD = 20;
/** A message has arrived this many frames before its scene ends, just ahead of the fade-out. */
export const LATE_RESERVE = EXIT_FRAMES + 2;
/** Frames between two nodes popping in at the start of a scene. */
const ENTRANCE_STAGGER = 3;
/** How long a note stays up. */
const NOTE_FRAMES = 84;
const FADE = 8;

export type NodeState = {
  id: string;
  kind: NodeKind;
  label: string;
  sub: string | undefined;
  color: string;
  /** 0 = not there, 1 = fully in. May overshoot slightly while popping. */
  appear: number;
  failed: number;
  shake: number;
  glow: number;
  glowColor: string;
  dim: number;
  pulse: number;
  /** 0..1 flash right after a `set` changed the node. */
  changed: number;
  /**
   * The badge on the box. `text` is what it says, and what it is placed and sized for; while a number counts up on
   * it, `says` is what it reads at this frame, as long as `text` (see `countText`).
   */
  badge: {text: string; color: string; appear: number; says?: string} | null;
  rows: Array<{text: string; appear: number}>;
  mark: {type: 'ok' | 'fail'; strength: number} | null;
};

export type EdgeState = {
  key: string;
  from: string;
  to: string;
  label: string | undefined;
  dashed: boolean;
  both: boolean;
  /** 0..1 how much of the line is drawn. */
  draw: number;
  opacity: number;
  glow: number;
  glowColor: string;
  dim: number;
  /** 0..1 while a message is on the line. */
  active: number;
  activeColor: string;
};

export type PacketState = {
  key: string;
  /** Travels from this node to that node. */
  from: string;
  to: string;
  /** 0..1 along the arrow. */
  t: number;
  color: string;
  label: string | undefined;
  opacity: number;
};

export type NoteState = {key: string; text: string; color: string; near: string | undefined; appear: number};
export type GroupState = {id: string; appear: number; glow: number; glowColor: string; dim: number};

export type DiagramState = {
  nodes: NodeState[];
  edges: EdgeState[];
  packets: PacketState[];
  notes: NoteState[];
  groups: GroupState[];
};

type Span = {start: number; end: number | null; color: string};

const hex = (color: ColorName | undefined, fallback: string): string => (color ? COLOR_HEX[color] : fallback);

/** Strength of a sticky effect that fades in at `start` and out at `end`. */
const spanStrength = (span: Span | undefined, frame: number): number => {
  if (!span || frame < span.start) return 0;
  const rise = easeOut(ramp(frame, span.start, FADE));
  const fall = span.end === null ? 1 : 1 - easeOut(ramp(frame, span.end, FADE));
  return rise * fall;
};

export const edgeKey = (from: string, to: string): string => `${from}>${to}`;

export type DiagramStateOptions = {
  /** Start the opening pop-in this many frames early, so frame 0 is not empty. */
  entranceLead?: number;
  /** Length of the scene when another one follows it: a message cued on its last words is hurried to arrive before it leaves. */
  sceneFrames?: number;
  /**
   * How long the movements take and how they are eased (`Tempo`): how fast an arrow is drawn, how a message crosses
   * it, the shape of a pulse, how long a number counts. The steady tempo of a 59-second Short unless given. It never
   * changes when a thing starts or where it ends up, only how it gets there.
   */
  tempo?: Tempo;
};

/**
 * What a badge reads `elapsed` frames after its number started to count: the number on its way from `from` to `to`,
 * quickly at first and slowing into the last figures, with its unit, and spaces in front to make it as long as what
 * it ends on. Set in a font whose characters are all one width, the figures then stand still while they change.
 */
export function countText(count: Counting, elapsed: number, frames: number): string {
  const final = `${count.to}${count.unit}`;
  const value = Math.round(count.from + (count.to - count.from) * cssEase(clamp01(elapsed / Math.max(1, frames))));
  return `${value}${count.unit}`.padStart(final.length, ' ');
}

/** One change of visibility of a node, group or arrow. */
type Toggle = {frame: number; show: boolean};

/**
 * Since when something is on screen at `frame`, and since when it has been
 * leaving, from everything that showed or hid it up to then. Showing what is
 * already there changes nothing, so it does not pop in a second time.
 */
function visibility(toggles: readonly Toggle[] | undefined, frame: number): {since: number | undefined; leaving: number | undefined} {
  let since: number | undefined;
  let leaving: number | undefined;
  for (const toggle of toggles ?? []) {
    if (toggle.frame > frame) break;
    if (toggle.show) {
      if (since === undefined || leaving !== undefined) since = toggle.frame;
      leaving = undefined;
    } else if (since !== undefined && leaving === undefined) leaving = toggle.frame;
  }
  return {since, leaving};
}

export function computeDiagramState(visual: ResolvedDiagram, frame: number, options: DiagramStateOptions = {}): DiagramState {
  const lead = options.entranceLead ?? 0;
  const tempo = options.tempo ?? STEADY_TEMPO;
  // A diagram that is built as it is explained starts with what the scene before left standing and nothing else:
  // whatever is declared, a box, a group or an arrow is out of sight until a step names it (src/core/build.ts).
  const kept = visual.build ? new Set(visual.kept ?? []) : null;
  const nodeIndex = new Map(visual.nodes.map((node, index) => [node.id, index]));
  const edgesDef = visual.edges ?? [];
  const groupsDef = visual.groups ?? [];

  // Find the edge between two nodes regardless of the direction it was declared in.
  const findEdge = (a: string, b: string): string | null => {
    for (const edge of edgesDef) {
      if ((edge.from === a && edge.to === b) || (edge.from === b && edge.to === a)) return edgeKey(edge.from, edge.to);
    }
    return null;
  };
  const refKey = (ref: string): string => {
    if (!ref.includes('>')) return ref;
    const [a, b] = ref.split('>') as [string, string];
    return findEdge(a, b) ?? ref;
  };

  /** Frames each arrow takes a message of this step, shortened when the scene is about to end. */
  const hopFramesOf = (stepFrame: number, hops: number, burst: number): number => {
    if (options.sceneFrames === undefined) return HOP_FRAMES;
    const room = options.sceneFrames - LATE_RESERVE - stepFrame - (burst - 1) * BURST_STAGGER;
    return Math.max(MIN_HOP_FRAMES, Math.min(HOP_FRAMES, Math.floor(room / Math.max(1, hops))));
  };

  // Everything that shows or hides a node, group or arrow, in the order it happens. Besides the
  // storyboard's own show and hide steps, a message shows whatever it is about to travel over.
  const toggles = new Map<string, Toggle[]>();
  const toggle = (key: string, at: number, show: boolean): void => {
    const list = toggles.get(key) ?? [];
    list.push({frame: at, show});
    toggles.set(key, list);
  };
  // The `show` and `hide` steps cued as the scene starts say how things stand on its first frame.
  // They are not changes to watch, so they are kept out of the toggles: a `hide` there must not
  // undo a message that brings its box in from just before the first frame.
  const startSteps = new Map<string, boolean[]>();
  /** What a `show` brings: the thing it names, and in a diagram that is built the two boxes of an arrow it names. */
  const shownBy = (ref: string): string[] => (kept ? withEnds(ref).map(refKey) : [refKey(ref)]);
  for (const s of visual.steps) {
    if ((s.do !== 'show' && s.do !== 'hide') || s.frame > 0) continue;
    for (const key of s.ids.flatMap((ref) => (s.do === 'show' ? shownBy(ref) : [refKey(ref)]))) startSteps.set(key, [...(startSteps.get(key) ?? []), s.do === 'show']);
  }
  /**
   * How something starts the scene. Steps that share a moment run in the order they are listed, so
   * the last `show` or `hide` cued at the start has the say. What ends up hidden is as if it were
   * declared `hidden`: it was never there, does not pop in first, and a later `show`, or a message
   * that needs it, brings it in. What a step there brings back comes in on the first frame, not with the opening.
   */
  const startOf = (key: string, declared: boolean | undefined): 'opening' | 'shown' | 'hidden' => {
    const steps = startSteps.get(key) ?? [];
    const last = steps[steps.length - 1];
    // Built, what the scene before did not leave standing is as if it were declared hidden.
    const declaredHidden = kept ? !kept.has(key) : declared;
    if (last === false || (last === undefined && declaredHidden)) return 'hidden';
    return declaredHidden || steps.includes(false) ? 'shown' : 'opening';
  };
  /** When each node that is there from the start pops in. A message never brings that forward: the opening keeps its rhythm. */
  const entrance = new Map<string, number>();
  visual.nodes.forEach((node, index) => {
    const start = startOf(node.id, node.hidden);
    if (start === 'opening') entrance.set(node.id, index * ENTRANCE_STAGGER - lead);
    if (start !== 'hidden') toggle(node.id, entrance.get(node.id) ?? 0, true);
  });
  groupsDef.forEach((group) => {
    const start = startOf(group.id, group.hidden);
    if (start !== 'hidden') toggle(group.id, start === 'opening' ? -lead : 0, true);
  });
  edgesDef.forEach((edge) => {
    const key = edgeKey(edge.from, edge.to);
    const start = startOf(key, edge.hidden);
    if (start !== 'hidden') toggle(key, start === 'opening' ? -Infinity : 0, true);
  });
  for (const s of visual.steps) {
    if (s.do === 'show' || s.do === 'hide') {
      if (s.frame > 0) for (const key of s.ids.flatMap((ref) => (s.do === 'show' ? shownBy(ref) : [refKey(ref)]))) toggle(key, s.frame, s.do === 'show');
      continue;
    }
    // Built, whatever a step lights up, marks or writes on is brought in by it, if it is not there yet: an arrow
    // with its two boxes. A message brings what it travels over a little ahead of itself, below, as it always has.
    if (kept && s.do !== 'send' && s.do !== 'broadcast') {
      for (const key of namedBy(s).flatMap(withEnds).map((ref) => keyOf(edgesDef, ref))) toggle(key, Math.max(0, s.frame), true);
    }
    const paths = s.do === 'send' ? [s.path] : s.do === 'broadcast' ? s.to.map((target) => [s.from, target]) : [];
    for (const path of paths) {
      const hopFrames = hopFramesOf(s.frame, path.length - 1, s.do === 'send' ? (s.count ?? 1) : 1);
      for (let hop = 0; hop < path.length - 1; hop++) {
        const at = s.frame + hop * hopFrames - REVEAL_LEAD;
        const edge = findEdge(path[hop]!, path[hop + 1]!);
        for (const key of [path[hop]!, path[hop + 1]!, ...(edge ? [edge] : [])]) toggle(key, Math.max(at, entrance.get(key) ?? -Infinity), true);
      }
    }
  }
  for (const list of toggles.values()) list.sort((a, b) => a.frame - b.frame);
  const seen = (key: string): ReturnType<typeof visibility> => visibility(toggles.get(key), frame);

  const glows = new Map<string, Span>();
  const dims = new Map<string, Span>();
  const pulses = new Map<string, number>();
  const addPulse = (id: string, strength: number): void => {
    if (strength > 0) pulses.set(id, Math.max(pulses.get(id) ?? 0, strength));
  };

  // Failure timeline is needed for every frame, including the future, so that a
  // message already in flight knows whether its destination will be up on arrival.
  const failEvents = new Map<string, Array<{frame: number; down: boolean}>>();
  for (const s of visual.steps) {
    if (s.do !== 'fail' && s.do !== 'recover') continue;
    for (const id of s.ids) {
      const list = failEvents.get(id) ?? [];
      const down = s.do === 'fail';
      // Failing what is already down, or recovering what never failed, changes nothing and must not replay the animation.
      if ((list[list.length - 1]?.down ?? false) === down) continue;
      list.push({frame: s.frame, down});
      failEvents.set(id, list);
    }
  }
  const isDownAt = (id: string, at: number): boolean => {
    let down = false;
    for (const event of failEvents.get(id) ?? []) if (event.frame <= at) down = event.down;
    return down;
  };
  const lastFailEvent = (id: string): {frame: number; down: boolean} | null => {
    let last: {frame: number; down: boolean} | null = null;
    for (const event of failEvents.get(id) ?? []) if (event.frame <= frame) last = event;
    return last;
  };

  const overrides = new Map<string, {label?: string; sub?: string; kind?: NodeKind; color?: string; frame: number}>();
  const badges = new Map<string, {text: string; color: string | null; frame: number; count?: Counting}>();
  const rows = new Map<string, Array<{text: string; frame: number}>>();
  const marks = new Map<string, {type: 'ok' | 'fail'; strength: number}>();
  const notes: Array<{key: string; text: string; color: string; near: string | undefined; start: number; end: number}> = [];
  const packets: PacketState[] = [];
  const edgeActivity = new Map<string, {strength: number; color: string}>();

  const fly = (
    stepIndex: number,
    k: number,
    path: string[],
    start: number,
    hopFrames: number,
    color: string,
    label: string | undefined,
    outcome: 'ok' | 'fail' | undefined,
    isLast: boolean,
  ): void => {
    for (let hop = 0; hop < path.length - 1; hop++) {
      const from = path[hop]!;
      const to = path[hop + 1]!;
      const hopStart = start + hop * hopFrames;
      const arrival = hopStart + hopFrames;
      const finalHop = hop === path.length - 2;
      const lost = isDownAt(to, arrival);

      if (frame >= hopStart && frame < arrival) {
        const raw = (frame - hopStart) / hopFrames;
        // The first design brings a message in over the first sixth of every arrow. A tempo with a fade of its
        // own fades it in over that many frames as it sets off and out as it lands, and keeps it whole between.
        const fade = tempo.travelFade;
        const shown =
          fade > 0 ? Math.min(hop === 0 ? clamp01((frame - hopStart + 1) / fade) : 1, finalHop ? clamp01((arrival - frame) / fade) : 1) : Math.min(1, raw * 6);
        packets.push({
          key: `${stepIndex}-${k}-${hop}`,
          from,
          to,
          t: tempo.travel === 'linear' ? raw : easeInOut(raw),
          color: lost && raw > 0.6 ? theme.fail : color,
          label: k === 0 ? label : undefined,
          opacity: shown * (lost ? 1 - clamp01((raw - 0.75) * 4) : 1),
        });
      }
      const key = findEdge(from, to);
      if (key) {
        const strength = frame < hopStart ? 0 : frame < arrival ? 1 : 1 - ramp(frame, arrival, 10);
        const current = edgeActivity.get(key);
        if (strength > (current?.strength ?? 0)) edgeActivity.set(key, {strength, color});
      }
      if (lost) {
        const strength = bell(frame, arrival - 2, 26);
        if (strength > (marks.get(to)?.strength ?? 0)) marks.set(to, {type: 'fail', strength});
        return; // the message dies here
      }
      addPulse(to, bell(frame, arrival - 1, 14));
      if (finalHop && isLast && outcome) {
        const strength = bell(frame, arrival, 30);
        if (strength > (marks.get(to)?.strength ?? 0)) marks.set(to, {type: outcome, strength});
      }
    }
  };

  visual.steps.forEach((s, stepIndex) => {
    if (s.frame > frame) return;
    switch (s.do) {
      case 'show':
      case 'hide':
        break; // handled through toggles
      case 'highlight':
        for (const ref of s.ids) {
          const key = refKey(ref);
          const open = glows.get(key);
          // Something that already glows keeps glowing; starting over would make it blink.
          if (open && open.end === null) open.color = hex(s.color, '');
          else glows.set(key, {start: s.frame, end: null, color: hex(s.color, '')});
        }
        break;
      case 'dim':
        for (const ref of s.ids) {
          const key = refKey(ref);
          if (dims.get(key)?.end !== null) dims.set(key, {start: s.frame, end: null, color: ''});
        }
        break;
      case 'clear':
        for (const span of [...glows.values(), ...dims.values()]) if (span.end === null) span.end = s.frame;
        for (const note of notes) note.end = Math.min(note.end, s.frame);
        break;
      case 'pulse':
        for (const ref of s.ids) addPulse(refKey(ref), swell(frame, s.frame, tempo.pulse));
        break;
      case 'fail':
      case 'recover':
        break; // handled through failEvents
      case 'badge':
        badges.set(s.id, {text: s.text, color: s.color ? COLOR_HEX[s.color] : null, frame: s.frame, ...(s.count ? {count: s.count} : {})});
        break;
      case 'set':
        overrides.set(s.id, {
          ...overrides.get(s.id),
          ...(s.label !== undefined ? {label: s.label} : {}),
          ...(s.sub !== undefined ? {sub: s.sub} : {}),
          ...(s.kind !== undefined ? {kind: s.kind} : {}),
          ...(s.color !== undefined ? {color: COLOR_HEX[s.color]} : {}),
          frame: s.frame,
        });
        break;
      case 'store': {
        const list = rows.get(s.id) ?? [];
        list.push({text: s.text, frame: s.frame});
        rows.set(s.id, list);
        break;
      }
      case 'note':
        for (const note of notes) note.end = Math.min(note.end, s.frame);
        notes.push({key: `note-${stepIndex}`, text: s.text, color: hex(s.color, COLOR_HEX.amber), near: s.near, start: s.frame, end: s.frame + NOTE_FRAMES});
        break;
      case 'send': {
        const source = visual.nodes[nodeIndex.get(s.path[0]!) ?? 0];
        const color = hex(s.color, source ? COLOR_HEX[source.color ?? KIND_COLOR[source.kind]] : COLOR_HEX.cyan);
        const count = s.count ?? 1;
        const hopFrames = hopFramesOf(s.frame, s.path.length - 1, count);
        for (let k = 0; k < count; k++) {
          fly(stepIndex, k, s.path, s.frame + k * BURST_STAGGER, hopFrames, color, s.label, s.outcome, k === count - 1);
        }
        break;
      }
      case 'broadcast': {
        const source = visual.nodes[nodeIndex.get(s.from) ?? 0];
        const color = hex(s.color, source ? COLOR_HEX[source.color ?? KIND_COLOR[source.kind]] : COLOR_HEX.cyan);
        const hopFrames = hopFramesOf(s.frame, 1, 1);
        s.to.forEach((target, k) => fly(stepIndex, k, [s.from, target], s.frame, hopFrames, color, k === 0 ? s.label : undefined, s.outcome, true));
        // Every broadcast message carries the label, but it is drawn once to keep the frame calm.
        break;
      }
    }
  });

  const appearOf = (id: string): number => {
    const {since, leaving} = seen(id);
    if (since === undefined) return 0;
    const shown = pop(frame, since);
    return leaving === undefined ? shown : shown * (1 - easeOut(ramp(frame, leaving, FADE)));
  };

  const nodes: NodeState[] = visual.nodes.map((node) => {
    const override = overrides.get(node.id);
    const kind = override?.kind ?? node.kind;
    const color = override?.color ?? COLOR_HEX[node.color ?? KIND_COLOR[kind]];
    const glow = glows.get(node.id);
    const event = lastFailEvent(node.id);
    const failed = event === null ? 0 : event.down ? easeOut(ramp(frame, event.frame, 8)) : 1 - easeOut(ramp(frame, event.frame, 10));
    const badge = badges.get(node.id);
    return {
      id: node.id,
      kind,
      label: override?.label ?? node.label,
      sub: override?.sub ?? node.sub,
      color,
      appear: appearOf(node.id),
      failed,
      shake: event?.down ? shake(frame, event.frame) : 0,
      glow: spanStrength(glow, frame),
      glowColor: glow?.color || color,
      dim: spanStrength(dims.get(node.id), frame),
      pulse: clamp01((pulses.get(node.id) ?? 0) + (event && !event.down ? bell(frame, event.frame, 24) : 0)),
      changed: override ? bell(frame, override.frame, 22) : 0,
      badge:
        badge && badge.text !== ''
          ? {text: badge.text, color: badge.color ?? color, appear: pop(frame, badge.frame), ...(badge.count ? {says: countText(badge.count, frame - badge.frame, tempo.count)} : {})}
          : null,
      rows: (rows.get(node.id) ?? []).slice(-3).map((row) => ({text: row.text, appear: pop(frame, row.frame)})),
      mark: marks.get(node.id) ?? null,
    };
  });

  const edges: EdgeState[] = edgesDef.map((edge) => {
    const key = edgeKey(edge.from, edge.to);
    const line = seen(key);
    const fromStart = seen(edge.from).since;
    const toStart = seen(edge.to).since;
    let draw = 0;
    // An arrow is drawn once it is shown and both of its boxes are there; hiding it removes it at once.
    if (line.since !== undefined && line.leaving === undefined && fromStart !== undefined && toStart !== undefined) {
      const start = Math.max(line.since, fromStart + 5, toStart + 5);
      draw = easeOut(ramp(frame, start, tempo.draw));
    }
    const glow = glows.get(key);
    const activity = edgeActivity.get(key);
    return {
      key,
      from: edge.from,
      to: edge.to,
      label: edge.label,
      dashed: edge.dashed ?? false,
      both: edge.both ?? false,
      draw,
      opacity: Math.min(clamp01(appearOf(edge.from)), clamp01(appearOf(edge.to))),
      glow: spanStrength(glow, frame),
      glowColor: glow?.color || COLOR_HEX.cyan,
      dim: Math.max(spanStrength(dims.get(key), frame), spanStrength(dims.get(edge.from), frame) * 0.6, spanStrength(dims.get(edge.to), frame) * 0.6),
      active: activity?.strength ?? 0,
      activeColor: activity?.color ?? COLOR_HEX.cyan,
    };
  });

  const groups: GroupState[] = groupsDef.map((group) => {
    const glow = glows.get(group.id);
    return {
      id: group.id,
      appear: clamp01(appearOf(group.id)),
      glow: Math.max(spanStrength(glow, frame), pulses.get(group.id) ?? 0),
      glowColor: glow?.color || hex(group.color, COLOR_HEX.slate),
      dim: spanStrength(dims.get(group.id), frame),
    };
  });

  const noteStates: NoteState[] = notes
    .map((note) => ({
      key: note.key,
      text: note.text,
      color: note.color,
      near: note.near,
      appear: pop(frame, note.start) * (1 - easeOut(ramp(frame, note.end, FADE))),
    }))
    .filter((note) => note.appear > 0.01);

  return {nodes, edges, packets, notes: noteStates, groups};
}
