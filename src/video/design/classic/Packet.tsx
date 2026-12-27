import React from 'react';
import type {Cargo} from '../../../core/storyboard';
import type {Point} from '../../kit/geometry';
import {PacketHead} from '../../kit/Packet';
import {hexToRgba, theme} from '../../theme';
import type {PacketProps} from '../types';

/** How far behind the head each dot of the tail is, as a share of the way. */
const TAIL = [0.05, 0.1, 0.15, 0.2, 0.26];

/** A thing a message travels as (`cargo`, style 2), within `r` of its head: an envelope, a slip or a question mark. */
const CargoShape: React.FC<{cargo: Cargo; head: Point; r: number; color: string}> = ({cargo, head, r, color}) => {
  const paper = {fill: theme.chip, stroke: color, strokeWidth: 3, strokeLinejoin: 'round' as const};
  const line = {fill: 'none', stroke: color, strokeWidth: 3, strokeLinecap: 'round' as const};
  if (cargo === 'question') {
    return (
      <>
        <circle cx={head.x} cy={head.y} r={0.9 * r} {...paper} />
        <text x={head.x} y={head.y + 0.45 * r} textAnchor="middle" fontFamily={theme.fontLatin} fontWeight={800} fontSize={1.3 * r} fill={color}>
          ?
        </text>
      </>
    );
  }
  const [w, h] = cargo === 'envelope' ? [1.9 * r, 1.32 * r] : [1.4 * r, 1.8 * r];
  const [x, y] = [head.x - w / 2, head.y - h / 2];
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={0.12 * r} {...paper} />
      {cargo === 'envelope' ? (
        <path d={`M ${x + 2} ${y + 2} L ${head.x} ${head.y + 0.1 * r} L ${x + w - 2} ${y + 2}`} {...line} />
      ) : (
        <path d={[0.3, 0.5, 0.7].map((share) => `M ${x + 0.22 * w} ${y + share * h} h ${0.56 * w}`).join(' ')} {...line} />
      )}
    </>
  );
};

/** A bright head in the shape the look gives messages, with a tail of fading dots; a locked one is a padlock, and one that travels as a thing is that thing. */
export const ClassicPacket: React.FC<PacketProps> = ({at, r, color, halo, lock, cargo}) => {
  const head = at(0);
  return (
    <>
      {TAIL.map((back, index) => {
        const p = at(back);
        return <circle key={index} cx={p.x} cy={p.y} r={(cargo ? r * 0.3 : r) * (0.8 - index * 0.12)} fill={hexToRgba(color, 0.34 - index * 0.06)} />;
      })}
      {cargo ? (
        <CargoShape cargo={cargo} head={head} r={r} color={color} />
      ) : lock ? (
        <>
          <path d={`M ${head.x - 0.6 * r} ${head.y - 0.6 * r} v ${-0.5 * r} a ${0.6 * r} ${0.6 * r} 0 0 1 ${1.2 * r} 0 v ${0.5 * r}`} fill="none" stroke={color} strokeWidth={0.3 * r} strokeLinecap="round" />
          <rect x={head.x - r} y={head.y - 0.7 * r} width={2 * r} height={1.5 * r} rx={0.25 * r} fill={color} />
        </>
      ) : (
        <PacketHead x={head.x} y={head.y} r={r} color={color} halo={halo} />
      )}
    </>
  );
};
