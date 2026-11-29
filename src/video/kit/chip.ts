/**
 * The small boxes of text drawn over the picture (message labels, arrow labels,
 * stored rows, notes, badges) take their corners, borders and fill from the
 * look, so a design can restyle all of them at once. Sizes and places are never
 * touched here: those are the layout's, and the lint measures them.
 */
import {hexToRgba, theme} from '../theme';

/** Corner radius of a chip that the first design draws with radius `r`. */
export const chipRadius = (r: number): number => r * theme.chips.round;

/** Border width of a chip that the first design draws with a border of `w` px. */
export const chipBorder = (w: number): number => w * theme.chips.border;

/** Border colour of a chip that stands for something of the colour `own`. */
export const chipEdge = (own: string): string => theme.chips.borderColor ?? own;

/** Fill and text colour of a chip that stands for something of the colour `own`. `alpha` thins a plain fill. */
export const chipFace = (own: string, alpha = 1): {fill: string; text: string} =>
  theme.chips.fill === 'solid' ? {fill: own, text: theme.onColor} : {fill: alpha < 1 ? hexToRgba(theme.chip, alpha) : theme.chip, text: own};

/** The hard shadow of the look under a chip, as a CSS box-shadow; null when the look has none. */
export const chipDrop = (): string | null =>
  theme.chips.drop > 0 ? `${theme.chips.drop}px ${theme.chips.drop}px 0 ${theme.chips.borderColor ?? theme.text}` : null;
