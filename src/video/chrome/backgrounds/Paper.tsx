import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../../core/constants';
import {hexToRgba, theme} from '../../theme';

/**
 * A warm page with a faint dot grid and two pale washes of colour that sway
 * a little. Gradients only.
 */
export const PaperBackground: React.FC<{accent: string}> = ({accent}) => {
  const frame = useCurrentFrame();
  const drift = (frame / TOTAL_FRAMES) * 108;
  const sway = Math.sin((frame / TOTAL_FRAMES) * Math.PI * 2);
  return (
    <AbsoluteFill style={{backgroundColor: theme.bg}}>
      <AbsoluteFill
        style={{
          background: [
            `radial-gradient(900px 760px at ${16 + sway * 5}% 10%, ${hexToRgba(accent, 0.13)}, transparent 70%)`,
            `radial-gradient(1000px 860px at ${88 - sway * 5}% 82%, ${hexToRgba('#F59E0B', 0.12)}, transparent 70%)`,
            `linear-gradient(180deg, ${theme.bgSoft} 0%, ${theme.bg} 100%)`,
          ].join(', '),
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(${hexToRgba('#475569', 0.2)} 2px, transparent 2.5px)`,
          backgroundSize: '54px 54px',
          backgroundPosition: `0px ${-drift}px`,
        }}
      />
    </AbsoluteFill>
  );
};
