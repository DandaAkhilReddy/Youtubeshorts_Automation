import React from 'react';
import {AbsoluteFill} from 'remotion';
import {KindIcon} from '../../kit/icons';
import {angleOn, arrowHead} from '../../kit/geometry';
import {theme} from '../../theme';
import {classic} from '../classic';
import type {CardIconProps, CardShellProps, Design, PacketProps, WireProps} from '../types';

const INK = '#111111';

const Backdrop: React.FC<{accent: string}> = () => <AbsoluteFill style={{backgroundColor: theme.bg}} />;

/** A flat tile in the box's colour with a thick black outline and a hard shadow. */
const Shell: React.FC<CardShellProps> = ({color, failed, dim, clip, children}) => (
  <div
    style={{
      position: 'absolute',
      inset: 0,
      opacity: 1 - 0.72 * dim,
      clipPath: clip,
      borderRadius: theme.card.radius,
      background: failed > 0.5 ? '#D9D9D9' : color,
      border: `${theme.card.border}px solid ${INK}`,
      boxShadow: `8px 8px 0 ${INK}`,
    }}
  >
    {children}
  </div>
);

const Icon: React.FC<CardIconProps> = ({kind, size, color}) => <KindIcon kind={kind} size={size} color={color} strokeWidth={3.5} />;

const Wire: React.FC<WireProps> = ({curve, draw, lit, color, heads}) => (
  <>
    {lit > 0.02 ? <path d={curve.d} fill="none" stroke={color} strokeWidth={theme.stroke.width * 2.4} strokeLinecap="round" strokeDasharray={`${curve.length} ${curve.length}`} strokeDashoffset={curve.length * (1 - draw)} opacity={lit} /> : null}
    <path d={curve.d} fill="none" stroke={INK} strokeWidth={theme.stroke.width} strokeLinecap="round" strokeDasharray={`${curve.length} ${curve.length}`} strokeDashoffset={curve.length * (1 - draw)} />
    {draw > 0.9 ? <path d={arrowHead(curve.p1, angleOn(curve, 1), 16 * theme.stroke.head)} fill={INK} /> : null}
    {heads === 'both' && draw > 0.9 ? <path d={arrowHead(curve.p0, angleOn(curve, 0) + 180, 16 * theme.stroke.head)} fill={INK} /> : null}
  </>
);

const Packet: React.FC<PacketProps> = ({at, r, color}) => {
  const head = at(0);
  return <circle cx={head.x} cy={head.y} r={r * 1.25} fill={color} stroke={INK} strokeWidth={4} />;
};

/** The "pop" design: flat colour, black outlines, hard shadows. */
export const pop: Design = {
  ...classic,
  Backdrop,
  CardShell: Shell,
  CardIcon: Icon,
  cardInk: () => ({label: INK, sub: 'rgba(17, 17, 17, 0.75)', icon: INK}),
  Wire,
  Packet,
};
