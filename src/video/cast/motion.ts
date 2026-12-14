/**
 * Motion for the cast: easing, springs in closed form, follow-through without state, life (breath, blinks, eye
 * jumps, idle sway) and reaching. Every value is a pure function of the frame and its arguments: nothing is kept
 * between frames, nothing is random (variation comes from `hash01`), nothing reads a clock. A frame can therefore
 * be drawn in any order, any number of times, as the renderer's `state(visual, frame)` contract asks.
 *
 * Follow-through (`lag`, `inertia`) reads its source at earlier frames through the spring's impulse response, so a
 * part trails its driver exactly as a spring chasing it would, with no state. Keep such sources cheap: they are read
 * at up to a few dozen earlier frames.
 *
 * Units: frames at 30 fps, px, degrees. Pure, no Node APIs: bundled into the browser.
 */
import type {Point} from '../kit/geometry';

const FPS = 30;
const TAU = Math.PI * 2;
const DEG = 180 / Math.PI;

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
export const clamp01 = (x: number): number => clamp(x, 0, 1);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const invLerp = (a: number, b: number, x: number): number => (b === a ? 0 : (x - a) / (b - a));
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01(invLerp(e0, e1, x));
  return t * t * (3 - 2 * t);
};
const fract = (x: number): number => x - Math.floor(x);

// ------------------------------------------------------------------------------------------------ variation

