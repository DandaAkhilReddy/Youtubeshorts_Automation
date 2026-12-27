/**
 * The camera over a photograph. A camera is a scale (stage px per plate px) and a place; the photograph always covers
 * the whole phone screen, jolts included. Everything here is in stage px (1080 x 1920). Pure functions of the shot's clock.
 */
import type {Pt} from '../ui/time';
import {H, W} from '../core/zones';
import {photoBox, plateOf, sizeOf} from './plates';

/** A little more than the stage, so the sway never shows an edge. */
export const OVERSCAN = 1.012;
export type Cam = {s: number; tx: number; ty: number; x: number; y: number; rot: number; over: number};

/** The handheld sway of seed `k`; `amp` 0 is a tripod, 1.6 a macro. */
export const sway = (t: number, k: number, amp = 1): {x: number; y: number; rot: number} => ({
  x: amp * (2.2 * Math.sin(2 * Math.PI * 0.27 * t + k) + 0.9 * Math.sin(2 * Math.PI * 0.71 * t + 2.3 * k)),
  y: amp * (1.8 * Math.sin(2 * Math.PI * 0.33 * t + 1.7 * k) + 0.8 * Math.sin(2 * Math.PI * 0.89 * t + 0.6 * k)),
  rot: amp * 0.1 * Math.sin(2 * Math.PI * 0.19 * t + 3.1 * k),
});

export type Jolt = {x?: number; y?: number; s?: number};

/** Plate point `focus` at stage point `at` under scale `s`, as near as the photograph allows. Same photograph across a closer shot: same `k`. */
export const look = (
  t: number,
  k: number,
  plate: string,
  s: number,
  focus: Pt,
  at: Pt,
  jolt: Jolt = {},
  swayAmp = 1,
): Cam => {
  const [w] = sizeOf(plate);
  const [, top, , height] = photoBox(plate);
  const free = !!plateOf(plate).wide; // it stands in a room of the stage's own size: no photograph's edges hold it
  const scale = Math.max(free ? 0 : Math.max(W / w, H / height), s * (jolt.s ?? 1));
  const hold = (v: number, min: number, max: number) => (free ? v : Math.min(max, Math.max(min, v)));
  const hand = sway(t, k, swayAmp);
  return {
    s: scale,
    tx: hold(at[0] - focus[0] * scale + (jolt.x ?? 0), W - w * scale, 0),
    ty: hold(at[1] - focus[1] * scale + (jolt.y ?? 0), H - (top + height) * scale, -top * scale),
    x: hand.x,
    y: hand.y,
    rot: hand.rot,
    over: OVERSCAN,
  };
};

/** Between two cameras: one move from the first framing to the second. */
export const blend = (a: Cam, b: Cam, p: number): Cam => {
  const m = (u: number, v: number) => u + (v - u) * p;
  return {
    s: m(a.s, b.s),
    tx: m(a.tx, b.tx),
    ty: m(a.ty, b.ty),
    x: m(a.x, b.x),
    y: m(a.y, b.y),
    rot: m(a.rot, b.rot),
    over: OVERSCAN,
  };
};
/** Px that a thing in its room has slid to the side at time t: quicker at first, and it never quite stops. */
export const drift = (t: number): number => 16 - 30 * (1 - Math.exp(-Math.max(0, t) / 3)) - 1.5 * Math.max(0, t);
/** The camera a layer at another depth sees while the shot moves from `rest` to `cam`: far 0.45, middle 0.7, near 1.5. */
export const atDepth = (rest: Cam, cam: Cam, depth: number): Cam => blend(rest, cam, depth);

/** Where a plate point lands on the stage. */
export const toFrame = (c: Cam, p: Pt): Pt => {
  const a = (c.rot * Math.PI) / 180;
  const dx = (p[0] * c.s + c.tx - W / 2) * c.over;
  const dy = (p[1] * c.s + c.ty - H / 2) * c.over;
  return [W / 2 + dx * Math.cos(a) - dy * Math.sin(a) + c.x, H / 2 + dx * Math.sin(a) + dy * Math.cos(a) + c.y];
};

/** The CSS of a plate-sized layer under this camera (transform-origin 0 0). */
export const camCss = (c: Cam): string =>
  `translate(${c.x + W / 2}px, ${c.y + H / 2}px) rotate(${c.rot}deg) scale(${c.over}) translate(${c.tx - W / 2}px, ${c.ty - H / 2}px) scale(${c.s})`;

/** A shake that dies out: `amp` px from `at` for `dur` seconds. */
export const shake = (t: number, at: number, dur: number, amp: number, hz = 13): {x: number; y: number} => {
  if (t < at || t > at + dur) return {x: 0, y: 0};
  const p = 1 - (t - at) / dur;
  const a = 2 * Math.PI * hz * (t - at);
  return {x: amp * p * Math.sin(a), y: amp * 0.6 * p * Math.sin(1.7 * a + 1)};
};
