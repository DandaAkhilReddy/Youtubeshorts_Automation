import React from 'react';
import type {NodeArt, NodeKind} from '../../core/storyboard';

/**
 * Line icons on a 48x48 grid. Every icon is stroke-only so it takes the node's
 * colour and stays crisp at any size.
 */
const ICONS: Record<NodeKind, React.ReactNode> = {
  user: (
    <>
      <circle cx="24" cy="16" r="8" />
      <path d="M8 42c0-9 7-15 16-15s16 6 16 15" />
    </>
  ),
  client: (
    <>
      <rect x="8" y="9" width="32" height="23" rx="3" />
      <path d="M4 39h40" />
    </>
  ),
  mobile: (
    <>
      <rect x="14" y="5" width="20" height="38" rx="4" />
      <path d="M21 37h6" />
    </>
  ),
  server: (
    <>
      <rect x="7" y="7" width="34" height="14" rx="3" />
      <rect x="7" y="27" width="34" height="14" rx="3" />
      <path d="M13 14h.01M13 34h.01M21 14h14M21 34h14" />
    </>
  ),
  service: (
    <>
      <path d="M24 5l16 9.5v19L24 43 8 33.5v-19z" />
      <circle cx="24" cy="24" r="6" />
    </>
  ),
  worker: (
    <>
      <circle cx="24" cy="24" r="8" />
      <path d="M24 5v6M24 37v6M5 24h6M37 24h6M10.6 10.6l4.2 4.2M33.2 33.2l4.2 4.2M10.6 37.4l4.2-4.2M33.2 14.8l4.2-4.2" />
    </>
  ),
  database: (
    <>
      <ellipse cx="24" cy="11" rx="15" ry="6" />
      <path d="M9 11v26c0 3.3 6.7 6 15 6s15-2.7 15-6V11" />
      <path d="M9 24c0 3.3 6.7 6 15 6s15-2.7 15-6" />
    </>
  ),
  storage: (
    <>
      <ellipse cx="24" cy="11" rx="16" ry="5" />
      <path d="M8 11l4 27c.4 2.6 5.6 5 12 5s11.600-2.400 12-5l4-27" />
    </>
  ),
  cache: <path d="M27 4L11 27h11l-2 17 17-24H25z" />,
  queue: (
    <>
      <path d="M3 12h42M3 36h42" />
      <rect x="6" y="17" width="9" height="14" rx="2" />
      <rect x="19.500" y="17" width="9" height="14" rx="2" />
      <rect x="33" y="17" width="9" height="14" rx="2" />
    </>
  ),
  broker: (
    <>
      <circle cx="24" cy="24" r="6" />
      <path d="M19.800 19.800L11 11M28.200 19.800L37 11M19.800 28.200L11 37M28.200 28.200L37 37" />
      <circle cx="9" cy="9" r="3" />
      <circle cx="39" cy="9" r="3" />
      <circle cx="9" cy="39" r="3" />
      <circle cx="39" cy="39" r="3" />
    </>
  ),
  loadbalancer: (
    <>
      <circle cx="24" cy="9" r="5" />
      <path d="M24 14v8M24 22L10 33M24 22v11M24 22l14 11" />
      <circle cx="10" cy="38" r="4" />
      <circle cx="24" cy="38" r="4" />
      <circle cx="38" cy="38" r="4" />
    </>
  ),
  gateway: (
    <>
      <rect x="7" y="7" width="34" height="34" rx="6" />
      <path d="M15 24h18M27 18l6 6-6 6" />
    </>
  ),
  cdn: (
    <>
      <circle cx="24" cy="24" r="18" />
      <ellipse cx="24" cy="24" rx="8" ry="18" />
      <path d="M6 24h36" />
    </>
  ),
  dns: <path d="M24 5v38M24 10h13l5 5.500-5 5.500H24M24 25H11l-5 5.500 5 5.500h13" />,
  cloud: <path d="M14 38a9 9 0 0 1-1.200-17.900 12 12 0 0 1 23.200-2A9 9 0 0 1 35 38z" />,
  lock: (
    <>
      <rect x="10" y="21" width="28" height="21" rx="4" />
      <path d="M16 21v-6a8 8 0 0 1 16 0v6M24 29v5" />
    </>
  ),
  clock: (
    <>
      <circle cx="24" cy="24" r="18" />
      <path d="M24 13v11l8 5" />
    </>
  ),
  llm: (
    <>
      <rect x="11" y="11" width="26" height="26" rx="5" />
      <path d="M18 5v6M30 5v6M18 37v6M30 37v6M5 18h6M5 30h6M37 18h6M37 30h6" />
      <path d="M24 17l2.300 4.700L31 24l-4.700 2.300L24 31l-2.300-4.700L17 24l4.700-2.300z" />
    </>
  ),
  agent: (
    <>
      <rect x="9" y="15" width="30" height="25" rx="6" />
      <path d="M24 15V8M18 33h12M4 25v6M44 25v6" />
      <circle cx="24" cy="6" r="2" />
      <circle cx="18" cy="25" r="2.500" />
      <circle cx="30" cy="25" r="2.500" />
    </>
  ),
  mcp: (
    <>
      <path d="M17 5v10M31 5v10" />
      <rect x="11" y="15" width="26" height="13" rx="4" />
      <path d="M24 28v5a7 7 0 0 0 7 7h9" />
    </>
  ),
  tool: (
    <path d="M40.500 12.500l-7 7-5-5 7-7A10 10 0 0 0 22 20.500L7.500 35a4 4 0 0 0 5.600 5.600L27.600 26a10 10 0 0 0 12.900-13.500z" />
  ),
  file: (
    <>
      <path d="M12 5h17l8 8v30H12z" />
      <path d="M29 5v8h8M18 25h12M18 32h12" />
    </>
  ),
  key: (
    <>
      <circle cx="15" cy="24" r="8" />
      <path d="M23 24h20M36 24v7M42 24v5" />
    </>
  ),
  tower: (
    <>
      <path d="M17 44L24 13L31 44" />
      <path d="M18.6 37h10.8M20.4 29h7.2M18.6 37L27.6 29M29.4 37L20.4 29" />
      <path d="M16 5A9 9 0 0 0 16 19M32 5A9 9 0 0 1 32 19" />
      <circle cx="24" cy="10" r="2.5" />
    </>
  ),
  router: (
    <>
      <ellipse cx="24" cy="19" rx="18" ry="7" />
      <path d="M6 19v9c0 3.9 8 7 18 7s18-3.1 18-7v-9" />
      <path d="M15 16l-4 3 4 3M33 16l4 3-4 3M12 19h9M27 19h9" />
    </>
  ),
  datacenter: (
    <>
      <rect x="5" y="15" width="38" height="28" rx="2" />
      <path d="M11 15v-6h9v6M28 15v-6h9v6" />
      <rect x="10" y="20" width="7" height="17" rx="1" />
      <rect x="20.5" y="20" width="7" height="17" rx="1" />
      <rect x="31" y="20" width="7" height="17" rx="1" />
    </>
  ),
  gpu: (
    <>
      <rect x="9" y="9" width="30" height="30" rx="4" />
      <path d="M16 4v5M24 4v5M32 4v5M16 39v5M24 39v5M32 39v5M4 16h5M4 24h5M4 32h5M39 16h5M39 24h5M39 32h5" />
      <path d="M15 19h18M15 24h18M15 29h18M19 15v18M24 15v18M29 15v18" />
    </>
  ),
  cpu: (
    <>
      <rect x="9" y="9" width="30" height="30" rx="4" />
      <path d="M16 4v5M24 4v5M32 4v5M16 39v5M24 39v5M32 39v5M4 16h5M4 24h5M4 32h5M39 16h5M39 24h5M39 32h5" />
      <rect x="15" y="15" width="8" height="8" rx="1.5" />
      <rect x="25" y="15" width="8" height="8" rx="1.5" />
      <rect x="15" y="25" width="8" height="8" rx="1.5" />
      <rect x="25" y="25" width="8" height="8" rx="1.5" />
    </>
  ),
  stopwatch: (
    <>
      <circle cx="24" cy="27" r="16" />
      <path d="M19 5h10M24 5v6M24 27l6-7M35 14l3-3" />
    </>
  ),
  box: (
    <>
      <path d="M24 5l17 9v20l-17 9-17-9V14z" />
      <path d="M7 14l17 9 17-9M24 23v20" />
    </>
  ),
};

