import React from 'react';
import {useCurrentFrame} from 'remotion';
import type {NodeArt, NodeKind} from '../../../core/storyboard';
import type {Box} from '../../kit/geometry';
import {ICON_LINES, KindIcon} from '../../kit/icons';
import {unit} from '../../kit/seed';
import type {CardIconProps} from '../types';
import {boilOf} from './hand';
import {symbolOf} from './symbols/kinds';

/** The two passes of an icon: the firm one and the faint one a pixel or two off it, as stroke widths on its 48 grid, and how strong the faint one is. */
export const ICON_PASSES = {firm: 3.1, faint: 1.6, faintOpacity: 0.4} as const;

/** How many degrees an icon is set askew at most, either way. */
const TILT = 3;

/**
 * How the icon of a box with this seed is drawn on a boil, `size` px square: how many degrees askew the whole set is
 * (about its middle; the same on every boil), and how far its faint pass sits off the firm one, in px, before that.
 */
export function iconPose(size: number, seed: number, boil: number): {tilt: number; dx: number; dy: number} {
  const tilt = (unit(seed, 61) * 2 - 1) * TILT;
  // The faint pass sits off the firm one by a steady amount in a direction of its own, nudged on every boil.
  const angle = unit(seed, 64) * Math.PI * 2 + (unit(seed + 31 * (boil + 1), 62) * 2 - 1) * 0.5;
  const off = size * 0.035 + (unit(seed + 31 * (boil + 1), 63) * 2 - 1) * 0.5;
  return {tilt, dx: Math.cos(angle) * off, dy: Math.sin(angle) * off};
}

/** What the browser's smoothing of a stroke's edge adds all round, in px, as it does round letters (`INK_ROUNDING`). */
const SOFT_EDGE = 1;

/**
 * The box all the ink of the icon of `kind` reaches, drawn `size` px square with this seed, on every boil, in the
 * square's own coordinates: its lines (`ICON_LINES`) as wide as each pass draws them, the faint pass where it sits on
 * each boil, the whole set turned as far as it is askew, and the soft edge of the strokes.
 */
export function sketchIconInk(kind: NodeKind, size: number, seed: number, art?: NodeArt): Box {
  // A kind drawn as a symbol has no icon in the square: the symbol draws what it shows there itself. So does a box drawn
  // as a thing of its own (`art`).
  if (art !== undefined || symbolOf(kind)) return {cx: size / 2, cy: size / 2, w: 0, h: 0};
  const lines = ICON_LINES[kind];
  const k = size / 48;
  const middle = size / 2;
  const corners = (half: number, dx: number, dy: number): Array<[number, number]> => [
    [lines.x0 * k - half + dx, lines.y0 * k - half + dy],
    [lines.x1 * k + half + dx, lines.y0 * k - half + dy],
    [lines.x1 * k + half + dx, lines.y1 * k + half + dy],
    [lines.x0 * k - half + dx, lines.y1 * k + half + dy],
  ];
  const {tilt} = iconPose(size, seed, 0);
  const faint = [0, 1, 2].flatMap((boil) => {
    const {dx, dy} = iconPose(size, seed, boil);
    return corners((ICON_PASSES.faint * k) / 2, dx, dy);
  });
  const [cos, sin] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  const turned = [...corners((ICON_PASSES.firm * k) / 2, 0, 0), ...faint].map(([x, y]) => [middle + (x - middle) * cos - (y - middle) * sin, middle + (x - middle) * sin + (y - middle) * cos] as const);
  const xs = turned.map(([x]) => x);
  const ys = turned.map(([, y]) => y);
  const [x0, x1, y0, y1] = [Math.min(...xs) - SOFT_EDGE, Math.max(...xs) + SOFT_EDGE, Math.min(...ys) - SOFT_EDGE, Math.max(...ys) + SOFT_EDGE];
  return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0};
}

/**
 * The icon of a box, drawn the way the box is: a firm pass of the marker and a faint second one a pixel or two
 * off it, the whole set a few degrees askew. The second pass boils with the outline, so the icon is as alive as
 * the box around it without being redrawn into something else.
 */
export const SketchIcon: React.FC<CardIconProps> = ({kind, art, size, color, seed}) => {
  const frame = useCurrentFrame();
  // The square is kept, so that the label stands where it always did; the symbol fills it (symbols/kinds.ts).
  if (art !== undefined || symbolOf(kind)) return <div style={{width: size, height: size}} />;
  const {tilt, dx, dy} = iconPose(size, seed, boilOf(frame));
  return (
    <div style={{position: 'relative', width: size, height: size, transform: `rotate(${tilt.toFixed(2)}deg)`}}>
      <div style={{position: 'absolute', inset: 0, transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`, opacity: ICON_PASSES.faintOpacity}}>
        <KindIcon kind={kind} size={size} color={color} strokeWidth={ICON_PASSES.faint} />
      </div>
      <KindIcon kind={kind} size={size} color={color} strokeWidth={ICON_PASSES.firm} />
    </div>
  );
};
