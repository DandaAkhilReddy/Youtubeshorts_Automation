import React from 'react';
import {BELL_SHAPE, HAND_SHAPE, SUBSCRIBE_TEXT, SubscribeFrame, handAt, subscribeParts, subscribeState} from '../../chrome/Subscribe';
import {clamp01} from '../../kit/anim';
import type {Point} from '../../kit/geometry';
import {COLOR_HEX, theme} from '../../theme';
import type {SubscribeProps} from '../types';
import {faceFor} from './faces';
import {boilOf, drawn, smooth} from './hand';
import {Words, insideLoop, sheet} from './Writing';

/** The loop round the card of the full-size one: a bolder marker, like the loop round a note. */
const CARD_LOOP = {width: 3.4, bow: 1.2, jitter: 0.6, overshoot: 34, close: 1.2, radius: 24} as const;

const f = (n: number): string => n.toFixed(2);

/**
 * The subscribe animation on the board, drawn by hand: a pill-shaped button outlined in marker with "Subscribe"
 * written in it, a hand drawn in outline at its right that reaches in and presses it with its index finger, the
 * button filling with the video's leading colour as it is pressed and its word turning into "Subscribed" in the
 * ink that reads on that colour, and a little bell beside it that swings and rings, its ring lines in amber. The
 * small one sits on a patch of clean board in the strip under the stage; the full one on a card of clean board
 * with a loop of the leading colour round it, over the middle of the stage. Every part is where
 * chrome/Subscribe.tsx puts it, in a layer clipped to its box.
 */
