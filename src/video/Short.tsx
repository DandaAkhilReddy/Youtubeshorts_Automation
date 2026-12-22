import React, {createContext, useContext, useMemo} from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame} from 'remotion';
import {formatFor} from '../core/format';
import type {RenderProps, SubscribeWindow} from '../core/resolve';
import {sectionTitle, sectionsOf} from '../core/sections';
import {RX_DIM, RX_DIM_STYLE2, caseDimAt, caseNoteAt, caseZoomAt, type CasePlan} from './chrome/caseNote';
import {subscribeBox} from './chrome/Subscribe';
import {design} from './design';
import './fonts.gen';
import {seedOf} from './kit/seed';
import {sceneActing} from './scenes/acting';
import {handovers} from './scenes/handover';
import {SceneVisual} from './scenes/SceneVisual';
import {coveredFrom, partOpenings, shortSchedule} from './scenes/schedule';
import {CARRY_FRAMES, DISSOLVE_FRAMES} from './scenes/transition';
import {CastLayer} from './cast/CastLayer';
import {boardTransform, headerExitFor, headerPresence, headerSections} from './chrome/headerExit';
import {ScenePhotos} from './chrome/ScenePhotos';
import {OnPhoto} from './kit/surface';
import {CAST_COLUMN, CAST_SAFE_RIGHT, accentColor, applyTemplate, captionsFor, castBoardFor, castLaneFor, stageFor, theme, type Rect} from './theme';

/**
 * The whole video: 59 seconds, or as long as its props say (`durationInFrames`, for a format that fits its
 * narration). Rendered muted: the voice-over and music are mixed to a track of exactly its length separately and
 * muxed in afterwards.
 */
export const Short: React.FC<RenderProps> = (props) => {
  // First thing: everything below, and everything the scenes draw, reads the colours and motion of this template,
  // and the tempo it gives a video of this format.
  applyTemplate(props.brand.template, props.format);
  // The design of that template draws the backdrop; over it, the header and the board (ShortFrame).
  const {Defs, Backdrop} = design();
  const accent = accentColor(props.brand.accent);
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
      <ShortFrame {...props} />
    </AbsoluteFill>
  );
};

/**
 * Everything a Short draws over its backdrop, in px of its 1080x1920 frame: the photos behind its scenes, the footer,
 * the header (which, with the cast, leaves after the hook) and the board (`ShortBoard`, drawn on the frame by
 * `BoardOnFrame`). The widescreen lesson draws its chapters' boards itself (`ShortBoard`, src/video/Lesson.tsx). It
 * draws in the template that is in use: the video that holds it applies its own first.
 */
export const ShortFrame: React.FC<RenderProps> = (props) => {
  const {Header, Footer} = design();
  const accent = accentColor(props.brand.accent);
  // A video with parts says in its header which of them is being taught: each part with the frames it has.
  const sections = useMemo(() => sectionsOf(props.scenes, props.parts).map((section) => ({title: sectionTitle(section), from: section.from, to: section.to})), [props.scenes, props.parts]);
  const format = formatFor(props.format);
  // With the cast, the header's title says what the video is through the hook and then leaves, the mark goes up to
  // its corner, and the board moves up and grows into the room (chrome/headerExit.ts). Without it, nothing moves. A
  // lesson's chapter is drawn at frames counted from its own first, with its own scenes, so it does the same.
  const frame = useCurrentFrame();
  const board = castBoardFor(props.brand, props.format);
  const exit = useMemo(() => headerExitFor(props.scenes, board !== null, theme.tempo), [props.scenes, board]);
  const leaving = headerPresence(frame, exit);
  // A header that leaves names only the parts that start before it does (`headerSections`).
  const named = useMemo(() => headerSections(sections, exit), [sections, exit]);
  return (
    <>
      {/* The photos behind the scenes that have one: over the ground, under the header, the scenes and the cast. */}
      <ScenePhotos scenes={props.scenes} />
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
        {...(named.length > 0 ? {sections: named} : {})}
        {...(exit ? {leaving} : {})}
      />
      {/* With the cast, the board is drawn larger than it is laid out, down into the band the player leaves free
          (`CAST_BOARD`), and once the title has left, higher and a little larger again (`CAST_BOARD_OPEN`). */}
      <BoardOnFrame board={board ? boardTransform(frame, exit) : null}>
        <ShortBoard {...props} />
      </BoardOnFrame>
    </>
  );
};

/**
 * Whether the board being drawn is drawn scaled on its frame (`BoardOnFrame`): then what goes in the lower right of the
 * cast's lane (the words of the captions, the lane's subscribe button) is kept left of the x drawn at `SAFE.right`. The
 * widescreen lesson draws its chapters' boards scaled too, without the cast and the captions (`BoardParts`).
 */
