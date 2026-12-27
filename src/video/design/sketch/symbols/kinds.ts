/**
 * What each kind of box is drawn as on the whiteboard: a symbol that fills the box the layout gave it, so that every
 * arrow still ends at its edge, every badge, mark, note and stored row still lands where the layout checks measured
 * it, and the label and its second line are written where NodeCard has always set them. Only the outline changes,
 * and what the icon's square holds.
 *
 * A symbol is:
 *  - its silhouette (`outline`): the outline both passes of the marker run round and the wash fills, at the inset it
 *    is asked for, clockwise. Where it comes near the text the passes make way for it, as they always have (`Room`);
 *  - what is drawn with it (`under`, under the wash; `marks`, over the passes): the lid of a database, the slots of a
 *    server, the pins of a chip, an emblem in the icon's square. A mark never comes within `CLEAR` of the text: one
 *    that would is cut short (`whole` ones are left out instead);
 *  - where the ring of a hit is scribbled (`ring`), and whether it is a character (`character`, see Person.tsx).
 *
 * Everything is worked out from the box, the text in it and its seed, and moves only with the frame and what the box
 * is doing (`Activity`). Pure: colours are named (`Ink`), and the shell turns them into the look's colours.
 */
import type {NodeArt, NodeKind} from '../../../../core/storyboard';
import type {Box, Point} from '../../../kit/geometry';
import {unit} from '../../../kit/seed';
import type {Dial} from '../../../scenes/diagram/state';
import type {Activity} from '../../types';
import {WAVER_REACH, type RimPoint} from '../hand';
import {CLEAR, UNDERLINE, passReach, underlineBox} from '../marker';
import {circleRim, cloudRim, cylinderRim, ellipseArc, joinRim, polygonRim, straight, type Corner} from './rim';

/** Everything a symbol is drawn from. Lengths are px of the box, from its top left corner. */
export type SymbolContext = {
  w: number;
  h: number;
  /** How far in the first pass of the marker runs; the second runs `gap` further in. */
  inset: number;
  gap: number;
  /** How wide the marker is on this box. */
  border: number;
  /** Corner radius of the look at this box's size. */
  radius: number;
  /** The square NodeCard keeps above the label for the icon, if there is one. */
  emblem: Box | null;
  /** The boxes the ink of the label and the second line reach. */
  text: readonly Box[];
  /** How high and how low the ink of the text reaches, and how far either way. */
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Where the column of the text ends, as NodeCard sets it (`TextPlace.bottom`): a highlighted box is underlined under it. */
  below: number;
  seed: number;
  boil: number;
  /**
   * The frame of the video's clock (`CardShellProps.clock`), and that frame counted on twos: a hand-drawn thing
   * moves every other frame, so what moves of itself steps on `t`, or on `frame` in steps of an even number of frames.
   */
  frame: number;
  t: number;
  activity: Activity;
  /** How strongly the box is highlighted, 0 to 1: a machine that is lit runs (`working`). */
  glow: number;
  /** How far the box is down, 0 to 1. */
  down: number;
  /**
   * Whether the box is drawn on the board of a 3-minute Short, where a symbol acts out more of what it does (a phone
   * shows it on its screen). A 59-second Short draws every symbol as it always has.
   */
  board: boolean;
  /** The dial of a box whose second line is a reading, for a stopwatch; null for any other box. */
  dial: Dial | null;
  /** Whether the look fills its pictures (`Look.fills`): a database then has a light top of its own colour (`lid`). */
  filled: boolean;
};

/**
 * Who a mark is drawn by: the box's own marker, the black one, the highlight's, the board's white, a grey, the red of
 * failure, the colour of the count that is running on the box (a stopwatch's dial), and the light top of a database.
 */
export type Ink = 'box' | 'text' | 'glow' | 'panel' | 'neutral' | 'fail' | 'dial' | 'lid';
/** A filled shape: the board's white with `share` of an ink mixed in. */
export type Fill = {ink: Ink; share: number};

export type Mark =
  | {
      kind: 'line';
      points: Point[];
      closed?: boolean;
      /** Width, as a share of the marker's. */
      width: number;
      ink?: Ink;
      opacity?: number;
      fill?: Fill;
      /** Left out whole rather than cut short where it would come near the text. */
      whole?: boolean;
      /** Not kept clear of the text: drawn under it, as a wash is. */
      free?: boolean;
      /** How far its points waver on every boil, px. */
      jitter?: number;
      /** Drawn through its points as they are, corners and all, rather than smoothly. */
      sharp?: boolean;
    }
  | {kind: 'dot'; c: Point; r: number; ink?: Ink; hollow?: boolean; opacity?: number; free?: boolean};

/** A part of the box: where the ring of a hit is scribbled. */
export type Region = {x: number; y: number; w: number; h: number};

export type SymbolDef = {
  /** Whether the symbol can be drawn in this box at all; where it cannot, the box is drawn as the whiteboard's plain box. */
  fits?: (c: SymbolContext) => boolean;
  outline: (c: SymbolContext, inset: number) => RimPoint[];
  /** Drawn first, behind the wash: what stands behind the symbol (the envelopes at the back of a queue). */
  behind?: (c: SymbolContext) => Mark[];
  under?: (c: SymbolContext) => Mark[];
  marks?: (c: SymbolContext) => Mark[];
  ring?: (c: SymbolContext) => Region;
  /**
   * The top left corner of the part of the symbol a changed value is flicked into, when that is not the corner of the
   * whole outline: the cabinet of a tower, under its mast. Left out, the corner of the outline (`flickCorner`).
   */
  corner?: (c: SymbolContext) => Point;
  /** A character: drawn alive by Person.tsx (a person) over its outline; never scribbled out, it looks worried instead. */
  character?: 'person';
};

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** The four corners of a rectangle, clockwise from the top left, all rounded by `r`. */
const rr = (x0: number, y0: number, x1: number, y1: number, r: number): Corner[] => [
  {x: x0, y: y0, r},
  {x: x1, y: y0, r},
  {x: x1, y: y1, r},
  {x: x0, y: y1, r},
];

/** Points along an ellipse from `from` to `to`, both ends included. */
const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, count = 14): Point[] => [
  ...ellipseArc(cx, cy, rx, ry, from, to, count).map(({x, y}) => ({x, y})),
  {x: cx + rx * Math.cos(to), y: cy + ry * Math.sin(to)},
];

/** How low a mark above the text may reach, and how high one under it may start, keeping `CLEAR` and the marker's half width. */
const aboveText = (c: SymbolContext, extra = 2): number => c.top - CLEAR - c.border / 2 - extra;
const belowText = (c: SymbolContext, extra = 2): number => c.bottom + CLEAR + c.border / 2 + extra;

/**
 * How far from the line of its outline (the first pass's) the points of a mark that stands free inside a symbol keep:
 * `CLEAR` px of clean board from wherever either pass can reach (`passReach`), besides its own half width (`width` is a
 * share of the marker's) and as far as it wavers on a boil (`jitter`, as the mark has it). A chip's cores, a
 * stopwatch's dial, the racks in a data center's window, a router's puck and ports and what a phone's screen shows keep
 * it, so that no pass ever runs into them, whatever the box's seed or the boil.
 */
export const standOff = (c: SymbolContext, width: number, jitter: number): number => passReach(c.border) + CLEAR + (c.border * width) / 2 + WAVER_REACH * jitter;

/** The middle of the room above the text, and how tall that room is (from the first pass down). */
const headroom = (c: SymbolContext): {top: number; bottom: number; height: number} => {
  const top = c.inset + c.border / 2 + 1;
  const bottom = aboveText(c);
  return {top, bottom, height: Math.max(0, bottom - top)};
};

/** The emblem's square, or a square in the room above the text when NodeCard keeps none. */
const emblemOf = (c: SymbolContext): Box | null => {
  if (c.emblem && c.emblem.w > 0) return c.emblem;
  const room = headroom(c);
  if (room.height < 14) return null;
  return {cx: c.w / 2, cy: (room.top + room.bottom) / 2, w: room.height, h: room.height};
};

// ---------------------------------------------------------------------------------------------------------------
// Things that hold data
// ---------------------------------------------------------------------------------------------------------------

/** Half the height of the lid of a database: as much as the room above its label allows, a tenth of the box at most. */
const lidOf = (c: SymbolContext): number => clamp(Math.min(0.105 * c.h, (aboveText(c, 1) - c.inset) / 2), 5, 24);

const database: SymbolDef = {
  outline: (c, i) => cylinderRim(i, i, c.w - i, c.h - i, lidOf(c)),
  under: (c) => {
    const ry = lidOf(c);
    const i = c.inset;
    // The lid is a disc of its own: a little more of the box's colour than the drum under it, or, on a filled drum,
    // the look's lighter top.
    return [{kind: 'line', points: arc(c.w / 2, i + ry, c.w / 2 - i - 1, ry - 1, 0, 2 * Math.PI, 28), closed: true, width: 0, fill: c.filled ? {ink: 'lid', share: 1} : {ink: 'box', share: 0.2}, free: true}];
  },
  marks: (c) => {
    const ry = lidOf(c);
    const i = c.inset;
    const rx = c.w / 2 - i;
    const lip = c.inset + ry;
    const marks: Mark[] = [{kind: 'line', points: arc(c.w / 2, lip, rx, ry, 0, Math.PI), width: 1, whole: true}];
    // Discs stacked under the lid, wherever one fits clear of the label: the drum of a database.
    const gap = Math.max(2 * ry + 5, 0.17 * c.h);
    for (let y = lip + gap; y + ry < c.h - i - ry - 3; y += gap) marks.push({kind: 'line', points: arc(c.w / 2, y, rx, ry, 0, Math.PI), width: 0.6, whole: true});
    return marks;
  },
  ring: (c) => {
    const top = c.inset + 2 * lidOf(c) - 2;
    return {x: 0, y: top, w: c.w, h: c.h - top};
  },
};

/** The units of a rack above its label (and one under it when there is room): where their seams run. */
const rackUnits = (c: SymbolContext): {above: number[]; below: number | null} => {
  const limit = aboveText(c, 1);
  const room = limit - c.inset;
  const above: number[] = [];
  if (room >= 15) {
    const count = Math.max(1, Math.round(room / 30));
    for (let k = 1; k <= count; k++) above.push(c.inset + (room * k) / count);
  }
  const start = belowText(c, 1);
  return {above, below: c.h - c.inset - start >= 15 ? start : null};
};

const server: SymbolDef = {
  outline: (c, i) => polygonRim(rr(i, i, c.w - i, c.h - i, c.radius * 0.42)),
  marks: (c) => {
    const {above, below} = rackUnits(c);
    const i = c.inset;
    const marks: Mark[] = [];
    // Its lights: the first is on while it is powered; the second flickers while it works on a message.
    const working = Math.max(c.activity.busy, c.activity.sending, c.activity.receiving) > 0.3;
    const flicker = working && Math.floor(c.t / 4) % 2 === 0;
    const unit = (y0: number, y1: number): void => {
      const mid = (y0 + y1) / 2;
      const r = clamp((y1 - y0) * 0.12, 2, 4.4);
      marks.push({kind: 'dot', c: {x: i + 12 + r, y: mid}, r, ink: 'box'});
      marks.push({kind: 'dot', c: {x: i + 12 + 4 * r, y: mid}, r, ink: flicker ? 'glow' : 'box', hollow: !flicker});
      marks.push({kind: 'line', points: [{x: c.w - i - Math.max(34, c.w * 0.34), y: mid}, {x: c.w - i - 13, y: mid}], width: 0.75, whole: true});
    };
    let top = i;
    for (const y of above) {
      unit(top, y);
      marks.push({kind: 'line', points: [{x: i + 1, y}, {x: c.w - i - 1, y}], width: 0.7, whole: true});
      top = y;
    }
    if (below !== null) {
      marks.push({kind: 'line', points: [{x: i + 1, y: below}, {x: c.w - i - 1, y: below}], width: 0.7, whole: true});
      unit(below, c.h - i);
    }
    return marks;
  },
  ring: (c) => {
    const {above} = rackUnits(c);
    const top = above.length ? above[above.length - 1]! - 3 : 0;
    return {x: 0, y: top, w: c.w, h: c.h - top};
  },
};

/** The folder: how tall its tab is, and where the top of its front cover runs. */
const folderOf = (c: SymbolContext): {tab: number; front: number} => {
  const tab = clamp(0.09 * c.h, 7, 16);
  const front = Math.max(c.inset + tab + 4, aboveText(c, 1));
  return {tab, front};
};

const storage: SymbolDef = {
  outline: (c, i) => {
    const {tab} = folderOf(c);
    const tabW = 0.3 * c.w;
    return polygonRim([
      {x: i, y: i, r: 4},
      {x: c.inset + tabW, y: i, r: 3},
      {x: c.inset + tabW + tab * 0.9, y: c.inset + tab + (i - c.inset), r: 3},
      {x: c.w - i, y: c.inset + tab + (i - c.inset), r: 6},
      {x: c.w - i, y: c.h - i, r: 6},
      {x: i, y: c.h - i, r: 6},
    ]);
  },
  under: (c) => {
    const {tab, front} = folderOf(c);
    const i = c.inset;
    const marks: Mark[] = [];
    // Sheets of paper standing in the folder, between its back and its front cover, with lines written on them.
    if (front - (i + tab) >= 7) {
      const sheets = [
        {x0: c.w * 0.13, x1: c.w * 0.56, top: i + tab + 2.5},
        {x0: c.w * 0.38, x1: c.w * 0.82, top: i + tab + Math.min(7, (front - i - tab) * 0.3)},
      ];
      for (const sheet of sheets) {
        marks.push({kind: 'line', points: [{x: sheet.x0, y: front}, {x: sheet.x0 + 1, y: sheet.top}, {x: sheet.x1, y: sheet.top - 0.5}, {x: sheet.x1 + 1, y: front}], width: 0.5, fill: {ink: 'panel', share: 0}, free: true, sharp: true, jitter: 0.3});
        for (let y = sheet.top + 7; y < front - 3; y += 7) marks.push({kind: 'line', points: [{x: sheet.x0 + 7, y}, {x: sheet.x1 - 9, y: y + 0.4}], width: 0.35, opacity: 0.6, free: true, jitter: 0.2});
      }
    }
    // The front cover: a little more colour on it than on the back.
    marks.push({kind: 'line', points: [{x: i + 3, y: front}, {x: c.w - i - 3, y: front}, {x: c.w - i - 3, y: c.h - i - 3}, {x: i + 3, y: c.h - i - 3}], closed: true, width: 0, fill: {ink: 'box', share: 0.17}, free: true, sharp: true, jitter: 0.6});
    return marks;
  },
  marks: (c) => {
    const {front} = folderOf(c);
    const i = c.inset;
    // The top edge of the front cover.
    return [{kind: 'line', points: [{x: i + 1, y: front + 1}, {x: c.w / 2, y: front}, {x: c.w - i - 1, y: front - 0.5}], width: 0.9}];
  },
  ring: (c) => {
    const {front} = folderOf(c);
    return {x: 0, y: front - 3, w: c.w, h: c.h - front + 3};
  },
};

/** How far the dog-ear of a page is folded. */
const earOf = (c: SymbolContext): number => clamp(0.2 * c.h, 14, 34);

