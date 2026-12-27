import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../../core/constants';
import {hexToRgba, theme} from '../../theme';

/**
 * A phosphor screen: black with fine scan lines, a faint green grid and a soft
 * bar of light that travels down the screen. Gradients only.
 */
export const TerminalBackground: React.FC<{accent: string}> = () => {
  const frame = useCurrentFrame();
  const progress = frame / TOTAL_FRAMES;
  // The bar crosses the screen four times in a video.
  const bar = ((progress * 4) % 1) * 130 - 15;
  return (
    <AbsoluteFill style={{backgroundColor: theme.bg}}>
      <AbsoluteFill style={{background: `radial-gradient(1200px 1500px at 50% 45%, ${theme.bgSoft} 0%, ${theme.bg} 70%, #020402 100%)`}} />
      <AbsoluteFill
        style={{
          backgroundImage: [`linear-gradient(${hexToRgba('#4ADE80', 0.07)} 1.5px, transparent 1.5px)`, `linear-gradient(90deg, ${hexToRgba('#4ADE80', 0.07)} 1.5px, transparent 1.5px)`].join(', '),
          backgroundSize: '54px 54px, 54px 54px',
        }}
      />
      <AbsoluteFill style={{background: `linear-gradient(180deg, transparent ${bar - 14}%, ${hexToRgba('#4ADE80', 0.07)} ${bar}%, transparent ${bar + 3}%)`}} />
      <AbsoluteFill style={{backgroundImage: `repeating-linear-gradient(180deg, ${hexToRgba('#000000', 0.26)} 0px, ${hexToRgba('#000000', 0.26)} 2px, transparent 2px, transparent 6px)`}} />
    </AbsoluteFill>
  );
};