const BoardScaled = createContext(false);

/**
 * What of the board `ShortBoard` draws itself. A Short draws all of it; the widescreen lesson draws a chapter's cast
 * and its captions in places of their own on its frame (src/video/Lesson.tsx), so its board leaves both out. Its cast's
 * lane has no room for the small subscribe as a button beside him (cast/acting.ts places none there), so without the
 * cast the board draws it in its strip, as a Short without the cast does. The default is the Short's, so a Short draws
 * exactly what it always drew.
 */
export const BoardParts = createContext<{cast: boolean; captions: boolean}>({cast: true, captions: true});

/**
 * The board, drawn on the frame as `board` says: scaled about the top of its stage (`CAST_BOARD` in theme.ts, or at a
 * frame of a video with the cast `boardTransform` in chrome/headerExit.ts), or as it is laid out when there is none.
 * One transform of the whole layer, so that what is drawn is what was laid out and checked, only larger.
 */
export const BoardOnFrame: React.FC<{board: ReturnType<typeof castBoardFor>; children: React.ReactNode}> = ({board, children}) => {
  if (!board) return <>{children}</>;
  const dx = board.at.x - board.origin.x * board.scale;
  const dy = board.at.y - board.origin.y * board.scale;
  return (
    <AbsoluteFill data-board-scale={board.scale.toFixed(4)} style={{transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${board.scale.toFixed(5)})`, transformOrigin: '0 0'}}>
      <BoardScaled.Provider value={true}>{children}</BoardScaled.Provider>
    </AbsoluteFill>
  );
};

/**
 * What a Short draws on its stage and in the strip under it, in px of its 1080x1920 frame: the scenes, the hook line,
 * burned-in captions, the subscribe animations and the end card. Everything but the backdrop, the header and the
 * footer (`ShortFrame` draws those round it). It draws in the template that is in use: the video that holds it applies
 * its own first.
 */
export const ShortBoard: React.FC<RenderProps> = (props) => {
  const {Hook, Captions, EndCard} = design();
  const frame = useCurrentFrame();
  const accent = accentColor(props.brand.accent);
  const stage = stageFor(props.brand, props.format);
  // Where the channel's cast is drawn, in a video that draws it.
  const lane = castLaneFor(props.brand, props.format);
  // Where burned-in captions are written: with the cast, on the band at the bottom of its lane, which it stands behind.
  const scaled = useContext(BoardScaled);
  const captioned = captionsFor(props.brand, props.format, scaled);
  const parts = useContext(BoardParts);
  const lastIndex = props.scenes.length - 1;
  // When the board changes: what each scene carries on, when the strip is taken, when a card covers the stage, which
  // scenes open a part (scenes/schedule.ts). The cast reads the same schedule, so the two always agree.
  // A 3-minute Short writes its case on a note at the top of the stage (chrome/caseNote.ts), and its question there
  // instead of in the strip; the picture steps back under it.
  const {runs, subscribe, stripTaken: taken, covers, opens, cases, ceilings, hook} = useMemo(() => shortSchedule(props, stage), [props, stage]);
  // While the header of a board drawn scaled with its cast is up, a picture the camera has zoomed keeps out of the
  // corner under the player's button column (diagram/camera.ts).
  const headerUp = scaled && lane && parts.cast ? (headerExitFor(props.scenes, true, theme.tempo) ?? {from: Infinity, frames: 0}) : null;
  // Until when the header is up, on the video's clock.
  const headerEnd = headerUp ? headerUp.from + headerUp.frames : undefined;
  // A box acts on the video's clock, and goes on doing in a scene what it started in the scene whose picture it carries on.
  const acting = useMemo(() => sceneActing(props.scenes, runs, stage, theme.tempo), [props.scenes, runs, stage]);
  // Style 2: the boxes two pictures that dissolve into each other share are handed from one to the other.
  const handed = useMemo(
    () => handovers(props.scenes, runs, stage, theme.tempo, ceilings, headerEnd === undefined ? undefined : {...CAST_COLUMN, until: headerEnd}),
    [props.scenes, runs, stage, ceilings, headerEnd],
  );
  // A 59-second Short ends on the channel's end card. A format without one ends on its closing subscribe animation.
  const format = formatFor(props.format);

  return (
    <>
      {/* The scenes are one layer of their own, so that a scene dissolving into the next blends with that scene and nothing else. */}
      <AbsoluteFill style={{isolation: 'isolate', ...(cases ? steppedBack(cases, frame, props.style === 2 ? RX_DIM_STYLE2 : RX_DIM) : {})}}>
        {props.scenes.map((scene, index) => (
          // A scene that is continued, or dissolved over (style 2), stays on while the next one comes in over it. A
          // scene over a photo is drawn as overlays on it (kit/surface.ts), in the same places.
          <Sequence key={scene.id} name={scene.id} from={scene.from} durationInFrames={scene.durationInFrames + (runs[index]!.continues ? CARRY_FRAMES : runs[index]!.dissolveOut ? DISSOLVE_FRAMES + (runs[index]!.holds ?? 0) : 0)}>
            <OnPhoto.Provider value={scene.photo !== undefined}>
              <SceneVisual
                visual={scene.visual}
                stage={stage}
                durationInFrames={scene.durationInFrames}
                isFirst={index === 0}
                isLast={index === lastIndex}
                stripBusy={taken.map(([from, to]) => [from - scene.from, to - scene.from] as const)}
                accent={accent}
                {...coveredFrom(covers, scene.from, scene.durationInFrames)}
                {...(ceilings?.[index] === undefined ? {} : {ceiling: ceilings[index]})}
                {...(headerEnd === undefined ? {} : {column: {...CAST_COLUMN, until: headerEnd - scene.from}})}
                {...(opens[index] ? {newPart: true} : {})}
                {...runs[index]!}
                handover={handed[index]!}
                acting={acting[index]!}
              />
            </OnPhoto.Provider>
          </Sequence>
        ))}
      </AbsoluteFill>
      {/* The cast, over the scenes and under the strip's pieces, in its lane. */}
      {lane && parts.cast ? <CastLayer props={props} stage={stage} lane={lane} band={props.captions.length > 0 ? (captioned?.backing ?? null) : null} reach={scaled ? CAST_SAFE_RIGHT : null} /> : null}
      {hook ? <Hook text={hook} accent={accent} stage={stage} {...(lane ? {castBelow: true} : {})} /> : null}
      {cases ? <CaseNotesAt plan={cases} accent={accent} /> : null}
      {props.captions.length > 0 && captioned && parts.captions ? <Captions pages={props.captions} language={props.language} accent={accent} box={captioned.box} backing={captioned.backing} /> : null}
      {/* With the cast, the small one stands in its lane as a button the doctor presses (cast/CastLayer.tsx). */}
      {subscribe.map((window, index) =>
        lane && parts.cast && window.size === 'small' ? null : <SubscribeAt key={`subscribe-${index}`} window={window} stage={stage} accent={accent} seed={index + 1} />,
      )}
      {format.endCard ? <EndCard from={props.voiceEndFrame} line={props.brand.endCard} handle={props.brand.handle} accent={accent} stage={stage} /> : null}
    </>
  );
};

// Where a card covers the stage, and which scenes open a part, are worked out with the rest of the board's schedule.
export {coveredFrom, partOpenings};

/**
 * How the scenes are stepped back at `frame` to make room for a case note: scaled about the foot of the strip under
 * the stage, then moved down (`caseZoomAt`); and on a stage too short to step back for a prescription, dimmed under it
 * instead (`caseDimAt`).
 */
const steppedBack = (plan: CasePlan, frame: number, to: number): React.CSSProperties => {
  const {scale, drop} = caseZoomAt(plan, frame);
  const dim = caseDimAt(plan, frame);
  return {
    transform: `translateY(${drop.toFixed(2)}px) scale(${scale.toFixed(4)})`,
    transformOrigin: `${plan.origin.x}px ${plan.origin.y}px`,
    ...(dim > 0 ? {opacity: Number((1 - (1 - to) * dim).toFixed(4))} : {}),
  };
};

/** The case notes on the board at this frame, each drawn by the design in use. */
const CaseNotesAt: React.FC<{plan: CasePlan; accent: string}> = ({plan, accent}) => {
  const frame = useCurrentFrame();
  const {CaseNote} = design();
  return (
    <>
      {plan.notes.map((planned, index) => {
        const state = caseNoteAt(planned, frame);
        return state ? <CaseNote key={`case-${index}`} layout={planned.layout} state={state} accent={accent} seed={seedOf(`case ${index} ${planned.note.kind}`)} /> : null;
      })}
    </>
  );
};

/** One subscribe animation, drawn by the design in use in its box, from the first frame of its window to the last. */
const SubscribeAt: React.FC<{window: SubscribeWindow; stage: Rect; accent: string; seed: number}> = ({window, stage, accent, seed}) => {
  const frame = useCurrentFrame() - window.from;
  if (frame < 0 || frame >= window.durationInFrames) return null;
  const {Subscribe} = design();
  return (
    <Subscribe
      box={subscribeBox(window.size, stage, window.below)}
      size={window.size}
      frame={frame}
      durationInFrames={window.durationInFrames}
      accent={accent}
      seed={seed}
      {...(window.hold ? {hold: true} : {})}
      {...(window.tap !== undefined ? {tap: window.tap} : {})}
    />
  );
};
