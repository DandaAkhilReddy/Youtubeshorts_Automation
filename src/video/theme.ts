import {WIDTH} from '../core/constants';
import type {ColorName, NodeKind} from '../core/storyboard';

export const COLOR_HEX: Record<ColorName, string> = {
  cyan: '#22D3EE',
  violet: '#A78BFA',
  amber: '#FBBF24',
  green: '#34D399',
  red: '#F87171',
  pink: '#F472B6',
  blue: '#60A5FA',
  slate: '#94A3B8',
};

export const theme = {
  bg: '#060A14',
  bgSoft: '#0B1222',
  panel: '#111A2E',
  panelTop: '#172238',
  line: 'rgba(148, 163, 184, 0.42)',
  text: '#F8FAFC',
  textDim: '#9FB0C8',
  ok: COLOR_HEX.green,
  fail: COLOR_HEX.red,
  fontLatin: '"Anek Latin", sans-serif',
  fontMono: '"JetBrains Mono", monospace',
} as const;

/** Default colour of each kind of box. */
export const KIND_COLOR: Record<NodeKind, ColorName> = {
  user: 'blue',
  client: 'blue',
  mobile: 'blue',
  server: 'cyan',
  service: 'cyan',
  worker: 'cyan',
  database: 'violet',
  storage: 'violet',
  cache: 'amber',
  queue: 'pink',
  broker: 'pink',
  loadbalancer: 'green',
  gateway: 'green',
  cdn: 'green',
  dns: 'green',
  cloud: 'blue',
  lock: 'red',
  clock: 'slate',
  llm: 'violet',
  agent: 'pink',
  mcp: 'cyan',
  tool: 'amber',
  file: 'slate',
  key: 'amber',
  box: 'slate',
};

export type Rect = {x: number; y: number; width: number; height: number};

/**
 * Layout of the 1080x1920 frame.
 *
 * The Shorts player draws its own UI over the video: back/search icons at the
 * top, the like/comment/share column down the right edge of the lower half, and
 * the channel name and title across the bottom. YouTube publishes no pixel spec
 * for it, so these zones follow the conservative end of what is measured in
 * practice. Nothing that matters is drawn outside `SAFE`.
 */
export const SAFE = {top: 150, bottom: 1490, left: 48, right: 936};

/** Header block: series label, title, progress line. Sits above the button column, so it may use the full width. */
export const HEADER: Rect = {x: 56, y: 150, width: WIDTH - 112, height: 190};

/** Where scenes draw their diagram. Narrower than the frame on the right to stay clear of the button column. */
export const STAGE: Rect = {x: 56, y: 380, width: 880, height: 990};

/** Gap between the bottom of the stage and the centre line of the callout strip. */
const CALLOUT_OFFSET = 62;

/**
 * Centre of the strip under the stage where short callouts, the opening hook and
 * the end card appear. Keeping them in one fixed place means they can never land
 * on top of a box.
 */
export const calloutCentre = (stage: Rect): {x: number; y: number} => ({
  x: stage.x + stage.width / 2,
  y: stage.y + stage.height + CALLOUT_OFFSET,
});

/** Where burned-in captions go when they are enabled; the stage shrinks to make room above the callout strip. */
export const STAGE_WITH_CAPTIONS: Rect = {...STAGE, height: 800};
export const CAPTIONS: Rect = {x: 76, y: STAGE.y + 800 + 124, width: 840, height: 150};

/** Type sizes that stay readable on a phone. Nothing on a diagram goes below `small`. */
export const TYPE = {label: 42, callout: 44, technical: 30, small: 26} as const;

export const hexToRgba = (hex: string, alpha: number): string => {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export const colorOf = (color: ColorName | undefined, kind: NodeKind): string =>
  COLOR_HEX[color ?? KIND_COLOR[kind]];
