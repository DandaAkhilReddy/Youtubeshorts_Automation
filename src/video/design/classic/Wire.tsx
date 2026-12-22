import React from 'react';
import {angleOn, arrowHead} from '../../kit/geometry';
import {ARROW_HEAD, arrowHeadShown} from '../../scenes/diagram/layout';
import {hexToRgba, theme} from '../../theme';
import type {WireProps} from '../types';

/**
 * A medium, plainly: radio as a dotted line, a fiber as a double line; neither has heads, as a medium carries both
 * ways. Each lights up in the colour of what travels on it, as an arrow does.
 */
const MediumWire: React.FC<Pick<WireProps, 'curve' | 'draw' | 'lit' | 'color'> & {medium: NonNullable<WireProps['medium']>}> = ({curve, draw, lit, color, medium}) => {
  const on = lit > 0.02;
  const width = theme.stroke.width;
  const stroke = on ? hexToRgba(color, 0.55 + 0.45 * lit) : theme.line;
  const reveal = {strokeDasharray: `${curve.length} ${curve.length}`, strokeDashoffset: curve.length * (1 - draw)};
  if (medium === 'radio') return <path d={curve.d} fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeDasharray="2 12" opacity={draw} />;
  return (
    <>
      <path d={curve.d} fill="none" stroke={stroke} strokeWidth={width * 3} strokeLinecap="round" {...reveal} />
      <path d={curve.d} fill="none" stroke={theme.bg} strokeWidth={width * 1.4} strokeLinecap="round" {...reveal} />
    </>
  );
};

/** A thin line that lights up in the colour of what travels on it, with a small solid arrowhead. */
export const ClassicWire: React.FC<WireProps> = ({curve, draw, lit, color, dashed, heads, medium}) => {
  if (medium) return <MediumWire curve={curve} draw={draw} lit={lit} color={color} medium={medium} />;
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
      {shown > 0 && (heads === 'end' || heads === 'both') ? <path d={arrowHead(curve.p1, angleOn(curve, 1), head)} fill={headColor} opacity={shown} /> : null}
      {shown > 0 && (heads === 'start' || heads === 'both') ? <path d={arrowHead(curve.p0, angleOn(curve, 0) + 180, head)} fill={headColor} opacity={shown} /> : null}
    </>
  );
};
