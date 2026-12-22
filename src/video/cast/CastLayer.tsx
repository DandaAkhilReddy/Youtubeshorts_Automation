import React from 'react';
import {useCurrentFrame} from 'remotion';
import type {RenderProps} from '../../core/resolve';
import type {Tempo} from '../templates';
import {design} from '../design';
import {planBoard, type BoardPlan} from '../scenes/board';
import {CAST_BAND_FADE, accentColor, theme, type Rect} from '../theme';
import {castAt} from './engine';
import {castDesign} from './index';

/**
 * The board's plans, by the props they are made from: a cache of a pure function. Every tile of a contact sheet draws
 * the same props at another frame, and shares one plan this way; a video's frames share it too.
 */
const PLANS = new WeakMap<RenderProps, Array<{stage: Rect; lane: Rect; band: Rect | null; reach: number | null; tempo: Tempo; plan: BoardPlan}>>();

function planOf(props: RenderProps, stage: Rect, lane: Rect, band: Rect | null, reach: number | null, tempo: Tempo): BoardPlan {
  const known = PLANS.get(props) ?? [];
  const found = known.find((entry) => entry.stage === stage && entry.lane === lane && entry.band === band && entry.reach === reach && entry.tempo === tempo);
  if (found) return found.plan;
  const plan = planBoard(props, {stage, lane, tempo, band, reach});
  PLANS.set(props, [...known, {stage, lane, band, reach, tempo, plan}]);
  return plan;
}

/**
 * The channel's cast, drawn inside a Short's board (`ShortBoard`): over the scenes, under the strip's pieces, in a
 * layer that is exactly its lane and clips to it, so nothing of it can reach the strip or the footer. The engine
 * keeps the figures 4 px inside the lane, so the clip never shows. The SVG's viewBox is the lane, so the design draws
 * in frame coordinates, which is what the state hands it.
 *
 * The template is applied before this is drawn, so the plan plays the scenes at the tempo they are drawn at. `band` is
 * the band of burned-in captions at the bottom of the lane, when the video has them (`CAST_CAPTION_BAND`): the doctor
 * stands behind it and fades out down it, and the plush and the lane's subscribe button stand on it. `reach` is how far
 * right the lane's subscribe button may go (`BoardPlan.reach`): `CAST_SAFE_RIGHT` on a board drawn scaled.
 */
export const CastLayer: React.FC<{props: RenderProps; stage: Rect; lane: Rect; band?: Rect | null; reach?: number | null}> = ({props, stage, lane, band = null, reach = null}) => {
  const frame = useCurrentFrame();
  const cast = castDesign(props.brand.cast!.design);
  const plan = planOf(props, stage, lane, band, reach, theme.tempo);
  const state = castAt(plan, cast.rig, frame);
  const prop = state.prop;
  const {Subscribe} = design();
  // Behind a band of captions the cast fades out down the band (`CAST_BAND_FADE`): the words are written on the bare
  // board, and the bottom edge of the doctor's picture never shows under them. A mask, not a blur.
  const fade = band ? `linear-gradient(to bottom, #000 ${(band.y - lane.y).toFixed(1)}px, transparent ${(band.y - lane.y + CAST_BAND_FADE).toFixed(1)}px)` : null;
  return (
    <div
      style={{
        position: 'absolute',
        left: lane.x,
        top: lane.y,
        width: lane.width,
        height: lane.height,
        overflow: 'hidden',
        ...(fade ? {WebkitMaskImage: fade, maskImage: fade} : {}),
      }}
    >
      {/* The small subscribe, standing in the lane as a button behind the doctor's pressing hand: the template's own piece, without its hand. */}
      {prop && prop.kind === 'subscribe' ? (
        <div style={{position: 'absolute', left: -lane.x, top: -lane.y, width: lane.x + lane.width, height: lane.y + lane.height}}>
          <Subscribe box={prop.box} size="small" frame={prop.frame} durationInFrames={prop.durationInFrames} accent={accentColor(props.brand.accent)} seed={1} hand={false} bell={prop.bell} tap={prop.press} />
        </div>
      ) : null}
      {cast.layer === 'html' ? (
        // A design drawn as HTML (from pictures) draws in frame coordinates too: the frame's origin is put under it.
        <div style={{position: 'absolute', left: -lane.x, top: -lane.y, width: lane.x + lane.width, height: lane.y + lane.height}}>
          <cast.Cast state={state} />
        </div>
      ) : (
        <svg width={lane.width} height={lane.height} viewBox={`${lane.x} ${lane.y} ${lane.width} ${lane.height}`} style={{position: 'absolute', left: 0, top: 0}}>
          <cast.Cast state={state} />
        </svg>
      )}
    </div>
  );
};
