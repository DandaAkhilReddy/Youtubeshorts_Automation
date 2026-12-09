import type {Look} from './types';

/** What the looks drawn by the first design have in common: its drawing code, the label font everywhere, its chips and lines. */
export const CLASSIC = {
  design: 'classic',
  display: null,
  labelFace: null,
  outline: null,
  chips: {round: 1, border: 1, borderColor: null, drop: 0, fill: 'plain'},
  stroke: {width: 3.5, head: 1},
} as const satisfies Partial<Look>;
