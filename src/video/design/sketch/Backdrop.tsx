import React from 'react';
import {AbsoluteFill} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import {unit} from '../../kit/seed';
import {hexToRgba, theme} from '../../theme';
import type {BackdropProps} from '../types';

type Wipe = {from: {x: number; y: number}; to: {x: number; y: number}; width: number; seed: number};

/** Where something was wiped off the board: the start and end of each wipe, and how wide it was. */
const WIPES: Wipe[] = [
  {from: {x: 600, y: 330}, to: {x: 1110, y: 250}, width: 64, seed: 11},
  {from: {x: -30, y: 1500}, to: {x: 470, y: 1580}, width: 72, seed: 29},
];

/**
 * The wipes of a board wider than it is tall, such as a review sheet's: in the same two corners, the top right and
 * the bottom left, where they run off the frame behind nothing that is read.
 */
const WIDE_WIPES: Wipe[] = [
  {from: {x: 1380, y: 40}, to: {x: 1980, y: -30}, width: 64, seed: 11},
  {from: {x: -40, y: 1050}, to: {x: 520, y: 1110}, width: 72, seed: 29},
];

/**
 * An eraser does not leave a clean patch: it drags a band of faint streaks along the way it moved. Each wipe is a
 * few thin streaks side by side, each of its own length and strength. Worked out once: the board never changes.
 */
const streaksOf = (wipes: readonly Wipe[]) => wipes.flatMap((wipe) => {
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
      /** Its strength, as a share of the strongest (`ground.smudge` of the look). */
      strength: (0.025 + 0.04 * unit(wipe.seed, 80 + k)) / 0.065,
    };
  });
});

const STREAKS = streaksOf(WIPES);
const WIDE_STREAKS = streaksOf(WIDE_WIPES);

/**
 * The ground of the "sketch" design: a whiteboard, or a blackboard. The look's board colour, a faint printed dot
 * grid, and two old wipe marks in the grey an eraser leaves behind (`ground` of the look); nothing on it moves. A
 * gradient and a handful of strokes, so it costs nothing to render.
 */
export const SketchBackdrop: React.FC<BackdropProps> = ({frame}) => {
  // A Short's board, unless the frame it fills is wider than it is tall.
  const width = frame?.width ?? WIDTH;
  const height = frame?.height ?? HEIGHT;
  const streaks = width > height ? WIDE_STREAKS : STREAKS;
  return (
    <AbsoluteFill style={{backgroundColor: theme.bg}}>
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(${hexToRgba(theme.neutral, theme.ground.grain)} 1.7px, transparent 2.3px)`,
          backgroundSize: '44px 44px',
          backgroundPosition: '10px 18px',
        }}
      />
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', inset: 0}}>
        {streaks.map((streak, index) => (
          <path key={index} d={streak.d} fill="none" stroke={theme.ground.residue} strokeWidth={streak.width} strokeLinecap="round" opacity={Number((streak.strength * theme.ground.smudge).toFixed(4))} />
        ))}
      </svg>
    </AbsoluteFill>
  );
};
