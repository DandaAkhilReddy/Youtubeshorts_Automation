import React from 'react';
import {GROUP_TITLE_SPACING, groupTitleBox} from '../../scenes/diagram/layout';
import {TYPE, hexToRgba, theme} from '../../theme';
import type {GroupFrameProps} from '../types';

/** A dashed frame behind the boxes of a group, with its title in the top left corner. */
export const ClassicGroupFrame: React.FC<GroupFrameProps> = ({box, label, color, glow, dim, appear}) => {
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  // The title is drawn where the layout says it is, which is where the lint looks for it.
  const title = groupTitleBox(box, label);
  return (
    <div style={{position: 'absolute', left, top, opacity: appear * (1 - 0.7 * dim)}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: box.w,
          height: box.h,
          borderRadius: theme.card.radius + 2,
          border: `3px dashed ${hexToRgba(color, 0.5 + 0.4 * glow)}`,
          background: hexToRgba(color, 0.05 + 0.06 * glow),
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: title.cx - title.w / 2 - left,
          top: title.cy - title.h / 2 - top,
          height: title.h,
          lineHeight: `${title.h}px`,
          fontFamily: theme.fontMono,
          fontWeight: 700,
          fontSize: TYPE.small,
          letterSpacing: GROUP_TITLE_SPACING,
          textTransform: 'uppercase',
          color: hexToRgba(color, 0.95),
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </div>
    </div>
  );
};
