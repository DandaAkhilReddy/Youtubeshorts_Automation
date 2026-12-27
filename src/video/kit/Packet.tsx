import React from 'react';
import {hexToRgba, theme} from '../theme';

/**
 * The head of a travelling message, in the shape the template gives messages.
 * SVG: draw it inside an <svg> or a <g>.
 */
export const PacketHead: React.FC<{x: number; y: number; r: number; color: string; halo?: number}> = ({x, y, r, color, halo = 0.22}) => {
  switch (theme.motion.packet) {
    case 'ring':
      return (
        <>
          <circle cx={x} cy={y} r={r * 2} fill={hexToRgba(color, halo)} />
          <circle cx={x} cy={y} r={r * 0.95} fill={theme.chip} stroke={color} strokeWidth={r * 0.5} />
          <circle cx={x} cy={y} r={r * 0.32} fill={color} />
        </>
      );
    case 'square': {
      const side = r * 1.8;
      return (
        <>
          <rect x={x - side} y={y - side} width={side * 2} height={side * 2} fill={hexToRgba(color, halo)} />
          <rect x={x - side / 2} y={y - side / 2} width={side} height={side} fill={color} />
          <rect x={x - side * 0.2} y={y - side * 0.2} width={side * 0.4} height={side * 0.4} fill={theme.spark} opacity={0.9} />
        </>
      );
    }
    case 'dot':
      return (
        <>
          <circle cx={x} cy={y} r={r * 2} fill={hexToRgba(color, halo)} />
          <circle cx={x} cy={y} r={r} fill={color} />
          <circle cx={x} cy={y} r={r * 0.45} fill={theme.spark} opacity={0.9} />
        </>
      );
  }
};
