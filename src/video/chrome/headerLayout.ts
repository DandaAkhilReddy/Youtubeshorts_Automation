/**
 * Sizes of the header's two lines of text, computed from the real character
 * widths so that neither can run past the header however long a title or a
 * series label is. Pure, so it can be checked against every title of the
 * curriculum without rendering anything.
 */
import {fitFontSize, textWidth} from '../kit/text';
import {HEADER} from '../theme';

const TITLE_MAX = 92;
/** How much larger than its final size the title opens. */
const TITLE_POP = 1.16;
const LABEL_MAX = 27;
/** Letter spacing of the series label, as a share of its font size. */
const LABEL_TRACKING = 1 / 9;
const BADGE_FONT = 25;
const BADGE_PAD_X = 16;
/** Smallest gap between the series label and the episode badge. */
const LABEL_GAP = 24;

export type TitleFit = {
  fontSize: number;
  /** Scale the title opens at, at most `TITLE_POP`: a long title has less room to grow into. */
  peak: number;
};

export function fitTitle(title: string): TitleFit {
  const fontSize = Math.floor(fitFontSize(title, HEADER.width - 12, TITLE_MAX, 'heavy'));
  const width = textWidth(title, fontSize, 'heavy');
  return {fontSize, peak: width <= 0 ? TITLE_POP : Math.max(1, Math.min(TITLE_POP, HEADER.width / width))};
}

/** Text of the episode badge, e.g. "#012". */
export const badgeText = (episode: number): string => `#${String(episode).padStart(3, '0')}`;

export const badgeWidth = (episode: number | null): number =>
  episode === null ? 0 : textWidth(badgeText(episode), BADGE_FONT, 'mono') + 2 * BADGE_PAD_X;

/** The small line above the title: the series name, then the area of system design the video belongs to. */
export const seriesLabel = (seriesName: string, kicker: string | null): string => (kicker ? `${seriesName}  /  ${kicker.toUpperCase()}` : seriesName);

export type LabelFit = {fontSize: number; letterSpacing: number};

/** Size of the series label: as large as usual unless it would reach the episode badge. */
export function fitSeriesLabel(label: string, episode: number | null): LabelFit {
  const badge = badgeWidth(episode);
  const room = HEADER.width - (badge > 0 ? badge + LABEL_GAP : 0);
  const count = Array.from(label).length;
  // Width at size 1: the characters plus the spacing after each of them.
  const em = textWidth(label, 1, 'mono') + count * LABEL_TRACKING;
  const fontSize = em <= 0 ? LABEL_MAX : Math.min(LABEL_MAX, room / em);
  return {fontSize, letterSpacing: fontSize * LABEL_TRACKING};
}

export const HEADER_TEXT = {BADGE_FONT, BADGE_PAD_X} as const;
