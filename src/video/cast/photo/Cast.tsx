/**
 * The photo design drawn: the doctor's bust and, at its moments, the plush, as pictures (public/cast/photo) placed
 * with the matrices of pose.ts. HTML, in frame coordinates (the cast layer puts the frame's origin under it): Remotion's
 * `<Img>` holds a render until its picture has loaded, so no frame is drawn without him.
 *
 * All five frames of the doctor are in the page at once, and only the one the face asks for shows: they share their
 * outline pixel for pixel, so the switch is the mouth or the eyes alone, and every picture has loaded by the first
 * frame. Nothing is mirrored, filtered or blurred.
 */
import React from 'react';
import {Img, staticFile} from 'remotion';
import type {CastState} from '../types';
import {DOCTOR_FRAMES, PICTURE, placeDoctor, placePlush, type Affine} from './pose';

const css = (m: Affine): string => `matrix(${m.map((v) => Number(v.toFixed(5))).join(',')})`;
const at = (m: Affine, opacity: number): React.CSSProperties => ({position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', transform: css(m), opacity});

export const PhotoCast: React.FC<{state: CastState}> = ({state}) => {
  const doctor = placeDoctor(state);
  const plush = placePlush(state, doctor);
  const P = PICTURE.doctor;
  return (
    <>
      {DOCTOR_FRAMES.map((name) => (
        <Img key={name} src={staticFile(`cast/photo/doctor-${name}.webp`)} width={P.w} height={P.h} style={{...at(doctor.m, name === doctor.frame ? 1 : 0), width: P.w, height: P.h}} />
      ))}
      {plush ? <Img src={staticFile('cast/photo/plush.webp')} width={PICTURE.plush.w} height={PICTURE.plush.h} style={{...at(plush.m, plush.opacity), width: PICTURE.plush.w, height: PICTURE.plush.h}} /> : null}
    </>
  );
};
