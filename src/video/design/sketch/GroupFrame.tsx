import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import type {Box} from '../../kit/geometry';
import {canDraw, fitFontSize} from '../../kit/text';
import {GROUP_TITLE_SPACING, groupTitleBox} from '../../scenes/diagram/layout';
import {TYPE, hexToRgba, theme, dimTo} from '../../theme';
import type {GroupFrameProps} from '../types';
import {HAND_LEAST} from './faces';
import {boilOf, handLoop, revealPattern} from './hand';

/** Largest size of the handwritten title. */
const TITLE_MAX = 30;

/** How a group's title is set: in the handwriting, or as the layout measured it. */
export type GroupTitleSetting = {fontFamily: string; fontWeight: number; fontSize: number; letterSpacing: number; textTransform: 'none' | 'uppercase'};

/**
 * The title of a group, in the room the layout gives it (`groupTitleBox`, measured as capitals of the technical
 * font). It is handwritten when the handwriting fits that room at `TYPE.small` or more. A title in capitals, such
 * as "AWS", is wider in the handwriting than in the technical font and would come out smaller than anything else
 * on the board; it is written as the layout measured it instead: technical capitals at `TYPE.small`, spaced as
 * measured, which fill the room exactly.
 */
export function sketchGroupTitle(frame: Box, label: string): GroupTitleSetting {
  const room = groupTitleBox(frame, label).w;
  const face = theme.display;
  const size = face && canDraw(label, face.metrics) ? fitFontSize(label, room, TITLE_MAX, face.metrics) : 0;
  if (face && size >= HAND_LEAST) return {fontFamily: face.family, fontWeight: face.weight, fontSize: size, letterSpacing: 0, textTransform: 'none'};
  return {fontFamily: theme.fontMono, fontWeight: 700, fontSize: TYPE.small, letterSpacing: GROUP_TITLE_SPACING, textTransform: 'uppercase'};
}

/**
 * A group on the whiteboard: a loose dashed loop drawn round its boxes with a marker of the group's colour, and
 * its name written in the top left corner (see `sketchGroupTitle`). The name takes no more room than the layout
 * measured for it, so no arrow or box it was checked against can meet it. The loop draws itself in like every
 * other stroke.
 */
export const SketchGroupFrame: React.FC<GroupFrameProps> = ({box, label, color, glow, dim, appear, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const shown = clamp01(appear);
  const loop = handLoop(box.w, box.h, {inset: 0, radius: 34, seed, boil, start: 0.02, overshoot: 40, drift: 5, bow: 4.5, jitter: 1.3});
  const pattern = revealPattern(loop.length * shown, loop.length, 17, 13);
  // The room the layout gives the title, which is where the layout checks look for it.
  const title = groupTitleBox(box, label);
  const setting = sketchGroupTitle(box, label);
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  const pad = 12;
  return (
    <div style={{position: 'absolute', left, top, width: box.w, height: box.h, opacity: dimTo(clamp01(dim), 0.62)}}>
      <svg width={box.w + 2 * pad} height={box.h + 2 * pad} viewBox={`${-pad} ${-pad} ${box.w + 2 * pad} ${box.h + 2 * pad}`} style={{position: 'absolute', left: -pad, top: -pad, overflow: 'visible'}}>
        {shown > 0.002 ? (
          <path d={loop.d} fill="none" stroke={hexToRgba(color, 0.72 + 0.28 * clamp01(glow))} strokeWidth={3 + 1.2 * clamp01(glow)} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={pattern} />
        ) : null}
      </svg>
      <div
        style={{
          position: 'absolute',
          left: title.cx - title.w / 2 - left,
          top: title.cy - title.h / 2 - top,
          height: title.h,
          display: 'flex',
          alignItems: 'center',
          ...setting,
          lineHeight: 1,
          color,
          whiteSpace: 'nowrap',
          opacity: clamp01((shown - 0.25) / 0.5),
        }}
      >
        {label}
      </div>
    </div>
  );
};
