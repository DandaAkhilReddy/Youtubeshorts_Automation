import React from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame} from 'remotion';
import type {LessonChapterProps, LessonProps} from '../core/lesson';
import {design} from './design';
import './fonts.gen';
import {easeOut, ramp} from './kit/anim';
import {seedOf} from './kit/seed';
import {ShortFrame} from './Short';
import {accentColor, applyTemplate, stageFor, theme, type Rect} from './theme';

/**
 * The lesson: one vertical video of the day's 3-minute Shorts, 1080x1920 as each of them is, played one after another
 * as chapters (src/core/lesson.ts says what each keeps and where it goes). Rendered muted, as a Short is: its voice and
 * its bed are mixed to a track of exactly its length and muxed in afterwards.
 *
 * Each chapter is drawn as its Short draws its whole frame (`ShortFrame`): the header with its part line and the
 * channel's marks, the board, the strip, the cast with the captions under him. Nothing is laid out again: a chapter
 * is its Short, on the lesson's one backdrop. Between two chapters, the card that names the next one is drawn on the
 * Short's stage; a chapter after the first comes in as a new picture does, and one before the last leaves as one
 * does, so the card always has a clean frame.
 */
export const Lesson: React.FC<LessonProps> = (props) => {
  // The chapters are 3-minute Shorts: everything is drawn in the look of this template, at the tempo it gives them.
  applyTemplate(props.brand.template, 'short3');
  const {Defs, Backdrop} = design();
  const accent = accentColor(props.brand.accent);
  // The cards between chapters are drawn on the stage of a chapter, a 3-minute Short.
  const stage = stageFor(props.brand, 'short3');
  const seed = seedOf(props.lessonId);
  const last = props.chapters.length - 1;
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
      {props.chapters.map((chapter, index) => (
        <React.Fragment key={`chapter-${chapter.number}`}>
          {chapter.card ? (
            <Sequence name={`card ${chapter.number}`} from={chapter.card.from} durationInFrames={chapter.card.durationInFrames}>
              <CardAt chapter={chapter} stage={stage} accent={accent} seed={seed + chapter.number} />
            </Sequence>
          ) : null}
          <Sequence name={`${chapter.number} ${chapter.topicId}`} from={chapter.from} durationInFrames={chapter.durationInFrames}>
            <ChapterFrame chapter={chapter} comesIn={index > 0} leaves={index < last} />
          </Sequence>
        </React.Fragment>
      ))}
    </AbsoluteFill>
  );
};

/**
 * One chapter, drawn by its Short's own frame at frames counted from the chapter's first. A chapter after the first
 * comes in as a scene does after an empty board (`Tempo.change.enter`), and one before the last leaves as a scene
 * does (`Tempo.change.leave`): the cards between them are drawn on a clean frame.
 */
const ChapterFrame: React.FC<{chapter: LessonChapterProps; comesIn: boolean; leaves: boolean}> = ({chapter, comesIn, leaves}) => {
  const frame = useCurrentFrame();
  const {change} = theme.tempo;
  // Gone by its last frame, so that the card after it starts on a clean frame.
  const shown = (comesIn ? easeOut(ramp(frame, 0, change.enter)) : 1) * (leaves ? 1 - ramp(frame, chapter.durationInFrames - change.leave, change.leave - 1) : 1);
  return (
    <AbsoluteFill style={shown < 1 ? {opacity: Number(shown.toFixed(4))} : {}}>
      <ShortFrame {...chapter.video} />
    </AbsoluteFill>
  );
};

/** The card before a chapter, drawn by the design in use on the stage of a Short. */
const CardAt: React.FC<{chapter: LessonChapterProps; stage: Rect; accent: string; seed: number}> = ({chapter, stage, accent, seed}) => {
  const frame = useCurrentFrame();
  const {ChapterCard} = design();
  return <ChapterCard box={stage} number={String(chapter.number)} title={chapter.title} frame={frame} durationInFrames={chapter.card?.durationInFrames ?? 0} accent={accent} seed={seed} />;
};
