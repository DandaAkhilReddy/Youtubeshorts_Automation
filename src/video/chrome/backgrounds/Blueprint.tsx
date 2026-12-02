import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../../core/constants';
import {hexToRgba, theme} from '../../theme';

/**
 * Drawing paper: a fine grid with a heavier line every fifth square, drifting
 * slowly sideways, darker towards the edges. Gradients only.
 */
export const BlueprintBackground: React.FC<{accent: string}> = () => {
  const frame = useCurrentFrame();
  const drift = (frame / TOTAL_FRAMES) * 108;
  const fine = hexToRgba('#DBEAFE', 0.1);
  const heavy = hexToRgba('#DBEAFE', 0.2);
  return (
    <AbsoluteFill style={{backgroundColor: theme.bg}}>
      <AbsoluteFill style={{background: `radial-gradient(1300px 1500px at 50% 42%, ${theme.bgSoft} 0%, ${theme.bg} 62%, #072848 100%)`}} />
      <AbsoluteFill
        style={{
          backgroundImage: [
            `linear-gradient(${heavy} 2px, transparent 2px)`,
            `linear-gradient(90deg, ${heavy} 2px, transparent 2px)`,
            `linear-gradient(${fine} 1.5px, transparent 1.5px)`,
            `linear-gradient(90deg, ${fine} 1.5px, transparent 1.5px)`,
          ].join(', '),
          backgroundSize: '270px 270px, 270px 270px, 54px 54px, 54px 54px',
          backgroundPosition: `${-drift}px 0px`,
        }}
      />
    </AbsoluteFill>
  );
};
