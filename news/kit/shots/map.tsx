/**
 * The map: one flight over real satellite pictures, from space or a country down to a point, out again, over to the next
 * place. The Earth is drawn by map-globe.tsx, its camera is map-eye.tsx; here are the film's words for it and what lies
 * over the ground: borders, names, the pin with its card, the route, the counter, the scale and the credit line.
 * Everything over the ground is found anew on each frame from the same camera, in stage px: sharp at every size.
 */
import type {ReactNode} from 'react';
import type {Acts, PlannedAct, PlannedShot, ShotDef, ShotProps} from '../core/types';
import type {ShotExtras} from '../core/schema';
import {actsOf} from '../core/acts';
import {FORM, H, SUBJECT, W, WIDE, type Zone} from '../core/zones';
import {wordWidth} from '../core/captions';
import {BOTH} from '../ui/fonts';
import {anekWidth} from '../ui/text';
import {backOut, bump, clamp, easeInOut, easeOut, lerp, prog, type Pt} from '../ui/time';
import {Flash} from '../video/fx';
import {Keep} from '../video/Keep';
import {plateOf} from '../video/plates';
import {flashOf} from '../video/room';
import {FULL, Stage} from '../video/Stage';
import {
  between,
  eyeOf,
  flight,
  glide,
  heightOf,
  kmBetween,
  onward,
  project,
  trail,
  type Eye,
  type View,
} from './map-eye';
import {Globe, mercY, sheetsFor, type Sheet} from './map-globe';

// ---------------------------------------------------------------- the film's data

type Place = {at: Pt; name?: string; in?: string; also?: string; down?: number};
type Area = {is: string; name?: string; also?: string; label?: Pt};
type Route = {
  through: (string | Pt)[];
  kind?: 'sea' | 'land' | 'air';
  approximate?: boolean;
  km?: number;
  ms?: number;
  name?: string;
  names?: boolean;
};
type MapData = {places?: Record<string, Place>; areas?: Record<string, Area>; routes?: Record<string, Route>};
type Where = {to?: unknown; at?: Pt; across?: number; tilt?: number; turn?: number};
type Entry = {sheets: Sheet[]; areas: Record<string, number[][]>; base: string[]};
const mapOf = (s: PlannedShot): MapData => (s.extra.map ?? {}) as MapData;
const entryOf = (s: PlannedShot): Entry => plateOf(s.plate).map as Entry;
const small = () => Math.min(W, H);

// ---------------------------------------------------------------- lines on the ground

type Line = {points: Pt[]; km: number[]; long: number};
const lines = new Map<string, Line>();
/** A route as a smooth line of many points, with the km at each of them. */
const lineOf = (m: MapData, id: string): Line => {
  const r = m.routes![id]!;
  const through = onward(r.through.map((p): Pt => (typeof p === 'string' ? m.places![p]!.at : p)));
  const key = JSON.stringify([through, r.kind]);
  const have = lines.get(key);
  if (have) return have;
  const pts: Pt[] = [];
  const n = through.length;
  for (let i = 0; i < n - 1; i++) {
    const [a, b, c, d] = [through[Math.max(0, i - 1)]!, through[i]!, through[i + 1]!, through[Math.min(n - 1, i + 2)]!];
    const steps = Math.max(12, Math.ceil(kmBetween(b, c) / 12));
    // centripetal, so that a sharp corner never makes a loop
    const k = (p: Pt, q: Pt) => Math.max(1e-6, kmBetween(p, q)) ** 0.5;
    const [t1, t2, t3] = [k(a, b), k(b, c), k(c, d)];
    for (let j = i ? 1 : 0; j <= steps; j++) {
      const u = j / steps;
      if (n === 2) {
        pts.push(between(b, c, u));
        continue;
      }
      pts.push(
        [0, 1].map((x) => {
          const m1 = i ? c[x]! - b[x]! + t2 * ((b[x]! - a[x]!) / t1 - (c[x]! - a[x]!) / (t1 + t2)) : c[x]! - b[x]!;
          const m2 =
            i < n - 2 ? c[x]! - b[x]! + t2 * ((d[x]! - c[x]!) / t3 - (d[x]! - b[x]!) / (t2 + t3)) : c[x]! - b[x]!;
          return (
            (2 * u ** 3 - 3 * u * u + 1) * b[x]! +
            (u ** 3 - 2 * u * u + u) * m1 +
            (-2 * u ** 3 + 3 * u * u) * c[x]! +
            (u ** 3 - u * u) * m2
          );
        }) as Pt,
      );
    }
  }
  const km = [0];
  for (let i = 1; i < pts.length; i++) km.push(km[i - 1]! + kmBetween(pts[i - 1]!, pts[i]!));
  const line = {points: onward(pts), km, long: km[km.length - 1]!};
  lines.set(key, line);
  return line;
};
/** One way: as the film says, else as long as light needs in glass (200,000 km a second). */
const msOf = (r: Route, l: Line) => r.ms ?? (r.km ?? l.long) / 200;
const pointAt = (l: Line, p: number): Pt => {
  const want = clamp(p) * l.long;
  let [a, b] = [0, l.km.length - 1];
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (l.km[m]! <= want) a = m;
    else b = m;
  }
  const u = clamp((want - l.km[a]!) / Math.max(1e-9, l.km[b]! - l.km[a]!));
  return [lerp(l.points[a]![0], l.points[b]![0], u), lerp(l.points[a]![1], l.points[b]![1], u)];
};

// ---------------------------------------------------------------- the camera

