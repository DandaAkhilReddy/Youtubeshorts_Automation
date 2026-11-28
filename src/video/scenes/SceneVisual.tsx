import React from 'react';
import {useCurrentFrame} from 'remotion';
import type {ResolvedVisual} from '../../core/resolve';
import {easeOut, ramp} from '../kit/anim';
import type {StripWindow} from '../kit/Callout';
import type {Rect} from '../theme';
import {DiagramScene} from './diagram/DiagramScene';
import {LogScene} from './log/LogScene';
import {RingScene} from './ring/RingScene';
import {SequenceScene} from './sequence/SequenceScene';
import {ENTER_FRAMES, EXIT_FRAMES} from './transition';

export type SceneVisualProps = {
  visual: ResolvedVisual;
  /** Area of the frame the scene may draw in, in pixels. */
  stage: Rect;
  durationInFrames: number;
  /** The first scene skips its fade-in so frame 0 is never blank. */
  isFirst: boolean;
  /** The last scene skips its fade-out and holds until the video ends. */
  isLast: boolean;
  /** When, in this scene's frames, the strip under the stage is taken by the hook or the end card. */
  stripBusy?: readonly StripWindow[];
};

/** Picks the component for a visual and applies the shared enter / exit transition. */
export const SceneVisual: React.FC<SceneVisualProps> = ({visual, stage, durationInFrames, isFirst, isLast, stripBusy}) => {
  const frame = useCurrentFrame();
  const enter = isFirst ? 1 : easeOut(ramp(frame, 0, ENTER_FRAMES));
  const exit = isLast ? 0 : easeOut(ramp(frame, durationInFrames - EXIT_FRAMES, EXIT_FRAMES));
  const entranceLead = isFirst ? 9 : 0;

  // The last scene never leaves, so its messages have no deadline to meet.
  const sceneFrames = isLast ? undefined : durationInFrames;

  let content: React.ReactNode;
  switch (visual.type) {
    case 'diagram':
      content = <DiagramScene visual={visual} stage={stage} entranceLead={entranceLead} sceneFrames={sceneFrames} stripBusy={stripBusy} />;
      break;
    case 'sequence':
      content = <SequenceScene visual={visual} stage={stage} entranceLead={entranceLead} sceneFrames={sceneFrames} />;
      break;
    case 'ring':
      content = <RingScene visual={visual} stage={stage} entranceLead={entranceLead} stripBusy={stripBusy} />;
      break;
    case 'log':
      content = <LogScene visual={visual} stage={stage} entranceLead={entranceLead} stripBusy={stripBusy} />;
      break;
  }

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: enter * (1 - exit),
        transform: `translateY(${((1 - enter) * 26 - exit * 18).toFixed(2)}px)`,
      }}
    >
      {content}
    </div>
  );
};
