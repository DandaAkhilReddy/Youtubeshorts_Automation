import React from 'react';
import {angleOn, arrowHead} from '../../kit/geometry';
import {ARROW_HEAD, arrowHeadShown} from '../../scenes/diagram/layout';
import {hexToRgba, theme} from '../../theme';
import type {WireProps} from '../types';

/** A thin line that lights up in the colour of what travels on it, with a small solid arrowhead. */
export const ClassicWire: React.FC<WireProps> = ({curve, draw, lit, color, dashed, heads}) => {
  const on = lit > 0.02;
  const width = theme.stroke.width;
  const headColor = on ? color : hexToRgba(theme.neutral, 0.9);
  // The size and the moment of a head are the layout's: the lint tests what can cover a head with them.
  const head = ARROW_HEAD * theme.stroke.head;
  const shown = arrowHeadShown(draw);
  return (
    <>
      {on ? (
        <path d={curve.d} fill="none" stroke={hexToRgba(color, 0.35 * lit)} strokeWidth={width * 4} strokeLinecap="round" strokeDasharray={`${curve.length} ${curve.length}`} strokeDashoffset={curve.length * (1 - draw)} />
      ) : null}
      <path
        d={curve.d}
        fill="none"
        stroke={on ? hexToRgba(color, 0.55 + 0.45 * lit) : theme.line}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={dashed ? '4 14' : `${curve.length} ${curve.length}`}
        strokeDashoffset={dashed ? 0 : curve.length * (1 - draw)}
        opacity={dashed ? draw : 1}
      />
      {shown > 0 ? <path d={arrowHead(curve.p1, angleOn(curve, 1), head)} fill={headColor} opacity={shown} /> : null}
      {heads === 'both' && shown > 0 ? <path d={arrowHead(curve.p0, angleOn(curve, 0) + 180, head)} fill={headColor} opacity={shown} /> : null}
    </>
  );
};
