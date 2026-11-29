import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {angleOn, type Point} from '../../kit/geometry';
import {unit} from '../../kit/seed';
import {theme} from '../../theme';
import type {WireProps} from '../types';
import {boilOf, handCurve, handDash, revealPattern} from './hand';

/** Length of an arrowhead's strokes, before the look's `stroke.head`. */
const HEAD = 19;
/** How far each stroke of an arrowhead opens from the line, in degrees. */
const SPREAD = 27;
/** The dashes and gaps of a looser link, in px. */
const DASH = 15;
const GAP = 12;

/** The two separate strokes of an open arrowhead whose tip is at `tip`, pointing along `angle`. */
function barbs(tip: Point, angle: number, size: number, seed: number, boil: number): string[] {
  return [-1, 1].map((side, index) => {
    const a = ((angle + 180 + side * (SPREAD + (unit(seed, 70 + index) * 2 - 1) * 4)) * Math.PI) / 180;
    const length = size * (0.9 + 0.2 * unit(seed, 72 + index));
    const end = {x: tip.x + Math.cos(a) * length, y: tip.y + Math.sin(a) * length};
    return handDash(tip, end, side * (1 + 0.8 * unit(seed + boil, 74 + index)));
  });
}

/**
 * An arrow on the whiteboard: a marker line in black ink that bows and wavers a little, with an open arrowhead
 * of two separate strokes. It draws itself in from its start. While a message is on it (or it is highlighted)
 * it is gone over again, bolder, in the message's colour: a second stroke of its own, so the two never quite
 * coincide, as when a presenter traces a path with another marker.
 */
export const SketchWire: React.FC<WireProps> = ({curve, draw, lit, color, dashed, heads, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const width = theme.stroke.width;
  const line = handCurve(curve, {seed, boil, bow: 5, jitter: 0.9});
  const share = clamp01(draw);
  const pattern = dashed ? revealPattern(line.length * share, line.length, DASH, GAP) : share >= 0.999 ? undefined : revealPattern(line.length * share, line.length, null, 0);
  const on = lit > 0.02;
  const retrace = on ? handCurve(curve, {seed: seed + 5, boil, bow: 5, jitter: 1.3}) : null;
  const headIn = clamp01((share - 0.8) / 0.2);
  const size = HEAD * theme.stroke.head;
  const ends: Array<{tip: Point; angle: number}> = [{tip: curve.p1, angle: angleOn(curve, 1)}];
  if (heads === 'both') ends.push({tip: curve.p0, angle: angleOn(curve, 0) + 180});
  const head = (colour: string, strokeWidth: number, opacity: number, key: string): React.ReactNode =>
    headIn > 0.01
      ? ends.flatMap(({tip, angle}, end) =>
          barbs(tip, angle, size, seed + end, boil).map((d, index) => (
            <path
              key={`${key}-${end}-${index}`}
              d={d}
              fill="none"
              stroke={colour}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              opacity={opacity}
              strokeDasharray={headIn >= 0.999 ? undefined : revealPattern(size * 1.2 * headIn, size * 1.2, null, 0)}
            />
          )),
        )
      : null;

  return (
    <>
      {share > 0.002 ? <path d={line.d} fill="none" stroke={theme.line} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={pattern} /> : null}
      {head(theme.line, width, 1, 'ink')}
      {retrace && share > 0.002 ? (
        <g opacity={clamp01(lit)}>
          <path
            d={retrace.d}
            fill="none"
            stroke={color}
            strokeWidth={width * 1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={dashed ? revealPattern(retrace.length * share, retrace.length, DASH, GAP) : share >= 0.999 ? undefined : revealPattern(retrace.length * share, retrace.length, null, 0)}
          />
          {head(color, width * 1.5, 1, 'lit')}
        </g>
      ) : null}
    </>
  );
};
