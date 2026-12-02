import {CLASSIC} from './classic';
import type {Look} from './types';

/** A phosphor screen: green on black, hard edges. */
export const terminal: Look = {
  id: 'terminal',
  title: 'Terminal',
  about: 'Black screen with scan lines, sharp-cornered boxes in phosphor green, amber and red that flicker on, messages as square blocks.',
  ...CLASSIC,
  colors: {
    cyan: '#22D3EE',
    violet: '#A3E635',
    amber: '#FACC15',
    green: '#4ADE80',
    red: '#F87171',
    pink: '#FB923C',
    blue: '#2DD4BF',
    slate: '#86A894',
  },
  bg: '#050805',
  bgSoft: '#0A130B',
  panel: '#09130B',
  panelTop: '#0D1A10',
  chip: '#040A06',
  line: 'rgba(134, 239, 172, 0.4)',
  neutral: '#6FAE8A',
  text: '#DCFCE7',
  textDim: '#86C9A3',
  textCalm: '#B2E8CA',
  onColor: '#03120A',
  spark: '#F0FFF4',
  shadowRgb: '0, 0, 0',
  shadow: 1,
  cardSheen: 'rgba(134, 239, 172, 0.05)',
  glow: 1.1,
  accent: 'green',
  card: {radius: 4, border: 2.5, rest: 0.85, fill: 'gradient', surface: 'panel', tint: 0},
  motion: {bounce: false, entrance: 'snap', packet: 'square'},
};