/**
 * How far the lines of each icon reach on its 48 grid, from their middles: a design that draws an icon adds half the
 * width of its strokes, and whatever else it does to them. tests/scenes/sketch.test.ts reads the shapes above again
 * and checks every number.
 */
export const ICON_LINES: Readonly<Record<NodeKind, {x0: number; y0: number; x1: number; y1: number}>> = {
  user: {x0: 8, y0: 8, x1: 40, y1: 42},
  client: {x0: 4, y0: 9, x1: 44, y1: 39},
  mobile: {x0: 14, y0: 5, x1: 34, y1: 43},
  server: {x0: 7, y0: 7, x1: 41, y1: 41},
  service: {x0: 8, y0: 5, x1: 40, y1: 43},
  worker: {x0: 5, y0: 5, x1: 43, y1: 43},
  database: {x0: 9, y0: 5, x1: 39, y1: 43},
  storage: {x0: 8, y0: 6, x1: 40, y1: 43},
  cache: {x0: 11, y0: 4, x1: 37, y1: 44},
  queue: {x0: 3, y0: 12, x1: 45, y1: 36},
  broker: {x0: 6, y0: 6, x1: 42, y1: 42},
  loadbalancer: {x0: 6, y0: 4, x1: 42, y1: 42},
  gateway: {x0: 7, y0: 7, x1: 41, y1: 41},
  cdn: {x0: 6, y0: 6, x1: 42, y1: 42},
  dns: {x0: 6, y0: 5, x1: 42, y1: 43},
  cloud: {x0: 5.13, y0: 9.99, x1: 45.47, y1: 38.02},
  lock: {x0: 10, y0: 7, x1: 38, y1: 42},
  clock: {x0: 6, y0: 6, x1: 42, y1: 42},
  llm: {x0: 5, y0: 5, x1: 43, y1: 43},
  agent: {x0: 4, y0: 4, x1: 44, y1: 40},
  mcp: {x0: 11, y0: 5, x1: 40, y1: 40},
  tool: {x0: 6.7, y0: 6.51, x1: 41.46, y1: 41.4},
  file: {x0: 12, y0: 5, x1: 37, y1: 43},
  key: {x0: 7, y0: 16, x1: 43, y1: 32},
  tower: {x0: 12.65, y0: 5, x1: 35.35, y1: 44},
  router: {x0: 6, y0: 12, x1: 42, y1: 35},
  datacenter: {x0: 5, y0: 9, x1: 43, y1: 43},
  gpu: {x0: 4, y0: 4, x1: 44, y1: 44},
  cpu: {x0: 4, y0: 4, x1: 44, y1: 44},
  stopwatch: {x0: 8, y0: 5, x1: 40, y1: 43},
  box: {x0: 7, y0: 5, x1: 41, y1: 43},
};

