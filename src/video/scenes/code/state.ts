/**
 * What a panel of code looks like at a frame.
 *
 * The panel is drawn in as its scene starts. A `show` step writes its lines in, one after the other, each from left
 * to right; a `mark` step pulls a highlighter band over the lines it names, and the next one moves the band there;
 * a `note` step puts a callout in the strip under the panel. A scene that goes on with the listing of the scene
 * before starts with what that scene left on it (`kept`).
 *
 * Pure: a function of the visual, the frame and the tempo.
 */
import type {ResolvedCode} from '../../../core/resolve';
import {clamp01, easeInOut, easeOut, pop, ramp} from '../../kit/anim';
import {STEADY_TEMPO, type Tempo} from '../../templates';
import {COLOR_HEX} from '../../theme';

/** Frames between two lines of one `show` step starting to be written. */
export const LINE_STAGGER = 5;
/** Frames the band takes to be pulled across the panel the first time, and to move from one place to the next (0.25 s). */
export const BAND_PULL = 10;
export const BAND_MOVE = 8;
/** Frames the band takes to go when a `mark` step names no lines. */
export const BAND_FADE = 6;
/** How long a note stays up, and how long it takes to go: as on a diagram. */
const NOTE_FRAMES = 84;
const FADE = 8;

export type BandState = {
  /** The rows it covers, counted from 0; fractions while it is on its way from one place to the next. */
  from: number;
  to: number;
  /** 0 to 1: how far across the panel it has been pulled. */
  pull: number;
  /** 0 to 1: how strong it is; it fades when it is taken off. */
  shown: number;
};

export type CodeState = {
  /** 0 to 1: how much of the panel and its tab is drawn. */
  panel: number;
  /** For each line, 0 to 1: how far it is written in, from the left. */
  lines: number[];
  band: BandState | null;
  notes: Array<{key: string; text: string; color: string; appear: number}>;
};

export type CodeStateOptions = {
  /** Start the opening this many frames early, so frame 0 is not empty. */
  entranceLead?: number;
  /** How long the movements take. The steady tempo of a 59-second Short unless given. */
  tempo?: Tempo;
};

/** The rows a list of line numbers spans, counted from 0: from the first of them to the last. Null for none. */
export const spanOf = (lines: readonly number[]): {from: number; to: number} | null => (lines.length === 0 ? null : {from: Math.min(...lines) - 1, to: Math.max(...lines) - 1});

export function computeCodeState(visual: ResolvedCode, frame: number, options: CodeStateOptions = {}): CodeState {
  const lead = options.entranceLead ?? 0;
  const tempo = options.tempo ?? STEADY_TEMPO;

  const lines = visual.lines.map((_, index): number => ((visual.kept?.lines ?? []).includes(index + 1) ? 1 : 0));
  // Where the band is before the step that last moved it, and what that step did.
  let before = spanOf(visual.kept?.mark ?? []);
  let last: {span: {from: number; to: number} | null; frame: number} | null = null;
  const notes: Array<{key: string; text: string; color: string; start: number; end: number}> = [];

  visual.steps.forEach((step, index) => {
    if (step.frame > frame) return;
    switch (step.do) {
      case 'show':
        step.lines.forEach((line, order) => {
          if (line > lines.length) return;
          lines[line - 1] = Math.max(lines[line - 1]!, easeOut(ramp(frame, step.frame + order * LINE_STAGGER, tempo.draw)));
        });
        break;
      case 'mark':
        if (last) before = last.span;
        last = {span: spanOf(step.lines.filter((line) => line <= lines.length)), frame: step.frame};
        break;
      case 'note':
        for (const note of notes) note.end = Math.min(note.end, step.frame);
        notes.push({key: `note-${index}`, text: step.text, color: step.color ? COLOR_HEX[step.color] : COLOR_HEX.amber, start: step.frame, end: step.frame + NOTE_FRAMES});
        break;
    }
  });

  // TypeScript does not follow the assignment inside the loop above.
  const moved = last as {span: {from: number; to: number} | null; frame: number} | null;
  let band: BandState | null = null;
  if (moved === null) {
    // Nothing has moved it in this scene: it is where the scene before left it.
    if (before) band = {...before, pull: 1, shown: 1};
  } else if (moved.span === null) {
    const shown = before ? 1 - clamp01(ramp(frame, moved.frame, BAND_FADE)) : 0;
    if (before && shown > 0.001) band = {...before, pull: 1, shown};
  } else if (before === null) {
    band = {...moved.span, pull: easeOut(ramp(frame, moved.frame, BAND_PULL)), shown: 1};
  } else {
    const t = easeInOut(ramp(frame, moved.frame, BAND_MOVE));
    band = {from: before.from + (moved.span.from - before.from) * t, to: before.to + (moved.span.to - before.to) * t, pull: 1, shown: 1};
  }

  return {
    panel: easeOut(ramp(frame, -lead, tempo.draw)),
    lines,
    band,
    notes: notes
      .map((note) => ({key: note.key, text: note.text, color: note.color, appear: pop(frame, note.start) * (1 - easeOut(ramp(frame, note.end, FADE)))}))
      .filter((note) => note.appear > 0.01),
  };
}