const file: SymbolDef = {
  outline: (c, i) => {
    const f = earOf(c);
    return polygonRim([
      {x: i, y: i, r: 4},
      {x: c.w - c.inset - f, y: i, r: 2},
      {x: c.w - i, y: c.inset + f, r: 2},
      {x: c.w - i, y: c.h - i, r: 4},
      {x: i, y: c.h - i, r: 4},
    ]);
  },
  marks: (c) => {
    const f = earOf(c);
    const i = c.inset;
    const corner = {x: c.w - i - f + 2, y: i + f - 2};
    const marks: Mark[] = [
      {kind: 'line', points: [{x: c.w - i - f, y: i}, corner, {x: c.w - i, y: i + f}], closed: true, width: 0.8, fill: {ink: 'box', share: 0.28}, sharp: true, jitter: 0.4},
    ];
    // Lines of writing on the page, above its title.
    const lowest = aboveText(c, 1);
    const lengths = [0.5, 0.36, 0.44, 0.3, 0.48];
    for (let k = 0, y = i + 11; k < 5 && y <= lowest; k++, y += 9) {
      const end = Math.min(c.w * (0.18 + lengths[k]!), y < i + f + 5 ? c.w - i - f - 9 : c.w - i - 14);
      marks.push({kind: 'line', points: [{x: c.w * 0.18, y}, {x: end, y: y + 0.6}], width: 0.55, ink: 'box', opacity: 0.75, whole: true});
    }
    return marks;
  },
};

/** How far each envelope of a queue sits behind the one in front of it. */
const stepOf = (c: SymbolContext): number => clamp(0.03 * c.w, 5, 9);

const queue: SymbolDef = {
  outline: (c, i) => {
    const d = stepOf(c);
    return polygonRim(rr(i, c.inset + 2 * d + (i - c.inset), c.w - c.inset - 2 * d - (i - c.inset), c.h - i, 5));
  },
  behind: (c) => {
    const d = stepOf(c);
    const i = c.inset;
    // The two envelopes behind, each showing its top and its right edge: paper under the front one, an edge kept clear of the text.
    const behind = (k: number): Mark[] => {
      const points = [
        {x: i + k * d, y: i + 2 * d + 2},
        {x: i + k * d, y: i + (2 - k) * d},
        {x: c.w - i - (2 - k) * d, y: i + (2 - k) * d},
        {x: c.w - i - (2 - k) * d, y: c.h - i - k * d},
        {x: c.w - i - 2 * d - 2, y: c.h - i - k * d},
      ];
      return [
        {kind: 'line', points, width: 0, fill: {ink: 'box', share: 0.05 + 0.03 * k}, free: true, sharp: true, jitter: 0.5},
        {kind: 'line', points, width: 0.85, sharp: true, jitter: 0.5},
      ];
    };
    return [...behind(2), ...behind(1)];
  },
  marks: (c) => {
    const d = stepOf(c);
    const i = c.inset;
    const top = i + 2 * d;
    const right = c.w - i - 2 * d;
    const flap = Math.min(top + 0.42 * (c.h - i - top), aboveText(c, 2));
    if (flap - top < 7) return [];
    // The flap of the front envelope.
    return [{kind: 'line', points: [{x: i + 6, y: top + 4}, {x: (i + right) / 2, y: flap}, {x: right - 6, y: top + 4}], width: 0.8, whole: true}];
  },
  ring: (c) => {
    const d = stepOf(c);
    return {x: 0, y: 2 * d, w: c.w - 2 * d, h: c.h - 2 * d};
  },
};

/** A memory module: how tall its row of contacts is along its top edge (0 when there is no room) and where its notch is. */
const moduleOf = (c: SymbolContext): {pins: number; notch: number | null} => {
  const pins = clamp(0.06 * c.h, 5, 10);
  const room = aboveText(c, 1) - c.inset;
  if (room < pins + 10) return {pins: 0, notch: null};
  return {pins, notch: room >= pins + 14 ? c.w * 0.4 : null};
};

/** A bolt of lightning filling the square `e`, as points on the icon's 48 grid. */
const bolt = (e: Box, share = 0.8): Point[] => {
  const k = (e.w * share) / 48;
  const x0 = e.cx - 24 * k;
  const y0 = e.cy - 24 * k;
  return [[27, 4], [11, 27], [22, 27], [20, 44], [37, 20], [25, 20]].map(([x, y]) => ({x: x0 + x! * k, y: y0 + y! * k}));
};

