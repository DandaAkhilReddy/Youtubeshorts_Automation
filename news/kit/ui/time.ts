/** Pure helpers: every value here is a function of the sample time `t` (seconds). No Math.random, no Date. */
export const FPS = 30;
/** The frame drawn at time `t`. */
export const frameOf = (t: number): number => Math.floor(t * FPS + 1e-6);
export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
/** 0 before t0, 1 after t0 + dur, linear between. */
export const prog = (t: number, t0: number, dur: number): number => clamp((t - t0) / dur);
export const lerp = (a: number, b: number, p: number): number => a + (b - a) * p;
export const easeOut = (p: number): number => 1 - (1 - p) ** 3;
export const easeInOut = (p: number): number => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
/** Ease out with a small overshoot (a spring without state). */
export const backOut = (p: number, s = 1.6): number =>
  p <= 0 ? 0 : p >= 1 ? 1 : 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2;
/** A bump 0 -> 1 -> 0 over `dur` starting at t0. */
export const bump = (t: number, t0: number, dur: number): number =>
  t < t0 || t > t0 + dur ? 0 : Math.sin((Math.PI * (t - t0)) / dur);
/** Text caret: 16 frames on, 16 off. */
export const caretOn = (t: number): boolean => Math.floor(frameOf(t) / 16) % 2 === 0;
/** Deterministic 0..1 noise for a pair of integers. */
export const hash = (a: number, b = 0): number => {
  let h = Math.imul((a | 0) ^ 0x27d4eb2d, 0x85ebca6b) ^ Math.imul((b | 0) + 0x165667b1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

export type Rect = {x: number; y: number; w: number; h: number};
export type Pt = [number, number];
export const centre = (r: Rect): Pt => [r.x + r.w / 2, r.y + r.h / 2];
