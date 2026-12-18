import React, {useMemo} from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../core/constants';
import type {LessonChapterProps, LessonProps} from '../core/lesson';
import {railAt, railChapters} from './chrome/rail';
import {ScenePhotos} from './chrome/ScenePhotos';
import {design} from './design';
import './fonts.gen';
import {easeOut, ramp} from './kit/anim';
import {seedOf} from './kit/seed';
import {ShortBoard} from './Short';
import {LESSON_BOARD, LESSON_BOARD_SCALE, LESSON_BOARD_SOURCE, RAIL, accentColor, applyTemplate, stageFor, theme, type Rect} from './theme';

/**
 * The lesson: one widescreen video of the day's 3-minute Shorts, played one after another as chapters
 * (src/core/lesson.ts says what each keeps and where it goes). Rendered muted, as a Short is: its voice and its bed
 * are mixed to a track of exactly its length and muxed in afterwards.
 *
 * On the left, the board: each chapter's Short drawn as it draws its own stage and the strip under it (`ShortBoard`),
 * the same pieces in the same places, scaled as one piece into the frame (`LESSON_BOARD`). A Short's header and its
 * marks are not drawn there: the rail on the right carries them for the whole lesson. Between two chapters, the card
 * that names the next one is drawn on the board; a chapter after the first comes in as a new picture does, and one
 * before the last leaves as one does, so the card always has a clean board.
 */
export const Lesson: React.FC<LessonProps> = (props) => {
  // The chapters are 3-minute Shorts: everything is drawn in the look of this template, at the tempo it gives them.
  applyTemplate(props.brand.template, 'short3');
  const {Defs, Backdrop, Rail} = design();
  const frame = useCurrentFrame();
  const accent = accentColor(props.brand.accent);
  const chapters = useMemo(() => railChapters(props.chapters, props.durationInFrames), [props.chapters, props.durationInFrames]);
  // The cards between chapters are drawn on the stage of a chapter, a 3-minute Short.
  const stage = stageFor(props.brand, 'short3');
  const seed = seedOf(props.lessonId);
  const last = props.chapters.length - 1;
  return (
    <AbsoluteFill>
      <Backdrop accent={accent} frame={{width: props.width, height: props.height}} />
      {Defs ? (
        <svg width={0} height={0} style={{position: 'absolute'}}>
          <defs>
            <Defs />
          </defs>
        </svg>
      ) : null}
      <Rail box={RAIL} title={props.title} watermark={props.brand.watermark} footer={props.brand.footer} chapters={chapters} state={railAt(chapters, frame, props.durationInFrames, theme.tempo)} accent={accent} seed={seed} />
      {props.chapters.map((chapter, index) => (
        <React.Fragment key={`chapter-${chapter.number}`}>
          {chapter.card ? (
            <Sequence name={`card ${chapter.number}`} from={chapter.card.from} durationInFrames={chapter.card.durationInFrames}>
              <Board>
                <CardAt chapter={chapter} stage={stage} accent={accent} seed={seed + chapter.number} />
              </Board>
            </Sequence>
          ) : null}
          <Sequence name={`${chapter.number} ${chapter.topicId}`} from={chapter.from} durationInFrames={chapter.durationInFrames}>
            <ChapterBoard chapter={chapter} comesIn={index > 0} leaves={index < last} />
          </Sequence>
        </React.Fragment>
      ))}
    </AbsoluteFill>
  );
};

/**
 * Where a lesson draws its board: a layer the size of a Short's frame, in which everything is drawn where a Short
 * draws it, moved and scaled so that the Short's stage and the strip under it (`LESSON_BOARD_SOURCE`) fill
 * `LESSON_BOARD`. One transform for all of it: nothing on the board is laid out again.
 */
const Board: React.FC<{opacity?: number; children: React.ReactNode}> = ({opacity = 1, children}) => (
  <div
    style={{
      position: 'absolute',
      left: LESSON_BOARD.x - LESSON_BOARD_SOURCE.x * LESSON_BOARD_SCALE,
      top: LESSON_BOARD.y - LESSON_BOARD_SOURCE.y * LESSON_BOARD_SCALE,
      width: WIDTH,
      height: HEIGHT,
      transform: `scale(${LESSON_BOARD_SCALE})`,
      transformOrigin: '0 0',
      ...(opacity < 1 ? {opacity: Number(opacity.toFixed(4))} : {}),
    }}
  >
    {children}
  </div>
);

/**
 * One chapter on the board, drawn by its Short's own board at frames counted from the chapter's first. A chapter
 * after the first comes in as a scene does after an empty board (`Tempo.change.enter`), and one before the last
 * leaves as a scene does (`Tempo.change.leave`): the cards between them are drawn on a clean board.
 */
const ChapterBoard: React.FC<{chapter: LessonChapterProps; comesIn: boolean; leaves: boolean}> = ({chapter, comesIn, leaves}) => {
  const frame = useCurrentFrame();
  const {change} = theme.tempo;
  // Gone by its last frame, so that the card after it starts on a clean board.
  const shown = (comesIn ? easeOut(ramp(frame, 0, change.enter)) : 1) * (leaves ? 1 - ramp(frame, chapter.durationInFrames - change.leave, change.leave - 1) : 1);
  return (
    <Board opacity={shown}>
      {/* The photos of its scenes, on the board only: the rail beside it stays clear. */}
      <div style={{position: 'absolute', inset: 0, clipPath: BOARD_CLIP}}>
        <ScenePhotos scenes={chapter.video.scenes} scrim={false} />
      </div>
      <ShortBoard {...chapter.video} />
    </Board>
  );
};

/** What of a Short's frame a lesson shows of its photos: the board, its corners a little round. */
const BOARD_CLIP = `inset(${LESSON_BOARD_SOURCE.y}px ${WIDTH - LESSON_BOARD_SOURCE.x - LESSON_BOARD_SOURCE.width}px ${HEIGHT - LESSON_BOARD_SOURCE.y - LESSON_BOARD_SOURCE.height}px ${LESSON_BOARD_SOURCE.x}px round 28px)`;

/** The card before a chapter, drawn by the design in use on the stage of the board. */
const CardAt: React.FC<{chapter: LessonChapterProps; stage: Rect; accent: string; seed: number}> = ({chapter, stage, accent, seed}) => {
  const frame = useCurrentFrame();
  const {ChapterCard} = design();
  return <ChapterCard box={stage} number={String(chapter.number)} title={chapter.title} frame={frame} durationInFrames={chapter.card?.durationInFrames ?? 0} accent={accent} seed={seed} />;
};
