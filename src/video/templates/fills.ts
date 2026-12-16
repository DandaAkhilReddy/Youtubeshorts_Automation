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

/**
 * The fill of a box `lit` 0 to 1 by a highlight (or a value that just changed) in `glow`: as far as the look's `lit`
 * towards a pale share (`own`) of the highlight's colour, so that a lit box turns a pastel of its highlight rather
 * than a muddy mix of two marker colours.
 */
export function litFill(fills: Fills, rest: string, glow: string, lit: number, panel: string): string {
  const share = fills.lit * Math.min(1, Math.max(0, lit));
  if (share <= 0 || !HEX.test(rest) || !HEX.test(glow) || !HEX.test(panel)) return rest;
  return mix(rest, mix(panel, glow, fills.own), share);
}
