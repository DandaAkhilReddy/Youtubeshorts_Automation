import React from 'react';
import {AbsoluteFill} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import {unit} from '../../kit/seed';
import {hexToRgba, theme} from '../../theme';

/** The grey of what an eraser leaves behind on a whiteboard. */
const RESIDUE = '#6F7D8A';

/** Where something was wiped off the board: the start and end of each wipe, and how wide it was. */
const WIPES = [
  {from: {x: 600, y: 330}, to: {x: 1110, y: 250}, width: 64, seed: 11},
  {from: {x: -30, y: 1500}, to: {x: 470, y: 1580}, width: 72, seed: 29},
];

/**
 * An eraser does not leave a clean patch: it drags a band of faint streaks along the way it moved. Each wipe is a
 * few thin streaks side by side, each of its own length and strength. Worked out once: the board never changes.
 */
const STREAKS = WIPES.flatMap((wipe) => {
  const dx = wipe.to.x - wipe.from.x;
  const dy = wipe.to.y - wipe.from.y;
  const length = Math.hypot(dx, dy);
  const nx = -dy / length;
  const ny = dx / length;
  const count = 7;
  return Array.from({length: count}, (_, k) => {
    const across = (k / (count - 1) - 0.5) * wipe.width;
    const start = 0.12 * unit(wipe.seed, k);
    const end = 0.7 + 0.3 * unit(wipe.seed, 20 + k);
    const sag = 10 + 8 * unit(wipe.seed, 40 + k);
    const at = (t: number): {x: number; y: number} => ({x: wipe.from.x + dx * t + nx * across, y: wipe.from.y + dy * t + ny * across});
    const a = at(start);
    const b = at(end);
    const mid = at((start + end) / 2);
    return {
      d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${(mid.x + nx * sag).toFixed(1)} ${(mid.y + ny * sag).toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
      width: 5 + 9 * unit(wipe.seed, 60 + k),
      opacity: 0.025 + 0.04 * unit(wipe.seed, 80 + k),
    };
  });
});

/**
 * The ground of the "sketch" design: a whiteboard. Cool near-white, a faint printed dot grid, and two old wipe
 * marks; nothing on it moves. A gradient and a handful of strokes, so it costs nothing to render.
 */
export const SketchBackdrop: React.FC<{accent: string}> = () => (
  <AbsoluteFill style={{backgroundColor: theme.bg}}>
    <AbsoluteFill
      style={{
        backgroundImage: `radial-gradient(${hexToRgba(theme.neutral, 0.22)} 1.7px, transparent 2.3px)`,
        backgroundSize: '44px 44px',
        backgroundPosition: '10px 18px',
      }}
    />
    <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', inset: 0}}>
      {STREAKS.map((streak, index) => (
        <path key={index} d={streak.d} fill="none" stroke={RESIDUE} strokeWidth={streak.width} strokeLinecap="round" opacity={streak.opacity} />
      ))}
    </svg>
  </AbsoluteFill>
);
