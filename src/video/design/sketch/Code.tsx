import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {theme} from '../../theme';
import type {CodeBandProps, CodeLineProps, CodePanelProps} from '../types';
import {handSetting} from './faces';
import {boilOf, drawn, handHighlight} from './hand';
import {Words, insideLoop, sheet} from './Writing';

/*
 * A listing of code on the whiteboard: a panel of clean board with one pass of the board's marker round it, a tab on
 * its top edge in the colour the video leads with that names the listing, and the lines set in the technical font,
 * since code that is not aligned is not code. The lines being talked about are marked the way a presenter marks
 * them, with the look's highlighter pulled across them under the writing.
 */

/** The outline of the panel. */
export const PANEL_OUTLINE = {width: 3.4, bow: 2.2, jitter: 0.8, overshoot: 44, close: 2, radius: 24} as const;
/** Room the band's uneven edges are given above and below its box, and the most its ends are cut on a slant. */
const BAND = {room: 6, slant: 18} as const;
/** A line that is only a comment is written in the quiet ink. */
const COMMENT = /^\s*(#|\/\/|--)/;

export const SketchCodePanel: React.FC<CodePanelProps> = ({box, tab, title, titleSize, draw, fade, accent, seed}) => {
  const frame = useCurrentFrame();
  if (draw <= 0.001) return null;
  const boil = boilOf(frame);
  const left = box.cx - box.w / 2;
  const top = Math.min(tab.cy - tab.h / 2, box.cy - box.h / 2);
  const outline = insideLoop(box.w, box.h, {...PANEL_OUTLINE, seed, boil});
  // On a board the panel is whole from its first frame, and only fades in (`fade`): nothing of it is drawn in.
  const shown = fade === undefined ? clamp01(draw * 1.6) : 1;
  const outlined = fade === undefined ? draw : 1;
  return (
    <svg width={box.w} height={box.cy + box.h / 2 - top} viewBox={`0 0 ${box.w} ${box.cy + box.h / 2 - top}`} style={{position: 'absolute', left, top, ...(fade === undefined ? {} : {opacity: Number(clamp01(fade).toFixed(4))})}}>
      <g transform={`translate(0 ${(box.cy - box.h / 2 - top).toFixed(1)})`}>
        <path d={sheet(box.w, box.h, seed, boil, PANEL_OUTLINE.radius)} fill={theme.chip} opacity={shown} />
        <path d={outline.d} fill="none" stroke={theme.line} strokeWidth={PANEL_OUTLINE.width} strokeLinecap="round" strokeLinejoin="round" {...drawn(outline, outlined)} />
      </g>
      {/* The tab is a dab of marker over the panel's top edge, its name written on it as on a badge. */}
      <g transform={`translate(${(tab.cx - tab.w / 2 - left).toFixed(1)} ${(tab.cy - tab.h / 2 - top).toFixed(1)})`} opacity={shown}>
        <path d={sheet(tab.w, tab.h, seed + 5, boil, 14)} fill={accent} />
        <Words text={title} cx={tab.w / 2} cy={tab.h / 2} set={handSetting(title, titleSize, 'mono', 700)} color={theme.onColor} />
      </g>
    </svg>
  );
};

export const SketchCodeBand: React.FC<CodeBandProps> = ({box, pull, shown, seed}) => {
  const frame = useCurrentFrame();
  if (pull <= 0.001 || shown <= 0.001) return null;
  const boil = boilOf(frame);
  return (
    <svg
      width={box.w}
      height={box.h + 2 * BAND.room}
      viewBox={`0 0 ${box.w} ${box.h + 2 * BAND.room}`}
      style={{
        position: 'absolute',
        left: box.cx - box.w / 2,
        top: box.cy - box.h / 2 - BAND.room,
        // A little of the board shows through it, as it does through real highlighter ink (`highlighter` of the look).
        opacity: theme.highlighter.strength * clamp01(shown),
        clipPath: pull >= 0.999 ? undefined : `inset(0 ${((1 - clamp01(pull)) * 100).toFixed(2)}% 0 0)`,
      }}
    >
      <path transform={`translate(0 ${BAND.room})`} d={handHighlight(box.w, box.h, {seed, boil, slant: Math.min(BAND.slant, box.h * 0.32), bow: 2, jitter: 1.4})} fill={theme.highlighter.color} />
    </svg>
  );
};

export const SketchCodeLine: React.FC<CodeLineProps> = ({box, x, text, size, shown, whole}) => {
  if (shown <= 0.001) return null;
  // The pen starts at the first character that is not a space: the indent of a line takes no time to write.
  const indent = text.length - text.trimStart().length;
  const written = (indent + (text.length - indent) * clamp01(shown)) / Math.max(1, text.length);
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: box.cy - box.h / 2,
        height: box.h,
        lineHeight: `${box.h}px`,
        fontFamily: theme.fontMono,
        fontWeight: 500,
        fontSize: size,
        color: COMMENT.test(text) ? theme.textDim : theme.text,
        whiteSpace: 'pre',
        // Code is read character by character: "//" and "=>" stay the characters they are typed as.
        fontVariantLigatures: 'none',
        // On a board a line is whole, and as strong as it is shown: it is not written from the left.
        ...(whole ? {opacity: Number((clamp01(shown) * whole.strength).toFixed(4))} : {clipPath: shown >= 0.999 ? undefined : `inset(0 ${((1 - written) * 100).toFixed(2)}% 0 0)`}),
      }}
    >
      {text}
    </div>
  );
};
