import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01, pop} from '../kit/anim';
import {calloutCentre, hexToRgba, theme, type Rect} from '../theme';

/** A small pill that slides in once the narration has finished. The diagram stays on screen behind it. */
export const EndCard: React.FC<{from: number; line: string; handle: string | null; accent: string; stage: Rect}> = ({from, line, handle, accent, stage}) => {
  const frame = useCurrentFrame();
  const appear = pop(frame, from + 4);
  if (appear <= 0.01) return null;
  const centre = calloutCentre(stage);
  return (
    <div
      style={{
        position: 'absolute',
        left: centre.x,
        top: centre.y,
        transform: `translate(-50%, calc(-50% + ${((1 - clamp01(appear)) * 40).toFixed(1)}px)) scale(${(0.85 + 0.15 * appear).toFixed(3)})`,
        opacity: clamp01(appear),
        display: 'flex',
        alignItems: 'center',
        gap: 18,
        padding: '14px 30px',
        borderRadius: 999,
        background: hexToRgba(theme.bg, 0.94),
        border: `3px solid ${accent}`,
        boxShadow: `0 12px 40px rgba(0, 0, 0, 0.6), 0 0 34px ${hexToRgba(accent, 0.35)}`,
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{fontFamily: theme.fontLatin, fontWeight: 700, fontSize: 40, color: theme.text}}>{line}</span>
      {handle ? <span style={{fontFamily: theme.fontMono, fontWeight: 700, fontSize: 32, color: accent}}>{handle}</span> : null}
    </div>
  );
};
