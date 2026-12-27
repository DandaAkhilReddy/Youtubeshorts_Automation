/**
 * From a named crop to a camera. "screen": the whole screen as large as the subject's place allows; "mid": a step back;
 * "wide": the room, its subject in the place; "line": one part of the screen. In the presenter's moments the place is the
 * one above their head. A photograph may bring framings chosen by eye (photos.json `crops`); they count outside moments.
 */
import type {Crop, PlannedShot, WideView} from '../core/types';
import {ABOVE, ABOVE_SEAM, CAPTION, FORM, FULL_W, TALL, W, WIDE, type Zone} from '../core/zones';
import {clamp, easeInOut, easeOut, lerp, prog, type Pt, type Rect} from '../ui/time';
import {readyView, tiltOf, wideView} from './wide';
import {blend, drift, look, type Cam, type Jolt} from './camera';
import {bounds, photoBox, plateOf, quadOf, screenRect} from './plates';

type Box = [number, number, number, number];
export type Framing = {s: number; focus: Pt; at: Pt};
/** Parts of the shot's screens on their canvas, by name; made by ScreenShot. */
export type Parts = Record<string, {rect: Rect; screen: string}>;

const seedOf = (name: string): number => Array.from(name).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7);
/** The thing in the photograph: its screen (or both), what photos.json names, a paper, or the middle. */
export const subjectOf = (shot: PlannedShot): Box => {
  const p = plateOf(shot.plate);
  if (p.subject) return p.subject;
  const quads = Object.keys(p.screens).length
    ? Object.values(p.screens).map((s) => s.quad)
    : Object.values(p.paper).slice(0, 1);
  if (!quads.length) return [p.size[0] * 0.2, p.size[1] * 0.3, p.size[0] * 0.6, p.size[1] * 0.35];
  return bounds2(quads.map(bounds));
};
const bounds2 = (b: Box[]): Box => {
  const x = Math.min(...b.map((q) => q[0]));
  const y = Math.min(...b.map((q) => q[1]));
  return [x, y, Math.max(...b.map((q) => q[0] + q[2])) - x, Math.max(...b.map((q) => q[1] + q[3])) - y];
};
/** A box whole inside the zone, filling `fill` of it, never larger than `max` stage px per plate px. */
export const fitBox = ([x, y, w, h]: Box, z: Zone, fill = 1, max = 2.4): Framing => ({
  s: Math.min(max, fill * Math.min((z[2] - z[0]) / w, (z[3] - z[1]) / h)),
  focus: [x + w / 2, y + h / 2],
  at: [(z[0] + z[2]) / 2, (z[1] + z[3]) / 2],
});

export const partBox = (shot: PlannedShot, parts: Parts, name: string): Box | null => {
  const p = parts[name];
  return p ? bounds(screenRect(shot.plate, p.rect, p.screen)) : null;
};
export function framing(shot: PlannedShot, crop: Crop, zone: Zone, parts: Parts, line?: string): Framing {
  const plate = plateOf(shot.plate);
  const [w] = plate.size;
  if (typeof crop === 'object') {
    if (crop.above) return framing({...shot, moment: shot.moment ?? 'above'}, crop.above, ABOVE, parts, line);
    if (crop.box) return fitBox(crop.box, zone, 0.96, 3);
    if (crop.part) {
      const box = partBox(shot, parts, crop.part);
      if (!box)
        throw new Error(
          `shot ${shot.id}: the screen has no part "${crop.part}" (it has: ${Object.keys(parts).join(', ')})`,
        );
      return fitBox(box, zone, 0.92);
    }
    const mid: Pt = [(zone[0] + zone[2]) / 2, (zone[1] + zone[3]) / 2];
    return {s: (TALL.W / w) * (crop.zoom ?? 1), focus: crop.focus ?? fitBox(subjectOf(shot), zone).focus, at: mid};
  }
  const own = shot.moment ? plate.crops?.[`${crop}@presenter`] : plate.crops?.[crop];
  if (own && zone === ABOVE_SEAM && shot.moment) {
    // chosen by eye for the place above the presenter's head: the same in the lower place above the seam
    const k = (zone[3] - zone[1]) / (ABOVE[3] - ABOVE[1]);
    return {
      s: own.s * k,
      focus: own.focus,
      at: [(zone[0] + zone[2]) / 2 + (own.at[0] - (ABOVE[0] + ABOVE[2]) / 2) * k, zone[1] + (own.at[1] - ABOVE[1]) * k],
    };
  }
  if (own && FORM && !shot.moment) return {...own, at: [own.at[0], own.at[1] - (TALL.CAPTION[1] - CAPTION[1])]}; // a "reel" film: its caption stands higher
  if (own) return own;
  const subject = subjectOf(shot);
  if (crop === 'wide') {
    const f = fitBox(subject, zone, 0.6);
    return {...f, s: Math.max(TALL.W / photoBox(shot.plate)[2], f.s)};
  }
  if (crop === 'mid') return fitBox(subject, zone, 0.8);
  if (crop === 'line') {
    const box = line ? partBox(shot, parts, line) : null;
    return box ? fitBox(box, zone, 0.92) : fitBox(subject, zone, 1.25);
  }
  return fitBox(subject, zone, 0.96);
}

