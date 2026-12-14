import React from 'react';
import type {Point} from '../../kit/geometry';
import {seedOf, unit} from '../../kit/seed';
import {fitFontSize, textWidth} from '../../kit/text';
import {FOOTER, theme} from '../../theme';
import type {FooterProps} from '../types';
import {faceFor, inkReach, type SetFace} from './faces';
import {handDash} from './hand';
import {MIDDLE} from './Writing';

/** The largest the footer is written, and the least: under that it is not written at all. */
export const FOOTER_MOST = 30;
export const FOOTER_LEAST = 18;
/** The short dash of marker either side of it, how far it keeps from the words, and how heavy it is. */
const DASH = 34;
const DASH_GAP = 14;
const DASH_WIDTH = 2.6;
/** How far a dash bends off its straight line. */
const DASH_BEND = 2;

export type SketchFooterLayout = {
  face: SetFace;
  size: number;
  /** The words: centred on `cx`, how wide they are, their baseline, and the top and bottom their ink can reach. */
  cx: number;
  width: number;
  baseline: number;
  ink: {top: number; bottom: number};
  dashes: Array<{from: Point; to: Point}>;
};

/**
 * Where the footer goes in the footer line (`FOOTER`), in that line's own coordinates: the words in the board's
 * handwriting, centred, as large as `FOOTER_MOST` and never wider than the line leaves them after its dashes, and a
 * short dash either side. Null when even `FOOTER_LEAST` would not fit, which a 24-character mark never needs. A line
 * of another size (`line`, the foot of a lesson's rail) is laid out the same way.
 */
export function sketchFooterLayout(text: string, line: {width: number; height: number} = FOOTER): SketchFooterLayout | null {
  const face = faceFor(text, 'latin');
  const room = line.width - 2 * (DASH + DASH_GAP) - 2 * DASH_WIDTH;
  const size = Math.min(FOOTER_MOST, fitFontSize(text, room, FOOTER_MOST, face.metrics));
  if (size < FOOTER_LEAST) return null;
  const width = textWidth(text, size, face.metrics);
  const cx = line.width / 2;
  const middle = line.height / 2;
  const baseline = middle + MIDDLE * size;
  const reach = inkReach([text], face.metrics);
  const left = cx - width / 2 - DASH_GAP;
  const right = cx + width / 2 + DASH_GAP;
  return {
    face,
    size,
    cx,
    width,
    baseline,
    ink: {top: baseline - reach.up * size, bottom: baseline + reach.down * size},
    dashes: [
      {from: {x: left - DASH, y: middle + 1}, to: {x: left, y: middle}},
      {from: {x: right, y: middle}, to: {x: right + DASH, y: middle - 1}},
    ],
  };
}

/**
 * How wide a line has to be to hold a footer at its largest, dashes and all: laid out in a line of this width
 * (`sketchFooterLayout`), its first dash starts at the line's left edge.
 */
export function sketchFooterWidth(text: string): number {
  const face = faceFor(text, 'latin');
  return Math.ceil(textWidth(text, FOOTER_MOST, face.metrics) + 2 * (DASH + DASH_GAP) + 2 * DASH_WIDTH);
}

/** How far the ink of a footer dash can reach past its two ends, either way: half its width and its bend. */
export const FOOTER_DASH_REACH = DASH_WIDTH / 2 + DASH_BEND;

/**
 * The channel's second mark at the bottom of the board, written small in the grey of quiet text between two short
 * dashes of marker. It stands still: a signature, not part of the drawing.
 */
export const SketchFooter: React.FC<FooterProps> = ({text}) => {
  const layout = sketchFooterLayout(text);
  if (!layout) return null;
  return (
    <svg width={FOOTER.width} height={FOOTER.height} viewBox={`0 0 ${FOOTER.width} ${FOOTER.height}`} style={{position: 'absolute', left: FOOTER.x, top: FOOTER.y}}>
      <FooterInk text={text} layout={layout} />
    </svg>
  );
};

/** The words and the two dashes of a footer laid out by `sketchFooterLayout`, in the coordinates of its line. SVG. */
export const FooterInk: React.FC<{text: string; layout: SketchFooterLayout}> = ({text, layout}) => {
  const seed = seedOf(text);
  return (
    <>
      {layout.dashes.map((dash, index) => (
        <path key={index} d={handDash(dash.from, dash.to, (unit(seed, index) * 2 - 1) * DASH_BEND)} fill="none" stroke={theme.neutral} strokeWidth={DASH_WIDTH} strokeLinecap="round" />
      ))}
      <text x={layout.cx} y={layout.baseline} textAnchor="middle" fontFamily={layout.face.family} fontWeight={layout.face.weight} fontSize={layout.size} fill={theme.textDim}>
        {text}
      </text>
    </>
  );
};