const cache: SymbolDef = {
  outline: (c, i) => {
    const {pins, notch} = moduleOf(c);
    const top = c.inset + pins + (i - c.inset);
    if (notch === null) return polygonRim(rr(i, top, c.w - i, c.h - i, 4));
    return polygonRim([
      {x: i, y: top, r: 4},
      {x: notch - 6, y: top, r: 1},
      {x: notch - 4, y: top + 6, r: 2},
      {x: notch + 4, y: top + 6, r: 2},
      {x: notch + 6, y: top, r: 1},
      {x: c.w - i, y: top, r: 4},
      {x: c.w - i, y: c.h - i, r: 4},
      {x: i, y: c.h - i, r: 4},
    ]);
  },
  marks: (c) => {
    const {pins, notch} = moduleOf(c);
    const i = c.inset;
    const marks: Mark[] = [];
    // Its gold contacts along the top edge.
    if (pins > 0) {
      for (let x = i + 10; x <= c.w - i - 10; x += 8) {
        if (notch !== null && Math.abs(x - notch) < 9) continue;
        marks.push({kind: 'line', points: [{x, y: i - 0.5}, {x, y: i + pins - 1.5}], width: 0.55, whole: true, jitter: 0.2});
      }
    }
    // A bolt of lightning on it: memory that is quick to read.
    const e = emblemOf(c);
    if (e) marks.push({kind: 'line', points: bolt(e, 0.74), closed: true, width: 0.7, fill: {ink: 'box', share: 0.75}, whole: true, sharp: true, jitter: 0.4});
    return marks;
  },
  ring: (c) => {
    const {pins} = moduleOf(c);
    return {x: 0, y: pins, w: c.w, h: c.h - pins};
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Machines and devices
// ---------------------------------------------------------------------------------------------------------------

/** A laptop: how far its screen is set in from the sides of its base, and where its hinge runs, under the text. */
const laptopOf = (c: SymbolContext): {side: number; hinge: number} => {
  const side = clamp(0.05 * c.w, 7, 16);
  const base = clamp(0.07 * c.h, 6, 14);
  const hinge = Math.min(c.h - c.inset - 4.5, Math.max(belowText(c, 1), c.h - c.inset - base));
  return {side, hinge};
};

/** Three dots that bounce one after another while it writes (`strength` 0 to 1), in the square `e`. */
const typing = (e: Box, t: number, strength: number): Mark[] =>
  strength < 0.05
    ? []
    : [0, 1, 2].map((k) => ({
        kind: 'dot' as const,
        c: {x: e.cx + (k - 1) * e.w * 0.17, y: e.cy + e.h * 0.08 - Math.max(0, Math.sin((t / 16) * Math.PI * 2 - k * 0.9)) * e.h * 0.09},
        r: clamp(e.w * 0.055, 2, 4.4),
        ink: 'box' as const,
        opacity: strength,
      }));

/** A small window of an app in the square `e`: its frame, its title bar and the three buttons on it. */
const appWindow = (e: Box): Mark[] => {
  const [x0, x1] = [e.cx - e.w * 0.46, e.cx + e.w * 0.46];
  const [y0, y1] = [e.cy - e.h * 0.32, e.cy + e.h * 0.34];
  const bar = y0 + (y1 - y0) * 0.27;
  const r = clamp(e.w * 0.035, 1.4, 2.6);
  return [
    {kind: 'line', points: [{x: x0, y: y0}, {x: x1, y: y0}, {x: x1, y: y1}, {x: x0, y: y1}], closed: true, width: 0.7, fill: {ink: 'panel', share: 0}, whole: true, sharp: true, jitter: 0.3},
    {kind: 'line', points: [{x: x0, y: bar}, {x: x1, y: bar}], width: 0.55, whole: true, jitter: 0.2},
    ...[0, 1, 2].map((k): Mark => ({kind: 'dot', c: {x: x0 + 2.2 * r + k * 2.6 * r, y: (y0 + bar) / 2}, r, ink: 'box', hollow: k > 0})),
  ];
};

const client: SymbolDef = {
  outline: (c, i) => {
    const {side, hinge} = laptopOf(c);
    const d = i - c.inset;
    return polygonRim([
      {x: i + side, y: i, r: c.radius * 0.5},
      {x: c.w - i - side, y: i, r: c.radius * 0.5},
      {x: c.w - i - side, y: hinge - d, r: 1},
      {x: c.w - i - side * 0.5, y: hinge - d + 1, r: 1.5},
      {x: c.w - i, y: c.h - i, r: 2.5},
      {x: i, y: c.h - i, r: 2.5},
      {x: i + side * 0.5, y: hinge - d + 1, r: 1.5},
      {x: i + side, y: hinge - d, r: 1},
    ]);
  },
  marks: (c) => {
    const {side, hinge} = laptopOf(c);
    const i = c.inset;
    const marks: Mark[] = [
      // The bottom of its screen, over the keyboard.
      {kind: 'line', points: [{x: i + side + 1, y: hinge}, {x: c.w - i - side - 1, y: hinge}], width: 0.7, whole: true},
      // The camera over the screen.
      {kind: 'dot', c: {x: c.w / 2, y: i + 5}, r: 1.5, ink: 'box'},
    ];
    // An app's window on its screen; while it writes, three dots bounce in it.
    const e = emblemOf(c);
    if (e) {
      marks.push(...appWindow(e));
      marks.push(...typing({...e, cy: e.cy + e.h * 0.08}, c.t, c.activity.sending));
    }
    return marks;
  },
  ring: (c) => {
    const {side, hinge} = laptopOf(c);
    return {x: side, y: 0, w: c.w - 2 * side, h: hinge + 2};
  },
};

const mobile: SymbolDef = {
  outline: (c, i) => polygonRim(rr(i, i, c.w - i, c.h - i, Math.min(0.3 * c.h, 32) - (i - c.inset) * 0.6)),
  marks: (c) => {
    const i = c.inset;
    const half = c.h * 0.11;
    return [
      // A phone held sideways: its camera at one end, the bar you swipe at the other, two buttons on its edge.
      {kind: 'dot', c: {x: i + 10, y: c.h / 2}, r: clamp(0.02 * c.h, 1.8, 3.2), ink: 'box', free: false},
      {kind: 'line', points: [{x: c.w - i - 10, y: c.h / 2 - half}, {x: c.w - i - 10, y: c.h / 2 + half}], width: 0.9, whole: true},
      {kind: 'line', points: [{x: c.w * 0.2, y: i - 2.4}, {x: c.w * 0.27, y: i - 2.4}], width: 1.05, whole: true, jitter: 0.2},
      {kind: 'line', points: [{x: c.w * 0.3, y: i - 2.4}, {x: c.w * 0.37, y: i - 2.4}], width: 1.05, whole: true, jitter: 0.2},
      // The edges of its screen at both ends, where the text leaves room for them.
      {kind: 'line', points: [{x: i + 18, y: i + 7}, {x: i + 18, y: c.h - i - 7}], width: 0.55, whole: true},
      {kind: 'line', points: [{x: c.w - i - 18, y: i + 7}, {x: c.w - i - 18, y: c.h - i - 7}], width: 0.55, whole: true},
      ...(c.board ? phoneScreen(c, emblemOf(c)) : appGrid(emblemOf(c))),
    ];
  },
};

/** How a phone's spinner turns: eight dots, one lit, the next every this many frames. */
export const SPINNER = {dots: 8, step: 4} as const;

/**
 * What a phone's screen shows, on the board of a 3-minute Short, for what the phone is doing: a chat bubble with
 * three bouncing dots while it sends, a spinner while it waits for an answer, the bubble with a tick when an answer it
 * waited for comes in (`happy`), and its apps otherwise. What it shows keeps clear of both passes round the phone
 * (`standOff`): a phone too small for that shows its apps, as it does at rest.
 */
function phoneScreen(c: SymbolContext, e: Box | null): Mark[] {
  if (!e) return [];
  const a = c.activity;
  if (a.sending > 0.3 || a.happy > 0.3) {
    const [x0, x1] = [e.cx - e.w * 0.42, e.cx + e.w * 0.42];
    const [y0, y1] = [e.cy - e.h * 0.3, e.cy + e.h * 0.2];
    if (y0 < c.inset + standOff(c, 0.7, 0.25)) return appGrid(e);
    const r = Math.min(6, (y1 - y0) * 0.3);
    const bubble: Point[] = [
      ...arc(x0 + r, y0 + r, r, r, Math.PI, 1.5 * Math.PI, 4),
      ...arc(x1 - r, y0 + r, r, r, 1.5 * Math.PI, 2 * Math.PI, 4),
      ...arc(x1 - r, y1 - r, r, r, 0, 0.5 * Math.PI, 4),
      // The tail, down at the bottom left.
      {x: x0 + e.w * 0.3, y: y1},
      {x: x0 + e.w * 0.12, y: y1 + e.h * 0.16},
      {x: x0 + e.w * 0.14, y: y1},
      ...arc(x0 + r, y1 - r, r, r, 0.5 * Math.PI, Math.PI, 4),
    ];
    const marks: Mark[] = [{kind: 'line', points: bubble, closed: true, width: 0.7, fill: {ink: 'panel', share: 0}, whole: true, jitter: 0.25}];
    const inside = {cx: e.cx, cy: (y0 + y1) / 2, w: e.w * 0.84, h: y1 - y0};
    if (a.sending > 0.3) return [...marks, ...typing({...inside, cy: inside.cy - inside.h * 0.08}, c.t, a.sending)];
    // The answer it waited for: a tick in the bubble.
    const k = Math.min(inside.w, inside.h) * 0.32;
    marks.push({kind: 'line', points: [{x: inside.cx - k, y: inside.cy}, {x: inside.cx - k * 0.3, y: inside.cy + k * 0.7}, {x: inside.cx + k, y: inside.cy - k * 0.7}], width: 0.9, ink: 'glow', whole: true, sharp: true, jitter: 0.15});
    return marks;
  }
  if (a.waiting > 0.3) {
    const r = e.w * 0.28;
    const dot = clamp(e.w * 0.045, 1.6, 3.4);
    // A dot's ring is half the marker wide.
    if (e.cy - r - dot < c.inset + standOff(c, 0.5, 0.3)) return appGrid(e);
    const lit = Math.floor(c.t / SPINNER.step) % SPINNER.dots;
    return Array.from({length: SPINNER.dots}, (_, k): Mark => {
      const angle = (k / SPINNER.dots) * 2 * Math.PI - Math.PI / 2;
      return {kind: 'dot', c: {x: e.cx + Math.cos(angle) * r, y: e.cy + Math.sin(angle) * r}, r: dot, ink: k === lit ? 'glow' : 'box', hollow: k !== lit, opacity: a.waiting};
    });
  }
  return appGrid(e);
}

/** Apps on a phone's screen, in the square `e`: two rows of three. */
function appGrid(e: Box | null): Mark[] {
  if (!e) return [];
  const size = e.w * 0.2;
  const gap = e.w * 0.09;
  const marks: Mark[] = [];
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 3; col++) {
      const x = e.cx + (col - 1) * (size + gap) - size / 2;
      const y = e.cy + (row - 0.5) * (size + gap) - size / 2;
      marks.push({kind: 'line', points: [{x, y}, {x: x + size, y}, {x: x + size, y: y + size}, {x, y: y + size}], closed: true, width: 0.5, fill: {ink: 'box', share: (row + col) % 2 === 0 ? 0.45 : 0.25}, whole: true, sharp: true, jitter: 0.2});
    }
  return marks;
}

/** The plug of a USB-C cable: how tall its metal tip is, how wide, and where its body starts. */
const plugOf = (c: SymbolContext): {tipH: number; tipW: number; body: number} => {
  const room = aboveText(c, 2) - c.inset;
  const tipH = clamp(Math.min(0.62 * room, 0.27 * c.w), 9, 60);
  const tipW = clamp(2.6 * tipH, 0.3 * c.w, 0.62 * c.w);
  return {tipH, tipW, body: c.inset + tipH - 2};
};

const mcp: SymbolDef = {
  outline: (c, i) => {
    const {body} = plugOf(c);
    return polygonRim(rr(i, body + (i - c.inset), c.w - i, c.h - i, c.radius * 0.8));
  },
  marks: (c) => {
    const {tipH, tipW, body} = plugOf(c);
    const i = c.inset;
    const x0 = c.w / 2 - tipW / 2;
    const y0 = i;
    const y1 = body + 3;
    const r = (y1 - y0) / 2;
    // The metal tip, round at both ends, standing on the body; its tongue of contacts lights while a message goes through.
    const pill = (left: number, top: number, right: number, bottom: number): Point[] => {
      const rad = (bottom - top) / 2;
      return [...arc(left + rad, top + rad, rad, rad, Math.PI / 2, 1.5 * Math.PI, 8), ...arc(right - rad, top + rad, rad, rad, -Math.PI / 2, Math.PI / 2, 8)];
    };
    const live = Math.max(c.activity.sending, c.activity.receiving);
    const tongue = {left: c.w / 2 - tipW * 0.3, right: c.w / 2 + tipW * 0.3, top: y0 + (y1 - y0) * 0.34, bottom: y1 - (y1 - y0) * 0.34};
    const marks: Mark[] = [
      {kind: 'line', points: pill(x0, y0, x0 + tipW, y1), closed: true, width: 1, fill: {ink: 'neutral', share: 0.14}},
      {kind: 'line', points: pill(tongue.left, tongue.top, tongue.right, tongue.bottom), closed: true, width: 0.55, fill: {ink: live > 0.3 ? 'glow' : 'box', share: live > 0.3 ? 0.55 : 0.3}},
    ];
    if (r > 6) {
      const count = Math.max(3, Math.floor((tongue.right - tongue.left - tipH * 0.4) / 9));
      for (let k = 0; k < count; k++) {
        const x = tongue.left + tipH * 0.2 + ((tongue.right - tongue.left - tipH * 0.4) * (k + 0.5)) / count;
        marks.push({kind: 'line', points: [{x, y: tongue.top + 1.5}, {x, y: tongue.bottom - 1.5}], width: 0.4, ink: live > 0.3 ? 'glow' : 'box', jitter: 0.1});
      }
    }
    return marks;
  },
  ring: (c) => {
    const {body} = plugOf(c);
    return {x: 0, y: body - 2, w: c.w, h: c.h - body + 2};
  },
};

/** The blades of a power plug: how long and how wide, how far each is from the middle, and where its body starts. */
const bladesOf = (c: SymbolContext): {long: number; wide: number; apart: number; body: number} => {
  const room = aboveText(c, 2) - c.inset;
  const long = clamp(Math.min(0.66 * room, 0.3 * c.w), 10, 62);
  const wide = clamp(0.38 * long, 6, 20);
  const apart = clamp(0.17 * c.w, wide, 0.25 * c.w);
  return {long, wide, apart, body: c.inset + long - 2};
};

/** A power plug (`art: plug`, style 2): two blades on a body whose shoulders come in towards them. */
const plug: SymbolDef = {
  outline: (c, i) => {
    const {body} = bladesOf(c);
    const top = body + (i - c.inset);
    const lean = Math.max(0, Math.min(c.w * 0.1, (c.h - top) * 0.18));
    return polygonRim([
      {x: i + lean, y: top, r: c.radius * 0.6},
      {x: c.w - i - lean, y: top, r: c.radius * 0.6},
      {x: c.w - i, y: top + lean * 1.4, r: c.radius * 0.6},
      {x: c.w - i, y: c.h - i, r: c.radius * 1.3},
      {x: i, y: c.h - i, r: c.radius * 1.3},
      {x: i, y: top + lean * 1.4, r: c.radius * 0.6},
    ]);
  },
  marks: (c) => {
    const {wide, apart, body} = bladesOf(c);
    const marks: Mark[] = [];
    for (const side of [-1, 1]) {
      const x = c.w / 2 + side * apart;
      const [y0, y1] = [c.inset, body + 3];
      // A blade, its corners cut at the tip, with the hole a plug's blade has near it.
      const blade = [
        {x: x - wide / 2, y: y1},
        {x: x - wide / 2, y: y0 + wide * 0.4},
        {x: x - wide * 0.2, y: y0},
        {x: x + wide * 0.2, y: y0},
        {x: x + wide / 2, y: y0 + wide * 0.4},
        {x: x + wide / 2, y: y1},
      ];
      marks.push({kind: 'line', points: blade, closed: true, width: 0.7, fill: {ink: 'neutral', share: 0.14}, sharp: true, jitter: 0.3});
      if (wide > 9 && y1 - y0 > wide * 1.6) marks.push({kind: 'dot', c: {x, y: y0 + wide * 0.95}, r: wide * 0.17, ink: 'box', hollow: true});
    }
    return marks;
  },
  ring: (c) => {
    const {body} = bladesOf(c);
    return {x: 0, y: body - 2, w: c.w, h: c.h - body + 2};
  },
};

/** A barrel plug: how long its round pin is, how wide, and where its body starts. */
const barrelOf = (c: SymbolContext): {long: number; wide: number; body: number} => {
  const room = aboveText(c, 2) - c.inset;
  const long = clamp(Math.min(0.7 * room, 0.34 * c.w), 12, 66);
  const wide = clamp(0.34 * long, 8, 22);
  return {long, wide, body: c.inset + long - 2};
};

/** A barrel plug (`art: barrel`, style 2): a round pin with a hole in its tip and a groove round it, on its body. */
const barrel: SymbolDef = {
  outline: (c, i) => {
    const {body} = barrelOf(c);
    return polygonRim(rr(i, body + (i - c.inset), c.w - i, c.h - i, c.radius * 1.6));
  },
  marks: (c) => {
    const {long, wide, body} = barrelOf(c);
    const [x0, x1, y0, y1] = [c.w / 2 - wide / 2, c.w / 2 + wide / 2, c.inset, body + 3];
    const tip = [{x: x0, y: y1}, {x: x0, y: y0 + wide / 2}, ...arc(c.w / 2, y0 + wide / 2, wide / 2, wide / 2, Math.PI, 2 * Math.PI, 10), {x: x1, y: y1}];
    const marks: Mark[] = [{kind: 'line', points: tip, closed: true, width: 0.7, fill: {ink: 'neutral', share: 0.14}, jitter: 0.3}];
    marks.push({kind: 'dot', c: {x: c.w / 2, y: y0 + wide * 0.55}, r: wide * 0.2, ink: 'box', hollow: true});
    for (const at of [0.5, 0.68]) marks.push({kind: 'line', points: [{x: x0, y: y0 + long * at}, {x: x1, y: y0 + long * at}], width: 0.5, ink: 'box', jitter: 0.2});
    return marks;
  },
  ring: (c) => {
    const {body} = barrelOf(c);
    return {x: 0, y: body - 2, w: c.w, h: c.h - body + 2};
  },
};

/** A wide flat plug, as old phones had: how tall its tongue is, how wide, and where its body starts. */
const wideOf = (c: SymbolContext): {tall: number; broad: number; body: number} => {
  const room = aboveText(c, 2) - c.inset;
  const tall = clamp(Math.min(0.5 * room, 0.16 * c.w), 9, 36);
  const broad = clamp(0.74 * c.w, 30, c.w - 2 * c.inset - 6);
  return {tall, broad, body: c.inset + tall - 2};
};

/** A wide flat plug (`art: wide`, style 2): a broad tongue with a row of contacts, on its body. */
const wide: SymbolDef = {
  outline: (c, i) => {
    const {body} = wideOf(c);
    return polygonRim(rr(i, body + (i - c.inset), c.w - i, c.h - i, c.radius * 0.6));
  },
  marks: (c) => {
    const {tall, broad, body} = wideOf(c);
    const [x0, x1, y0, y1] = [c.w / 2 - broad / 2, c.w / 2 + broad / 2, c.inset, body + 3];
    const marks: Mark[] = [{kind: 'line', points: [{x: x0, y: y1}, {x: x0 + 3, y: y0}, {x: x1 - 3, y: y0}, {x: x1, y: y1}], closed: true, width: 0.7, fill: {ink: 'neutral', share: 0.14}, sharp: true, jitter: 0.3}];
    const count = Math.max(5, Math.floor((broad - 12) / 11));
    for (let k = 0; k < count; k++) {
      const x = x0 + 6 + ((broad - 12) * (k + 0.5)) / count;
      marks.push({kind: 'line', points: [{x, y: y0 + tall * 0.34}, {x, y: y0 + tall * 0.72}], width: 0.45, ink: 'box', jitter: 0.1});
    }
    return marks;
  },
  ring: (c) => {
    const {body} = wideOf(c);
    return {x: 0, y: body - 2, w: c.w, h: c.h - body + 2};
  },
};

/** A shop front: how deep its awning is. */
const awningOf = (c: SymbolContext): number => c.inset + clamp(Math.min(aboveText(c, 2) - c.inset, 0.3 * c.h), 14, 56);

/** A shop (`art: shop`, style 2): a front with a scalloped, striped awning over it. */
const shop: SymbolDef = {
  outline: (c, i) => {
    const top = awningOf(c) - 4;
    return polygonRim(rr(i + 6, top + (i - c.inset), c.w - i - 6, c.h - i, c.radius * 0.6));
  },
  marks: (c) => {
    const foot = awningOf(c);
    const [x0, x1, y0] = [c.inset, c.w - c.inset, c.inset];
    const scallops = 5;
    const each = (x1 - x0) / scallops;
    const depth = Math.min(each / 2, (foot - y0) * 0.3);
    const edge = Array.from({length: scallops}, (_, k) => arc(x1 - each * (k + 0.5), foot - depth, each / 2, depth, 0, Math.PI, 8)).flat();
    // The awning stands above the label, which is written over it: none of it is cut away for coming near.
    const marks: Mark[] = [{kind: 'line', points: [{x: x0, y: foot - depth}, {x: x0 + 8, y: y0}, {x: x1 - 8, y: y0}, {x: x1, y: foot - depth}, ...edge], closed: true, width: 0.8, fill: {ink: 'box', share: 0.3}, free: true}];
    for (let k = 1; k < scallops; k++) {
      const x = x0 + each * k;
      marks.push({kind: 'line', points: [{x: x0 + 8 + ((x1 - x0 - 16) * k) / scallops, y: y0}, {x, y: foot - depth}], width: 0.55, ink: 'box', free: true});
    }
    return marks;
  },
  ring: (c) => {
    const top = awningOf(c);
    return {x: 0, y: top - 2, w: c.w, h: c.h - top + 2};
  },
};

/** How long the pins of a chip are, on every side of it. */
const pinOf = (c: SymbolContext): number => clamp(0.04 * Math.min(c.w, c.h) + 2, 5, 9);

/** How far, in radians, the sparkle of a model rocks either way at most: a four-pointed star turned much further reads as an X. */
export const SPARKLE_ROCK = 0.25;

/** A four-pointed star of `size` round `centre`, turned `turn` radians: the sparkle that says "AI". */
const sparkle = (centre: Point, size: number, turn: number): Point[] =>
  Array.from({length: 8}, (_, k) => {
    const a = turn + (k * Math.PI) / 4 - Math.PI / 2;
    const r = k % 2 === 0 ? size : size * 0.3;
    return {x: centre.x + r * Math.cos(a), y: centre.y + r * Math.sin(a)};
  });

const llm: SymbolDef = {
  outline: (c, i) => {
    const pin = pinOf(c);
    return polygonRim(rr(i + pin, i + pin, c.w - i - pin, c.h - i - pin, 6));
  },
  marks: (c) => {
    const pin = pinOf(c);
    const i = c.inset;
    const marks: Mark[] = [];
    // Pins on all four sides: a chip. Where the text makes its edge give way, the pins there are left out.
    const pinLine = (a: Point, b: Point): Mark => ({kind: 'line', points: [a, b], width: 0.6, whole: true, jitter: 0.2});
    for (let x = i + pin + 9; x <= c.w - i - pin - 9; x += 15) {
      marks.push(pinLine({x, y: i}, {x, y: i + pin - 1}));
      marks.push(pinLine({x, y: c.h - i - pin + 1}, {x, y: c.h - i}));
    }
    for (let y = i + pin + 9; y <= c.h - i - pin - 9; y += 15) {
      marks.push(pinLine({x: i, y}, {x: i + pin - 1, y}));
      marks.push(pinLine({x: c.w - i - pin + 1, y}, {x: c.w - i, y}));
    }
    marks.push({kind: 'dot', c: {x: i + pin + 9, y: i + pin + 9}, r: 2.2, ink: 'box', hollow: true});
    // The sparkle of a model: it twinkles while the model works, rocking no more than about 15 degrees either way, so
    // that it never reads as a cross; it glints now and then while it waits.
    const e = emblemOf(c);
    if (e) {
      const working = Math.max(c.activity.busy, c.activity.sending);
      const turn = SPARKLE_ROCK * (0.72 * working * Math.sin(c.t / 9) + 0.28 * Math.sin(c.t / 31 + unit(c.seed, 3) * 6));
      const size = e.w * 0.38 * (1 + 0.1 * working * Math.sin(c.t / 3) + 0.04 * Math.sin(c.t / 23));
      marks.push({kind: 'line', points: sparkle({x: e.cx, y: e.cy}, size, turn), closed: true, width: 0.7, fill: {ink: 'box', share: 0.8}, whole: true, sharp: true, jitter: 0.3});
      if (working > 0.2) {
        for (const side of [-1, 1]) {
          const glint = 0.5 + 0.5 * Math.sin(c.t / 5 + side);
          marks.push({kind: 'line', points: sparkle({x: e.cx + side * e.w * 0.42, y: e.cy - e.h * 0.24}, e.w * 0.1 * glint * working, -turn), closed: true, width: 0.4, fill: {ink: 'box', share: 0.8}, whole: true, sharp: true, jitter: 0.1});
        }
      }
    }
    return marks;
  },
  ring: (c) => {
    const pin = pinOf(c);
    return {x: pin, y: pin, w: c.w - 2 * pin, h: c.h - 2 * pin};
  },
};

/** A robot's head: how tall its antenna is, how far its ears stand out and how tall they are. */
const robotOf = (c: SymbolContext): {antenna: number; ear: number; earH: number; ball: number} => ({
  antenna: clamp(Math.min(0.13 * c.h, (aboveText(c, 2) - c.inset) * 0.5), 8, 24),
  ear: clamp(0.028 * c.w, 5, 9),
  earH: clamp(0.24 * c.h, 16, 46),
  ball: clamp(0.03 * c.h, 3.2, 6.5),
});

const agent: SymbolDef = {
  outline: (c, i) => {
    const {antenna, ear} = robotOf(c);
    return polygonRim(rr(i + ear, c.inset + antenna + (i - c.inset), c.w - i - ear, c.h - i, c.radius * 0.85));
  },
  marks: (c) => {
    const {antenna, ear, earH, ball} = robotOf(c);
    const i = c.inset;
    const head = i + antenna;
    const a = c.activity;
    const marks: Mark[] = [
      {kind: 'line', points: [{x: c.w / 2, y: head}, {x: c.w / 2, y: i + 2 * ball}], width: 0.8},
      // The ball on its antenna lights while it sends or works.
      {kind: 'dot', c: {x: c.w / 2, y: i + ball}, r: ball, ink: (a.sending > 0.3 || a.busy > 0.3) && Math.floor(c.frame / 4) % 2 === 0 ? 'glow' : 'box', hollow: !(a.sending > 0.3 || a.busy > 0.3)},
    ];
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? i - 0.5 : c.w - i - ear - 1.5;
      marks.push({kind: 'line', points: [{x: x0, y: c.h / 2 - earH / 2}, {x: x0 + ear + 2, y: c.h / 2 - earH / 2}, {x: x0 + ear + 2, y: c.h / 2 + earH / 2}, {x: x0, y: c.h / 2 + earH / 2}], closed: true, width: 0.8, fill: {ink: 'box', share: 0.35}, sharp: true, jitter: 0.3});
    }
    // Its eyes, in the room above its label: they look where its message goes, blink, and show what it feels.
    const room = {top: head + c.border + 3, bottom: aboveText(c, 2)};
    const tall = room.bottom - room.top;
    if (tall >= 7) {
      const eyeH = clamp(tall * 0.62, 6, 30);
      const eyeW = clamp(eyeH * 0.8, 6, 24);
      const cy = (room.top + room.bottom) / 2;
      const look = a.toward ? {x: a.toward.x * eyeW * 0.18, y: a.toward.y * eyeH * 0.15} : {x: 0, y: 0};
      // It blinks for two drawings every 118 frames, on twos.
      const blink = (c.t + 2 * Math.floor(unit(c.seed, 5) * 59)) % 118 < 4;
      for (const side of [-1, 1]) {
        const cx = c.w / 2 + side * clamp(c.w * 0.16, eyeW, 60);
        if (a.worried > 0.4) {
          // Crossed eyes: it has failed.
          marks.push({kind: 'line', points: [{x: cx - eyeW / 2, y: cy - eyeH / 3}, {x: cx + eyeW / 2, y: cy + eyeH / 3}], width: 0.9, ink: 'text', whole: true});
          marks.push({kind: 'line', points: [{x: cx + eyeW / 2, y: cy - eyeH / 3}, {x: cx - eyeW / 2, y: cy + eyeH / 3}], width: 0.9, ink: 'text', whole: true});
        } else if (a.happy > 0.4) {
          marks.push({kind: 'line', points: arc(cx, cy + eyeH * 0.15, eyeW / 2, eyeH * 0.4, Math.PI, 2 * Math.PI, 8), width: 1, ink: 'text', whole: true});
        } else if (blink) {
          marks.push({kind: 'line', points: [{x: cx - eyeW / 2, y: cy}, {x: cx + eyeW / 2, y: cy}], width: 0.9, ink: 'text', whole: true});
        } else {
          marks.push({kind: 'line', points: arc(cx, cy, eyeW / 2, eyeH / 2, 0, 2 * Math.PI, 14), closed: true, width: 0.5, ink: 'text', fill: {ink: 'text', share: 1}, whole: true});
          marks.push({kind: 'dot', c: {x: cx + look.x - eyeW * 0.12, y: cy + look.y - eyeH * 0.16}, r: Math.max(1.2, eyeW * 0.16), ink: 'panel'});
        }
      }
    }
    return marks;
  },
  ring: (c) => {
    const {antenna, ear} = robotOf(c);
    return {x: ear, y: antenna, w: c.w - 2 * ear, h: c.h - antenna};
  },
};

