import React from 'react';
import {Composition} from 'remotion';
import lessonDemo from '../../content/shorts3/what-is-mcp.json';
import demo from '../../content/storyboards/load-balancing.json';
import {DEFAULT_BRAND} from '../core/brand';
import {FPS, HEIGHT, TOTAL_FRAMES, WIDTH} from '../core/constants';
import {shapeOf} from '../core/format';
import {lessonProps, planLesson, type LessonProps} from '../core/lesson';
import {resolveStoryboard, type RenderProps} from '../core/resolve';
import {storyboardSchema, storyboardV2Schema} from '../core/storyboard';
import {estimateTake, estimateTiming} from '../core/timing';
import {Lesson} from './Lesson';
import {Sheet, sheetLayout, type SheetProps} from './Sheet';
import {Short} from './Short';
import {THUMBNAIL, Thumbnail} from './Thumbnail';

/** What Remotion Studio shows before real props are passed in: the sample storyboard with estimated timing. */
const demoStoryboard = storyboardSchema.parse(demo);
const defaultProps: RenderProps = resolveStoryboard(demoStoryboard, estimateTiming(demoStoryboard, 'en'), {
  brand: DEFAULT_BRAND,
  episode: 1,
});

/** What Remotion Studio shows of a contact sheet: the sample video at the middle of each of its scenes. */
const defaultSheet: SheetProps = {
  video: defaultProps,
  tiles: defaultProps.scenes.map((scene) => ({frame: scene.from + Math.floor(scene.durationInFrames / 2), label: scene.id})),
  columns: 4,
  rows: 3,
};

/** The size and the length the "Short" composition takes for some props: what they say, or a 59-second Short's. */
export const shortMetadata = (props: RenderProps): {width: number; height: number; durationInFrames: number} => {
  const {width, height, durationInFrames} = shapeOf(props);
  return {width, height, durationInFrames};
};

/**
 * The size and the length the "Sheet" composition takes for some props: as large as its tiles need, and as long
 * as the video whose frames it shows. A sheet is one picture, but a tile can only be held at a frame its
 * composition has: Remotion holds every frame, also a frozen one, to the length of the composition it is drawn in,
 * so in a composition of one frame every tile would show frame 0.
 */
export const sheetMetadata = (props: SheetProps): {width: number; height: number; durationInFrames: number} => {
  const {width, height} = sheetLayout(props);
  return {width, height, durationInFrames: shapeOf(props.video).durationInFrames};
};

/** What Remotion Studio shows of a lesson: the committed 3-minute storyboard twice, as two chapters, with estimated timing. */
const lessonDemoStoryboard = storyboardV2Schema.parse(lessonDemo);
const lessonDemoSource = {storyboard: lessonDemoStoryboard, ...estimateTake(lessonDemoStoryboard, 'en')};
const defaultLesson: LessonProps = lessonProps(planLesson([lessonDemoSource, lessonDemoSource]), [lessonDemoSource, lessonDemoSource], {
  lessonId: 'mcp-end-to-end',
  title: 'MCP, end to end',
  brand: DEFAULT_BRAND,
});

/** The size and the length the "Lesson" composition takes for some props: always what they say. */
export const lessonMetadata = (props: LessonProps): {width: number; height: number; durationInFrames: number} => {
  const {width, height, durationInFrames} = shapeOf(props);
  return {width, height, durationInFrames};
};

/**
 * One composition draws every Short. It is a 59-second Short, 1080x1920 and 1770 frames, unless the props it is
 * handed say otherwise: a video of another format carries its frame and its length in its props (`shapeOf`), and
 * the composition takes its size and its length from them.
 *
 * "Lesson" draws the long widescreen video of a day, 1920x1080, as long as its props say: each chapter is a Short's
 * board, drawn on the left with Dr. Punch on the right (src/video/Lesson.tsx).
 *
 * "Thumbnail" is the lesson's thumbnail, one 1280x720 picture drawn from the same props (src/video/Thumbnail.tsx). It
 * is as long as the lesson only so that the picture of the diagram it holds still can be any frame of a chapter.
 *
 * "Sheet" is not a video: it is one picture of frames of a video side by side (`stills --sheet`), as large as the
 * tiles it is handed need (`sheetMetadata`).
 */
export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="Short"
      component={Short}
      width={WIDTH}
      height={HEIGHT}
      fps={FPS}
      durationInFrames={TOTAL_FRAMES}
      defaultProps={defaultProps}
      calculateMetadata={({props}) => shortMetadata(props)}
    />
    <Composition
      id="Lesson"
      component={Lesson}
      width={lessonMetadata(defaultLesson).width}
      height={lessonMetadata(defaultLesson).height}
      fps={FPS}
      durationInFrames={lessonMetadata(defaultLesson).durationInFrames}
      defaultProps={defaultLesson}
      calculateMetadata={({props}) => lessonMetadata(props)}
    />
    <Composition
      id="Thumbnail"
      component={Thumbnail}
      width={THUMBNAIL.width}
      height={THUMBNAIL.height}
      fps={FPS}
      durationInFrames={lessonMetadata(defaultLesson).durationInFrames}
      defaultProps={defaultLesson}
      calculateMetadata={({props}) => ({width: THUMBNAIL.width, height: THUMBNAIL.height, durationInFrames: lessonMetadata(props).durationInFrames})}
    />
    <Composition
      id="Sheet"
      component={Sheet}
      width={sheetMetadata(defaultSheet).width}
      height={sheetMetadata(defaultSheet).height}
      fps={FPS}
      durationInFrames={sheetMetadata(defaultSheet).durationInFrames}
      defaultProps={defaultSheet}
      calculateMetadata={({props}) => sheetMetadata(props)}
    />
  </>
);
