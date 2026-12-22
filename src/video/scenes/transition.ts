/**
 * How one scene gives way to the next. Kept apart from the component that
 * applies it so that a scene's pure state code can read the timings: a scene
 * that knows when it starts to leave can make sure its last move is over by then.
 */
import {easeOut, ramp} from '../kit/anim';
import {STEADY_TEMPO, type BoardMotion, type Tempo} from '../templates';

export const ENTER_FRAMES = 10;
export const EXIT_FRAMES = 8;

/**
 * Frames over which a scene dissolves into one that continues its picture (see
 * carry.ts). The scene that leaves stays on screen this long after its end.
 */
export const CARRY_FRAMES = 8;

/**
 * Frames over which a scene of style 2 cross-dissolves over the scene before it, which draws another picture: the one
 * that leaves stays on this long after its end, so the stage is never empty between the two.
 */
export const DISSOLVE_FRAMES = 10;

export type SceneRole = {
  /** The first scene skips its fade-in so frame 0 is never blank. */
  isFirst: boolean;
  /** The last scene skips its fade-out and holds until the video ends. */
  isLast: boolean;
  /** The scene before this one drew the same picture. */
  carried: boolean;
  /** The scene after this one draws the same picture. */
  continues: boolean;
  /** Style 2: the scene before draws another picture, and this one cross-dissolves over it. */
  dissolveIn?: boolean;
  /** Style 2: the scene after draws another picture, and this one stays on while that one dissolves over it. */
  dissolveOut?: boolean;
  /** Style 2: frames a dissolving-in scene waits before it starts to come in (a prescription is still on). */
  wait?: number;
  /** Style 2: frames a dissolved-over scene stays past its end before it starts to leave (the next one waits). */
  holds?: number;
  /** The scene opens a new part of the video (or its recap): on a board the stage stands empty longer before it. */
  newPart?: boolean;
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

/**
 * Opacity and offset of a scene at one of its frames. A scene that is continued is asked about frames past its end too.
 *
 * `change` is how long a change of picture takes in the tempo of the video (`Tempo.change`): the old picture leaves
 * over its last frames, the stage may stay empty for a few, and the new one comes in. Left out, it is the steady
 * tempo of a 59-second Short, `EXIT_FRAMES` out and `ENTER_FRAMES` in with nothing between. A picture never takes
 * longer to leave than `EXIT_FRAMES`: the last moves of a scene are timed to be over by then. `board` is the motion
 * of a board (`Tempo.board`), when the tempo has one.
 */
export function sceneFade(frame: number, durationInFrames: number, role: SceneRole, change: Tempo['change'] = STEADY_TEMPO.change, board?: BoardMotion): SceneFade {
  // On a board a picture leaves over the frames its tempo says, by opacity only, and the stage stands empty longer
  // before a new part: the moves of its scenes are timed to that (`lateReserve` in diagram/state.ts).
  const leave = board ? change.leave : Math.min(EXIT_FRAMES, change.leave);
  const empty = board && role.newPart ? board.change.emptyAtPart : change.empty;
  // A cross-dissolve is linear and starts on the scene's first frame, so that the two opacities add up to one.
  const dissolveIn = role.dissolveIn === true && !role.carried;
  const dissolveOut = role.dissolveOut === true && !role.continues;
  const wait = dissolveIn ? (role.wait ?? 0) : 0;
  const holds = dissolveOut ? (role.holds ?? 0) : 0;
  const enter = role.isFirst ? 1 : role.carried ? ramp(frame, 0, CARRY_FRAMES) : dissolveIn ? ramp(frame, wait, DISSOLVE_FRAMES) : easeOut(ramp(frame, empty, change.enter));
  const exit = role.isLast ? 0 : role.continues ? ramp(frame, durationInFrames, CARRY_FRAMES) : dissolveOut ? ramp(frame, durationInFrames + holds, DISSOLVE_FRAMES) : easeOut(ramp(frame, durationInFrames - leave, leave));
  return {
    opacity: enter * (1 - exit),
    slide: board ? 0 : (role.carried || dissolveIn ? 0 : (1 - enter) * 26) - (role.continues || dissolveOut ? 0 : exit * 18),
    additive: !role.isFirst && ((role.carried && frame < CARRY_FRAMES) || (dissolveIn && frame < wait + DISSOLVE_FRAMES)),
  };
}

/** Frames a card over the stage (the full-size subscribe animation) takes to come. */
export const COVER_FRAMES = 6;

/**
 * How much of a picture is left once a card over the stage starts to cover it at `from`: it leaves by opacity while
 * the card comes, so that it is gone when the card is whole (and no slower than a picture leaves at a change of
 * scene in this tempo), and stays away.
 */
export const coveredFade = (frame: number, from: number, change: Tempo['change'] = STEADY_TEMPO.change): number =>
  1 - easeOut(ramp(frame, from, Math.max(1, Math.min(COVER_FRAMES, change.leave))));
