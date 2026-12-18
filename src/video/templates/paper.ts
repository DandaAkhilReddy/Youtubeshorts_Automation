import {CLASSIC} from './classic';
import type {Look} from './types';

/** A light page: ink on warm paper. */
export const paper: Look = {
  id: 'paper',
  title: 'Paper',
  about: 'Warm off-white page, white cards with soft shadows and dark text, strong ink colours, boxes that slide up into place.',
  ...CLASSIC,
  colors: {
    cyan: '#0E7490',
    violet: '#7C3AED',
    amber: '#B45309',
    green: '#047857',
    red: '#DC2626',
    pink: '#BE185D',
    blue: '#2563EB',
    slate: '#475569',
  },
  bg: '#F6F1E7',
  bgSoft: '#FBF8F1',
  panel: '#FFFFFF',
  panelTop: '#FFFFFF',
  chip: '#FFFFFF',
  line: 'rgba(71, 85, 105, 0.5)',
  neutral: '#64748B',
  text: '#0F172A',
  textDim: '#475569',
  textCalm: '#334155',
  onColor: '#FFFFFF',
  spark: '#FFFFFF',
  shadowRgb: '30, 41, 59',
  shadow: 0.3,
  cardSheen: 'rgba(255, 255, 255, 0)',
  glow: 0.45,
  accent: 'blue',
  card: {radius: 22, border: 3.5, rest: 0.85, fill: 'gradient', surface: 'panel', tint: 0},
  motion: {bounce: false, entrance: 'rise', packet: 'dot'},
  // A light page: over a photo its ink header sits on a fade of the page, and its cards are white.
  photo: {scrim: '#F6F1E7', top: 0.92, bottom: 0.88, veil: '#000000', dim: 0.22, ambient: {rain: '222, 232, 242', light: '255, 224, 176', glow: '160, 205, 255', dust: '255, 244, 226', strength: 0.9}},
  overlay: {card: '#FFFFFF', alpha: 0.95, radius: 22, shadowRgb: '30, 41, 59', shadow: 0.34, ink: '#0F172A', halo: '#FFFFFF', haloAlpha: 0.85, haloWidth: 6},
};
