import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import type {RenderProps} from '../../core/resolve';
import {planBoard} from '../scenes/board';
import {theme, type Rect} from '../theme';
import {castAt} from './engine';
import {castDesign} from './index';

/**
 * The channel's cast, drawn inside a Short's board (`ShortBoard`): over the scenes, under the strip's pieces, in a
 * layer that is exactly its lane and clips to it, so nothing of it can reach the strip or the footer. The engine
 * keeps the figures 4 px inside the lane, so the clip never shows. The SVG's viewBox is the lane, so the design draws
 * in frame coordinates, which is what the state hands it.
 *
 * The board's plan is built once from the props, like the scenes' runs: a cache of a pure function, the same on every
 * frame. The template is applied before this is drawn, so the plan plays the scenes at the tempo they are drawn at.
 */
export const CastLayer: React.FC<{props: RenderProps; stage: Rect; lane: Rect}> = ({props, stage, lane}) => {
  const frame = useCurrentFrame();
  const design = castDesign(props.brand.cast!.design);
  const tempo = theme.tempo;
  const plan = useMemo(() => planBoard(props, {stage, lane, tempo}), [props, stage, lane, tempo]);
  const state = castAt(plan, design.rig, frame);
  return (
    <div style={{position: 'absolute', left: lane.x, top: lane.y, width: lane.width, height: lane.height, overflow: 'hidden'}}>
      <svg width={lane.width} height={lane.height} viewBox={`${lane.x} ${lane.y} ${lane.width} ${lane.height}`} style={{position: 'absolute', left: 0, top: 0}}>
        <design.Cast state={state} />
      </svg>
    </div>
  );
};
