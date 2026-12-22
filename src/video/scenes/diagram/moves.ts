/**
 * The moves of style 2 on a diagram: a box dropped into place (`drop`), an arrow that snaps (`snap`) and a line plugged
 * in (`plug`). Each lands on its cue word: it starts early by its own length (`lead`, which the resolver gives it),
 * never before its scene. Here are their frames and what of each shows at a frame, as plain numbers: the state
 * (state.ts) works them into the diagram and the scene draws them. Pure.
 */
import {MOVE_LEAD, type Move, type ResolvedDiagram} from '../../../core/resolve';
import {clamp01, easeInOut, ramp} from '../../kit/anim';

/**
 * A drop: its box falls `height` px into place and squashes for `squash` frames as it lands, fading in over `fade`
 * frames. One cued as its scene starts still falls over `least` frames.
 */
export const DROP = {height: 90, least: 4, squash: 3, fade: 3} as const;
/** How far the head of a message of style 2 that travels as a thing reaches from its middle, in px (layout.ts). */
export const BIG_CARGO_RADIUS = 44;
/** The camera (camera.ts) starts a zoom this many frames before its word; a big word leaves ahead of it (state.ts). */
export const CAMERA_LEAD = 7;

/**
 * A plug: its line grows over `least` frames at the least; then its head slides `slide` px into the socket over `seat`
 * frames and fades over `head`, the new line stays lit for `lit` frames, the box it seats into is pushed `push.px` px
 * along the way it came and back over `push.frames`, and a spark flies for `spark`.
 */
export const PLUG = {least: 6, seat: 4, head: 8, slide: 14, lit: 16, push: {px: 6, frames: 8}, spark: 10} as const;

/**
 * A snap: its arrow strains for `least` frames at the least, trembling `tremble` px, and breaks in its middle; its
 * halves spring apart to `gap` px either side over `recoil` frames, a burst flies for `spark` and they are lit red for
 * `flash`. A `clear` mends it over `mend` frames.
 */
export const SNAP = {least: 2, tremble: 6, recoil: 9, gap: 24, spark: 9, flash: 24, mend: 8} as const;

export type MoveFrames = {start: number; land: number};

/** When a move starts and when it lands: at its cue word, unless the cue is so near its scene's start that it has not the time to get there. */
export function moveFrames(step: {do: Move; frame: number; lead?: number}, least: number): MoveFrames {
  const lead = step.lead ?? Math.min(MOVE_LEAD[step.do], Math.max(0, step.frame));
  const start = step.frame - lead;
  return {start, land: start + Math.max(least, lead)};
}

export type DropMove = MoveFrames & {id: string; cue: number};
/** A plug into one arrow (`key`, as declared): from the box `from` into the socket `to`, `reverse` when that is against the arrow. */
export type PlugMove = MoveFrames & {key: string; from: string; to: string; reverse: boolean; cue: number; index: number};
export type SnapMove = MoveFrames & {key: string; index: number};
export type Moves = {drops: DropMove[]; plugs: PlugMove[]; snaps: SnapMove[]; clears: Array<{frame: number; index: number}>};

/** The moves of a diagram, in the order they start; `findEdge` gives the key of the arrow between two boxes, either way round. */
export function planMoves(steps: ResolvedDiagram['steps'], findEdge: (a: string, b: string) => string | null): Moves {
  const moves: Moves = {drops: [], plugs: [], snaps: [], clears: []};
  steps.forEach((step, index) => {
    if (step.do === 'clear') moves.clears.push({frame: step.frame, index});
    if (step.do === 'drop') {
      const frames = moveFrames(step, DROP.least);
      for (const id of step.ids) moves.drops.push({...frames, id, cue: step.frame});
    }
    if (step.do !== 'plug' && step.do !== 'snap') return;
    for (const ref of step.ids) {
      const [a, b] = ref.split('>') as [string, string | undefined];
      const key = b === undefined ? null : findEdge(a, b);
      if (b === undefined || key === null) continue;
      if (step.do === 'plug') moves.plugs.push({...moveFrames(step, PLUG.least), key, from: a, to: b, reverse: key !== `${a}>${b}`, cue: step.frame, index});
      else moves.snaps.push({...moveFrames(step, SNAP.least), key, index});
    }
  });
  for (const list of [moves.drops, moves.plugs, moves.snaps]) list.sort((a, b) => a.start - b.start);
  return moves;
}