/** The handle of a toolbox: how tall it is and how wide. */
const toolboxOf = (c: SymbolContext): {handle: number; half: number; lid: number | null} => {
  const room = aboveText(c, 2) - c.inset;
  const handle = clamp(Math.min(0.15 * c.h, room * 0.55), 8, 26);
  const top = c.inset + handle;
  const lid = top + clamp(0.4 * (room - handle), 5, 24);
  return {handle, half: clamp(0.15 * c.w, 16, 44), lid: lid <= aboveText(c, 1) && room - handle >= 9 ? lid : null};
};

const tool: SymbolDef = {
  outline: (c, i) => {
    const {handle} = toolboxOf(c);
    return polygonRim(rr(i, c.inset + handle + (i - c.inset), c.w - i, c.h - i, 6));
  },
  marks: (c) => {
    const {handle, half, lid} = toolboxOf(c);
    const i = c.inset;
    const top = i + handle;
    // Its handle jiggles while the model calls it.
    const jiggle = c.activity.receiving * Math.sin(c.t * 1.3) * 2.5;
    const r = Math.min(handle * 0.55, half * 0.5);
    const marks: Mark[] = [
      {kind: 'line', points: [{x: c.w / 2 - half + jiggle * 0.3, y: top + 1}, {x: c.w / 2 - half + jiggle, y: i + r}, ...arc(c.w / 2 - half + r + jiggle, i + r, r, r - 1, Math.PI, 1.5 * Math.PI, 4), ...arc(c.w / 2 + half - r + jiggle, i + r, r, r - 1, 1.5 * Math.PI, 2 * Math.PI, 4), {x: c.w / 2 + half + jiggle * 0.3, y: top + 1}], width: 1.15},
    ];
    if (lid !== null) {
      marks.push({kind: 'line', points: [{x: i + 1, y: lid}, {x: c.w - i - 1, y: lid}], width: 0.75, whole: true});
      marks.push({kind: 'line', points: [{x: c.w / 2 - 8, y: lid - 4}, {x: c.w / 2 + 8, y: lid - 4}, {x: c.w / 2 + 8, y: lid + 4}, {x: c.w / 2 - 8, y: lid + 4}], closed: true, width: 0.7, fill: {ink: 'box', share: 0.5}, whole: true, sharp: true, jitter: 0.3});
    }
    return marks;
  },
  ring: (c) => {
    const {handle, lid} = toolboxOf(c);
    const top = (lid ?? c.inset + handle) - 2;
    return {x: 0, y: top, w: c.w, h: c.h - top};
  },
};

/** A tag: how far its pointed end reaches in. */
const tagOf = (c: SymbolContext): number => clamp(0.1 * c.w, 14, 30);

/** A key in the square `e`: its round bow on the left, its blade to the right with two teeth. */
const keyGlyph = (e: Box): Mark[] => {
  const k = e.w / 48;
  const x0 = e.cx - 24 * k;
  const y0 = e.cy - 24 * k;
  const at = (x: number, y: number): Point => ({x: x0 + x * k, y: y0 + y * k});
  return [
    {kind: 'line', points: arc(x0 + 14 * k, y0 + 24 * k, 9 * k, 9 * k, 0, 2 * Math.PI, 14), closed: true, width: 0.9, fill: {ink: 'box', share: 0.3}, whole: true},
    {kind: 'line', points: [at(23, 24), at(44, 24), at(44, 31), at(39, 31), at(39, 27), at(35, 27), at(35, 30)], width: 0.9, whole: true, sharp: true},
  ];
};

const key: SymbolDef = {
  outline: (c, i) => {
    const p = tagOf(c);
    return polygonRim([
      {x: c.inset + p, y: i, r: 4},
      {x: c.w - i, y: i, r: 6},
      {x: c.w - i, y: c.h - i, r: 6},
      {x: c.inset + p, y: c.h - i, r: 4},
      {x: i, y: c.h / 2, r: 4},
    ]);
  },
  marks: (c) => {
    const p = tagOf(c);
    const marks: Mark[] = [{kind: 'line', points: arc(c.inset + p * 0.62, c.h / 2, clamp(0.035 * c.h, 3, 6), clamp(0.035 * c.h, 3, 6), 0, 2 * Math.PI, 10), closed: true, width: 0.75, fill: {ink: 'panel', share: 0}, whole: true}];
    const e = emblemOf(c);
    if (e) marks.push(...keyGlyph({...e, w: e.w * 0.9, h: e.h * 0.9}));
    return marks;
  },
};

/** A padlock: where its body starts, how wide it is, and the width of its shackle. */
const padlockOf = (c: SymbolContext): {body: number; side: number; shackle: number} => {
  const body = Math.max(c.inset + 12, aboveText(c, 3));
  const inner = c.w - 2 * c.inset;
  const width = Math.min(inner, Math.max(c.right - c.left + 2 * (CLEAR + 14), 0.74 * inner));
  const tall = body - c.inset;
  return {body, side: (inner - width) / 2, shackle: clamp(Math.min(0.5 * width, 1.5 * tall), 16, 0.62 * width)};
};

const lock: SymbolDef = {
  outline: (c, i) => {
    const {body, side} = padlockOf(c);
    return polygonRim(rr(c.inset + side + (i - c.inset), body + (i - c.inset), c.w - c.inset - side - (i - c.inset), c.h - i, c.radius * 0.6));
  },
  marks: (c) => {
    const {body, shackle} = padlockOf(c);
    const i = c.inset;
    const half = shackle / 2;
    const rise = Math.min(half, body - i - 2);
    // The shackle: a thick bent bar standing in the body.
    const bar = (inset: number): Point[] => [{x: c.w / 2 - half + inset, y: body + 2}, {x: c.w / 2 - half + inset, y: i + rise + inset * 0.3}, ...arc(c.w / 2, i + rise + inset * 0.3, half - inset, rise - inset * 0.7, Math.PI, 2 * Math.PI, 12), {x: c.w / 2 + half - inset, y: body + 2}];
    return [
      {kind: 'line', points: bar(0), width: 1.25},
      {kind: 'line', points: bar(Math.min(7, half * 0.28)), width: 0.7},
    ];
  },
  ring: (c) => {
    const {body, side} = padlockOf(c);
    return {x: side, y: body - 2, w: c.w - 2 * side, h: c.h - body + 2};
  },
};

/** An alarm clock: how tall its bells are, how tall its legs, and where its face is. */
const clockOf = (c: SymbolContext): {bells: number; legs: number; top: number; bottom: number} => {
  const bells = clamp(Math.min(0.17 * c.h, aboveText(c, 2) - c.inset), 8, 26);
  const legs = clamp(c.h - c.inset - belowText(c, 2), 0, 11);
  return {bells, legs, top: c.inset + bells * 0.55, bottom: c.h - c.inset - legs};
};

const clock: SymbolDef = {
  outline: (c, i) => {
    const {top, bottom} = clockOf(c);
    const d = i - c.inset;
    return polygonRim(rr(i, top + d, c.w - i, bottom - d, Math.min(0.42 * (bottom - top), 0.3 * c.w)));
  },
  marks: (c) => {
    const {bells, legs, top, bottom} = clockOf(c);
    const i = c.inset;
    const ringing = c.activity.receiving;
    const marks: Mark[] = [];
    for (const side of [-1, 1]) {
      // A bell on each shoulder; they shake while it rings.
      const cx = c.w / 2 + side * c.w * 0.31;
      const shake = ringing * (Math.floor(c.frame / 2) % 2 === 0 ? 1 : -1) * 0.18;
      const tilt = side * 0.32 + shake;
      const r = bells * 0.62;
      const centre = {x: cx, y: i + r + 0.5};
      marks.push({kind: 'line', points: arc(centre.x, centre.y, r * 1.25, r, Math.PI + tilt, 2 * Math.PI + tilt, 10).concat([{x: centre.x + Math.cos(Math.PI + tilt) * r * 1.25, y: centre.y + Math.sin(Math.PI + tilt) * r}]), closed: true, width: 0.85, fill: {ink: 'box', share: 0.45}, whole: true, jitter: 0.3});
      if (legs >= 4) marks.push({kind: 'line', points: [{x: c.w / 2 + side * c.w * 0.26, y: bottom - 1}, {x: c.w / 2 + side * c.w * 0.3, y: c.h - i}], width: 1, whole: true});
    }
    // Its dial, in the room above its label: the long hand goes round once every ten seconds.
    const e = emblemOf(c);
    if (e) {
      const dial = Math.min(e.w * 0.46, (aboveText(c, 2) - top - 3) / 2);
      const centre = {x: e.cx, y: aboveText(c, 2) - dial};
      const reach = dial * 0.8;
      if (dial >= 7) {
        marks.push({kind: 'line', points: arc(centre.x, centre.y, dial, dial, 0, 2 * Math.PI, 18), closed: true, width: 0.7, fill: {ink: 'panel', share: 0}, whole: true});
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          marks.push({kind: 'line', points: [{x: centre.x + Math.cos(a) * dial * 0.72, y: centre.y + Math.sin(a) * dial * 0.72}, {x: centre.x + Math.cos(a) * dial * 0.9, y: centre.y + Math.sin(a) * dial * 0.9}], width: 0.5, whole: true, jitter: 0.1});
        }
        const minute = (c.t / 300) * 2 * Math.PI + unit(c.seed, 7) * 6;
        const hour = minute / 12 + unit(c.seed, 8) * 6;
        marks.push({kind: 'line', points: [centre, {x: centre.x + Math.sin(minute) * reach, y: centre.y - Math.cos(minute) * reach}], width: 0.85, ink: 'text', whole: true, jitter: 0.15});
        marks.push({kind: 'line', points: [centre, {x: centre.x + Math.sin(hour) * reach * 0.62, y: centre.y - Math.cos(hour) * reach * 0.62}], width: 1.1, ink: 'text', whole: true, jitter: 0.15});
        marks.push({kind: 'dot', c: centre, r: 1.8, ink: 'text'});
      }
    }
    return marks;
  },
  ring: (c) => {
    const {top, bottom} = clockOf(c);
    return {x: 0, y: top, w: c.w, h: bottom - top};
  },
};

// ---------------------------------------------------------------------------------------------------------------
// The network
// ---------------------------------------------------------------------------------------------------------------

/** How deep the scallops of a cloud are, and the share of the way round each takes: drawn from its seed. */
const cloudOf = (c: SymbolContext): {depth: number; bumps: number[]} => ({
  depth: clamp(0.11 * c.h, 7, 20),
  bumps: [0.9, 1.15 + 0.3 * unit(c.seed, 31), 1.5, 1.05 + 0.35 * unit(c.seed, 32), 1.3, 0.85],
});

const cloud: SymbolDef = {
  outline: (c, i) => {
    const {depth, bumps} = cloudOf(c);
    return cloudRim(i, i, c.w - i, c.h - i, depth, bumps);
  },
  ring: (c) => {
    const {depth} = cloudOf(c);
    return {x: depth * 0.5, y: depth * 0.6, w: c.w - depth, h: c.h - depth * 0.9};
  },
};

