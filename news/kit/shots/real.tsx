/**
 * What the shot types for real material share (clip, picture, post): one picture of somebody else, brought in by
 * real/import.py, on a quiet ground of its own colours. It stands in a card: as wide as the phone, or filling it; a closer
 * framing makes the card grow, then go on inside it. On it, in the picture's own px: ring, arrow, light, marker, a name.
 * Round it: a small label, a title, and always the source.
 */
import type {CSSProperties, ReactNode} from 'react';
import {Img, staticFile} from 'remotion';
import {indicWidth, scriptOf} from '../../../src/video/kit/scripts';
import {PAST} from '../core/acts';
import type {Acts, ActSpec, Crop, PlannedAct, PlannedShot, PlateData, ShotProps} from '../core/types';
import {EMPTY, fillsAbove, high, SPLIT} from '../core/split';
import {
  ABOVE,
  ABOVE_SEAM,
  CAPTION,
  CAPTION_SEAM,
  FORM,
  H,
  HEAD,
  SEAM,
  SUBJECT,
  UPPER,
  W,
  WIDE,
  type Zone,
} from '../core/zones';
import {BOTH} from '../ui/fonts';
import {MarkerStroke, type Box} from '../ui/Marker';
import {anekWidth, exactText} from '../ui/text';
import {bump, clamp, easeInOut, easeOut, lerp, prog, type Pt} from '../ui/time';
import {Copy} from '../video/Copy';
import {Flash} from '../video/fx';
import {Keep} from '../video/Keep';
import {plateOf} from '../video/plates';
import {flashOf, joltOf, leanOf} from '../video/room';
import {FULL, Stage} from '../video/Stage';
import {calledOf, labelFor, untrue, type Labelled} from './labels';

const F = 1 / 30;
type B4 = [number, number, number, number];
export type Word = {t: string; b: B4};
/** `kind`: how it is shown (a video plays, a page is a card with words, the rest are pictures); `is`: what it truly is. `hard`: rows of 16 hex digits, how hard white letters are to read there; `marks`: watermarks, px of the picture. */
export type Real = Labelled & {
  hard?: string[];
  marks?: B4[];
  kind: 'clip' | 'photo' | 'post';
  ground: string;
  dark: boolean;
  source: string;
  was: Pt;
  fps?: number;
  frames?: number;
  files?: string[];
  words?: Word[];
  of?: Item[];
  /** A video: the first picture of every other scene in it. */ cuts?: number[];
};
export type Item = {size: Pt; photo: string; real: Real};
/** Is there a real piece of this name? */
export const isReal = (name: string): boolean => {
  try {
    return Boolean((plateOf(name) as unknown as Item).real);
  } catch {
    return false;
  }
};
/** The pieces of a shot: one, or all of its set. */
export const itemsOf = (plate: string): Item[] => {
  const p = plateOf(plate) as unknown as Item;
  return p.real?.of ?? [p];
};
export type Extra = {
  /** How strong the dark at the top of a picture that fills is, 0 to 1 (usual 1). */ fade?: number;
  /** "reel": why this one piece may stand as a strip. */ strip?: string;
  /** Set by the plan in a film of "version": 2. */ rules?: number;
  note?: string;
  title?: string;
  label?: string;
  source?: string;
  when?: string;
  fill?: boolean;
  names?: string[];
  count?: Count;
};
export type Count = {
  to: number;
  from?: number;
  what: string;
  when?: string;
  before?: string;
  after?: string;
  short?: boolean;
  lakh?: boolean;
};
export const extraOf = <T = Extra,>(shot: PlannedShot): T & Extra => shot.extra as unknown as T & Extra;

// ---------------------------------------------------------------- texts: English and Telugu

type Weight = 500 | 700 | 800;
/** Telugu words are measured with their own rules; the face has no 700, so it is 800 there. */
export const widthOf = (text: string, size: number, weight: Weight): number => {
  const words = text.split(' ');
  return words.reduce(
    (n, x) => n + (scriptOf(x) ? indicWidth(x, size, scriptOf(x)!, ['heavy']) * 1.03 : anekWidth(x, size, weight)),
    anekWidth(' ', size, weight) * (words.length - 1),
  );
};
const isTelugu = (text: string): boolean => /[\u0c00-\u0c7f]/.test(text);
const fitTo = (text: string, max: number, size: number, weight: Weight): number =>
  Math.min(size, (size * max) / Math.max(1, widthOf(text, size, weight)));
/** One or two rows, as large as they fit; `third`: three rows rather than letters smaller than this. */
const titleOf = (
  title: string,
  room: number,
  most: number,
  third = 0,
): {lines: string[]; size: number; row: number} => {
  const all = title.split(' ');
  const row = isTelugu(title) ? 1.3 : 1.1;
  for (let size = most; ; size -= 2) {
    if (widthOf(title, size, 800) <= room) return {lines: [title], size, row};
    const ways = all
      .slice(1)
      .map((_, i) => [all.slice(0, i + 1).join(' '), all.slice(i + 1).join(' ')])
      .filter((l) => l.every((x) => widthOf(x, size, 800) <= room));
    const best = ways.sort(
      (a, b) => Math.max(...a.map((x) => widthOf(x, size, 800))) - Math.max(...b.map((x) => widthOf(x, size, 800))),
    )[0];
    if (best && size <= most * 0.94) return {lines: best, size, row};
    if (size <= third && all.length > 2) {
      const three = all
        .flatMap((_, i) =>
          all
            .slice(i + 1)
            .map((__, j) =>
              [all.slice(0, i + 1), all.slice(i + 1, i + 1 + j), all.slice(i + 1 + j)].map((l) => l.join(' ')),
            ),
        )
        .filter((l) => l.every((x) => x && widthOf(x, size, 800) <= room));
      if (three.length)
        return {
          lines: three.sort(
            (a, b) =>
              Math.max(...a.map((x) => widthOf(x, size, 800))) - Math.max(...b.map((x) => widthOf(x, size, 800))),
          )[0]!,
          size,
          row,
        };
    }
    if (size < 30) return {lines: [title], size, row};
  }
};

// ---------------------------------------------------------------- where it stands

/** `area`: where card, label, title and source have their place; `mid`: the height its middle likes; `whole`: a "reel" film, the picture has the whole screen. */
type Place = {area: B4; mid: number; split: boolean; whole?: true};
const same = (a: Zone, b: Zone): boolean => a.every((v, i) => v === b[i]);
const placeFor = (zone: Zone): Place =>
  WIDE
    ? {area: [zone[0], 40, zone[2], 900], mid: 470, split: false}
    : same(zone, ABOVE_SEAM)
      ? {area: [0, 104, W, UPPER ? CAPTION_SEAM[1] : 902], mid: UPPER ? 624 : 530, split: true}
      : FORM && same(zone, SUBJECT)
        ? {area: [0, HEAD, W, CAPTION[1] - 14], mid: (zone[1] + zone[3]) / 2, split: false, whole: true}
        : same(zone, ABOVE)
          ? {area: [0, 150, W, 1002], mid: 590, split: false}
          : {area: [0, 196, W, 1304], mid: 905, split: false};
