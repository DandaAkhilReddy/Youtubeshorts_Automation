/**
 * What a sequence diagram looks like at a given frame.
 *
 * `computeSequenceState` is a pure function of its arguments: it returns plain
 * numbers (how visible each card is, how far each arrow has been drawn, how
 * bright each message still is), so any frame can be drawn on its own.
 */
import type {ResolvedSequence} from '../../../core/resolve';
import type {NodeKind} from '../../../core/storyboard';
import {bell, clamp01, easeInOut, easeOut, pop, ramp, shake} from '../../kit/anim';
import {colorOf, theme} from '../../theme';
import {orderMessages} from './layout';
import {EXIT_FRAMES} from '../transition';

/** Frames a message normally takes to cross its arrow, however long the arrow is. */
export const HOP_FRAMES = 16;
/** Frames an older message takes to calm down once a newer one fires. */
export const SETTLE_FRAMES = 14;
/** Frames between two actors popping in at the start of a scene. */
export const ENTRANCE_STAGGER = 3;
/**
 * Frames after the last actor starts popping in before the first message may
 * fire: by then every card is in and every lifeline has passed the top rows.
 */
export const ENTRANCE_SETTLE = 8;
/**
 * A message has landed this many frames before its scene ends: the scene fades
 * out over its last `EXIT_FRAMES`, and an arrow that is still being drawn then
 * is never really seen.
 */
export const LATE_RESERVE = EXIT_FRAMES + 6;
/** Fastest a hurried message crosses its arrow. */
export const MIN_HOP_FRAMES = 8;
const LIFELINE_DELAY = 4;
const LIFELINE_FRAMES = 14;
const DOT_FADE = 5;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export type MessageKind = 'call' | 'reply' | 'async' | 'fail';

export type ActorState = {
  id: string;
  kind: NodeKind;
  label: string;
  color: string;
  /** 0 = not there, 1 = fully in. May overshoot slightly while popping. */
  appear: number;
  /** 0..1 how much of the lifeline has been drawn, top to bottom. */
  lifeline: number;
  /** 0..1 while one of its messages is on the way. */
  glow: number;
  /** 0..1 one-off ping as a message arrives. */
  pulse: number;
};

export type MessageState = {
  /** Row of the message, top to bottom. */
  index: number;
  from: string;
  to: string;
  self: boolean;
  label: string;
  kind: MessageKind;
  color: string;
  /** 0 until the message fires, then pops to 1 (may overshoot slightly). Drives the label. */
  appear: number;
  /** 0..1 how much of the arrow is drawn; the travelling dot sits at its tip. */
  progress: number;
  /** 0..1 arrowhead, or the cross of a failed message. */
  head: number;
  /** Opacity of the travelling dot. */
  dot: number;
  /** 0..1 flash where the message lands. */
  impact: number;
  /** Wobble in [-1, 1] of a failed message's cross. */
  shake: number;
  /** 1 while this is the newest message, easing to 0 once a later one fires. */
  fresh: number;
};

export type SequenceState = {actors: ActorState[]; messages: MessageState[]};

export type SequenceStateOptions = {
  /** Start the opening pop-in this many frames early, so frame 0 is not empty. */
  entranceLead?: number;
  /** Length of the scene in frames, when known. A message cued in its last moments is hurried so that it lands before the scene leaves. */
  sceneFrames?: number;
};

/**
 * First frame at which a message may fire. A cue on the first word of a scene
 * ("@start") would otherwise send a message out of an actor that is not on
 * screen yet.
 */
export const firstMessageFrame = (actorCount: number, entranceLead = 0): number =>
  Math.max(0, (Math.max(1, actorCount) - 1) * ENTRANCE_STAGGER - entranceLead + ENTRANCE_SETTLE);

export type MessageTiming = {
  /** Frame the message fires at. */
  start: number;
  /** Frames it takes to cross its arrow. */
  hop: number;
};