const DEEP = 14500;
/** The middle and the size in km of some points. */
const roundOf = (pts: Pt[]) => {
  const [a, b] = [0, 1].map((i) => [Math.min(...pts.map((p) => p[i]!)), Math.max(...pts.map((p) => p[i]!))]) as [
    Pt,
    Pt,
  ];
  const mid: Pt = [(a[0] + a[1]) / 2, (b[0] + b[1]) / 2];
  return {mid, wide: kmBetween([mid[0], b[0]], [mid[0], b[1]]), high: kmBetween([a[0], mid[1]], [a[1], mid[1]])};
};
/** A view from what the author wrote: a place, an area, a route, [lat, lon] or "space". */
const viewOf = (s: PlannedShot, w: Where, zone: Zone, before?: View, entry = () => entryOf(s)): View => {
  const m = mapOf(s);
  const zw = (zone[2] - zone[0]) / small();
  // a whole area or route may reach higher up than the subject area: only its middle moves
  const high = zone === SUBJECT && !WIDE && !FORM ? [310, 1290] : [zone[1], zone[3]];
  const tall = (r: {mid: Pt; wide: number; high: number}): View => {
    const across = Math.min(
      15000,
      w.across ?? Math.max(r.wide / zw, (r.high * small()) / (high[1]! - high[0]!), 1.2) * 1.09,
    );
    const down = middleOf(zone)[1] - (high[0]! + high[1]!) / 2;
    return {...make([r.mid[0] - (down * across) / small() / 111.2, r.mid[1]], across), across};
  };
  const make = (at: Pt, across: number): View => ({
    lat: at[0],
    lon: at[1],
    across: Math.min(15000, w.across ?? across),
    tilt: w.tilt ?? 0,
    turn: w.turn ?? 0,
  });
  const to = w.to;
  if (Array.isArray(to)) return make(to as Pt, before?.across ?? 1000);
  if (typeof to === 'string') {
    if (m.places?.[to]) return make(m.places[to]!.at, 10);
    if (m.areas?.[to]) {
      const ring = entry().areas[to]![0]!;
      const r = roundOf(Array.from({length: ring.length / 2}, (_, i): Pt => [ring[2 * i + 1]!, ring[2 * i]!]));
      return tall(r);
    }
    if (m.routes?.[to]) {
      const r = roundOf(lineOf(m, to).points);
      return tall(r);
    }
  }
  return make(w.at ?? (before ? [before.lat, before.lon] : [15, 78]), DEEP);
};
const middleOf = (z: Zone): Pt => [(z[0] + z[2]) / 2, (z[1] + z[3]) / 2 + (z === SUBJECT && !WIDE && !FORM ? 10 : 0)];
/** Every move of the camera up to time t, one after the other. */
const viewAt = (
  t: number,
  s: PlannedShot,
  acts: Acts,
  zone: Zone,
  end: number,
  known?: Entry,
): {view: View; busy: number} => {
  const m = mapOf(s);
  const entry = known && (() => known); // the planner has no photographs loaded: it gives the entry
  const moves = acts.list.filter(
    (a) => (a.act === 'fly' || (a.act === 'route' && a.follow !== undefined)) && a.at <= t,
  );
  let view = viewOf(s, (s.extra.view ?? {}) as Where, zone, undefined, entry);
  let busy = 0;
  moves.forEach((a, i) => {
    const now = Math.min(t, moves[i + 1]?.at ?? Infinity);
    const until = a.until ?? a.at + 3;
    const from = view;
    if (a.act === 'fly') {
      const q = a.at < -100 ? 1 : prog(now, a.at, until - a.at);
      view = flight(from, viewOf(s, {...a, at: undefined} as Where, zone, from, entry), glide(q));
      if (now === t) busy = q > 0 && q < 0.97 ? 1 : 0;
    } else {
      const line = lineOf(m, String(a.route));
      const p = routeP(now, a, end);
      const head = pointAt(line, Math.min(1, p + 0.03));
      const goal: View = {
        lat: head[0],
        lon: head[1],
        across: Number(a.follow),
        tilt: Number(a.tilt ?? 0),
        turn: Number(a.turn ?? 0),
      };
      view = flight(from, goal, glide(prog(now, a.at, Math.min(1.6, 0.6 * (until - a.at)))));
      if (now === t) busy = p < 1 ? 1 : 0;
    }
  });
  // it never stands quite still: a slow breath towards the ground
  const drift = Math.max(0, t);
  return {
    view: {
      ...view,
      across: view.across * (1 - 0.006 * Math.min(drift, 10)),
      turn: view.turn + 0.22 * Math.min(drift, 10),
    },
    busy,
  };
};
const routeP = (t: number, a: PlannedAct, end: number) =>
  a.at < -100
    ? 1
    : easeInOut(prog(t, a.at, (a.until ?? end - 0.3) - a.at)) * 0.55 +
      prog(t, a.at, (a.until ?? end - 0.3) - a.at) * 0.45;

/** When the light of a route is at share p of it. */
const timeOf = (a: PlannedAct, p: number, end: number) => {
  let [lo, hi] = [a.at, a.until ?? end - 0.3];
  if (a.at < -100 || p <= 0) return a.at;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (routeP(mid, a, end) < p - 0.004) lo = mid;
    else hi = mid;
  }
  return hi;
};

// ---------------------------------------------------------------- what lies on the ground

const path = (e: Eye, flat: number[], step = 1): string => {
  let d = '';
  let pen = false;
  for (let i = 0; i < flat.length; i += 2 * step) {
    const q = project(e, flat[i + 1]!, flat[i]!);
    if (q.front <= 0) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    pen = true;
  }
  return d ? `${d}Z` : '';
};
const boxOn = (e: Eye, flat: number[]) => {
  const p = Array.from({length: Math.min(40, flat.length / 2)}, (_, i, all = Math.min(40, flat.length / 2)) => {
    const k = 2 * Math.floor((i * flat.length) / 2 / all);
    return project(e, flat[k + 1]!, flat[k]!);
  });
  return Math.max(
    Math.max(...p.map((q) => q.x)) - Math.min(...p.map((q) => q.x)),
    Math.max(...p.map((q) => q.y)) - Math.min(...p.map((q) => q.y)),
  );
};
const KIND = {sea: ['#38E1FF', '#E9FCFF'], land: ['#FFC24A', '#FFF6E0'], air: ['#FFFFFF', '#FFFFFF']} as const;
const ROW = {fontFamily: BOTH, whiteSpace: 'pre' as const, letterSpacing: 0};
const TELUGU = /[\u0c00-\u0c7f]/;
/** Width of a name; Telugu words are measured with their own rules, joined signs and all. */
const wide = (text: string, size: number) =>
  TELUGU.test(text)
    ? text.split(' ').reduce((n, w) => n + wordWidth(w, size), anekWidth(' ', size, 800) * (text.split(' ').length - 1))
    : anekWidth(text, size, 800);
