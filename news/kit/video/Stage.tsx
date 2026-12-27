/** The stage: what every shot returns, and things drawn over the picture in stage px. */
import type {CSSProperties, ReactNode} from 'react';
import {H, paneStage, W} from '../core/zones';

export const FULL: CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  get width() {
    return W;
  },
  get height() {
    return H;
  },
};
export const Stage = ({
  children,
  light = 1,
}: {
  children: ReactNode;
  /** Exposure of the whole picture. */ light?: number;
}) => (
  <div
    style={{
      ...FULL,
      overflow: 'hidden',
      background: '#05070B',
      filter: light !== 1 ? `brightness(${light})` : undefined,
    }}
  >
    {children}
  </div>
);
/** Over the photograph, in stage px: a light on its way, a number that flies. */
export const Over = ({children}: {children: ReactNode}) => (
  <div style={{...FULL, pointerEvents: 'none'}}>{children}</div>
);

/** Everything drawn inside is drawn on a stage of w x 1080 at x: React draws a component's children before its next sibling. */
const Set = ({w}: {w: number | null}) => {
  paneStage(w);
  return null;
};
export const OnPane = ({
  x,
  w,
  dx = 0,
  children,
}: {
  x: number;
  w: number;
  /** It slides in from here. */ dx?: number;
  children: ReactNode;
}) => (
  <div
    style={{
      position: 'absolute',
      left: x,
      top: 0,
      width: w,
      height: 1080,
      overflow: 'hidden',
      transform: dx ? `translateX(${dx}px)` : undefined,
    }}
  >
    <Set w={w} />
    {children}
    <Set w={null} />
  </div>
);
