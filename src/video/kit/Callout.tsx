import React from 'react';
import {hexToRgba, shadowColor, theme} from '../theme';
import {clamp01} from './anim';
import {chipBorder, chipDrop, chipEdge, chipFace, chipRadius} from './chip';
import {calloutFontSize} from './text';

// The sizes of a callout are plain arithmetic and live with the other text measurements.
export {calloutMaxWidth, calloutWidth} from './text';

/**
 * A stretch of a scene, in its own frames, during which the strip under the
 * stage belongs to something else: the opening hook or the end card.
 */
export type StripWindow = readonly [from: number, to: number];

const STRIP_FADE = 6;

/**
 * How visible a note in the strip may be at `frame`: 1 while the strip is free,
 * fading to 0 just before the hook or the end card takes it and back once it is
 * released. The three share one place so that they can never overlap a box, and
 * this keeps them from overlapping each other.
 */
export function stripClear(frame: number, busy: readonly StripWindow[] = []): number {
  let taken = 0;
  for (const [from, to] of busy) {
    const rise = Math.min(1, Math.max(0, (frame - (from - STRIP_FADE)) / STRIP_FADE));
    const fall = Math.min(1, Math.max(0, (frame - to) / STRIP_FADE));
    taken = Math.max(taken, rise * (1 - fall));
  }
  return 1 - taken;
}

export type CalloutProps = {
  text: string;
  /** Centre of the box, in pixels of the frame. */
  x: number;
  y: number;
  color: string;
  /** 0 = absent, 1 = fully in. */
  appear: number;
  maxWidth: number;
};

/**
 * A short note in a rounded box. Every scene type draws its notes with this, so
 * a note looks the same on a diagram, a sequence, a ring or a log, and none of
 * them can be wider than the stage.
 */
export const Callout: React.FC<CalloutProps> = ({text, x, y, color, appear, maxWidth}) => {
  if (appear <= 0.001) return null;
  const face = chipFace(color, 0.94);
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        transform: `translate(-50%, -50%) scale(${(0.8 + 0.2 * appear).toFixed(3)})`,
        opacity: clamp01(appear),
        padding: '10px 22px',
        borderRadius: chipRadius(16),
        background: face.fill,
        border: `${chipBorder(2.5)}px solid ${chipEdge(color)}`,
        color: face.text,
        fontFamily: theme.fontLatin,
        fontWeight: 700,
        fontSize: calloutFontSize(text, maxWidth),
        lineHeight: 1.15,
        // A note too wide even at its smallest size wraps onto a second line, which still fits the callout strip.
        width: 'max-content',
        maxWidth,
        boxSizing: 'border-box',
        textAlign: 'center',
        textWrap: 'balance',
        boxShadow: chipDrop() ?? `0 10px 30px ${shadowColor(0.5)}, 0 0 26px ${hexToRgba(color, 0.25 * theme.glow)}`,
      }}
    >
      {text}
    </div>
  );
};
