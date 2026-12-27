import React from 'react';
import {AbsoluteFill} from 'remotion';
import {ambientAt} from '../../../core/ambient';
import type {PhotoAmbient} from '../../../core/storyboard';
import {theme} from '../../theme';

/**
 * What floats over a photo (src/core/ambient.ts), in the "sketch" design: rain as thin streaks, lights as soft discs
 * (a radial gradient each, never a blur filter), the glow of a screen as one soft pulse of light about the photo's
 * subject, and dust as tiny specks, each in the look's `photo.ambient` colour. One SVG or a dozen gradients: a frame of
 * it costs next to nothing to draw. Where everything is comes from the frame alone.
 */
export const SketchAmbient: React.FC<{kind: PhotoAmbient; frame: number; focus: {x: number; y: number}; width: number; height: number}> = ({kind, frame, focus, width, height}) => {
  if (kind === 'none') return null;
  const look = theme.photo.ambient;
  const at = ambientAt(kind, frame, focus, {width, height});
  const k = look.strength;
  if (kind === 'rain') {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', left: 0, top: 0}} data-ambient="rain">
        {at.streaks.map((s, i) => (
          <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={`rgba(${look.rain}, ${(s.alpha * k).toFixed(3)})`} strokeWidth={s.width} strokeLinecap="round" />
        ))}
      </svg>
    );
  }
  if (kind === 'dust') {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', left: 0, top: 0}} data-ambient="dust">
        {at.dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={`rgba(${look.dust}, ${(d.alpha * k).toFixed(3)})`} />
        ))}
      </svg>
    );
  }
  if (kind === 'lights') {
    return (
      <AbsoluteFill data-ambient="lights">
        {at.dots.map((d, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: d.x - d.r,
              top: d.y - d.r,
              width: 2 * d.r,
              height: 2 * d.r,
              borderRadius: '50%',
              background: `radial-gradient(circle, rgba(${look.light}, ${(d.alpha * k).toFixed(3)}) 0%, rgba(${look.light}, ${(d.alpha * k * 0.55).toFixed(3)}) 55%, rgba(${look.light}, 0) 72%)`,
            }}
          />
        ))}
      </AbsoluteFill>
    );
  }
  // The glow: light thrown from a screen about the subject, pulsing; screen-blended so it lightens what it falls on.
  const strength = (0.34 * at.glow * k).toFixed(3);
  return (
    <AbsoluteFill
      data-ambient="glow"
      style={{
        mixBlendMode: 'screen',
        background: `radial-gradient(ellipse ${Math.round(0.9 * width)}px ${Math.round(0.55 * height)}px at ${at.glowAt.x}px ${at.glowAt.y}px, rgba(${look.glow}, ${strength}) 0%, rgba(${look.glow}, ${(Number(strength) * 0.4).toFixed(3)}) 45%, rgba(${look.glow}, 0) 100%)`,
      }}
    />
  );
};
