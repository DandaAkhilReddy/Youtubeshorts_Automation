import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../../core/constants';
import {hexToRgba, theme} from '../../theme';

/**
 * Dark backdrop with a slow-drifting dot grid and two soft colour washes.
 * Built from gradients only (no blur filters), so it costs almost nothing to render.
 */
export const MidnightBackground: React.FC<{accent: string}> = ({accent}) => {
  const frame = useCurrentFrame();
  const drift = (frame / TOTAL_FRAMES) * 120;
  const sway = Math.sin((frame / TOTAL_FRAMES) * Math.PI * 2);
  return (
    <AbsoluteFill style={{backgroundColor: theme.bg}}>
      <AbsoluteFill
        style={{
          background: [
            `radial-gradient(900px 700px at ${20 + sway * 6}% 12%, ${hexToRgba(accent, 0.16)}, transparent 70%)`,
            `radial-gradient(1000px 800px at ${85 - sway * 6}% 78%, ${hexToRgba('#7C3AED', 0.14)}, transparent 70%)`,
            `linear-gradient(180deg, ${theme.bgSoft} 0%, ${theme.bg} 55%, #04070E 100%)`,
          ].join(', '),
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(${hexToRgba('#94A3B8', 0.17)} 2px, transparent 2.5px)`,
          backgroundSize: '54px 54px',
          backgroundPosition: `0px ${-drift}px`,
          maskImage: 'linear-gradient(180deg, transparent 4%, black 22%, black 78%, transparent 98%)',
          WebkitMaskImage: 'linear-gradient(180deg, transparent 4%, black 22%, black 78%, transparent 98%)',
        }}
      />
    </AbsoluteFill>
  );
};
