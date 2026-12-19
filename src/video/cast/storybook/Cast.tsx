/**
 * The storybook design: the doctor, a baby Japanese macaque in his winter coat with a small stethoscope round his neck,
 * and Fuzz, his big plush orangutan, drawn from the engine's state in frame coordinates. The figures are built as
 * markup by the design's builders (head.ts, doctor.ts, plush.ts) from the pose pose.ts makes of the state, and set in
 * one group.
 *
 * Drawing order: the shadows; the plush (its body, head and far arm); then the doctor, with a plush arm he holds
 * between his body and the hand that holds it. An arm he raises high beside his head passes behind it, and only its
 * hand shows, in front, never over his face. In the hug his near hand rests on the plush's near shoulder, in front of
 * it; the plush's near arm goes round his back, behind him, and its mitt shows on his far side, under his arm.
 *
 * What it keeps to, as every design must: no text, no ids or references, no filter or blur, the eyes always open but
 * for a blink, no teeth. Every colour is the look's: the characters' from its cast colours (palette.ts), the floor
 * shadow from its shadow.
 */
import React from 'react';
import {shadowColor} from '../../theme';
import type {CastState} from '../types';
import {COSTUME, type Costume} from './costume';
import {type ArmLayer, doctorLayers} from './doctor';
import {fx} from './kit';
import {PL} from './plush';
import {plushParts} from './plush';
import {SHADOW, doctorPose, plushPose} from './pose';

/** The whole cast at a state, as SVG markup in frame coordinates, the doctor in his costume (costume.ts). Pure. */
export function castMarkup(state: CastState, costume: Costume = COSTUME): string {
  const T = doctorPose(state);
  const Q = plushPose(state, T);
  const doctor = doctorLayers(T, costume);
  const plush = plushParts(Q);
  const shadow = (x: number, half: number): string =>
    `<ellipse cx="${fx(x)}" cy="${fx(state.floor + SHADOW.drop)}" rx="${fx(half)}" ry="${fx(SHADOW.depth)}" fill="${shadowColor(0.2)}"/>`;
  let s = shadow(Q.q.x, SHADOW.plush * Q.q.s * PL.size) + shadow(T.p.x, SHADOW.doctor * T.p.s);
  // A held plush arm goes in once, just under the first part of the arm that holds it.
  let placed = false;
  const arms = (layer: ArmLayer['layer'], before: {side: 'L'; svg: string} | null = null): string =>
    doctor.arms
      .filter((arm) => arm.layer === layer)
      .map((arm) => {
        const first = before !== null && arm.side === before.side && !placed;
        if (first) placed = true;
        return (first ? before.svg : '') + arm.svg;
      })
      .join('');
  /** The doctor from his body up, `between` drawn over his body and under his arms. */
  const him = (before: {side: 'L'; svg: string} | null, between = ''): string =>
    arms('behind', before) +
    doctor.body +
    between +
    arms('sleeveBack', before) +
    doctor.headBack +
    arms('raised', before) +
    arms('handUnder', before) +
    doctor.face +
    arms('handOver', before) +
    arms('front', before);
  if (state.order === 'hug') {
    // Its near arm goes round his back (behind him), its mitt showing at his far side under his arm; his near hand
    // rests on its near shoulder, in front of it.
    s += plush.body + plush.head + plush.arm.L + plush.arm.R;
    return s + him(null, plush.mitt.R);
  }
  s += plush.body + plush.head + plush.arm.L;
  // A plush arm he holds goes just under the hand that holds it; any other is the plush's own, behind him.
  const held = state.plush.arms.R.mode === 'held';
  const holder = doctor.arms.find((arm) => arm.side === 'L');
  const under = held && holder ? {side: 'L' as const, svg: plush.arm.R} : null;
  if (!under) s += plush.arm.R;
  return s + him(under);
}

export const StorybookCast: React.FC<{state: CastState}> = ({state}) => <g dangerouslySetInnerHTML={{__html: castMarkup(state)}} />;
