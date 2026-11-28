import {spring} from 'remotion';
import {FPS} from '../../core/constants';

/** Pure timing helpers. All take frame numbers; none read Remotion context. */

export const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 0 before `start`, rising linearly to 1 at `start + duration`. */
export const ramp = (frame: number, start: number, duration: number): number =>
  duration <= 0 ? (frame >= start ? 1 : 0) : clamp01((frame - start) / duration);

export const easeOut = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3);
export const easeIn = (t: number): number => Math.pow(clamp01(t), 3);
export const easeInOut = (t: number): number => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

/** Smooth 0 -> 1 fade starting at `start`. */
export const fadeIn = (frame: number, start: number, duration = 10): number => easeOut(ramp(frame, start, duration));

/** Springy 0 -> 1 with a little overshoot, for things that pop into existence. */
export const pop = (frame: number, start: number): number =>
  frame < start ? 0 : spring({frame: frame - start, fps: FPS, config: {damping: 12, stiffness: 170, mass: 0.7}});

/** Springy 0 -> 1 without overshoot, for things that slide or settle. */
export const settle = (frame: number, start: number): number =>
  frame < start ? 0 : spring({frame: frame - start, fps: FPS, config: {damping: 200, stiffness: 120, mass: 0.8}});

/** 0 -> 1 -> 0 over `duration` frames: a one-off pulse. */
export const bell = (frame: number, start: number, duration: number): number => {
  const t = (frame - start) / duration;
  return t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t);
};

/** Decaying wobble in [-1, 1], for a node that just failed. */
export const shake = (frame: number, start: number, duration = 14): number => {
  const t = (frame - start) / duration;
  return t <= 0 || t >= 1 ? 0 : Math.sin(t * Math.PI * 6) * (1 - t);
};
