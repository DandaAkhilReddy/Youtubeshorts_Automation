/**
 * What floats over a photo behind a scene (`photo.ambient` in a storyboard): rain, soft out-of-focus lights, the pulse
 * of a screen's light, or dust. Each is a handful of particles whose every property is a pure function of their index
 * and the frame: a seeded hash of the index gives a particle its place, size, speed and phase, and the frame moves it.
 * Nothing random, no clock, nothing carried from one frame to the next: any frame is drawn the same every time, alone.
 *
 * The design draws what this returns (src/video/design/sketch/Ambient.tsx) in the look's colours. No Node APIs: it is
 * bundled into the browser.
 */
import {HEIGHT, WIDTH} from './constants';
import type {PhotoAmbient} from './storyboard';

/** A streak of rain, from (x1, y1) to (x2, y2), `width` px wide, as strong as `alpha` (0 to 1). */
export type AmbientStreak = {x1: number; y1: number; x2: number; y2: number; width: number; alpha: number};
/** A round particle: a light (soft, large) or a speck of dust (small), at (x, y), `r` px across its radius, as strong as `alpha`. */
export type AmbientDot = {x: number; y: number; r: number; alpha: number};
/** Everything of an ambient at one frame. `glow` is how strong the screen's light is (0 to 1), about `glowAt`. */
export type AmbientFrame = {streaks: AmbientStreak[]; dots: AmbientDot[]; glow: number; glowAt: {x: number; y: number}};

/** How many particles each draws: few enough that a frame costs nothing to speak of. */
export const AMBIENT_COUNT = {rain: 72, lights: 12, dust: 48} as const;

/**
 * A number from 0 to 1 (1 excluded) that depends on `index` and `salt` alone: the particle's own constants. An integer
 * hash (a few multiplies and shifts), the same in every browser and in Node.
 */
export function hashUnit(index: number, salt: number): number {
  let h = Math.imul(index ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const wrap = (value: number, size: number): number => ((value % size) + size) % size;
const round = (value: number): number => Number(value.toFixed(2));

/** Rain: thin streaks slanting down to the right, quick and faint, each at its own speed, falling past the bottom and in again at the top. */
function rain(frame: number, width: number, height: number): AmbientStreak[] {
  const out: AmbientStreak[] = [];
  for (let i = 0; i < AMBIENT_COUNT.rain; i++) {
    const length = 70 + 80 * hashUnit(i, 1);
    const speed = 34 + 26 * hashUnit(i, 2);
    const slant = 0.2;
    const span = height + length;
    const y2 = wrap(hashUnit(i, 3) * span + frame * speed, span);
    const y1 = y2 - length;
    const x0 = -0.1 * width + 1.2 * width * hashUnit(i, 4);
    out.push({x1: round(x0 + slant * y1), y1: round(y1), x2: round(x0 + slant * y2), y2: round(y2), width: round(1.4 + 1.4 * hashUnit(i, 5)), alpha: round(0.16 + 0.22 * hashUnit(i, 6))});
  }
  return out;
}

/** Lights: large soft discs drifting slowly up and sideways, each twinkling on its own slow beat. */
function lights(frame: number, width: number, height: number): AmbientDot[] {
  const out: AmbientDot[] = [];
  for (let i = 0; i < AMBIENT_COUNT.lights; i++) {
    const r = 46 + 84 * hashUnit(i, 11);
    const span = height + 2 * r;
    const y = wrap(hashUnit(i, 12) * span - frame * (0.25 + 0.45 * hashUnit(i, 13)), span) - r;
    const sway = 40 + 50 * hashUnit(i, 14);
    const period = 420 + 360 * hashUnit(i, 15);
    const x = hashUnit(i, 16) * width + sway * Math.sin((2 * Math.PI * frame) / period + 6.283 * hashUnit(i, 17));
    const twinkle = 0.5 + 0.5 * Math.sin((2 * Math.PI * frame) / (150 + 150 * hashUnit(i, 18)) + 6.283 * hashUnit(i, 19));
    out.push({x: round(x), y: round(y), r: round(r), alpha: round(0.12 + 0.16 * twinkle)});
  }
  return out;
}

/** Dust: tiny specks floating on the air, wandering a little and rising slowly, catching the light now and then. */
function dust(frame: number, width: number, height: number): AmbientDot[] {
  const out: AmbientDot[] = [];
  for (let i = 0; i < AMBIENT_COUNT.dust; i++) {
    const r = 1.4 + 2.2 * hashUnit(i, 21);
    const y = wrap(hashUnit(i, 22) * height - frame * (0.12 + 0.3 * hashUnit(i, 23)) + 18 * Math.sin(frame / (70 + 60 * hashUnit(i, 24)) + 6.283 * hashUnit(i, 25)), height);
    const x = wrap(hashUnit(i, 26) * width + frame * (0.15 * hashUnit(i, 27) - 0.05) + 26 * Math.sin(frame / (90 + 80 * hashUnit(i, 28)) + 6.283 * hashUnit(i, 29)), width);
    const glint = Math.max(0, Math.sin((2 * Math.PI * frame) / (110 + 120 * hashUnit(i, 30)) + 6.283 * hashUnit(i, 31)));
    out.push({x: round(x), y: round(y), r: round(r), alpha: round(0.22 + 0.5 * glint * glint)});
  }
  return out;
}

/** The screen's light: a slow pulse with a quicker flicker on it, from about 0.45 to 1. */
const glow = (frame: number): number => Number((0.72 + 0.2 * Math.sin((2 * Math.PI * frame) / 96) + 0.08 * Math.sin((2 * Math.PI * frame) / 31)).toFixed(4));

/**
 * The ambient `kind` at `frame` (frames since its photo came on), in a frame `width` x `height` px: the streaks of rain,
 * the dots of lights or dust, and the glow, strongest about `focus` (0 to 1 across and down, the photo's subject).
 */
export function ambientAt(kind: PhotoAmbient, frame: number, focus: {x: number; y: number} = {x: 0.5, y: 0.5}, size: {width: number; height: number} = {width: WIDTH, height: HEIGHT}): AmbientFrame {
  const {width, height} = size;
  const glowAt = {x: round(focus.x * width), y: round(focus.y * height)};
  switch (kind) {
    case 'rain':
      return {streaks: rain(frame, width, height), dots: [], glow: 0, glowAt};
    case 'lights':
      return {streaks: [], dots: lights(frame, width, height), glow: 0, glowAt};
    case 'dust':
      return {streaks: [], dots: dust(frame, width, height), glow: 0, glowAt};
    case 'glow':
      return {streaks: [], dots: [], glow: glow(frame), glowAt};
    case 'none':
      return {streaks: [], dots: [], glow: 0, glowAt};
  }
}
