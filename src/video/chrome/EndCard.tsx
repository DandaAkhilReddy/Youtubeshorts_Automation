import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01, pop} from '../kit/anim';
import {textWidth} from '../kit/text';
import {calloutCentre, hexToRgba, shadowColor, theme, type Rect} from '../theme';

/** Frames between the last spoken word and the end card starting to slide in. */
export const END_CARD_DELAY = 4;

const LINE_SIZE = 40;
const HANDLE_SIZE = 32;
const GAP = 18;
/** Horizontal padding and border of the pill. */
const CHROME = 66;

/** How much the end card has to shrink for its line and handle to fit the stage side by side; 1 when they fit as they are. */
export function endCardScale(line: string, handle: string | null, stage: Rect): number {
  const width = textWidth(line, LINE_SIZE) + (handle ? GAP + textWidth(handle, HANDLE_SIZE, 'mono') : 0) + CHROME;
  return Math.min(1, (stage.width - 24) / width);
}

/** A small pill that slides in once the narration has finished. The diagram stays on screen behind it. */
export type EndCardProps = {
  /** The frame of the last spoken word. */
  from: number;
  line: string;
  handle: string | null;
  accent: string;
  stage: Rect;
};

export const EndCard: React.FC<EndCardProps> = ({from, line, handle, accent, stage}) => {
  const frame = useCurrentFrame();
  const appear = pop(frame, from + END_CARD_DELAY);
  if (appear <= 0.01) return null;
  const centre = calloutCentre(stage);
  const fit = endCardScale(line, handle, stage);
  return (
    <div
      style={{
        position: 'absolute',
        left: centre.x,
        top: centre.y,
        transform: `translate(-50%, calc(-50% + ${((1 - clamp01(appear)) * 40).toFixed(1)}px)) scale(${((0.85 + 0.15 * appear) * fit).toFixed(3)})`,
        opacity: clamp01(appear),
        display: 'flex',
        alignItems: 'center',
        gap: GAP,
        padding: '14px 30px',
        borderRadius: 999,
        background: hexToRgba(theme.chip, 0.94),
        border: `3px solid ${accent}`,
        boxShadow: `0 12px 40px ${shadowColor(0.6)}, 0 0 34px ${hexToRgba(accent, 0.35 * theme.glow)}`,
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{fontFamily: theme.fontLatin, fontWeight: 700, fontSize: LINE_SIZE, color: theme.text}}>{line}</span>
      {handle ? <span style={{fontFamily: theme.fontMono, fontWeight: 700, fontSize: HANDLE_SIZE, color: accent}}>{handle}</span> : null}
    </div>
  );
};
