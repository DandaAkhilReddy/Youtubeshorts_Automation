import React from 'react';
import {useCurrentFrame} from 'remotion';
import {HOOK_FRAMES, type HookProps} from '../../chrome/Hook';
import {clamp01, easeIn, ramp} from '../../kit/anim';
import {fitFontSize, textWidth} from '../../kit/text';
import {STRIP_REACH, calloutCentre, type Rect} from '../../theme';
import {faceFor} from './faces';
import {SHADOW_BELOW, StickyNote, tiltFor} from './Sticky';

const SIZE_MAX = 62;
const PAD_X = 30;
const PAD_Y = 13;
const LINE = 1.15;
/** How far the note drops as it peels off, at most: the room the strip leaves under it decides, below. */
const DROP = 46;
/** How much further it turns as it peels off, in degrees. */
const PEEL_TURN = 5;

/** Where the hook's note is at a frame: its size, the drop and the tilt it is drawn with, and the corners of its paper. */
export type SketchHookPlace = {width: number; height: number; fontSize: number; drop: number; tilt: number; corners: Array<{x: number; y: number}>; off: number};

/**
 * The paper of the note at `frame`, in px of the frame: turned about a point near its top left, and turning further
 * and dropping as it peels off over its last ten frames. It turns and drops only as far as the strip leaves it room,
 * so that nothing of it reaches past the strip's band (`STRIP_REACH`), where the cast's lane begins in a video that
 * draws the cast: a note that fills the band fades where it is.
 */
export function sketchHookPlace(text: string, stage: Rect, frame: number, castBelow = false): SketchHookPlace {
  const centre = calloutCentre(stage);
  const face = faceFor(text, 'heavy');
  const fontSize = fitFontSize(text, stage.width - 90, SIZE_MAX, face.metrics);
  const width = textWidth(text, fontSize, face.metrics) + 2 * PAD_X;
  const height = fontSize * LINE + 2 * PAD_Y;
  // With the cast below the strip its shadow stays in the band too: the note turns less and sits a little higher.
  const below = castBelow ? SHADOW_BELOW : 0;
  const rest = castBelow ? -Math.min(tiltFor(width, height, 2.6), (Math.asin(Math.max(0, Math.min(1, (2 * STRIP_REACH - below - height) / Math.max(1, width)))) * 180) / Math.PI) : -tiltFor(width, height, 2.6);
  const off = easeIn(ramp(frame, HOOK_FRAMES - 10, 10));
  // tiltFor bounds the tilt for a turn about the middle; this note turns about a point near its top left, which lifts
  // it by 0.3 of its width times the sine of the tilt. Taking that back keeps it inside its strip.
  const settle = 0.3 * width * Math.abs(Math.sin((rest * Math.PI) / 180));
  const band = {top: centre.y - STRIP_REACH, bottom: centre.y + STRIP_REACH - below};
  // How far it sits higher than the middle of the strip, so that its shadow fits under it (only with the cast below).
  let lift = 0;
  const cornersAt = (tilt: number, drop: number): Array<{x: number; y: number}> => {
    const a = (tilt * Math.PI) / 180;
    const origin = {x: 0.2 * width, y: 0};
    const shift = {x: -width / 2, y: -height / 2 + settle + drop - lift};
    return [
      {x: 0, y: 0},
      {x: width, y: 0},
      {x: 0, y: height},
      {x: width, y: height},
    ].map((p) => {
      const dx = p.x - origin.x;
      const dy = p.y - origin.y;
      return {x: centre.x + origin.x + shift.x + dx * Math.cos(a) - dy * Math.sin(a), y: centre.y + origin.y + shift.y + dx * Math.sin(a) + dy * Math.cos(a)};
    });
  };
  if (castBelow) {
    const ys = cornersAt(rest, 0).map((corner) => corner.y);
    lift = Math.max(0, Math.min(Math.max(...ys) - band.bottom, Math.min(...ys) - band.top));
  }
  const fits = (tilt: number): boolean => cornersAt(tilt, 0).every((corner) => corner.y >= band.top && corner.y <= band.bottom);
  // The furthest it can turn in its band, in twentieths of the turn it is due.
  let share = 1;
  while (share > 0 && !fits(rest - off * PEEL_TURN * share)) share = Math.max(0, share - 0.05);
  const tilt = rest - off * PEEL_TURN * share;
  const lowest = Math.max(...cornersAt(tilt, 0).map((corner) => corner.y));
  const drop = Math.max(0, Math.min(off * DROP, band.bottom - lowest));
  return {width, height, fontSize, drop: settle + drop - lift, tilt, corners: cornersAt(tilt, drop), off};
}

/**
 * The opening line, written on a sticky note slapped onto the board at a slight angle. It is there, whole, from
 * the first frame, and peels off and drops away just before the diagram takes over. The text is fitted as the
 * first design fits it, with the widths of the handwriting it is set in.
 */
export const SketchHook: React.FC<HookProps> = ({text, stage, castBelow}) => {
  const frame = useCurrentFrame();
  if (frame >= HOOK_FRAMES) return null;
  const centre = calloutCentre(stage);
  const face = faceFor(text, 'heavy');
  const place = sketchHookPlace(text, stage, frame, castBelow === true);
  return (
    <StickyNote
      style={{
        left: centre.x,
        top: centre.y,
        transform: `translate(-50%, calc(-50% + ${place.drop.toFixed(1)}px)) rotate(${place.tilt.toFixed(2)}deg)`,
        transformOrigin: '20% 0%',
        opacity: clamp01(1 - place.off),
        padding: `${PAD_Y}px ${PAD_X}px`,
        fontFamily: face.family,
        fontWeight: face.weight,
        fontSize: place.fontSize,
        lineHeight: LINE,
      }}
    >
      {text}
    </StickyNote>
  );
};