const LABEL = 62;
const NOTE = 52;
const SOURCE = 56;
const COUNT = 186;
/** A title on the whole screen of a "reel" film is never smaller. */
const LEAST = 84;
export type Card = {
  /** The card itself, stage px. */ box: Box;
  /** The picture in it: stage px per its px, and where its corner lies in the card. */ s: number;
  x: number;
  y: number;
};
export type Frame = {
  /** The card as it stands in every framing of this shot, for what must not change while the camera moves. */ views?: Card[];
  card: Card;
  /** It fills its whole place, edge to edge. */ fills: boolean;
  heads: number;
  room: B4;
};
export type Look = {
  /** Stage px the card is wide when it shows the whole picture (upright films). */ wide: number;
  /** Room over the card for others that look out behind it. */ head?: number;
  /** A page: closer means nearly as wide as the picture. */ page?: boolean;
  /** Never enlarged more than this in 4K by a closer framing. */ most: number;
};
const headsOf = (
  x: Extra,
  place: Place,
  label: string,
  look?: Look,
): {h: number; title: ReturnType<typeof titleOf> | null} => {
  const title = x.title
    ? titleOf(
        x.title,
        WIDE ? 1500 : 980,
        place.whole ? 108 : place.split ? (FORM ? 84 : 56) : 74,
        place.whole ? LEAST : 0,
      )
    : null;
  return {
    h:
      (look?.head ?? 0) +
      (label || place.whole ? LABEL : 0) +
      (title ? title.lines.length * title.size * title.row + 22 : 0) +
      (x.note ? NOTE : 0),
    title,
  };
};
/** Does a picture of this shape fill the picture of the film from edge to edge? */
export const fillsIt = ([w, h]: Pt, x: Extra): boolean =>
  x.fill !== undefined ? x.fill : WIDE ? w / h > 1.5 : w / h < 0.72;

export type Shape = {s: number; focus: Pt; at: Pt};
/** The room of the picture when it fills: the whole stage, or down to the seam. */
const roomOf = (place: Place, x: Extra, fills: boolean, label: string, look: Look): B4 => {
  if (fills) return [0, 0, W, place.split ? high() : H];
  const [x0, y0, x1, y1] = place.area;
  return [
    x0,
    y0 + headsOf(x, place, label, look).h,
    x1,
    y1 - (place.whole ? 0 : SOURCE) /* there it stands beside the label */ - (x.count ? COUNT : 0),
  ];
};
/** Stage px per px of the picture, the point of it that is looked at, and where that stands. `about`: what the words are about. */
export const shapeOf = (
  size: Pt,
  x: Extra,
  crop: Crop,
  zone: Zone,
  look: Look,
  label: string,
  about: Box | null,
): Shape => {
  const place = placeFor(zone);
  const fills = fillsIt(size, x);
  const [w, h] = size;
  const r = roomOf(place, x, fills, label, look);
  const [rw, rh] = [r[2] - r[0], r[3] - r[1]];
  const wide = place.whole ? (look.page ? 1036 : W) : look.wide;
  let whole = fills
    ? Math.max(rw / w, rh / h)
    : Math.min((WIDE ? rw : wide) / w, (rh / h) * (look.page ? (place.whole ? 0.92 : 0.95) : 1)); // a page keeps room for its slow push
  // a "split" film: a long page or post stands there as wide as ever, from its top; it goes on under the edge
  const tall = FORM && look.page && whole < 0.8 * (wide / w);
  if (tall) whole = (0.97 * wide) / w;
  const at: Pt = [
    (r[0] + r[2]) / 2,
    fills
      ? Math.min(place.mid, (r[1] + r[3]) / 2)
      : clamp(place.mid, r[1] + Math.min(rh, h * whole) / 2, r[3] - Math.min(rh, h * whole) / 2),
  ];
  const all: Shape = {
    s: whole,
    focus: [w / 2, tall ? rh / 2 / whole : h / 2],
    at: fills ? [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2] : at,
  };
  const top = Math.max(whole, look.most / 2 / 1.09); // the slow push comes on top
  const near = (b: Box, fill: number): Shape => {
    const [zw, zh] = place.whole ? [rw, rh] : [Math.min(rw, zone[2] - zone[0]), Math.min(rh, zone[3] - zone[1])];
    return {
      s: clamp(fill * Math.min(zw / b.w, zh / b.h), whole, top),
      focus: [b.x + b.w / 2, b.y + b.h / 2],
      at: [(zone[0] + zone[2]) / 2, at[1]],
    };
  };
  if (typeof crop === 'object') {
    if (crop.box && x.rules === 2 && fills && !WIDE) {
      // the box is what one sees: all of it, as large as the free height of the film's picture allows
      const [bx, by, bw, bh] = crop.box;
      if (place.whole) {
        // under the row at the top, over the caption
        const [top0, low] = [HEAD + 40, CAPTION[1]];
        const s = clamp(Math.min(rw / bw, (low - top0) / bh), whole, top);
        return {
          s,
          focus: [bx + bw / 2, by + bh / 2],
          at: [(r[0] + r[2]) / 2, Math.min(low - (bh * s) / 2, Math.max(place.mid, top0 + (bh * s) / 2))],
        };
      }
      const high = same(zone, ABOVE) ? place.area[3] : FORM ? CAPTION_SEAM[1] : rh; // over the large captions of a "split" film
      const s = clamp(Math.min(rw / bw, high / bh), whole, top);
      return {
        s,
        focus: [bx + bw / 2, by + bh / 2],
        at: [(r[0] + r[2]) / 2, Math.min(high - (bh * s) / 2, Math.max(at[1], (bh * s) / 2))],
      };
    }
    if (crop.box) {
      const [bx, by, bw, bh] = crop.box;
      return near({x: bx, y: by, w: bw, h: bh}, place.whole ? 1 : 0.98);
    }
    if (crop.part) return crop.part === 'all' || !about ? all : near(about, look.page ? 0.9 : 0.7);
    if (crop.above) return all;
    return {s: Math.max(whole * 0.6, ((WIDE ? rw : 1080) / w) * (crop.zoom ?? 1)), focus: crop.focus ?? all.focus, at};
  }
  if (crop === 'line' && about) {
    const n = near(about, look.page ? 0.9 : 0.62);
    return {...n, s: clamp(n.s, Math.min(top, whole * 1.25), Math.min(top, whole * 2.6))};
  }
  if (fills || place.whole /* never smaller there */ || crop === 'screen' || crop === 'line') return all;
  return {...all, s: whole * (crop === 'wide' ? 0.76 : 0.88)};
};
/** The card for a shape: it holds the picture, no larger than its room; at an edge of the picture it goes no further. */
const cardOf = (size: Pt, x: Extra, f: Shape, zone: Zone, look: Look, label: string): Frame => {
  const place = placeFor(zone);
  const fills = fillsIt(size, x);
  const r = roomOf(place, x, fills, label, look);
  const [w, h] = [size[0] * f.s, size[1] * f.s];
  const cut = (n: number, len: number, from: number, to: number): {at: number; len: number; off: number} => {
    if (len <= to - from + 0.01) return {at: clamp(n, from, to - len), len, off: 0};
    const off = clamp(n, to - len, from); // where the picture's corner is on the stage
    return {at: from, len: to - from, off: off - from};
  };
  const a = cut(f.at[0] - f.focus[0] * f.s, w, r[0], r[2]);
  const b = cut(f.at[1] - f.focus[1] * f.s, h, r[1], r[3]);
  return {
    card: {box: {x: a.at, y: b.at, w: a.len, h: b.len}, s: f.s, x: a.off, y: b.off},
    fills,
    heads: headsOf(x, place, label, look).h,
    room: r,
  };
};

// ---------------------------------------------------------------- words and boxes

