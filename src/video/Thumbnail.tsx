import React from 'react';
import {AbsoluteFill, Freeze} from 'remotion';
import type {LessonProps} from '../core/lesson';
import {design} from './design';
import './fonts.gen';
import {BoardOnFrame, OnShort, ShortBoard} from './Short';
import {STAGE, accentColor, applyTemplate, theme, type GROWN_BOARD} from './theme';
import {THUMBNAIL, THUMBNAIL_DIAGRAM_OPACITY, THUMBNAIL_TITLE, thumbnailDiagramFrame, thumbnailFace, thumbnailTitle} from './thumbnailLayout';

export {THUMBNAIL};

/**
 * How the chapter's board is drawn behind the title: in the middle of the thumbnail, all of it on the picture.
 * At 0.78 its 880 px of stage are 686 px, from x 297 to 983, and its stage and the strip under it, 778 px, run from
 * y 56 to 663.
 */
const DIAGRAM_BOARD: typeof GROWN_BOARD = {scale: 0.78, origin: {x: STAGE.x + STAGE.width / 2, y: STAGE.y}, at: {x: THUMBNAIL.width / 2, y: 56}};

/**
 * A lesson's thumbnail, 1280x720 (`yts lesson` writes it as thumbnail.png beside the video): the lesson's title large in
 * the template's handwriting, and behind the title, faint, one
 * picture of the day's diagram (the first chapter's fullest). One still, drawn from the props alone, so the same
 * lesson always gives the same picture.
 */
export const Thumbnail: React.FC<LessonProps> = (props) => {
  applyTemplate(props.brand.template, 'short3');
  const {Defs, Backdrop} = design();
  const accent = accentColor(props.brand.accent);
  const face = thumbnailFace();
  const title = thumbnailTitle(props.title, face);
  const video = props.chapters[0]?.video;
  return (
    <AbsoluteFill>
      <Backdrop accent={accent} frame={THUMBNAIL} />
      {Defs ? (
        <svg width={0} height={0} style={{position: 'absolute'}}>
          <defs>
            <Defs />
          </defs>
        </svg>
      ) : null}
      {video ? (
        <AbsoluteFill style={{opacity: THUMBNAIL_DIAGRAM_OPACITY}}>
          <Freeze frame={thumbnailDiagramFrame(video)}>
            <OnShort.Provider value={false}>
              <BoardOnFrame board={DIAGRAM_BOARD}>
                <ShortBoard {...video} subscribe={[]} hook={null} />
              </BoardOnFrame>
            </OnShort.Provider>
          </Freeze>
        </AbsoluteFill>
      ) : null}
      <svg width={THUMBNAIL.width} height={THUMBNAIL.height} style={{position: 'absolute', left: 0, top: 0}}>
        {title.lines.map((line, index) => {
          const baseline = title.top + index * title.pitch + 0.82 * title.size;
          return (
            <text key={index} x={THUMBNAIL_TITLE.x} y={baseline} fontFamily={face.family} fontWeight={face.weight} fontSize={title.size} fill={theme.text}>
              {line.text}
            </text>
          );
        })}
        {title.lines.length > 0 ? (
          <path
            d={`M ${THUMBNAIL_TITLE.x} ${title.top + title.lines.length * title.pitch + 4} L ${THUMBNAIL_TITLE.x + Math.max(...title.lines.map((line) => line.width))} ${title.top + title.lines.length * title.pitch - 2}`}
            stroke={accent}
            strokeWidth={10}
            strokeLinecap="round"
          />
        ) : null}
      </svg>
    </AbsoluteFill>
  );
};
