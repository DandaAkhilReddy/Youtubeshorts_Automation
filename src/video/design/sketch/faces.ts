import type {FontName} from '../../kit/text';
import {canDraw} from '../../kit/text';
import {TYPE, theme} from '../../theme';

export type SetFace = {family: string; weight: number; metrics: FontName};

/**
 * The handwriting of the whiteboard (the look's display face) for a text it can draw whole; otherwise the label
 * font at `fallback`, so that no line mixes two faces and every text is measured with the widths it is drawn in.
 */
export function faceFor(text: string, fallback: 'heavy' | 'latin' | 'mono'): SetFace {
  const face = theme.display;
  if (face && canDraw(text, face.metrics)) return face;
  return {family: fallback === 'mono' ? theme.fontMono : theme.fontLatin, weight: fallback === 'heavy' ? 800 : 700, metrics: fallback};
}

/** The smallest size anything is handwritten at: nothing on a diagram goes below `TYPE.small`. */
export const HAND_LEAST = TYPE.small;
