/**
 * How the scenes of a video share their pictures: which scene carries on the picture of the scene before it
 * (carry.ts), which is carried on by the scene after it, and what each sets alike with the other scenes that draw
 * its picture (alike.ts). `Short` hands each scene what is worked out here, and the tests work it out here too, so
 * that they check what a video draws.
 *
 * Pure: no React.
 */
import type {AnyResolvedVisual} from '../../core/resolve';
import type {Rect} from '../theme';
import {alikeOverRuns, type Alike} from './alike';
import {samePicture} from './carry';

export type SceneRun = {
  /** The scene before draws the same picture: this one takes over from it without a cut. */
  carried: boolean;
  /** The scene after draws the same picture: this one dissolves into it, and stays on while it does. */
  continues: boolean;
  /** What this scene sets alike with every scene that draws its picture. */
  alike: Alike;
};

/** For each scene drawn on `stage`, in order: whether it carries a picture on or is carried on, and what it sets alike. */
export function sceneRuns(visuals: readonly AnyResolvedVisual[], stage: Rect): SceneRun[] {
  const carried = visuals.map((visual, index) => index > 0 && samePicture(visuals[index - 1]!, visual, stage));
  const alike = alikeOverRuns(visuals, carried);
  return visuals.map((_, index) => ({carried: carried[index]!, continues: carried[index + 1] ?? false, alike: alike[index]!}));
}