/**
 * When each message of `orderMessages` fires and how long it travels.
 *
 * A cue is honoured except at the two ends of a scene: a message waits for the
 * actors to be on screen, and one cued on the last words crosses faster (or, at
 * the very end, starts early) so it has landed before the scene fades out.
 * Both adjustments keep the order of the cues; messages they push onto the
 * same frame fire together, exactly as messages sharing a cue do.
 */
export function messageTimings(visual: ResolvedSequence, options: SequenceStateOptions = {}): MessageTiming[] {
  const earliest = firstMessageFrame(visual.actors.length, options.entranceLead ?? 0);
  const sceneFrames = options.sceneFrames;
  const deadline = sceneFrames !== undefined && Number.isFinite(sceneFrames) ? sceneFrames - LATE_RESERVE : null;
  return orderMessages(visual.messages).map((message) => {
    let start = Math.max(message.frame, earliest);
    let hop = HOP_FRAMES;
    if (deadline !== null && start + hop > deadline) {
      hop = clamp(deadline - start, MIN_HOP_FRAMES, HOP_FRAMES);
      start = Math.max(earliest, Math.min(start, deadline - hop));
    }
    return {start, hop};
  });
}

export function computeSequenceState(visual: ResolvedSequence, frame: number, options: SequenceStateOptions = {}): SequenceState {
  const lead = options.entranceLead ?? 0;
  const ordered = orderMessages(visual.messages);
  const timings = messageTimings(visual, options);
  const colorOfActor = new Map<string, string>();
  for (const actor of visual.actors) {
    if (!colorOfActor.has(actor.id)) colorOfActor.set(actor.id, colorOf(actor.color, actor.kind));
  }

  const glows = new Map<string, number>();
  const pulses = new Map<string, number>();
  const raise = (map: Map<string, number>, id: string, strength: number): void => {
    if (strength > (map.get(id) ?? 0)) map.set(id, strength);
  };

  const messages: MessageState[] = ordered.map((message, index) => {
    const kind: MessageKind = message.kind ?? 'call';
    const failed = kind === 'fail';
    const {start, hop} = timings[index]!;
    const arrival = start + hop;
    const raw = ramp(frame, start, hop);
    const fired = frame >= start;

    // Messages that share a frame are equally new: only a strictly later one calms them.
    const next = timings.find((other) => other.start > start);
    const fresh = next ? 1 - easeOut(ramp(frame, next.start, SETTLE_FRAMES)) : 1;

    if (fired) {
      raise(glows, message.from, bell(frame, start - 1, hop + 2));
      // A failed message never reaches the receiver, so nothing pings.
      if (!failed) raise(pulses, message.to, bell(frame, arrival - 1, 14));
    }

    return {
      index,
      from: message.from,
      to: message.to,
      self: message.from === message.to,
      label: message.label,
      kind,
      color: failed ? theme.fail : (colorOfActor.get(message.from) ?? theme.textDim),
      appear: pop(frame, start),
      progress: fired ? easeInOut(raw) : 0,
      head: pop(frame, arrival - 3),
      dot: fired ? Math.min(1, raw * 6) * (1 - ramp(frame, arrival, DOT_FADE)) : 0,
      impact: bell(frame, arrival - 1, failed ? 22 : 16),
      shake: failed ? shake(frame, arrival - 1) : 0,
      fresh,
    };
  });

  const seen = new Set<string>();
  const actors: ActorState[] = [];
  visual.actors.forEach((actor, index) => {
    if (seen.has(actor.id)) return;
    seen.add(actor.id);
    const start = index * ENTRANCE_STAGGER - lead;
    actors.push({
      id: actor.id,
      kind: actor.kind,
      label: actor.label,
      color: colorOfActor.get(actor.id)!,
      appear: pop(frame, start),
      lifeline: easeOut(ramp(frame, start + LIFELINE_DELAY, LIFELINE_FRAMES)),
      glow: clamp01((glows.get(actor.id) ?? 0) * 0.55),
      pulse: clamp01(pulses.get(actor.id) ?? 0),
    });
  });

  return {actors, messages};
}
