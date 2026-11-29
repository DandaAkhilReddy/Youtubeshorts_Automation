import type {FontName} from '../../kit/text';
import {canDraw, fitFontSize, textWidth} from '../../kit/text';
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

/** How a text the layout measured in one of its fonts is written on the board: a face, a weight and a size. */
export type HandSetting = SetFace & {size: number; hand: boolean};

/**
 * How a short text that the layout measured in its own font (`font` at `size`, `weight`) is written on the
 * whiteboard. In the handwriting when the handwriting can draw all of it, at the largest size at which it is no
 * wider than it was measured and never larger than `size`, so it takes no room the layout checks did not see, as
 * `labelSetting` does for the label of a box. When the handwriting cannot draw it, or would have to be set below
 * `HAND_LEAST` to fit, it is drawn exactly as it was measured.
 *
 * `alike` are texts shown together that must be set the same way, such as the rows stored under one box: if one of
 * them cannot be handwritten, none is. `room` is the most width any of them may take, when its box leaves it less
 * than its measured width.
 */
export function handSetting(text: string, size: number, font: 'latin' | 'mono', weight: number, alike: readonly string[] = [text], room = Infinity): HandSetting {
  const face = theme.display;
  const fits = (t: string): number => (face && canDraw(t, face.metrics) ? fitFontSize(t, Math.min(room, textWidth(t, size, font)), size, face.metrics) : 0);
  if (face && [text, ...alike].every((t) => fits(t) >= HAND_LEAST)) return {...face, size: fits(text), hand: true};
  return {family: font === 'mono' ? theme.fontMono : theme.fontLatin, weight, metrics: font, size, hand: false};
}
