/**
 * Fitting short labels into boxes without measuring the DOM (which would make a
 * frame depend on layout timing). Character widths are read from the bundled
 * font files by scripts/gen-fonts.mjs, so a label is as wide on screen as it was
 * computed to be: capitals are not mistaken for average letters.
 */
import {TYPE, type Rect} from '../theme';
import {DISPLAY_WIDTHS, METRIC_CHARS, METRIC_WIDTHS} from './metrics.gen';

/** "latin" is the label font at weight 700, "heavy" the same family at 800 (title, hook), "mono" the technical font. */
export type LabelFont = keyof typeof METRIC_WIDTHS;
/** The display faces: each is the title face of one design. */
export type DisplayFont = keyof typeof DISPLAY_WIDTHS;
export type FontName = LabelFont | DisplayFont;

const WIDTHS = Object.fromEntries(
  Object.entries({...METRIC_WIDTHS, ...DISPLAY_WIDTHS}).map(([font, widths]) => [font, new Map(Array.from(METRIC_CHARS, (char, index) => [char, widths[index]!]))]),
) as Record<FontName, Map<string, number>>;

/**
 * Width assumed for a character the tables do not have, in thousandths of an em.
 * The browser sets most of them in a fallback font of the machine, at a width
 * nobody can know here, so they are counted wider than any such glyph Chrome was
 * measured to set: an emoji, 1248; an arrow or a CJK character, 1000; "✓", 884.
 * One that a label font draws but not every face does, such as "₹", is counted
 * far wider than it is. The validator keeps them all out of labels; the
 * narration that burned-in captions write can have one.
 */
const UNKNOWN: Record<FontName, number> = {latin: 1300, heavy: 1300, mono: 1300, shantell: 1300};

/**
 * Whether a face has every character of `text`. Only a display face can lack one (the label fonts define what is
 * allowed on screen); a text it cannot draw whole is set in the label font instead, so that no line mixes two faces.
 */
export const canDraw = (text: string, font: FontName): boolean => Array.from(text).every((char) => (WIDTHS[font].get(char) ?? -1) >= 0);

export type Fitted = {lines: string[]; fontSize: number};

/** Width of `text` set on one line, in px. Kerning is ignored; it only ever makes a line slightly shorter. */
export function textWidth(text: string, fontSize: number, font: FontName = 'latin'): number {
  const widths = WIDTHS[font];
  let units = 0;
  for (const char of text) {
    const width = widths.get(char);
    units += width === undefined || width < 0 ? UNKNOWN[font] : width;
  }
  return (units * fontSize) / 1000;
}

/** Largest font size, capped at `max`, at which `text` fits `width` on one line. */
export function fitFontSize(text: string, width: number, max: number, font: FontName = 'latin'): number {
  const em = textWidth(text, 1, font);
  return em <= 0 ? max : Math.min(max, width / em);
}

/** Whether every line of a fitted label really is no wider than `width`. */
export const fitsWidth = (fitted: Fitted, width: number, font: FontName = 'latin'): boolean =>
  fitted.lines.every((line) => textWidth(line, fitted.fontSize, font) <= width + 0.01);

/** Horizontal padding and border of a callout box. */
export const CALLOUT_CHROME = 50;
/** A callout is shrunk no further than this; a longer one wraps onto a second line instead. */
export const CALLOUT_MIN = 34;

/** Font size at which a callout fits `maxWidth` on one line, between `CALLOUT_MIN` and the usual callout size. */
export const calloutFontSize = (text: string, maxWidth: number): number =>
  Math.max(CALLOUT_MIN, fitFontSize(text, maxWidth - CALLOUT_CHROME, TYPE.callout));

/** Room a callout keeps to the sides of the stage. */
const CALLOUT_STAGE_MARGIN = 24;

/** Widest a callout may be on this stage. */
export const calloutMaxWidth = (stage: Rect): number => stage.width - CALLOUT_STAGE_MARGIN;

/** Width of the box a callout is drawn in. A text too long for one line at the smallest size takes the full width and wraps. */
export const calloutWidth = (text: string, maxWidth: number): number => Math.min(maxWidth, textWidth(text, calloutFontSize(text, maxWidth)) + CALLOUT_CHROME);
