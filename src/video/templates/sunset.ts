import {CLASSIC} from './classic';
import type {Look} from './types';

/** Warm and loud: plum sky going to orange. */
export const sunset: Look = {
  id: 'sunset',
  title: 'Sunset',
  about: 'Plum-to-orange evening sky, dark rounded cards with warm colours, bouncy pop-ins and glowing dots.',
  ...CLASSIC,
  colors: {
    cyan: '#5EEAD4',
    violet: '#C4A5FF',
    amber: '#FDBA74',
    green: '#86EFAC',
    red: '#FB7185',
    pink: '#F9A8D4',
    blue: '#93C5FD',
    slate: '#D9C7BD',
  },
  bg: '#1A0B2E',
  bgSoft: '#2B1147',
  panel: '#21103A',
  panelTop: '#2F1752',
  chip: '#160826',
  line: 'rgba(253, 224, 200, 0.45)',
  neutral: '#D6B4A0',
  text: '#FFF7ED',
  textDim: '#E4C6B6',
  textCalm: '#F1DDD1',
  onColor: '#1A0B2E',
  spark: '#FFFFFF',
  shadowRgb: '10, 2, 20',
  shadow: 1,
  cardSheen: 'rgba(255, 255, 255, 0.07)',
  glow: 1,
  accent: 'amber',
  card: {radius: 36, border: 3.5, rest: 0.62, fill: 'gradient', surface: 'panel', tint: 0},
  motion: {bounce: true, entrance: 'pop', packet: 'dot'},
};
