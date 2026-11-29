import React from 'react';
import {useCurrentFrame} from 'remotion';
import {KindIcon} from '../../kit/icons';
import {unit} from '../../kit/seed';
import type {CardIconProps} from '../types';
import {boilOf} from './hand';

/**
 * The icon of a box, drawn the way the box is: a firm pass of the marker and a faint second one a pixel or two
 * off it, the whole set a few degrees askew. The second pass boils with the outline, so the icon is as alive as
 * the box around it without being redrawn into something else.
 */
export const SketchIcon: React.FC<CardIconProps> = ({kind, size, color, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const tilt = (unit(seed, 61) * 2 - 1) * 3;
  // The second pass sits off the first by a steady amount in a direction of its own, nudged on every boil.
  const angle = unit(seed, 64) * Math.PI * 2 + (unit(seed + 31 * (boil + 1), 62) * 2 - 1) * 0.5;
  const off = size * 0.035 + (unit(seed + 31 * (boil + 1), 63) * 2 - 1) * 0.5;
  const dx = Math.cos(angle) * off;
  const dy = Math.sin(angle) * off;
  return (
    <div style={{position: 'relative', width: size, height: size, transform: `rotate(${tilt.toFixed(2)}deg)`}}>
      <div style={{position: 'absolute', inset: 0, transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`, opacity: 0.4}}>
        <KindIcon kind={kind} size={size} color={color} strokeWidth={1.6} />
      </div>
      <KindIcon kind={kind} size={size} color={color} strokeWidth={3.1} />
    </div>
  );
};
