import {sketch} from './sketch';
import type {Look} from './types';

/**
 * The whiteboard's drawing on a dark board: the same hand-drawn pieces as `sketch`, in light chalky ink on a board
 * of near-black slate. Every colour keeps its meaning (amber data in flight, blue an endpoint, cyan a connection,
 * green success, red failure, slate neutral) and is lightened until it reads on the board, and dark text sits on a
 * dab of it. The washes inside boxes are thinner than on the white board, so that light writing stays readable on
 * them. Nothing glows: chalk is drawn, not lit. The sticky notes stay paper, a little less bright than on the white
 * board, and the highlighter of captions is a dim amber the chalk stays readable through.
 */
export const blackboard: Look = {
  ...sketch,
  id: 'blackboard',
  title: 'Blackboard',
  about: 'The whiteboard drawing on a dark slate board: the same hand-drawn boxes, arrows and handwriting in light chalky ink, colours lightened to read on the dark, a faint dot grid, the hook and the end card on paper notes',
  colors: {
    cyan: '#4FD3DC',
    violet: '#B79DFF',
    amber: '#FFB444',
    green: '#62D68C',
    red: '#FF7B7B',
    pink: '#FF8CCB',
    blue: '#74A9FF',
    slate: '#A5B1BF',
  },
  bg: '#15181D',
  bgSoft: '#1A1E24',
  panel: '#1B1F25',
  panelTop: '#1B1F25',
  chip: '#181B21',
  line: 'rgba(232, 236, 241, 0.84)',
  neutral: '#8D99A8',
  text: '#ECEFF3',
  textDim: '#AAB4C1',
  textCalm: '#C8D0DA',
  onColor: '#15181D',
  spark: '#FFFFFF',
  outline: null,
  shadowRgb: '0, 0, 0',
  shadow: 0,
  cardSheen: 'transparent',
  glow: 0,
  accent: 'blue',
  card: {...sketch.card, tint: 0.2},
  // Chalk on a dark board stays outlines on a wash of their own colour: pastel fills would glare on it.
  fills: null,
  paper: {fill: '#F2DC62', ink: '#1D2228', mark: '#1E56C0', shadowRgb: '0, 0, 0', shadow: 0.7, highlight: {color: '#FF9A3C', strength: 0.6}},
  highlighter: {color: '#7A6418', strength: 0.88},
  captionDesk: {fill: '#1F242B', edge: 'rgba(232, 236, 241, 0.28)', radius: 30, shadowRgb: '0, 0, 0', shadow: 0.4},
  captionInk: {halo: '#1F242B', width: 3, alpha: 1, soft: 10},
  ground: {grain: 0.2, residue: '#9AA6B4', smudge: 0.04},
  // Over a photo the chalk stays light: the slate fades in behind the header and footer, and each box is a slate card.
  photo: {scrim: '#15181D', top: 0.9, bottom: 0.86, veil: '#000000', dim: 0.3, ambient: {rain: '222, 232, 242', light: '255, 224, 176', glow: '160, 205, 255', dust: '255, 244, 226', strength: 0.9}},
  overlay: {card: '#1B1F25', alpha: 0.92, radius: 26, shadowRgb: '0, 0, 0', shadow: 0.5, ink: '#ECEFF3', halo: '#000000', haloAlpha: 0.6, haloWidth: 7},
};
