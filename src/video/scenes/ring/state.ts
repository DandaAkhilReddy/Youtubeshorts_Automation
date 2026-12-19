/**
 * What a hash ring looks like at a given frame.
 *
 * `computeRingState` replays every step that has started by `frame` and returns
 * plain numbers and colours. Like the diagram scene's state it is a pure function
 * of its arguments, so any frame can be drawn without the ones before it.
 *
 * Ownership is logical and instant (a key belongs to the first member node at or
 * after its position, clockwise); what the viewer sees lags behind it: a dot
 * walks from the key to its new owner and the key only changes colour when the
 * dot arrives.
 */
import type {ResolvedRing} from '../../../core/resolve';
import type {ColorName} from '../../../core/storyboard';
import {bell, clamp01, easeInOut, easeOut, pop, ramp, shake} from '../../kit/anim';
import {COLOR_HEX, theme} from '../../theme';

/** Frames between two nodes popping in at the start of a scene. */
const ENTRANCE_STAGGER = 3;
/** Frames between two keys of the same `place` step. */
export const KEY_STAGGER = 4;
/** Keys that open the scene already on the ring pop in from this frame, just behind the nodes. */
const SEATED_KEYS_AT = 8;
/** Frames a key takes to drop onto the ring. */
const DROP_FRAMES = 10;
/** A freshly placed key waits this long before its dot sets off. */
export const WALK_DELAY = 9;
/** Keys start moving this long after a node joins, so the node is seen first. */
export const ADD_DELAY = 8;
/** Keys start moving this long after a node fails, so the cross is seen first. */
export const REMOVE_DELAY = 10;
/** Frames between two keys setting off after the same `add` or `remove`. */
const MOVE_STAGGER = 3;
/** A removed node keeps its red cross this long before it fades away. */
const LEAVE_HOLD = 22;
const LEAVE_FADE = 14;
/** Frames a key takes to change colour once its dot has arrived. */
const RECOLOR_FRAMES = 8;
const ARC_SWEEP_FRAMES = 18;
const NOTE_FRAMES = 84;
/** How long the "n / m keys moved" readout stays up. */
const TALLY_FRAMES = 110;
const NEW_BADGE_FRAMES = 80;
const FADE = 8;
/** Frames a walking dot takes to fade when the ring changes before it arrives. */
const CANCEL_FADE = 6;

/** Colours given to nodes that do not name one. Red comes last because it reads as failure. */
const DEFAULT_NODE_COLORS: ColorName[] = ['cyan', 'violet', 'amber', 'green', 'pink', 'blue', 'slate', 'red'];

/** A key that nobody owns yet (or any more). */
export const unownedColor = (): string => theme.text;

/**
 * Frames a dot takes to walk `span` degrees. A short walk matches a message
 * crossing one arrow in the diagram scene; a walk around most of the ring is
 * slower, but capped so the scene never waits on it.
 */
export const walkFrames = (span: number): number => Math.round(Math.min(44, 14 + span / 9));

/** Degrees travelled going clockwise from `from` to `to`, in [0, 360). */
export const clockwise = (from: number, to: number): number => (((to - from) % 360) + 360) % 360;

/** The member that owns `pos`: the first one at or after it, clockwise. Null on an empty ring. */
export function ownerOf<T extends {id: string; pos: number}>(pos: number, members: readonly T[]): T | null {
  let best: T | null = null;
  let bestDistance = Infinity;
  for (const node of members) {
    const distance = clockwise(pos, node.pos);
    if (distance < bestDistance) {
      best = node;
      bestDistance = distance;
    }
  }
  return best;
}

