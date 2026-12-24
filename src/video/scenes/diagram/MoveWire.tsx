/**
 * An arrow while a move of style 2 is on it (moves.ts): trembling and then snapped into halves that spring apart, or
 * with a plug growing into it. Where the pieces go is worked out here; the design draws them (`Wire`, `PlugHead`).
 */
import React from 'react';
import {design} from '../../design';
import type {WireProps} from '../../design/types';
import {angleOn, curvePart, makeCurve, paramAtShare, pointOn, reverseCurve, type Curve, type Point} from '../../kit/geometry';
import {seedOf} from '../../kit/seed';
import {COLOR_HEX, theme} from '../../theme';
import {PLUG, SNAP} from './moves';
import type {EdgeState} from './state';

/** A snapped arrow's halves come apart by `SNAP.gap` px either side at most, and no more than this share of its length. */
const GAP_SHARE = 0.22;
/** How far the broken ends curl aside as they spring apart, px. */
const CURL = 10;
/** The length of line a plug's head lies along, px: about its own, so that its back stays on a line that bends into the box. */
const AXIS = 36;

/** The way across a curve at its middle, as a unit vector. */
const acrossOf = (curve: Curve): Point => {
  const a = (angleOn(curve, 0.5) * Math.PI) / 180;
  return {x: -Math.sin(a), y: Math.cos(a)};
};
const aside = (p: Point, way: Point, far: number): Point => ({x: p.x + way.x * far, y: p.y + way.y * far});

/** The two halves of a snapped arrow, `gap` of the way apart: cut at its middle, each drawn back and its broken end curled aside. */
export function snappedHalves(curve: Curve, gap: number): [Curve, Curve] {
  const share = (Math.min(SNAP.gap, GAP_SHARE * curve.length) * gap) / Math.max(1, curve.length);
  const first = curvePart(curve, 0, paramAtShare(curve, 0.5 - share));
  const second = curvePart(curve, paramAtShare(curve, 0.5 + share), 1);
  const across = acrossOf(curve);
  const curl = CURL * Math.min(1, gap);
  return [
    makeCurve(first.p0, first.c1, aside(first.c2, across, curl / 2), aside(first.p1, across, curl)),
    makeCurve(aside(second.p0, across, -curl), aside(second.c1, across, -curl / 2), second.c2, second.p1),
  ];
}

/** Where the plug's head is: the tips of its prongs at the end of the line drawn so far, slid on into the socket as it seats. */
export function plugTip(curve: Curve, plug: NonNullable<EdgeState['plug']>): {tip: Point; angle: number} {
  const grow = plug.reverse ? reverseCurve(curve) : curve;
  const t = paramAtShare(grow, plug.grown);
  const end = pointOn(grow, t);
  const back = pointOn(grow, paramAtShare(grow, Math.max(0, plug.grown - AXIS / Math.max(1, grow.length))));
  const angle = Math.hypot(end.x - back.x, end.y - back.y) > 1 ? (Math.atan2(end.y - back.y, end.x - back.x) * 180) / Math.PI : angleOn(grow, t);
  const way = {x: Math.cos((angle * Math.PI) / 180), y: Math.sin((angle * Math.PI) / 180)};
  return {tip: aside(end, way, PLUG.slide * plug.seat), angle};
}

export type MoveWireProps = {curve: Curve; edge: EdgeState; lit: number; color: string; frame: number};

export const MoveWire: React.FC<MoveWireProps> = ({curve, edge, lit, color, frame}) => {
  const drawing = design();
  const seed = seedOf(edge.key);
  const base = {lit, color, dashed: edge.dashed, seed, ...(edge.medium ? {medium: edge.medium} : {})};
  const heads: WireProps['heads'] = edge.both ? 'both' : 'end';
  const {broken, plug} = edge;
  if (broken) {
    const red = broken.lit > lit ? {lit: broken.lit, color: theme.fail} : {};
    if (broken.gap <= 0) {
      // Straining: the whole arrow, its middle trembling from side to side.
      const sway = (frame % 2 === 0 ? 1 : -1) * SNAP.tremble * broken.strain;
      const across = acrossOf(curve);
      return <drawing.Wire {...base} {...red} curve={makeCurve(curve.p0, aside(curve.c1, across, sway), aside(curve.c2, across, sway), curve.p1)} draw={edge.draw} heads={heads} />;
    }
    const [first, second] = snappedHalves(curve, broken.gap);
    return (
      <>
        <drawing.Wire {...base} {...red} curve={first} draw={edge.draw} heads={edge.both ? 'start' : 'none'} />
        <drawing.Wire {...base} {...red} curve={second} draw={edge.draw} heads="end" />
      </>
    );
  }
  if (!plug) return <drawing.Wire {...base} curve={curve} draw={edge.draw} heads={heads} />;
  // The line the plug draws is lit in amber while it grows, and settles into the arrow's own ink.
  const fresh = plug.lit > lit ? {lit: plug.lit, color: COLOR_HEX.amber} : {};
  const {tip, angle} = plugTip(curve, plug);
  return (
    <>
      {plug.grown >= 1 ? (
        <drawing.Wire {...base} {...fresh} curve={curve} draw={edge.draw} heads={heads} />
      ) : (
        <>
          {plug.under ? <drawing.Wire {...base} curve={curve} draw={edge.draw} heads={heads} /> : null}
          <drawing.Wire {...base} {...fresh} dashed={false} curve={plug.reverse ? reverseCurve(curve) : curve} draw={plug.grown} heads="none" />
        </>
      )}
      {plug.head > 0.01 ? <drawing.PlugHead tip={tip} angle={angle} seed={seed} opacity={plug.head} /> : null}
    </>
  );
};