/** A signpost: how far its board's point reaches in, and how tall its post is under the text (0 when there is no room). */
const signOf = (c: SymbolContext): {point: number; post: number} => {
  const room = c.h - c.inset - belowText(c, 1);
  return {point: clamp(0.1 * c.w, 16, 30), post: room >= 8 ? clamp(room, 8, 18) : 0};
};

const dns: SymbolDef = {
  outline: (c, i) => {
    const {point, post} = signOf(c);
    const bottom = c.h - i - post;
    return polygonRim([
      {x: i, y: i, r: 4},
      {x: c.w - c.inset - point, y: i, r: 3},
      {x: c.w - i, y: (i + bottom) / 2, r: 4},
      {x: c.w - c.inset - point, y: bottom, r: 3},
      {x: i, y: bottom, r: 4},
    ]);
  },
  marks: (c) => {
    const {post} = signOf(c);
    const i = c.inset;
    const bottom = c.h - i - post;
    const marks: Mark[] = [
      {kind: 'dot', c: {x: i + 9, y: i + 9}, r: 1.8, ink: 'box'},
      {kind: 'dot', c: {x: i + 9, y: bottom - 9}, r: 1.8, ink: 'box'},
    ];
    // A pin on a map: where a name is to be found.
    const e = emblemOf(c);
    if (e) {
      const r = e.w * 0.22;
      const head = {x: e.cx, y: e.cy - e.h * 0.12};
      marks.push({kind: 'line', points: [...arc(head.x, head.y, r, r, Math.PI * 0.8, Math.PI * 2.2, 14), {x: e.cx, y: e.cy + e.h * 0.36}], closed: true, width: 0.85, fill: {ink: 'box', share: 0.45}, whole: true, jitter: 0.25});
      marks.push({kind: 'dot', c: head, r: r * 0.36, ink: 'box', hollow: true});
    }
    if (post > 0) {
      for (const side of [-1, 1]) marks.push({kind: 'line', points: [{x: c.w / 2 + side * 6, y: bottom + 1}, {x: c.w / 2 + side * 6, y: c.h - i}], width: 0.9, whole: true});
    }
    return marks;
  },
  ring: (c) => {
    const {post} = signOf(c);
    return {x: 0, y: 0, w: c.w, h: c.h - post};
  },
};

/** How far the sides of a service's hexagon slant in. */
const hexOf = (c: SymbolContext): number => clamp(0.085 * c.w, 14, 26);

const service: SymbolDef = {
  marks: (c) => {
    const e = emblemOf(c);
    if (!e) return [];
    // A hexagon nut: one part of a system that does one job.
    const r = e.w * 0.34;
    const nut = Array.from({length: 6}, (_, k) => ({x: e.cx + r * Math.cos((k * Math.PI) / 3), y: e.cy + r * Math.sin((k * Math.PI) / 3)}));
    return [
      {kind: 'line', points: nut, closed: true, width: 0.85, fill: {ink: 'box', share: 0.3}, whole: true, sharp: true, jitter: 0.3},
      {kind: 'line', points: arc(e.cx, e.cy, r * 0.42, r * 0.42, 0, 2 * Math.PI, 10), closed: true, width: 0.75, fill: {ink: 'panel', share: 0}, whole: true},
    ];
  },
  outline: (c, i) => {
    const q = hexOf(c);
    return polygonRim([
      {x: i, y: c.h / 2, r: 3},
      {x: c.inset + q, y: i, r: 4},
      {x: c.w - c.inset - q, y: i, r: 4},
      {x: c.w - i, y: c.h / 2, r: 3},
      {x: c.w - c.inset - q, y: c.h - i, r: 4},
      {x: c.inset + q, y: c.h - i, r: 4},
    ]);
  },
};

/** The rise of the arch of a gateway over its sides. */
const archOf = (c: SymbolContext): number => clamp(Math.min(0.36 * c.h, 0.2 * c.w), 12, 52);

const gateway: SymbolDef = {
  outline: (c, i) => {
    const rise = archOf(c);
    const spring = c.inset + rise;
    return joinRim([
      {points: arc(c.w / 2, spring, c.w / 2 - i, spring - i, Math.PI, 2 * Math.PI, 18).slice(0, -1).map((p) => radial(p, {x: c.w / 2, y: spring})), corner: true},
      {points: straight({x: c.w - i, y: spring}, {x: c.w - i, y: c.h - i - 4}, {x: 1, y: 0})},
      {points: ellipseArc(c.w - i - 4, c.h - i - 4, 4, 4, 0, Math.PI / 2, 2), corner: true},
      {points: straight({x: c.w - i - 4, y: c.h - i}, {x: i + 4, y: c.h - i}, {x: 0, y: 1})},
      {points: ellipseArc(i + 4, c.h - i - 4, 4, 4, Math.PI / 2, Math.PI, 2), corner: true},
      {points: straight({x: i, y: c.h - i - 4}, {x: i, y: spring}, {x: -1, y: 0})},
    ]);
  },
  marks: (c) => {
    const rise = archOf(c);
    const i = c.inset;
    const marks: Mark[] = [
      // The keystone at its crown.
      {kind: 'line', points: [{x: c.w / 2 - 7, y: i}, {x: c.w / 2 + 7, y: i}, {x: c.w / 2 + 5, y: i + 11}, {x: c.w / 2 - 5, y: i + 11}], closed: true, width: 0.7, fill: {ink: 'box', share: 0.35}, whole: true, sharp: true, jitter: 0.3},
    ];
    // Its two pillars, where they clear the label.
    const pillar = clamp(0.045 * c.w, 8, 14);
    for (const x of [i + pillar, c.w - i - pillar]) marks.push({kind: 'line', points: [{x, y: i + rise + 4}, {x, y: c.h - i - 2}], width: 0.6, whole: true});
    // What it lets through: an arrow, in the room above the label.
    const e = emblemOf(c);
    if (e) {
      const y = e.cy;
      const reach = e.w * 0.42;
      const head = Math.min(9, reach * 0.4);
      marks.push({kind: 'line', points: [{x: e.cx - reach, y}, {x: e.cx + reach, y}], width: 1, whole: true});
      marks.push({kind: 'line', points: [{x: e.cx + reach - head, y: y - head * 0.8}, {x: e.cx + reach, y}, {x: e.cx + reach - head, y: y + head * 0.8}], width: 1, whole: true, sharp: true});
    }
    return marks;
  },
  ring: (c) => {
    const rise = archOf(c);
    return {x: 0, y: rise * 0.6, w: c.w, h: c.h - rise * 0.6};
  },
};

/** A point of an arch, with the way out of it: away from the middle of its span. */
function radial(p: Point, centre: Point): Point & {nx: number; ny: number} {
  const length = Math.hypot(p.x - centre.x, p.y - centre.y) || 1;
  return {...p, nx: (p.x - centre.x) / length, ny: (p.y - centre.y) / length};
}

// ---------------------------------------------------------------------------------------------------------------
// Boxes with an emblem: kinds whose thing has no outline of its own that holds a label
// ---------------------------------------------------------------------------------------------------------------

const plainBox = (c: SymbolContext, i: number): RimPoint[] => polygonRim(rr(i, i, c.w - i, c.h - i, c.radius * (1 - (i - c.inset) / 20)));

const loadbalancer: SymbolDef = {
  outline: plainBox,
  marks: (c) => {
    const e = emblemOf(c);
    if (!e) return [];
    // A pair of scales: its beam dips towards the side it is sending to, and settles level again.
    const a = c.activity;
    const lean = (a.toward ? Math.sign(a.toward.x) : 0) * a.sending * 0.16 + 0.025 * Math.sin(c.t / 37 + unit(c.seed, 9) * 6);
    const top = e.cy - e.h * 0.3;
    const half = Math.min(e.w * 0.62, c.w / 2 - c.inset - 14);
    const marks: Mark[] = [
      {kind: 'line', points: [{x: e.cx, y: e.cy + e.h * 0.4}, {x: e.cx, y: top - 2}], width: 1, whole: true},
      {kind: 'line', points: [{x: e.cx - e.w * 0.2, y: e.cy + e.h * 0.4}, {x: e.cx + e.w * 0.2, y: e.cy + e.h * 0.4}], width: 1, whole: true},
      {kind: 'dot', c: {x: e.cx, y: top - 3}, r: 2.6, ink: 'box'},
    ];
    const end = (side: number): Point => ({x: e.cx + side * half * Math.cos(lean), y: top + side * half * Math.sin(lean)});
    marks.push({kind: 'line', points: [end(-1), end(1)], width: 1, whole: true});
    for (const side of [-1, 1]) {
      const p = end(side);
      const drop = e.h * 0.36;
      const pan = Math.min(e.w * 0.24, half * 0.42);
      marks.push({kind: 'line', points: [{x: p.x - pan, y: p.y + drop}, p, {x: p.x + pan, y: p.y + drop}], width: 0.5, whole: true, sharp: true});
      marks.push({kind: 'line', points: arc(p.x, p.y + drop, pan, pan * 0.45, 0, Math.PI, 8), closed: true, width: 0.85, fill: {ink: 'box', share: 0.35}, whole: true});
    }
    return marks;
  },
};

const cdn: SymbolDef = {
  outline: plainBox,
  marks: (c) => {
    const e = emblemOf(c);
    if (!e) return [];
    // A globe that slowly turns.
    const r = e.w * 0.42;
    const phase = (c.t / 240) * Math.PI;
    const marks: Mark[] = [
      {kind: 'line', points: arc(e.cx, e.cy, r, r, 0, 2 * Math.PI, 22), closed: true, width: 1, fill: {ink: 'box', share: 0.12}, whole: true},
      {kind: 'line', points: [{x: e.cx - r, y: e.cy}, {x: e.cx + r, y: e.cy}], width: 0.6, whole: true},
    ];
    for (const k of [0, 1]) {
      const rx = Math.abs(Math.cos(phase + k * Math.PI / 2)) * r;
      if (rx > 2) marks.push({kind: 'line', points: arc(e.cx, e.cy, rx, r, -Math.PI / 2, Math.PI / 2 * 3, 16), closed: true, width: 0.55, whole: true});
    }
    return marks;
  },
};

const broker: SymbolDef = {
  outline: plainBox,
  marks: (c) => {
    const e = emblemOf(c);
    if (!e) return [];
    // A hub that hands messages on: its spokes light one after another while it sends.
    const lit = c.activity.sending > 0.3 ? Math.floor(c.frame / 4) % 4 : -1;
    const marks: Mark[] = [{kind: 'line', points: arc(e.cx, e.cy, e.w * 0.14, e.w * 0.14, 0, 2 * Math.PI, 12), closed: true, width: 1, fill: {ink: 'box', share: 0.5}, whole: true}];
    [-1, 1].forEach((sx, a) =>
      [-1, 1].forEach((sy, b) => {
        const k = a * 2 + b;
        const end = {x: e.cx + sx * e.w * 0.38, y: e.cy + sy * e.h * 0.34};
        marks.push({kind: 'line', points: [{x: e.cx + sx * e.w * 0.11, y: e.cy + sy * e.h * 0.1}, end], width: 0.8, ink: k === lit ? 'glow' : 'box', whole: true});
        marks.push({kind: 'dot', c: end, r: Math.max(2.2, e.w * 0.07), ink: k === lit ? 'glow' : 'box', hollow: k !== lit});
      }),
    );
    return marks;
  },
};

/** A cog of `teeth` round `centre`, turned `turn` radians. */
const cog = (centre: Point, r: number, teeth: number, turn: number): Point[] =>
  Array.from({length: teeth * 4}, (_, k) => {
    const tooth = Math.floor(k / 4);
    const step = k % 4;
    const a = turn + ((tooth + [0, 0.18, 0.5, 0.68][step]!) / teeth) * 2 * Math.PI;
    const radius = step === 1 || step === 2 ? r : r * 0.78;
    return {x: centre.x + radius * Math.cos(a), y: centre.y + radius * Math.sin(a)};
  });

const worker: SymbolDef = {
  outline: plainBox,
  marks: (c) => {
    const e = emblemOf(c);
    if (!e) return [];
    // A cog that turns while it works.
    const working = Math.max(c.activity.busy, c.activity.sending, c.activity.receiving);
    const turn = unit(c.seed, 11) * 6 + (working > 0.1 ? (c.t / 40) * Math.PI : 0);
    const r = e.w * 0.42;
    return [
      {kind: 'line', points: cog({x: e.cx, y: e.cy}, r, 8, turn), closed: true, width: 0.85, fill: {ink: 'box', share: 0.3}, whole: true, sharp: true, jitter: 0.2},
      {kind: 'line', points: arc(e.cx, e.cy, r * 0.3, r * 0.3, 0, 2 * Math.PI, 10), closed: true, width: 0.8, fill: {ink: 'panel', share: 0}, whole: true},
    ];
  },
};

// ---------------------------------------------------------------------------------------------------------------
// The hardware a request crosses: the tower and the router it flies and runs through, the building the model lives
// in, the chips that do the work, and the stopwatch that times it all
// ---------------------------------------------------------------------------------------------------------------

/**
 * A rectangle as a sharp line round it, back to its first corner: checked against the text as it is drawn. (A closed
 * mark is checked as the smooth loop through its corners, which bows a tall narrow rectangle well out of its sides.)
 */
const rectLine = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  {x: x0, y: y0},
  {x: x1, y: y0},
  {x: x1, y: y1},
  {x: x0, y: y1},
  {x: x0, y: y0},
];

/**
 * How high a mark under the text may start: under the text, and under the room a highlighted box's underline takes
 * there (`underlineBox`), which every mark keeps clear of whether the box is highlighted or not.
 */
const belowUnderline = (c: SymbolContext): number => {
  const under = underlineBox(c.w, c.h, c.below, c.border * UNDERLINE);
  return Math.max(belowText(c, 1), under ? under.cy + under.h / 2 + CLEAR + c.border / 2 + 1 : 0);
};

/**
 * Whether a machine is at work: busy with a message, sending or receiving one, or lit. A highlighted machine runs, so
 * an author makes a chip compute on a word with a `highlight`, with no message needed. Only the machines drawn for the
 * hardware of a request (`tower`, `router`, `datacenter`, `gpu`, `cpu`) go by it: the symbols that already acted on
 * what a box does keep their own rules, so a highlighted server, model or worker of the videos made before draws as it did.
 */
export const working = (c: SymbolContext): boolean => Math.max(c.activity.busy, c.activity.sending, c.activity.receiving, c.glow) > 0.3;

/** How wide an arc is, in radians, and points along it round `centre`, from `from` to `to` (clockwise on screen from the right). */
const arcAround = (centre: Point, radius: number, from: number, to: number, count = 8): Point[] => arc(centre.x, centre.y, radius, radius, from, to, count);

/**
 * The side of a box a way points to (`Activity.toward`, a unit vector): the one it leaves or enters by. Null when there
 * is no way.
 */
const sideOf = (toward: Point | null): 'left' | 'right' | 'top' | 'bottom' | null => {
  if (!toward) return null;
  if (Math.abs(toward.x) >= Math.abs(toward.y)) return toward.x >= 0 ? 'right' : 'left';
  return toward.y >= 0 ? 'bottom' : 'top';
};

