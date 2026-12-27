/**
 * Widths without measuring the DOM, so a frame never depends on layout timing. Text whose position is used
 * elsewhere is drawn with fontKerning 'none' and no ligatures, which makes these widths exact.
 */
import type {CSSProperties} from 'react';
import {ANEK_WIDTHS, WIDTH_CHARS} from './widths.gen';

export type Weight = 500 | 700 | 800;

const INDEX = new Map(Array.from(WIDTH_CHARS, (c, i) => [c, i] as const));

export function anekWidth(text: string, size: number, weight: Weight): number {
  const table = ANEK_WIDTHS[weight];
  let units = 0;
  for (const ch of text) {
    const i = INDEX.get(ch);
    const w = i === undefined ? undefined : table[i];
    units += w === undefined || w < 0 ? 600 : w;
  }
  return (units * size) / 1000;
}

/** JetBrains Mono: every glyph is 0.6 em. */
export const monoWidth = (text: string, size: number): number => text.length * 0.6 * size;

/** The largest size up to `max` at which every line fits `width`. */
export const fitSize = (lines: string[], width: number, max: number, weight: Weight): number =>
  Math.min(max, ...lines.map((l) => (width * 1000) / Math.max(1, anekWidth(l, 1000, weight))));

export const exactText: CSSProperties = {fontKerning: 'none', fontVariantLigatures: 'none'};
