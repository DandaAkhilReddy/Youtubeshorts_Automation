import React, {useMemo} from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame} from 'remotion';
import type {RenderProps, SubscribeWindow} from '../core/resolve';
import {sectionTitle, sectionsOf} from '../core/sections';
import {subscribeBox, subscribeWindows} from './chrome/Subscribe';
import {END_CARD_DELAY} from './chrome/EndCard';
import {HOOK_FRAMES} from './chrome/Hook';
import {design} from './design';
import './fonts.gen';
import {SceneVisual} from './scenes/SceneVisual';
import {sceneRuns} from './scenes/runs';
import {CARRY_FRAMES} from './scenes/transition';
import {accentColor, applyTemplate, stageFor, type Rect} from './theme';

/**
 * The whole video: 59 seconds, or as long as its props say (`durationInFrames`, for a format that fits its
 * narration). Rendered muted: the voice-over and music are mixed to a track of exactly its length separately and
 * muxed in afterwards.
 */
export const Short: React.FC<RenderProps> = (props) => {
  // First thing: everything below, and everything the scenes draw, reads the colours and motion of this template,
  // and the tempo it gives a video of this format.
  applyTemplate(props.brand.template, props.format);
  // The design of that template draws the backdrop, the header, the hook, the captions and the end card; the scenes ask it for the rest.
  const {Defs, Backdrop, Header, Hook, Captions, EndCard, Footer} = design();
  const accent = accentColor(props.brand.accent);
  const stage = stageFor(props.brand);
  const lastIndex = props.scenes.length - 1;
  // A scene that draws the same picture as the one before it continues it instead of replacing it, and a picture
  // carried on is one picture: its entries, keys and stored rows are set alike over every scene that draws it.
  const runs = useMemo(() => sceneRuns(props.scenes.map((scene) => scene.visual), stage), [props.scenes, stage]);
  // A video with parts says in its header which of them is being taught: each part with the frames it has.
  const sections = useMemo(() => sectionsOf(props.scenes, props.parts).map((section) => ({title: sectionTitle(section), from: section.from, to: section.to})), [props.scenes, props.parts]);
  // The strip under the stage is shared: the hook has it at the start, the end card from the last word on.
  // A small subscribe animation is in that strip too, so it is kept to the frames the other two leave it.
  const subscribe = useMemo(
    () => subscribeWindows(props.subscribe ?? [], {from: props.hook ? HOOK_FRAMES : 0, to: props.voiceEndFrame + END_CARD_DELAY}),
    [props.subscribe, props.hook, props.voiceEndFrame],
  );
  // It takes the strip for its window.
  const taken: Array<[number, number]> = [
    ...(props.hook ? [[0, HOOK_FRAMES] as [number, number]] : []),
    ...subscribe.filter((window) => window.size === 'small').map((window) => [window.from, window.from + window.durationInFrames] as [number, number]),
    [props.voiceEndFrame + END_CARD_DELAY, Infinity],
  ];

  return (
    <AbsoluteFill>
      <Backdrop accent={accent} />
      {Defs ? (
        <svg width={0} height={0} style={{position: 'absolute'}}>
          <defs>
            <Defs />
          </defs>
        </svg>
      ) : null}
      {props.brand.footer ? <Footer text={props.brand.footer} /> : null}
      <Header
        seriesName={props.brand.seriesName}
        kicker={props.kicker}
        title={props.title}
        episode={props.episode}
        accent={accent}
        watermark={props.brand.watermark}
        language={props.language}
        // The line under the title runs over the whole video: a 59-second Short says no length, and its header knows it.
        totalFrames={props.durationInFrames}
        // Only a video with parts hands any over: the header of a 59-second Short is given what it always was.
        {...(sections.length > 0 ? {sections} : {})}
      />
      {/* The scenes are one layer of their own, so that a scene dissolving into the next blends with that scene and nothing else. */}
      <AbsoluteFill style={{isolation: 'isolate'}}>
        {props.scenes.map((scene, index) => (
          // A scene that is continued stays on while the next one dissolves in over it.
          <Sequence key={scene.id} name={scene.id} from={scene.from} durationInFrames={scene.durationInFrames + (runs[index]!.continues ? CARRY_FRAMES : 0)}>
            <SceneVisual
              visual={scene.visual}
              stage={stage}
              durationInFrames={scene.durationInFrames}
              isFirst={index === 0}
              isLast={index === lastIndex}
              stripBusy={taken.map(([from, to]) => [from - scene.from, to - scene.from] as const)}
              accent={accent}
              {...runs[index]!}
            />
          </Sequence>
        ))}
      </AbsoluteFill>
      {props.hook ? <Hook text={props.hook} accent={accent} stage={stage} /> : null}
      {props.captions.length > 0 ? <Captions pages={props.captions} language={props.language} accent={accent} /> : null}
      {subscribe.map((window, index) => (
        <SubscribeAt key={`subscribe-${index}`} window={window} stage={stage} accent={accent} seed={index + 1} />
      ))}
      <EndCard from={props.voiceEndFrame} line={props.brand.endCard} handle={props.brand.handle} accent={accent} stage={stage} />
    </AbsoluteFill>
  );
};

/** One subscribe animation, drawn by the design in use in its box, from the first frame of its window to the last. */
const SubscribeAt: React.FC<{window: SubscribeWindow; stage: Rect; accent: string; seed: number}> = ({window, stage, accent, seed}) => {
  const frame = useCurrentFrame() - window.from;
  if (frame < 0 || frame >= window.durationInFrames) return null;
  const {Subscribe} = design();
  return <Subscribe box={subscribeBox(window.size, stage)} size={window.size} frame={frame} durationInFrames={window.durationInFrames} accent={accent} seed={seed} />;
};