const plain = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
/** Where these words stand one after the other: rows of words. */
export const findWords = (words: Word[] | undefined, text: string): Word[][] | null => {
  const want = text.split(/\s+/).map(plain).filter(Boolean);
  const all = (words ?? []).filter((w) => plain(w.t));
  const at = want.length ? all.findIndex((_, i) => want.every((w, k) => plain(all[i + k]?.t ?? '') === w)) : -1;
  if (at < 0) return null;
  const rows: Word[][] = [];
  for (const w of all.slice(at, at + want.length)) {
    const last = rows[rows.length - 1];
    const before = last?.[last.length - 1];
    if (
      before &&
      Math.abs(before.b[1] + before.b[3] / 2 - w.b[1] - w.b[3] / 2) < 0.6 * Math.max(before.b[3], w.b[3]) &&
      w.b[0] > before.b[0]
    )
      last!.push(w);
    else rows.push([w]);
  }
  return rows;
};
const round = (b: Word[]): Box => {
  const x = Math.min(...b.map((w) => w.b[0]));
  const y = Math.min(...b.map((w) => w.b[1]));
  return {x, y, w: Math.max(...b.map((w) => w.b[0] + w.b[2])) - x, h: Math.max(...b.map((w) => w.b[1] + w.b[3])) - y};
};
const four = (v: unknown): v is B4 => Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number');
const boxed = ([x, y, w, h]: B4): Box => ({x, y, w, h});
/** Rows a marker runs over. */
const rowsOf = (item: Item, a: PlannedAct): Word[][] | null => {
  if (four(a.box)) return [[{t: '', b: a.box}]];
  if (Array.isArray(a.box) && a.box.length && a.box.every(four)) return (a.box as B4[]).map((b) => [{t: '', b}]);
  return a.words !== undefined ? findWords(item.real.words, String(a.words)) : null;
};
/** The box an action is about, px of the picture; on a video that is followed, where it is at second `ct` of the clip. */
export const targetOf = (item: Item, a: PlannedAct, ct: number): Box | null => {
  if (Array.isArray(a.follow)) {
    const k = a.follow as number[][];
    const n = k.findIndex((q) => q[0]! > ct);
    const [p, q] = n < 0 ? [k[k.length - 1]!, k[k.length - 1]!] : n === 0 ? [k[0]!, k[0]!] : [k[n - 1]!, k[n]!];
    const u = q === p ? 0 : (ct - p[0]!) / (q[0]! - p[0]!);
    // no corner in its way where two stretches meet
    const slope = (i: number, j: number) => {
      const [a0, b0] = [k[Math.max(0, i - 1)]!, k[Math.min(k.length - 1, i + 1)]!];
      return b0[0] === a0[0] ? 0 : (b0[j]! - a0[j]!) / (b0[0]! - a0[0]!);
    };
    const go = (j: number) => {
      if (p === q) return p[j]!;
      const d = q[0]! - p[0]!;
      const i = k.indexOf(p);
      return (
        (2 * u ** 3 - 3 * u ** 2 + 1) * p[j]! +
        (u ** 3 - 2 * u ** 2 + u) * d * slope(i, j) +
        (3 * u ** 2 - 2 * u ** 3) * q[j]! +
        (u ** 3 - u ** 2) * d * slope(i + 1, j)
      );
    };
    return {x: go(1), y: go(2), w: go(3), h: go(4)};
  }
  if (four(a.box)) return boxed(a.box);
  if (Array.isArray(a.to) && a.to.length === 2 && a.act !== 'lean') {
    const [x, y] = a.to as Pt;
    const r = 0.07 * item.size[0];
    return {x: x - r, y: y - r, w: 2 * r, h: 2 * r};
  }
  const rows = rowsOf(item, a);
  return rows && round(rows.flat());
};
export const POINTS = new Set(['ring', 'arrow', 'light', 'mark', 'name']);

// ---------------------------------------------------------------- what lies on the picture (px of the card's picture times s)

