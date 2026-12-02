import React from 'react';
import {useCurrentFrame} from 'remotion';
import type {Point} from '../../kit/geometry';
import {seedOf} from '../../kit/seed';
import type {PacketProps} from '../types';
import {boilOf, handBlob, handRing} from './hand';

/**
 * The dashes behind a message: where each starts and ends, in radii behind its centre, and how far to the side of
 * its way it runs. They run beside the way, not on it, because the line under a message is traced over in the
 * message's own colour and would swallow them.
 */
const DASHES = [
  {from: 1.7, to: 3.3, side: 0.95, opacity: 0.9},
  {from: 2.2, to: 3.4, side: -0.95, opacity: 0.75},
  {from: 4.0, to: 4.8, side: 0.95, opacity: 0.45},
];

/**
 * Points along the way the message came, from its head backwards, with their distance from the head. The way
 * is only known as far back as `at` reaches, which is enough for a few short dashes.
 */
function trail(at: PacketProps['at']): Array<Point & {behind: number}> {
  const points: Array<Point & {behind: number}> = [];
  let behind = 0;
  let previous = at(0);
  points.push({...previous, behind});
  for (let i = 1; i <= 60; i++) {
    const p = at(i * 0.005);
    behind += Math.hypot(p.x - previous.x, p.y - previous.y);
    points.push({...p, behind});
    previous = p;
  }
  return points;
}

/** The point `distance` px behind the head, or null when the way is not that long. */
function backAlong(points: ReadonlyArray<Point & {behind: number}>, distance: number): Point | null {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (b.behind >= distance && b.behind > a.behind) {
      const t = (distance - a.behind) / (b.behind - a.behind);
      return {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t};
    }
  }
  return null;
}

/**
 * A message on the whiteboard: a dot pressed with a marker of its colour, a small ring scribbled round it and
 * three short dashes trailing beside its way, the speed lines that say which way it is going. No glow: on a
 * whiteboard, things are drawn, not lit.
 */
export const SketchPacket: React.FC<PacketProps> = ({at, r, color}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const head = at(0);
  const seed = seedOf(color);
  const points = trail(at);
  return (
    <>
      {DASHES.map((dash, index) => {
        const a = backAlong(points, r * dash.from);
        const b = backAlong(points, r * dash.to);
        if (!a || !b) return null;
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = (-(b.y - a.y) / length) * r * dash.side;
        const ny = ((b.x - a.x) / length) * r * dash.side;
        return (
          <path
            key={index}
            d={`M ${(a.x + nx).toFixed(1)} ${(a.y + ny).toFixed(1)} L ${(b.x + nx).toFixed(1)} ${(b.y + ny).toFixed(1)}`}
            stroke={color}
            strokeWidth={Math.max(2.5, r * 0.26)}
            strokeLinecap="round"
            opacity={dash.opacity}
          />
        );
      })}
      <path d={handRing(head, r * 1.5, {seed, boil, turns: 1.15, open: 0.16}).d} fill="none" stroke={color} strokeWidth={Math.max(2, r * 0.18)} strokeLinecap="round" opacity={0.9} />
      <path d={handBlob(head, r * 0.82, seed, boil)} fill={color} />
    </>
  );
};