export const KindIcon: React.FC<{kind: NodeKind; size: number; color: string; strokeWidth?: number}> = ({
  kind,
  size,
  color,
  strokeWidth = 3,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    stroke={color}
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{display: 'block', overflow: 'visible'}}
  >
    {ICONS[kind]}
  </svg>
);

/** The things a box may be drawn as in place of its kind (`art`, style 2), on the same 48 grid: plugs and a shop front. */
const ART_ICONS: Record<NodeArt, React.ReactNode> = {
  plug: (
    <>
      <path d="M18 5v11M30 5v11" />
      <rect x="11" y="16" width="26" height="18" rx="5" />
      <path d="M24 34v9" />
    </>
  ),
  usbc: (
    <>
      <rect x="13" y="7" width="22" height="11" rx="5.5" />
      <path d="M19 12.5h10" />
      <rect x="10" y="20" width="28" height="15" rx="4" />
      <path d="M24 35v8" />
    </>
  ),
  barrel: (
    <>
      <path d="M20 18V9a4 4 0 0 1 8 0v9" />
      <path d="M20 13h8" />
      <rect x="14" y="19" width="20" height="17" rx="7" />
      <path d="M24 36v7" />
    </>
  ),
  wide: (
    <>
      <path d="M7 19l2-8h30l2 8" />
      <path d="M13 15v2M18.5 15v2M24 15v2M29.5 15v2M35 15v2" />
      <rect x="6" y="20" width="36" height="14" rx="4" />
      <path d="M24 34v9" />
    </>
  ),
  shop: (
    <>
      <path d="M8 16l3-9h26l3 9" />
      <path d="M8 16a4 4 0 0 0 8 0a4 4 0 0 0 8 0a4 4 0 0 0 8 0a4 4 0 0 0 8 0" />
      <path d="M11 21v20h26V21" />
      <path d="M20 41V30h8v11" />
    </>
  ),
};

export const ArtIcon: React.FC<{art: NodeArt; size: number; color: string; strokeWidth?: number}> = ({art, size, color, strokeWidth = 3}) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={{display: 'block', overflow: 'visible'}}>
    {ART_ICONS[art]}
  </svg>
);

/** Cross drawn over a failed node, or tick over a successful delivery. */
export const StatusMark: React.FC<{type: 'ok' | 'fail'; size: number; color: string}> = ({type, size, color}) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={color} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round">
    {type === 'ok' ? <path d="M10 25l9 9 19-20" /> : <path d="M12 12l24 24M36 12L12 36" />}
  </svg>
);