const dayText = (d: string) =>
  `${Number(d.slice(8))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const digits = (v: number) =>
  Math.round(v)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');

type Label = {
  also?: {text: string; on: number};
  key: string;
  x: number;
  y: number;
  text: string;
  size: number;
  on: number;
  spaced?: boolean;
  dot?: boolean;
  left?: boolean;
  rank: number;
};
/** The second name of an area, in shares of the first one's size. */
const ALSO = 0.72;
/** Names give way to each other: the one that matters less grows faint before they touch. */
const settle = (all: Label[], taken: Zone[]): Label[] => {
  const boxes = [...taken];
  return all
    .sort((a, b) => a.rank - b.rank)
    .flatMap((l) => {
      const w = Math.max(wide(l.text, l.size) * (l.spaced ? 1.24 : 1), l.also ? wide(l.also.text, l.size * ALSO) : 0);
      const left = !!l.dot && l.x + 30 + w > W - (WIDE ? 40 : 90);
      const b: Zone = l.dot
        ? left
          ? [l.x - 40 - w, l.y - l.size * 0.7, l.x + 16, l.y + l.size * 0.7]
          : [l.x - 16, l.y - l.size * 0.7, l.x + 30 + w, l.y + l.size * 0.7]
        : [l.x - w / 2, l.y - l.size * 0.6, l.x + w / 2, l.y + l.size * (l.also ? 1.55 : 0.6)];
      let on = l.on * clamp(Math.min(b[0] - 14, W - 14 - b[2], b[1] - 60, H * 0.83 - b[3]) / 34);
      for (const o of boxes) {
        const gap = Math.max(b[0] - o[2], o[0] - b[2], b[1] - o[3], o[1] - b[3]);
        on *= clamp(gap / 26);
      }
      if (on > 0.4) boxes.push(b);
      return on > 0.01 ? [{...l, on, left}] : [];
    });
};

const Shot = ({t, shot, acts, zone, cut, end}: ShotProps) => {
  const m = mapOf(shot);
  const entry = entryOf(shot);
  const {view, busy} = viewAt(t, shot, acts, zone, end);
  const e = eyeOf(view, middleOf(zone), small());
  const flash = flashOf(t, acts);
  // another day of the same place: "before" and "now"
  const dates: Record<string, number> = {};
  for (const a of acts.list.filter((x) => x.act === 'day' && t >= x.at)) {
    const p = a.at < -100 ? 1 : easeInOut(prog(t, a.at, 0.6));
    for (const k of Object.keys(dates)) dates[k]! *= 1 - p;
    if (a.show !== 'now') dates[String(a.show)] = p;
  }
  const night = shot.extra.mood === 'night' ? 1 : 0;

  // areas that are lit: the last one keeps the light, the ones before it keep a thin border
  const lit = acts.list
    .filter((a) => a.act === 'light' && t >= a.at)
    .map((a) => ({
      a,
      id: String(a.area),
      rings: entry.areas[String(a.area)] ?? [],
      p: a.at < -100 ? 1 : prog(t, a.at, 0.8),
    }));
  const areas = lit.map((x, i) => {
    const next = lit[i + 1];
    const gone = next ? next.p : 0;
    const size = boxOn(e, x.rings[0]!);
    const near = clamp((Math.log(size / small()) - Math.log(1.7)) / Math.log(2.4)); // we are inside it: border and light leave the picture
    const far = clamp((size - 40) / 90);
    const leave = 1 - prog(t, x.a.until ?? Infinity, 0.5);
    return {
      ...x,
      size,
      light: easeInOut(x.p) * (1 - easeInOut(gone)) * (1 - near) * far * leave,
      line: x.p * (1 - 0.6 * gone) * (1 - clamp(near * 1.4 - 0.2)) * far * leave,
      step: size < 500 ? 3 : size < 1100 ? 2 : 1,
    };
  });

  // routes
  const routes = acts.list
    .filter((a) => a.act === 'route' && t >= a.at)
    .map((a) => ({a, r: m.routes![String(a.route)]!, line: lineOf(m, String(a.route)), p: routeP(t, a, end)}));
  const labels: Label[] = [];
  const second = (id: string) => {
    const a = acts.list.find((x) => x.act === 'also' && x.area === id && t >= x.at);
    const text = m.areas?.[id]?.also;
    return a && text ? {also: {text, on: easeOut(prog(t, a.at, 0.3))}} : {};
  };
  for (const x of areas) {
    const {name, label} = m.areas?.[x.id] ?? {is: ''};
    if (!name) continue;
    const c =
      label ??
      roundOf(
        Array.from({length: x.rings[0]!.length / 2}, (_, i): Pt => [x.rings[0]![2 * i + 1]!, x.rings[0]![2 * i]!]),
      ).mid;
    const q = project(e, ...c);
    // never wider than three quarters of its land, never smaller than 40 px
    const fits = ((0.75 * x.size) / (wide(name, 100) * 1.24)) * 100;
    labels.push({
      key: x.id,
      x: q.x,
      y: q.y,
      text: name,
      size: clamp(Math.min(x.size * 0.085, fits), 40, 92),
      on: q.front > 0 ? clamp(x.light * 2 - 0.5) * clamp((x.size - 330) / 120) : 0,
      spaced: !/[\u0c00-\u0c7f]/.test(name),
      rank: 2,
      ...second(x.id),
    });
  }
  for (const a of acts.list.filter((x) => x.act === 'name' && t >= x.at)) {
    const p = m.places![String(a.place)]!;
    const q = project(e, ...p.at);
    labels.push({
      key: String(a.place),
      x: q.x,
      y: q.y,
      text: p.name ?? String(a.place),
      size: 52,
      on: q.front > 0 ? easeOut(prog(t, a.at, 0.3)) : 0,
      dot: true,
      rank: 1,
    });
  }

  // the stops of a route show their names as the light passes them
  for (const {a, r, line} of routes)
    if (r.names !== false)
      for (const id of r.through) {
        if (
          typeof id !== 'string' ||
          labels.some((l) => l.key === id) ||
          acts.list.some((x) => x.act === 'pin' && x.place === id && t >= x.at)
        )
          continue;
        const place = m.places![id]!;
        const near = line.points.reduce(
          (b, q, i) => {
            const d = kmBetween(q, place.at);
            return d < b.d ? {d, i} : b;
          },
          {d: Infinity, i: 0},
        );
        const q = project(e, ...place.at);
        const there = timeOf(a, Math.min(0.82, line.km[near.i]! / line.long), end); // the goal a little before the light is there
        labels.push({
          key: id,
          x: q.x,
          y: q.y,
          text: place.name ?? id,
          size: 50,
          on: q.front > 0 ? easeOut(prog(t, there, 0.3)) * clamp((Math.log(9000) - Math.log(view.across)) / 0.5) : 0,
          dot: true,
          rank: 1.5,
        });
      }

  // the pin and its card
  const pins = acts.list
    .filter((a) => a.act === 'pin' && t >= a.at - 0.1)
    .map((a) => {
      const place = m.places![String(a.place)]!;
      const q = project(e, ...place.at);
      const p = a.at < -100 ? 10 : t - a.at;
      // far away the card goes, a point stays
      // far out of the picture: nothing of it is drawn, its card does not stay behind at the edge
      const inside = clamp((220 - Math.max(-q.x, q.x - W, -q.y, q.y - H)) / 120);
      const near =
        clamp((Math.log(1400) - Math.log(view.across)) / Math.log(3)) *
        (1 - prog(t, a.until ?? Infinity, 0.25)) *
        inside;
      return {a, place, q, p, near, inside};
    });
  // what check measures: the first pin that is in the picture (the camera may have left another one behind)
  const kept =
    pins.find(({q, near}) => near > 0.9 && q.front > 0 && q.x > 0 && q.x < W && q.y > 0 && q.y < H) ?? pins[0];
  const cards: Zone[] = [];
  const drawnPins = pins.map(({a, place, q, p, near, inside}, i) => {
    if (q.front <= 0 || inside <= 0) return null;
    const name = String(a.text ?? place.name ?? a.place);
    const sub = place.in;
    const size = Math.min(66, 66 * (760 / Math.max(760, wide(name, 66))));
    const w = Math.max(wide(name, size), sub ? wide(sub, 38) : 0, place.also ? wide(place.also, 42) : 0) + 76;
    const h = size * 1.12 + (sub ? 50 : 0) + (place.also ? 54 : 0) + 44;
    const x = clamp(q.x - w / 2, 40, Math.max(40, W - 40 - w));
    const y = q.y - 172 - h;
    const come = easeOut(prog(p, 0.12, 0.3)) * near;
    if (come > 0.05) cards.push([x, y, x + w, q.y + 30]);
    const land = clamp(p / 0.12);
    const ring = (t0: number) => {
      const r = prog(p, t0, 0.9);
      return r > 0 && r < 1 ? (
        <circle
          cx={q.x}
          cy={q.y}
          r={18 + 130 * easeOut(r)}
          fill="none"
          stroke="#FF4B3E"
          strokeWidth={7 * (1 - r) + 1}
          opacity={(1 - r) * 0.9 * near}
        />
      ) : null;
    };
    // while the camera stands, the ring breathes
    const breath = p > 1.4 ? ((p - 1.4) % 1.6) / 1.6 : 0;
    return (
      <div key={i} style={FULL}>
        <svg width={W} height={H} style={{...FULL, overflow: 'visible'}}>
          {ring(0.1)}
          {ring(0.3)}
          {breath > 0 && (
            <circle
              cx={q.x}
              cy={q.y}
              r={20 + 60 * easeOut(breath)}
              fill="none"
              stroke="#FF4B3E"
              strokeWidth={5}
              opacity={(1 - breath) * 0.7 * near}
            />
          )}
          <ellipse cx={q.x + 10} cy={q.y + 8} rx={24} ry={12} fill="#000" opacity={0.4 * land} />
          <circle cx={q.x} cy={q.y} r={lerp(70, 21, easeOut(land)) * lerp(0.6, 1, near)} fill="#fff" opacity={land} />
          <circle
            cx={q.x}
            cy={q.y}
            r={lerp(48, 13.5, easeOut(land)) * lerp(0.6, 1, near)}
            fill="#F03A2E"
            opacity={land}
          />
          {come > 0 && (
            <line
              x1={q.x}
              y1={q.y - 24}
              x2={q.x}
              y2={q.y - 24 - 150 * easeOut(prog(p, 0.08, 0.24))}
              stroke="#fff"
              strokeWidth={5}
              opacity={come}
            />
          )}
        </svg>
        {come > 0 && (
          <div
            data-tag={name}
            style={{
              position: 'absolute',
              left: x,
              top: y + (1 - come) * 26,
              width: TELUGU.test(name + (sub ?? '') + (place.also ?? '')) ? 'max-content' : w,
              minWidth: w,
              height: h,
              boxSizing: 'border-box',
              padding: '20px 38px 0',
              borderRadius: 18,
              background: 'rgba(10,14,24,.90)',
              boxShadow: '0 18px 50px rgba(0,0,0,.5)',
              borderLeft: '10px solid #F03A2E',
              opacity: come,
              transformOrigin: `${q.x - x}px ${h}px`,
              transform: `scale(${lerp(0.9, 1, backOut(prog(p, 0.12, 0.3), 1.1))})`,
              ...ROW,
            }}
          >
            <div style={{fontSize: size, fontWeight: 800, lineHeight: 1.12, color: '#fff'}}>{name}</div>
            {place.also && (
              <div style={{fontSize: 42, fontWeight: 600, lineHeight: 1.28, color: '#fff'}}>{place.also}</div>
            )}
            {sub && <div style={{fontSize: 38, fontWeight: 600, lineHeight: 1.32, color: '#FFD9A0'}}>{sub}</div>}
          </div>
        )}
      </div>
    );
  });

  const heads = routes.map(({a, r, line, p}, i) => {
    const [c, core] = KIND[r.kind ?? 'sea'];
    const s = clamp(1.25 - 0.12 * Math.log10(view.across), 0.75, 1.1);
    const at = pointAt(line, p);
    const head = project(e, ...at);
    const d = trail(e, [...line.points.filter((_, k) => line.km[k]! <= p * line.long), at]);
    const whole = trail(e, line.points);
    const come = prog(t, a.at, 0.3);
    // small lights run along what is there already
    const run = Array.from({length: 6}, (_, n) => (((t - Math.max(a.at, -1)) * 0.16 + n / 6) % 1) * p);
    return {
      head,
      node: (
        <g key={i} opacity={come}>
          <path
            d={whole}
            fill="none"
            stroke="#fff"
            strokeOpacity={0.26}
            strokeWidth={3 * s}
            strokeDasharray="2 13"
            strokeLinecap="round"
          />
          <path
            d={d}
            fill="none"
            stroke="#02131F"
            strokeOpacity={0.35}
            strokeWidth={26 * s}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d={d}
            fill="none"
            stroke={c}
            strokeOpacity={0.2}
            strokeWidth={30 * s}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d={d}
            fill="none"
            stroke={c}
            strokeOpacity={0.45}
            strokeWidth={16 * s}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path d={d} fill="none" stroke={core} strokeWidth={6.5 * s} strokeLinejoin="round" strokeLinecap="round" />
          {p > 0.05 &&
            run.map((v, n) => {
              const q = project(e, ...pointAt(line, v));
              return (
                q.front > 0 && (
                  <circle
                    key={n}
                    cx={q.x}
                    cy={q.y}
                    r={6.5 * s}
                    fill="#fff"
                    opacity={0.95 * clamp(v / 0.04) * clamp((p - v) / 0.05)}
                  />
                )
              );
            })}
          {head.front > 0 && (
            <>
              <circle cx={head.x} cy={head.y} r={78 * s} fill={`url(#map-head-${i})`} />
              <circle cx={head.x} cy={head.y} r={13 * s} fill="#fff" />
            </>
          )}
        </g>
      ),
      def: (
        <radialGradient key={i} id={`map-head-${i}`}>
          <stop offset="0" stopColor={c} stopOpacity="0.95" />
          <stop offset="0.3" stopColor={c} stopOpacity="0.42" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </radialGradient>
      ),
    };
  });
  // a ring on the ground round a place, drawn by hand: never smaller than a thumb
  const radius = (a: PlannedAct) => Math.max((Number(a.km ?? 0) / 2) * (small() / view.across), a.km ? 40 : 95);
  const rings = acts.list
    .filter((a) => a.act === 'ring' && t >= a.at)
    .map((a, i) => {
      const [lat, lon] = m.places![String(a.place)]!.at;
      const q = project(e, lat, lon);
      const r = radius(a);
      const out = Math.max(-q.x, q.x - W, -q.y, q.y - H) - r;
      const on = (1 - prog(t, a.until ?? Infinity, 0.25)) * clamp(1 - out / 60);
      if (q.front <= 0 || on <= 0) return null;
      const p = a.at < -100 ? 1 : easeInOut(prog(t, a.at, 0.55));
      // as flat as the ground lies under the camera
      const [n, o] = [
        project(e, lat + (0.1 * view.across) / 111.2, lon),
        project(e, lat, lon + (0.1 * view.across) / 111.2 / Math.cos((lat * Math.PI) / 180)),
      ];
      const flat = clamp(Math.hypot(n.x - q.x, n.y - q.y) / Math.max(1, Math.hypot(o.x - q.x, o.y - q.y)), 0.35, 1);
      const line = {
        cx: q.x,
        cy: q.y,
        rx: r * flat,
        ry: r,
        fill: 'none',
        pathLength: 1000,
        strokeDasharray: `${1000 * p} 1000`,
        strokeLinecap: 'round' as const,
        transform: `rotate(-90 ${q.x} ${q.y})`,
      };
      return (
        <g key={i} opacity={on}>
          <ellipse {...line} stroke="#02131F" strokeOpacity={0.45} strokeWidth={17} />
          <ellipse {...line} stroke="#FFD23E" strokeWidth={9} />
        </g>
      );
    });
  const shown = settle(labels, cards);
  const top = Math.max(150, zone[1] - (zone === SUBJECT ? 330 : 0));

  // the counter: km or ms along the route, or the height of the camera on its way down
  const last = [...acts.list]
    .reverse()
    .find((a) => (a.act === 'route' || a.act === 'fly') && a.count !== undefined && t >= a.at);
  let counter: ReactNode = null;
  if (last) {
    const kind = String(last.count);
    const r = last.act === 'route' ? routes.find((x) => x.a === last) : undefined;
    const value =
      kind === 'height'
        ? heightOf(e)
        : (r?.p ?? 1) * (kind === 'ms' ? (r ? msOf(r.r, r.line) : 0) : (r?.r.km ?? r?.line.long ?? 0));
    const text =
      kind === 'ms'
        ? `${value < 10 ? value.toFixed(1) : digits(value)}`
        : value < 10 && kind === 'height'
          ? value.toFixed(1)
          : digits(kind === 'height' ? (value > 1000 ? Math.round(value / 10) * 10 : value) : value);
    const on = easeOut(prog(t, last.at, 0.3));
    counter = (
      <div
        data-tag={`${text} ${kind === 'ms' ? 'ms' : 'km'}`}
        style={{
          position: 'absolute',
          left: WIDE ? (zone[0] < 200 ? 60 : zone[0]) : W / 2,
          top: WIDE ? 60 : top,
          transform: `translate(${WIDE ? 0 : -50}%, ${(1 - on) * -20}px)`,
          opacity: on,
          padding: '14px 40px 8px',
          borderRadius: 22,
          background: 'rgba(10,14,24,.82)',
          boxShadow: '0 14px 44px rgba(0,0,0,.45)',
          color: '#fff',
          textAlign: 'center',
          ...ROW,
        }}
      >
        <span style={{fontSize: 104, fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums'}}>{text}</span>
        <span style={{fontSize: 50, fontWeight: 700, color: '#9FE9FF', marginLeft: 16}}>
          {kind === 'ms' ? 'ms' : 'km'}
        </span>
        <div style={{fontSize: 32, fontWeight: 600, lineHeight: 1.3, color: '#C9D4E6'}}>
          {String(
            last.label ??
              (kind === 'height'
                ? 'above the ground'
                : r?.r.approximate
                  ? 'approximate route'
                  : (r?.r.name ?? 'on the way')),
          )}
        </div>
      </div>
    );
  }

  // one line of the film's own words: at the top, under the counter when one runs, or on the ground at a place
  const words = acts.list
    .filter((a) => a.act === 'words' && t >= a.at)
    .map((a, i, all) => {
      const next = a.place === undefined ? all.slice(i + 1).find((x) => x.place === undefined) : undefined; // the next line takes the place of the one before
      const on =
        easeOut(prog(t, a.at, 0.25)) *
        (1 - prog(t, Math.min(a.until ?? Infinity, (next?.at ?? Infinity) - 0.12), 0.12));
      const text = String(a.text);
      const size = Math.min(56, 56 * (860 / Math.max(860, wide(text, 56))));
      const w = wide(text, size) + 60;
      let [x, y] = [W / 2, top + 44 + (counter ? 196 : 0)];
      if (a.place !== undefined) {
        const q = project(e, ...m.places![String(a.place)]!.at);
        if (q.front <= 0 || q.x < -60 || q.x > W + 60 || q.y < 60 || q.y > H) return null;
        [x, y] = [clamp(q.x, Math.min(W / 2, w / 2 + 40), Math.max(W / 2, W - 40 - w / 2)), q.y];
        const round = acts.list.find((b) => b.act === 'ring' && b.place === a.place); // under its ring, so that what is ringed is seen
        if (round) y += radius(round) + 52;
      }
      return (
        on > 0 && (
          <div
            key={`w${i}`}
            data-tag={text}
            style={{
              position: 'absolute',
              left: x,
              top: y,
              transform: `translate(-50%, -50%) scale(${lerp(0.94, 1, on)})`,
              opacity: on,
              padding: '9px 30px 5px',
              borderRadius: 16,
              background: 'rgba(10,14,24,.84)',
              boxShadow: '0 10px 34px rgba(0,0,0,.45)',
              color: '#fff',
              fontSize: size,
              fontWeight: 800,
              lineHeight: 1.18,
              ...ROW,
            }}
          >
            {text}
          </div>
        )
      );
    });

  // the scale: a round number of km, once the camera is low and calm
  const lowest = view.across < 1500 && shot.extra.scale !== false;
  const flyEnd = Math.max(
    ...acts.list.filter((a) => a.act === 'fly' && a.at <= t).map((a) => (a.at < -100 ? -9 : (a.until ?? a.at + 3))),
    -9,
  );
  const calm = lowest && !routes.length ? prog(t, flyEnd - 0.3, 0.4) : 0;
  const per = small() / view.across;
  const round = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].filter((v) => v * per <= 260).pop() ?? 0.1;
  const foot = WIDE || (zone === SUBJECT && !FORM) ? (WIDE ? 976 : 1312) : zone[3] - 6;
  // who made the pictures that are to be seen now (the full lines are for the posting text: map-credits.txt)
  const used = view.across < 1100 ? sheetsFor(entry.sheets, e, dates).map((x) => x.sheet) : [];
  const day = used.find((x) => x.date);
  const src = [
    ...(day && view.across < 40 ? [] : ['NASA']),
    ...(used.some((x) => x.src === 's2') && !(day && view.across < 40) ? ['EOxCloudless 2016 by EOX, CC BY 4.0'] : []),
    ...(day ? [`Copernicus Sentinel-2, ${dayText(day.date!)}`] : []),
    ...(used.some((x) => x.src === 'usgs') ? ['USGS'] : []),
  ];
  // the same place on another day says which day: month and year, changing over with the picture
  const other = [...acts.list].reverse().find((a) => a.act === 'day' && t >= a.at);
  const shownDay = other && used.find((x) => x.date && (other.show === 'now' ? !x.name : x.name === other.show))?.date;
  const dated =
    other && shownDay
      ? {text: `${dayText(shownDay).slice(-8)}`, on: other.at < -100 ? 1 : easeInOut(prog(t, other.at + 0.2, 0.3))}
      : null;

  return (
    <Stage>
      <div data-photo={shot.plate} style={FULL} />
      <Globe eye={e} sheets={entry.sheets} night={night} names={dates} />
      <svg width={W} height={H} style={{...FULL, overflow: 'hidden'}}>
        <defs>{heads.map((h) => h.def)}</defs>
        {areas.map((x) => {
          if (x.light <= 0.004 && x.line <= 0.01) return null;
          const d = x.rings.map((r) => path(e, r, x.step)).join('');
          const run = x.p < 1 ? {pathLength: 1000, strokeDasharray: `${1000 * easeInOut(x.p)} 1000`} : {};
          return (
            <g key={x.id}>
              <path
                d={`M-9 -9H${W + 9}V${H + 9}H-9Z${d}`}
                fillRule="evenodd"
                fill="#030815"
                fillOpacity={0.5 * x.light}
              />
              <path d={d} fill="#FFDf9A" fillOpacity={0.09 * x.light + 0.2 * bump(t, x.a.at, 0.7)} />
              {!!x.a.states && (
                <path
                  d={(entry.areas['india/states'] ?? []).map((r) => path(e, r)).join('')}
                  fill="none"
                  stroke="#FFF7E4"
                  strokeOpacity={0.5 * x.light}
                  strokeWidth={1.8}
                  strokeLinejoin="round"
                />
              )}
              <path
                d={d}
                fill="none"
                stroke="#FFB23E"
                strokeOpacity={0.2 * x.line}
                strokeWidth={20}
                strokeLinejoin="round"
                {...run}
              />
              <path
                d={d}
                fill="none"
                stroke="#FFC766"
                strokeOpacity={0.45 * x.line}
                strokeWidth={10}
                strokeLinejoin="round"
                {...run}
              />
              <path
                d={d}
                fill="none"
                stroke="#FFF7E4"
                strokeOpacity={x.line}
                strokeWidth={4}
                strokeLinejoin="round"
                {...run}
              />
            </g>
          );
        })}
        {heads.map((h) => h.node)}
        {rings}
      </svg>
      {shown.map((l) => (
        <div
          key={l.key}
          style={{
            position: 'absolute',
            left: l.x,
            top: l.y,
            opacity: l.on,
            color: '#fff',
            fontSize: l.size,
            fontWeight: 800,
            lineHeight: 1,
            ...ROW,
            letterSpacing: l.spaced ? l.size * 0.14 : 0,
            padding: l.dot ? '0 30px' : 0,
            textShadow: '0 2px 6px rgba(0,0,0,.85), 0 0 26px rgba(0,0,0,.75)',
            transform: l.dot ? `translate(${l.left ? -100 : 0}%, -50%)` : 'translate(-50%, -50%)',
          }}
        >
          {l.dot && (
            <span
              style={{
                position: 'absolute',
                [l.left ? 'right' : 'left']: -13,
                top: l.size / 2 - 13,
                width: 26,
                height: 26,
                borderRadius: 26,
                background: '#F03A2E',
                border: '5px solid #fff',
                boxSizing: 'border-box',
                boxShadow: '0 2px 10px rgba(0,0,0,.6)',
              }}
            />
          )}
          {l.text}
          {l.also && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: l.size * 1.12,
                transform: `translate(-50%, ${(1 - l.also.on) * 14}px)`,
                opacity: l.also.on,
                fontSize: l.size * ALSO,
                fontWeight: 700,
                letterSpacing: 0,
                color: '#FFE7B0',
              }}
            >
              {l.also.text}
            </div>
          )}
        </div>
      ))}
      {drawnPins}
      {counter}
      {words}
      {calm > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 64,
            top: foot - 76,
            opacity: calm * 0.95,
            color: '#fff',
            fontSize: 36,
            fontWeight: 700,
            lineHeight: 1,
            textShadow: '0 2px 8px rgba(0,0,0,.9)',
            ...ROW,
          }}
        >
          {round < 1 ? `${round * 1000} m` : `${round} km`}
          <div
            style={{
              marginTop: 6,
              width: round * per,
              height: 14,
              border: '4px solid #fff',
              borderTop: 0,
              boxSizing: 'border-box',
              filter: 'drop-shadow(0 2px 4px rgba(0,0,0,.8))',
            }}
          />
        </div>
      )}
      {dated && (
        <div
          data-tag={dated.text}
          style={{
            position: 'absolute',
            left: 60,
            top: foot - 176,
            opacity: dated.on,
            padding: '10px 26px 4px',
            borderRadius: 14,
            background: 'rgba(255,255,255,.94)',
            color: '#111726',
            fontSize: 50,
            fontWeight: 800,
            lineHeight: 1.1,
            boxShadow: '0 10px 30px rgba(0,0,0,.45)',
            ...ROW,
          }}
        >
          {dated.text}
        </div>
      )}
      <div
        style={{
          position: 'absolute',
          left: WIDE ? undefined : 64,
          right: WIDE ? 48 : undefined,
          top: WIDE ? 1040 : zone === SUBJECT ? 118 : 118,
          ...ROW,
          maxWidth: WIDE ? 1200 : 860,
          fontSize: 25,
          fontWeight: 600,
          lineHeight: 1.28,
          padding: '5px 14px 4px',
          marginLeft: -14,
          borderRadius: 10,
          background: 'rgba(6,10,22,.52)',
          color: 'rgba(255,255,255,.93)',
          whiteSpace: 'normal',
        }}
      >{`Images: ${src.join(' · ')}`}</div>
      {busy === 0 &&
        t > cut + 0.5 &&
        kept &&
        kept.near > 0.9 &&
        kept.q.front > 0 &&
        (([x, y]: Pt) => (
          <Keep
            id={String(kept.a.place)}
            quad={[
              [x - 125, y - 125],
              [x + 125, y - 125],
              [x + 125, y + 125],
              [x - 125, y + 125],
            ]}
          />
        ))([kept.q.x, kept.q.y])}
      <Flash alpha={flash.alpha + (shot.enter === 'flash' ? 0.8 * bump(t + 0.1, 0, 0.2) : 0)} color={flash.color} />
    </Stage>
  );
};