/** A cell tower: the top of its cabinet (just above its label, as a padlock's body is), and the half widths of its mast at its foot and at its tip. */
const towerOf = (c: SymbolContext): {body: number; foot: number; tip: number} => ({
  body: Math.max(c.inset + 12, aboveText(c, 3)),
  foot: clamp(0.16 * c.w, 18, 46),
  tip: clamp(0.035 * c.w, 5, 10),
});

/** How long a sending tower's arcs take to grow, and a lit one's to pulse, in frames; and how wide each arc is, in radians. */
export const TOWER_WAVES = {grow: 12, pulse: 30, spread: (70 * Math.PI) / 180, beacon: {every: 46, lit: 6}} as const;

/** Where a tower's antenna panels are, and the middle its arcs are drawn round: null when the mast has no room for them whole. */
function panelsOf(c: SymbolContext): {top: number; height: number; width: number; centre: Point} | null {
  const {body} = towerOf(c);
  const top = c.inset + 7;
  const room = body - c.inset;
  const height = clamp(0.32 * room, 10, 28);
  if (top + height > body - 4) return null;
  return {top, height, width: clamp(0.045 * c.w, 6, 12), centre: {x: c.w / 2, y: top + height / 2}};
}

/**
 * Where a tower's radio waves are drawn round, and the largest of them: round its panels, or lower on the mast, as
 * far down as the largest wave needs to stay inside the box (a wave reaches `sin(spread / 2)` of its radius above and
 * below its middle), and no larger than the room left above and below that middle, clear of the label, allows.
 */
function wavesOf(c: SymbolContext): {centre: Point; most: number} | null {
  const e = emblemOf(c);
  if (!e) return null;
  const {body} = towerOf(c);
  const reach = Math.sin(TOWER_WAVES.spread / 2);
  const panels = panelsOf(c);
  const wanted = 0.75 * e.w;
  const y = Math.min(Math.max(panels ? panels.centre.y : c.inset + 8, wanted * reach + c.border + 2), body - 6);
  const most = Math.min(wanted, (y - c.border - 1) / reach, (c.top - CLEAR - c.border - 2 - y) / reach, c.w / 2 - c.border - 1);
  return most >= 10 ? {centre: {x: c.w / 2, y}, most} : null;
}

/**
 * A tower's radio waves, left and right of its mast, at these shares of the largest (`wavesOf`): each
 * `TOWER_WAVES.spread` wide and opening outward, inside the box and clear of the label.
 */
function towerArcs(c: SymbolContext, shares: readonly number[], opacity: number): Mark[] {
  const waves = wavesOf(c);
  if (!waves || opacity < 0.05) return [];
  const half = TOWER_WAVES.spread / 2;
  const marks: Mark[] = [];
  for (const share of shares) {
    const r = waves.most * share;
    if (r < 6) continue;
    for (const facing of [0, Math.PI]) marks.push({kind: 'line', points: arcAround(waves.centre, r, facing - half, facing + half, 6), width: 0.6, ink: 'glow', opacity, whole: true, jitter: 0.2});
  }
  return marks;
}

const tower: SymbolDef = {
  // A lattice mast standing on its cabinet, as one outline: the cabinet as wide as the box at the label's height, so
  // that an arrow from the side ends on it and one from above on the tip of the mast.
  outline: (c, i) => {
    const {body, foot, tip} = towerOf(c);
    const d = i - c.inset;
    const cx = c.w / 2;
    return polygonRim([
      {x: cx - tip + d, y: i, r: 1},
      {x: cx + tip - d, y: i, r: 1},
      {x: cx + foot - d, y: body + d, r: 3},
      {x: c.w - i, y: body + d, r: c.radius * 0.4},
      {x: c.w - i, y: c.h - i, r: c.radius * 0.4},
      {x: i, y: c.h - i, r: c.radius * 0.4},
      {x: i, y: body + d, r: c.radius * 0.4},
      {x: cx - foot + d, y: body + d, r: 3},
    ]);
  },
  marks: (c) => {
    const {body, foot, tip} = towerOf(c);
    const i = c.inset;
    const cx = c.w / 2;
    const marks: Mark[] = [];
    const panels = panelsOf(c);
    // The half width of the mast at a height: from its tip down to its foot.
    const half = (y: number): number => tip + ((foot - tip) * (y - i)) / Math.max(1, body - i);
    // Its bracing: a rung every so far down, and an X between rungs, from the cabinet up to under the panels.
    const room = body - i;
    const step = clamp(0.2 * room, 10, 16);
    const ceiling = panels ? panels.top + panels.height + 3 : i + 6;
    const rungs: number[] = [];
    for (let y = body - step; y >= ceiling; y -= step) rungs.push(y);
    let below = body;
    for (const y of rungs) {
      const [a, b] = [half(y) - 1.5, half(below) - 1.5];
      marks.push({kind: 'line', points: [{x: cx - a, y}, {x: cx + a, y}], width: 0.45, jitter: 0.2});
      marks.push({kind: 'line', points: [{x: cx - b, y: below}, {x: cx + a, y}], width: 0.4, jitter: 0.2});
      marks.push({kind: 'line', points: [{x: cx + b, y: below}, {x: cx - a, y}], width: 0.4, jitter: 0.2});
      below = y;
    }
    const busy = working(c);
    const a = c.activity;
    if (panels) {
      // Three antenna panels at the top: one facing out, two turned to the sides. They fill with the glow as it catches a message.
      const fill: Fill = {ink: a.receiving > 0.3 ? 'glow' : 'box', share: a.receiving > 0.3 ? 0.6 : 0.35};
      const {top, height, width} = panels;
      const panel = (x0: number, x1: number, skew: number): Point[] => [
        {x: x0, y: top + skew},
        {x: x1, y: top},
        {x: x1, y: top + height},
        {x: x0, y: top + height + skew},
      ];
      marks.push({kind: 'line', points: panel(cx - width / 2, cx + width / 2, 0), closed: true, width: 0.55, fill, whole: true, sharp: true, jitter: 0.2});
      const side = width * 0.62;
      const lean = Math.tan((25 * Math.PI) / 180) * side;
      marks.push({kind: 'line', points: panel(cx - width / 2 - 2 - side, cx - width / 2 - 2, lean), closed: true, width: 0.5, fill, whole: true, sharp: true, jitter: 0.2});
      marks.push({kind: 'line', points: panel(cx + width / 2 + 2 + side, cx + width / 2 + 2, lean), closed: true, width: 0.5, fill, whole: true, sharp: true, jitter: 0.2});
    }
    // Radio waves at its mast: caught as a message lands, sent out as it leaves, pulsing slowly while it is lit.
    if (a.sending > 0.3) {
      for (const lag of [0, 0.5]) {
        const phase = (((c.t / TOWER_WAVES.grow + lag) % 1) + 1) % 1;
        marks.push(...towerArcs(c, [(0.35 + 0.4 * phase) / 0.75], a.sending * (1 - phase)));
      }
    } else if (a.receiving > 0.05) {
      marks.push(...towerArcs(c, [0.6, 0.93], a.receiving));
    } else if (busy) {
      const pulse = 0.5 + 0.5 * Math.sin((c.t / TOWER_WAVES.pulse) * 2 * Math.PI);
      marks.push(...towerArcs(c, [0.6, 0.93], 0.3 + 0.5 * pulse));
    }
    // The beacon at its tip blinks now and then.
    const beacon = (c.t + 2 * Math.floor(unit(c.seed, 41) * 23)) % TOWER_WAVES.beacon.every < TOWER_WAVES.beacon.lit;
    marks.push({kind: 'dot', c: {x: cx, y: i + 3.5}, r: clamp(0.012 * c.w, 2, 3), ink: beacon ? 'glow' : 'box', hollow: !beacon});
    return marks;
  },
  ring: (c) => {
    const {body} = towerOf(c);
    return {x: 0, y: body - 2, w: c.w, h: c.h - body + 2};
  },
  // A changed value is flicked into its cabinet: the top left corner of the outline is bare board beside the mast.
  corner: (c) => ({x: c.inset, y: towerOf(c).body}),
};

/** How large a router's ports are, and how many of them there are in a row. */
const portSize = (c: SymbolContext): {count: number; size: {w: number; h: number}} => {
  const size = {w: clamp(0.05 * c.w, 9, 15), h: clamp(0.04 * c.h, 6, 9)};
  return {count: clamp(Math.floor((c.w - 2 * c.inset - 40) / (size.w * 1.9)), 4, 6), size};
};

/** Whether a router's row of ports fits under its label (and the room a highlight's underline keeps there): where it stands best. */
const portsUnder = (c: SymbolContext): number | null => {
  const {size} = portSize(c);
  const from = belowUnderline(c);
  const floor = c.h - c.inset - standOff(c, 0.45, 0.15);
  return floor - from >= size.h ? from + (floor - from - size.h) / 2 : null;
};

/**
 * The puck of a router in its emblem: the middle of its top face, its radii, the band of its side, and how low it
 * reaches. Where its ports cannot go under the label it stands higher in the emblem, to leave them room under it; never
 * so high that a pass round the box runs into it (`standOff`): a second line that pushes the emblem up pushes it down
 * into the room over the label, smaller if it has to be.
 */
function puckOf(c: SymbolContext): {x: number; y: number; rx: number; ry: number; band: number; bottom: number} | null {
  const e = emblemOf(c);
  if (!e) return null;
  // Its top face is 0.32 of the emblem tall and its side 0.18: half the emblem from top to bottom, all of it in the room left.
  const ceiling = c.inset + standOff(c, 0.75, 0.3);
  const size = Math.min(e.w, (aboveText(c, 1) - ceiling) / 0.5);
  if (size < 0.5 * e.w) return null;
  const [rx, ry, band] = [size * 0.42, size * 0.16, size * 0.18];
  const y = Math.max(e.cy - band / 2 - (portsUnder(c) === null ? size * 0.12 : 0), ceiling + ry);
  return {x: e.cx, y, rx, ry, band, bottom: y + band + ry};
}

/**
 * Where a router's ports run: under its label when there is room; else in its emblem, under the puck; else along its
 * top, over the emblem. And how many there are, and how large. Null when none of those has room.
 */
function portsOf(c: SymbolContext): {y: number; count: number; size: {w: number; h: number}} | null {
  const {count, size} = portSize(c);
  const under = portsUnder(c);
  if (under !== null) return {y: under, count, size};
  const e = emblemOf(c);
  const puck = puckOf(c);
  if (e && puck) {
    const from = puck.bottom + 3;
    const to = Math.min(e.cy + e.h / 2, aboveText(c, 1));
    if (to - from >= size.h) return {y: from + (to - from - size.h) / 2, count, size};
  }
  const ceiling = (e ? e.cy - e.h / 2 : aboveText(c, 1)) - 3;
  const top = c.inset + standOff(c, 0.45, 0.15);
  if (ceiling - top >= size.h) return {y: top + (ceiling - top - size.h) / 2, count, size};
  return null;
}

/** How often an idle router blinks a light, in frames, and for how long; how many frames each light of a chase is on. */
export const ROUTER_LIGHTS = {every: 50, lit: 4, chase: 4} as const;

const router: SymbolDef = {
  outline: plainBox,
  marks: (c) => {
    const marks: Mark[] = [];
    const busy = working(c);
    // The router mark: a flat puck, four arrows on its top face, two pointing in and two out.
    const puck = puckOf(c);
    if (puck) {
      const {rx, ry, band} = puck;
      const top = {x: puck.x, y: puck.y};
      const lower = top.y + band;
      marks.push({kind: 'line', points: [{x: top.x - rx, y: top.y}, ...arc(top.x, lower, rx, ry, Math.PI, 0, 14).reverse().slice(1, -1).reverse(), {x: top.x + rx, y: top.y}, ...arc(top.x, top.y, rx, ry, 0, Math.PI, 14)], closed: true, width: 0.75, fill: {ink: 'box', share: 0.3}, whole: true, jitter: 0.3});
      marks.push({kind: 'line', points: arc(top.x, top.y, rx, ry, 0, 2 * Math.PI, 20), closed: true, width: 0.75, fill: {ink: 'panel', share: 0}, whole: true, jitter: 0.3});
      const ink: Ink = busy ? 'glow' : 'box';
      const arrow = (from: Point, to: Point): void => {
        const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length];
        const barb = Math.min(4.5, length * 0.45);
        marks.push({kind: 'line', points: [from, to], width: 0.6, ink, whole: true, jitter: 0.15});
        marks.push({kind: 'line', points: [{x: to.x - ux * barb - uy * barb * 0.6, y: to.y - uy * barb + ux * barb * 0.6}, to, {x: to.x - ux * barb + uy * barb * 0.6, y: to.y - uy * barb - ux * barb * 0.6}], width: 0.6, ink, whole: true, sharp: true, jitter: 0.1});
      };
      // Out to the sides, in from front and back (foreshortened on the face of the puck).
      arrow({x: top.x - rx * 0.18, y: top.y}, {x: top.x - rx * 0.78, y: top.y});
      arrow({x: top.x + rx * 0.18, y: top.y}, {x: top.x + rx * 0.78, y: top.y});
      arrow({x: top.x, y: top.y - ry * 0.85}, {x: top.x, y: top.y - ry * 0.2});
      arrow({x: top.x, y: top.y + ry * 0.85}, {x: top.x, y: top.y + ry * 0.2});
    }
    // A row of ports, each with its light: the first one on (power), one blinking now and then; a chase while it works.
    const ports = portsOf(c);
    if (ports) {
      const {count, size, y} = ports;
      const gap = size.w * 0.9;
      const row = count * size.w + (count - 1) * gap;
      const x0 = c.w / 2 - row / 2;
      const blink = 1 + Math.floor(unit(c.seed, 43) * (count - 1));
      const blinking = (c.t + 2 * Math.floor(unit(c.seed, 44) * 25)) % ROUTER_LIGHTS.every < ROUTER_LIGHTS.lit;
      const chase = Math.floor(c.t / ROUTER_LIGHTS.chase) % count;
      for (let k = 0; k < count; k++) {
        const x = x0 + k * (size.w + gap);
        marks.push({kind: 'line', points: rectLine(x, y, x + size.w, y + size.h), width: 0.45, fill: {ink: 'box', share: 0.12}, whole: true, sharp: true, jitter: 0.15});
        const on = busy ? k === chase : k === 0 || (k === blink && blinking);
        marks.push({kind: 'dot', c: {x: x + size.w / 2, y: y + size.h / 2}, r: clamp(size.h * 0.22, 1.2, 2), ink: on ? 'glow' : 'box', hollow: !on});
      }
    }
    return marks;
  },
  ring: (c) => {
    const ports = portsOf(c);
    return ports && ports.y > c.h / 2 ? {x: 0, y: 0, w: c.w, h: ports.y - 2} : {x: 0, y: 0, w: c.w, h: c.h};
  },
};

/** How tall the roof line of a data center is over the top of its box. */
const roofOf = (c: SymbolContext): number => clamp(0.08 * c.h, 5, 12);

/** How a data center's racks blink: each light on its own slow beat at rest; a wave across the racks while it works. */
export const RACK_LIGHTS = {least: 40, most: 90, lit: 4, wave: 2, fan: 6} as const;

