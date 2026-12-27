/**
 * Motion blur made the honest way: the picture is drawn at several moments inside one frame's exposure and the
 * drawings are averaged (the k-th at opacity 1/(k+1)), so a fast move smears along its own path and a still part
 * stays sharp. `soften` melts the steps between the drawings with a small blur along the move (px across, px down).
 * Used for the few frames of the dive and of the tracked moves along a cable; never a blur over a whole shot.
 */
import type {ReactNode} from 'react';
import {FULL} from './Stage';

export const Smear = ({
  t,
  samples = 6,
  shutter = 0.7,
  soften,
  children,
}: {
  t: number;
  samples?: number;
  /** Share of the frame's 1/30 s the shutter is open. */ shutter?: number;
  soften?: [number, number];
  children: (t: number) => ReactNode;
}) => {
  if (samples <= 1) return <>{children(t)}</>;
  const layers = Array.from({length: samples}, (_, k) => {
    const ts = t + ((k + 0.5) / samples - 0.5) * (shutter / 30);
    return (
      <div key={k} style={{...FULL, overflow: 'hidden', opacity: 1 / (k + 1)}}>
        {children(ts)}
      </div>
    );
  });
  if (!soften || (soften[0] < 0.3 && soften[1] < 0.3)) return <>{layers}</>;
  return (
    <>
      <svg width={0} height={0} style={{position: 'absolute'}}>
        <filter id="smear-soften" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation={`${soften[0]} ${soften[1]}`} edgeMode="duplicate" />
        </filter>
      </svg>
      <div style={{...FULL, filter: 'url(#smear-soften)'}}>{layers}</div>
    </>
  );
};

/** A full-frame wash (screen blended): the light of a jump. */
export const Flash = ({alpha, color = '#F4F6FF'}: {alpha: number; color?: string}) =>
  alpha <= 0.002 ? null : (
    <div style={{...FULL, background: color, opacity: Math.min(1, alpha), mixBlendMode: 'screen'}} />
  );
