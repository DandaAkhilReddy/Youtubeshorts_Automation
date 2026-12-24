/**
 * What the boxes of a scene do across its edges.
 *
 * A picture carried from one scene into the next (carry.ts) is drawn by both scenes while they dissolve, and the
 * dissolve only holds still what both draw alike. A box that acts (a person who talks, waits, looks up, cheers) is
 * worked out by each scene from its own messages, on its own frames: left to that, the customer of video 1 would stop
 * cheering the moment its scene ends, and for the frames of the dissolve two faces would show on one head. So each
 * scene is handed:
 *
 *  - `origin`: the frame of the whole video its visual's frame 0 is drawn at. A box acts on the video's twos and
 *    moves of itself (breathes, blinks, turns its hourglass over) by the video's clock, the same in both scenes;
 *  - `around`: the messages of the scenes next to it that draw its picture, timed in its own frames, so that what a
 *    box started to do in one scene goes on in the other, and both work out the same thing at the same moment.
 *
 * Pure: no React. `ShortBoard` hands each scene what is worked out here, and the tests work it out here too.
 */
import type {AnyResolvedVisual} from '../../core/resolve';
import type {Tempo} from '../templates';
import type {Rect} from '../theme';
import {hopLengths, layoutDiagram} from './diagram/layout';
import {messageHops, type Hop} from './diagram/state';
import {playScene} from './play';
import type {SceneRun} from './runs';

export type SceneActing = {
  /** The frame of the video at which the scene's visual (started early, when it is carried) is at its frame 0. */
  origin: number;
  /** The messages of the scenes on either side that draw the same picture, in the frames of this scene's visual. */
  around: Hop[];
};

/** For each scene of a video drawn on `stage`, in order: its clock's origin and the messages of its neighbours in its picture. */
export function sceneActing(scenes: ReadonlyArray<{visual: AnyResolvedVisual; from: number; durationInFrames: number}>, runs: readonly SceneRun[], stage: Rect, tempo: Tempo): SceneActing[] {
  const last = scenes.length - 1;
  // Each scene as SceneVisual plays it: started early when it is carried, and told how long it has.
  const plays = scenes.map((scene, index) => playScene(scene.visual, scene.durationInFrames, {isFirst: index === 0, isLast: index === last, carried: runs[index]?.carried ?? false, dissolveIn: runs[index]?.dissolveIn === true}));
  const origins = scenes.map((scene, index) => scene.from - plays[index]!.early);
  const hops = new Map<number, Hop[]>();
  const hopsOf = (index: number): Hop[] => {
    const known = hops.get(index);
    if (known) return known;
    const play = plays[index]!;
    let made: Hop[] = [];
    if (play.visual.type === 'diagram') {
      const layout = layoutDiagram(play.visual, stage);
      // Timed as DiagramScene times them.
      made = messageHops(play.visual, {entranceLead: play.entranceLead, ...(play.sceneFrames !== undefined ? {sceneFrames: play.sceneFrames} : {}), tempo, hopLength: hopLengths(play.visual, layout)});
    }
    hops.set(index, made);
    return made;
  };
  return scenes.map((_, index) => {
    const around: Hop[] = [];
    const take = (other: number): void => {
      const shift = origins[other]! - origins[index]!;
      for (const hop of hopsOf(other)) around.push({...hop, start: hop.start + shift, arrival: hop.arrival + shift});
    };
    if (scenes[index]!.visual.type === 'diagram') {
      // A box that glides over from one picture of style 2 to the next (scenes/handover.ts) is drawn by both too.
      if ((runs[index]?.carried || runs[index]?.dissolveIn) && index > 0) take(index - 1);
      if ((runs[index]?.continues || runs[index]?.dissolveOut) && index < last) take(index + 1);
    }
    return {origin: origins[index]!, around};
  });
}
