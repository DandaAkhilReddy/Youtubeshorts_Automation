import React from 'react';
import {clamp01, lerp} from '../../kit/anim';
import {BADGE, BIG_MARK, MARK, PORT, ROW_SIZE, markShown, markSize} from '../../kit/card';
import {chipBorder, chipDrop, chipEdge, chipFace, chipRadius} from '../../kit/chip';
import {StatusMark} from '../../kit/icons';
import {calloutFontSize} from '../../kit/text';
import {TYPE, hexToRgba, shadowColor, theme} from '../../theme';
import type {ArrowLabelProps, BadgeProps, BigWordProps, BubbleProps, DataRowsProps, MarkProps, MessageLabelProps, NoteProps, PortProps, SequenceLabelProps} from '../types';

/**
 * The small things the first design writes over the picture: chips with the look's corners, border, fill and
 * shadow (see kit/chip.ts), text in the label and technical fonts. Sized by CSS around their text, which comes to
 * the box the layout measured for each.
 */

/** A short note in a rounded box, centred where the layout put it. */
export const ClassicNote: React.FC<NoteProps> = ({text, box, color, appear, maxWidth}) => {
  if (appear <= 0.001) return null;
  const face = chipFace(color, 0.94);
  return (
    <div
      style={{
        position: 'absolute',
        left: box.cx,
        top: box.cy,
        transform: `translate(-50%, -50%) scale(${(0.8 + 0.2 * appear).toFixed(3)})`,
        opacity: clamp01(appear),
        padding: '10px 22px',
        borderRadius: chipRadius(16),
        background: face.fill,
        border: `${chipBorder(2.5)}px solid ${chipEdge(color)}`,
        color: face.text,
        fontFamily: theme.fontLatin,
        fontWeight: 700,
        fontSize: calloutFontSize(text, maxWidth),
        lineHeight: 1.15,
        // A note too wide even at its smallest size wraps onto a second line, which still fits the callout strip.
        width: 'max-content',
        maxWidth,
        boxSizing: 'border-box',
        textAlign: 'center',
        textWrap: 'balance',
        boxShadow: chipDrop() ?? `0 10px 30px ${shadowColor(0.5)}, 0 0 26px ${hexToRgba(color, 0.25 * theme.glow)}`,
      }}
    >
      {text}
    </div>
  );
};

