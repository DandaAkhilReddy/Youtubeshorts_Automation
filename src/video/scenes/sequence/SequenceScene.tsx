import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedSequence} from '../../../core/resolve';
import {design} from '../../design';
import {clamp01, lerp} from '../../kit/anim';
import {chipBorder, chipEdge, chipRadius} from '../../kit/chip';
import {angleOn, arrowHead, pointOn, type Point} from '../../kit/geometry';
import {NodeCard} from '../../kit/NodeCard';
import {hexToRgba, theme, type Rect} from '../../theme';
import {HEAD_SIZE, MARK_RADIUS, layoutSequence, type MessageGeometry} from './layout';
import {computeSequenceState, type MessageState} from './state';

export type SequenceSceneProps = {
  visual: ResolvedSequence;
  stage: Rect;
  /** Start the opening animation this many frames early so frame 0 is not empty. */
  entranceLead?: number;
  /** Length of the scene in frames when it is followed by another one: messages cued on its last words are hurried to land before it leaves. */
  sceneFrames?: number;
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

type MessageProps = {message: MessageState; geometry: MessageGeometry; fontSize: number; weight: number};

const MessageArrow: React.FC<MessageProps> = ({message, geometry, weight}) => {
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

/** The cross that ends a failed message. Drawn above the labels: in a crowded scene it reaches the edge of its own label. */
const MessageMark: React.FC<MessageProps> = ({message, geometry, weight}) => {
  const head = clamp01(message.head);
  if (message.kind !== 'fail' || head <= 0.02) return null;
  const tip = geometry.path.p1;
  const {color} = message;
  const arm = MARK_RADIUS * 0.42 * weight;
  return (
    <g transform={`translate(${(tip.x + message.shake * 6).toFixed(1)}, ${tip.y.toFixed(1)}) scale(${(0.5 + 0.5 * message.head).toFixed(3)})`} opacity={head}>
      {message.impact > 0.02 ? <circle r={(MARK_RADIUS + 20 * message.impact) * weight} fill={hexToRgba(color, 0.28 * message.impact)} /> : null}
      <circle r={MARK_RADIUS * weight} fill={theme.chip} stroke={color} strokeWidth={3 * weight} opacity={lerp(0.75, 1, message.fresh)} />
      <path d={`M ${-arm} ${-arm} L ${arm} ${arm} M ${arm} ${-arm} L ${-arm} ${arm}`} fill="none" stroke={color} strokeWidth={4 * weight} strokeLinecap="round" />
    </g>
  );
};

const MessageLabel: React.FC<MessageProps> = ({message, geometry, fontSize}) => {
  const {pill} = geometry;
  const {color, fresh} = message;
  const appear = clamp01(message.appear);
  const solid = theme.chips.fill === 'solid';
  const drop = theme.chips.drop;
  return (
    <g transform={`translate(${pill.cx.toFixed(1)}, ${pill.cy.toFixed(1)}) scale(${(0.8 + 0.2 * message.appear).toFixed(3)})`} opacity={appear}>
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
        {message.label}
      </text>
    </g>
  );
};

const MessageDot: React.FC<MessageProps> = ({message, geometry, weight}) => {
  if (message.dot <= 0.01) return null;
  const {path} = geometry;
  const radius = 11 * weight;
  const Packet = design().Packet;
  return (
    <g opacity={message.dot}>
      <Packet at={(back) => pointOn(path, Math.max(0, message.progress - back))} r={radius} color={message.color} />
    </g>
  );
};

/** Actors, lifelines and the messages between them. Coordinates are absolute pixels of the 1080x1920 frame. */
export const SequenceScene: React.FC<SequenceSceneProps> = ({visual, stage, entranceLead = 0, sceneFrames}) => {
  const frame = useCurrentFrame();
  const layout = useMemo(() => layoutSequence(visual, stage), [visual, stage]);
  const state = computeSequenceState(visual, frame, {entranceLead, sceneFrames});

  const drawn = state.messages.flatMap((message) => {
    const geometry = layout.messages[message.index];
    return geometry && message.appear > 0.001 ? [{message, geometry, fontSize: layout.fontSize, weight: layout.weight}] : [];
  });

  return (
    <div style={{position: 'absolute', left: 0, top: 0, width: WIDTH, height: HEIGHT}}>
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        {/* The lines are one group, which a design can give a filter of its own; text is kept out of it. */}
        <g {...design().lineLayer()}>
        {layout.lifelines.map((lifeline) => {
          const actor = state.actors.find((entry) => entry.id === lifeline.id);
          if (!actor || actor.lifeline <= 0.001) return null;
          const lit = clamp01(actor.glow + actor.pulse);
          const end = lerp(lifeline.top, lifeline.bottom, actor.lifeline);
          return (
            <g key={lifeline.id} opacity={clamp01(actor.appear)}>
              <line x1={lifeline.x} y1={lifeline.top} x2={lifeline.x} y2={end} stroke={hexToRgba(theme.outline ?? actor.color, 0.42 + 0.3 * lit)} strokeWidth={(3 * theme.stroke.width) / 3.5} strokeLinecap="round" strokeDasharray="3 12" />
              <circle cx={lifeline.x} cy={end} r={5} fill={hexToRgba(theme.outline ?? actor.color, 0.7)} />
            </g>
          );
        })}

        {drawn.map((props) => (
          <MessageArrow key={props.message.index} {...props} />
        ))}
        </g>
        {drawn.map((props) => (
          <MessageLabel key={props.message.index} {...props} />
        ))}
        {drawn.map((props) => (
          <MessageMark key={props.message.index} {...props} />
        ))}
        {drawn.map((props) => (
          <MessageDot key={props.message.index} {...props} />
        ))}
      </svg>

      {state.actors.map((actor) => {
        const box = layout.boxes[actor.id];
        if (!box) return null;
        return <NodeCard key={actor.id} box={box} scale={layout.cardScale} kind={actor.kind} label={actor.label} labelMax={layout.labelSize} color={actor.color} appear={actor.appear} glow={actor.glow} pulse={actor.pulse} />;
      })}
    </div>
  );
};
