/**
 * The storybook design: Dr. AgentChains, a baby macaque doctor in a coat three sizes too big, and Fuzz, his big plush
 * orangutan, drawn from the engine's state in frame coordinates. The figures are built as markup by the design's
 * builders (head.ts, doctor.ts, plush.ts) from the pose pose.ts makes of the state, and set in one group.
 *
 * Drawing order: the shadows; the plush (its body, head and far arm); then the doctor, with a plush arm he holds
 * between his body and the hand that holds it. In the hug, the plush's near arm goes round his back, behind him, and
 * its mitt shows on his far side.
 *
 * What it keeps to, as every design must: no text, no ids or references, no filter or blur, the eyes always open but
 * for a blink, no teeth. The characters' colours are their own (palette.ts); the floor shadow takes the template's.
 */
import React from 'react';
import {shadowColor} from '../../theme';
import type {CastState} from '../types';
import {type ArmLayer, doctorLayers} from './doctor';
import {fx} from './kit';
import {PL} from './plush';
import {plushParts} from './plush';
import {SHADOW, doctorPose, plushPose} from './pose';

/** The whole cast at a state, as SVG markup in frame coordinates. Pure. */
export function castMarkup(state: CastState): string {
  const T = doctorPose(state);
  const Q = plushPose(state, T);
  const doctor = doctorLayers(T);
  const plush = plushParts(Q);
  const shadow = (x: number, half: number): string =>
    `<ellipse cx="${fx(x)}" cy="${fx(state.floor + SHADOW.drop)}" rx="${fx(half)}" ry="${fx(SHADOW.depth)}" fill="${shadowColor(0.2)}"/>`;
  let s = shadow(Q.q.x, SHADOW.plush * Q.q.s * PL.size) + shadow(T.p.x, SHADOW.doctor * T.p.s);
  const arms = (layer: ArmLayer['layer'], skip: 'L' | null = null, before: {side: 'L'; svg: string} | null = null): string =>
    doctor.arms
      .filter((arm) => arm.layer === layer && arm.side !== skip)
      .map((arm) => (before && arm.side === before.side ? before.svg : '') + arm.svg)
      .join('');
  if (state.order === 'hug') {
    // His near arm goes round the plush (behind its body); its near arm goes round his back (behind him), and its
    // mitt shows at his far side.
    const hugging = doctor.arms.find((arm) => arm.side === 'L');
    s += (hugging?.svg ?? '') + plush.body + plush.head + plush.arm.L + plush.arm.R;
    s += arms('behind', 'L') + doctor.body + arms('raised', 'L') + doctor.face + arms('front', 'L');
    return s + plush.mitt.R;
  }
  s += plush.body + plush.head + plush.arm.L;
  // A plush arm he holds goes just under the hand that holds it; any other is the plush's own, behind him.
  const held = state.plush.arms.R.mode === 'held';
  const holder = doctor.arms.find((arm) => arm.side === 'L');
  const under = held && holder ? {side: 'L' as const, svg: plush.arm.R} : null;
  if (!under) s += plush.arm.R;
  s += arms('behind', null, under) + doctor.body + arms('raised', null, under) + doctor.face + arms('front', null, under);
  return s;
}

export const StorybookCast: React.FC<{state: CastState}> = ({state}) => <g dangerouslySetInnerHTML={{__html: castMarkup(state)}} />;
