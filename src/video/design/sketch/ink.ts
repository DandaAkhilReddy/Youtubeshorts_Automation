import {theme} from '../../theme';
import type {CardInk} from '../types';

/**
 * What is written in a box: the label in marker black on the box's wash, the second line in a softer grey, the
 * icon in the box's own marker. A box that is down keeps its label black: the red scribble across it already
 * says it failed, and a red label on red strokes would be hard to read.
 */
export const sketchInk = ({color}: {color: string; failed: number; energy: number}): CardInk => ({
  label: theme.text,
  sub: theme.textDim,
  icon: color,
});
