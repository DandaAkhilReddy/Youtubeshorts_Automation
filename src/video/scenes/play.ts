/**
 * How a scene is played: which visual is drawn, from which of its frames, and
 * what its state function is told about the scene.
 *
 * The renderer (`SceneVisual`) and the layout lint's replay both ask here, so
 * the lint checks the frames that are drawn and not a scene of its own making.
 *
 * Pure: no React.
 */
import type {AnyResolvedVisual, ResolvedVisual} from '../../core/resolve';
import {CARRY_PRE_ROLL, preRoll} from './carry';
import type {SceneRole} from './transition';

/**
 * The first scene starts its opening this many frames early, so that its boxes are whole on frame 0. That frame
 * is the picture a feed shows before the video plays: it must not hold a half-drawn box or a label cut mid-word.
 * The slowest opening of a committed storyboard needs 25 frames (five boxes drawn in turn).
 */
export const FIRST_SCENE_LEAD = 27;

export type ScenePlay<V extends AnyResolvedVisual = ResolvedVisual> = {
  /** The visual that is drawn: the scene's own, or for a carried scene the same one started early. */
  visual: V;
  /** How far `visual` is ahead of the scene: frame `n` of the scene draws frame `n + early` of `visual`. */
  early: number;
  /** For the state function: how many frames before frame 0 the opening pop-in starts. */
  entranceLead: number;
  /** For the state function: the length of the scene in frames of `visual`, when another scene follows it. */
  sceneFrames: number | undefined;
};

export function playScene<V extends AnyResolvedVisual>(visual: V, durationInFrames: number, role: Pick<SceneRole, 'isFirst' | 'isLast' | 'carried' | 'dissolveIn'>): ScenePlay<V> {
  // A carried scene is run from before its first frame: its boxes are already standing when it takes over. So is a
  // scene of style 2 that dissolves over another picture, whose moves at the start are still watched: they are new.
  const early = role.carried || role.dissolveIn ? CARRY_PRE_ROLL : 0;
  return {
    visual: early > 0 ? preRoll(visual, early, role.carried ? 'carried' : 'dissolve') : visual,
    early,
    entranceLead: role.isFirst ? FIRST_SCENE_LEAD : 0,
    // The last scene never leaves, so its messages have no deadline to meet.
    sceneFrames: role.isLast ? undefined : durationInFrames + early,
  };
}
