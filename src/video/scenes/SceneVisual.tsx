import React, {useMemo} from 'react';
import {Sequence, useCurrentFrame} from 'remotion';
import {DEFAULT_BRAND} from '../../core/brand';
import type {AnyResolvedVisual} from '../../core/resolve';
import type {StripWindow} from '../kit/Callout';
import {accentColor, theme, type Rect} from '../theme';
import type {SceneActing} from './acting';
import type {Alike} from './alike';
import {CardsScene} from './cards/CardsScene';
import {CodeScene} from './code/CodeScene';
import {cameraBounds, hasCamera, type CameraBounds} from './diagram/camera';
import {DiagramScene} from './diagram/DiagramScene';
import {LogScene} from './log/LogScene';
import type {Handover} from './handover';
import {playScene} from './play';
import {RingScene} from './ring/RingScene';
import {SequenceScene} from './sequence/SequenceScene';
import {easeInOut, ramp} from '../kit/anim';
import {DISSOLVE_FRAMES, coveredFade, sceneFade} from './transition';

export type SceneVisualProps = {
  visual: AnyResolvedVisual;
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
  /** Style 2: this scene cross-dissolves over the one before it, which draws another picture (transition.ts). */
  dissolveIn?: boolean;
  /**
   * Style 2: the scene after this one dissolves over it. This one is then kept mounted the `DISSOLVE_FRAMES`
   * frames after its end.
   */
  dissolveOut?: boolean;
  /** Style 2: frames this scene waits before it comes in, and stays past its end before it leaves (`SceneRun`). */
  wait?: number;
  holds?: number;
  /** Style 2: the boxes this scene takes over from the one before it and hands on to the next (handover.ts). */
  handover?: Handover;
  /**
   * The entries of a log, the keys of a ring or the rows the boxes of a diagram store that are set alike with this
   * scene's own: those of every scene that draws its picture (see alike.ts). The scene's own when left out.
   */
  alike?: Alike;
  /**
   * The colour the video leads with (`accentColor` of its brand): the cards of an agenda or a recap and the tab of
   * a panel of code are drawn in it. The default brand's when left out.
   */
  accent?: string;
  /**
   * The frame of this scene from which a card over the stage covers its picture (the closing subscribe animation
   * of a 3-minute Short): the picture leaves as a picture leaves at a change of scene, and stays away.
   */
  coveredFrom?: number;
  /**
   * For the camera of a diagram (style 2, diagram/camera.ts): the highest it may show the picture, under a case note
   * at the top of the stage (`ShortSchedule.ceilings`), and the corner it keeps out of while the header is up, until
   * the scene's frame it says.
   */
  ceiling?: number;
  column?: CameraBounds['column'];
  /** The scene opens a new part of the video, or its recap (`SceneRole.newPart`). */
  newPart?: boolean;
  /**
   * The video's clock as the scene's visual counts it, and the messages of the scenes next to it in its picture
   * (scenes/acting.ts): what its boxes do of themselves and in answer to messages carries across its edges. A scene
   * drawn on its own is its own clock.
   */
  acting?: SceneActing;
};

