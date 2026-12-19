import React from 'react';
import {useCurrentFrame} from 'remotion';
import {END_CARD_DELAY, type EndCardProps} from '../../chrome/EndCard';
import {clamp01, pop} from '../../kit/anim';
import {textWidth} from '../../kit/text';
import {calloutCentre, theme, type Rect} from '../../theme';
import {faceFor} from './faces';
import {StickyNote, tiltFor} from './Sticky';

const LINE_SIZE = 40;
const HANDLE_SIZE = 34;
const GAP = 18;
/** Padding of the note, both sides together, with a little to spare, as the first design counts its chrome. */
const CHROME = 66;
const PAD_Y = 16;

/** How much the note has to shrink for its line and handle to fit the stage side by side; 1 when they fit as they are. */
export function stickyEndScale(line: string, handle: string | null, stage: Rect): number {
  const width = textWidth(line, LINE_SIZE, faceFor(line, 'latin').metrics) + (handle ? GAP + textWidth(handle, HANDLE_SIZE, faceFor(handle, 'mono').metrics) : 0) + CHROME;
  return Math.min(1, (stage.width - 24) / width);
}

/**
 * The end card: a second sticky note, pressed on at the opposite slant to the first once the narration has
 * finished, with the channel's line in ink and its handle in the look's coloured marker for paper. The diagram stays
 * on the board behind it.
 */
export const SketchEndCard: React.FC<EndCardProps> = ({from, line, handle, stage}) => {
  const frame = useCurrentFrame();
  const appear = pop(frame, from + END_CARD_DELAY);
  if (appear <= 0.01) return null;
  const centre = calloutCentre(stage);
  const fit = stickyEndScale(line, handle, stage);
  const lineFace = faceFor(line, 'latin');
  const handleFace = handle ? faceFor(handle, 'mono') : null;
  const width = (textWidth(line, LINE_SIZE, lineFace.metrics) + (handle && handleFace ? GAP + textWidth(handle, HANDLE_SIZE, handleFace.metrics) : 0) + CHROME) * fit;
  const tilt = tiltFor(width, (LINE_SIZE * 1.2 + 2 * PAD_Y) * fit, 2.2);
  const settle = 1 - clamp01(appear);
  return (
    <StickyNote
      style={{
        left: centre.x,
        top: centre.y,
        transform: `translate(-50%, calc(-50% - ${(settle * 40).toFixed(1)}px)) rotate(${(tilt + settle * 6).toFixed(2)}deg) scale(${fit.toFixed(3)})`,
        opacity: clamp01(appear * 2),
        display: 'flex',
        alignItems: 'baseline',
        gap: GAP,
        padding: `${PAD_Y}px ${CHROME / 2}px`,
      }}
    >
      <span style={{fontFamily: lineFace.family, fontWeight: lineFace.weight, fontSize: LINE_SIZE, lineHeight: 1.2}}>{line}</span>
      {handle && handleFace ? <span style={{fontFamily: handleFace.family, fontWeight: handleFace.weight, fontSize: HANDLE_SIZE, lineHeight: 1.2, color: theme.paper.mark}}>{handle}</span> : null}
    </StickyNote>
  );
};
