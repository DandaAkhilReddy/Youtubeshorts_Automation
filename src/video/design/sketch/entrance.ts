import {clamp01, easeOut} from '../../kit/anim';
import type {Entrance} from '../../kit/entrance';

/**
 * How a box comes onto the whiteboard: it is not moved, grown or faded in, it is drawn. The box is there at
 * full size from its first frame; its shell strokes the outline in and lays the wash on (see Shell.tsx), and this
 * clip writes what is inside it from left to right once the outline is mostly drawn.
 */
export function sketchEntrance(appear: number): Entrance {
  const shown = clamp01(appear);
  const written = clamp01((shown - 0.32) / 0.58);
  return {
    opacity: shown <= 0.001 ? 0 : 1,
    scale: 1,
    rise: 0,
    rotate: 0,
    clip: written >= 0.999 ? undefined : `inset(-30px ${((1 - easeOut(written)) * 100).toFixed(2)}% -30px -30px)`,
  };
}