/** Blend two "#RRGGBB" colours. Returns "#RRGGBB" so the result still works with `hexToRgba`. */
export const mixHex = (a: string, b: string, t: number): string => {
  const x = clamp01(t);
  if (x <= 0) return a;
  if (x >= 1) return b;
  const channel = (hex: string, i: number): number => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * x)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase()}`;
};

export type RingNodeState = {
  id: string;
  label: string;
  pos: number;
  color: string;
  /** Owns keys at this frame. A node that is fading out is no longer a member. */
  member: boolean;
  /** 0 = not there, 1 = fully in. May overshoot slightly while popping. */
  appear: number;
  /** 0..1 red cross of a node that has just left. */
  failed: number;
  shake: number;
  glow: number;
  glowColor: string;
  pulse: number;
  /** "new" chip on a node that has just joined. */
  badge: {text: string; color: string; appear: number} | null;
};

export type RingKeyState = {
  id: string;
  label: string;
  pos: number;
  /** 0 until placed, then pops to 1. */
  appear: number;
  /** 0 = still above the ring, 1 = seated on it. */
  seat: number;
  /** Current colour: unowned white, then its owner's colour once the dot has arrived. */
  color: string;
  /** Logical owner at this frame, even if the dot is still on its way. */
  owner: string | null;
  glow: number;
  glowColor: string;
  /** 0..1 flash when the key sets off for, or is claimed by, a new owner. */
  flash: number;
  /** 0..1 pushed into the background while other keys move. */
  dim: number;
};

/**
 * How much larger than its place the label of a key is drawn: it swells for a moment as the key
 * flashes. A highlight is light and colour only, as on a card (see `cardSwell`): it can outlast its
 * scene, and a label of another size would show twice while the next scene dissolves in.
 */
export const keySwell = (key: Pick<RingKeyState, 'flash' | 'glow'>): number => 1 + 0.1 * key.flash;

/** A dot walking clockwise along the ring from a key to its owner, and the path it lights. */
export type RingWalkState = {
  key: string;
  keyId: string;
  to: string;
  /** Start angle and clockwise length of the whole walk, in degrees. */
  from: number;
  span: number;
  /** 0..1 along the walk. */
  t: number;
  color: string;
  /** Opacity of the dot itself; 0 once it has arrived. */
  head: number;
  /** 0..1 brightness of the path behind the dot; lingers briefly after arrival. */
  trace: number;
};

/** The stretch of ring that ends at one node, tinted in the colour of whoever owns it now. */
export type RingOwnedArcState = {
  key: string;
  from: number;
  span: number;
  owner: string | null;
  color: string | null;
  /** Colour before the latest change of owner, while the new one sweeps over it. */
  prevColor: string | null;
  /** 0..1 how far the new colour has swept clockwise over the arc. */
  sweep: number;
  opacity: number;
};

export type RingLitArcState = {key: string; from: number; span: number; color: string; draw: number; opacity: number};
export type RingNoteState = {key: string; text: string; color: string; appear: number};
/** "moved / total keys moved" after a node joined or left. */
export type RingTallyState = {key: string; moved: number; total: number; color: string; appear: number};

export type RingState = {
  /** 0..1 how much of the ring line is drawn. */
  ringDraw: number;
  nodes: RingNodeState[];
  keys: RingKeyState[];
  walks: RingWalkState[];
  ownedArcs: RingOwnedArcState[];
  litArcs: RingLitArcState[];
  notes: RingNoteState[];
  tally: RingTallyState | null;
};

export type RingStateOptions = {
  /** Start the opening animation this many frames early, so frame 0 is not empty. */
  entranceLead?: number;
};

type Span = {start: number; end: number | null; color: string};
type Hop = {
  key: string;
  start: number;
  arrive: number;
  to: string | null;
  span: number;
  color: string;
  /** Set when the ring changed under a dot that was still walking: it fades out where it is and never arrives. */
  cancelledAt: number | null;
};
type KeyTrack = {
  placedAt: number | null;
  owner: string | null;
  /** Colour before any dot has arrived. */
  base: string;
  /** Already on the ring when the scene opened, so it never drops. */
  seated: boolean;
  hops: Hop[];
  flashes: number[];
};
/** While keys move after a join or a leave, the keys that stay put step back. */
type Focus = {start: number; end: number; bystanders: Set<string>};
type Presence = {frame: number; joined: boolean; /** Joined after having left earlier in the scene. */ returning: boolean};
type Tally = {key: string; moved: number; total: number; color: string; start: number; end: number};

/** The part of a colour sweep, as fractions of its duration, during which it crosses one piece of the ring. */
type SweepWindow = {from: number; to: number};
const FULL_SWEEP: SweepWindow = {from: 0, to: 1};

/** An effect that was cleared on the very frame it started is never drawn, not even as a blip. */
const lived = (start: number, end: number | null): boolean => end === null || end > start;

const spanStrength = (span: Span | undefined, frame: number): number => {
  if (!span || frame < span.start || !lived(span.start, span.end)) return 0;
  const rise = easeOut(ramp(frame, span.start, FADE));
  const fall = span.end === null ? 1 : 1 - easeOut(ramp(frame, span.end, FADE));
  return rise * fall;
};

export function computeRingState(visual: ResolvedRing, frame: number, options: RingStateOptions = {}): RingState {
  const lead = options.entranceLead ?? 0;
  const nodesDef = visual.nodes;
  const keysDef = visual.keys ?? [];
  const colorOfNode = new Map(
    nodesDef.map((node, index) => [node.id, COLOR_HEX[node.color ?? DEFAULT_NODE_COLORS[index % DEFAULT_NODE_COLORS.length]!]]),
  );
  const nodeById = new Map(nodesDef.map((node) => [node.id, node]));
  const keyById = new Map(keysDef.map((key) => [key.id, key]));

  const members = new Set(nodesDef.filter((node) => !node.hidden).map((node) => node.id));
  const memberList = (): typeof nodesDef => nodesDef.filter((node) => members.has(node.id));
  const presence = new Map<string, Presence>();
  const departed = new Set<string>();

  const tracks = new Map<string, KeyTrack>(keysDef.map((key) => [key.id, {placedAt: null, owner: null, base: unownedColor(), seated: false, hops: [], flashes: []}]));
  const focuses: Focus[] = [];
  const glows = new Map<string, Span>();
  const litArcs: Array<{key: string; from: number; span: number; color: string; start: number; end: number | null}> = [];
  const notes: Array<{key: string; text: string; color: string; start: number; end: number}> = [];
  // Held in an object because it is assigned from closures, which TypeScript's narrowing cannot follow.
  const tally: {current: Tally | null} = {current: null};

  // The ring is cut at every node position, hidden nodes included, so the pieces
  // never change shape: a join or a leave only changes which colour a piece has.
  const sorted = [...nodesDef].sort((a, b) => a.pos - b.pos);
  const pieces = sorted.flatMap((node, index) => {
    const previous = sorted[(index - 1 + sorted.length) % sorted.length]!;
    const span = sorted.length === 1 ? 360 : clockwise(previous.pos, node.pos);
    if (span === 0) return [];
    return [{end: node, from: previous.pos, span, owner: ownerOf(node.pos, memberList())?.id ?? null, prev: null as string | null, changedAt: -Infinity, window: FULL_SWEEP}];
  });

  const hop = (keyId: string, start: number, to: string | null): Hop => {
    const key = keyById.get(keyId)!;
    const target = to === null ? undefined : nodeById.get(to);
    const span = target ? clockwise(key.pos, target.pos) : 0;
    return {
      key: `${keyId}@${start}`,
      start,
      arrive: start + (target ? walkFrames(span) : 0),
      to,
      span,
      color: to === null ? unownedColor() : colorOfNode.get(to)!,
      cancelledAt: null,
    };
  };

  /** Re-home every placed key after the membership changed at `at`. */
  const rehome = (at: number, delay: number, tallyColor: (movedTo: string | null) => string, stepIndex: number, wasEmpty = false): void => {
    const list = memberList();
    const movers: Array<{id: string; to: string | null; distance: number}> = [];
    const bystanders = new Set<string>();
    let redirected = 0;
    for (const key of keysDef) {
      const track = tracks.get(key.id)!;
      if (track.placedAt === null) continue;
      const next = ownerOf(key.pos, list);
      const nextId = next?.id ?? null;
      // A key that is still on its way in has shown no owner yet. Whatever the ring
      // looks like when its first dot sets off is simply where it goes: it neither
      // moved nor stayed, so it is not counted and not pushed into the background.
      const firstWalkAt = track.placedAt + WALK_DELAY;
      if (!track.seated && firstWalkAt > at) {
        if (nextId !== track.owner) {
          track.owner = nextId;
          track.hops = nextId === null ? [] : [hop(key.id, firstWalkAt, nextId)];
        }
        continue;
      }
      if (nextId === track.owner) {
        bystanders.add(key.id);
        continue;
      }
      track.owner = nextId;
      for (const earlier of track.hops) {
        if (earlier.cancelledAt === null && earlier.start <= at && earlier.arrive > at) earlier.cancelledAt = at;
      }
      const pending = track.hops[track.hops.length - 1];
      if (pending && pending.start > at) {
        // Its dot has not set off yet: send it straight to the right node instead of walking twice.
        track.hops[track.hops.length - 1] = hop(key.id, pending.start, nextId);
        redirected++;
        continue;
      }
      movers.push({id: key.id, to: nextId, distance: next ? clockwise(key.pos, next.pos) : 0});
    }
    // Keys nearest their new owner set off first, so the dots do not bunch up.
    movers.sort((a, b) => a.distance - b.distance);
    let lastArrival = at + delay;
    movers.forEach((mover, order) => {
      const track = tracks.get(mover.id)!;
      const moved = hop(mover.id, at + delay + order * MOVE_STAGGER, mover.to);
      track.hops.push(moved);
      track.flashes.push(moved.start - 3);
      lastArrival = Math.max(lastArrival, moved.arrive);
    });
    for (const focus of focuses) focus.end = Math.min(focus.end, at);
    if (movers.length > 0 && bystanders.size > 0) {
      focuses.push({start: at + 3, end: lastArrival + 14, bystanders});
    }
    // A membership change hands an unbroken run of pieces to a new owner. The new
    // colour crosses the run in one clockwise sweep, towards the node the keys are
    // walking to, instead of every piece filling in on its own.
    const size = pieces.length;
    const nextOwner = pieces.map((piece) => ownerOf(piece.end.pos, list)?.id ?? null);
    const changed = pieces.map((piece, i) => nextOwner[i] !== piece.owner);
    let first = changed.findIndex((isChanged, i) => isChanged && !changed[(i - 1 + size) % size]);
    // The whole ring changed hands: the sweep ends at the new owner.
    if (first < 0 && changed[0]) first = (pieces.findIndex((piece) => piece.end.id === nextOwner[0]) + 1) % size;
    let run: number[] = [];
    const sweepRun = (): void => {
      const length = run.reduce((sum, i) => sum + pieces[i]!.span, 0);
      let covered = 0;
      for (const i of run) {
        const piece = pieces[i]!;
        piece.prev = piece.owner;
        piece.owner = nextOwner[i] ?? null;
        piece.changedAt = at + delay;
        piece.window = {from: covered / length, to: (covered + piece.span) / length};
        covered += piece.span;
      }
      run = [];
    };
    for (let n = 0; first >= 0 && n < size; n++) {
      const i = (first + n) % size;
      if (changed[i]) run.push(i);
      else sweepRun();
    }
    sweepRun();
    const moved = movers.length + redirected;
    const total = moved + bystanders.size;
    // Keys that lose their last node, or find the first one, changed from or to
    // having no owner at all. "Moved" would be the wrong word for either.
    tally.current =
      total > 0 && list.length > 0 && !wasEmpty
        ? {key: `tally-${stepIndex}`, moved, total, color: tallyColor(movers[0]?.to ?? null), start: at + delay + 2, end: at + delay + 2 + TALLY_FRAMES}
        : null;
  };

  visual.steps.forEach((s, stepIndex) => {
    if (s.frame > frame) return;
    switch (s.do) {
      case 'place': {
        // Keys placed on the scene's very first frame ("@start") were on the ring
        // all along: a topic told over several ring scenes must not replay every
        // drop and walk each time the scene changes. They come in with the nodes.
        const opening = s.frame <= 0;
        // The count of an earlier join or leave says nothing about keys that land or are looked up now.
        if (tally.current) tally.current.end = Math.min(tally.current.end, s.frame);
        s.keys.forEach((keyId, order) => {
          const key = keyById.get(keyId);
          const track = tracks.get(keyId);
          if (!key || !track) return;
          const at = s.frame + order * KEY_STAGGER;
          const first = track.placedAt === null;
          if (first) {
            track.owner = ownerOf(key.pos, memberList())?.id ?? null;
            if (opening) {
              track.placedAt = SEATED_KEYS_AT + order * 2 - lead;
              track.seated = true;
              track.base = track.owner === null ? unownedColor() : colorOfNode.get(track.owner)!;
              return;
            }
            track.placedAt = at;
          } else {
            // Placing a key again is a lookup: the dot walks to the owner once more.
            track.flashes.push(at);
          }
          if (track.owner !== null) track.hops.push(hop(keyId, at + (first ? WALK_DELAY : 0), track.owner));
        });
        break;
      }
      case 'add': {
        const node = nodeById.get(s.node);
        if (!node || members.has(node.id)) break;
        const wasEmpty = members.size === 0;
        members.add(node.id);
        presence.set(node.id, {frame: s.frame, joined: true, returning: departed.has(node.id)});
        rehome(s.frame, ADD_DELAY, () => colorOfNode.get(node.id)!, stepIndex, wasEmpty);
        break;
      }
      case 'remove': {
        const node = nodeById.get(s.node);
        if (!node || !members.has(node.id)) break;
        members.delete(node.id);
        departed.add(node.id);
        presence.set(node.id, {frame: s.frame, joined: false, returning: false});
        rehome(s.frame, REMOVE_DELAY, (movedTo) => (movedTo ? colorOfNode.get(movedTo)! : COLOR_HEX.slate), stepIndex);
        break;
      }
      case 'highlight':
        for (const id of s.ids) {
          const lit = glows.get(id);
          // Highlighting what already glows only changes its colour; restarting the fade would blink.
          const start = lit && lit.end === null ? lit.start : s.frame;
          glows.set(id, {start, end: null, color: s.color ? COLOR_HEX[s.color] : ''});
        }
        break;
      case 'arc':
        litArcs.push({
          key: `arc-${stepIndex}`,
          from: s.from,
          // An arc that ends where it starts would be invisible; read it as the whole ring.
          span: clockwise(s.from, s.to) || 360,
          color: COLOR_HEX[s.color ?? 'amber'],
          start: s.frame,
          end: null,
        });
        break;
      case 'clear':
        for (const span of glows.values()) if (span.end === null) span.end = s.frame;
        for (const arc of litArcs) if (arc.end === null) arc.end = s.frame;
        for (const note of notes) note.end = Math.min(note.end, s.frame);
        if (tally.current) tally.current.end = Math.min(tally.current.end, s.frame);
        break;
      case 'note':
        for (const note of notes) note.end = Math.min(note.end, s.frame);
        notes.push({key: `note-${stepIndex}`, text: s.text, color: COLOR_HEX[s.color ?? 'amber'], start: s.frame, end: s.frame + NOTE_FRAMES});
        break;
    }
  });

  const allHops = [...tracks.values()].flatMap((track) => track.hops).filter((h) => h.cancelledAt === null);
  const arrivalPulse = (nodeId: string): number =>
    allHops.reduce((strongest, h) => (h.to === nodeId ? Math.max(strongest, bell(frame, h.arrive - 1, 14)) : strongest), 0);

  // Counted over visible nodes only, so hidden ones leave no gap in the opening stagger.
  const entranceOrder = new Map(nodesDef.filter((node) => !node.hidden).map((node, order) => [node.id, order]));
  const nodes: RingNodeState[] = nodesDef.map((node) => {
    const color = colorOfNode.get(node.id)!;
    const event = presence.get(node.id);
    const glow = glows.get(node.id);
    let appear = 0;
    let failed = 0;
    let wobble = 0;
    let badge: RingNodeState['badge'] = null;
    let pulse = arrivalPulse(node.id);
    if (!event) {
      appear = node.hidden ? 0 : pop(frame, (entranceOrder.get(node.id) ?? 0) * ENTRANCE_STAGGER - lead);
    } else if (event.joined) {
      appear = pop(frame, event.frame);
      pulse += bell(frame, event.frame + 2, 26);
      const badgeAppear = pop(frame, event.frame + 5) * (1 - easeOut(ramp(frame, event.frame + NEW_BADGE_FRAMES, FADE)));
      if (badgeAppear > 0.01) badge = {text: event.returning ? 'back' : 'new', color: COLOR_HEX.green, appear: badgeAppear};
    } else {
      appear = 1 - easeOut(ramp(frame, event.frame + LEAVE_HOLD, LEAVE_FADE));
      failed = easeOut(ramp(frame, event.frame, 8));
      wobble = shake(frame, event.frame);
    }
    return {
      id: node.id,
      label: node.label,
      pos: node.pos,
      color,
      member: members.has(node.id),
      appear,
      failed,
      shake: wobble,
      glow: spanStrength(glow, frame),
      glowColor: glow?.color || color,
      pulse: clamp01(pulse),
      badge,
    };
  });

  const keys: RingKeyState[] = keysDef.map((key) => {
    const track = tracks.get(key.id)!;
    const glow = glows.get(key.id);
    let color = track.base;
    let flash = 0;
    // Applied in step order, so a later change of owner always wins over an earlier, slower dot.
    for (const h of track.hops) {
      if (h.cancelledAt !== null) continue;
      color = mixHex(color, h.color, ramp(frame, h.arrive, RECOLOR_FRAMES));
      flash = Math.max(flash, bell(frame, h.arrive - 1, 16));
    }
    for (const at of track.flashes) flash = Math.max(flash, bell(frame, at, 16));
    let dim = 0;
    for (const focus of focuses) {
      if (!focus.bystanders.has(key.id) || frame < focus.start) continue;
      dim = Math.max(dim, easeOut(ramp(frame, focus.start, FADE)) * (1 - easeOut(ramp(frame, focus.end, 10))));
    }
    const placedAt = track.placedAt;
    return {
      id: key.id,
      label: key.label,
      pos: key.pos,
      appear: placedAt === null ? 0 : pop(frame, placedAt),
      seat: placedAt === null ? 0 : track.seated ? 1 : easeOut(ramp(frame, placedAt, DROP_FRAMES)),
      color,
      owner: track.owner,
      glow: spanStrength(glow, frame),
      glowColor: glow?.color || color,
      flash,
      dim,
    };
  });

  const walks: RingWalkState[] = [];
  for (const [keyId, track] of tracks) {
    const key = keyById.get(keyId)!;
    for (const h of track.hops) {
      if (h.to === null || frame < h.start) continue;
      const duration = h.arrive - h.start;
      const raw = clamp01((frame - h.start) / duration);
      const cancelled = h.cancelledAt !== null && frame >= h.cancelledAt;
      const fade = cancelled ? 1 - ramp(frame, h.cancelledAt!, CANCEL_FADE) : 1;
      const trace = cancelled ? fade : frame < h.arrive ? 1 : 1 - ramp(frame, h.arrive, 12);
      if (trace <= 0) continue;
      walks.push({
        key: h.key,
        keyId,
        to: h.to,
        from: key.pos,
        span: h.span,
        t: easeInOut(raw),
        color: h.color,
        head: frame < h.arrive ? Math.min(1, raw * 6) * fade : 0,
        trace,
      });
    }
  }

  const tint = easeOut(ramp(frame, 6 - lead, 12));
  const ownedArcs: RingOwnedArcState[] = pieces.map((piece) => ({
    key: `piece-${piece.end.id}`,
    from: piece.from,
    span: piece.span,
    owner: piece.owner,
    color: piece.owner === null ? null : colorOfNode.get(piece.owner)!,
    prevColor: piece.prev === null ? null : colorOfNode.get(piece.prev)!,
    sweep:
      piece.changedAt === -Infinity
        ? 1
        : clamp01((easeInOut(ramp(frame, piece.changedAt, ARC_SWEEP_FRAMES)) - piece.window.from) / Math.max(1e-6, piece.window.to - piece.window.from)),
    opacity: tint,
  }));

  const currentTally = tally.current && lived(tally.current.start, tally.current.end) ? tally.current : null;
  const tallyAppear = currentTally ? pop(frame, currentTally.start) * (1 - easeOut(ramp(frame, currentTally.end, FADE))) : 0;

  return {
    ringDraw: easeOut(ramp(frame, -lead, 16)),
    nodes,
    keys,
    walks,
    ownedArcs,
    litArcs: litArcs
      .filter((arc) => lived(arc.start, arc.end))
      .map((arc) => ({
        key: arc.key,
        from: arc.from,
        span: arc.span,
        color: arc.color,
        draw: easeInOut(ramp(frame, arc.start, 14)),
        opacity: arc.end === null ? 1 : 1 - easeOut(ramp(frame, arc.end, FADE)),
      }))
      .filter((arc) => arc.opacity > 0.01),
    notes: notes
      .filter((note) => lived(note.start, note.end))
      .map((note) => ({key: note.key, text: note.text, color: note.color, appear: pop(frame, note.start) * (1 - easeOut(ramp(frame, note.end, FADE)))}))
      .filter((note) => note.appear > 0.01),
    tally:
      currentTally && tallyAppear > 0.01
        ? {key: currentTally.key, moved: currentTally.moved, total: currentTally.total, color: currentTally.color, appear: tallyAppear}
        : null,
  };
}
