import React from 'react';
import {useCurrentFrame} from 'remotion';
import {HOOK_FRAMES, type HookProps} from '../../chrome/Hook';
import {clamp01, easeIn, ramp} from '../../kit/anim';
import {fitFontSize, textWidth} from '../../kit/text';
import {calloutCentre} from '../../theme';
import {faceFor} from './faces';
import {StickyNote, tiltFor} from './Sticky';

const SIZE_MAX = 62;
const PAD_X = 30;
const PAD_Y = 13;
const LINE = 1.15;

/**
 * The opening line, written on a sticky note slapped onto the board at a slight angle. It is there, whole, from
 * the first frame, and peels off and drops away just before the diagram takes over. The text is fitted as the
 * first design fits it, with the widths of the handwriting it is set in.
 */
export const SketchHook: React.FC<HookProps> = ({text, stage}) => {
  const frame = useCurrentFrame();
  if (frame >= HOOK_FRAMES) return null;
  const centre = calloutCentre(stage);
  const face = faceFor(text, 'heavy');
  const fontSize = fitFontSize(text, stage.width - 90, SIZE_MAX, face.metrics);
  const width = textWidth(text, fontSize, face.metrics) + 2 * PAD_X;
  const height = fontSize * LINE + 2 * PAD_Y;
  const tilt = -tiltFor(width, height, 2.6);
  const off = easeIn(ramp(frame, HOOK_FRAMES - 10, 10));
  return (
    <StickyNote
      style={{
        left: centre.x,
        top: centre.y,
        // tiltFor bounds the tilt for a turn about the middle; this note turns about a point near its top left, which
        // lifts it by 0.3 of its width times the sine of the tilt. Taking that back keeps it inside its strip.
        transform: `translate(-50%, calc(-50% + ${(off * 46 + 0.3 * width * Math.abs(Math.sin((tilt * Math.PI) / 180))).toFixed(1)}px)) rotate(${(tilt - off * 5).toFixed(2)}deg)`,
        transformOrigin: '20% 0%',
        opacity: clamp01(1 - off),
        padding: `${PAD_Y}px ${PAD_X}px`,
        fontFamily: face.family,
        fontWeight: face.weight,
        fontSize,
        lineHeight: LINE,
      }}
    >
      {text}
    </StickyNote>
  );
};
