/**
 * Fitting short labels into boxes without measuring the DOM (which would make a
 * frame depend on layout timing). Widths are estimated from average glyph
 * widths of the two bundled Latin fonts, with a small safety margin.
 */

/** Average advance of a character, in em, for the fonts used on diagrams. */
const ADVANCE = {latin: 0.53, mono: 0.61} as const;

export type Fitted = {lines: string[]; fontSize: number};

export const textWidth = (text: string, fontSize: number, font: keyof typeof ADVANCE = 'latin'): number =>
  Array.from(text).length * fontSize * ADVANCE[font];

/** Largest font size, capped at `max`, at which `text` fits `width` on one line. */
export const fitFontSize = (text: string, width: number, max: number, font: keyof typeof ADVANCE = 'latin'): number =>
  Math.min(max, width / Math.max(1, Array.from(text).length * ADVANCE[font]));

/**
 * Fit a label into `width`: one line when it stays readable, otherwise two lines
 * split at the space nearest the middle, otherwise shrunk as far as `min`.
 */
export function fitLabel(text: string, width: number, max: number, min: number): Fitted {
  const oneLine = fitFontSize(text, width, max);
  // A single line is preferred unless it would have to shrink noticeably.
  if (oneLine >= max * 0.86 || !text.includes(' ')) return {lines: [text], fontSize: Math.max(min, oneLine)};

  const middle = text.length / 2;
  let split = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ' ' && (split < 0 || Math.abs(i - middle) < Math.abs(split - middle))) split = i;
  }
  const lines = [text.slice(0, split), text.slice(split + 1)];
  const longest = lines[0]!.length >= lines[1]!.length ? lines[0]! : lines[1]!;
  const twoLine = fitFontSize(longest, width, max * 0.92);
  return twoLine > oneLine ? {lines, fontSize: Math.max(min, twoLine)} : {lines: [text], fontSize: Math.max(min, oneLine)};
}