/** The smallest light a rack of a data center is drawn with, as the radius of its dot in px. */
const LEAST_LIGHT = 1.2;

/** The racks in a data center's window: where each stands, and the lights stacked in it, how many and how large. */
function racksOf(c: SymbolContext): {racks: Array<{x: number; w: number}>; top: number; bottom: number; lights: number; r: number; margin: number} | null {
  const e = emblemOf(c);
  if (!e) return null;
  // In the facade, under the roof line and between the walls, clear of both passes round them (`standOff`), however
  // little room that leaves above the label.
  const keep = standOff(c, 0.55, 0.2);
  const width = Math.min(c.w - 2 * (c.inset + keep), e.w * 1.7);
  const n = clamp(Math.floor(e.w / 14), 3, 7);
  const rack = width / (n + 0.45 * (n - 1));
  const top = Math.max(e.cy - e.h * 0.44, c.inset + roofOf(c) + keep);
  const bottom = Math.min(e.cy + e.h * 0.44, aboveText(c, 2), c.h - c.inset - keep);
  if (bottom - top < 12 || rack < 5) return null;
  const x0 = c.w / 2 - width / 2;
  // Its lights, stacked inside each rack's frame and clear of it: 3 to 5 as its height allows, fewer in a short rack,
  // each as large as the rack's width and its share of the height allow, and none where not even 2 would show. A
  // light's ring is half the marker wide; `margin` is half the frame's width and half a pixel of board inside it.
  const ring = c.border * 0.25;
  const margin = c.border * 0.275 + 0.5;
  const sizeOf = (lights: number): number => Math.min(clamp(rack * 0.16, LEAST_LIGHT, 2.4), (rack - 2 * margin) / 2 - ring, (bottom - top - 2 * margin) / lights / 2 - ring - 0.25);
  let lights = clamp(Math.floor((bottom - top) / 9), 3, 5);
  while (lights > 2 && sizeOf(lights) < LEAST_LIGHT) lights--;
  const r = sizeOf(lights);
  return {racks: Array.from({length: n}, (_, k) => ({x: x0 + k * rack * 1.45, w: rack})), top, bottom, lights: r >= LEAST_LIGHT ? lights : 0, r, margin};
}

const datacenter: SymbolDef = {
  outline: (c, i) => {
    const roof = roofOf(c);
    const d = i - c.inset;
    return polygonRim(rr(i, c.inset + roof + d, c.w - i, c.h - i, c.radius * 0.25));
  },
  marks: (c) => {
    const i = c.inset;
    const roof = roofOf(c);
    const marks: Mark[] = [];
    const busy = working(c);
    // Cooling units on the roof, each with a fan that turns while the building works.
    if (roof >= 7) {
      const units = c.w >= 200 ? [0.28, 0.72] : [0.5];
      const turn = busy ? c.t / RACK_LIGHTS.fan : unit(c.seed, 45) * 3;
      for (const share of units) {
        const cx = c.w * share;
        const half = roof * 1.15;
        const [y0, y1] = [i + 1, i + roof + 1];
        marks.push({kind: 'line', points: [{x: cx - half, y: y1}, {x: cx - half, y: y0}, {x: cx + half, y: y0}, {x: cx + half, y: y1}], width: 0.55, fill: {ink: 'box', share: 0.15}, whole: true, sharp: true, jitter: 0.2});
        const fan = {x: cx, y: (y0 + y1) / 2};
        const r = Math.max(1.6, roof * 0.32);
        marks.push({kind: 'line', points: arc(fan.x, fan.y, r, r, 0, 2 * Math.PI, 10), closed: true, width: 0.4, whole: true, jitter: 0.1});
        for (const a of [turn, turn + Math.PI / 2]) marks.push({kind: 'line', points: [{x: fan.x - Math.cos(a) * r, y: fan.y - Math.sin(a) * r}, {x: fan.x + Math.cos(a) * r, y: fan.y + Math.sin(a) * r}], width: 0.35, whole: true, jitter: 0.05});
      }
    }
    // Its window: racks of servers, their lights blinking each on a beat of its own; a wave runs across them while it
    // works; every light flashes as a message lands.
    const placed = racksOf(c);
    if (placed) {
      const {racks, top, bottom, lights, r, margin} = placed;
      const n = racks.length;
      const flash = c.activity.receiving > 0.6;
      racks.forEach((rack, k) => {
        marks.push({kind: 'line', points: rectLine(rack.x, top, rack.x + rack.w, bottom), width: 0.55, fill: {ink: 'box', share: 0.12}, whole: true, sharp: true, jitter: 0.2});
        const waved = (((c.t / RACK_LIGHTS.wave - k) % (n + 4)) + (n + 4)) % (n + 4) < 2;
        for (let j = 0; j < lights; j++) {
          const period = RACK_LIGHTS.least + 2 * Math.floor(unit(c.seed, 50 + 7 * k + j) * ((RACK_LIGHTS.most - RACK_LIGHTS.least) / 2));
          const resting = (c.t + 2 * Math.floor(unit(c.seed, 90 + 7 * k + j) * 45)) % period < RACK_LIGHTS.lit;
          const on = flash || (busy ? waved : resting);
          const y = top + margin + ((bottom - top - 2 * margin) * (j + 0.5)) / lights;
          marks.push({kind: 'dot', c: {x: rack.x + rack.w / 2, y}, r, ink: on ? 'glow' : 'box', hollow: !on});
        }
      });
    }
    // A door at the foot of the building, under its label (and the room its underline keeps), where there is room.
    const top = Math.max(belowUnderline(c), c.h - i - 24);
    if (c.h - i - 1 - top >= 8) {
      const half = clamp(0.045 * c.w, 6, 12);
      marks.push({kind: 'line', points: [{x: c.w / 2 - half, y: c.h - i - 1}, {x: c.w / 2 - half, y: top}, {x: c.w / 2 + half, y: top}, {x: c.w / 2 + half, y: c.h - i - 1}], width: 0.6, whole: true, sharp: true, jitter: 0.2});
    }
    return marks;
  },
  ring: (c) => {
    const roof = roofOf(c);
    return {x: 0, y: c.inset + roof - 2, w: c.w, h: c.h - c.inset - roof + 2};
  },
};

/** How a chip's pins light: the side a message leaves by chases, the side one comes in by flashes. */
export const CHIP_PINS = {chase: 3} as const;

/** The pins of a chip, on all four sides, those on the side it sends from chasing and those on the side a message reaches it by flashing. */
function chipPins(c: SymbolContext): Mark[] {
  const pin = pinOf(c);
  const i = c.inset;
  const a = c.activity;
  const side = sideOf(a.toward);
  const sending = a.sending > 0.3;
  const flashing = a.receiving > 0.5;
  const marks: Mark[] = [];
  const pinLine = (from: Point, to: Point, where: 'left' | 'right' | 'top' | 'bottom', index: number): Mark => {
    const lit = side === where && (flashing || (sending && (Math.floor(c.t / 2) + index) % CHIP_PINS.chase === 0));
    return {kind: 'line', points: [from, to], width: lit ? 0.8 : 0.6, ink: lit ? 'glow' : 'box', whole: true, jitter: 0.2};
  };
  let index = 0;
  for (let x = i + pin + 9; x <= c.w - i - pin - 9; x += 15, index++) {
    marks.push(pinLine({x, y: i}, {x, y: i + pin - 1}, 'top', index));
    marks.push(pinLine({x, y: c.h - i - pin + 1}, {x, y: c.h - i}, 'bottom', index));
  }
  index = 0;
  for (let y = i + pin + 9; y <= c.h - i - pin - 9; y += 15, index++) {
    marks.push(pinLine({x: i, y}, {x: i + pin - 1, y}, 'left', index));
    marks.push(pinLine({x: c.w - i - pin + 1, y}, {x: c.w - i, y}, 'right', index));
  }
  marks.push({kind: 'dot', c: {x: i + pin + 9, y: i + pin + 9}, r: 2.2, ink: 'box', hollow: true});
  return marks;
}

/** The package of a chip, as a model's (`llm`) is: a rounded square inside its pins. */
const chipOutline = (c: SymbolContext, i: number): RimPoint[] => {
  const pin = pinOf(c);
  return polygonRim(rr(i + pin, i + pin, c.w - i - pin, c.h - i - pin, 6));
};
const chipRing = (c: SymbolContext): Region => {
  const pin = pinOf(c);
  return {x: pin, y: pin, w: c.w - 2 * pin, h: c.h - 2 * pin};
};

/** How the cores of an AI chip light: one glints now and then at rest; waves run across them while it works. */
export const GPU_CORES = {glintEvery: 40, glintLit: 4, wave: 2, lit: 4, gap: 0, cross: 3} as const;

/** How far out from its grid of cores the die of an AI chip is drawn. */
const DIE_MARGIN = 3;

/**
 * The grid of tiny cores of an AI chip, in its emblem's room and inside its package, its die clear of both passes
 * round the package (`standOff`) however high a second line pushes the emblem: their size, how many columns and rows,
 * and where the first is.
 */
function coresOf(c: SymbolContext): {side: number; pitch: number; cols: number; rows: number; x0: number; y0: number} | null {
  const e = emblemOf(c);
  if (!e) return null;
  const keep = c.inset + pinOf(c) + standOff(c, 0.55, 0.2) + DIE_MARGIN;
  const width = Math.min(c.w - 2 * keep, e.w * 1.8);
  const top = Math.max(e.cy - e.h * 0.42, keep);
  const bottom = Math.min(e.cy + e.h * 0.42, aboveText(c, 3), c.h - keep);
  const side = clamp(e.w / 9, 4, 9);
  const pitch = side * 1.35;
  const cols = Math.min(10, Math.floor((width + pitch - side) / pitch));
  const rows = Math.min(6, Math.floor((bottom - top + pitch - side) / pitch));
  if (cols < 4 || rows < 2) return null;
  return {side, pitch, cols, rows, x0: c.w / 2 - ((cols - 1) * pitch + side) / 2, y0: (top + bottom) / 2 - ((rows - 1) * pitch + side) / 2};
}

const gpu: SymbolDef = {
  outline: chipOutline,
  marks: (c) => {
    const marks = chipPins(c);
    const grid = coresOf(c);
    if (!grid) return marks;
    const {side, pitch, cols, rows, x0, y0} = grid;
    const busy = working(c);
    // The die: an outline round the grid.
    const [right, low] = [x0 + (cols - 1) * pitch + side, y0 + (rows - 1) * pitch + side];
    marks.push({kind: 'line', points: rectLine(x0 - DIE_MARGIN, y0 - DIE_MARGIN, right + DIE_MARGIN, low + DIE_MARGIN), width: 0.55, fill: {ink: 'box', share: 0.06}, whole: true, sharp: true, jitter: 0.2});
    // Thousands of tiny calculators: waves run across them while it works, every third lit one multiplying (an x).
    const glint = Math.floor(unit(c.seed, 47) * cols * rows);
    const glinting = (c.t + 2 * Math.floor(unit(c.seed, 48) * 20)) % GPU_CORES.glintEvery < GPU_CORES.glintLit;
    let lit = 0;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = x0 + col * pitch;
        const y = y0 + row * pitch;
        const period = cols + rows + GPU_CORES.gap;
        const on = busy ? (((Math.floor(c.t / GPU_CORES.wave) - col - row) % period) + period) % period < GPU_CORES.lit : row * cols + col === glint && glinting;
        marks.push({kind: 'line', points: rectLine(x, y, x + side, y + side), width: on ? 0.4 : 0.3, ink: 'box', fill: on ? {ink: 'glow', share: 0.7} : {ink: 'box', share: 0.06}, whole: true, sharp: true, jitter: 0.1});
        if (on && lit++ % GPU_CORES.cross === 0 && side >= 5) {
          const k = side * 0.28;
          marks.push({kind: 'line', points: [{x: x + k, y: y + k}, {x: x + side - k, y: y + side - k}], width: 0.3, ink: 'text', whole: true, jitter: 0});
          marks.push({kind: 'line', points: [{x: x + side - k, y: y + k}, {x: x + k, y: y + side - k}], width: 0.3, ink: 'text', whole: true, jitter: 0});
        }
      }
    }
    return marks;
  },
  ring: chipRing,
};

/**
 * How the cores of a processor light: each in turn while it works, for this many frames, a line of code sliding across
 * the lit one; and the smallest core it is drawn with, in px.
 */
export const CPU_CORES = {each: 6, code: 12, least: 7} as const;

/**
 * The four big cores of a processor, two by two, `gap` (0.18 of a core) apart, in its emblem's room and inside its
 * package, clear of both passes round the package (`standOff`) however high a second line pushes the emblem; and the
 * thin cache bar under them, a gap further down and as thick as a gap (3 px at least), where there is room for it:
 * where there is not, the bar is left out before the cores go under `CPU_CORES.least`. Null when even the cores
 * alone would.
 */
function processorOf(c: SymbolContext): {q: number; gap: number; bar: number; x0: number; y0: number} | null {
  const e = emblemOf(c);
  if (!e) return null;
  const keep = c.inset + pinOf(c) + standOff(c, 0.6, 0.2);
  const top = Math.max(e.cy - e.h / 2, keep);
  const room = Math.min(e.cy + e.h / 2, aboveText(c, 3), c.h - keep) - top;
  const most = Math.min(e.w * 0.38, (c.w - 2 * keep) / 2.18);
  // With its bar: 2.36 cores and the bar, which is 0.18 of a core and 3 px at least.
  const barred = Math.min(most, room / 2.54, (room - 3) / 2.36);
  const q = barred >= CPU_CORES.least ? barred : Math.min(most, room / 2.18);
  if (q < CPU_CORES.least) return null;
  const gap = q * 0.18;
  const bar = barred >= CPU_CORES.least ? Math.max(3, q * 0.18) : 0;
  const total = 2 * q + gap + (bar > 0 ? gap + bar : 0);
  return {q, gap, bar, x0: e.cx - q - gap / 2, y0: top + (room - total) / 2};
}

const cpu: SymbolDef = {
  outline: chipOutline,
  marks: (c) => {
    const marks = chipPins(c);
    // Four big cores, two by two, with a die square inside each, and a thin cache bar under them: few big cores.
    const placed = processorOf(c);
    if (!placed) return marks;
    const {q, gap, bar, x0, y0} = placed;
    const busy = working(c);
    const turn = Math.floor(c.t / CPU_CORES.each) % 4;
    const resting = Math.floor(unit(c.seed, 49) * 4);
    const flash = c.activity.receiving > 0.6;
    for (let k = 0; k < 4; k++) {
      const x = x0 + (k % 2) * (q + gap);
      const y = y0 + Math.floor(k / 2) * (q + gap);
      const lit = flash || (busy ? k === turn : false);
      const dim = !busy && !flash && k === resting;
      marks.push({kind: 'line', points: rectLine(x, y, x + q, y + q), width: 0.6, fill: {ink: lit ? 'glow' : 'box', share: lit ? 0.6 : dim ? 0.3 : 0.1}, whole: true, sharp: true, jitter: 0.2});
      const die = q * 0.25;
      marks.push({kind: 'line', points: rectLine(x + die, y + die, x + q - die, y + q - die), width: 0.4, whole: true, sharp: true, jitter: 0.1});
      // A line of code runs across the core at work: three short dashes, sliding along it.
      if (busy && k === turn && !flash) {
        const slide = ((c.t % CPU_CORES.code) / CPU_CORES.code) * q * 0.5;
        for (let j = 0; j < 3; j++) {
          const cy = y + q * (0.3 + 0.2 * j);
          const from = x + q * 0.12 + slide * (j === 1 ? 0.6 : 1);
          marks.push({kind: 'line', points: [{x: from, y: cy}, {x: Math.min(x + q * 0.88, from + q * (0.3 - 0.06 * j)), y: cy}], width: 0.35, ink: 'text', whole: true, jitter: 0});
        }
      }
    }
    // The cache bar under them, where there is room for it.
    if (bar > 0) {
      const by = y0 + 2 * q + 2 * gap;
      marks.push({kind: 'line', points: rectLine(x0, by, x0 + 2 * q + gap, by + bar), width: 0.45, fill: {ink: 'box', share: 0.25}, whole: true, sharp: true, jitter: 0.15});
    }
    return marks;
  },
  ring: chipRing,
};

