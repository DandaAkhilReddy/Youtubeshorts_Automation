import React from 'react';
import {Composition} from 'remotion';
import demo from '../../content/storyboards/load-balancing.json';
import {DEFAULT_BRAND} from '../core/brand';
import {FPS, HEIGHT, TOTAL_FRAMES, WIDTH} from '../core/constants';
import {shapeOf} from '../core/format';
import {resolveStoryboard, type RenderProps} from '../core/resolve';
import {storyboardSchema} from '../core/storyboard';
import {estimateTiming} from '../core/timing';
import {Short} from './Short';

/** What Remotion Studio shows before real props are passed in: the sample storyboard with estimated timing. */
const demoStoryboard = storyboardSchema.parse(demo);
const defaultProps: RenderProps = resolveStoryboard(demoStoryboard, estimateTiming(demoStoryboard, 'en'), {
  brand: DEFAULT_BRAND,
  episode: 1,
});

/** The size and the length the "Short" composition takes for some props: what they say, or a 59-second Short's. */
export const shortMetadata = (props: RenderProps): {width: number; height: number; durationInFrames: number} => {
  const {width, height, durationInFrames} = shapeOf(props);
  return {width, height, durationInFrames};
};

/**
 * One composition draws every format. It is a 59-second Short, 1080x1920 and 1770 frames, unless the props it is
 * handed say otherwise: a video of another format carries its frame and its length in its props (`shapeOf`), and
 * the composition takes its size and its length from them.
 */
export const RemotionRoot: React.FC = () => (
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
);
