import React from 'react';
import {PacketHead} from '../../kit/Packet';
import {hexToRgba} from '../../theme';
import type {PacketProps} from '../types';

/** How far behind the head each dot of the tail is, as a share of the way. */
const TAIL = [0.05, 0.1, 0.15, 0.2, 0.26];

/** A bright head in the shape the look gives messages, with a tail of fading dots. */
export const ClassicPacket: React.FC<PacketProps> = ({at, r, color, halo}) => {
  const head = at(0);
  return (
    <>
      {TAIL.map((back, index) => {
        const p = at(back);
        return <circle key={index} cx={p.x} cy={p.y} r={r * (0.8 - index * 0.12)} fill={hexToRgba(color, 0.34 - index * 0.06)} />;
      })}
      <PacketHead x={head.x} y={head.y} r={r} color={color} halo={halo} />
    </>
  );
};
