/**
 * How one scene gives way to the next. Kept apart from the component that
 * applies it so that a scene's pure state code can read the timings: a scene
 * that knows when it starts to leave can make sure its last move is over by then.
 */
import {easeOut, ramp} from '../kit/anim';

export const ENTER_FRAMES = 10;
export const EXIT_FRAMES = 8;

/**
 * Frames over which a scene dissolves into one that continues its picture (see
 * carry.ts). The scene that leaves stays on screen this long after its end.
 */
export const CARRY_FRAMES = 8;

export type SceneRole = {
  /** The first scene skips its fade-in so frame 0 is never blank. */
  isFirst: boolean;
  /** The last scene skips its fade-out and holds until the video ends. */
  isLast: boolean;
  /** The scene before this one drew the same picture. */
  carried: boolean;
  /** The scene after this one draws the same picture. */
  continues: boolean;
};

export type SceneFade = {
  opacity: number;
  /** Vertical offset in px: a new picture rises into place and an old one sinks away. A carried picture does not move. */
  slide: number;
  /**
   * True while the scene is dissolving in over the scene it continues. Its pixels
   * are then added to that scene's instead of being painted over them, and since
   * the two opacities always add up to one, whatever both scenes draw (solid or
   * translucent) stays exactly as it is while the rest cross-fades.
   */
  additive: boolean;
};

/** Opacity and offset of a scene at one of its frames. A scene that is continued is asked about frames past its end too. */
export function sceneFade(frame: number, durationInFrames: number, role: SceneRole): SceneFade {
  const enter = role.isFirst ? 1 : role.carried ? ramp(frame, 0, CARRY_FRAMES) : easeOut(ramp(frame, 0, ENTER_FRAMES));
  const exit = role.isLast ? 0 : role.continues ? ramp(frame, durationInFrames, CARRY_FRAMES) : easeOut(ramp(frame, durationInFrames - EXIT_FRAMES, EXIT_FRAMES));
  return {
    opacity: enter * (1 - exit),
    slide: (role.carried ? 0 : (1 - enter) * 26) - (role.continues ? 0 : exit * 18),
    additive: role.carried && !role.isFirst && frame < CARRY_FRAMES,
  };
}
