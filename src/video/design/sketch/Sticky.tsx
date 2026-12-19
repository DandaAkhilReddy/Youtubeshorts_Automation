import React from 'react';
import {theme} from '../../theme';

/** The shadow under a note's lifted bottom edge, in the look's own paper shadow. */
export const paperShadow = (alpha: number): string => `rgba(${theme.paper.shadowRgb}, ${Number((alpha * theme.paper.shadow).toFixed(3))})`;

/** How far a note's shadow reaches under the bottom edge of its paper, in px (the second shadow below: 16 down, 12 in, 14 of blur). */
export const SHADOW_BELOW = 18;

/** The tallest the hook or the end card may be once tilted, in px: notes about the diagram share their strip. */
export const STRIP_HEIGHT = 120;

/** The largest tilt, in degrees, at which a note `width` x `height` px still fits the strip; never more than `most`. */
export function tiltFor(width: number, height: number, most: number): number {
  const room = Math.max(0, Math.min(1, (STRIP_HEIGHT - height) / Math.max(1, width)));
  return Math.min(most, (Math.asin(room) * 180) / Math.PI);
}

/**
 * A sticky note pressed onto the board: flat paper (`paper` of the look) with square corners and ink writing, its
 * bottom edge lifted a little off the board, which is all the shadow it casts. The hook and the end card are
 * written on one.
 */
export const StickyNote: React.FC<{style: React.CSSProperties; children: React.ReactNode}> = ({style, children}) => (
  <div
    style={{
      position: 'absolute',
      background: theme.paper.fill,
      color: theme.paper.ink,
      borderRadius: 3,
      boxShadow: `0 1px 1px ${paperShadow(0.18)}, 0 16px 14px -12px ${paperShadow(0.42)}`,
      whiteSpace: 'nowrap',
      ...style,
    }}
  >
    {children}
  </div>
);
