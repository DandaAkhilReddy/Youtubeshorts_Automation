import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {photoCover, photoLayersAt, photoMotionAt, photoShots, type PhotoLayer, type ScenePhoto} from '../../core/photo';
import {design} from '../design';
import type {PhotoLayerProps} from '../design/types';
import {theme} from '../theme';

/** The photos on screen at `frame` as the design's `Photo` piece is handed them: each placed where its motion has it now. */
export function photoLayerProps(layers: readonly PhotoLayer[]): PhotoLayerProps[] {
  return layers.map((layer) => ({
    id: layer.key,
    src: layer.photo.src,
    focus: layer.photo.focus,
    placement: photoMotionAt(layer.photo.motion, layer.t, layer.photo.focus),
    opacity: layer.opacity,
    dim: layer.photo.dim ?? theme.photo.dim,
  }));
}

/**
 * The photos behind a video's scenes (src/core/photo.ts), drawn by the design in use over the ground and under the
 * header, the scenes and the cast. Nothing at all for a video none of whose scenes has a photo, or in a design that
 * draws none. `scrim` false leaves the scrim off: a lesson draws its board without the header and footer it is for.
 */
export const ScenePhotos: React.FC<{scenes: ReadonlyArray<{from: number; durationInFrames: number; photo?: ScenePhoto}>; scrim?: boolean}> = ({scenes, scrim = true}) => {
  const frame = useCurrentFrame();
  const shots = useMemo(() => photoShots(scenes), [scenes]);
  const {Photo} = design();
  if (shots.length === 0 || !Photo) return null;
  const layers = photoLayersAt(shots, frame);
  if (layers.length === 0) return null;
  return <Photo layers={photoLayerProps(layers)} scrim={scrim ? photoCover(layers) : 0} />;
};
