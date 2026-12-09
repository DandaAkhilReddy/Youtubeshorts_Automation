import React from 'react';
import {Composition} from 'remotion';
import demo from '../../content/storyboards/load-balancing.json';
import {DEFAULT_BRAND} from '../core/brand';
import {FPS, HEIGHT, TOTAL_FRAMES, WIDTH} from '../core/constants';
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

export const RemotionRoot: React.FC = () => (
  <Composition
    id="Short"
    component={Short}
    width={WIDTH}
    height={HEIGHT}
    fps={FPS}
    durationInFrames={TOTAL_FRAMES}
    defaultProps={defaultProps}
  />
);