/** A name or a number as a 32-bit seed (FNV-1a for a name). */
export function toSeed(seed: number | string): number {
  if (typeof seed === 'number') return seed | 0;
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

/** An integer hash: the same `n` and `seed` always give the same unsigned 32-bit number; neighbours give unrelated ones. */
export function hash32(n: number, seed: number | string = 0): number {
  let x = Math.imul(Math.floor(n) | 0, 0x9e3779b1) ^ Math.imul((toSeed(seed) + 0x632be5ab) | 0, 0x85ebca77);
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}

/** `hash32` scaled into [0, 1): the only source of variation. */
export const hash01 = (n: number, seed: number | string = 0): number => hash32(n, seed) / 4294967296;

/** Smooth 1D gradient noise in about [-1, 1], one gentle wiggle per unit of `x`. For drift, never for timing. */
export function noise(x: number, seed: number | string = 0): number {
  const s = toSeed(seed);
  const i = Math.floor(x);
  const t = x - i;
  const grad = (cell: number): number => 2 * hash01(cell, s) - 1;
  const a = grad(i) * t;
  const b = grad(i + 1) * (t - 1);
  const u = t * t * t * (t * (t * 6 - 15) + 10);
  return 2 * lerp(a, b, u);
}

// ------------------------------------------------------------------------------------------------ easing

export const ease = {
  linear: (t: number): number => clamp01(t),
  inQuad: (t: number): number => clamp01(t) ** 2,
  outQuad: (t: number): number => 1 - (1 - clamp01(t)) ** 2,
  inOutQuad: (t: number): number => {
    const x = clamp01(t);
    return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
  },
  inCubic: (t: number): number => clamp01(t) ** 3,
  outCubic: (t: number): number => 1 - (1 - clamp01(t)) ** 3,
  inOutCubic: (t: number): number => {
    const x = clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  },
  inOutSine: (t: number): number => -(Math.cos(Math.PI * clamp01(t)) - 1) / 2,
  outSine: (t: number): number => Math.sin((clamp01(t) * Math.PI) / 2),
  inSine: (t: number): number => 1 - Math.cos((clamp01(t) * Math.PI) / 2),
};

/** A ramp from 0 at `start` to 1 at `start + frames`, eased. */
export const ramp = (frame: number, start: number, frames: number, curve: (t: number) => number = ease.inOutSine): number =>
  frames <= 0 ? (frame >= start ? 1 : 0) : curve((frame - start) / frames);

// ------------------------------------------------------------------------------------------------ springs

export type SpringOptions = {frequency?: number; damping?: number};

const omegaOf = (frequency: number): number => (TAU * frequency) / FPS;

/** The step response of a damped spring in closed form: 0 at t <= 0, heading to 1, overshooting when damping < 1. */
export function springStep(t: number, options: SpringOptions = {}): number {
  const {frequency = 2, damping = 1} = options;
  if (!(t > 0)) return 0;
  const w = omegaOf(frequency);
  const z = Math.max(0, damping);
  if (z < 1 - 1e-6) {
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  }
  if (z <= 1 + 1e-6) return 1 - (1 + w * t) * Math.exp(-w * t);
  const r = Math.sqrt(z * z - 1);
  const r1 = -w * (z - r);
  const r2 = -w * (z + r);
  return 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
}

/** The free motion of a damped spring let go at displacement `x0` with velocity `v0` (per frame), heading to 0. */
export function springFree(t: number, x0: number, v0: number, options: SpringOptions = {}): number {
  const {frequency = 2, damping = 0.5} = options;
  if (!(t > 0)) return x0;
  const w = omegaOf(frequency);
  const z = Math.max(0, damping);
  if (z < 1 - 1e-6) {
    const wd = w * Math.sqrt(1 - z * z);
    return Math.exp(-z * w * t) * (x0 * Math.cos(wd * t) + ((v0 + z * w * x0) / wd) * Math.sin(wd * t));
  }
  return (x0 + (v0 + w * x0) * t) * Math.exp(-w * t);
}

// ------------------------------------------------------------------------------------------------ follow-through

export type LagOptions = SpringOptions & {delay?: number; history?: number};

/** The kernels of `lag`, by spring: a cache of a pure function, the same for every frame. */
const KERNELS = new Map<string, Float64Array>();

/** Normalised weights of a damped spring's impulse response, newest first, tapered to 0 at the window's end. */
function lagWeights(frequency: number, damping: number, history: number): Float64Array {
  const key = `${frequency}:${damping}:${history}`;
  const known = KERNELS.get(key);
  if (known) return known;
  const z = Math.max(0.02, damping);
  const w = omegaOf(frequency);
  const decay = z <= 1 ? z * w : w * (z - Math.sqrt(z * z - 1));
  const n = Math.max(2, Math.min(Math.floor(history), Math.ceil(7 / decay)));
  const out = new Float64Array(n + 1);
  let prev = 0;
  let sum = 0;
  const taperFrom = 0.75 * n;
  for (let k = 0; k <= n; k++) {
    const s = springStep(k + 0.5, {frequency, damping: z});
    let wk = s - prev;
    prev = s;
    if (k > taperFrom) wk *= 0.5 + 0.5 * Math.cos((Math.PI * (k - taperFrom)) / (n - taperFrom));
    out[k] = wk;
    sum += wk;
  }
  for (let k = 0; k <= n; k++) out[k]! /= sum;
  KERNELS.set(key, out);
  return out;
}

/**
 * Follow-through without state: where a damped spring would be had it been chasing `source` all along, from the
 * source's recent history. Exact for any frame in any order; a constant source gives back the constant.
 */
export function lag(source: (frame: number) => number, frame: number, options: LagOptions = {}): number {
  const {frequency = 2, damping = 0.5, delay = 0, history = 90} = options;
  const weights = lagWeights(frequency, damping, history);
  const t0 = frame - delay;
  let acc = 0;
  for (let k = 0; k < weights.length; k++) acc += weights[k]! * source(t0 - k);
  return acc;
}

/**
 * Secondary motion from acceleration: how far a part held on a spring by a moving base is thrown off its rest, in
 * the base's units. 0 while the base is still or moves steadily; when it brakes the part carries on, when it sets
 * off the part is left behind, then it swings back and settles. The model for weight.
 */
export function inertia(source: (frame: number) => number, frame: number, options: LagOptions = {}): number {
  const w = omegaOf(options.frequency ?? 2);
  const accel = (f: number): number => source(f) - 2 * source(f - 1) + source(f - 2);
  return -lag(accel, frame, {damping: 0.5, ...options}) / (w * w);
}

// ------------------------------------------------------------------------------------------------ contacts and cycles

/** The squash of a contact: 0 before `at`, `amount` after `attack` frames, then an under-damped rebound that settles. */
export function impact(frame: number, at: number, options: {amount?: number; attack?: number} & SpringOptions = {}): number {
  const {amount = 0.2, attack = 2} = options;
  const t = frame - at;
  if (t <= 0) return 0;
  if (t < attack) return amount * ease.outQuad(t / attack);
  const r = t - attack;
  if (r >= 24) return 0;
  return amount * springFree(r, 1, 0, {frequency: options.frequency ?? 4, damping: options.damping ?? 0.35}) * (1 - smoothstep(17, 24, r));
}

/** A sine that fades in and out over a window: a wave, a wiggle, a bounce. Frequency in Hz. */
export function oscillate(frame: number, options: {start: number; end: number; frequency: number; amplitude: number; phase?: number; fadeIn?: number; fadeOut?: number}): number {
  const {start, end, frequency, amplitude, phase = 0, fadeIn = 6, fadeOut = 6} = options;
  if (frame <= start || frame >= end) return 0;
  const k = Math.min(smoothstep(start, start + fadeIn, frame), 1 - smoothstep(end - fadeOut, end, frame));
  return amplitude * k * Math.sin(TAU * ((frequency * (frame - start)) / FPS + phase));
}

// ------------------------------------------------------------------------------------------------ life

/** Breathing: rises over 40 % of a breath, falls over 50 %, rests; the rate drifts and each breath differs a little. 0..1.2. */
export function breath(frame: number, options: {rate?: number; seed?: number | string} = {}): number {
  const {rate = 24, seed = 0} = options;
  const s = toSeed(seed);
  const period = (FPS * 60) / rate;
  const phase = frame / period + 0.05 * noise(frame / (period * 3.7), s + 101);
  const u = fract(phase);
  const shape = u < 0.4 ? ease.inOutSine(u / 0.4) : u < 0.9 ? 1 - ease.inOutSine((u - 0.4) / 0.5) : 0;
  return (0.8 + 0.4 * hash01(Math.floor(phase), s + 102)) * shape;
}

/** How shut the lids are `t` frames into a blink of `frames`: shut in about 40 % of it, held half a frame, opened slower. */
export function lidCurve(t: number, frames: number): number {
  if (t <= 0 || t >= frames) return 0;
  const close = 0.4 * frames;
  const shut = close + 0.5;
  if (t < close) return ease.inOutSine(t / close);
  if (t < shut) return 1;
  return 1 - ease.inOutSine((t - shut) / (frames - shut));
}

/** Small eye jumps around a held look: a fixation holds 0.3 to 1.6 s, then the eyes jump in two frames. Look units. */
export function saccade(frame: number, options: {seed?: number | string; range?: number} = {}): Point {
  const {seed = 0, range = 0.1} = options;
  const s = toSeed(seed);
  const cell = 0.95 * FPS;
  const jitter = 1.3 * FPS * 0.5;
  const start = (c: number): number => Math.floor(c * cell + hash01(c, s + 31) * jitter);
  const target = (c: number): Point => ({x: range * (2 * hash01(c, s + 32) - 1), y: 0.6 * range * (2 * hash01(c, s + 33) - 1)});
  let c = Math.floor(frame / cell);
  if (frame < start(c)) c -= 1;
  const a = target(c - 1);
  const b = target(c);
  const k = ease.outCubic((frame - start(c)) / 2);
  return {x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k)};
}

