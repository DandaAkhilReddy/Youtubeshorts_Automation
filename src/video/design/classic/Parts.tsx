import React from 'react';
import {clamp01} from '../../kit/anim';
import {chipBorder, chipEdge, chipRadius} from '../../kit/chip';
import {StatusMark} from '../../kit/icons';
import {borderStrength, cardFill, hexToRgba, shadowColor, theme} from '../../theme';
import type {CardLineProps, CodeBandProps, CodeLineProps, CodePanelProps, PartCardProps} from '../types';

/*
 * The pictures of a 3-minute Short in the first design: the cards of the agenda and the recap, and a panel of code.
 * Panels with the look's corners, border, fill and shadow, like its boxes; text in the label and technical fonts at
 * the sizes the layout measured.
 */

/** A line of a card, uncovered from its left end. */
const Line: React.FC<{line: CardLineProps; origin: {x: number; y: number}; color: string; weight: number; shown: number}> = ({line, origin, color, weight, shown}) =>
  shown <= 0.001 ? null : (
    <div
      style={{
        position: 'absolute',
        left: line.x - origin.x,
        top: line.cy - origin.y - line.size * 0.6,
        height: line.size * 1.2,
        lineHeight: `${(line.size * 1.2).toFixed(1)}px`,
        fontFamily: theme.fontLatin,
        fontWeight: weight,
        fontSize: line.size,
        color,
        whiteSpace: 'pre',
        clipPath: shown >= 0.999 ? undefined : `inset(0 ${((1 - clamp01(shown)) * 100).toFixed(2)}% 0 0)`,
      }}
    >
      {line.text}
    </div>
  );

/** A card of the agenda or the recap: a panel with the part's number in a disc of the leading colour. */
export const ClassicPartCard: React.FC<PartCardProps> = ({box, ring, tick, number, title, second, draw, write, secondShown, sweep, ticked, strength, accent}) => {
  if (draw <= 0.001) return null;
  const origin = {x: box.cx - box.w / 2, y: box.cy - box.h / 2};
  return (
    <div
      style={{
        position: 'absolute',
        left: origin.x,
        top: origin.y,
        width: box.w,
        height: box.h,
        boxSizing: 'border-box',
        borderRadius: theme.card.radius,
        background: cardFill(),
        border: `${theme.card.border}px solid ${hexToRgba(accent, borderStrength(clamp01(sweep)))}`,
        boxShadow: `0 10px 28px ${shadowColor(0.45)}`,
        opacity: clamp01(draw) * clamp01(strength),
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: ring.cx - ring.w / 2 - origin.x - theme.card.border,
          top: ring.cy - ring.h / 2 - origin.y - theme.card.border,
          width: ring.w,
          height: ring.h,
          borderRadius: '50%',
          background: accent,
          color: theme.onColor,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: theme.fontLatin,
          fontWeight: 800,
          fontSize: ring.w * 0.5,
          opacity: clamp01(write * 2),
        }}
      >
        {number}
      </div>
      <Line line={title} origin={{x: origin.x + theme.card.border, y: origin.y + theme.card.border}} color={theme.text} weight={700} shown={write} />
      {second ? <Line line={second} origin={{x: origin.x + theme.card.border, y: origin.y + theme.card.border}} color={theme.textDim} weight={500} shown={secondShown} /> : null}
      {tick && ticked > 0.001 ? (
        <div
          style={{
            position: 'absolute',
            left: tick.cx - tick.w / 2 - origin.x - theme.card.border,
            top: tick.cy - tick.h / 2 - origin.y - theme.card.border,
            width: tick.w,
            height: tick.h,
            boxSizing: 'border-box',
            borderRadius: '50%',
            background: theme.chip,
            border: `${chipBorder(3.5)}px solid ${chipEdge(theme.ok)}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: clamp01(ticked * 1.6),
          }}
        >
          <StatusMark type="ok" size={tick.w * 0.5} color={theme.ok} />
        </div>
      ) : null}
    </div>
  );
};

/** The panel of a listing, with the tab that names it on its top edge. */
export const ClassicCodePanel: React.FC<CodePanelProps> = ({box, tab, title, titleSize, draw, accent}) => {
  if (draw <= 0.001) return null;
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: box.cx - box.w / 2,
          top: box.cy - box.h / 2,
          width: box.w,
          height: box.h,
          boxSizing: 'border-box',
          borderRadius: theme.card.radius,
          background: cardFill(),
          border: `${theme.card.border}px solid ${hexToRgba(accent, borderStrength(0))}`,
          boxShadow: `0 14px 36px ${shadowColor(0.55)}`,
          opacity: clamp01(draw),
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: tab.cx - tab.w / 2,
          top: tab.cy - tab.h / 2,
          width: tab.w,
          height: tab.h,
          borderRadius: chipRadius(14),
          background: accent,
          color: theme.onColor,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: theme.fontMono,
          fontWeight: 700,
          fontSize: titleSize,
          whiteSpace: 'pre',
          opacity: clamp01(draw * 1.6),
        }}
      >
        {title}
      </div>
    </>
  );
};

/** The band over the lines being talked about: a bar of the look's highlighter. */
export const ClassicCodeBand: React.FC<CodeBandProps> = ({box, pull, shown}) =>
  pull <= 0.001 || shown <= 0.001 ? null : (
    <div
      style={{
        position: 'absolute',
        left: box.cx - box.w / 2,
        top: box.cy - box.h / 2,
        width: box.w * clamp01(pull),
        height: box.h,
        borderRadius: chipRadius(8),
        background: hexToRgba(theme.highlighter.color, 0.3 * theme.highlighter.strength),
        opacity: clamp01(shown),
      }}
    />
  );

/** One line of the listing in the technical font, uncovered from its first character. */
export const ClassicCodeLine: React.FC<CodeLineProps> = ({box, x, text, size, shown}) => {
  if (shown <= 0.001) return null;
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
        color: theme.text,
        whiteSpace: 'pre',
        // Code is read character by character: "//" and "=>" stay the characters they are typed as.
        fontVariantLigatures: 'none',
        clipPath: shown >= 0.999 ? undefined : `inset(0 ${((1 - written) * 100).toFixed(2)}% 0 0)`,
      }}
    >
      {text}
    </div>
  );
};
