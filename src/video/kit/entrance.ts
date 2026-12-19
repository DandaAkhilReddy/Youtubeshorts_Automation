import {theme} from '../theme';
import {clamp01, easeOut} from './anim';

export type Entrance = {
  opacity: number;
  scale: number;
  /** How far below its place the card still is, in px. */
  rise: number;
  /** How far it is still turned, in degrees. */
  rotate: number;
  /** A CSS clip-path for the panel of the card while it is being drawn in; undefined once it is whole. */
  clip: string | undefined;
};

/**
 * How a card that is `appear` of the way in is drawn, in the way the template
 * brings cards in. `appear` runs from 0 to 1, and a little over while it bounces.
 */
export function entrance(appear: number): Entrance {
  const shown = clamp01(appear);
  switch (theme.motion.entrance) {
    case 'rise':
      return {opacity: shown, scale: 1, rise: (1 - shown) * 34, rotate: 0, clip: undefined};
    case 'fade':
      return {opacity: shown, scale: 0.94 + 0.06 * shown, rise: 0, rotate: 0, clip: undefined};
    case 'wipe':
      // Drawn from the left edge to the right one. The clip is dropped at the end, or it would cut the glow of a finished card.
      return {opacity: shown > 0.01 ? 1 : 0, scale: 1, rise: 0, rotate: 0, clip: shown >= 0.995 ? undefined : `inset(-40px ${((1 - easeOut(shown)) * 100).toFixed(2)}% -40px -40px)`};
    case 'snap':
      // Off, half lit, on: no in-between sizes, like a screen coming alive.
      return {opacity: shown < 0.2 ? 0 : shown < 0.5 ? 0.5 : 1, scale: 1, rise: 0, rotate: 0, clip: undefined};
    case 'pop':
      return {opacity: shown, scale: 0.55 + 0.45 * appear, rise: 0, rotate: 0, clip: undefined};
  }
}
