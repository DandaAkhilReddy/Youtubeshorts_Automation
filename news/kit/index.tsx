// The program of the browser: one composition, "Film". Its length and its size come from the plan it is given.
import {Composition, registerRoot} from 'remotion';
import {FPS, H, setStage, W} from './core/zones';
import {Film, type FilmProps} from './video/Film';

const none = {plan: {frames: 1, shots: [], moments: [], cards: []}} as unknown as FilmProps;
registerRoot(() => (
  <Composition
    id="Film"
    component={Film}
    durationInFrames={1}
    fps={FPS}
    width={W}
    height={H}
    defaultProps={none}
    calculateMetadata={({props}) => {
      setStage((props.plan as {format?: string}).format, props.plan.form, props.plan.upper);
      return {durationInFrames: props.plan.frames, width: W, height: H};
    }}
  />
));
