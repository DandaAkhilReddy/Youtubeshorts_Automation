/**
 * The storybook design: the doctor, a baby Japanese macaque drawn as the animal he is (long wispy fur in layered
 * strands, a bare pink face in a dark fringe, warm brown eyes with depth, a small stethoscope his only doctor's thing),
 * and Fuzz, his big shaggy plush orangutan, adapted to the cast engine: it draws whatever state the engine hands it,
 * with its own bones and face, and tells the engine its measures (`RIG`) and where its ink reaches.
 */
import type {Box} from '../../kit/geometry';
import type {CastDesign, CastState} from '../types';
import {StorybookCast} from './Cast';
import {RIG, mouthOf, reachOf} from './pose';

/** The box both figures' ink reaches. */
const reach = (state: CastState): Box => {
  const {doctor, plush} = reachOf(state);
  const left = Math.min(doctor.cx - doctor.w / 2, plush.cx - plush.w / 2);
  const right = Math.max(doctor.cx + doctor.w / 2, plush.cx + plush.w / 2);
  const top = Math.min(doctor.cy - doctor.h / 2, plush.cy - plush.h / 2);
  const bottom = Math.max(doctor.cy + doctor.h / 2, plush.cy + plush.h / 2);
  return {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top};
};

export const storybook: CastDesign = {id: 'storybook', rig: RIG, Cast: StorybookCast, reach, reachOf, mouthOf};
