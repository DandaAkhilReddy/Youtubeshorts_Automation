import React from 'react';
import {useCurrentFrame} from 'remotion';
import {useOnPhoto} from '../../kit/surface';
import {clamp01, lerp} from '../../kit/anim';
import {angleOn, type Point} from '../../kit/geometry';
import {unit} from '../../kit/seed';
import {HEAD_SIZE} from '../../scenes/sequence/layout';
import {theme} from '../../theme';
import type {FailMarkProps, SequenceArrowProps} from '../types';
import {boilOf, handBlob, handCurve, handDash, handRing, revealPattern} from './hand';
import {MarkInk} from './Writing';

/** How far each side of an open arrowhead opens from the line, in degrees. */
const SPREAD = 27;

/** A filled arrowhead drawn with a marker: a small triangle whose corners and sides are each a little off. */
function inkedHead(tip: Point, angle: number, size: number, seed: number, boil: number): string {
  const rad = (angle * Math.PI) / 180;
  const back = {x: tip.x - Math.cos(rad) * size, y: tip.y - Math.sin(rad) * size};
  const half = size * 0.55;
  const nx = -Math.sin(rad) * half;
  const ny = Math.cos(rad) * half;
  const off = (index: number): number => (unit(seed + 41 * (boil + 1), index) * 2 - 1) * size * 0.06;
  const corners = [
    {x: tip.x + off(0), y: tip.y + off(1)},
    {x: back.x + nx + off(2), y: back.y + ny + off(3)},
    {x: back.x - nx + off(4), y: back.y - ny + off(5)},
  ];
  return `M ${corners.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ')} Z`;
}

/** The two separate strokes of an open arrowhead. */
function openHead(tip: Point, angle: number, size: number, seed: number, boil: number): string[] {
  return [-1, 1].map((side, index) => {
    const a = ((angle + 180 + side * (SPREAD + (unit(seed, 70 + index) * 2 - 1) * 4)) * Math.PI) / 180;
    const end = {x: tip.x + Math.cos(a) * size, y: tip.y + Math.sin(a) * size};
    return handDash(tip, end, side * (1 + 0.8 * unit(seed + boil, 74 + index)));
  });
}

/**
 * A message of a sequence on the whiteboard: a marker line in the message's colour that wavers a little and
 * draws itself from the sender to the receiver, dashed for a reply. A call or a reply ends in a small inked
 * triangle, an asynchronous message in an open head of two strokes, as on any whiteboard sequence diagram. The
 * newest message is drawn bold; once a later one is sent it goes over to a thinner, paler line. Where a message
 * lands, a ring is scribbled round the point and gone again.
 */
export const SketchSequenceArrow: React.FC<SequenceArrowProps> = ({message, geometry, weight, seed}) => {
  const frame = useCurrentFrame();
  const onPhoto = useOnPhoto();
  const boil = boilOf(frame);
  const {path, ghost} = geometry;
  const {color, kind, fresh} = message;
  const width = theme.stroke.width * weight * lerp(0.8, 1.1, fresh);
  const headSize = HEAD_SIZE * weight * Math.min(1.3, theme.stroke.head);
  const head = clamp01(message.head);
  const line = handCurve(path, {seed, boil, bow: 3, jitter: 0.7});
  const tip = path.p1;
  const angle = angleOn(path, 1);
  // A filled head covers the end of the line; stopping short keeps the round cap from poking through its point.
  const inset = kind === 'call' || kind === 'reply' ? headSize * 0.6 : 0;
  const drawn = Math.min(message.progress * line.length, line.length - inset);
  const dash = kind === 'reply' ? 14 * weight : null;
  const opacity = lerp(0.55, 1, fresh);
  const grown = headSize * (0.5 + 0.5 * message.head);

  return (
    <g>
      {ghost && head > 0.02 ? (
        <path
          d={handCurve(ghost, {seed: seed + 3, boil, bow: 2, jitter: 0.6}).d}
          fill="none"
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          strokeDasharray={`0.1 ${(12 * weight).toFixed(1)}`}
          opacity={0.6 * head}
        />
      ) : null}
      <g opacity={opacity}>
        {/* Over a photo the line is drawn on a halo of its own. */}
        {onPhoto && drawn > 0.5 ? (
          <path d={line.d} fill="none" stroke={theme.overlay.halo} strokeWidth={width + theme.overlay.haloWidth} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={revealPattern(drawn, line.length, dash, 11 * weight)} opacity={theme.overlay.haloAlpha} />
        ) : null}
        {drawn > 0.5 ? (
          <path d={line.d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={revealPattern(drawn, line.length, dash, 11 * weight)} />
        ) : null}
        {message.appear > 0.01 ? <path d={handBlob(path.p0, 5.5 * weight * clamp01(message.appear), seed, boil)} fill={color} /> : null}
        {head > 0.02 && (kind === 'call' || kind === 'reply') ? (
          <path d={inkedHead(tip, angle, grown, seed, boil)} fill={color} stroke={color} strokeWidth={1.5 * weight} strokeLinejoin="round" opacity={head} />
        ) : null}
        {head > 0.02 && kind === 'async'
          ? openHead(tip, angle, grown * 1.1, seed, boil).map((d, index) => (
              <path key={index} d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" opacity={head} />
            ))
          : null}
      </g>
      {kind !== 'fail' && message.impact > 0.02 ? (
        <path
          d={handRing(tip, (10 + 16 * message.impact) * weight, {seed: seed + 9, boil, turns: 1.1, open: 0.12}).d}
          fill="none"
          stroke={color}
          strokeWidth={2.5 * weight}
          strokeLinecap="round"
          opacity={0.85 * message.impact}
        />
      ) : null}
    </g>
  );
};

/**
 * The cross where a failed message stopped: a cross written with the message's marker on a dot of clean board and
 * circled, the ring drawn in first and the strokes after it as the message stops, like the cross a failed delivery
 * leaves on a box. All of it inside the square the layout leaves for it at the end of the line: it does not
 * shudder or flash out of it. It goes a little paler once a later message is sent.
 */
export const SketchFailMark: React.FC<FailMarkProps> = ({box, color, head, fresh, weight, seed}) => {
  const frame = useCurrentFrame();
  const shown = clamp01(head);
  if (shown <= 0.02) return null;
  const half = Math.min(box.w, box.h) / 2;
  return (
    <g transform={`translate(${box.cx - half}, ${box.cy - half})`} opacity={lerp(0.8, 1, fresh)}>
      <MarkInk type="fail" half={half} shown={shown} color={color} ringWidth={Math.max(2, 2.4 * weight)} arm={0.66} ink={{share: 0.24, least: 2.6}} seed={seed} boil={boilOf(frame)} />
    </g>
  );
};