/** Picks the component for a visual and applies the transition into and out of the scene. */
export const SceneVisual: React.FC<SceneVisualProps> = ({visual, stage, durationInFrames, isFirst, isLast, stripBusy, carried = false, continues = false, dissolveIn = false, dissolveOut = false, wait = 0, holds = 0, handover, alike, accent, coveredFrom, ceiling, column, newPart = false, acting}) => {
  const frame = useCurrentFrame();
  // How long a change of picture takes is part of the look's tempo, read while drawing like the rest of the look.
  const fade = sceneFade(frame, durationInFrames, {isFirst, isLast, carried, continues, newPart, dissolveIn, dissolveOut, wait, holds}, theme.tempo.change, theme.tempo.board);
  const lead = accent ?? accentColor(DEFAULT_BRAND.accent);
  const {visual: shown, early, entranceLead, sceneFrames} = useMemo(() => playScene(visual, durationInFrames, {isFirst, isLast, carried, dissolveIn}), [visual, durationInFrames, isFirst, isLast, carried, dissolveIn]);
  // The strip's windows are in the scene's frames; what is drawn counts in the frames of the visual it draws.
  const busy = useMemo(() => (early > 0 ? stripBusy?.map(([from, to]) => [from + early, to + early] as const) : stripBusy), [stripBusy, early]);

  // The camera's bounds are in the frames of what is drawn too. Only a diagram with a camera step is handed any.
  const camera =
    shown.type === 'diagram' && hasCamera(shown)
      ? {...cameraBounds(durationInFrames, early, ceiling, dissolveOut), ...(column ? {column: {...column, until: column.until + early}} : {})}
      : undefined;

  // Boxes handed from one picture to the next (style 2) glide over while the two dissolve, drawn once, solid, by the
  // scene that takes them; the one that hands them over stops drawing them as its end is reached.
  const gliding = dissolveIn && frame >= wait && frame < wait + DISSOLVE_FRAMES ? handover?.in : undefined;
  const handedOn = dissolveOut && frame >= durationInFrames + holds ? handover?.out : undefined;
  let content: React.ReactNode;
  let carriedAcross: React.ReactNode = null;
  switch (shown.type) {
    case 'diagram': {
      const scene = <DiagramScene visual={shown} stage={stage} entranceLead={entranceLead} sceneFrames={sceneFrames} stripBusy={busy} alike={alike?.rows} {...(camera ? {camera} : {})} {...(acting ? {origin: acting.origin, around: acting.around} : {})} />;
      content = gliding || handedOn ? React.cloneElement(scene, {skip: gliding ? Object.keys(gliding) : handedOn}) : scene;
      if (gliding) carriedAcross = React.cloneElement(scene, {glide: {from: gliding, t: easeInOut(ramp(frame, wait, DISSOLVE_FRAMES))}});
      break;
    }
    case 'sequence':
      content = <SequenceScene visual={shown} stage={stage} entranceLead={entranceLead} sceneFrames={sceneFrames} {...(acting ? {origin: acting.origin} : {})} />;
      break;
    case 'ring':
      content = <RingScene visual={shown} stage={stage} entranceLead={entranceLead} stripBusy={busy} alike={alike?.texts} {...(acting ? {origin: acting.origin} : {})} />;
      break;
    case 'log':
      content = <LogScene visual={shown} stage={stage} entranceLead={entranceLead} stripBusy={busy} alike={alike?.texts} {...(acting ? {origin: acting.origin} : {})} />;
      break;
    case 'agenda':
    case 'recap':
      content = <CardsScene visual={shown} stage={stage} entranceLead={entranceLead} accent={lead} />;
      break;
    case 'code':
      content = <CodeScene visual={shown} stage={stage} entranceLead={entranceLead} stripBusy={busy} accent={lead} />;
      break;
  }
  const startedEarly = (picture: React.ReactNode): React.ReactNode =>
    early > 0 ? (
      <Sequence from={-early} layout="none">
        {picture}
      </Sequence>
    ) : (
      picture
    );
  const covered = coveredFrom === undefined ? 1 : coveredFade(frame, coveredFrom, theme.tempo.change);
  const picture = (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: fade.opacity * covered,
        transform: `translateY(${fade.slide.toFixed(2)}px)`,
        // Blends with the scene underneath only: the scenes share one isolated layer (see Short).
        mixBlendMode: fade.additive ? 'plus-lighter' : undefined,
      }}
    >
      {startedEarly(content)}
    </div>
  );
  if (!carriedAcross) return picture;
  return (
    <>
      {picture}
      <div style={{position: 'absolute', inset: 0, opacity: covered}}>{startedEarly(carriedAcross)}</div>
    </>
  );
};
