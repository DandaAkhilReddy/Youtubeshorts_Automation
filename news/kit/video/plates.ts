/** The photographs of the film being drawn. Set once at its start (Film.tsx), read while drawing. */
import type {PlateData, Photos, Quad4} from '../core/types';
import {onQuad} from '../ui/screen';
import type {Pt, Rect} from '../ui/time';
import {toFrame, type Cam} from './camera';

type Box = [number, number, number, number];
let P: Photos = {plates: {}, tall: {}};
export const setPhotos = (p: Photos): void => void (P = p);

export const plateOf = (name: string): PlateData => {
  const p = P.plates[name];
  if (!p) throw new Error(`no photograph "${name}"`);
  return p;
};
export const sizeOf = (name: string): Pt => plateOf(name).size;
/** The taller version of a public file and the box it fills in plate px (its top is negative), or null. */
export const tallOf = (file: string, [x, y, w]: Box): {file: string; box: Box} | null => {
  const e = P.tall[file];
  if (!e) return null;
  if (e.dx) return {file: e.file, box: [x - e.dx, y - e.dy, e.size[0], e.size[1]]};
  const k = w / e.size[0];
  return {file: e.file, box: [x, y - e.dy * k, w, e.size[1] * k]};
};
export const grown = (file: string, box: Box): {file: string; box: Box} => tallOf(file, box) ?? {file, box};
/** What the photograph covers, plate px [x, y, w, h]. */
export const photoBox = (name: string): Box => {
  const {photo, size} = plateOf(name);
  const box: Box = [0, 0, size[0], size[1]];
  return tallOf(photo, box)?.box ?? box;
};
export const screenOf = (name: string, id = 'main') => {
  const s = plateOf(name).screens[id];
  if (!s) throw new Error(`photograph ${name} has no screen "${id}"`);
  return s;
};
export const quadOf = (name: string, id?: string): Quad4 => screenOf(name, id).quad;
export const canvasOf = (name: string, id?: string): Pt => screenOf(name, id).canvas;
export const pointsOf = <T>(name: string, key: string): T | undefined => plateOf(name).points[key] as T | undefined;
export const paperOf = (name: string, key: string): Quad4 => {
  const q = plateOf(name).paper[key];
  if (!q) throw new Error(`photograph ${name} has no paper "${key}"`);
  return q;
};

/** A quad with every edge moved `d` px outward. */
export const inflate = (q: Quad4, d: number): Quad4 => {
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const lines = q.map((p, i) => {
    const n = q[(i + 1) % 4]!;
    let a = n[1] - p[1];
    let b = p[0] - n[0];
    const len = Math.hypot(a, b);
    a /= len;
    b /= len;
    if (a * (p[0] - cx) + b * (p[1] - cy) < 0) [a, b] = [-a, -b];
    return {a, b, c: a * p[0] + b * p[1] + d};
  });
  return q.map((_, i) => {
    const u = lines[(i + 3) % 4]!;
    const v = lines[i]!;
    const det = u.a * v.b - v.a * u.b;
    return [(u.c * v.b - v.c * u.b) / det, (u.a * v.c - v.a * u.c) / det] as Pt;
  }) as Quad4;
};
/** How far the software runs under the photograph's edge, plate px: 4, and all of the soft edge of a screen that is out of focus. */
export const under = (s: {soft?: number}): number => 4 + 1.5 * (s.soft ?? 0);
/** Canvas px of a screen -> plate px (on the grown quad the software is drawn on). */
export const onScreen = (name: string, id?: string) => {
  const [w, h] = canvasOf(name, id);
  return onQuad(w, h, inflate(quadOf(name, id), under(screenOf(name, id)))).at;
};
/** Canvas px of a screen -> stage px: where a light leaves the glass or lands on it. */
export const screenPoint = (name: string, cam: Cam, x: number, y: number, id?: string): Pt =>
  toFrame(cam, onScreen(name, id)(x, y));
/** The part of a screen a canvas rect covers, plate px. */
export const screenRect = (name: string, r: Rect, id?: string): Quad4 => {
  const at = onScreen(name, id);
  return [at(r.x, r.y), at(r.x + r.w, r.y), at(r.x + r.w, r.y + r.h), at(r.x, r.y + r.h)];
};
export const boxQuad = ([x, y, w, h]: Box): Quad4 => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
export const bounds = (q: Quad4): Box => {
  const xs = q.map((p) => p[0]);
  const ys = q.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
};