/** A stopwatch: how tall its crown is over its body, where its body starts, and how round the corners of its body are. */
const watchOf = (c: SymbolContext): {crown: number; top: number; round: number} => {
  const crown = clamp(0.1 * c.h, 6, 16);
  const top = c.inset + crown;
  return {crown, top, round: Math.min(0.45 * (c.h - c.inset - top), 0.3 * c.w)};
};

/** How far a stopwatch's crown goes down when a count starts, in px; how strong the wedge of what it has read stands. */
export const STOPWATCH = {press: 2, rest: 0.22, again: 0.42, slice: 0.55} as const;

/** The angle of a stopwatch's hand for a reading, in radians clockwise from twelve: once round every `turn`. */
export const handAngle = (reading: number, turn: number): number => (reading / Math.max(1e-9, turn)) * 2 * Math.PI;

/** A slice of a dial from one angle to another, clockwise from twelve, as a closed shape round its middle. */
const wedge = (centre: Point, radius: number, from: number, to: number): Point[] => {
  const count = Math.max(2, Math.ceil(((to - from) / (2 * Math.PI)) * 36));
  return [centre, ...Array.from({length: count + 1}, (_, k) => {
    const a = from + ((to - from) * k) / count;
    return {x: centre.x + Math.sin(a) * radius, y: centre.y - Math.cos(a) * radius};
  })];
};

/** The smallest dial worth drawing above the reading; under it, the dial stands beside the reading if it is larger there. */
export const DIAL_LEAST = 14;

/**
 * Where a stopwatch's dial is: in the room above its label and reading, as an icon is; or, in a box too short for
 * that (a second line on a crowded stage leaves no square for an icon), on the left of the text, in the middle of the
 * body, as large as the room there allows. Either way inside its body, clear of both passes round it (`standOff`).
 * Null when neither has room for one of 7 px.
 */
export function dialOf(c: SymbolContext): {centre: Point; radius: number} | null {
  const {top, round: body} = watchOf(c);
  const e = emblemOf(c);
  const keep = standOff(c, 0.7, 0.5);
  const above = e ? Math.min(e.w * 0.46, (aboveText(c, 2) - top - keep) / 2) : 0;
  const high = {centre: {x: e?.cx ?? c.w / 2, y: aboveText(c, 2) - above}, radius: above};
  // Beside the text: in the left end of the body, as round as the body is there, and left of the text. The room for it
  // is the body drawn `keep` further in, with corners `keep` less round; a dial of radius r fits in it with its middle
  // r in from the left, or further right where the middle of the end is in the round of its corners.
  const x0 = c.inset + keep;
  const x1 = c.left - CLEAR - c.border / 2 - 3;
  const middle = (top + c.h - c.inset) / 2;
  const half = (c.h - c.inset - top) / 2 - keep;
  const round = Math.max(0, body - keep);
  const leftOf = (r: number): number => (round > half && round > r ? x0 + round - Math.sqrt(Math.max(0, (round - r) ** 2 - (round - half) ** 2)) : x0 + r);
  // The largest that fits left of the text, found by halving to a hundredth of a pixel: the larger, the further right its middle.
  const fits = (r: number): boolean => leftOf(r) + r <= x1;
  let [small, large] = [0, Math.max(0, Math.min(half, 30))];
  if (fits(large)) small = large;
  else {
    for (let k = 0; k < 14; k++) {
      const r = (small + large) / 2;
      if (fits(r)) small = r;
      else large = r;
    }
  }
  const low = {centre: {x: leftOf(small), y: middle}, radius: small};
  const best = above >= DIAL_LEAST || above >= low.radius ? high : low;
  return best.radius >= 7 ? best : null;
}

const stopwatch: SymbolDef = {
  // The wide round body of a clock, with no legs, under its crown.
  outline: (c, i) => {
    const {top, round} = watchOf(c);
    const d = i - c.inset;
    return polygonRim(rr(i, top + d, c.w - i, c.h - i, round - d * 0.5));
  },
  marks: (c) => {
    const {crown, top} = watchOf(c);
    const i = c.inset;
    const cx = c.w / 2;
    const dial = c.dial;
    const press = dial ? dial.press * STOPWATCH.press : 0;
    const marks: Mark[] = [];
    // Its crown: a stem and a rounded cap on top in the middle, pressed down when a count starts.
    const cap = {half: 0.07 * c.w, top: i + 0.5 + press, bottom: i + crown * 0.5 + press};
    const r = (cap.bottom - cap.top) / 2;
    marks.push({kind: 'line', points: [...arc(cx - cap.half + r, cap.top + r, r, r, Math.PI / 2, 1.5 * Math.PI, 6), ...arc(cx + cap.half - r, cap.top + r, r, r, -Math.PI / 2, Math.PI / 2, 6)], closed: true, width: 0.7, fill: {ink: 'box', share: 0.4}, whole: true, jitter: 0.2});
    for (const side of [-1, 1]) marks.push({kind: 'line', points: [{x: cx + side * 0.02 * c.w, y: cap.bottom}, {x: cx + side * 0.02 * c.w, y: top + 1}], width: 0.6, whole: true, jitter: 0.1});
    // A small button on its upper right shoulder, turned 30 degrees.
    const {round} = watchOf(c);
    const shoulder = {x: c.w - i - round + Math.cos(-Math.PI / 3) * (round + 2.5), y: top + round + Math.sin(-Math.PI / 3) * (round + 2.5)};
    const tilt = Math.PI / 6;
    const button = (dx: number, dy: number): Point => ({x: shoulder.x + dx * Math.cos(tilt) - dy * Math.sin(tilt), y: shoulder.y + dx * Math.sin(tilt) + dy * Math.cos(tilt)});
    const bw = clamp(0.03 * c.w, 4, 8);
    marks.push({kind: 'line', points: [button(-bw, -2), button(bw, -2), button(bw, 2.5), button(-bw, 2.5)], closed: true, width: 0.55, fill: {ink: 'box', share: 0.4}, whole: true, sharp: true, jitter: 0.15});
    // Its dial, in the room above its reading or, where that is too tight, beside it: the hand goes once round for
    // every turn of the reading.
    const place = dialOf(c);
    if (!place) return marks;
    const {centre, radius} = place;
    marks.push({kind: 'line', points: arc(centre.x, centre.y, radius, radius, 0, 2 * Math.PI, 24), closed: true, width: 0.7, fill: {ink: 'panel', share: 0}, whole: true});
    const face = radius - c.border * 0.45;
    if (dial) {
      // What it has read stands as a light wedge from twelve, the full dial and a stronger one once it has gone round;
      // the slice a running count adds is in the count's colour, settling into the wedge when it stops.
      const turns = dial.reading / Math.max(1e-9, dial.turn);
      if (turns >= 1) marks.push({kind: 'line', points: arc(centre.x, centre.y, face, face, 0, 2 * Math.PI, 24), closed: true, width: 0, fill: {ink: 'box', share: STOPWATCH.rest}, whole: true});
      const part = turns >= 1 ? turns - Math.floor(turns) : turns;
      if (part > 0.004) marks.push({kind: 'line', points: wedge(centre, face, 0, part * 2 * Math.PI), closed: true, width: 0, fill: {ink: 'box', share: turns >= 1 ? STOPWATCH.again : STOPWATCH.rest}, whole: true, sharp: true});
      const from = Math.max(dial.from, Math.floor(turns) * dial.turn);
      if (dial.run > 0.01 && dial.reading - from > 1e-6) {
        const a0 = handAngle(from, dial.turn) % (2 * Math.PI);
        const a1 = a0 + handAngle(dial.reading - from, dial.turn);
        marks.push({kind: 'line', points: wedge(centre, face, a0, Math.min(a1, a0 + 2 * Math.PI)), closed: true, width: 0, fill: {ink: 'dial', share: STOPWATCH.slice * dial.run}, whole: true, sharp: true});
      }
    }
    // Ticks round the dial, every third one longer: four of them on a small dial.
    const ticks = radius >= 16 ? 12 : 4;
    for (let k = 0; k < ticks; k++) {
      const a = (k / ticks) * 2 * Math.PI;
      const long = ticks === 4 || k % 3 === 0;
      const r0 = radius * (long ? 0.68 : 0.8);
      marks.push({kind: 'line', points: [{x: centre.x + Math.sin(a) * r0, y: centre.y - Math.cos(a) * r0}, {x: centre.x + Math.sin(a) * radius * 0.9, y: centre.y - Math.cos(a) * radius * 0.9}], width: long ? 0.5 : 0.35, whole: true, jitter: 0.1});
    }
    const angle = handAngle(dial?.reading ?? 0, dial?.turn ?? 1);
    const reach = radius * 0.78;
    marks.push({kind: 'line', points: [centre, {x: centre.x + Math.sin(angle) * reach, y: centre.y - Math.cos(angle) * reach}], width: 0.85, ink: c.down > 0.5 ? 'fail' : 'text', whole: true, jitter: 0.1});
    marks.push({kind: 'dot', c: centre, r: 1.8, ink: c.down > 0.5 ? 'fail' : 'text'});
    return marks;
  },
  ring: (c) => {
    const {top} = watchOf(c);
    return {x: 0, y: top, w: c.w, h: c.h - top};
  },
};

// ---------------------------------------------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------------------------------------------

/** How far a person's head may move towards its label: dipping while it waits (1.2 px) and breathing (0.6 px), with the tilt of its chin. */
export const HEAD_MOTION = 2.5;
/**
 * Where the top of a person's hair is at rest, from the top of the box: room for the head to bob up (1.2 px) and
 * breathe (0.6 px), and for the hair's own line.
 */
export const HEAD_TOP = 4.5;

/** Where a person stands in its box: its head, the line of its shoulders, and how far in its shoulders come. */
export type PersonPlace = {hx: number; hy: number; r: number; shoulders: number; drop: number; side: number; round: number};

/**
 * A person: a head as large as the room above the label allows, sitting on round shoulders over a chest that falls
 * to the corners of the box, the label written across the chest. Where the label comes near the shoulders, they
 * make way for it as every outline does.
 */
export function personPlace(c: SymbolContext): PersonPlace {
  const i = c.inset;
  // From the top of its hair, 2 px under the top of the box, to its chin, clear of the label, with room left for its
  // head to dip and sway (`HEAD_MOTION`).
  const room = aboveText(c, 1) - HEAD_TOP - HEAD_MOTION;
  const r = clamp(room / 2.24, 6, Math.min(0.16 * c.w, 56));
  const hy = HEAD_TOP + r * 1.23;
  const shoulders = hy + 0.74 * r;
  const drop = clamp(0.035 * c.h, 2, 7);
  // Round shoulders, set in a little from the sides of the box, over a chest that falls straight to its bottom corners.
  const round = clamp(Math.min(0.62 * (c.h - i - shoulders - drop), 0.2 * c.w), 6, 56);
  const side = i + clamp(0.085 * c.w, 6, 28);
  return {hx: c.w / 2, hy, r, shoulders, drop, side, round};
}

/**
 * How high the top of a person's body is at `x`, from the top of the box: on the line from its neck down to the
 * corner of its shoulder, where its first pass runs (the round of the shoulder only lowers it there).
 */
export function torsoTop(c: SymbolContext, p: PersonPlace, x: number): number {
  const neck = {x: p.hx + Math.sign(x - p.hx) * 0.5 * p.r, y: p.hy + 0.45 * p.r};
  if (Math.abs(x - p.hx) <= 0.5 * p.r) return neck.y;
  const corner = {x: x < p.hx ? p.side : c.w - p.side, y: p.shoulders + p.drop};
  return neck.y + clamp((x - neck.x) / (corner.x - neck.x), 0, 1) * (corner.y - neck.y);
}

/** The smallest head a person is drawn with: smaller, and its box stays a plain box. */
export const LEAST_HEAD = 7;

const user: SymbolDef = {
  character: 'person',
  // A box with no room for a head above its label (the most crowded ones) stays a plain box, as it has no icon today.
  fits: (c) => (aboveText(c, 1) - HEAD_TOP - HEAD_MOTION) / 2.24 >= LEAST_HEAD,
  outline: (c, i) => {
    const p = personPlace(c);
    const d = i - c.inset;
    const side = p.side + d;
    // The neck runs inside the head, which is drawn over it.
    const neck = p.hy + 0.45 * p.r;
    return polygonRim([
      {x: p.hx - 0.5 * p.r, y: neck, r: 0},
      {x: p.hx + 0.5 * p.r, y: neck, r: 0},
      {x: c.w - side, y: p.shoulders + p.drop + d, r: p.round},
      {x: c.w - i, y: c.h - i, r: 5},
      {x: i, y: c.h - i, r: 5},
      {x: side, y: p.shoulders + p.drop + d, r: p.round},
    ]);
  },
};

// ---------------------------------------------------------------------------------------------------------------

/** The symbol of every kind but `box`, which is drawn as the whiteboard's plain box with its icon. */
export const SYMBOLS: Readonly<Partial<Record<NodeKind, SymbolDef>>> = {
  user,
  client,
  mobile,
  server,
  service,
  database,
  cache,
  queue,
  loadbalancer,
  gateway,
  cdn,
  storage,
  worker,
  broker,
  lock,
  clock,
  cloud,
  dns,
  llm,
  agent,
  mcp,
  tool,
  file,
  key,
  tower,
  router,
  datacenter,
  gpu,
  cpu,
  stopwatch,
};

export const symbolOf = (kind: NodeKind | null | undefined): SymbolDef | null => (kind ? (SYMBOLS[kind] ?? null) : null);

/** What a box drawn as a thing of its own is (`art`, style 2), in place of its kind: the USB-C plug is MCP's symbol. */
export const ART_SYMBOLS: Readonly<Record<NodeArt, SymbolDef>> = {plug, usbc: mcp, barrel, wide, shop};

/**
 * The ring round a character's head, clockwise. The label is outside it, under the head, so the way it makes way
 * for text is inwards: its points face in.
 */
export const headRing = (p: PersonPlace): RimPoint[] => circleRim({x: p.hx, y: p.hy - 0.06 * p.r}, 1.38 * p.r, 1.2 * p.r, 18).map((q) => ({...q, nx: -q.nx, ny: -q.ny}));
