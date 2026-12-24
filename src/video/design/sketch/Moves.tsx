import React from 'react';
import {useCurrentFrame} from 'remotion';
import {unit} from '../../kit/seed';
import {useOnPhoto} from '../../kit/surface';
import {COLOR_HEX, theme} from '../../theme';
import type {PlugHeadProps, SparkProps} from '../types';
import {boilOf, handDash, handLoop, handPatch} from './hand';

/**
 * A plug, in px, from the tips of its prongs back: the prongs `prong` long and `apart` apart, a flange `flange` across,
 * and the body `long` by `wide`, its corners `corner` round.
 */
const PLUG = {prong: 14, apart: 14, flange: 32, long: 26, wide: 22, corner: 5} as const;
/** A spark: `rays` strokes, from `near` out to `far` px as they fly, `long` px long at first. */
const SPARK = {rays: 6, near: 8, far: 30, long: 13} as const;

/**
 * The plug at the end of a line being plugged in, drawn by hand: two marker prongs going into the socket ahead of it,
 * a bold flange behind them and a rounded body in the amber of the new line.
 */
export const SketchPlugHead: React.FC<PlugHeadProps> = ({tip, angle, seed, opacity}) => {
  const boil = boilOf(useCurrentFrame());
  const onPhoto = useOnPhoto();
  const width = theme.stroke.width;
  const body = handLoop(PLUG.long, PLUG.wide, {inset: 0, radius: PLUG.corner, seed, boil, start: 0.03 + 0.2 * unit(seed, 81), overshoot: 6, drift: -0.6, lead: -0.3, bow: 0.8, jitter: 0.5});
  const wash = handPatch(PLUG.long, PLUG.wide, {inset: 0, radius: PLUG.corner, seed, boil, shift: {x: 0, y: 0}, jitter: 0.5});
  const waver = (index: number): number => 0.6 * (unit(seed + boil, 90 + index) - 0.5);
  const prongs = [-1, 1].map((side, index) => ({d: handDash({x: -PLUG.prong, y: (side * PLUG.apart) / 2}, {x: 0, y: (side * PLUG.apart) / 2}, waver(index)), thick: width}));
  const flange = {d: handDash({x: -PLUG.prong - width / 2, y: -PLUG.flange / 2}, {x: -PLUG.prong - width / 2, y: PLUG.flange / 2}, waver(2)), thick: width * 1.6};
  const strokes = [...prongs, flange];
  const halo = theme.overlay;
  return (
    <g transform={`translate(${tip.x.toFixed(1)} ${tip.y.toFixed(1)}) rotate(${angle.toFixed(1)})`} opacity={Number(opacity.toFixed(3))}>
      {onPhoto ? strokes.map((stroke, index) => <path key={index} d={stroke.d} fill="none" stroke={halo.halo} strokeWidth={stroke.thick + halo.haloWidth} strokeLinecap="round" opacity={halo.haloAlpha} />) : null}
      <g transform={`translate(${(-PLUG.prong - width - PLUG.long).toFixed(1)} ${(-PLUG.wide / 2).toFixed(1)})`}>
        <path d={wash} fill={COLOR_HEX.amber} />
        <path d={body.d} fill="none" stroke={theme.line} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {strokes.map((stroke, index) => (
        <path key={index} d={stroke.d} fill="none" stroke={theme.line} strokeWidth={stroke.thick} strokeLinecap="round" />
      ))}
    </g>
  );
};

/** A spark drawn with a marker: short strokes flying out from the point, shorter and fainter as they go. */
export const SketchSpark: React.FC<SparkProps> = ({at, t, color, seed}) => {
  const boil = boilOf(useCurrentFrame());
  const reach = SPARK.near + (SPARK.far - SPARK.near) * t;
  const long = SPARK.long * (1 - 0.6 * t);
  return (
    <g opacity={Number((1 - t * t).toFixed(3))}>
      {Array.from({length: SPARK.rays}, (_, index) => {
        const a = ((index + 0.3 * (unit(seed, 95 + index) - 0.5)) * 2 * Math.PI) / SPARK.rays - Math.PI / 2;
        const from = {x: at.x + Math.cos(a) * reach, y: at.y + Math.sin(a) * reach};
        const to = {x: at.x + Math.cos(a) * (reach + long), y: at.y + Math.sin(a) * (reach + long)};
        return <path key={index} d={handDash(from, to, unit(seed + boil, 101 + index) - 0.5)} fill="none" stroke={color} strokeWidth={theme.stroke.width} strokeLinecap="round" />;
      })}
    </g>
  );
};
