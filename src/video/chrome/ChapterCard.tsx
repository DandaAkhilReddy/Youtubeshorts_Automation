import React from 'react';
import {easeOut, ramp} from '../kit/anim';
import {fitFontSize} from '../kit/text';
import {theme} from '../theme';
import type {ChapterCardProps} from '../design/types';

/**
 * The first design's card between two chapters: the chapter's number on a round badge of the leading colour and its
 * title under it, coming in over the first frames of the card and going over its last, as a scene changes.
 */
export const ChapterCard: React.FC<ChapterCardProps> = ({box, number, title, frame, durationInFrames, accent}) => {
  if (frame < 0 || frame >= durationInFrames) return null;
  const tempo = theme.tempo;
  const shown = easeOut(ramp(frame, 0, tempo.change.enter)) * (1 - ramp(frame, durationInFrames - tempo.change.leave, tempo.change.leave - 1));
  if (shown <= 0.001) return null;
  const size = Math.max(44, Math.floor(fitFontSize(title, box.width - 80, 92, 'heavy')));
  return (
    <div style={{position: 'absolute', left: box.x, top: box.y, width: box.width, height: box.height, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 44, opacity: shown}}>
      <div style={{width: 200, height: 200, borderRadius: 999, background: accent, color: theme.onColor, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: theme.fontLatin, fontWeight: 800, fontSize: 110}}>{number}</div>
      <div style={{fontFamily: theme.fontLatin, fontWeight: 800, fontSize: size, color: theme.text, whiteSpace: 'nowrap'}}>{title}</div>
    </div>
  );
};
