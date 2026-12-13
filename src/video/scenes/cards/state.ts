/**
 * What the cards of an agenda or a recap look like at a frame.
 *
 * An agenda starts empty: each card is drawn in when its step fires, its outline first and its number, title and
 * tag written in as the outline closes (a tag with a step of its own waits for it), and once the cards are there a
 * highlighter is pulled over their titles, one after the other. A recap draws every card as it starts, quiet: each
 * is ticked when its step fires, and what to remember of it is written under its title, with the tick or on a step
 * of its own.
 *
 * Pure: a function of the visual, the frame and the tempo, so any frame can be drawn without the ones before it.
 */
import type {ResolvedAgenda, ResolvedRecap} from '../../../core/resolve';
import {clamp01, easeInOut, easeOut, easeOutQuint, ramp} from '../../kit/anim';
import {STEADY_TEMPO, type Tempo} from '../../templates';

/** Frames after its outline starts that a card's number and title begin to be written, and how long they take. */
export const WRITE_AFTER = 6;
export const WRITE_FRAMES = 8;
/** Frames after its title that a card's second line follows. */
export const SECOND_AFTER = 6;
/** Frames the highlighter takes over one title: 0.45 s, and the next card starts as this one ends. */
export const SWEEP_FRAMES = 14;
/** Frames a tick takes to be drawn: its ring, then its two strokes. */
export const TICK_FRAMES = 14;
/** Frames between two cards of a recap coming onto the board as its scene starts. */
export const RECAP_STAGGER = 4;
/** How strong a recap card is before it is ticked: there to be read, but not yet the one being talked about. */
export const QUIET = 0.55;

export type CardState = {
  /** 0 to 1: how much of the outline is drawn. */
  draw: number;
  /** 0 to 1: how far the number and the title are written in. */
  write: number;
  /** 0 to 1: how far the line under the title is written in. */
  second: number;
  /** 0 to 1: how far the highlighter has been pulled across the title. */
  sweep: number;
  /** 0 to 1: how much of the tick is drawn. */
  tick: number;
  /** `QUIET` to 1: how strong the card's writing is. */
  strength: number;
  /**
   * On a board (`BoardMotion.card`, `.tick`) a card is not drawn in and written: it arrives whole. How strong the
   * whole card is as it comes, how far below its place it still is as a share of its own height, how strong its
   * second line is, and the size and strength of its tick. With this, `draw`, `write`, `second` and `tick` only
   * say whether each is there.
   */
  whole?: {opacity: number; rise: number; second: number; tick: {scale: number; opacity: number}};
};

export type CardsStateOptions = {
  /** Start the opening this many frames early, so frame 0 is not empty. */
  entranceLead?: number;
  /** How long the movements take. The steady tempo of a 59-second Short unless given. */
  tempo?: Tempo;
};

export function computeCardsState(visual: ResolvedAgenda | ResolvedRecap, frame: number, options: CardsStateOptions = {}): CardState[] {
  const lead = options.entranceLead ?? 0;
  const tempo = options.tempo ?? STEADY_TEMPO;
  const written = (start: number): number => clamp01(ramp(frame, start + WRITE_AFTER, WRITE_FRAMES));
  const board = tempo.board;
  if (board) return boardCards(visual, frame, lead, board);

  if (visual.type === 'agenda') {
    const sweepAt = visual.steps.find((step) => step.do === 'sweep')?.frame;
    return visual.cards.map((_, index) => {
      const at = visual.steps.find((step) => step.do === 'card' && step.card === index)?.frame;
      if (at === undefined) return {draw: 0, write: 0, second: 0, sweep: 0, tick: 0, strength: 1};
      // A tag follows its title, or waits for its own step: never before the title it is under.
      const titled = at + WRITE_AFTER + SECOND_AFTER;
      const tagAt = visual.steps.find((step) => step.do === 'tag' && step.card === index)?.frame;
      return {
        draw: easeOut(ramp(frame, at, tempo.draw)),
        write: written(at),
        second: clamp01(ramp(frame, Math.max(titled, tagAt ?? titled), WRITE_FRAMES)),
        // The highlighter only goes over a title that is written.
        sweep: sweepAt === undefined ? 0 : easeInOut(ramp(frame, Math.max(sweepAt, at + WRITE_AFTER + WRITE_FRAMES) + index * SWEEP_FRAMES, SWEEP_FRAMES)),
        tick: 0,
        strength: 1,
      };
    });
  }

  const opening = visual.steps.find((step) => step.do === 'cards')?.frame ?? 0;
  return visual.cards.map((_, index) => {
    const opens = opening + index * RECAP_STAGGER - lead;
    const at = visual.steps.find((step) => step.do === 'tick' && step.card === index)?.frame;
    // What to remember is written with the tick, a moment after it starts, or on its own step.
    const says = visual.steps.find((step) => step.do === 'takeaway' && step.card === index)?.frame ?? (at === undefined ? undefined : at + SECOND_AFTER);
    // A card is the one being talked about from the first thing that happens on it.
    const woken = Math.min(at ?? Infinity, says ?? Infinity);
    return {
      draw: easeOut(ramp(frame, opens, tempo.draw)),
      write: written(opens),
      second: says === undefined ? 0 : clamp01(ramp(frame, says, WRITE_FRAMES)),
      sweep: 0,
      tick: at === undefined ? 0 : clamp01(ramp(frame, at, TICK_FRAMES)),
      strength: QUIET + (1 - QUIET) * (woken === Infinity ? 0 : clamp01(ramp(frame, woken, WRITE_FRAMES))),
    };
  });
}