const RED = '#FF3B3F';
const COLORS: Record<string, string> = {red: RED, white: '#FFFFFF', yellow: '#FFDD26', green: '#2FD67B'};
const Pen = ({d, p, color, width}: {d: string; p: number; color: string; width: number}) => (
  <>
    <path
      d={d}
      pathLength={1}
      fill="none"
      stroke="rgba(6,8,14,.5)"
      strokeWidth={width * 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray="1 2"
      strokeDashoffset={1 - clamp(p)}
    />
    <path
      d={d}
      pathLength={1}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray="1 2"
      strokeDashoffset={1 - clamp(p)}
    />
  </>
);
const SVG: CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  width: 1,
  height: 1,
  overflow: 'visible',
  pointerEvents: 'none',
};
/** A ring by a steady hand: an ellipse once round and a little over its beginning. `b` stage px. */
const Ring = ({b, p, color}: {b: Box; p: number; color: string}) => {
  if (p <= 0) return null;
  const [rx, ry] = [b.w / 2 + 16 + b.w * 0.06, b.h / 2 + 16 + b.h * 0.08];
  const pts = Array.from({length: 73}, (_, i) => {
    const a = -2.2 + (2 * Math.PI * 1.06 * i) / 72;
    const r = 1 + 0.028 * (i / 72 - 0.5) + 0.01 * Math.sin(2 * a);
    return `${(b.x + b.w / 2 + rx * r * Math.cos(a)).toFixed(1)} ${(b.y + b.h / 2 + ry * r * Math.sin(a)).toFixed(1)}`;
  });
  return (
    <svg style={SVG}>
      <Pen d={`M${pts.join('L')}`} p={p} color={color} width={9} />
    </svg>
  );
};
const FROM: Record<string, Pt> = {left: [-1, 0.35], right: [1, 0.35], top: [0.35, -1], bottom: [0.35, 1]};
const Arrow = ({b, from, p, t, color}: {b: Box; from: string; p: number; t: number; color: string}) => {
  if (p <= 0) return null;
  const [dx, dy] = FROM[from] ?? FROM.right!;
  const len = Math.hypot(dx, dy);
  const [ux, uy] = [dx / len, dy / len];
  const nudge = 7 * Math.sin(2 * Math.PI * 0.9 * t);
  const reach =
    Math.min(1 / Math.max(1e-6, Math.abs(ux) / (b.w / 2 + 14)), 1 / Math.max(1e-6, Math.abs(uy) / (b.h / 2 + 14))) +
    12 +
    nudge;
  const [tx, ty] = [b.x + b.w / 2 + ux * reach, b.y + b.h / 2 + uy * reach];
  const [sx, sy] = [tx + ux * 210 - uy * 46, ty + uy * 210 + ux * 46];
  const [cx, cy] = [tx + ux * 120 + uy * 14, ty + uy * 120 - ux * 14];
  const a = Math.atan2(cy - ty, cx - tx);
  const wing = (k: number) => `${(tx + 58 * Math.cos(a + k)).toFixed(1)} ${(ty + 58 * Math.sin(a + k)).toFixed(1)}`;
  const [shaft, head] = [
    `M${sx.toFixed(1)} ${sy.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`,
    `M${wing(0.62)}L${tx.toFixed(1)} ${ty.toFixed(1)}L${wing(-0.62)}`,
  ];
  return (
    <svg style={SVG}>
      <Pen d={shaft} p={p * 1.6} color={color} width={11} />
      {p > 0.55 && <Pen d={head} p={(p - 0.55) / 0.45 > 0.5 ? 1 : (p - 0.55) / 0.45} color={color} width={11} />}
    </svg>
  );
};
/** How far the pen is in a row of words at time t: with the spoken words, else evenly. */
const penAt = (t: number, a: PlannedAct, rows: Word[][], row: number): number => {
  const words = rows[row]!;
  const first = rows.slice(0, row).reduce((n, r) => n + r.length, 0);
  const [x0, x1] = [words[0]!.b[0], words[words.length - 1]!.b[0] + words[words.length - 1]!.b[2]];
  if (a.at <= PAST) return 1;
  const beats = a.beats as [number, number][] | undefined;
  if (beats?.length === rows.flat().length) {
    let x = x0;
    words.forEach((w, i) => {
      const [from, to] = beats[first + i]!;
      const next = beats[first + i + 1]?.[0] ?? to;
      const end = words[i + 1]?.b[0] ?? w.b[0] + w.b[2];
      if (t >= from - 2 * F) x = lerp(w.b[0], end, prog(t, from - 2 * F, Math.max(0.1, next - from)));
    });
    return t < beats[first]![0] - 2 * F ? 0 : clamp((x - x0) / (x1 - x0));
  }
  const long = rows.map((r) => r[r.length - 1]!.b[0] + r[r.length - 1]!.b[2] - r[0]!.b[0]);
  const total = long.reduce((n, v) => n + v, 0);
  const dur = Math.max(
    0.2,
    a.until !== undefined ? a.until - a.at : Math.max(0.4, Math.min(1.6, String(a.words ?? '').length / 17)),
  );
  return clamp((prog(t, a.at - F, dur) * total - long.slice(0, row).reduce((n, v) => n + v, 0)) / long[row]!);
};
/** All that is drawn on one picture. `when`: is this action about this picture? */
export const Marks = ({
  t,
  item,
  acts,
  s,
  ct,
  mine = () => true,
}: {
  t: number;
  item: Item;
  acts: Acts;
  s: number;
  ct: number;
  mine?: (a: PlannedAct) => boolean;
}) => {
  const [w, h] = [item.size[0] * s, item.size[1] * s];
  const off = (a: PlannedAct) => {
    const o = acts.list.find((x) => x.act === 'off' && x.at > a.at);
    return o ? 1 - prog(t, o.at, 0.16) : 1;
  };
  const up = (b: Box): Box => ({x: b.x * s, y: b.y * s, w: b.w * s, h: b.h * s});
  const list = acts.list.filter((a) => POINTS.has(a.act) && t >= a.at - 2 * F && mine(a));
  const p = (a: PlannedAct, dur: number) =>
    a.at <= PAST
      ? 1
      : easeInOut(prog(t, a.at - F, a.until !== undefined ? a.until - a.at : dur)) * 0.6 +
        prog(t, a.at - F, a.until !== undefined ? a.until - a.at : dur) * 0.4;
  const light = list.filter((a) => a.act === 'light').pop();
  const prev = list.filter((a) => a.act === 'light' && a !== light).pop();
  const lit = light && targetOf(item, light, ct);
  const was = prev && targetOf(item, prev, ct);
  const go = light ? (light.at <= PAST ? 1 : easeInOut(prog(t, light.at - F, 0.3))) : 0;
  return (
    <>
      {list
        .filter((a) => a.act === 'mark')
        .map((a, i) =>
          (rowsOf(item, a) ?? []).map((row, n, rows) => {
            const q = up(round(row));
            const alpha = off(a);
            const long = penAt(t, a, rows, n);
            const over = q.h * 0.06;
            return item.real.dark ? (
              <div
                key={`m${i}.${n}`}
                style={{
                  position: 'absolute',
                  left: q.x - 6,
                  top: q.y - over,
                  width: (q.w + 12) * long,
                  height: q.h + 2 * over,
                  borderRadius: 6,
                  background: '#8A7300',
                  mixBlendMode: 'screen',
                  opacity: alpha,
                }}
              />
            ) : (
              <div
                key={`m${i}.${n}`}
                style={{position: 'absolute', left: 0, top: 0, mixBlendMode: 'multiply', opacity: alpha}}
              >
                <MarkerStroke
                  box={{...q, y: q.y - over + q.h * 0.05, h: q.h + 2 * over}}
                  p={long}
                  seed={3 * i + n + 1}
                />
              </div>
            );
          }),
        )}
      {lit &&
        (() => {
          const e = up(lit);
          const c = was ? up(was) : {x: 0, y: 0, w, h};
          const m = (k: keyof Box) => lerp(c[k], e[k], go);
          return (
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: w,
                height: h,
                overflow: 'hidden',
                opacity: off(light!),
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: m('x') - 14,
                  top: m('y') - 14,
                  width: m('w') + 28,
                  height: m('h') + 28,
                  borderRadius: 18,
                  boxShadow: `0 0 26px 3000px rgba(5,7,12,${0.64 * (was ? 1 : go)})`,
                }}
              />
            </div>
          );
        })()}
      {list.map((a, i) => {
        const b = a.act === 'ring' || a.act === 'arrow' || a.act === 'name' ? targetOf(item, a, ct) : null;
        if (!b) return null;
        const color = COLORS[String(a.tone ?? 'red')] ?? RED;
        const q = up(b);
        return (
          <div key={i} style={{position: 'absolute', left: 0, top: 0, opacity: off(a)}}>
            {a.act === 'ring' ? (
              <Ring b={q} p={p(a, 0.42)} color={color} />
            ) : a.act === 'arrow' ? (
              <Arrow b={q} from={String(a.from ?? 'right')} p={p(a, 0.32)} t={t} color={color} />
            ) : (
              <Name b={q} a={a} p={a.at <= PAST ? 1 : prog(t, a.at - F, 0.22)} />
            )}
          </div>
        );
      })}
    </>
  );
};
/** What a thing is called: a dark plate beside it, a thin line to it. */
const Name = ({b, a, p}: {b: Box; a: PlannedAct; p: number}) => {
  const text = String(a.text);
  const size = 40;
  const w = widthOf(text, size, 700) + 44;
  const h = isTelugu(text) ? 74 : 62;
  const side = String(a.side ?? 'top');
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2];
  const gap = 54;
  const [x, y] =
    side === 'top'
      ? [cx - w / 2, b.y - gap - h]
      : side === 'bottom'
        ? [cx - w / 2, b.y + b.h + gap]
        : side === 'left'
          ? [b.x - gap - w, cy - h / 2]
          : [b.x + b.w + gap, cy - h / 2];
  const [p0, p1]: [Pt, Pt] =
    side === 'top'
      ? [
          [cx, y + h],
          [cx, b.y],
        ]
      : side === 'bottom'
        ? [
            [cx, y],
            [cx, b.y + b.h],
          ]
        : side === 'left'
          ? [
              [x + w, cy],
              [b.x, cy],
            ]
          : [
              [x, cy],
              [b.x + b.w, cy],
            ];
  const e = easeOut(p);
  return (
    <>
      <svg style={{...SVG, opacity: p}}>
        <path
          d={`M${p0.join(' ')}L${lerp(p0[0], p1[0], e)} ${lerp(p0[1], p1[1], e)}`}
          stroke="#fff"
          strokeWidth={4}
          style={{filter: 'drop-shadow(0 1px 2px rgba(0,0,0,.7))'}}
        />
        {p > 0.7 && <circle cx={p1[0]} cy={p1[1]} r={8} fill="#fff" stroke="rgba(6,8,14,.5)" strokeWidth={2} />}
      </svg>
      <div
        data-tag={text}
        style={{
          position: 'absolute',
          left: x,
          top: y + (1 - e) * 14,
          width: w,
          height: h,
          lineHeight: `${h + 4}px`,
          textAlign: 'center',
          whiteSpace: 'pre',
          borderRadius: 10,
          background: 'rgba(10,14,22,.9)',
          color: '#fff',
          fontFamily: BOTH,
          fontSize: size,
          fontWeight: isTelugu(text) ? 800 : 700,
          ...exactText,
          opacity: p,
          boxShadow: '0 8px 24px rgba(0,0,0,.4)',
        }}
      >
        {text}
      </div>
    </>
  );
};

// ---------------------------------------------------------------- ground, words round it, number

