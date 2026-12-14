import React from 'react';
import {useCurrentFrame} from 'remotion';
import type {RenderProps} from '../../core/resolve';
import type {Tempo} from '../templates';
import {planBoard, type BoardPlan} from '../scenes/board';
import {theme, type Rect} from '../theme';
import {castAt} from './engine';
import {castDesign} from './index';

/**
 * The board's plans, by the props they are made from: a cache of a pure function. Every tile of a contact sheet draws
 * the same props at another frame, and shares one plan this way; a video's frames share it too.
 */
const PLANS = new WeakMap<RenderProps, Array<{stage: Rect; lane: Rect; tempo: Tempo; plan: BoardPlan}>>();

function planOf(props: RenderProps, stage: Rect, lane: Rect, tempo: Tempo): BoardPlan {
  const known = PLANS.get(props) ?? [];
  const found = known.find((entry) => entry.stage === stage && entry.lane === lane && entry.tempo === tempo);
  if (found) return found.plan;
  const plan = planBoard(props, {stage, lane, tempo});
  PLANS.set(props, [...known, {stage, lane, tempo, plan}]);
  return plan;
}

/**
 * The channel's cast, drawn inside a Short's board (`ShortBoard`): over the scenes, under the strip's pieces, in a
 * layer that is exactly its lane and clips to it, so nothing of it can reach the strip or the footer. The engine
 * keeps the figures 4 px inside the lane, so the clip never shows. The SVG's viewBox is the lane, so the design draws
 * in frame coordinates, which is what the state hands it.
 *
 * The template is applied before this is drawn, so the plan plays the scenes at the tempo they are drawn at.
 */
export const CastLayer: React.FC<{props: RenderProps; stage: Rect; lane: Rect}> = ({props, stage, lane}) => {
  const frame = useCurrentFrame();
  const design = castDesign(props.brand.cast!.design);
  const plan = planOf(props, stage, lane, theme.tempo);
  const state = castAt(plan, design.rig, frame);
  return (
    <div style={{position: 'absolute', left: lane.x, top: lane.y, width: lane.width, height: lane.height, overflow: 'hidden'}}>
      <svg width={lane.width} height={lane.height} viewBox={`${lane.x} ${lane.y} ${lane.width} ${lane.height}`} style={{position: 'absolute', left: 0, top: 0}}>
        <design.Cast state={state} />
      </svg>
    </div>
  );
};
