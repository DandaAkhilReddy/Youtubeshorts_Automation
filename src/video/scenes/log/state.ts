/**
 * What a set of logs looks like at a given frame.
 *
 * `computeLogState` replays every step that has started by `frame` and returns
 * plain numbers (which cells are filled, how green, where each copy in flight
 * is). It is a pure function of its arguments, so any frame can be drawn
 * without having drawn the ones before it.
 */
import type {ResolvedLog} from '../../../core/resolve';
import type {ColorName, NodeKind} from '../../../core/storyboard';
import {bell, clamp01, easeIn, easeInOut, easeOut, fadeIn, lerp, pop, ramp, shake} from '../../kit/anim';
import {COLOR_HEX, KIND_COLOR, theme} from '../../theme';
import {DEFAULT_CAPACITY} from './layout';

/** Frames a copied entry takes to travel from one lane to another, however far apart they are. */
export const HOP_FRAMES = 16;
/** Frames between two entries of the same `replicate` leaving the source. */
export const REPLICATE_STAGGER = 3;
/** A copy waits this long after its source entry landed, so the eye sees the entry before it leaves. */
export const SOURCE_SETTLE = 6;
/** A copied entry starts to appear this many frames before its copy finishes the trip. */
export const LAND_EARLY = 2;
/** Frames the commit marker and a read pointer take to slide to a new position. */
export const MOVE_FRAMES = 14;
/** Frames a truncated entry stays red before it starts to vanish, and how long vanishing takes. */
export const TRUNCATE_HOLD = 10;
export const TRUNCATE_VANISH = 8;
/** Frames between two truncated entries vanishing, tail first. */
export const TRUNCATE_STAGGER = 2;
/** Frames between two lanes popping in at the start of a scene. */
export const ENTRANCE_STAGGER = 2;
/** With a head start, the last lane has been popping for at least this long by frame 0. */
export const ENTRANCE_SETTLE = 6;
/** How long the cross stays on a cell whose copy was lost. Same as a failed delivery in the diagram scene. */
export const MISS_FRAMES = 26;
/** Frames between two neighbouring empty cells of a lane fading in. */
const CELL_STAGGER = 0.5;
/** How long a note stays up. */
export const NOTE_FRAMES = 84;
const FADE = 8;

export type EntryState = {
  text: string;
  /** Colour while uncommitted. */
  color: string;
  /** 0 on the frame it lands, popping to 1 (may overshoot slightly). */
  appear: number;
  /** 0..1 glow right after it lands. */
  flash: number;
  /** 0..1 how far it has turned into a committed (green) entry. */
  committed: number;
};

/** An entry on its way out after `truncate`. */
export type GhostState = {
  text: string;
  color: string;
  /** 0..1 how red it has turned. */
  red: number;
  /** Wobble in [-1, 1]. */
  shake: number;
  /** 0..1 how far it has shrunk away. */
  vanish: number;
  /** 0..1 how committed (green) it was when it was dropped, so it does not change face on its way out. */
  committed: number;
};

export type CellState = {
  /** 1-based position, as shown under the cell and used by `commit` and `read`. */
  index: number;
  /** 0..1 fade-in of the empty outline at the start of the scene. */
  appear: number;
  entry: EntryState | null;
  ghost: GhostState | null;
  /** 0..1 red cross when a copy headed for this cell was lost. */
  miss: number;
};

export type PointerState = {
  /** 0-based cell the pointer is under; fractional while it slides. */
  slot: number;
  /** 1-based position it is heading for. */
  index: number;
  appear: number;
  /** 0..1 ping each time it is placed or moved. */
  pulse: number;
};

export type LaneState = {
  id: string;
  label: string;
  /** Null when the lane has no kind: the label block is drawn without an icon. */
  kind: NodeKind | null;
  color: string;
  /** 0 = not there, 1 = fully in. May overshoot slightly while popping. */
  appear: number;
  failed: number;
  shake: number;
  glow: number;
  glowColor: string;
  pulse: number;
  cells: CellState[];
  /** Number of entries that have landed, ignoring the ones still vanishing. */
  length: number;
  pointer: PointerState | null;
  /** 0..1 flash on the last cell when an `append` found the lane full. */
  overflow: number;
};

/** One entry being copied from a lane to the same cell of another lane. */
export type PacketState = {
  key: string;
  /** Lane indices. */
  from: number;
  to: number;
  /** 0-based cell. */
  slot: number;
  /** 0..1 along the way. */
  t: number;
  color: string;
  opacity: number;
};

