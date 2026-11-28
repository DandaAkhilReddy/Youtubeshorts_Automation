/**
 * What a diagram looks like at a given frame.
 *
 * `computeDiagramState` replays every step that has started by `frame` and
 * returns plain numbers (how visible, how bright, where each message is). It is a
 * pure function of its arguments, which is what makes renders deterministic and
 * lets any frame be drawn without having drawn the ones before it.
 */
import type {ResolvedDiagram} from '../../../core/resolve';
import type {ColorName, NodeKind} from '../../../core/storyboard';
import {bell, clamp01, easeInOut, easeOut, pop, ramp, shake} from '../../kit/anim';
import {COLOR_HEX, KIND_COLOR, theme} from '../../theme';

/** Frames a message takes to cross one arrow. */
export const HOP_FRAMES = 16;
/** Frames between two messages of the same burst. */
export const BURST_STAGGER = 5;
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
  badge: {text: string; color: string; appear: number} | null;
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
};

export function computeDiagramState(visual: ResolvedDiagram, frame: number, options: DiagramStateOptions = {}): DiagramState {
  const lead = options.entranceLead ?? 0;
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

  // When each thing appears / disappears.
  const appearAt = new Map<string, number>();
  const hideAt = new Map<string, number>();
  visual.nodes.forEach((node, index) => {
    if (!node.hidden) appearAt.set(node.id, index * ENTRANCE_STAGGER - lead);
  });
  groupsDef.forEach((group) => {
    if (!group.hidden) appearAt.set(group.id, -lead);
  });
  const edgeShownAt = new Map<string, number>();
  edgesDef.forEach((edge) => {
    if (!edge.hidden) edgeShownAt.set(edgeKey(edge.from, edge.to), -Infinity);
  });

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
      list.push({frame: s.frame, down: s.do === 'fail'});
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
  const badges = new Map<string, {text: string; color: string | null; frame: number}>();
  const rows = new Map<string, Array<{text: string; frame: number}>>();
  const marks = new Map<string, {type: 'ok' | 'fail'; strength: number}>();
  const notes: Array<{key: string; text: string; color: string; near: string | undefined; start: number; end: number}> = [];
  const packets: PacketState[] = [];
  const edgeActivity = new Map<string, {strength: number; color: string}>();

  const fly = (stepIndex: number, k: number, path: string[], start: number, color: string, label: string | undefined, outcome: 'ok' | 'fail' | undefined, isLast: boolean): void => {
    for (let hop = 0; hop < path.length - 1; hop++) {
      const from = path[hop]!;
      const to = path[hop + 1]!;
      const hopStart = start + hop * HOP_FRAMES;
      const arrival = hopStart + HOP_FRAMES;
      const finalHop = hop === path.length - 2;
      const lost = isDownAt(to, arrival);

      if (frame >= hopStart && frame < arrival) {
        const raw = (frame - hopStart) / HOP_FRAMES;
        packets.push({
          key: `${stepIndex}-${k}-${hop}`,
          from,
          to,
          t: easeInOut(raw),
          color: lost && raw > 0.6 ? theme.fail : color,
          label: k === 0 ? label : undefined,
          opacity: Math.min(1, raw * 6) * (lost ? 1 - clamp01((raw - 0.75) * 4) : 1),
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
        for (const ref of s.ids) {
          const key = refKey(ref);
          if (ref.includes('>')) edgeShownAt.set(key, s.frame);
          else {
            appearAt.set(key, s.frame);
            hideAt.delete(key);
          }
        }
        break;
      case 'hide':
        for (const ref of s.ids) {
          const key = refKey(ref);
          if (ref.includes('>')) edgeShownAt.delete(key);
          else hideAt.set(key, s.frame);
        }
        break;
      case 'highlight':
        for (const ref of s.ids) glows.set(refKey(ref), {start: s.frame, end: null, color: hex(s.color, '')});
        break;
      case 'dim':
        for (const ref of s.ids) dims.set(refKey(ref), {start: s.frame, end: null, color: ''});
        break;
      case 'clear':
        for (const span of [...glows.values(), ...dims.values()]) if (span.end === null) span.end = s.frame;
        for (const note of notes) note.end = Math.min(note.end, s.frame);
        break;
      case 'pulse':
        for (const ref of s.ids) addPulse(refKey(ref), bell(frame, s.frame, 26));
        break;
      case 'fail':
      case 'recover':
        break; // handled through failEvents
      case 'badge':
        badges.set(s.id, {text: s.text, color: s.color ? COLOR_HEX[s.color] : null, frame: s.frame});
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
        for (let k = 0; k < count; k++) {
          fly(stepIndex, k, s.path, s.frame + k * BURST_STAGGER, color, s.label, s.outcome, k === count - 1);
        }
        break;
      }
      case 'broadcast': {
        const source = visual.nodes[nodeIndex.get(s.from) ?? 0];
        const color = hex(s.color, source ? COLOR_HEX[source.color ?? KIND_COLOR[source.kind]] : COLOR_HEX.cyan);
        s.to.forEach((target, k) => fly(stepIndex, k, [s.from, target], s.frame, color, k === 0 ? s.label : undefined, s.outcome, true));
        // Every broadcast message carries the label, but it is drawn once to keep the frame calm.
        break;
      }
    }
  });

  const appearOf = (id: string): number => {
    const start = appearAt.get(id);
    if (start === undefined) return 0;
    const shown = pop(frame, start);
    const hide = hideAt.get(id);
    return hide === undefined ? shown : shown * (1 - easeOut(ramp(frame, hide, FADE)));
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
      badge: badge && badge.text !== '' ? {text: badge.text, color: badge.color ?? color, appear: pop(frame, badge.frame)} : null,
      rows: (rows.get(node.id) ?? []).slice(-3).map((row) => ({text: row.text, appear: pop(frame, row.frame)})),
      mark: marks.get(node.id) ?? null,
    };
  });

  const edges: EdgeState[] = edgesDef.map((edge) => {
    const key = edgeKey(edge.from, edge.to);
    const shownAt = edgeShownAt.get(key);
    const fromStart = appearAt.get(edge.from);
    const toStart = appearAt.get(edge.to);
    let draw = 0;
    if (shownAt !== undefined && fromStart !== undefined && toStart !== undefined) {
      const start = Math.max(shownAt, fromStart + 5, toStart + 5);
      draw = easeOut(ramp(frame, start, 14));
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
