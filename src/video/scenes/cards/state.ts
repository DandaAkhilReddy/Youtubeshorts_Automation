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
import {clamp01, easeInOut, easeOut, ramp} from '../../kit/anim';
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