/** Where a dropped box is: `lift` px above its place, how far it is squashed as it lands (0 to 1), and how much of it shows. */
export type DropState = {lift: number; squash: number; opacity: number};

/** What a drop shows at a frame: nothing once it has landed and settled, and nothing before it starts. */
export function dropState(frame: number, {start, land}: MoveFrames): DropState | null {
  if (frame < start || frame >= land + DROP.squash) return null;
  if (frame >= land) return {lift: 0, squash: Math.sin((Math.PI * (frame - land + 1)) / (DROP.squash + 1)), opacity: 1};
  const u = (frame - start) / (land - start);
  return {lift: DROP.height * (1 - u * u), squash: 0, opacity: clamp01((frame - start + 1) / DROP.fade)};
}

export type PlugState = {
  /** How much of the line the plug has drawn, from the end it grows from: 0 to 1. */
  grown: number;
  /** It grows from the arrow's declared `to`. */
  reverse: boolean;
  /** The arrow was there already: it stays under the growing line, drawn as declared. */
  under: boolean;
  /** How far the plug's head has slid into the socket (0 to 1) and how strong it still is (0: gone). */
  seat: number;
  head: number;
  /** How brightly the new line is lit: while it grows, and fading after it lands. */
  lit: number;
};

/** What a plug shows at a frame: nothing before it starts, and nothing once its head is gone and its line has settled. */
export function plugState(frame: number, {start, land}: MoveFrames, reverse: boolean, under: boolean): PlugState | null {
  if (frame < start || frame >= land + Math.max(PLUG.seat + PLUG.head, PLUG.lit)) return null;
  if (frame < land) return {grown: easeInOut((frame - start + 1) / (land - start + 1)), reverse, under, seat: 0, head: 1, lit: 1};
  const k = frame - land;
  return {grown: 1, reverse, under: false, seat: clamp01((k + 1) / PLUG.seat), head: 1 - clamp01((k - PLUG.seat + 1) / PLUG.head), lit: 1 - ramp(frame, land, PLUG.lit)};
}

/** How far the box a plug seats into is pushed `frame` - `land` frames after it lands, px. */
export const plugPush = (frame: number, land: number): number => {
  const k = frame - land;
  return k < 0 || k >= PLUG.push.frames ? 0 : PLUG.push.px * Math.sin((Math.PI * (k + 1)) / (PLUG.push.frames + 1));
};

export type BreakState = {
  /** While it strains, before it breaks: 0 to 1. */
  strain: number;
  /** How far its halves have sprung apart, against their gap at rest (a little over 1 as they recoil). */
  gap: number;
  /** How brightly it is lit red: more as it strains, full as it breaks, fading after. */
  lit: number;
};

/** What a snap shows at a frame, mended from `mendedAt` on by a `clear`: nothing before it starts, or once mended. */
export function breakState(frame: number, {start, land}: MoveFrames, mendedAt?: number): BreakState | null {
  if (frame < start) return null;
  const whole = mendedAt === undefined ? 0 : ramp(frame, mendedAt, SNAP.mend);
  if (whole >= 1) return null;
  if (frame < land) {
    const strain = (frame - start + 1) / (land - start + 1);
    return {strain, gap: 0, lit: strain * (1 - whole)};
  }
  const t = clamp01((frame - land + 1) / SNAP.recoil) - 1;
  // Out past where they come to rest and back, as sprung halves do.
  const gap = 1 + 2.70158 * t * t * t + 1.70158 * t * t;
  return {strain: 0, gap: gap * (1 - whole), lit: (1 - ramp(frame, land, SNAP.flash)) * (1 - whole)};
}
