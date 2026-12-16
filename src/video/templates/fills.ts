import type {NodeKind} from '../../core/storyboard';
import {mix} from './surfaces';
import type {FillRole, Fills} from './types';

/**
 * The role every kind of box is filled by in a look that fills its pictures (`Look.fills`): what holds data is warm
 * yellow, an app lavender, a person light blue, a service mint, a model or the hardware it runs on coral, a piece of
 * the network sand, and anything else a pale grey.
 */
export const FILL_ROLE: Record<NodeKind, FillRole> = {
  database: 'data',
  storage: 'data',
  cache: 'data',
  client: 'app',
  mobile: 'app',
  user: 'person',
  server: 'service',
  service: 'service',
  worker: 'service',
  mcp: 'service',
  tool: 'service',
  gateway: 'service',
  loadbalancer: 'service',
  llm: 'model',
  agent: 'model',
  gpu: 'model',
  cpu: 'model',
  datacenter: 'model',
  cloud: 'network',
  cdn: 'network',
  dns: 'network',
  tower: 'network',
  router: 'network',
  broker: 'network',
  queue: 'network',
  file: 'plain',
  key: 'plain',
  lock: 'plain',
  clock: 'plain',
  stopwatch: 'plain',
  box: 'plain',
};

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * What the body of a box is filled with at rest: its role's fill when it is drawn in its kind's own colour
 * (`kindColor`), and a pale share of its colour when the storyboard gave it one of its own, or when it is no kind of
 * thing (the block of a lane). Pure: the colours are handed in.
 */
export function restFill(fills: Fills, kind: NodeKind | null | undefined, color: string, kindColor: (kind: NodeKind) => string, panel: string): string {
  if (kind && color.toLowerCase() === kindColor(kind).toLowerCase()) return fills.body[FILL_ROLE[kind]];
  return HEX.test(color) && HEX.test(panel) ? mix(panel, color, fills.own) : fills.body.plain;
}

/** How far from grey a fill has to be, in the widest gap between two of its channels (0 to 255), to have a colour of its own a highlight can deepen. */
export const HUED = 24;
/** How much further from its own grey a highlight takes a fill with a colour of its own, at most: the same hue, stronger. */
export const VIVID = 1.7;

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
const hexOf = (channels: readonly number[]): string => `#${channels.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** The relative luminance of a colour given as channels 0 to 255 (WCAG): what the readability of words on it goes by. */
function luminance(c: readonly number[]): number {
  const lin = (x: number): number => {
    const v = Math.min(255, Math.max(0, x)) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c[0]!) + 0.7152 * lin(c[1]!) + 0.0722 * lin(c[2]!);
}

/**
 * A fill in the same hue, `VIVID` times as far from the grey of its own lightness, and exactly as light as it was to
 * the eye: a highlighter gone over twice. The stretched colour is raised or lowered as a whole until its luminance is
 * the fill's own, so that the words on it stay exactly as readable.
 */
export function vivid(fill: string): string {
  const c = rgb(fill);
  const grey = (c[0] + c[1] + c[2]) / 3;
  const stretched = c.map((x) => grey + (x - grey) * VIVID);
  const want = luminance(c);
  const at = (shift: number): number[] => stretched.map((x) => Math.min(255, Math.max(0, x + shift)));
  // Bisection on a shift of all three channels: the luminance of the shifted colour only grows with the shift.
  let low = -255;
  let high = 255;
  for (let k = 0; k < 24; k++) {
    const mid = (low + high) / 2;
    if (luminance(at(mid)) < want) low = mid;
    else high = mid;
  }
  return hexOf(at(high));
}

/**
 * The fill of a box `lit` 0 to 1 by a highlight (or a value that just changed) in `glow`. A fill with a colour of its
 * own keeps it and turns stronger, as far as the look's `lit` towards `vivid` of it: two colours are never mixed into
 * a muddy third, and the highlight's own colour shows on the marker gone over it (the second pass, the underline,
 * the ring). A fill that is nearly grey has no colour to deepen; it turns towards a pale share (`own`) of the
 * highlight's colour instead, which is a clean pastel of it.
 */
export function litFill(fills: Fills, rest: string, glow: string, lit: number, panel: string): string {
  const share = fills.lit * Math.min(1, Math.max(0, lit));
  if (share <= 0 || !HEX.test(rest) || !HEX.test(glow) || !HEX.test(panel)) return rest;
  const c = rgb(rest);
  const hued = Math.max(...c) - Math.min(...c) >= HUED;
  return mix(rest, hued ? vivid(rest) : mix(panel, glow, fills.own), share);
}
