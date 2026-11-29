import {CLASSIC} from './classic';
import type {Look} from './types';

/** The look the project started with: neon on deep navy. */
export const midnight: Look = {
  id: 'midnight',
  title: 'Midnight',
  about: 'Deep navy with a drifting dot grid, glowing neon boxes, messages as bright dots that bounce in.',
  ...CLASSIC,
  colors: {
    cyan: '#22D3EE',
    violet: '#A78BFA',
    amber: '#FBBF24',
    green: '#34D399',
    red: '#F87171',
    pink: '#F472B6',
    blue: '#60A5FA',
    slate: '#94A3B8',
  },
  bg: '#060A14',
  bgSoft: '#0B1222',
  panel: '#111A2E',
  panelTop: '#172238',
  chip: '#060A14',
  line: 'rgba(148, 163, 184, 0.42)',
  neutral: '#94A3B8',
  text: '#F8FAFC',
  textDim: '#9FB0C8',
  textCalm: '#C3CEDF',
  onColor: '#060A14',
  spark: '#FFFFFF',
  shadowRgb: '0, 0, 0',
  shadow: 1,
  cardSheen: 'rgba(255, 255, 255, 0.06)',
  glow: 1,
  accent: null,
  card: {radius: 28, border: 3.5, rest: 0.55, fill: 'gradient', surface: 'panel', tint: 0},
  motion: {bounce: true, entrance: 'pop', packet: 'dot'},
};