/** The line a copy travels along, lit while it is on its way and fading afterwards. */
export type LinkState = {key: string; from: number; to: number; slot: number; strength: number; color: string};

export type CommitState = {
  /** Number of cells to the left of the marker; fractional while it slides. */
  position: number;
  /** Position it is heading for. */
  index: number;
  appear: number;
  /** 0..1 ping as it arrives. */
  pulse: number;
};

export type NoteState = {key: string; text: string; color: string; appear: number};

export type LogState = {
  capacity: number;
  lanes: LaneState[];
  packets: PacketState[];
  links: LinkState[];
  commit: CommitState | null;
  notes: NoteState[];
};

export type LogStateOptions = {
  /** Start the opening pop-in this many frames early, so frame 0 is not empty. */
  entranceLead?: number;
};

type Span = {start: number; end: number | null; color: string};
type Move = {frame: number; value: number};
type Entry = {text: string; color: string; at: number};
type Ghost = {slot: number; text: string; color: string; at: number; delay: number};
type Lane = {
  index: number;
  color: string;
  entries: Entry[];
  ghosts: Ghost[];
  /** Per cell: the frame until which a vanishing entry still occupies it. */
  busyUntil: number[];
  reads: Move[];
  overflowAt: number | null;
  misses: Array<{slot: number; frame: number}>;
};

const hex = (color: ColorName | undefined, fallback: string): string => (color ? COLOR_HEX[color] : fallback);

/** Strength of a sticky effect that fades in at `start` and out at `end`. */
const spanStrength = (span: Span | undefined, frame: number): number => {
  if (!span || frame < span.start) return 0;
  const rise = easeOut(ramp(frame, span.start, FADE));
  const fall = span.end === null ? 1 : 1 - easeOut(ramp(frame, span.end, FADE));
  return rise * fall;
};

/**
 * Where something that is told to move several times is at `frame`. Each move
 * starts from wherever the previous one had got to, so two moves in quick
 * succession never jump.
 */
const slide = (start: number, moves: readonly Move[], frame: number): number => {
  let position = start;
  moves.forEach((move, i) => {
    const until = Math.min(frame, moves[i + 1]?.frame ?? frame);
    position = lerp(position, move.value, easeInOut(ramp(until, move.frame, MOVE_FRAMES)));
  });
  return position;
};

