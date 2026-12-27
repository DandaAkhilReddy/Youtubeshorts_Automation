import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../../core/constants';
import {hexToRgba, theme} from '../../theme';

/**
 * An evening sky: plum at the top, a band of magenta, and a low orange glow that
 * rises a little over the video, with a scatter of faint stars. Gradients only.
 */
export const SunsetBackground: React.FC<{accent: string}> = () => {
  const frame = useCurrentFrame();
  const progress = frame / TOTAL_FRAMES;
  const sway = Math.sin(progress * Math.PI * 2);
  return (
    <AbsoluteFill style={{backgroundColor: theme.bg}}>
      <AbsoluteFill
        style={{
          background: [
            `radial-gradient(1500px 900px at ${50 + sway * 4}% ${108 - progress * 6}%, ${hexToRgba('#FB923C', 0.5)}, transparent 68%)`,
            `radial-gradient(1200px 900px at ${12 - sway * 4}% 70%, ${hexToRgba('#DB2777', 0.28)}, transparent 70%)`,
            `radial-gradient(1000px 800px at ${90 + sway * 3}% 18%, ${hexToRgba('#7C3AED', 0.3)}, transparent 70%)`,
            `linear-gradient(180deg, ${theme.bg} 0%, ${theme.bgSoft} 46%, #4A154B 78%, #7A2A3F 100%)`,
          ].join(', '),
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: [`radial-gradient(${hexToRgba('#FFF7ED', 0.3)} 1.6px, transparent 2.2px)`, `radial-gradient(${hexToRgba('#FFF7ED', 0.18)} 1.2px, transparent 1.8px)`].join(', '),
          backgroundSize: '190px 170px, 130px 150px',
          backgroundPosition: `40px ${30 - progress * 40}px, 95px ${110 - progress * 70}px`,
          maskImage: 'linear-gradient(180deg, black 0%, black 40%, transparent 72%)',
          WebkitMaskImage: 'linear-gradient(180deg, black 0%, black 40%, transparent 72%)',
        }}
      />
    </AbsoluteFill>
  );
};
