import React from 'react';
import {COLOR_HEX, theme} from '../../theme';
import type {PlugHeadProps, SparkProps} from '../types';

/**
 * A plug, in px, from the tips of its prongs back: the prongs `prong` long and `apart` apart, a flange `flange` across,
 * and the body `long` by `wide`, its corners `corner` round.
 */
const PLUG = {prong: 13, apart: 13, flange: 30, long: 24, wide: 21, corner: 5} as const;
/** A spark: `rays` strokes, from `near` out to `far` px as they fly, `long` px long at first. */
const SPARK = {rays: 6, near: 8, far: 28, long: 12} as const;

/** The plug at the end of a line being plugged in, plainly: two prongs into the socket, a flange and a rounded body in the amber of the new line. */
export const ClassicPlugHead: React.FC<PlugHeadProps> = ({tip, angle, opacity}) => {
  const width = theme.stroke.width;
  return (
    <g transform={`translate(${tip.x.toFixed(1)} ${tip.y.toFixed(1)}) rotate(${angle.toFixed(1)})`} opacity={Number(opacity.toFixed(3))}>
      <rect x={-PLUG.prong - width - PLUG.long} y={-PLUG.wide / 2} width={PLUG.long} height={PLUG.wide} rx={PLUG.corner} fill={COLOR_HEX.amber} stroke={theme.line} strokeWidth={width} />
      {[-1, 1].map((side) => (
        <line key={side} x1={-PLUG.prong} y1={(side * PLUG.apart) / 2} x2={0} y2={(side * PLUG.apart) / 2} stroke={theme.line} strokeWidth={width} strokeLinecap="round" />
      ))}
      <line x1={-PLUG.prong - width / 2} y1={-PLUG.flange / 2} x2={-PLUG.prong - width / 2} y2={PLUG.flange / 2} stroke={theme.line} strokeWidth={width * 1.6} strokeLinecap="round" />
    </g>
  );
};

/** A spark: short straight strokes flying out from the point, shorter and fainter as they go. */
export const ClassicSpark: React.FC<SparkProps> = ({at, t, color}) => {
  const reach = SPARK.near + (SPARK.far - SPARK.near) * t;
  const long = SPARK.long * (1 - 0.6 * t);
  return (
    <g opacity={Number((1 - t * t).toFixed(3))}>
      {Array.from({length: SPARK.rays}, (_, index) => {
        const a = (index * 2 * Math.PI) / SPARK.rays - Math.PI / 2;
        return (
          <line
            key={index}
            x1={at.x + Math.cos(a) * reach}
            y1={at.y + Math.sin(a) * reach}
            x2={at.x + Math.cos(a) * (reach + long)}
            y2={at.y + Math.sin(a) * (reach + long)}
            stroke={color}
            strokeWidth={theme.stroke.width}
            strokeLinecap="round"
          />
        );
      })}
    </g>
  );
};
