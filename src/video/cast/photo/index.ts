/**
 * The photo design: the doctor as a photo-real bust of a baby macaque in a white lab coat over a white shirt and gold tie,
 * a black stethoscope round his neck and his name badge,
 * and his small orange plush helper, which comes on only at its moments (the subscribe button, the recap, the outro).
 * Drawn from pictures (public/cast/photo) as HTML, so a render waits for them. His mouth is one of 26 patches chosen
 * by the lip sync's sound and opening; his arms, a white lab-coat sleeve and a macaque's
 * forearm and hand cut from generated photographs of him, rise from behind his coat:
 * both while he asks the viewer to subscribe, one toward what he points at. He has no legs that show: a walk glides
 * the bust. The plush raises its arms with him and presses the subscribe button.
 */
import type {Box} from '../../kit/geometry';
import type {CastDesign, CastState} from '../types';
import {PhotoCast} from './Cast';
import {RIG, mouthOf, reachOf} from './pose';

/** The box both figures' ink reaches (the plush's, when it is not drawn, is a point at its seat). */
const reach = (state: CastState): Box => {
  const {doctor, plush} = reachOf(state);
  const left = Math.min(doctor.cx - doctor.w / 2, plush.cx - plush.w / 2);
  const right = Math.max(doctor.cx + doctor.w / 2, plush.cx + plush.w / 2);
  const top = Math.min(doctor.cy - doctor.h / 2, plush.cy - plush.h / 2);
  const bottom = Math.max(doctor.cy + doctor.h / 2, plush.cy + plush.h / 2);
  return {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top};
};

export const photo: CastDesign = {id: 'photo', rig: RIG, Cast: PhotoCast, reach, reachOf, mouthOf, layer: 'html', tapper: 'plush'};
