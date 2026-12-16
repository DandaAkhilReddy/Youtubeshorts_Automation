/**
 * The photo design drawn: the doctor's bust with its mouth and blink patches and his arms, and at its moments the
 * plush with its arms, as pictures (public/cast/photo) placed with the matrices of pose.ts. HTML, in frame coordinates
 * (the cast layer puts the frame's origin under it): Remotion's `<Img>` holds a render until its picture has loaded,
 * so no frame is drawn without him.
 *
 * Every mouth patch is in the page at once and only the one the face asks for shows (none, for his own closed mouth),
 * so every picture has loaded by the first frame. His arms are drawn behind the bust, so a raised arm comes out from
 * behind the coat's shoulder, and never below the floor he stands on. Nothing is mirrored, filtered or blurred.
 */
import React from 'react';
import {Img, staticFile} from 'remotion';
import type {CastState} from '../types';
import {ARM, BLINK_PATCH, MOUTH_NAMES, MOUTH_PATCH, PICTURE, placeDoctor, placePlush, type Affine} from './pose';

const css = (m: Affine): string => `matrix(${m.map((v) => Number(v.toFixed(5))).join(',')})`;
const at = (m: Affine, opacity: number): React.CSSProperties => ({position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', transform: css(m), opacity});
/** m, then moved by (x, y) in its own pixels: a patch's place on its picture. */
const offset = (m: Affine, x: number, y: number): Affine => [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export const PhotoCast: React.FC<{state: CastState}> = ({state}) => {
  const doctor = placeDoctor(state);
  const plush = placePlush(state, doctor);
  const P = PICTURE.doctor;
  const Q = PICTURE.plush;
  const mouthAt = offset(doctor.m, MOUTH_PATCH.x, MOUTH_PATCH.y);
  const blinkAt = offset(doctor.m, BLINK_PATCH.x, BLINK_PATCH.y);
  return (
    <>
      {/* His arms, behind the bust, cut off at the floor. */}
      <div style={{position: 'absolute', left: 0, top: 0, width: state.lane.x + state.lane.width, height: Math.round(state.floor - 2), overflow: 'hidden'}}>
        {(['L', 'R'] as const).map((side) => {
          const arm = doctor.arms[side];
          return arm ? (
            <React.Fragment key={side}>
              <Img src={staticFile(`cast/photo/arm-upper-${side}.webp`)} width={ARM.w} height={ARM.upper.h} style={{...at(arm.upper, arm.opacity), width: ARM.w, height: ARM.upper.h}} />
              <Img src={staticFile(`cast/photo/arm-fore-${side}.webp`)} width={ARM.w} height={ARM.fore.h} style={{...at(arm.fore, arm.opacity), width: ARM.w, height: ARM.fore.h}} />
            </React.Fragment>
          ) : null;
        })}
      </div>
      <Img src={staticFile('cast/photo/doctor.webp')} width={P.w} height={P.h} style={{...at(doctor.m, 1), width: P.w, height: P.h}} />
      {MOUTH_NAMES.map((name) => (
        <Img key={name} src={staticFile(`cast/photo/mouth-${name}.webp`)} width={MOUTH_PATCH.w} height={MOUTH_PATCH.h} style={{...at(mouthAt, name === doctor.mouth ? 1 : 0), width: MOUTH_PATCH.w, height: MOUTH_PATCH.h}} />
      ))}
      <Img src={staticFile('cast/photo/eyes-blink.webp')} width={BLINK_PATCH.w} height={BLINK_PATCH.h} style={{...at(blinkAt, doctor.blink ? 1 : 0), width: BLINK_PATCH.w, height: BLINK_PATCH.h}} />
      {plush ? (
        <>
          <Img src={staticFile('cast/photo/plush-body.webp')} width={Q.w} height={Q.h} style={{...at(plush.m, plush.opacity), width: Q.w, height: Q.h}} />
          {(['L', 'R'] as const).map((side) => (
            <Img key={side} src={staticFile(`cast/photo/plush-arm-${side}.webp`)} width={Q.w} height={Q.h} style={{...at(plush.arms[side].m, plush.opacity), width: Q.w, height: Q.h}} />
          ))}
        </>
      ) : null}
    </>
  );
};
