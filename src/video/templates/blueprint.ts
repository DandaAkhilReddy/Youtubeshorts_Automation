import {CLASSIC} from './classic';
import type {Look} from './types';

/** An engineering drawing: pale lines on blueprint blue. */
export const blueprint: Look = {
  id: 'blueprint',
  title: 'Blueprint',
  about: 'Blueprint blue with a drawing grid, boxes as pale outlines with square corners that are drawn in from the left, messages as rings.',
  ...CLASSIC,
  colors: {
    cyan: '#67E8F9',
    violet: '#D8B4FE',
    amber: '#FCD34D',
    green: '#6EE7B7',
    red: '#FCA5A5',
    pink: '#F9A8D4',
    blue: '#A5B4FC',
    slate: '#CBD5E1',
  },
  bg: '#0B3566',
  bgSoft: '#0E4080',
  panel: '#0A2E59',
  panelTop: '#0C3668',
  chip: '#08284E',
  line: 'rgba(219, 234, 254, 0.5)',
  neutral: '#BFD7F5',
  text: '#F1F7FF',
  textDim: '#B6D0F2',
  textCalm: '#D5E4F8',
  onColor: '#06223F',
  spark: '#FFFFFF',
  shadowRgb: '2, 16, 40',
  shadow: 0.6,
  cardSheen: 'rgba(255, 255, 255, 0.08)',
  glow: 0.7,
  accent: 'cyan',
  card: {radius: 8, border: 2.5, rest: 0.9, fill: 'outline', surface: 'panel', tint: 0},
  motion: {bounce: false, entrance: 'wipe', packet: 'ring'},
};
