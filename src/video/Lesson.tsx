import React, {useMemo} from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame} from 'remotion';
import {formatFor} from '../core/format';
import {END_SCREEN_FRAMES, type LessonChapterProps, type LessonProps} from '../core/lesson';
import {sectionTitle, sectionsOf} from '../core/sections';
import {CastLayer} from './cast/CastLayer';
import {headerExitFor, headerPresence, headerSections, lessonBoardTransform, lessonEndPresence} from './chrome/headerExit';
import {ScenePhotos} from './chrome/ScenePhotos';
import {design} from './design';
import './fonts.gen';
import {easeOut, ramp} from './kit/anim';
import {seedOf} from './kit/seed';
import {BoardOnFrame, BoardParts, ShortBoard} from './Short';
import {
  HEADER,
  HEADER_MARK_ROW,
  LESSON_WIDE_CAPTIONS,
  LESSON_WIDE_CARD,
  LESSON_WIDE_CAST,
  LESSON_WIDE_CAST_SCALE,
  LESSON_WIDE_FRAME,
  LESSON_WIDE_HEADER,
  LESSON_WIDE_HEADER_SCALE,
  LESSON_WIDE_LANE,
  LESSON_WIDE_MARK,
  LESSON_WIDE_MARK_SCALE,
  accentColor,
  applyTemplate,
  captionsFor,
  stageFor,
  theme,
} from './theme';

/**
 * The lesson: one widescreen video of the day's 3-minute Shorts, 1920x1080, a regular YouTube video, played one after
 * another as chapters (src/core/lesson.ts says what each keeps and where it goes). Rendered muted, as a Short is: its
 * voice and its bed are mixed to a track of exactly its length and muxed in afterwards.
 *
 * Each chapter is its Short's board (`ShortBoard`: the stage and the strip, laid out and checked exactly as the Short
 * lays them out), drawn as large as the frame's height lets it on the left; Dr. Punch, from the same plan, acting and
 * lip sync as in the Short (`CastLayer`), larger in a lane of his own on the right; the burned-in captions in a band
 * at the bottom; the chapter's title at the top left through its hook, leaving after it as a Short's does; and the
 * channel's mark at the top right. Where each goes is worked out in theme.ts (`LESSON_WIDE_*`). No panel or rail.
 *
 * Between two chapters, the card that names the next fills the frame. Over the last `END_SCREEN_FRAMES` of the lesson,
 * which start half a second after its last word (`endScreenFrom`), the board moves into the left half and the doctor
 * leaves, so the right half is clear for the boxes of YouTube's end screen.
 */
export const Lesson: React.FC<LessonProps> = (props) => {
  // The chapters are 3-minute Shorts: everything is drawn in the look of this template, at the tempo it gives them.
  applyTemplate(props.brand.template, 'short3');
  const {Defs, Backdrop} = design();
  const accent = accentColor(props.brand.accent);
  const seed = seedOf(props.lessonId);
  const last = props.chapters.length - 1;
  // The first frame of the end screen, in the lesson's frames.
  const endFrom = props.durationInFrames - END_SCREEN_FRAMES;
  return (
    <AbsoluteFill>
      <Backdrop accent={accent} frame={LESSON_WIDE_FRAME} />
      {Defs ? (
        <svg width={0} height={0} style={{position: 'absolute'}}>
          <defs>
            <Defs />
          </defs>
        </svg>
      ) : null}
      {props.chapters.map((chapter, index) => (
        <React.Fragment key={`chapter-${chapter.number}`}>
          {chapter.card ? (
            <Sequence name={`card ${chapter.number}`} from={chapter.card.from} durationInFrames={chapter.card.durationInFrames}>
              <CardAt chapter={chapter} accent={accent} seed={seed + chapter.number} />
            </Sequence>
          ) : null}
          <Sequence name={`${chapter.number} ${chapter.topicId}`} from={chapter.from} durationInFrames={chapter.durationInFrames}>
            <ChapterFrame chapter={chapter} comesIn={index > 0} leaves={index < last} endFrom={index === last && END_SCREEN_FRAMES > 0 ? Math.max(0, endFrom - chapter.from) : null} />
          </Sequence>
        </React.Fragment>
      ))}
    </AbsoluteFill>
  );
};

/**
 * One chapter on the widescreen frame, at frames counted from the chapter's first. A chapter after the first comes in
 * as a scene does after an empty board (`Tempo.change.enter`), and one before the last leaves as a scene does
 * (`Tempo.change.leave`): the cards between them are drawn on a clean frame. `endFrom` is where the end screen starts
 * in the last chapter.
 */
