import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedSequence} from '../../../core/resolve';
import {design} from '../../design';
import {clamp01, lerp} from '../../kit/anim';
import {pointOn} from '../../kit/geometry';
import {NodeCard} from '../../kit/NodeCard';
import {seedOf} from '../../kit/seed';
import {hexToRgba, theme, type Rect} from '../../theme';
import {MARK_RADIUS, layoutSequence, type MessageGeometry} from './layout';
import {computeSequenceState, type MessageState} from './state';

export type SequenceSceneProps = {
  visual: ResolvedSequence;
  stage: Rect;
  /** Start the opening animation this many frames early so frame 0 is not empty. */
  entranceLead?: number;
  /** Length of the scene in frames when it is followed by another one: messages cued on its last words are hurried to land before it leaves. */
  sceneFrames?: number;
};

type MessageProps = {message: MessageState; geometry: MessageGeometry; fontSize: number; weight: number};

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
  const Label = design().SequenceLabel;
  return <Label box={geometry.pill} text={message.label} color={message.color} fontSize={fontSize} appear={message.appear} fresh={message.fresh} seed={seedOf(`${message.index} ${message.label}`)} />;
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

  const Arrow = design().SequenceArrow;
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
          <Arrow key={props.message.index} message={props.message} geometry={props.geometry} weight={props.weight} seed={seedOf(`${props.message.index} ${props.message.label}`)} />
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
        return <NodeCard key={actor.id} box={box} id={actor.id} scale={layout.cardScale} kind={actor.kind} label={actor.label} labelMax={layout.labelSize} color={actor.color} appear={actor.appear} glow={actor.glow} pulse={actor.pulse} />;
      })}
    </div>
  );
};
