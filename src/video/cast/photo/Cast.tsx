/**
 * The photo design drawn: the doctor's bust with its mouth and blink patches and his arms, and at its moments the
 * plush with its arms, as pictures (public/cast/photo) placed with the matrices of pose.ts. HTML, in frame coordinates
 * (the cast layer puts the frame's origin under it): Remotion's `<Img>` holds a render until its picture has loaded,
 * so no frame is drawn without him.
 *
 * Every mouth patch is in the page at once and only the one the face asks for shows (none, for his own closed mouth),
 * so every picture has loaded by the first frame. His arms are drawn behind the bust, so a raised arm comes out from
 * behind the coat's shoulder (pose.ts keeps everything of it outside the coat above his armpits), and never below the floor he stands on; the forearm is the open hand or the pointing one. Each arm is one layer, faded as one over the few
 * frames it comes out from behind his shoulder or goes back (ARM_FADE). Under everything, his contact shadow, in the
 * look's `cast.contact` (a radial gradient, never a blur filter). The bust is its body (doctor-body.webp) with each
 * shoulder's pieces over it, placed as pose.ts moves them; the mouth and the blink lie over neither shoulder. Nothing
 * is mirrored, filtered or blurred.
 */
import React from 'react';
import {Img, staticFile} from 'remotion';
import {theme} from '../../theme';
import type {CastState} from '../types';
import {ARM, ARM_CUT_ROW, ARM_SLEEVE_FADE, BLINK_PATCH, apply, MOUTH_NAMES, MOUTH_PATCH, PICTURE, placeDoctor, placePlush, SHOULDER_PICTURES, type Affine} from './pose';

/**
 * The forearm's sleeve is cut straight across at the elbow: it fades in over its first rows (past its joint), so it
 * runs on into the upper sleeve drawn under it rather than ending in a hard edge. A gradient mask, never a blur.
 */
const SLEEVE_END: React.CSSProperties = {maskImage: `linear-gradient(to bottom, transparent ${ARM_SLEEVE_FADE[0]}px, black ${ARM_SLEEVE_FADE[1]}px)`, WebkitMaskImage: `linear-gradient(to bottom, transparent ${ARM_SLEEVE_FADE[0]}px, black ${ARM_SLEEVE_FADE[1]}px)`};
const css = (m: Affine): string => `matrix(${m.map((v) => Number(v.toFixed(5))).join(',')})`;
const at = (m: Affine, opacity: number): React.CSSProperties => ({position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', transform: css(m), opacity});
/** m, then moved by (x, y) in its own pixels: a patch's place on its picture. */
const offset = (m: Affine, x: number, y: number): Affine => [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/**
 * Where his contact shadow lies, in frame px: an ellipse centred under the middle of the bust on its floor row, a little
 * wider than his coat there and a ninth as tall. It moves with him as he sways and leans, never with his arms.
 */
export function contactShadow(m: Affine): {x: number; y: number; w: number; h: number} {
  const P = PICTURE.doctor;
  const left = apply(m, {x: 0.08 * P.w, y: P.floorRow});
  const right = apply(m, {x: 0.92 * P.w, y: P.floorRow});
  const w = 1.1 * Math.hypot(right.x - left.x, right.y - left.y);
  return {x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 - 0.02 * w, w, h: w / 9};
}

export const PhotoCast: React.FC<{state: CastState}> = ({state}) => {
  const doctor = placeDoctor(state);
  const plush = placePlush(state, doctor);
  const P = PICTURE.doctor;
  const Q = PICTURE.plush;
  const mouthAt = offset(doctor.m, MOUTH_PATCH.x, MOUTH_PATCH.y);
  const blinkAt = offset(doctor.m, BLINK_PATCH.x, BLINK_PATCH.y);
  // The bust's fade row, placed, well past both sides of the lane: the arms show above it only.
  const a = apply(doctor.m, {x: -4000, y: ARM_CUT_ROW});
  const b = apply(doctor.m, {x: 4600, y: ARM_CUT_ROW});
  const n = (v: number): string => `${Number(v.toFixed(2))}px`;
  const cut = `polygon(${n(a.x)} -2000px, ${n(b.x)} -2000px, ${n(b.x)} ${n(b.y)}, ${n(a.x)} ${n(a.y)})`;
  const shadow = contactShadow(doctor.m);
  return (
    <>
      {/* His contact shadow: a soft dark pool where his coat fades into what he stands on, so he stands in a photo, not on it. */}
      <div
        data-contact-shadow="true"
        style={{
          position: 'absolute',
          left: n(shadow.x - shadow.w / 2),
          top: n(shadow.y - shadow.h / 2),
          width: n(shadow.w),
          height: n(shadow.h),
          background: `radial-gradient(ellipse closest-side, rgba(${theme.cast.contact.rgb}, ${theme.cast.contact.strength}) 0%, rgba(${theme.cast.contact.rgb}, ${(theme.cast.contact.strength * 0.45).toFixed(3)}) 55%, rgba(${theme.cast.contact.rgb}, 0) 100%)`,
        }}
      />
      {/* His arms, behind the bust, cut off at the floor and along the row where the bust's bottom edge fades. */}
      <div style={{position: 'absolute', left: 0, top: 0, width: state.lane.x + state.lane.width, height: Math.round(state.floor - 2), overflow: 'hidden', clipPath: cut}}>
        {(['L', 'R'] as const).map((side) => {
          const arm = doctor.arms[side];
          // The arm's pictures in one layer, faded as one (where they overlap, the sleeve never shows through the cuff); the
          // upper sleeve only where pose.ts shows it.
          return arm ? (
            <div key={side} style={{position: 'absolute', left: 0, top: 0, opacity: arm.opacity}}>
              <Img src={staticFile(`cast/photo/arm-upper-${side}.webp`)} width={ARM.upper.w} height={ARM.upper.h} style={{...at(arm.upper, arm.sleeve ? 1 : 0), width: ARM.upper.w, height: ARM.upper.h}} />
              {/* Both forearms are in the page, so either has loaded when it shows; only the one the arm asks for does. */}
              {(['fore', 'point'] as const).map((hand) => (
                <Img key={hand} src={staticFile(`cast/photo/arm-${hand}-${side}.webp`)} width={ARM[hand].w} height={ARM[hand].h} style={{...at(arm.fore, hand === arm.hand ? 1 : 0), width: ARM[hand].w, height: ARM[hand].h, ...SLEEVE_END}} />
              ))}
            </div>
          ) : null;
        })}
      </div>
      {/* The bust: the body, then each shoulder's pieces over it, moved with his arms (pose.ts SHOULDER_MOVES). */}
      <Img src={staticFile('cast/photo/doctor-body.webp')} width={P.w} height={P.h} style={{...at(doctor.m, 1), width: P.w, height: P.h}} />
      {(['L', 'R'] as const).map((side) =>
        SHOULDER_PICTURES[side].pieces.map((piece, i) => (
          <Img key={`${side}${i}`} src={staticFile(`cast/photo/shoulder-${side}-${i + 1}.webp`)} width={piece.w} height={piece.h} style={{...at(offset(doctor.shoulders[side].pieces[i]!, piece.x, piece.y), 1), width: piece.w, height: piece.h}} />
        )),
      )}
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
