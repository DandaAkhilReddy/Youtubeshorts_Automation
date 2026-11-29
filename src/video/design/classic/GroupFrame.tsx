import React from 'react';
import {TYPE, hexToRgba, theme} from '../../theme';
import type {GroupFrameProps} from '../types';

/** A dashed frame behind the boxes of a group, with its title in the top left corner. */
export const ClassicGroupFrame: React.FC<GroupFrameProps> = ({box, label, color, glow, dim, appear}) => (
  <div
    style={{
      position: 'absolute',
      left: box.cx - box.w / 2,
      top: box.cy - box.h / 2,
      width: box.w,
      height: box.h,
      borderRadius: theme.card.radius + 2,
      border: `3px dashed ${hexToRgba(color, 0.5 + 0.4 * glow)}`,
      background: hexToRgba(color, 0.05 + 0.06 * glow),
      opacity: appear * (1 - 0.7 * dim),
    }}
  >
    <div
      style={{
        position: 'absolute',
        left: 22,
        top: 10,
        fontFamily: theme.fontMono,
        fontWeight: 700,
        fontSize: TYPE.small,
        letterSpacing: 1.5,
        textTransform: 'uppercase',
        color: hexToRgba(color, 0.95),
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </div>
  </div>
);