/** Its own colours, far away and dark; it moves less than what stands before it. */
export const Ground = ({item, plate, t, light = 1}: {item: Item; plate: string; t: number; light?: number}) => (
  <>
    <Img
      src={staticFile(item.real.ground)}
      style={{
        ...FULL,
        objectFit: 'cover',
        transform: `scale(${1.06 + 0.006 * Math.min(t, 8)}) translateX(${-3 * Math.min(t, 8)}px)`,
      }}
    />
    <div
      data-photo={plate}
      style={{
        ...FULL,
        background: `radial-gradient(ellipse 90% 60% at 50% 46%, rgba(4,6,12,${0.1 / light}) 0%, rgba(4,6,12,${0.62 / light}) 100%)`,
      }}
    />
  </>
);
const SHADE = '0 2px 5px rgba(4,6,12,.75), 0 0 18px rgba(4,6,12,.55)';
/** Label and title over the card, the source under it: all there from the first frame. `come`: the source of a page that is still in the air waits. */
/** Where the source line stands on a picture that fills the film: its usual place, unless a watermark lies there; and whether it needs a plate, because what is behind it is bright or busy. One answer for the whole shot. */
const footing = (
  item: Item | undefined,
  views: Card[],
  [x, y, w]: [number, number, number],
  others: [number, number][],
  shade: (y: number) => number,
): {x: number; y: number; plate: boolean} => {
  const {hard, marks = []} = item?.real ?? {};
  if (!item || (!hard && !marks.length)) return {x, y, plate: false};
  const over = (px: number, py: number) =>
    views.some((v) =>
      marks.some(([mx, my, mw, mh]) => {
        const [l, t] = [v.box.x + v.x + mx * v.s, v.box.y + v.y + my * v.s];
        return px - 14 < l + mw * v.s && px + w + 14 > l && py < t + mh * v.s && py + 44 > t;
      }),
    );
  const [ax, ay] = [[x, y] as [number, number], ...others].find(([px, py]) => !over(px, py)) ?? [x, y];
  const n = {all: 0, hard: 0};
  if (hard)
    for (const v of views)
      for (let i = 0; i < 24; i++)
        for (const dy of [8, 36]) {
          const [u, k] = [
            (ax + (w * (i + 0.5)) / 24 - v.box.x - v.x) / v.s / item.size[0],
            (ay + dy - v.box.y - v.y) / v.s / item.size[1],
          ];
          const cell = hard[clamp(Math.floor(k * hard.length), 0, hard.length - 1)]![clamp(Math.floor(u * 16), 0, 15)]!;
          n.all += 1;
          if (parseInt(cell, 16) * (1 - shade(ay + dy)) >= 6) n.hard += 1;
        }
  return {x: ax, y: ay, plate: n.hard > 0.12 * n.all};
};
export const Round = ({
  shot,
  frame,
  zone,
  label,
  come = 1,
  source,
  item,
}: {
  item?: Item;
  shot: PlannedShot;
  frame: Frame;
  zone: Zone;
  label: string;
  come?: number;
  source: string;
}) => {
  const x = extraOf(shot);
  const place = placeFor(zone);
  const {title} = headsOf(x, place, label);
  const {box: b} = frame.card;
  const left = WIDE ? Math.max(b.x, 60) + (frame.fills ? 20 : 0) : 44;
  const top = place.whole
    ? HEAD
    : frame.fills
      ? WIDE
        ? 44
        : place.split
          ? 104
          : 176
      : Math.max(place.area[1], Math.min(b.y - frame.heads, frame.room[3]));
  const text = `Source: ${source}${x.when && !source.endsWith(x.when) ? `, ${x.when}` : ''}`; // the credit of an X post has its day already
  // the daily forms: small, in one row with the label, so that the title and the picture have the room
  const row = FORM && (frame.fills || place.whole) && label ? 34 + widthOf(label, 30, 800) + 18 : 0;
  const max = WIDE ? 1300 : row ? 1080 - 44 - left - row : 860;
  const size = fitTo(text, max, row ? 29 : 34, 500);
  const foot = placeFor(zone).area[3] - (x.count ? COUNT : 0);
  const usual = place.whole
    ? HEAD
    : frame.fills
      ? top + frame.heads - (title || x.note ? 0 : 6)
      : Math.min(b.y + b.h + 12, foot - 44);
  const wide = widthOf(text, size, 500);
  const deep = place.split ? 420 : 520;
  const end = WIDE ? 850 : place.split ? 850 : same(zone, ABOVE) ? 930 : place.whole ? CAPTION[1] - 58 : 1262;
  const headline = place.whole || label ? LABEL : 0; // the source has that row also without a label
  const fade = x.fade ?? 1;
  const at = frame.fills
    ? footing(
        item,
        frame.views ?? [frame.card],
        row ? [left + row, top, wide] : [left, usual, wide],
        [
          [left, end],
          [W - 60 - wide, usual],
          [W - 60 - wide, end],
        ],
        (y) =>
          fade *
          (y > deep ? 0 : y < 0.55 * deep ? 0.62 - (0.26 * y) / (0.55 * deep) : (0.36 * (deep - y)) / (0.45 * deep)),
      )
    : {x: left + row, y: usual, plate: false};
  return (
    <>
      {frame.fills && (
        <div
          style={{
            ...FULL,
            height: place.split ? 420 : 520,
            background: 'linear-gradient(180deg, rgba(4,6,12,.62) 0%, rgba(4,6,12,.36) 55%, rgba(4,6,12,0) 100%)',
            opacity: fade,
          }}
        />
      )}
      {label && (
        <div
          data-tag={label}
          style={{
            position: 'absolute',
            left,
            top,
            height: 46,
            lineHeight: '49px',
            padding: '0 17px',
            borderRadius: 8,
            background: '#F4F6FA',
            color: '#141A26',
            fontFamily: BOTH,
            fontWeight: 800,
            fontSize: 30,
            letterSpacing: isTelugu(label) ? 0 : 0.4,
            whiteSpace: 'pre',
            boxShadow: '0 4px 16px rgba(4,6,12,.35)',
          }}
        >
          {label}
        </div>
      )}
      {title &&
        title.lines.map((l, i) => (
          <div
            key={i}
            data-tag={l}
            style={{
              position: 'absolute',
              left,
              top: top + headline + i * title.size * title.row,
              height: title.size * title.row,
              lineHeight: `${title.size * title.row}px`,
              fontFamily: BOTH,
              fontWeight: 800,
              fontSize: title.size,
              color: '#FAFBFF',
              whiteSpace: 'pre',
              textShadow: SHADE,
              ...exactText,
            }}
          >
            {l}
          </div>
        ))}
      {x.note && (
        <div
          data-tag={x.note}
          style={{
            position: 'absolute',
            left,
            top: top + headline + (title ? title.lines.length * title.size * title.row + 2 : 0),
            height: 48,
            lineHeight: '52px',
            fontFamily: BOTH,
            fontWeight: 700,
            fontSize: fitTo(x.note, WIDE ? 1500 : 980, 40, 700),
            color: '#FAFBFF',
            whiteSpace: 'pre',
            textShadow: SHADE,
            ...exactText,
          }}
        >
          {x.note}
        </div>
      )}
      {at.plate && (
        <div
          style={{
            position: 'absolute',
            left: at.x - 14,
            top: at.y - 1,
            width: wide + 28,
            height: 44,
            borderRadius: 10,
            background: 'rgba(6,10,22,.56)',
            opacity: come,
          }}
        />
      )}
      <div
        data-tag={text}
        style={{
          position: 'absolute',
          left: at.x,
          top: at.y,
          height: 44,
          lineHeight: '47px',
          fontFamily: BOTH,
          fontWeight: 500,
          fontSize: size,
          color: 'rgba(250,251,255,.92)',
          whiteSpace: 'pre',
          textShadow: SHADE,
          opacity: come,
          ...exactText,
        }}
      >
        {text}
      </div>
    </>
  );
};
const group = (n: number, lakh?: boolean) => {
  const s = String(Math.round(n));
  return lakh && s.length > 3
    ? `${s.slice(0, -3).replace(/\B(?=(\d\d)+$)/g, ',')},${s.slice(-3)}`
    : s.replace(/\B(?=(\d{3})+$)/g, ',');
};
/** "2,400,000", "24,00,000" or "2.4M". */
export const written = (n: number, c: Count): string => {
  if (!c.short || n < 1000) return `${c.before ?? ''}${group(n, c.lakh)}${c.after ?? ''}`;
  const [d, sign] = c.lakh
    ? n >= 1e7
      ? [1e7, ' crore']
      : n >= 1e5
        ? [1e5, ' lakh']
        : [1e3, 'K']
    : n >= 1e9
      ? [1e9, 'B']
      : n >= 1e6
        ? [1e6, 'M']
        : [1e3, 'K'];
  const v = n / d;
  return `${c.before ?? ''}${v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')}${sign}${c.after ?? ''}`;
};
/** A number that counts up under the card: what it counts and of which day. */
export const Counter = ({t, acts, c, zone}: {t: number; acts: Acts; c: Count; zone: Zone}) => {
  const a = acts.get('count');
  const p = a ? (a.at <= PAST ? 1 : prog(t, a.at, a.until !== undefined ? a.until - a.at : 1.1)) : 1;
  if (a && t < a.at - 2 * F) return null;
  const n = p >= 1 ? c.to : lerp(c.from ?? 0, c.to, easeOut(p));
  const text = written(n, c);
  const last = written(c.to, c);
  const size = fitTo(last, WIDE ? 800 : 560, 150, 800);
  const wide = widthOf(last, size, 800);
  const [x0, , , y1] = placeFor(zone).area;
  const come = a && a.at > PAST ? easeOut(prog(t, a.at - 2 * F, 0.25)) : 1;
  const right = (WIDE ? x0 + 60 : 48) + wide + 28;
  const what = fitTo(c.what, (WIDE ? 1700 : 928) - right, 50, 800);
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: y1 - COUNT + 26 + (1 - come) * 24,
        opacity: come,
        fontFamily: BOTH,
        whiteSpace: 'pre',
        color: '#FAFBFF',
        textShadow: SHADE,
      }}
    >
      <div
        data-tag={last}
        style={{
          position: 'absolute',
          left: WIDE ? x0 + 60 : 48,
          top: (150 - size) / 2,
          width: wide,
          fontSize: size,
          lineHeight: 1,
          fontWeight: 800,
          ...exactText,
        }}
      >
        {text}
      </div>
      <div
        data-tag={c.what}
        style={{
          position: 'absolute',
          left: right,
          top: c.when ? 24 : 48,
          fontSize: what,
          fontWeight: 800,
          lineHeight: 1.1,
          ...exactText,
        }}
      >
        {c.what}
      </div>
      {c.when && (
        <div
          style={{
            position: 'absolute',
            left: right,
            top: 84,
            fontSize: 36,
            fontWeight: 500,
            lineHeight: 1.1,
            color: 'rgba(250,251,255,.8)',
            ...exactText,
          }}
        >
          {c.when}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- the camera

const mix = (a: Shape, b: Shape, p: number): Shape => ({
  s: Math.exp(lerp(Math.log(a.s), Math.log(b.s), p)),
  focus: [lerp(a.focus[0], b.focus[0], p), lerp(a.focus[1], b.focus[1], p)],
  at: [lerp(a.at[0], b.at[0], p), lerp(a.at[1], b.at[1], p)],
});
/** What the shot is about at its end: the last thing pointed at. */
export const aboutOf = (shot: PlannedShot, item: (a: PlannedAct) => Item, ct = 0): Box | null => {
  const last = shot.acts.filter((a) => POINTS.has(a.act) && a.frame < shot.to).pop();
  return last ? targetOf(item(last), last, ct) : null;
};
export type Cam = {frame: Frame; whole: number; push: number};
/** The card of a picture at time t: its framing, the snap of a closer shot, a lean, and all the while a slow push. */
export const camera = (p: ShotProps, size: Pt, look: Look, label: string, about: Box | null): Cam => {
  const {t, shot, acts, zone, cut} = p;
  const x = extraOf(shot);
  const shape = (c: Crop) => shapeOf(size, x, c, zone, look, label, about);
  let f = shape(shot.crop);
  if (shot.before && t < cut + 0.1) f = mix(shape(shot.before), f, easeOut(prog(t, cut - F, 4 * F)));
  const lean = leanOf(t, acts);
  if (lean) f = mix(f, shape(lean.to), easeInOut(clamp((t - lean.at) / lean.dur)));
  const slow = Math.min(t, 8) * (look.page && shot.crop === 'screen' ? 0.55 : 1);
  const push =
    shot.move === 'hold' && !shot.before
      ? 1
      : shot.move === 'out'
        ? 1.06 - 0.011 * slow
        : shot.move === 'reveal'
          ? lerp(1.3, 1, easeOut(prog(t, 0, 1.6)))
          : 1 + 0.011 * slow;
  const jolt = joltOf(t, acts);
  const truck = shot.move === 'truck' ? 34 - 17 * slow : 0;
  f = {
    s: f.s * push * (shot.move === 'truck' ? 1.05 : 1),
    focus: f.focus,
    at: [f.at[0] + truck + (jolt.x ?? 0), f.at[1] + (jolt.y ?? 0)],
  };
  const views = [
    shot.crop,
    ...(shot.before ? [shot.before] : []),
    ...acts.list.filter((a) => a.act === 'lean' && a.at <= p.end).map((a) => a.to as Crop),
  ].map((c) => cardOf(size, x, shape(c), zone, look, label).card);
  return {frame: {...cardOf(size, x, f, zone, look, label), views}, whole: shape('screen').s, push};
};

// ---------------------------------------------------------------- the stage, and what every type checks

/** `soft`: the picture that lies large, soft and dark behind everything (a "reel" film's whole screen); without it the quiet ground of the piece. */
export const Scene = ({p, item, soft, children}: {p: ShotProps; item: Item; soft?: string; children: ReactNode}) => {
  const flash = flashOf(p.t, p.acts);
  return (
    <Stage>
      {soft ? <Copy src={soft} t={p.t} name={p.shot.plate} /> : <Ground item={item} plate={p.shot.plate} t={p.t} />}
      {children}
      <Flash alpha={flash.alpha + (p.shot.enter === 'flash' ? 0.8 * bump(p.t + 0.1, 0, 0.2) : 0)} color={flash.color} />
    </Stage>
  );
};
/** The mark for kit.mjs check on what is pointed at, inside the picture (its px times s). */
export const KeepOn = ({p, b, s}: {p: ShotProps; b: Box | null; s: number}) => {
  const {t, shot, acts, cut} = p;
  const lean = leanOf(t, acts);
  if (
    !b ||
    shot.keep === 'none' ||
    t < 0.6 ||
    (shot.before && t < cut + 0.12) ||
    (lean && t < lean.at + lean.dur + 0.03)
  )
    return null;
  const [w, h] = [Math.max(b.w * s, 250), b.h * s];
  const mid = b.x * s - (w - b.w * s) / 2;
  const [x, y] = [FORM === 'reel' ? clamp(mid, 0, Math.max(0, itemsOf(shot.plate)[0]!.size[0] * s - w)) : mid, b.y * s]; // it may stand at the edge of a wide picture
  return (
    <Keep
      id={shot.plate}
      quad={[
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ]}
    />
  );
};
/** The words of the source: the author's, or the credit that came with the piece. */
export const sourceOf = (shot: PlannedShot, item: Item): string => extraOf(shot).source ?? item.real.source;

export const FIELDS = {
  title: 'a short title over the picture, English or Telugu, two rows at most',
  note: 'one smaller line under the title',
  label:
    'the small label; usual: what the piece is by its "kind" in material.json ("Real video, still", "Company chart", "Our drawing"); "" for none',
  source: 'who made it, without the word Source; usual: the credit of the piece',
  when: 'its date behind the source: "April 2022"',
  fade: 'how strong the dark at the top of a picture that fills is, 0 to 1 (usual 1); 0 for a picture that has its title inside',
  fill: 'true: from edge to edge, cut to the shape of the film (an upright picture does that by itself; false: never, refused in a "reel" film)',
  strip:
    'only in a "reel" film, for one single piece: why it may stand as a strip with a soft copy of itself above and below (the only proof, and no larger copy anywhere)',
  count:
    'a number under it that counts up: {to: 2400000, what: "views", when: "24 Dec 2026", from: 0, short: true ("2.4M"), lakh: true (24,00,000), before, after}',
};
const BOXES = {
  box: '[x, y, w, h] in the px of the picture',
  words: 'or words as they stand on it (posts and pages that were read)',
  tone: 'red (usual), white, yellow, green',
};
export const POINT_ACTS: Record<string, ActSpec> = {
  ring: {
    does: 'a pen draws a ring: look here',
    sound: 'paper_tap@-26',
    args: {...BOXES, follow: 'on a video, a ring that goes along: [[second of the clip, x, y, w, h], ...]'},
    frames: 13,
  },
  arrow: {
    does: 'an arrow points at it',
    sound: 'pop@-24',
    args: {
      ...BOXES,
      to: 'or a point [x, y]',
      from: 'where it comes from: right (usual), left, top, bottom',
      follow: 'as with ring',
    },
    frames: 10,
  },
  light: {
    does: 'this part stays bright, the rest goes dark; a second one moves the light',
    sound: 'card@-30',
    args: {box: BOXES.box, words: BOXES.words, follow: 'as with ring'},
    frames: 9,
  },
  mark: {
    does: 'the marker runs over words while they are spoken',
    sound: 'marker@-22',
    args: {words: BOXES.words, box: 'or [x, y, w, h], or a list of them, one a row'},
    says: 'words',
    frames: 12,
  },
  name: {
    does: 'a small plate says what this is',
    sound: 'pop@-24',
    args: {
      'text!': 'one to three words, English or Telugu',
      box: BOXES.box,
      to: 'or a point [x, y]',
      side: 'where the plate is: top (usual), bottom, left, right',
      follow: 'as with ring',
    },
    frames: 7,
  },
  off: {does: 'rings, arrows, light, marker and names go away', args: {}, frames: 5},
  count: {does: 'the number of "count" comes and counts up, "until" a cue', sound: 'pop@-24', args: {}, frames: 33},
};
const NOT_HERE = ['lamp', 'glow', 'run', 'only', 'dark', 'piece', 'swap'];
const TEXT = /^[\x20-\x7e·’‘“”…–—\u00a0-\u00ff\u0c00-\u0c7f\u200c\u2003]*$/;
/** Enlarged more than this in 4K a picture looks bad; letters sooner. */
export const MOST = {clip: 3.4, photo: 3.4, post: 2.6};
/** In the daily forms a small video (television, 480 px) may be as wide as the screen: a small card on dark ground is worse than a soft video for two seconds. */
const CLIP_ABOVE = 4.6;
/** On the whole screen of a "reel" film: a wide video of 720 lines, cut upright (405 x 720), is 5.33 times as large and still looks right; as a strip with blurred ground it would be another look. */
const CLIP_WHOLE = 5.4;
/** What is wrong with a shot, in plain words; `look`, `label` as it is drawn. */
export const problemsOf = (
  shot: PlannedShot,
  kind: Real['kind'],
  item: (a: PlannedAct) => Item,
  look: Look,
  label: string,
): string[] => {
  const p = plateOf(shot.plate) as unknown as Item;
  if (!p.real)
    return [
      `${shot.plate} is a photograph of the library, not a real piece. Real ones are "film.id", made by real/import.py`,
    ];
  if (p.real.kind !== kind && !(p.real.is === 'screenshot' && kind === 'photo'))
    return [`${shot.plate} is a ${p.real.kind}: use "${{clip: 'clip', photo: 'picture', post: 'post'}[p.real.kind]}"`];
  const x = extraOf(shot);
  const out: string[] = [];
  const say = (what: string, v: unknown, most: number, empty = false) => {
    if (v === undefined) return;
    if (typeof v !== 'string' || (!v && !empty)) return void out.push(`"${what}" is a text`);
    if (!TEXT.test(v)) out.push(`"${what}": "${v}" has a character that is neither Latin nor Telugu`);
    if (Array.from(v).length > most)
      out.push(`"${what}" has ${Array.from(v).length} letters, ${most} at most: nobody can read more in time`);
  };
  say('title', x.title, 46);
  say('note', x.note, 52);
  say('label', x.label, 28, true); // "Company video, our effects"
  if (x.fade !== undefined && !(typeof x.fade === 'number' && x.fade >= 0 && x.fade <= 1)) out.push('"fade" is 0 to 1');
  if (x.strip !== undefined && FORM !== 'reel') out.push('"strip" belongs to a "reel" film');
  else if (x.strip !== undefined && !whyStrip(x))
    out.push('"strip" says in some words why this one piece may stand with empty space above and below');
  const pieces = (p.real.of ?? [p]).map((i) => i.real);
  if (label) {
    // the plan has written the label of its kind already: none here means a set of several kinds
    if (x.label === undefined && pieces.every((r) => r.is))
      out.push(
        `the pieces of this set are not of one kind (${pieces.map((r) => calledOf(r.is!)).join(', ')}): give a "label" that is true for all`,
      );
    else out.push(...untrue(label, pieces, labelFor(pieces, 'en')));
  }
  say('source', x.source, 60);
  say('when', x.when, 20);
  if (!x.source && Array.from(sourceOf(shot, item({act: '', at: 0, frame: 0}))).length > 60)
    out.push('the credit of this piece is longer than 60 letters: give a short "source"');
  if (x.fill !== undefined && typeof x.fill !== 'boolean') out.push('"fill" is true or false');
  if (x.count !== undefined) {
    const c = x.count;
    if (!c || typeof c !== 'object' || typeof c.to !== 'number' || !(c.to >= 0) || typeof c.what !== 'string')
      return [...out, '"count" is {"to": a number, "what": "views", "when": "24 Dec 2026"}'];
    for (const k of Object.keys(c))
      if (!['to', 'from', 'what', 'when', 'before', 'after', 'short', 'lakh'].includes(k))
        out.push(`"count": unknown "${k}"`);
    say('count.what', c.what, 18);
    say('count.when', c.when, 20);
    if (!c.when) out.push('"count" needs its day, "when": a number of likes is another one tomorrow');
    if (fillsIt(p.size, x) && !WIDE)
      out.push('"count" has no place under a picture that fills the film; "fill": false');
  }
  if (!x.count && shot.acts.some((a) => a.act === 'count')) out.push('the act "count" needs the field "count"');
  for (const a of shot.acts) {
    if (NOT_HERE.includes(a.act)) out.push(`"${a.act}" does nothing on a real picture`);
    if (!POINTS.has(a.act)) continue;
    const it = item(a);
    if (
      a.follow !== undefined &&
      !(
        Array.isArray(a.follow) &&
        a.follow.length > 1 &&
        (a.follow as unknown[]).every(
          (q, i, l) =>
            Array.isArray(q) &&
            q.length === 5 &&
            q.every((v) => typeof v === 'number') &&
            (!i || (q[0] as number) > (l[i - 1] as number[])[0]!),
        )
      )
    ) {
      out.push(`"${a.act}": "follow" is [[second of the clip, x, y, w, h], ...], two at least, in the order of time`);
      continue;
    }
    if (a.words !== undefined && !four(a.box) && !findWords(it.real.words, String(a.words))) {
      out.push(
        `"${a.act}": the words "${String(a.words)}" do not stand on ${it.real.words?.length ? 'it like that' : 'it: nobody has read this picture'}. Give a "box"`,
      );
      continue;
    }
    const b = targetOf(it, a, 0);
    if (!b && !(a.act === 'mark' && rowsOf(it, a))) {
      out.push(
        `"${a.act}" needs to know where: "box": [x, y, w, h] in the px of the picture (${it.size.join(' x ')})${it.real.words ? ' or "words"' : ''}`,
      );
      continue;
    }
    if (b && (b.x + b.w / 2 < 0 || b.y + b.h / 2 < 0 || b.x + b.w / 2 > it.size[0] || b.y + b.h / 2 > it.size[1]))
      out.push(`"${a.act}": this place is outside of the picture (${it.size.join(' x ')} px)`);
    if (a.act === 'name') say('name.text', a.text, 22);
    if (a.tone !== undefined && !COLORS[String(a.tone)])
      out.push(`"${a.act}": the tone is ${Object.keys(COLORS).join(', ')}`);
    if (a.act === 'arrow' && a.from !== undefined && !FROM[String(a.from)])
      out.push('"arrow": "from" is right, left, top or bottom');
    if (a.act === 'name' && a.side !== undefined && !FROM[String(a.side)])
      out.push('"name": "side" is top, bottom, left or right');
  }
  return out;
};
/** How far the picture is enlarged in 4K where the shot really has it (alone, over the presenter's head, above the seam), and the most its kind bears. */
export const enlargedIn = (
  shot: PlannedShot,
  kind: Real['kind'],
  item: Item,
  look: Look,
  label: string,
  about: Box | null,
  zone: Zone,
): {times: number; most: number; wider: string} => {
  const p = plateOf(shot.plate) as unknown as Item;
  const x = extraOf(shot);
  return {
    times: 2 * shapeOf(item.size, x, shot.crop, zone, look, label, about).s,
    most: kind === 'clip' && FORM ? (placeFor(zone).whole ? CLIP_WHOLE : CLIP_ABOVE) : MOST[kind],
    wider: `A wider "crop"${fillsIt(p.size, x) && FORM !== 'reel' ? ', "fill": false' : ''} or a larger picture`,
  };
};
/** What the plan gives a shot by itself: the true label and source in its language, and the rules of its film. */
export const ownOf = (
  extra: Record<string, unknown>,
  plate: PlateData,
  lang: 'en' | 'te',
  version: number,
  crop?: Crop,
): Record<string, unknown> => {
  const real = (plate as unknown as Item).real as Real | undefined;
  const pieces = (real?.of ?? (real ? [{real}] : [])).map((i) => i.real);
  const label = labelFor(pieces, lang);
  return {
    ...(extra.label === undefined && label !== undefined ? {label} : {}),
    ...(extra.source === undefined && real?.sources && !real.of ? {source: real.sources[lang]} : {}),
    ...(version === 2 ? {rules: 2} : {}),
    ...(FORM === 'split' /* a "reel" film: settleOf, when the layout of the shot is known */ &&
    extra.fill === undefined &&
    !extra.count &&
    fillsAbove(plate, crop)
      ? {fill: true}
      : {}),
  };
};
/** Does this shot stand on the whole screen of a "reel" film? */
export const onWhole = (zone: Zone): boolean => Boolean(placeFor(zone).whole);
/** A "reel" film: this one piece may stand as a strip, and its author says why. */
const whyStrip = (x: Extra): boolean => typeof x.strip === 'string' && x.strip.trim().length > 7;
/** At least this share of a crop {"box"}, from its top, has to stand over the caption, or a wide piece is not cut to the shape of the screen (the rest goes on under the caption, as legs do). */
const SEEN = 0.5;
/**
 * What a shot of a "reel" film is when its layout is known: no empty space above or below a picture, because a strip in the middle of
 * a dark screen looks small and is scrolled past. In both layouts a video, photograph or drawing fills its place from edge to edge. A
 * wide one without a box is cut out of its middle (`middle`); of a box that is too large its middle is seen (`band`: how large it may be);
 * a piece that is too small for it is refused. Only "strip": "<why>" lets one single piece of a film stand as wide as the screen on a
 * soft copy of itself.
 */
export const settleOf = (
  shot: PlannedShot,
  zone: Zone,
  look: Look,
  label: string,
): {
  extra?: Record<string, unknown>;
  problems?: string[];
  band?: string;
  low?: number;
  middle?: boolean;
  strip?: boolean;
} => {
  const plate = plateOf(shot.plate) as unknown as PlateData & Item;
  if (!plate?.real) return {}; // a photograph of the library: problemsOf says it
  const place = placeFor(zone);
  const x = extraOf(shot);
  const strip = whyStrip(x);
  const kinds = ['clip', 'photo', 'still', 'illustration'];
  const filling =
    (plate.real.of ?? [plate]).every((i) => [...kinds, 'drawing'].includes(i.real.is ?? '')) && !look.page;
  const small = (times: number, most: number) =>
    `${EMPTY}: ${plate.size.join(' x ')} px would be ${times.toFixed(1)} times as large in 4K, ${most} at most. Another piece, a larger copy of this one, or (one in a film at most, when it is the only proof) "strip": "<why>"`;
  const bare = `${EMPTY} ("fill": false): every picture fills its place. "crop": {"box"} says what has to be seen; "strip": "<why>" only for one single piece of a film`;
  if (!place.whole) {
    if (x.count || !filling) return {};
    if (x.fill === false) return strip ? {strip} : {problems: [bare]};
    if (x.fill !== undefined || fillsIt(plate.size, x)) return {};
    if (fillsAbove(plate, shot.crop)) return {extra: {fill: true}};
    if (strip) return {strip};
    const times = 2 * Math.max(W / plate.size[0], high() / plate.size[1]);
    const most = plate.real.kind === 'clip' ? CLIP_ABOVE : MOST.photo;
    return times <= most
      ? {extra: {fill: true}, middle: typeof shot.crop !== 'object'}
      : {problems: [small(times, most)]};
  }
  const problems: string[] = [];
  const {title} = headsOf(x, place, label, look);
  if (title && title.size < LEAST)
    problems.push(
      `the title "${x.title}" would be ${title.size} px on the whole screen, ${LEAST} at least: shorter words`,
    );
  const pieces = plate.real.of ?? [plate];
  if (
    look.page ||
    (x as {show?: string}).show === 'both' ||
    pieces.some((i) => Math.abs(i.size[0] / i.size[1] / (plate.size[0] / plate.size[1]) - 1) > 0.02)
  )
    return {problems};
  const [w, h] = plate.size;
  const cover = Math.max(W / w, H / h);
  const box = typeof shot.crop === 'object' ? shot.crop.box : undefined;
  /** The share of the box's height that lies under the caption or lower. */
  const lowOf = (extra: Extra): number => {
    if (!box) return 0;
    const f = shapeOf(plate.size, extra, shot.crop, zone, look, label, null);
    const {card: c, fills} = cardOf(plate.size, extra, f, zone, look, label);
    return fills ? clamp((c.box.y + c.y + (box[1] + box[3]) * c.s - CAPTION[1]) / (box[3] * c.s)) : 0;
  };
  const full = {...x, fill: true};
  const real = pieces.every((i) => kinds.includes(i.real.is ?? ''));
  const fits = box
    ? box[2] * cover <= W + 10 && lowOf(full) <= 1 - SEEN
    : 1 - Math.min(W / (w * cover), H / (h * cover)) <= SPLIT.gone;
  const can =
    x.fill === undefined && !x.count && real && 2 * cover <= (plate.real.kind === 'clip' ? CLIP_WHOLE : MOST.photo);
  const fill = can && fits;
  const now = fill ? full : x;
  if (fillsIt(plate.size, now))
    return {
      ...(fill ? {extra: {fill: true}} : {}),
      problems,
      low:
        box && box[3] * cover >= 0.95 * H
          ? 0 /* an upright part as high as the screen: chosen as the whole screen, the caption lies on it */
          : lowOf(now),
    };
  if (x.count || !filling) return {problems, band: ''};
  if (strip) return {problems, strip};
  if (x.fill === false) return {problems: [...problems, bare]};
  if (can)
    return {
      extra: {fill: true},
      problems,
      middle: !box,
      low: lowOf(full),
      // what a box may be so that all of it is seen
      ...(box
        ? {
            band: `up to ${Math.floor((W + 10) / cover)} px wide, its middle at y ${Math.floor(CAPTION[1] / cover)} or higher`,
          }
        : {}),
    };
  const most = plate.real.kind === 'clip' ? CLIP_WHOLE : MOST.photo;
  return {
    problems: [
      ...problems,
      real
        ? small(2 * cover, most)
        : `${EMPTY}: a drawing of ours is made upright, 1080 x 1920 px, then it fills the screen`,
    ],
  };
};
/** Names a crop, `keep` and `check` may use. */
export const PARTS = ['all', 'point'];
