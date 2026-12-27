import {spring} from 'remotion';
import {FPS} from '../../core/constants';
import {theme} from '../theme';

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

const BOUNCY = {damping: 12, stiffness: 170, mass: 0.7};
/** The same spring, damped just enough never to pass 1. */
const SMOOTH = {damping: 24, stiffness: 170, mass: 0.7};

/**
 * Springy 0 -> 1 for things that come into existence. In a template whose
 * motion bounces it overshoots a little; in a calm one it arrives as fast and
 * stops dead.
 */
export const pop = (frame: number, start: number): number =>
  frame < start ? 0 : spring({frame: frame - start, fps: FPS, config: theme.motion.bounce ? BOUNCY : SMOOTH});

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

/**
 * A pulse that rises, holds and falls: 0 before `start`, up to 1 over `rise` frames easing out, 1 for `hold`
 * frames, and back to 0 over `fall` frames easing in. With no hold and equal sides it is `bell`, one swell up and
 * down, which is what a pulse was before it could hold.
 */
export const swell = (frame: number, start: number, shape: {rise: number; hold: number; fall: number}): number => {
  if (shape.hold === 0 && shape.rise === shape.fall) return bell(frame, start, 2 * shape.rise);
  const t = frame - start;
  if (t <= 0 || t >= shape.rise + shape.hold + shape.fall) return 0;
  if (t < shape.rise) return easeOut(t / shape.rise);
  if (t <= shape.rise + shape.hold) return 1;
  return 1 - easeIn((t - shape.rise - shape.hold) / shape.fall);
};

/**
 * The curve browsers call "ease", cubic-bezier(0.25, 0.1, 0.25, 1): quick off the mark and a long way coming to
 * rest. `t` from 0 to 1 gives 0 to 1. Solved by halving, which is exact enough for a frame and the same everywhere.
 */
export const cssEase = (t: number): number => {
  const x = clamp01(t);
  // Its two ends are exact: what is eased starts where it starts and ends where it ends.
  if (x === 0 || x === 1) return x;
  const at = (a: number, b: number, s: number): number => 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (at(0.25, 0.25, mid) < x) low = mid;
    else high = mid;
  }
  return at(0.1, 1, (low + high) / 2);
};

/** Quicker off the mark than `easeOut` and longer in settling: what a card rises along. */
export const easeOutQuint = (t: number): number => 1 - Math.pow(1 - clamp01(t), 5);

/**
 * A pop from the middle, frame by frame, as the board's explainers pop a chip, a badge or a tick: seven frames,
 * no travel. Its size is 0.90, 1.00, then over by `overshoot`, over by it again, by half of it, by a quarter, and
 * 1.00 from the seventh frame on; it is 0.4 strong on its first frame, 0.9 on its second and whole after. Before
 * its first frame it is not there.
 */
export function popAt(elapsed: number, overshoot: number): {scale: number; opacity: number} {
  if (elapsed < 0) return {scale: 0.9, opacity: 0};
  const at = Math.floor(elapsed);
  const over = [0, 0, 1, 1, 0.5, 0.25][at] ?? 0;
  return {scale: at === 0 ? 0.9 : 1 + overshoot * over, opacity: at === 0 ? 0.4 : at === 1 ? 0.9 : 1};
}
