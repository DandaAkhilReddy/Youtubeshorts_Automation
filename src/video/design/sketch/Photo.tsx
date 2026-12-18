import React from 'react';
import {AbsoluteFill, Freeze, Img, OffthreadVideo, staticFile} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import {placementMatrix, type PhotoPlacement} from '../../../core/photo';
import {FOOTER, HEADER, STAGE, hexToRgba, theme} from '../../theme';
import type {PhotoLayerProps, PhotoProps} from '../types';
import {SketchAmbient} from './Ambient';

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

const css = (m: readonly number[]): string => `matrix(${m.map((v) => Number(v.toFixed(5))).join(',')})`;

/** A frame-sized picture or clip, cropped to cover the frame about the focus and placed with this matrix. */
const placed = (width: number, height: number, focus: {x: number; y: number}, placement: PhotoPlacement): React.CSSProperties => ({
  position: 'absolute',
  left: 0,
  top: 0,
  width,
  height,
  objectFit: 'cover',
  // The focus of the photo lies where the same share of the frame does: it is always in the crop.
  objectPosition: `${(focus.x * 100).toFixed(2)}% ${(focus.y * 100).toFixed(2)}%`,
  transformOrigin: '0 0',
  transform: css(placementMatrix(placement, {width, height})),
});

/**
 * One photo: the picture (or the frame of its clip, frame-locked to its shot), what floats over it, the cut-out of its
 * subject placed further along the same move, and its veil over all of them.
 */
const Layer: React.FC<{layer: PhotoLayerProps; width: number; height: number}> = ({layer, width, height}) => {
  const {placement, focus} = layer;
  const style = placed(width, height, focus, placement);
  return (
    <AbsoluteFill style={{opacity: layer.opacity}}>
      {layer.clipFrame !== undefined ? (
        // The clip shows the frame its shot has reached, whatever the player would: its last held, or looped.
        <Freeze frame={layer.clipFrame}>
          <OffthreadVideo src={staticFile(layer.src)} muted style={style} />
        </Freeze>
      ) : (
        <Img src={staticFile(layer.src)} style={style} />
      )}
      <SketchAmbient kind={layer.ambient.kind} frame={layer.ambient.frame} focus={focus} width={width} height={height} />
      {layer.fg ? <Img src={staticFile(layer.fg.src)} style={placed(width, height, focus, layer.fg.placement)} /> : null}
      {layer.dim > 0 ? <AbsoluteFill style={{backgroundColor: hexToRgba(theme.photo.veil, layer.dim)}} /> : null}
    </AbsoluteFill>
  );
};

/**
 * The photos behind the scenes, in the "sketch" design: the board is wiped away for a photograph of the real thing
 * the scene is about, which drifts slowly while it is on, and the board's own white comes back behind the header and
 * the footer (the scrim), so that the marker written there reads as it does on the board. A gradient and an image (or a
 * frame of a clip) a layer, a cut-out over it and a few particles: it costs a decode, not a filter.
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
