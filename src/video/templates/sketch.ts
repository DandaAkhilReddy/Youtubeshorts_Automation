import type {Look} from './types';

/**
 * A whiteboard: marker drawings that draw themselves. The boxes are drawn on a wash of their own colour, so their
 * labels are written on a tint (`card.tint` is the strongest wash, that of a highlighted box). Nothing on the board
 * casts a shadow or glows; only the sticky notes of the hook and the end card lift off it.
 */
export const sketch: Look = {
  id: 'sketch',
  title: 'Sketch',
  about: 'A whiteboard: boxes and arrows drawn in marker that draw themselves in and keep boiling slightly, highlighter washes, handwritten labels, the hook and the end card on sticky notes.',
  design: 'sketch',
  display: {family: '"Shantell Sans", "Anek Latin", sans-serif', weight: 700, metrics: 'shantell'},
  labelFace: {family: '"Shantell Sans", "Anek Latin", sans-serif', weight: 700, metrics: 'shantell', max: 1.08},
  colors: {
    cyan: '#0B7A84',
    violet: '#6A3BC2',
    amber: '#BD5208',
    green: '#1D7A33',
    red: '#D02A2A',
    pink: '#BF2488',
    blue: '#1E5ED0',
    slate: '#5A6670',
  },
  bg: '#F6F8FA',
  bgSoft: '#EEF2F6',
  panel: '#FFFFFF',
  panelTop: '#FFFFFF',
  chip: '#FFFFFF',
  line: 'rgba(29, 34, 40, 0.86)',
  neutral: '#5A6670',
  text: '#1D2228',
  textDim: '#4B5663',
  textCalm: '#38424D',
  onColor: '#FFFFFF',
  spark: '#FFFFFF',
  outline: null,
  shadowRgb: '29, 34, 40',
  shadow: 0,
  cardSheen: 'transparent',
  glow: 0.25,
  accent: 'blue',
  card: {radius: 20, border: 4, rest: 1, fill: 'outline', surface: 'tint', tint: 0.26},
  // Notes, labels, badges, rows and marks are written by hand by this look's design (design/sketch/Writing.tsx),
  // which casts no shadow; these chips are only what the first design's pieces would make of the look.
  chips: {round: 0.7, border: 1.1, borderColor: null, drop: 0, fill: 'plain'},
  stroke: {width: 4, head: 1.25},
  // Yellow sticky notes and a highlighter of the same yellow, the one colour on the board that is not a marker's.
  paper: {fill: '#FFE45E', ink: '#1D2228', mark: '#1E5ED0', shadowRgb: '60, 50, 0', shadow: 1},
  highlighter: {color: '#FFE45E', strength: 0.88},
  ground: {grain: 0.22, residue: '#6F7D8A', smudge: 0.065},
  motion: {
    bounce: false,
    entrance: 'fade',
    packet: 'dot',
    // A 3-minute Short on the board moves as the hand-drawn explainers it was studied from do: a line takes 20
    // frames to draw and eases out, a message keeps one speed and fades over 3 frames at each end, a pulse rises for
    // 16 frames, holds for 6 and falls for 16, a number counts up over 72, and a scene is wiped in 8 frames, the
    // board stays empty for 3 and the next picture comes in over 15: 26 in all, within the 27 a change may take.
    tempo: {draw: 20, travel: 'linear', travelFade: 3, pulse: {rise: 16, hold: 6, fall: 16}, count: 72, change: {leave: 8, empty: 3, enter: 15}},
  },
};
