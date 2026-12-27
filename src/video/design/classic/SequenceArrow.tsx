import React from 'react';
import {clamp01, lerp} from '../../kit/anim';
import {angleOn, arrowHead, type Point} from '../../kit/geometry';
import {HEAD_SIZE, MARK_RADIUS} from '../../scenes/sequence/layout';
import {hexToRgba, theme} from '../../theme';
import type {FailMarkProps, SequenceArrowProps} from '../types';

/**
 * Dash pattern that shows only the first `drawn` pixels of a path. SVG has one
 * dash array per stroke, so a dashed line that is still being drawn needs its
 * dashes written out one by one.
 */
const strokePattern = (drawn: number, total: number, dash: number | null, gap: number): string => {
  const rest = total + 20;
  if (dash === null) return `${drawn.toFixed(1)} ${rest.toFixed(1)}`;
  const parts: number[] = [];
  let used = 0;
  while (used + dash < drawn) {
    parts.push(dash, gap);
    used += dash + gap;
  }
  if (used < drawn) parts.push(drawn - used, rest);
  else if (parts.length > 0) parts[parts.length - 1] = rest;
  else parts.push(0, rest);
  return parts.map((n) => n.toFixed(1)).join(' ');
};

/** Two strokes meeting at `tip`: the open arrowhead of an asynchronous message. */
const openHead = (tip: Point, angle: number, size: number): string => {
  const rad = (angle * Math.PI) / 180;
  const back = {x: tip.x - Math.cos(rad) * size, y: tip.y - Math.sin(rad) * size};
  const nx = -Math.sin(rad) * size * 0.66;
  const ny = Math.cos(rad) * size * 0.66;
  return `M ${(back.x + nx).toFixed(1)} ${(back.y + ny).toFixed(1)} L ${tip.x.toFixed(1)} ${tip.y.toFixed(1)} L ${(back.x - nx).toFixed(1)} ${(back.y - ny).toFixed(1)}`;
};

/**
 * A message of a sequence as the first design draws it: a line in the message's colour with a soft band under
 * the newest one, a solid head for a call or a reply (whose line is dashed), an open one for an asynchronous
 * message, and a flash where it lands.
 */
export const ClassicSequenceArrow: React.FC<SequenceArrowProps> = ({message, geometry, weight}) => {
  const {path, ghost} = geometry;
  const {color, kind, fresh} = message;
  const stroke = theme.stroke.width * weight;
  // Heads grow with the look's lines, but only as far as the labels beside them leave room.
  const headSize = HEAD_SIZE * weight * Math.min(1.3, theme.stroke.head);
  const head = clamp01(message.head);
  const tip = path.p1;
  const angle = angleOn(path, 1);
  // A filled arrowhead covers the end of the line; stopping short keeps the round cap from poking through its tip.
  const inset = kind === 'call' || kind === 'reply' ? headSize * 0.7 : 0;
  const drawn = Math.min(message.progress * path.length, path.length - inset);
  const dash = kind === 'reply' ? 13 * weight : null;
  const opacity = lerp(0.62, 1, fresh);
  // In a look that outlines everything in one colour the arrow is drawn in it, over a band of the message's own colour.
  const ink = theme.outline;
  const line = ink ?? color;

  return (
    <g>
      {ink && drawn > 1 ? (
        <path d={path.d} fill="none" stroke={color} strokeWidth={stroke * 2.6} strokeLinecap="round" strokeDasharray={strokePattern(drawn, path.length, null, 0)} opacity={lerp(0.5, 1, fresh)} />
      ) : null}
      {!ink && fresh > 0.02 && drawn > 1 ? (
        <path d={path.d} fill="none" stroke={hexToRgba(color, 0.3 * fresh)} strokeWidth={stroke * 4} strokeLinecap="round" strokeDasharray={strokePattern(drawn, path.length, null, 0)} />
      ) : null}
      {ghost && head > 0.02 ? (
        <path d={ghost.d} fill="none" stroke={hexToRgba(color, 0.6)} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`0.1 ${(11 * weight).toFixed(1)}`} opacity={head} />
      ) : null}
      <g opacity={opacity}>
        {drawn > 0.5 ? (
          <path d={path.d} fill="none" stroke={line} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={strokePattern(drawn, path.length, dash, 10 * weight)} />
        ) : null}
        <circle cx={path.p0.x} cy={path.p0.y} r={5.5 * weight * clamp01(message.appear)} fill={line} />
        {head > 0.02 && (kind === 'call' || kind === 'reply') ? <path d={arrowHead(tip, angle, headSize * (0.5 + 0.5 * message.head))} fill={line} opacity={head} /> : null}
        {head > 0.02 && kind === 'async' ? (
          <path d={openHead(tip, angle, headSize * 1.15 * (0.5 + 0.5 * message.head))} fill="none" stroke={line} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" opacity={head} />
        ) : null}
      </g>
      {kind !== 'fail' && message.impact > 0.02 ? (
        <circle cx={tip.x} cy={tip.y} r={(8 + 20 * message.impact) * weight} fill={hexToRgba(color, 0.3 * message.impact)} />
      ) : null}
    </g>
  );
};

/** The cross that ends a failed message: a disc with a cross on it that pops in and shudders, and a flash round it as it lands. */
export const ClassicFailMark: React.FC<FailMarkProps> = ({box, color, head: arriving, impact, shake, fresh, weight}) => {
  const head = clamp01(arriving);
  if (head <= 0.02) return null;
  const arm = MARK_RADIUS * 0.42 * weight;
  return (
    <g transform={`translate(${(box.cx + shake * 6).toFixed(1)}, ${box.cy.toFixed(1)}) scale(${(0.5 + 0.5 * arriving).toFixed(3)})`} opacity={head}>
      {impact > 0.02 ? <circle r={(MARK_RADIUS + 20 * impact) * weight} fill={hexToRgba(color, 0.28 * impact)} /> : null}
      <circle r={MARK_RADIUS * weight} fill={theme.chip} stroke={color} strokeWidth={3 * weight} opacity={lerp(0.75, 1, fresh)} />
      <path d={`M ${-arm} ${-arm} L ${arm} ${arm} M ${arm} ${-arm} L ${-arm} ${arm}`} fill="none" stroke={color} strokeWidth={4 * weight} strokeLinecap="round" />
    </g>
  );
};
