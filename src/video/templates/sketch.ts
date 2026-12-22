import {CAST_LOOK} from './cast';
import {BOARD_TEMPO} from './tempo';
import type {Look} from './types';

/**
 * A whiteboard: marker drawings that draw themselves. The boxes are drawn on a wash of their own colour, so their
 * labels are written on a tint (`card.tint` is the strongest wash, that of a highlighted box). Nothing on the board
 * casts a shadow or glows; only the sticky notes of the hook and the end card lift off it.
 */
export const sketch: Look = {
  id: 'sketch',
  title: 'Sketch',
  about: 'A whiteboard: boxes and arrows drawn in marker that draw themselves in and keep boiling slightly, filled in colour by what they are, numbered steps, handwritten labels, the hook and the end card on sticky notes.',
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
  paper: {fill: '#FFE45E', ink: '#1D2228', mark: '#1E5ED0', shadowRgb: '60, 50, 0', shadow: 1, highlight: {color: '#FF9A3C', strength: 0.6}},
  highlighter: {color: '#FFE45E', strength: 0.88},
  // The counter the first design would lay under captions with the cast; this design writes them on the bare board.
  captionDesk: {fill: '#FFFFFF', edge: 'rgba(29, 34, 40, 0.22)', radius: 30, shadowRgb: '29, 34, 40', shadow: 0.12},
  // Captions written straight on the board with the cast: the board's own white rings every letter, so a word reads
  // over a marker line or the doctor's coat as on the bare board.
  captionInk: {halo: '#F6F8FA', width: 3, alpha: 1, soft: 10},
  ground: {grain: 0.22, residue: '#6F7D8A', smudge: 0.065},
  // Over a photo: the board's white fades in behind the header and the footer, the photo is a little darkened, and
  // every box is a white card lifted off it with a soft shadow, its marker drawing on the card as on the board.
  // Lines and messages get a white halo, so that black marker reads on a dark street as on a bright sky.
  photo: {scrim: '#F6F8FA', top: 0.94, bottom: 0.82, veil: '#0B0F14', dim: 0.22, ambient: {rain: '222, 232, 242', light: '255, 224, 176', glow: '160, 205, 255', dust: '255, 244, 226', strength: 0.9}},
  overlay: {card: '#FFFFFF', alpha: 0.96, radius: 26, shadowRgb: '10, 14, 20', shadow: 0.34, ink: '#1D2228', halo: '#FFFFFF', haloAlpha: 0.88, haloWidth: 7},
  cast: CAST_LOOK,
  // Filled pictures in the spirit of a clean, colourful system-design diagram: warm yellow databases with a light
  // top, pastel bodies by role, dark outlines, numbered purple (and, coming back, yellow) step badges, and dashed
  // group frames with a black title tab.
  fills: {
    body: {data: '#F8D85E', app: '#DCD0FF', person: '#CFE6FB', service: '#BFEFD3', model: '#FFCFC8', network: '#F3E0B5', plain: '#E8EDF2'},
    own: 0.3,
    lit: 0.7,
    lid: '#FCEEB4',
    outline: '#1D2228',
    weight: 1.1,
    step: {fill: '#7B4FE0', number: '#FFFFFF', reply: '#F8D24A', replyNumber: '#1D2228'},
    group: {frame: '#1D2228', fill: '#1D2228', ink: '#FFFFFF'},
  },
  motion: {
    bounce: false,
    entrance: 'fade',
    packet: 'dot',
    // A 3-minute Short on the board moves by the numbers measured from the hand-drawn explainers it was studied from.
    tempo: BOARD_TEMPO,
  },
};