export const SketchSubscribe: React.FC<SubscribeProps> = ({box, size, frame, durationInFrames, accent, seed, hold, hand, bell, tap}) => {
  const state = subscribeState(frame, durationInFrames, hold, tap);
  if (state.shown <= 0.001) return null;
  const boil = boilOf(frame);
  const face = faceFor(SUBSCRIBE_TEXT.after, 'heavy');
  const parts = subscribeParts(box, size, face, hand !== false, bell);
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  const b = parts.button;
  const scale = 1 - 0.05 * state.press;
  const outline = insideLoop(b.w, b.h, {width: parts.stroke, bow: 0.6 * parts.waver, jitter: 0.3 * parts.waver, radius: b.radius, overshoot: 0.3 * b.h, close: 0.1 * parts.waver, seed, boil});
  const fill = sheet(b.w, b.h, seed + 1, boil, b.radius);
  const set = {...face, size: parts.label.size, hand: true};

  const u = parts.unit;
  const {dome, clapper, knob, pivot, lines} = BELL_SHAPE;
  const bellPath = `${smooth(dome.map((p) => ({x: p.x * u, y: p.y * u})))} Z`;
  const ringArc = (side: number, radius: number): string => {
    const at = (deg: number): Point => {
      const a = ((side > 0 ? deg : 180 - deg) * Math.PI) / 180;
      return {x: Math.cos(a) * radius, y: Math.sin(a) * radius};
    };
    const a = at(-32);
    const c = at(32);
    return `M ${f(a.x)} ${f(a.y)} A ${f(radius)} ${f(radius)} 0 0 ${side > 0 ? 1 : 0} ${f(c.x)} ${f(c.y)}`;
  };

  // Without a hand of its own (the cast presses it), only the bell and the button.
  const handShown = hand === false ? 0 : state.hand;
  const {offset} = handAt(parts, state);
  const tilt = (Math.atan2(parts.along.y, parts.along.x) * 180) / Math.PI;
  const {finger, nail, creases, palm, curls} = HAND_SHAPE;
  // In the hand's own frame, in its own units: the stroke is as wide there as everywhere else.
  const handStroke = parts.stroke / parts.handUnit;

  return (
    <SubscribeFrame box={box} shown={state.shown}>
      <svg width={box.w} height={box.h} viewBox={`${f(left)} ${f(top)} ${f(box.w)} ${f(box.h)}`} style={{position: 'absolute', left: 0, top: 0}}>
        <g transform={`translate(${f(left)} ${f(top)})`}>
          <path d={sheet(box.w, box.h, seed + 2, boil, size === 'full' ? 26 : 18)} fill={theme.bg} />
          {size === 'full' ? (
            (() => {
              const loop = insideLoop(box.w, box.h, {...CARD_LOOP, seed: seed + 3, boil});
              return <path d={loop.d} fill="none" stroke={accent} strokeWidth={CARD_LOOP.width} strokeLinecap="round" strokeLinejoin="round" {...drawn(loop, state.outline)} />;
            })()
          ) : null}
        </g>

        {/* The bell, swinging about the top of its knob; amber once it rings. */}
        <g transform={`translate(${f(parts.bell.x)} ${f(parts.bell.y)})`}>
          {state.ringing > 0.01
            ? [-1, 1].map((side) => (
                <g key={side} opacity={Number(state.ringing.toFixed(3))}>
                  <path d={ringArc(side, lines * u)} fill="none" stroke={COLOR_HEX.amber} strokeWidth={parts.stroke} strokeLinecap="round" />
                  <path d={ringArc(side, (lines - 0.12) * u)} fill="none" stroke={COLOR_HEX.amber} strokeWidth={parts.stroke * 0.8} strokeLinecap="round" />
                </g>
              ))
            : null}
          <g transform={`rotate(${f(state.swing)} ${f(pivot.x * u)} ${f(pivot.y * u)})`}>
            <path d={bellPath} fill={COLOR_HEX.amber} opacity={Number((0.9 * state.filled).toFixed(3))} />
            <path d={bellPath} fill="none" stroke={theme.text} strokeWidth={parts.stroke} strokeLinejoin="round" {...drawn({d: bellPath, length: 3.2 * u}, state.outline)} />
            <circle cx={clapper.x * u} cy={clapper.y * u} r={clapper.r * u} fill={theme.text} />
            <circle cx={knob.x * u} cy={knob.y * u} r={knob.r * u} fill="none" stroke={theme.text} strokeWidth={parts.stroke * 0.8} />
          </g>
        </g>

        {/* The button, pushed in about its middle while it is pressed. */}
        <g transform={`translate(${f(b.x + b.w / 2)} ${f(b.y + b.h / 2)}) scale(${scale.toFixed(4)}) translate(${f(-b.w / 2)} ${f(-b.h / 2)})`}>
          <path d={fill} fill={theme.chip} />
          {state.filled > 0.001 ? <path d={fill} fill={accent} opacity={Number(state.filled.toFixed(3))} /> : null}
          <path d={outline.d} fill="none" stroke={state.filled > 0.5 ? accent : theme.text} strokeWidth={parts.stroke} strokeLinecap="round" strokeLinejoin="round" {...drawn(outline, state.outline)} />
          {state.turned < 0.999 ? (
            <g opacity={Number((clamp01(state.outline * 1.4 - 0.2) * (1 - state.turned)).toFixed(3))}>
              <Words text={SUBSCRIBE_TEXT.before} cx={b.w / 2} cy={b.h / 2} set={set} color={theme.text} />
            </g>
          ) : null}
          {state.turned > 0.001 ? (
            <g opacity={Number(state.turned.toFixed(3))}>
              <Words text={SUBSCRIBE_TEXT.after} cx={b.w / 2} cy={b.h / 2} set={set} color={theme.onColor} />
            </g>
          ) : null}
        </g>

        {/* The hand, in its own frame: x from the fingertip back to the hand, the curled fingers below. */}
        {handShown > 0.001 ? (
          <g opacity={Number(handShown.toFixed(3))} transform={`translate(${f(parts.tip.x + offset)} ${f(parts.tip.y)}) rotate(${f(tilt)}) scale(${f(parts.handUnit)})`}>
            <rect x={palm.from} y={palm.top} width={palm.to - palm.from} height={palm.bottom - palm.top} rx={palm.radius} fill={theme.chip} stroke={theme.text} strokeWidth={handStroke} strokeLinejoin="round" />
            {curls.map((x, index) => (
              <path
                key={index}
                d={`M ${f(x - 0.09)} ${f(palm.bottom - 0.02)} Q ${f(x)} ${f(palm.bottom - 0.2)} ${f(x + 0.09)} ${f(palm.bottom - 0.02)}`}
                fill="none"
                stroke={theme.text}
                strokeWidth={handStroke * 0.8}
                strokeLinecap="round"
              />
            ))}
            <path
              d={`M ${f(finger.to)} ${f(-finger.half)} L ${f(finger.half)} ${f(-finger.half)} A ${f(finger.half)} ${f(finger.half)} 0 0 0 ${f(finger.half)} ${f(finger.half)} L ${f(finger.to)} ${f(finger.half)}`}
              fill={theme.chip}
              stroke={theme.text}
              strokeWidth={handStroke}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={`M ${f(nail.to)} ${f(-nail.half)} L ${f(nail.from + nail.half)} ${f(-nail.half)} A ${f(nail.half)} ${f(nail.half)} 0 0 0 ${f(nail.from + nail.half)} ${f(nail.half)} L ${f(nail.to)} ${f(nail.half)}`}
              fill="none"
              stroke={theme.neutral}
              strokeWidth={handStroke * 0.6}
              strokeLinecap="round"
            />
            {creases.map((x, index) => (
              <path key={index} d={`M ${f(x)} ${f(-finger.half * 0.55)} L ${f(x + 0.02)} ${f(finger.half * 0.55)}`} stroke={theme.neutral} strokeWidth={handStroke * 0.6} strokeLinecap="round" />
            ))}
          </g>
        ) : null}
      </svg>
    </SubscribeFrame>
  );
};