/** Idle life on a hold: a slow sway (degrees) and a small drift of the head's tilt (degrees). Never larger than a couple of px. */
export function idle(frame: number, options: {seed?: number | string; amount?: number} = {}): {sway: number; headTilt: number} {
  const {seed = 0, amount = 1} = options;
  const s = toSeed(seed);
  const t = frame / FPS;
  return {
    sway: amount * (0.7 * noise(t * 0.22, s + 1) + 0.25 * noise(t * 0.53, s + 7)),
    headTilt: amount * (1.2 * noise(t * 0.27 + 3.1, s + 11) + 0.3 * noise(t * 0.61, s + 13)),
  };
}

// ------------------------------------------------------------------------------------------------ reaching

export type Ik2 = {
  /** The first segment's world angle, from straight down, + toward +x; the second's relative to it; the second's world angle. */
  a1: number;
  a2: number;
  end: number;
  mid: Point;
  tip: Point;
  reached: boolean;
};

/**
 * Two-bone reach: the angles that put the end of a two-segment limb rooted at `root` on `target` (or as near as its
 * length allows). Angles are world angles from straight down, + toward +x. `bend` +1 puts the middle joint toward
 * +x of the line from root to target, -1 the other way.
 */
export function ik2(root: Point, target: Point, len1: number, len2: number, bend: 1 | -1 = 1): Ik2 {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const d = Math.hypot(dx, dy);
  const maxD = (len1 + len2) * 0.99999;
  const minD = Math.abs(len1 - len2) * 1.00001 + 1e-9;
  const dd = clamp(d, minD, maxD);
  const base = d > 1e-9 ? Math.atan2(dx, dy) : 0;
  const cosA = clamp((len1 * len1 + dd * dd - len2 * len2) / (2 * len1 * dd), -1, 1);
  const a1 = base + bend * Math.acos(cosA);
  const mid = {x: root.x + len1 * Math.sin(a1), y: root.y + len1 * Math.cos(a1)};
  const tip = {x: root.x + dd * Math.sin(base), y: root.y + dd * Math.cos(base)};
  const a2w = Math.atan2(tip.x - mid.x, tip.y - mid.y);
  let rel = (a2w - a1) * DEG;
  rel -= 360 * Math.round(rel / 360);
  return {a1: a1 * DEG, a2: rel, end: a1 * DEG + rel, mid, tip, reached: d <= maxD};
}

/** Where a chain of world angles (from straight down, + toward +x) puts its joints, root first. */
export function chainPoints(root: Point, segments: ReadonlyArray<[angle: number, length: number]>): Point[] {
  const points: Point[] = [root];
  let at = root;
  for (const [angle, length] of segments) {
    const a = angle / DEG;
    at = {x: at.x + length * Math.sin(a), y: at.y + length * Math.cos(a)};
    points.push(at);
  }
  return points;
}

/** The shortest signed difference between two angles in degrees. */
export const angleDelta = (from: number, to: number): number => {
  let d = to - from;
  d -= 360 * Math.round(d / 360);
  return d;
};
