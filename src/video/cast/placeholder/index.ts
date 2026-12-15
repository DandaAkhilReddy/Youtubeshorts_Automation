/**
 * The placeholder design: plain shapes for the doctor and his plush, drawn from the engine's state with the measures
 * of `RIG`. It stands in until the finished designs are adapted, and stays as the design the engine's tests and debug
 * renders are drawn with.
 */
import type {Box} from '../../kit/geometry';
import type {CastDesign, CastState} from '../types';
import {PlaceholderCast, mouthOpening} from './Cast';
import {RIG, reachOf} from './rig';

/** The box both figures' ink reaches. */
const reach = (state: CastState): Box => {
  const {doctor, plush} = reachOf(state);
  const left = Math.min(doctor.cx - doctor.w / 2, plush.cx - plush.w / 2);
  const right = Math.max(doctor.cx + doctor.w / 2, plush.cx + plush.w / 2);
  const top = Math.min(doctor.cy - doctor.h / 2, plush.cy - plush.h / 2);
  const bottom = Math.max(doctor.cy + doctor.h / 2, plush.cy + plush.h / 2);
  return {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top};
};

/** The doctor's mouth as drawn: its opening in px, none when closed. */
const mouthOf = (state: CastState): {w: number; h: number} => mouthOpening(state.doctor.face.mouth, state.doctor.scale) ?? {w: 0, h: 0};

export const placeholder: CastDesign = {id: 'placeholder', rig: RIG, Cast: PlaceholderCast, reach, reachOf, mouthOf};