const LONG = 210;
export const map: ShotDef & ShotExtras = {
  use: 'map',
  does: 'a flight over real satellite pictures: space, country, state, city, the exact point; out again, along a route',
  fields: {
    view: 'where it begins: {"to": place, area or route, "across": km across the screen, "tilt", "turn"}; {"at": [lat, lon], "across": 14500}: space',
    mood: '"night": the lights of the cities (from far)',
    scale: 'false: no scale bar',
    map: 'comes by itself from the film\'s "map"',
  },
  acts: {
    fly: {
      does: 'one smooth flight',
      sound: 'whoosh_long@-22',
      args: {
        'to!': 'a place, an area, a route or [lat, lon]',
        across: 'km across the screen at its end',
        tilt: 'degrees the camera leans back there, 0 to 55',
        turn: 'degrees',
        count: '"height": the camera\'s height runs along',
        label: 'the small line under the counter',
      },
      frames: 60,
      moves: true,
    } as never,
    light: {
      does: 'an area lights up, its border is drawn, the rest grows darker',
      sound: 'glint@-24',
      args: {'area!': 'its name in "map"', states: 'true: with the borders of its states (India)'},
      frames: 20,
    },
    pin: {
      does: 'a pin lands on the point, its card opens',
      sound: 'thud_small@-18 + ting@-27',
      args: {'place!': 'its name in "map"', text: 'other words on the card'},
      frames: 20,
    },
    name: {does: 'a small point with a name', sound: 'pop@-26', args: {'place!': 'its name in "map"'}, frames: 8},
    words: {
      does: 'one line of your own words, a question or a time: at the top, or on the ground at a place',
      sound: 'pop@-28',
      args: {'text!': '"possible route", "0.1 s"', place: 'its name in "map": the words lie there'},
      frames: 10,
    },
    also: {
      does: 'the second name of an area comes under its name',
      sound: 'pop@-28',
      args: {'area!': 'its name in "map", with "also": "(Kerala)"'},
      frames: 8,
    },
    ring: {
      does: 'a ring is drawn round a place',
      sound: 'paper_tap@-26',
      args: {'place!': 'its name in "map"', km: 'how wide the ring is on the ground; without it as wide as a thumb'},
      frames: 17,
    },
    day: {
      does: 'the same place on another day: the picture changes over, its date stands on it',
      sound: 'glass_chime@-27',
      args: {'show!': 'a name in the place\'s "days", or "now"'},
      frames: 24,
    },
    route: {
      does: 'a line of light grows along the ground',
      sound: 'data_whirr@-28',
      args: {
        'route!': 'its name in "map"',
        count: '"km" or "ms"',
        follow: 'the camera goes with it: km across the screen',
        tilt: 'degrees',
        turn: 'degrees',
        label: 'the small line under the counter',
      },
      frames: 40,
      moves: true,
    } as never,
  },
  longest: () => LONG,
  actions: 8,
  framing: (shot, _crop, zone) => ({s: 1, focus: middleOf(zone), at: middleOf(zone)}),
  parts: () => [],
  check: (shot, plate) => {
    const m = mapOf(shot);
    const entry = plate.map as Entry | undefined;
    const out: string[] = [];
    if (!entry) return ['this photograph is no map; leave "plate" away: a map shot has the pictures of its own film'];
    const again = 'run maps/fetch.py for this film again';
    const has = (kind: 'places' | 'areas' | 'routes', id: unknown) => typeof id === 'string' && !!m[kind]?.[id];
    const list = (o?: object) => Object.keys(o ?? {}).join(', ') || 'none';
    if (shot.enter === 'whip') out.push('a map is not whipped in: "cut" or "flash"');
    if (shot.extra.mood !== undefined && !['day', 'night'].includes(String(shot.extra.mood)))
      out.push('"mood" is "day" or "night"');
    for (const [id, r] of Object.entries(m.routes ?? {}))
      for (const q of r.through ?? [])
        if (typeof q === 'string' ? !m.places?.[q] : !(Array.isArray(q) && q.length === 2))
          out.push(`route "${id}": ${JSON.stringify(q)} is neither a place (${list(m.places)}) nor [lat, lon]`);
    if (out.length) return out;
    const goal = (w: Where, what: string) => {
      const {to} = w;
      const at: Pt | undefined = Array.isArray(to) ? (to as Pt) : typeof to === 'string' ? m.places?.[to]?.at : w.at;
      if (typeof to === 'string' && !has('places', to) && !has('areas', to) && !has('routes', to))
        return void out.push(
          `${what}: there is no "${to}" in the film's "map" (places: ${list(m.places)}; areas: ${list(m.areas)}; routes: ${list(m.routes)})`,
        );
      if (at && !(Math.abs(at[0]) <= 84 && Math.abs(at[1]) <= 180))
        out.push(`${what}: ${JSON.stringify(at)} is no [latitude, longitude]`);
      if (w.across !== undefined && !(w.across >= 0.3 && w.across <= 15000))
        out.push(`${what}: "across" is the km across the screen, 0.3 to 15000`);
      if (w.tilt !== undefined && !(w.tilt >= 0 && w.tilt <= 55)) out.push(`${what}: "tilt" is 0 to 55 degrees`);
      if (typeof to === 'string' && has('areas', to) && !entry.areas[to])
        out.push(`${what}: the border of "${to}" is not there; ${again}`);
      // sharp enough? the finest picture that lies round this point
      if (!at || out.length) return;
      const across = w.across ?? (typeof to === 'string' ? 10 : 1000);
      const [x, y, world] = [(at[1] + 180) / 360, mercY(at[0]), 40075 * Math.cos((at[0] * Math.PI) / 180)];
      const own = Math.min(
        ...entry.sheets
          .filter((q) => x > q.box[0] && x < q.box[2] && y > q.box[1] && y < q.box[3])
          .map(
            (q) => ((world * (q.box[2] - q.box[0])) / q.px[0]) * (q.src === 'day' && q.z > 14 ? 2 ** (q.z - 14) : 1),
          ),
        9,
      );
      const least = own * 260;
      if (across < least)
        out.push(
          `${what}: ${across} km across is nearer than its pictures are sharp (${least < 10 ? least.toFixed(1) : Math.round(least)} km at least). Has this place been fetched for this height? ${again}; in the United States "usgs": true shows single buildings`,
        );
    };
    if (shot.extra.view !== undefined) goal(shot.extra.view as Where, '"view"');
    for (const a of shot.acts) {
      if (a.act === 'fly') {
        goal({...a, at: undefined} as Where, `"fly" to ${JSON.stringify(a.to)}`);
        if (a.at > -100 && a.until === undefined)
          out.push(`"fly" to ${JSON.stringify(a.to)} needs "until": the cue at which the camera stands`);
        else if (a.at > -100 && a.until! - a.at < 0.6)
          out.push(
            `"fly" to ${JSON.stringify(a.to)} has ${((a.until! - a.at) * 30).toFixed(0)} frames; 18 at least, 60 to 150 are calm`,
          );
      }
      if (
        (a.act === 'pin' || a.act === 'name' || a.act === 'ring' || (a.act === 'words' && a.place !== undefined)) &&
        !has('places', a.place)
      )
        out.push(`"${a.act}": no place "${String(a.place)}" (there are: ${list(m.places)})`);
      if (a.act === 'words' && wide(String(a.text), 34) > 860)
        out.push(`"words": "${String(a.text)}" is too long for one line; about 45 letters`);
      if (a.act === 'ring' && a.km !== undefined && !(Number(a.km) > 0))
        out.push('"ring": "km" is how wide the ring is on the ground');
      if (a.act === 'also' && !has('areas', a.area))
        out.push(`"also": no area "${String(a.area)}" (there are: ${list(m.areas)})`);
      else if (a.act === 'also' && !m.areas![String(a.area)]!.also)
        out.push(`"also": the area "${String(a.area)}" has no second name; in "map": "also": "(Kerala)"`);
      else if (a.act === 'also' && !shot.acts.some((x) => x.act === 'light' && x.area === a.area))
        out.push(
          `"also": the area "${String(a.area)}" is not lit in this shot, so its name does not stand there; "light" first`,
        );
      if (a.act === 'light' && (!has('areas', a.area) || !entry.areas[String(a.area)]))
        out.push(
          `"light": no area "${String(a.area)}" (there are: ${Object.keys(entry.areas).join(', ') || 'none'}); a new one: ${again}`,
        );
      if (a.act === 'light' && a.states && !(m.areas?.[String(a.area)]?.is === 'India' && entry.areas['india/states']))
        out.push(
          `"light": "states" are there for the area India only; for one state name it as an area, "Andhra Pradesh, India"`,
        );
      if (a.act === 'route' && !has('routes', a.route))
        out.push(`"route": no route "${String(a.route)}" (there are: ${list(m.routes)})`);
      if (a.count !== undefined && !(a.act === 'fly' ? ['height'] : ['km', 'ms']).includes(String(a.count)))
        out.push(`"${a.act}": "count" is ${a.act === 'fly' ? '"height"' : '"km" or "ms"'}`);
      if (a.act === 'day' && a.show !== 'now' && !entry.sheets.some((q) => q.name === a.show))
        out.push(
          `"day": there is no "${String(a.show)}" (there are: now, ${[...new Set(entry.sheets.flatMap((q) => q.name ?? []))].join(', ')}). It is a name in the place's "days"`,
        );
    }
    // a ring or words at a place that the camera does not show at any moment of theirs: nobody would see them
    const end = (shot.to - shot.zero) / 30;
    if (!out.length)
      for (const a of shot.acts)
        if (
          (a.act === 'ring' || a.act === 'words') &&
          a.place !== undefined &&
          a.at >= (shot.from - shot.zero) / 30 - 0.5
        ) {
          const [from, to] = [a.at + 0.3, Math.max(a.at + 0.3, Math.min(a.until ?? end, end))];
          const seen = [0, 0.25, 0.5, 0.75, 1].some((u) => {
            const t = lerp(from, to, u);
            const q = project(
              eyeOf(viewAt(t, shot, actsOf(shot.acts), SUBJECT, end, entry).view, middleOf(SUBJECT), small()),
              ...m.places![String(a.place)]!.at,
            );
            return q.front > 0 && q.x > 0 && q.x < W && q.y > 60 && q.y < H * 0.8;
          });
          if (!seen)
            out.push(
              `"${a.act}" at "${String(a.place)}": the place is not in the picture while it stands there; a wider "across", or fly to it first`,
            );
        }
    return [...new Set(out)];
  },
  draw: (p) => <Shot {...p} />,
};
