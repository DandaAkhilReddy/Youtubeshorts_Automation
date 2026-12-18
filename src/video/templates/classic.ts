import {CAST_LOOK} from './cast';
import type {Look} from './types';

/** What the looks drawn by the first design have in common: its drawing code, the label font everywhere, its chips and lines. */
export const CLASSIC = {
  design: 'classic',
  display: null,
  labelFace: null,
  outline: null,
  chips: {round: 1, border: 1, borderColor: null, drop: 0, fill: 'plain'},
  stroke: {width: 3.5, head: 1},
  // The first design draws no paper, highlighter or eraser marks; these are only what another design would make of it.
  paper: {fill: '#FFE45E', ink: '#1D2228', mark: '#1E5ED0', shadowRgb: '60, 50, 0', shadow: 1},
  highlighter: {color: '#FFE45E', strength: 0.88},
  // The first design draws its captions on a chip of its own; this is what it lays under them with the cast.
  captionDesk: {fill: '#FFFFFF', opacity: 0.94, edge: 'rgba(29, 34, 40, 0.22)', radius: 30, shadowRgb: '0, 0, 0', shadow: 0.2},
  ground: {grain: 0.22, residue: '#6F7D8A', smudge: 0.065},
  cast: CAST_LOOK,
  fills: null,
} as const satisfies Partial<Look>;