/** How far each move goes: a factor on the scale, and px sideways. Fixed speeds, so a shot is the same in both languages. */
const moved = (t: number, move: PlannedShot['move'], presenter: boolean): {m: number; x: number} => {
  const slow = Math.min(t, 2.5);
  if (move === 'in') return {m: 1 + (presenter ? 0.012 : 0.018) * slow, x: 0};
  if (move === 'out') return {m: 1.045 - 0.018 * slow, x: 0};
  if (move === 'reveal') return {m: lerp(1.24, 1, easeOut(prog(t, 0, 1.63))), x: 0};
  if (move === 'truck') return {m: 1.03, x: 8 - 8 * slow};
  return {m: 1, x: 0};
};
export type CamOptions = {
  parts: Parts;
  line?: string;
  /** Another framing it leans to: seconds on the shot's clock. */ lean?: {at: number; to: Crop; dur?: number};
  jolt?: Jolt;
  sway?: number;
};
/** The camera of a shot at time t, with its crop, its move, its lean and the snap of a closer shot. */
export function shotCam(t: number, shot: PlannedShot, zone: Zone, cut: number, o: CamOptions): Cam {
  const k = seedOf(shot.plate);
  const {m, x} = moved(t, shot.move, shot.moment !== null);
  if (WIDE) return wideCam(t, shot, zone, cut, o, k, m, x);
  const at = (crop: Crop): Cam => {
    const f = framing(shot, crop, zone, o.parts, o.line);
    return look(t, k, shot.plate, f.s * m, f.focus, [f.at[0] + x, f.at[1]], o.jolt, o.sway ?? 1);
  };
  let cam = at(shot.crop);
  if (shot.before && t < cut + 0.1) cam = blend(at(shot.before), cam, easeOut(prog(t, cut - 1 / 30, 4 / 30)));
  if (o.lean && t > o.lean.at)
    cam = blend(cam, at(o.lean.to), easeInOut(clamp((t - o.lean.at) / (o.lean.dur ?? 0.27))));
  return cam;
}

/** Frames in which the wide film's camera goes on to the closer view: a closer shot is a move there, never a snap. */
export const GO = 14;
/** The wide film: the views are in the plan already; a pane or a place looked at on its own is framed here. */
function wideCam(
  t: number,
  shot: PlannedShot,
  zone: Zone,
  cut: number,
  o: CamOptions,
  k: number,
  m: number,
  x: number,
): Cam {
  const stand = !!plateOf(shot.plate).wide?.stand;
  const by = stand ? 1 + (m - 1) * 0.35 : m;
  // what stands in its room slides slowly to the side
  const cam1 = (f: WideView): Cam =>
    look(
      t,
      k,
      shot.plate,
      f.s * by,
      f.focus,
      [f.at[0] + x + (stand ? drift(t) : 0), f.at[1] + tiltOf(f, t)],
      o.jolt,
      o.sway ?? 1,
    );
  const at = (crop: Crop): Cam =>
    cam1(((W === FULL_W || shot.view?.pane) && readyView(shot, crop)) || wideView(shot, crop, zone, o.parts, o.line));
  let cam = at(shot.crop);
  if (shot.viewFrom && W === FULL_W && t < cut + GO / 30)
    cam = blend(cam1(shot.viewFrom), cam, easeInOut(prog(t, cut - 1 / 30, GO / 30)));
  if (o.lean && t > o.lean.at)
    cam = blend(cam, at(o.lean.to), easeInOut(clamp((t - o.lean.at) / (o.lean.dur ?? 0.27))));
  return cam;
}