const there = (frame: number, at: number | undefined): number => (at !== undefined && frame >= at ? 1 : 0);

/**
 * The cards on a board, by the numbers measured from the hand-drawn explainers. A card comes whole on its cue: its
 * opacity over 4 frames, and a rise of 8% of its own height over 8, quick at first; nothing else of it moves. The
 * highlighter is a stroke of 21 frames over each title, the next starting 10 frames after the one before. A tick
 * starts 5 frames after its cue, fades in over 8 and grows from 63% of its size in 3; what to remember fades in
 * whole over 6; and a card that is done settles to 70% once the next one is talked about.
 */
function boardCards(visual: ResolvedAgenda | ResolvedRecap, frame: number, lead: number, board: NonNullable<Tempo['board']>): CardState[] {
  const coming = (at: number): {opacity: number; rise: number} => ({
    opacity: frame < at ? 0 : clamp01((frame - at + 1) / board.card.fade),
    rise: board.card.rise * (1 - easeOutQuint(ramp(frame, at, board.card.riseFrames))),
  });
  const noTick = {scale: 1, opacity: 0};

  if (visual.type === 'agenda') {
    const sweepAt = visual.steps.find((step) => step.do === 'sweep')?.frame;
    return visual.cards.map((_, index) => {
      const at = visual.steps.find((step) => step.do === 'card' && step.card === index)?.frame;
      if (at === undefined) return {draw: 0, write: 0, second: 0, sweep: 0, tick: 0, strength: 1};
      // A tag with a cue of its own waits for it, and fades in where it stands; otherwise it comes with its card.
      const tagAt = visual.steps.find((step) => step.do === 'tag' && step.card === index)?.frame;
      const tagFrom = Math.max(at, tagAt ?? at);
      return {
        draw: there(frame, at),
        write: there(frame, at),
        second: there(frame, tagFrom),
        sweep: sweepAt === undefined ? 0 : easeInOut(ramp(frame, Math.max(sweepAt, at + board.card.riseFrames) + index * board.sweep.gap, board.sweep.frames)),
        tick: 0,
        strength: 1,
        whole: {...coming(at), second: tagFrom === at ? 1 : clamp01((frame - tagFrom + 1) / board.card.fade), tick: noTick},
      };
    });
  }

  const opening = visual.steps.find((step) => step.do === 'cards')?.frame ?? 0;
  const cards = visual.cards.map((_, index) => {
    const at = visual.steps.find((step) => step.do === 'tick' && step.card === index)?.frame;
    const says = visual.steps.find((step) => step.do === 'takeaway' && step.card === index)?.frame ?? at;
    return {opens: opening + index * RECAP_STAGGER - lead, at, says, woken: Math.min(at ?? Infinity, says ?? Infinity)};
  });
  return cards.map(({opens, at, says, woken}) => {
    const tickAt = at === undefined ? undefined : at + board.tick.delay;
    // It is the one being talked about from the first thing that happens on it, until the next card is.
    const next = Math.min(Infinity, ...cards.map((other) => other.woken).filter((other) => other > woken));
    const up = woken === Infinity ? 0 : clamp01(ramp(frame, woken, WRITE_FRAMES));
    const settled = next === Infinity ? 0 : easeOut(ramp(frame, next, board.tick.settleFrames));
    return {
      draw: there(frame, opens),
      write: there(frame, opens),
      second: there(frame, says),
      sweep: 0,
      tick: there(frame, tickAt),
      strength: (QUIET + (1 - QUIET) * up) * (1 - (1 - board.tick.settle) * settled),
      whole: {
        ...coming(opens),
        second: says === undefined ? 0 : clamp01((frame - says + 1) / board.tick.takeaway),
        tick: tickAt === undefined || frame < tickAt ? noTick : {scale: board.tick.from + (1 - board.tick.from) * clamp01((frame - tickAt + 1) / board.tick.grow), opacity: clamp01((frame - tickAt + 1) / board.tick.fade)},
      },
    };
  });
}