export function computeLogState(visual: ResolvedLog, frame: number, options: LogStateOptions = {}): LogState {
  const lead = options.entranceLead ?? 0;
  const capacity = visual.capacity ?? DEFAULT_CAPACITY;

  const lanes = new Map<string, Lane>();
  visual.lanes.forEach((lane, index) => {
    if (lanes.has(lane.id)) return;
    lanes.set(lane.id, {
      index,
      color: COLOR_HEX[lane.color ?? (lane.kind ? KIND_COLOR[lane.kind] : 'cyan')],
      entries: [],
      ghosts: [],
      busyUntil: [],
      reads: [],
      overflowAt: null,
      misses: [],
    });
  });

  // The failure timeline is needed for every frame, including the future, so that
  // a copy already in flight knows whether its target will be up when it lands.
  const failEvents = new Map<string, Move[]>();
  for (const s of visual.steps) {
    if (s.do !== 'fail' && s.do !== 'recover') continue;
    const list = failEvents.get(s.lane) ?? [];
    const value = s.do === 'fail' ? 1 : 0;
    // A lane that is already down cannot fail again, and one that is up has nothing to recover from:
    // replaying either would shake or flash a lane whose state did not change.
    if ((list[list.length - 1]?.value ?? 0) === value) continue;
    list.push({frame: s.frame, value});
    failEvents.set(s.lane, list);
  }
  const isDownAt = (id: string, at: number): boolean => {
    let down = false;
    for (const event of failEvents.get(id) ?? []) if (event.frame <= at) down = event.value === 1;
    return down;
  };

  const glows = new Map<string, Span>();
  const pulses = new Map<string, number>();
  const raise = (id: string, strength: number): void => {
    if (strength > (pulses.get(id) ?? 0)) pulses.set(id, strength);
  };
  const commits: Move[] = [];
  const notes: Array<{key: string; text: string; color: string; start: number; end: number}> = [];
  const packets: PacketState[] = [];
  const links: LinkState[] = [];

  visual.steps.forEach((s, stepIndex) => {
    if (s.frame > frame) return;
    switch (s.do) {
      case 'append': {
        const lane = lanes.get(s.lane);
        if (!lane) break;
        const slot = lane.entries.length;
        if (slot >= capacity) {
          lane.overflowAt = s.frame;
          break;
        }
        lane.entries.push({text: s.text, color: hex(s.color, lane.color), at: Math.max(s.frame, lane.busyUntil[slot] ?? s.frame)});
        break;
      }
      case 'replicate': {
        const source = lanes.get(s.from);
        // A lane that is down sends nothing.
        if (!source || isDownAt(s.from, s.frame)) break;
        const snapshot = [...source.entries];
        let sent = false;
        for (const id of new Set(s.to)) {
          const target = lanes.get(id);
          if (!target || target === source) continue;
          const base = target.entries.length;
          const missing = snapshot.slice(base);
          if (missing.length === 0) continue;
          sent = true;

          let previous = -Infinity;
          const flights = missing.map((entry, k) => {
            const depart = Math.max(s.frame + k * REPLICATE_STAGGER, entry.at + SOURCE_SETTLE, previous + REPLICATE_STAGGER);
            previous = depart;
            return {entry, slot: base + k, depart, arrival: depart + HOP_FRAMES};
          });
          // Copies that land before the target goes down stay. From the first one that finds it down, every
          // later copy is lost too, even if the target is back by then: a log never has a hole in it.
          let lost = isDownAt(id, s.frame);

          for (const flight of flights) {
            const key = `${stepIndex}-${target.index}-${flight.slot}`;
            const {depart, arrival, slot} = flight;
            lost = lost || isDownAt(id, arrival);
            if (frame >= depart && frame < arrival) {
              const raw = (frame - depart) / HOP_FRAMES;
              packets.push({
                key,
                from: source.index,
                to: target.index,
                slot,
                t: easeInOut(raw),
                color: lost && raw > 0.6 ? theme.fail : flight.entry.color,
                opacity: Math.min(1, raw * 6) * (lost ? 1 - clamp01((raw - 0.75) * 4) : 1),
              });
            }
            const strength = frame < depart ? 0 : frame < arrival ? 1 : 1 - ramp(frame, arrival, 10);
            if (strength > 0) links.push({key, from: source.index, to: target.index, slot, strength, color: flight.entry.color});

            if (lost) {
              target.misses.push({slot, frame: arrival - 2});
            } else {
              // The entry starts to pop just before the copy lands, so there is never a frame with neither on screen.
              const landing = arrival - LAND_EARLY;
              target.entries.push({text: flight.entry.text, color: flight.entry.color, at: Math.max(landing, target.busyUntil[slot] ?? landing)});
              raise(id, bell(frame, arrival - 1, 14));
            }
          }
        }
        if (sent) raise(s.from, 0.6 * bell(frame, s.frame - 1, HOP_FRAMES + SOURCE_SETTLE + 2));
        break;
      }
      case 'commit':
        commits.push({frame: s.frame, value: Math.min(s.index, capacity)});
        break;
      case 'read': {
        const lane = lanes.get(s.lane);
        if (lane) lane.reads.push({frame: s.frame, value: Math.min(s.index, capacity) - 1});
        break;
      }
      case 'truncate': {
        const lane = lanes.get(s.lane);
        if (!lane) break;
        const count = Math.min(s.count, lane.entries.length);
        const kept = lane.entries.length - count;
        lane.entries.splice(kept, count).forEach((entry, k) => {
          // An entry still on its way in was never seen, so there is nothing to show leaving.
          if (entry.at > s.frame) return;
          const delay = (count - 1 - k) * TRUNCATE_STAGGER;
          lane.ghosts.push({slot: kept + k, text: entry.text, color: entry.color, at: s.frame, delay});
          lane.busyUntil[kept + k] = s.frame + delay + TRUNCATE_HOLD + TRUNCATE_VANISH;
        });
        break;
      }
      case 'fail':
      case 'recover':
        break; // handled through failEvents
      case 'highlight':
        for (const id of s.lanes) {
          const current = glows.get(id);
          // A lane that already glows only changes colour; restarting the fade would make it blink.
          glows.set(id, {start: current && current.end === null ? current.start : s.frame, end: null, color: hex(s.color, '')});
        }
        break;
      case 'clear':
        for (const span of glows.values()) if (span.end === null) span.end = s.frame;
        for (const note of notes) note.end = Math.min(note.end, s.frame);
        break;
      case 'note':
        for (const note of notes) note.end = Math.min(note.end, s.frame);
        notes.push({key: `note-${stepIndex}`, text: s.text, color: hex(s.color, COLOR_HEX.amber), start: s.frame, end: s.frame + NOTE_FRAMES});
        break;
    }
  });

  // The first commit sweeps in from the left edge, turning cells green as it passes.
  const commitPosition = slide(0, commits, frame);
  const lastCommit = commits[commits.length - 1];

  // Frame 0 of the video is its poster frame. With a head start the stagger gives way, so that even the
  // last lane is nearly in by then instead of half faded.
  const laneCount = visual.lanes.length;
  const stagger = lead > 0 && laneCount > 1 ? Math.min(ENTRANCE_STAGGER, Math.max(0, lead - ENTRANCE_SETTLE) / (laneCount - 1)) : ENTRANCE_STAGGER;

  const laneStates: LaneState[] = visual.lanes.map((def, index) => {
    const lane = lanes.get(def.id)!;
    const start = index * stagger - lead;

    let event: Move | null = null;
    for (const e of failEvents.get(def.id) ?? []) if (e.frame <= frame) event = e;
    const down = event?.value === 1;
    const failed = event === null ? 0 : down ? easeOut(ramp(frame, event.frame, 8)) : 1 - easeOut(ramp(frame, event.frame, 10));

    const cells: CellState[] = [];
    for (let slot = 0; slot < capacity; slot++) {
      const entry = lane.entries[slot];
      let ghost: Ghost | undefined;
      for (const g of lane.ghosts) if (g.slot === slot && frame < g.at + g.delay + TRUNCATE_HOLD + TRUNCATE_VANISH) ghost = g;
      let miss = 0;
      for (const m of lane.misses) if (m.slot === slot) miss = Math.max(miss, bell(frame, m.frame, MISS_FRAMES));
      cells.push({
        index: slot + 1,
        appear: fadeIn(frame, start + slot * CELL_STAGGER, FADE),
        entry:
          entry && frame >= entry.at
            ? {
                text: entry.text,
                color: entry.color,
                appear: pop(frame, entry.at),
                flash: bell(frame, entry.at, 18),
                committed: clamp01(commitPosition - slot),
              }
            : null,
        ghost: ghost
          ? {
              text: ghost.text,
              color: ghost.color,
              red: easeOut(ramp(frame, ghost.at, 5)),
              shake: shake(frame, ghost.at, TRUNCATE_HOLD + 2),
              vanish: easeIn(ramp(frame, ghost.at + ghost.delay + TRUNCATE_HOLD, TRUNCATE_VANISH)),
              committed: clamp01(commitPosition - slot),
            }
          : null,
        miss,
      });
    }

    const firstRead = lane.reads[0];
    const lastRead = lane.reads[lane.reads.length - 1];
    const glow = glows.get(def.id);
    return {
      id: def.id,
      label: def.label,
      kind: def.kind ?? null,
      color: lane.color,
      appear: pop(frame, start),
      failed,
      shake: down ? shake(frame, event!.frame) : 0,
      glow: spanStrength(glow, frame),
      glowColor: glow?.color || lane.color,
      pulse: clamp01((pulses.get(def.id) ?? 0) + (event && !down ? bell(frame, event.frame, 24) : 0)),
      cells,
      length: lane.entries.filter((entry) => frame >= entry.at).length,
      pointer:
        firstRead && lastRead
          ? {
              slot: slide(firstRead.value, lane.reads.slice(1), frame),
              index: lastRead.value + 1,
              appear: pop(frame, firstRead.frame),
              pulse: bell(frame, lastRead.frame, 20),
            }
          : null,
      overflow: lane.overflowAt === null ? 0 : bell(frame, lane.overflowAt, 18),
    };
  });

  return {
    capacity,
    lanes: laneStates,
    packets,
    links,
    commit: lastCommit
      ? {
          position: commitPosition,
          index: lastCommit.value,
          appear: fadeIn(frame, commits[0]!.frame, FADE),
          pulse: bell(frame, lastCommit.frame + MOVE_FRAMES - 6, 20),
        }
      : null,
    notes: notes
      .map((note) => ({
        key: note.key,
        text: note.text,
        color: note.color,
        appear: pop(frame, note.start) * (1 - easeOut(ramp(frame, note.end, FADE))),
      }))
      .filter((note) => note.appear > 0.01),
  };
}
