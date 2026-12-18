import React from 'react';
import {AbsoluteFill, Img, staticFile} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import {FOOTER, HEADER, STAGE, hexToRgba, theme} from '../../theme';
import type {PhotoLayerProps, PhotoProps} from '../types';

/**
 * The scrim of a Short's frame, as [y, strength] stops from the top: the look's `photo.top` down past the header, gone
 * a little way into the stage; nothing over the middle of the frame or behind the cast; rising again under the cast to the
 * look's `photo.bottom` from the feet of the cast down, behind the footer and the player's own title at the bottom.
 */
const TOP_STOPS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [HEADER.y + HEADER.height, 0.92],
  [STAGE.y + 40, 0.35],
  [STAGE.y + 140, 0],
];
const BOTTOM_STOPS: ReadonlyArray<readonly [number, number]> = [
  [FOOTER.y - 50, 0],
  [FOOTER.y + 10, 0.55],
  [FOOTER.y + FOOTER.height + 60, 1],
  [HEIGHT, 1],
];

/** A CSS gradient down the frame through these stops, in the look's scrim colour at `strength` times each. */
const gradient = (stops: ReadonlyArray<readonly [number, number]>, strength: number, height: number): string =>
  `linear-gradient(180deg, ${stops.map(([y, share]) => `${hexToRgba(theme.photo.scrim, Number((share * strength).toFixed(4)))} ${((100 * y) / height).toFixed(3)}%`).join(', ')})`;

/** One photo: cropped to cover the frame about its focus, placed as handed, its veil over it. */
const Layer: React.FC<{layer: PhotoLayerProps; width: number; height: number}> = ({layer, width, height}) => {
  const {placement, focus} = layer;
  return (
    <AbsoluteFill style={{opacity: layer.opacity}}>
      <Img
        src={staticFile(layer.src)}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width,
          height,
          objectFit: 'cover',
          // The focus of the photo lies where the same share of the frame does: it is always in the crop.
          objectPosition: `${(focus.x * 100).toFixed(2)}% ${(focus.y * 100).toFixed(2)}%`,
          transformOrigin: `${placement.origin.x.toFixed(2)}px ${placement.origin.y.toFixed(2)}px`,
          transform: `translate(${placement.dx.toFixed(3)}px, ${placement.dy.toFixed(3)}px) scale(${placement.scale.toFixed(5)})`,
        }}
      />
      {layer.dim > 0 ? <AbsoluteFill style={{backgroundColor: hexToRgba(theme.photo.veil, layer.dim)}} /> : null}
    </AbsoluteFill>
  );
};

/**
 * The photos behind the scenes, in the "sketch" design: the board is wiped away for a photograph of the real thing
 * the scene is about, which drifts slowly while it is on, and the board's own white comes back behind the header and
 * the footer (the scrim), so that the marker written there reads as it does on the board. A gradient and an image a
 * layer: it costs a decode, not a filter.
 */
export const SketchPhoto: React.FC<PhotoProps> = ({layers, scrim, frame}) => {
  const width = frame?.width ?? WIDTH;
  const height = frame?.height ?? HEIGHT;
  if (layers.length === 0) return null;
  return (
    <AbsoluteFill>
      {layers.map((layer) => (
        <Layer key={layer.id} layer={layer} width={width} height={height} />
      ))}
      {scrim > 0.001 && height > width ? (
        <>
          <AbsoluteFill style={{backgroundImage: gradient(TOP_STOPS.map(([y, share]) => [y, share * theme.photo.top] as const), scrim, height)}} />
          <AbsoluteFill style={{backgroundImage: gradient(BOTTOM_STOPS.map(([y, share]) => [y, share * theme.photo.bottom] as const), scrim, height)}} />
        </>
      ) : null}
    </AbsoluteFill>
  );
};
