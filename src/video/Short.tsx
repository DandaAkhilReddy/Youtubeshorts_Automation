import React, {useMemo} from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame} from 'remotion';
import {formatFor} from '../core/format';
import type {RenderProps, SubscribeWindow} from '../core/resolve';
import {sectionTitle, sectionsOf} from '../core/sections';
import {subscribeBox} from './chrome/Subscribe';
import {design} from './design';
import './fonts.gen';
import {sceneActing} from './scenes/acting';
import {SceneVisual} from './scenes/SceneVisual';
import {coveredFrom, partOpenings, shortSchedule} from './scenes/schedule';
import {CARRY_FRAMES} from './scenes/transition';
import {CastLayer} from './cast/CastLayer';
import {accentColor, applyTemplate, castLaneFor, stageFor, theme, type Rect} from './theme';

/**
 * The whole video: 59 seconds, or as long as its props say (`durationInFrames`, for a format that fits its
 * narration). Rendered muted: the voice-over and music are mixed to a track of exactly its length separately and
 * muxed in afterwards.
 */
export const Short: React.FC<RenderProps> = (props) => {
  // First thing: everything below, and everything the scenes draw, reads the colours and motion of this template,
  // and the tempo it gives a video of this format.
  applyTemplate(props.brand.template, props.format);
  // The design of that template draws the backdrop and the header; what is on the stage is the board's (ShortBoard).
  const {Defs, Backdrop, Header, Footer} = design();
  const accent = accentColor(props.brand.accent);
  // A video with parts says in its header which of them is being taught: each part with the frames it has.
  const sections = useMemo(() => sectionsOf(props.scenes, props.parts).map((section) => ({title: sectionTitle(section), from: section.from, to: section.to})), [props.scenes, props.parts]);
  // A 59-second Short ends on the channel's end card. A format without one ends on its closing subscribe animation.
  const format = formatFor(props.format);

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
        // The channel's series line names the 59-second series; another format has its own.
        seriesName={format.seriesName ?? props.brand.seriesName}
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
      <ShortBoard {...props} />
    </AbsoluteFill>
  );
};

/**
 * What a Short draws on its stage and in the strip under it, in px of its 1080x1920 frame: the scenes, the hook line,
 * burned-in captions, the subscribe animations and the end card. Everything but the backdrop, the header and the
 * footer. A lesson draws the very same board for each of its chapters, scaled into the left of its frame
 * (src/video/Lesson.tsx), so whatever a Short draws there is drawn the same in the lesson. It draws in the template
 * that is in use: the video that holds it applies its own first.
 */
export const ShortBoard: React.FC<RenderProps> = (props) => {
  const {Hook, Captions, EndCard} = design();
  const accent = accentColor(props.brand.accent);
  const stage = stageFor(props.brand, props.format);
  // Where the channel's cast is drawn, in a video that draws it.
  const lane = castLaneFor(props.brand, props.format);
  const lastIndex = props.scenes.length - 1;
  // When the board changes: what each scene carries on, when the strip is taken, when a card covers the stage, which
  // scenes open a part (scenes/schedule.ts). The cast reads the same schedule, so the two always agree.
  const {runs, subscribe, stripTaken: taken, covers, opens} = useMemo(() => shortSchedule(props, stage), [props, stage]);
  // A box acts on the video's clock, and goes on doing in a scene what it started in the scene whose picture it carries on.
  const acting = useMemo(() => sceneActing(props.scenes, runs, stage, theme.tempo), [props.scenes, runs, stage]);
  // A 59-second Short ends on the channel's end card. A format without one ends on its closing subscribe animation.
  const format = formatFor(props.format);

  return (
    <>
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
              {...coveredFrom(covers, scene.from, scene.durationInFrames)}
              {...(opens[index] ? {newPart: true} : {})}
              {...runs[index]!}
              acting={acting[index]!}
            />
          </Sequence>
        ))}
      </AbsoluteFill>
      {/* The cast, over the scenes and under the strip's pieces, in its lane. */}
      {lane ? <CastLayer props={props} stage={stage} lane={lane} /> : null}
      {props.hook ? <Hook text={props.hook} accent={accent} stage={stage} {...(lane ? {castBelow: true} : {})} /> : null}
      {props.captions.length > 0 ? <Captions pages={props.captions} language={props.language} accent={accent} /> : null}
      {/* With the cast, the small one stands in its lane as a button the doctor presses (cast/CastLayer.tsx). */}
      {subscribe.map((window, index) =>
        lane && window.size === 'small' ? null : <SubscribeAt key={`subscribe-${index}`} window={window} stage={stage} accent={accent} seed={index + 1} />,
      )}
      {format.endCard ? <EndCard from={props.voiceEndFrame} line={props.brand.endCard} handle={props.brand.handle} accent={accent} stage={stage} /> : null}
    </>
  );
};

// Where a card covers the stage, and which scenes open a part, are worked out with the rest of the board's schedule.
export {coveredFrom, partOpenings};

/** One subscribe animation, drawn by the design in use in its box, from the first frame of its window to the last. */
const SubscribeAt: React.FC<{window: SubscribeWindow; stage: Rect; accent: string; seed: number}> = ({window, stage, accent, seed}) => {
  const frame = useCurrentFrame() - window.from;
  if (frame < 0 || frame >= window.durationInFrames) return null;
  const {Subscribe} = design();
  return (
    <Subscribe
      box={subscribeBox(window.size, stage)}
      size={window.size}
      frame={frame}
      durationInFrames={window.durationInFrames}
      accent={accent}
      seed={seed}
      {...(window.hold ? {hold: true} : {})}
    />
  );
};
