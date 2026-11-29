import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {canDraw, fitFontSize, textWidth} from '../../kit/text';
import {TYPE, hexToRgba, theme} from '../../theme';
import type {GroupFrameProps} from '../types';
import {boilOf, handLoop, revealPattern} from './hand';

/** Where the layout measured the title of a group: inside the top left corner of its frame. */
const TITLE_LEFT = 25;
const TITLE_TOP = 13;
const TITLE_HEIGHT = TYPE.small * 1.3;
/** Largest size of the handwritten title. */
const TITLE_MAX = 30;

/**
 * A group on the whiteboard: a loose dashed loop drawn round its boxes with a marker of the group's colour, and
 * its name handwritten in the top left corner. The name takes no more room than the layout measured for it, so
 * no arrow or box it was checked against can meet it. The loop draws itself in like every other stroke.
 */
export const SketchGroupFrame: React.FC<GroupFrameProps> = ({box, label, color, glow, dim, appear, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const shown = clamp01(appear);
  const loop = handLoop(box.w, box.h, {inset: 0, radius: 34, seed, boil, start: 0.02, overshoot: 40, drift: 5, bow: 4.5, jitter: 1.3});
  const pattern = revealPattern(loop.length * shown, loop.length, 17, 13);
  // The room the layout gave the title, measured as the first design writes it.
  const room = textWidth(label.toUpperCase(), TYPE.small, 'mono') + Array.from(label).length * 1.5;
  const face = theme.display;
  const handwritten = face !== null && canDraw(label, face.metrics);
  const fontSize = handwritten ? fitFontSize(label, room, TITLE_MAX, face.metrics) : fitFontSize(label, room, TYPE.small, 'latin');
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  const pad = 12;
  return (
    <div style={{position: 'absolute', left, top, width: box.w, height: box.h, opacity: 1 - 0.62 * clamp01(dim)}}>
      <svg width={box.w + 2 * pad} height={box.h + 2 * pad} viewBox={`${-pad} ${-pad} ${box.w + 2 * pad} ${box.h + 2 * pad}`} style={{position: 'absolute', left: -pad, top: -pad, overflow: 'visible'}}>
        {shown > 0.002 ? (
          <path d={loop.d} fill="none" stroke={hexToRgba(color, 0.72 + 0.28 * clamp01(glow))} strokeWidth={3 + 1.2 * clamp01(glow)} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={pattern} />
        ) : null}
      </svg>
      <div
        style={{
          position: 'absolute',
          left: TITLE_LEFT,
          top: TITLE_TOP,
          height: TITLE_HEIGHT,
          display: 'flex',
          alignItems: 'center',
          fontFamily: handwritten ? face.family : theme.fontLatin,
          fontWeight: handwritten ? face.weight : 700,
          fontSize,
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
