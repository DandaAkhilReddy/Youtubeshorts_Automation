import React, {useMemo} from 'react';
import {Sequence, useCurrentFrame} from 'remotion';
import type {ResolvedVisual} from '../../core/resolve';
import type {StripWindow} from '../kit/Callout';
import type {Rect} from '../theme';
import {CARRY_PRE_ROLL, preRoll} from './carry';
import {DiagramScene} from './diagram/DiagramScene';
import {LogScene} from './log/LogScene';
import {RingScene} from './ring/RingScene';
import {SequenceScene} from './sequence/SequenceScene';
import {sceneFade} from './transition';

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
  /** The scene before this one drew the same picture: this one takes over from it without a cut (see carry.ts). */
  carried?: boolean;
  /**
   * The scene after this one draws the same picture. This one then dissolves into it over the
   * `CARRY_FRAMES` frames after its end, and has to be kept mounted that long.
   */
  continues?: boolean;
};

/** Picks the component for a visual and applies the transition into and out of the scene. */
export const SceneVisual: React.FC<SceneVisualProps> = ({visual, stage, durationInFrames, isFirst, isLast, stripBusy, carried = false, continues = false}) => {
  const frame = useCurrentFrame();
  const fade = sceneFade(frame, durationInFrames, {isFirst, isLast, carried, continues});
  const entranceLead = isFirst ? 9 : 0;

  // A carried scene is run from before its first frame: its boxes are already standing when it takes over.
  const early = carried ? CARRY_PRE_ROLL : 0;
  const shown = useMemo(() => (early > 0 ? preRoll(visual, early) : visual), [visual, early]);
  const busy = useMemo(() => (early > 0 ? stripBusy?.map(([from, to]) => [from + early, to + early] as const) : stripBusy), [stripBusy, early]);

  // The last scene never leaves, so its messages have no deadline to meet.
  const sceneFrames = isLast ? undefined : durationInFrames + early;

  let content: React.ReactNode;
  switch (shown.type) {
    case 'diagram':
      content = <DiagramScene visual={shown} stage={stage} entranceLead={entranceLead} sceneFrames={sceneFrames} stripBusy={busy} />;
      break;
    case 'sequence':
      content = <SequenceScene visual={shown} stage={stage} entranceLead={entranceLead} sceneFrames={sceneFrames} />;
      break;
    case 'ring':
      content = <RingScene visual={shown} stage={stage} entranceLead={entranceLead} stripBusy={busy} />;
      break;
    case 'log':
      content = <LogScene visual={shown} stage={stage} entranceLead={entranceLead} stripBusy={busy} />;
      break;
  }
  if (early > 0) {
    content = (
      <Sequence from={-early} layout="none">
        {content}
      </Sequence>
    );
  }

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: fade.opacity,
        transform: `translateY(${fade.slide.toFixed(2)}px)`,
        // Blends with the scene underneath only: the scenes share one isolated layer (see Short).
        mixBlendMode: fade.additive ? 'plus-lighter' : undefined,
      }}
    >
      {content}
    </div>
  );
};
