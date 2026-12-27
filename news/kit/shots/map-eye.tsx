/**
 * Where the camera of a map stands, in numbers only (no picture, no DOM): a view (a point on the ground, how many km lie
 * across the screen, tilt, turn), the flight from one view to another, and where a point of the Earth is on the stage.
 * The Earth is a ball of radius 1; near the ground everything is counted from the point the camera looks at, so that a
 * street keeps its place to a hair although the ball is 12,742 km wide.
 */
import {clamp, lerp, type Pt} from '../ui/time';

export const EARTH = 6371.0088;
const RAD = Math.PI / 180;
/** `across`: km across the narrow side of the stage. `turn`: which way is up, degrees clockwise from north. */
export type View = {lat: number; lon: number; across: number; tilt: number; turn: number};
export type V3 = [number, number, number];
/** Focal length, in narrow sides of the stage: a long lens, as from an aircraft or a satellite. */
export const LENS = 2.8;
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Share of its tilt a camera really has at this height: from space one looks straight down on the ball. */
const leaning = (across: number) => clamp(1 - Math.log(across / 900) / Math.log(5));
export type Eye = {view: View; c: V3; r: V3; u: V3; f: V3; focal: number; at: Pt; small: number};
export const eyeOf = (v: View, at: Pt, small: number): Eye => {
  const t = v.tilt * leaning(v.across) * RAD;
  const b = v.turn * RAD;
  const d = (v.across / EARTH) * LENS;
  const h: V3 = [Math.sin(b), Math.cos(b), 0];
  const [st, ct] = [Math.sin(t), Math.cos(t)];
  return {
    view: v,
    c: [-d * st * h[0], -d * st * h[1], d * ct],
    f: [st * h[0], st * h[1], -ct],
    u: [ct * h[0], ct * h[1], st],
    r: [Math.cos(b), -Math.sin(b), 0],
    focal: LENS * small,
    at,
    small,
  };
};
/** A place seen from the point the camera looks at: east, north, up, in Earth radii. */
export const localOf = (v: View, lat: number, lon: number): V3 => {
  const [s0, c0, s, c, dl] = [
    Math.sin(v.lat * RAD),
    Math.cos(v.lat * RAD),
    Math.sin(lat * RAD),
    Math.cos(lat * RAD),
    (lon - v.lon) * RAD,
  ];
  const cd = Math.cos(dl);
  return [c * Math.sin(dl), c0 * s - s0 * c * cd, s0 * s + c0 * c * cd - 1];
};
/** Nothing nearer than this along the look of the camera is drawn: a tilted camera has ground beside and behind it. */
const nearOf = (e: Eye) => (0.12 * e.view.across * LENS) / EARTH;
const seenFrom = (e: Eye, lat: number, lon: number): {v: V3; z: number; front: number} => {
  const p = localOf(e.view, lat, lon);
  const v: V3 = [p[0] - e.c[0], p[1] - e.c[1], p[2] - e.c[2]];
  return {v, z: dot(v, e.f), front: -(p[0] * v[0] + p[1] * v[1] + (1 + p[2]) * v[2])};
};
const onStage = (e: Eye, v: V3, z: number): Pt => [
  e.at[0] + (e.focal * dot(v, e.r)) / z,
  e.at[1] - (e.focal * dot(v, e.u)) / z,
];
/** On the stage, px; `front`: above 0 it is on our side of the ball and before the camera, not behind it. */
export const project = (e: Eye, lat: number, lon: number): {x: number; y: number; front: number} => {
  const {v, z, front} = seenFrom(e, lat, lon);
  const [x, y] = onStage(e, v, z);
  return {x, y, front: z > nearOf(e) ? front : -1};
};
/** A line on the ground as the way of a pen. Where it goes behind the camera it is cut exactly there, and comes in again exactly there. */
export const trail = (e: Eye, points: Pt[]): string => {
  const near = nearOf(e);
  let d = '';
  let pen = false;
  let last: ReturnType<typeof seenFrom> | null = null;
  const go = ([x, y]: Pt) => {
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  };
  for (const p of points) {
    const q = seenFrom(e, ...p);
    const cut = (a: typeof q, b: typeof q) => {
      const u = (near - a.z) / (b.z - a.z);
      return onStage(e, [0, 1, 2].map((i) => lerp(a.v[i]!, b.v[i]!, u)) as V3, near);
    };
    if (q.front <= 0) pen = false;
    else if (q.z <= near) {
      if (pen && last) go(cut(last, q));
      pen = false;
    } else {
      if (!pen && last && last.front > 0 && last.z <= near) go(cut(last, q));
      go(onStage(e, q.v, q.z));
    }
    last = q;
  }
  return d;
};
/** Height of the camera above the ground, km. */
export const heightOf = (e: Eye) => (Math.hypot(e.c[0], e.c[1], 1 + e.c[2]) - 1) * EARTH;

