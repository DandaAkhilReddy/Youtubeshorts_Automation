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
 * How far the ink of a text can reach above its baseline and below it, in em, in the handwriting and in the
 * technical font, from the bundled font files. In plain ASCII "#" and "$" reach highest and "[" and "Q" lowest; a
 * text with any other character, such as an accented capital, reaches higher (`accented`). A mark drawn round a
 * line of text keeps clear of this, whatever its letters.
 */
export const INK_REACH = {
  hand: {up: 0.82, down: 0.27},
  mono: {up: 0.87, down: 0.18},
  accented: {hand: {up: 1.02, down: 0.27}, mono: {up: 1.01, down: 0.22}},
} as const;

/** How far the ink of any of `texts` can reach, set in a face measured as `metrics` (`INK_REACH`). */
export function inkReach(texts: readonly string[], metrics: FontName): {up: number; down: number} {
  const face = metrics === 'mono' ? 'mono' : 'hand';
  return texts.some((text) => /[^\x20-\x7e]/.test(text)) ? INK_REACH.accented[face] : INK_REACH[face];
}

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

/**
 * One setting for texts that are shown side by side, such as the keys of a ring or the entries of a log: the
 * handwriting at the one size every one of them fits as it was measured (`handSetting`), so that equal texts look
 * equal; or, when one of them cannot be handwritten, all of them as they were measured.
 */
export function handAlike(text: string, size: number, font: 'latin' | 'mono', weight: number, texts: readonly string[]): HandSetting {
  const own = handSetting(text, size, font, weight, texts);
  if (!own.hand) return own;
  return {...own, size: Math.min(...[text, ...texts].map((t) => handSetting(t, size, font, weight, [t]).size))};
}

/**
 * How a text is written that the layout gives a room `room` px wide at `size` but never measured the width of,
 * such as the number under a cell of a log or the count in the middle of a hash ring: in the handwriting at the
 * largest size up to `size` at which it, and every text of `alike`, fits the room, when that is `HAND_LEAST` or
 * more; else as the layout sets it, in `font` at `size`.
 */
export function handInRoom(text: string, size: number, room: number, font: 'latin' | 'mono', weight: number, alike: readonly string[] = [text]): HandSetting {
  const face = theme.display;
  const all = [text, ...alike];
  if (face && all.every((t) => canDraw(t, face.metrics))) {
    const fit = Math.min(...all.map((t) => fitFontSize(t, room, size, face.metrics)));
    if (fit >= HAND_LEAST) return {...face, size: fit, hand: true};
  }
  return {family: font === 'mono' ? theme.fontMono : theme.fontLatin, weight, metrics: font, size, hand: false};
}