/** A speech bubble: the note's box with a tail to the box that says it, its words shown as they are said. */
export const ClassicBubble: React.FC<BubbleProps> = ({words, box, tail, color, appear, maxWidth}) => {
  if (appear <= 0.001) return null;
  const face = chipFace(color, 0.94);
  const text = words.map((word) => word.text).join(' ');
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  const border = chipBorder(2.5);
  const [a, tip, b] = tail;
  const way = tip.y > box.cy ? 1 : -1;
  const foot = box.cy + way * (box.h / 2 - border);
  return (
    <div style={{position: 'absolute', left, top, width: box.w, height: box.h, opacity: clamp01(appear)}}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: chipRadius(16),
          background: face.fill,
          border: `${border}px solid ${chipEdge(color)}`,
          color: face.text,
          fontFamily: theme.fontLatin,
          fontWeight: 700,
          fontSize: calloutFontSize(text, maxWidth),
          lineHeight: 1.15,
          boxSizing: 'border-box',
          textAlign: 'center',
          textWrap: 'balance',
          boxShadow: chipDrop() ?? `0 10px 30px ${shadowColor(0.5)}, 0 0 26px ${hexToRgba(color, 0.25 * theme.glow)}`,
        }}
      >
        <span>
          {words.map((word, k) => (
            <React.Fragment key={k}>
              {k > 0 ? ' ' : null}
              <span style={{opacity: clamp01(word.appear)}}>{word.text}</span>
            </React.Fragment>
          ))}
        </span>
      </div>
      <svg width={box.w} height={box.h} viewBox={`${left} ${top} ${box.w} ${box.h}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        <path d={`M ${a.x} ${foot} L ${tip.x} ${tip.y} L ${b.x} ${foot} Z`} fill={face.fill} />
        <path d={`M ${a.x} ${foot + (way * border) / 2} L ${tip.x} ${tip.y} L ${b.x} ${foot + (way * border) / 2}`} fill="none" stroke={chipEdge(color)} strokeWidth={border} strokeLinejoin="round" />
      </svg>
    </div>
  );
};

export const ClassicArrowLabel: React.FC<ArrowLabelProps> = ({box: tag, text}) => {
  const drop = theme.chips.drop;
  return (
    <>
      {drop > 0 ? <rect x={tag.cx - tag.w / 2 + drop} y={tag.cy - tag.h / 2 + drop} width={tag.w} height={tag.h} rx={chipRadius(11)} fill={chipEdge(theme.text)} /> : null}
      <rect x={tag.cx - tag.w / 2} y={tag.cy - tag.h / 2} width={tag.w} height={tag.h} rx={chipRadius(11)} fill={theme.chip} stroke={theme.chips.borderColor ?? hexToRgba(theme.neutral, 0.35)} strokeWidth={chipBorder(1.5)} />
      <text x={tag.cx} y={tag.cy + 9} textAnchor="middle" fontFamily={theme.fontMono} fontWeight={500} fontSize={TYPE.small} fill={theme.textDim}>
        {text}
      </text>
    </>
  );
};

export const ClassicMessageLabel: React.FC<MessageLabelProps> = ({box: tag, text, color, opacity}) => {
  const face = chipFace(color);
  const drop = theme.chips.drop;
  return (
    <g opacity={opacity} transform={`translate(${tag.cx.toFixed(1)}, ${tag.cy.toFixed(1)})`}>
      {drop > 0 ? <rect x={-tag.w / 2 + drop} y={-tag.h / 2 + drop} width={tag.w} height={tag.h} rx={chipRadius(14)} fill={chipEdge(color)} /> : null}
      <rect x={-tag.w / 2} y={-tag.h / 2} width={tag.w} height={tag.h} rx={chipRadius(14)} fill={face.fill} stroke={chipEdge(color)} strokeWidth={chipBorder(2.5)} />
      <text x={0} y={10} textAnchor="middle" fontFamily={theme.fontMono} fontWeight={700} fontSize={TYPE.technical} fill={face.text}>
        {text}
      </text>
    </g>
  );
};

const channels = (hex: string): [number, number, number] => {
  const value = hex.replace('#', '');
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
};

/** Colour `t` of the way from `a` to `b`. */
const blend = (a: string, b: string, t: number): string => {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  const k = clamp01(t);
  return `rgb(${Math.round(lerp(ar, br, k))}, ${Math.round(lerp(ag, bg, k))}, ${Math.round(lerp(ab, bb, k))})`;
};

export const ClassicSequenceLabel: React.FC<SequenceLabelProps> = ({box: pill, text, color, fontSize, appear: arriving, fresh}) => {
  const appear = clamp01(arriving);
  const solid = theme.chips.fill === 'solid';
  const drop = theme.chips.drop;
  return (
    <g transform={`translate(${pill.cx.toFixed(1)}, ${pill.cy.toFixed(1)}) scale(${(0.8 + 0.2 * arriving).toFixed(3)})`} opacity={appear}>
      {drop > 0 ? <rect x={-pill.w / 2 + drop} y={-pill.h / 2 + drop} width={pill.w} height={pill.h} rx={chipRadius(pill.h * 0.3)} fill={chipEdge(color)} /> : null}
      <rect
        x={-pill.w / 2}
        y={-pill.h / 2}
        width={pill.w}
        height={pill.h}
        rx={chipRadius(pill.h * 0.3)}
        // A label that is no longer the newest calms down: its border thins, or its fill sinks back towards the chip colour.
        fill={solid ? blend(theme.chip, color, lerp(0.6, 1, fresh)) : theme.chip}
        stroke={theme.chips.borderColor ?? hexToRgba(color, lerp(0.4, 1, fresh))}
        strokeWidth={chipBorder(lerp(2, 2.5, fresh))}
      />
      <text x={0} y={fontSize * 0.345} textAnchor="middle" fontFamily={theme.fontMono} fontWeight={700} fontSize={fontSize} fill={solid ? theme.onColor : blend(theme.textCalm, color, fresh)} style={{whiteSpace: 'pre'}}>
        {text}
      </text>
    </g>
  );
};

export const ClassicBadge: React.FC<BadgeProps> = ({text, says, color, appear, dim}) => {
  const faded = 1 - 0.72 * dim;
  const drop = chipDrop();
  return (
    <div
      style={{
        position: 'absolute',
        right: -BADGE.overhangX,
        top: -BADGE.overhangY,
        padding: `${BADGE.padY}px ${BADGE.padX}px`,
        borderRadius: 999 * Math.min(1, theme.chips.round),
        background: color,
        color: theme.onColor,
        fontFamily: theme.fontMono,
        fontWeight: 700,
        fontSize: BADGE.fontSize,
        lineHeight: BADGE.lineHeight,
        whiteSpace: 'nowrap',
        // An outline is drawn outside the badge, so that it stays the size the layout measured.
        outline: theme.chips.borderColor ? `${chipBorder(2.5)}px solid ${theme.chips.borderColor}` : undefined,
        boxShadow: drop ?? `0 6px 18px ${hexToRgba(color, 0.45)}`,
        // A badge stays legible even when its node is dimmed: it is usually why the node was dimmed.
        opacity: 0.55 + 0.45 * faded,
        transform: `scale(${appear.toFixed(3)})`,
        transformOrigin: '80% 80%',
      }}
    >
      {/* A number on its way up is as long as what it ends on, spaces included, so the badge keeps its size. */}
      {says === undefined ? text : <span style={{whiteSpace: 'pre'}}>{says}</span>}
    </div>
  );
};

export const ClassicDataRows: React.FC<DataRowsProps> = ({rows, color, card, dim}) => {
  const faded = 1 - 0.72 * dim;
  const drop = chipDrop();
  return (
    <div style={{position: 'absolute', left: 0, right: 0, top: card.h + 8, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, opacity: faded}}>
      {rows.map((row, index) => (
        <div
          key={index}
          style={{
            padding: '2px 12px',
            borderRadius: chipRadius(10),
            background: hexToRgba(theme.chip, 0.94),
            border: `${chipBorder(2)}px solid ${theme.chips.borderColor ?? hexToRgba(color, 0.6)}`,
            boxShadow: drop ?? undefined,
            color: theme.text,
            fontFamily: theme.fontMono,
            fontWeight: 500,
            fontSize: ROW_SIZE,
            lineHeight: 1.25,
            whiteSpace: 'nowrap',
            opacity: clamp01(row.appear),
            transform: `scale(${(0.7 + 0.3 * row.appear).toFixed(3)})`,
          }}
        >
          {row.text}
        </div>
      ))}
    </div>
  );
};

/** A padlock on the 48 grid, its shackle lifted and swung open `open` of the way: the classic design's stamp of a lock. */
const PadlockGlyph: React.FC<{size: number; color: string; open: number}> = ({size, color, open}) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={color} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
    {/* Lifted and turned clockwise about its right foot, so that its left leg comes up out of the body. */}
    <g transform={`translate(0 ${(-5 * open).toFixed(2)}) rotate(${(25 * open).toFixed(2)} 31 22)`}>
      <path d="M17 22v-6a7 7 0 0 1 14 0v6" />
    </g>
    <rect x="11" y="22" width="26" height="19" rx="3" fill={color} />
  </svg>
);

export const ClassicMark: React.FC<MarkProps> = ({type, strength, box, open, big}) => {
  // A padlock is no failure: it is drawn in the colour of what is safe. A large one of style 2 is closed in red, so that
  // closed and open read apart from across the room.
  const color = type === 'fail' || (big && type === 'locked') ? theme.fail : theme.ok;
  return (
    <div
      style={{
        position: 'absolute',
        left: box.cx - MARK.size / 2,
        top: box.cy - MARK.size / 2,
        width: MARK.size,
        height: MARK.size,
        borderRadius: '50%',
        background: theme.chip,
        border: `3.5px solid ${chipEdge(color)}`,
        boxShadow: chipDrop() ?? undefined,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: markShown(strength),
        transform: `scale(${((markSize(strength) / MARK.size) * (big ? BIG_MARK.scale : 1)).toFixed(3)})`,
      }}
    >
      {type === 'ok' || type === 'fail' ? <StatusMark type={type} size={34} color={color} /> : <PadlockGlyph size={34} color={color} open={type === 'unlocked' ? (open ?? 1) : 0} />}
    </div>
  );
};

/** A socket on the foot of a box (`port`, style 2): a chip ringed in the port's colour with its word. */
export const ClassicPort: React.FC<PortProps> = ({box, text, color, appear, dim}) => (
  <div
    style={{
      position: 'absolute',
      left: box.cx - box.w / 2,
      top: box.cy - box.h / 2,
      width: box.w,
      height: box.h,
      borderRadius: 14 * Math.min(1, theme.chips.round),
      background: theme.chip,
      border: `4px solid ${chipEdge(color)}`,
      boxShadow: chipDrop() ?? undefined,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontFamily: theme.fontMono,
      fontWeight: 700,
      fontSize: PORT.fontSize,
      color: theme.text,
      boxSizing: 'border-box',
      opacity: clamp01(appear * 1.6) * (1 - 0.4 * dim),
      transform: `scale(${(0.6 + 0.4 * Math.min(1.1, appear)).toFixed(3)})`,
    }}
  >
    {text}
  </div>
);

/** A big keyword or number: large heavy letters ringed in the colour of the ground, so that they read over the dimmed picture. */
export const ClassicBigWord: React.FC<BigWordProps> = ({box, text, size, color, scale, opacity}) => (
  <div
    data-big-word="true"
    style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, width: box.w, height: box.h, transform: `scale(${scale.toFixed(4)})`, opacity: Number(opacity.toFixed(4))}}
  >
    <svg width={box.w} height={box.h} viewBox={`0 0 ${box.w.toFixed(2)} ${box.h.toFixed(2)}`} style={{overflow: 'visible'}}>
      <text x={box.w / 2} y={box.h / 2 + 0.36 * size} textAnchor="middle" fontFamily={theme.fontLatin} fontWeight={800} fontSize={size} fill={color} stroke={theme.bg} strokeWidth={0.16 * size} strokeLinejoin="round" paintOrder="stroke" style={{whiteSpace: 'pre'}}>
        {text}
      </text>
    </svg>
  </div>
);