// ---------------------------------------------------------------- distances and lines on the ball

const unit = (lat: number, lon: number): V3 => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
];
export const kmBetween = (a: Pt, b: Pt): number => {
  const [s1, s2] = [Math.sin(((b[0] - a[0]) * RAD) / 2), Math.sin(((b[1] - a[1]) * RAD) / 2)];
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(s1 * s1 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * s2 * s2)));
};
/** The point at share p of the shortest way from a to b ([lat, lon]). */
export const between = (a: Pt, b: Pt, p: number): Pt => {
  const w = kmBetween(a, b) / EARTH;
  if (w < 1e-9) return [lerp(a[0], b[0], p), lerp(a[1], b[1], p)];
  const [A, B, ka, kb] = [unit(...a), unit(...b), Math.sin((1 - p) * w) / Math.sin(w), Math.sin(p * w) / Math.sin(w)];
  const [x, y, z] = [0, 1, 2].map((i) => A[i]! * ka + B[i]! * kb) as V3;
  return [Math.atan2(z, Math.hypot(x, y)) / RAD, Math.atan2(y, x) / RAD];
};

/** The same points with longitudes that go on over the date line (179, then 181), so that no line runs round the Earth the wrong way. */
export const onward = (pts: Pt[]): Pt[] => {
  let last = 0;
  return pts.map(([lat, lon], i): Pt => {
    last = i ? lon + 360 * Math.round((last - lon) / 360) : lon;
    return [lat, last];
  });
};

/** Slow at the beginning, very slow at the end: a cubic Bezier (.42, 0, .22, 1). */
export const glide = (q: number): number => {
  if (q <= 0 || q >= 1) return clamp(q);
  const [x1, x2] = [0.42, 0.22];
  let u = q;
  for (let i = 0; i < 24; i++) {
    const x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u ** 3 - q;
    const d = 3 * (1 - u) * (1 - u) * x1 + 6 * (1 - u) * u * (x2 - x1) + 3 * u * u * (1 - x2);
    u = clamp(u - x / Math.max(d, 0.05));
  }
  return 3 * (1 - u) * u * u + u ** 3;
};
/** Share p of the flight from a to b, as van Wijk and Nuij fly over a map: out, over, in, with a speed that feels even. */
export const flight = (a: View, b: View, p: number): View => {
  if (p <= 0) return a;
  if (p >= 1) return b;
  const way = kmBetween([a.lat, a.lon], [b.lat, b.lon]);
  const [w0, w1] = [a.across, b.across];
  const turn = ((((b.turn - a.turn) % 360) + 540) % 360) - 180;
  const rest = {tilt: lerp(a.tilt, b.tilt, p), turn: a.turn + turn * p};
  if (way < 0.02 * Math.min(w0, w1)) {
    const [lat, lon] = between([a.lat, a.lon], [b.lat, b.lon], p);
    return {lat, lon, across: w0 * (w1 / w0) ** p, ...rest};
  }
  const R2 = 2; // rho squared
  const rho = Math.SQRT2;
  const b0 = (w1 * w1 - w0 * w0 + R2 * R2 * way * way) / (2 * w0 * R2 * way);
  const b1 = (w1 * w1 - w0 * w0 - R2 * R2 * way * way) / (2 * w1 * R2 * way);
  const r = (x: number) => -Math.asinh(x);
  const [r0, r1] = [r(b0), r(b1)];
  const s = (p * (r1 - r0)) / rho;
  const at = (w0 / R2) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
  const [lat, lon] = between([a.lat, a.lon], [b.lat, b.lon], clamp(at / way));
  return {lat, lon, across: Math.min(15000, (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0)), ...rest};
};
