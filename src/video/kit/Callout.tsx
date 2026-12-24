import React from 'react';
import {design} from '../design';
import type {Box, Point} from './geometry';
import {seedOf} from './seed';

// The sizes of a callout are plain arithmetic and live with the other text measurements.
export {calloutMaxWidth, calloutWidth} from './text';

/**
 * A stretch of a scene, in its own frames, during which the strip under the
 * stage belongs to something else: the opening hook or the end card.
 */
export type StripWindow = readonly [from: number, to: number];

const STRIP_FADE = 6;

/**
 * How visible a note in the strip may be at `frame`: 1 while the strip is free,
 * fading to 0 just before the hook or the end card takes it and back once it is
 * released. The three share one place so that they can never overlap a box, and
 * this keeps them from overlapping each other.
 */
export function stripClear(frame: number, busy: readonly StripWindow[] = []): number {
  let taken = 0;
  for (const [from, to] of busy) {
    const rise = Math.min(1, Math.max(0, (frame - (from - STRIP_FADE)) / STRIP_FADE));
    const fall = Math.min(1, Math.max(0, (frame - to) / STRIP_FADE));
    taken = Math.max(taken, rise * (1 - fall));
  }
  return 1 - taken;
}

export type CalloutProps = {
  text: string;
  /** Where the layout put the note (`noteBox`), in pixels of the frame. It is drawn inside this box. */
  box: Box;
  color: string;
  /** 0 = absent, 1 = fully in. */
  appear: number;
  maxWidth: number;
};

/**
 * A short note. Every scene type draws its notes with this, so a note looks the
 * same on a diagram, a ring or a log, and none of them can be wider than the
 * stage. The design of the look in use draws it.
 */
export const Callout: React.FC<CalloutProps> = ({text, box, color, appear, maxWidth}) => {
  if (appear <= 0.001) return null;
  const Note = design().Note;
  return <Note text={text} box={box} color={color} appear={appear} maxWidth={maxWidth} seed={seedOf(text)} />;
};

export type SpeechBubbleProps = {
  /** The words it says, each as far written in as `appear` says (see `BubbleProps`). */
  words: ReadonlyArray<{text: string; appear: number}>;
  /** Where the layout put it (`bubbleBox`), and its tail (`bubbleTail`). */
  box: Box;
  tail: readonly [Point, Point, Point];
  color: string;
  /** 0 = absent, 1 = fully in. */
  appear: number;
  maxWidth: number;
};

/** A speech bubble over a box (style 2), drawn by the design of the look in use. */
export const SpeechBubble: React.FC<SpeechBubbleProps> = ({words, box, tail, color, appear, maxWidth}) => {
  if (appear <= 0.001) return null;
  const Bubble = design().Bubble;
  return <Bubble words={words} box={box} tail={tail} color={color} appear={appear} maxWidth={maxWidth} seed={seedOf(words.map((word) => word.text).join(' '))} />;
};