export const ChapterFrame: React.FC<{chapter: LessonChapterProps; comesIn: boolean; leaves: boolean; endFrom: number | null}> = ({chapter, comesIn, leaves, endFrom}) => {
  const frame = useCurrentFrame();
  const {change} = theme.tempo;
  const video = chapter.video;
  const {Header, Captions} = design();
  const accent = accentColor(video.brand.accent);
  const stage = stageFor(video.brand, video.format);
  // The title says what the chapter is through its hook, then leaves (chrome/headerExit.ts), as a Short's does.
  const exit = useMemo(() => headerExitFor(video.scenes, true, theme.tempo), [video.scenes]);
  const sections = useMemo(() => sectionsOf(video.scenes, video.parts).map((section) => ({title: sectionTitle(section), from: section.from, to: section.to})), [video.scenes, video.parts]);
  const named = useMemo(() => headerSections(sections, exit), [sections, exit]);
  const leaving = headerPresence(frame, exit);
  const ending = lessonEndPresence(frame, endFrom);
  // Gone by its last frame, so that the card after it starts on a clean frame.
  const shown = (comesIn ? easeOut(ramp(frame, 0, change.enter)) : 1) * (leaves ? 1 - ramp(frame, chapter.durationInFrames - change.leave, change.leave - 1) : 1);
  // The doctor and the mark leave the right half for the end screen.
  const castShown = 1 - ending;
  const castDx = LESSON_WIDE_CAST.x - LESSON_WIDE_LANE.x * LESSON_WIDE_CAST_SCALE;
  const castDy = LESSON_WIDE_CAST.y - LESSON_WIDE_LANE.y * LESSON_WIDE_CAST_SCALE;
  return (
    <AbsoluteFill style={shown < 1 ? {opacity: Number(shown.toFixed(4))} : {}}>
      {/* The photos behind the scenes that have one: over the ground, under everything else. */}
      <ScenePhotos scenes={video.scenes} />
      {/* The chapter's title, at the top left: a Short's header, as it lays it out, drawn smaller. The mark is not in it. */}
      {leaving < 1 ? (
        <Placed x={LESSON_WIDE_HEADER.x - HEADER.x * LESSON_WIDE_HEADER_SCALE} y={LESSON_WIDE_HEADER.y - HEADER.y * LESSON_WIDE_HEADER_SCALE} scale={LESSON_WIDE_HEADER_SCALE}>
          <Header
            seriesName={formatFor(video.format).seriesName ?? video.brand.seriesName}
            kicker={video.kicker}
            title={video.title}
            episode={video.episode}
            accent={accent}
            watermark={null}
            language={video.language}
            totalFrames={video.durationInFrames}
            {...(named.length > 0 ? {sections: named} : {})}
            leaving={leaving}
          />
        </Placed>
      ) : null}
      {/* The channel's mark, at the top right: a header that has left, which draws its mark alone, right-aligned. It
          leaves the right half with the doctor for the end screen. */}
      {video.brand.watermark && castShown > 0.001 ? (
        <Placed
          opacity={castShown}
          x={LESSON_WIDE_MARK.x + LESSON_WIDE_MARK.width - (HEADER.x + HEADER.width) * LESSON_WIDE_MARK_SCALE}
          y={LESSON_WIDE_MARK.y - HEADER_MARK_ROW.y * LESSON_WIDE_MARK_SCALE}
          scale={LESSON_WIDE_MARK_SCALE}
        >
          <Header seriesName={''} kicker={null} title={video.brand.watermark} episode={null} accent={accent} watermark={video.brand.watermark} language={null} leaving={1} />
        </Placed>
      ) : null}
      {/* The board: the stage and the strip, drawn on the left, without the cast and the captions, which go elsewhere. */}
      <BoardParts.Provider value={{cast: false, captions: false}}>
        <BoardOnFrame board={lessonBoardTransform(frame, exit, endFrom)}>
          <ShortBoard {...video} />
        </BoardOnFrame>
      </BoardParts.Provider>
      {/* Dr. Punch, in his own lane on the right: planned in the board's px beside the stage, drawn larger. */}
      {video.brand.cast && castShown > 0.001 ? (
        <AbsoluteFill
          data-cast-scale={LESSON_WIDE_CAST_SCALE}
          style={{
            transform: `translate(${castDx.toFixed(2)}px, ${castDy.toFixed(2)}px) scale(${LESSON_WIDE_CAST_SCALE})`,
            transformOrigin: '0 0',
            ...(castShown < 1 ? {opacity: Number(castShown.toFixed(4))} : {}),
          }}
        >
          <CastLayer props={video} stage={stage} lane={LESSON_WIDE_LANE} band={null} reach={null} />
        </AbsoluteFill>
      ) : null}
      {/* The captions, in the band at the bottom, written straight on the board. */}
      {video.captions.length > 0 && captionsFor(video.brand, video.format) ? <Captions pages={video.captions} language={video.language} accent={accent} box={LESSON_WIDE_CAPTIONS} backing={null} /> : null}
    </AbsoluteFill>
  );
};

/** Something laid out in a Short's px, drawn at `scale` with its origin moved to (`x`, `y`) of the lesson's frame. */
const Placed: React.FC<{x: number; y: number; scale: number; opacity?: number; children: React.ReactNode}> = ({x, y, scale, opacity = 1, children}) => (
  <AbsoluteFill style={{transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${scale})`, transformOrigin: '0 0', ...(opacity < 1 ? {opacity: Number(opacity.toFixed(4))} : {})}}>
    {children}
  </AbsoluteFill>
);

/** The card before a chapter, drawn by the design in use over the whole frame, inside its margins. */
const CardAt: React.FC<{chapter: LessonChapterProps; accent: string; seed: number}> = ({chapter, accent, seed}) => {
  const frame = useCurrentFrame();
  const {ChapterCard} = design();
  return <ChapterCard box={LESSON_WIDE_CARD} number={String(chapter.number)} title={chapter.title} frame={frame} durationInFrames={chapter.card?.durationInFrames ?? 0} accent={accent} seed={seed} />;
};
