/**
 * Where a panel of code goes: a panel across the stage with a tab on its top edge that names the listing, and one
 * row for each line. The listing is set in the technical font, whose characters are all one width, at the one size
 * at which its longest line fits the panel, so the font tables say exactly how wide every line is.
 *
 * Pure: no React, and nothing of the look.
 */
import type {Box} from '../../kit/geometry';
import {fitFontSize, textWidth} from '../../kit/text';
import type {Rect} from '../../theme';

export const CODE = {
  /** Room the panel keeps to the sides of the stage. */
  marginX: 16,
  /** Room inside the panel, left and right of the listing, and above and below it. */
  padX: 34,
  padY: 30,
  /** The largest and the smallest the listing is set. A line of 34 characters, the longest there is, fits at 38. */
  max: 40,
  least: 30,
  /** The height of a row, in em. */
  leading: 1.5,
  /** The tab: how tall it is, the size its title is written at most, the room beside the title, and how far in from the panel's left edge it starts. */
  tabHeight: 54,
  title: 28,
  tabPad: 22,
  tabInset: 26,
  /** How far the tab comes down over the panel's top edge, so that it sits on the panel and not above it. */
  tabSink: 12,
  /** How far the highlighter band keeps from the panel's sides. */
  bandInset: 14,
} as const;

export type CodeLayout = {
  panel: Box;
  /** The tab with the title, standing on the panel's top edge. */
  tab: Box;
  titleSize: number;
  /** The size the listing is set at, and the height of one of its rows. */
  fontSize: number;
  rowHeight: number;
  /** Where every line starts. */
  textX: number;
  /** The row of each line, across the inside of the panel. */
  rows: Box[];
};

export function layoutCode(visual: {title: string; lines: readonly string[]}, stage: Rect): CodeLayout {
  const width = stage.width - 2 * CODE.marginX;
  const inner = width - 2 * CODE.padX;
  const longest = visual.lines.reduce((a, b) => (textWidth(a, 1, 'mono') >= textWidth(b, 1, 'mono') ? a : b), '');
  const fontSize = Math.max(CODE.least, Math.min(CODE.max, fitFontSize(longest, inner, CODE.max, 'mono')));
  const rowHeight = Math.round(fontSize * CODE.leading);
  const height = 2 * CODE.padY + visual.lines.length * rowHeight;
  // The tab and the panel together sit in the middle of the stage.
  const above = CODE.tabHeight - CODE.tabSink;
  const top = stage.y + (stage.height - (above + height)) / 2 + above;
  const left = stage.x + CODE.marginX;

  const titleSize = Math.min(CODE.title, fitFontSize(visual.title, width - 2 * CODE.tabInset - 2 * CODE.tabPad, CODE.title, 'mono'));
  const tabWidth = textWidth(visual.title, titleSize, 'mono') + 2 * CODE.tabPad;
  return {
    panel: {cx: left + width / 2, cy: top + height / 2, w: width, h: height},
    tab: {cx: left + CODE.tabInset + tabWidth / 2, cy: top + CODE.tabSink - CODE.tabHeight / 2, w: tabWidth, h: CODE.tabHeight},
    titleSize,
    fontSize,
    rowHeight,
    textX: left + CODE.padX,
    rows: visual.lines.map((_, index) => ({cx: left + width / 2, cy: top + CODE.padY + (index + 0.5) * rowHeight, w: inner, h: rowHeight})),
  };
}

/**
 * The box of the highlighter band over the rows from `from` to `to`, both counted from 0 and either of them between
 * two rows while the band is on its way: as wide as the panel less `bandInset` at each side.
 */
export function bandBox(layout: CodeLayout, from: number, to: number): Box {
  const top = layout.rows[0]!.cy - layout.rowHeight / 2 + from * layout.rowHeight;
  const bottom = layout.rows[0]!.cy - layout.rowHeight / 2 + (to + 1) * layout.rowHeight;
  return {cx: layout.panel.cx, cy: (top + bottom) / 2, w: layout.panel.w - 2 * CODE.bandInset, h: bottom - top};
}
