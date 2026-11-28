import type {ResolvedLog} from '../../../core/resolve';
import type {Box} from '../../kit/geometry';
import {cardMinHeight} from '../../kit/NodeCard';
import {fitFontSize, fitLabel, textWidth} from '../../kit/text';
import type {Rect} from '../../theme';

export const DEFAULT_CAPACITY = 6;

export type LogLayout = {
  capacity: number;
  /** Label block of each lane, in the order the lanes are declared. */
  cards: Box[];
  /** Vertical centre of each lane's row of cells. */
  rowY: number[];
  /** Icon size of the label blocks relative to a full-size NodeCard. */
  scale: number;
  cell: {
    /** Left edge of the first cell. */
    left: number;
    width: number;
    height: number;
    gap: number;
    /** Distance between the left edges of two neighbouring cells. */
    pitch: number;
    radius: number;
  };
  /** Faint tape drawn behind each lane's cells. */
  trackPad: number;
  /** One font size for every entry in the scene, so equal entries look equal in every lane. */
  entryFont: number;
  /** Letter spacing of entries: slightly negative when the longest one only just fits at the smallest size. */
  entryTracking: number;
  /** Small position numbers under the cells. */
  index: {font: number; offset: number; /** Height the numbers take up under a cell, gap included. */ room: number};
  /** Reader offset pointer, measured down from the bottom of a cell. */
  pointer: {offset: number; caret: number; chipHeight: number; chipWidth: number; font: number};
  /** Commit marker: a line through every lane with a chip on top. */
  commit: {top: number; bottom: number; chipHeight: number; chipWidth: number; font: number};
  packetRadius: number;
};

type LayoutInput = Pick<ResolvedLog, 'lanes' | 'capacity' | 'steps'>;

/** Reference card of the diagram scene; icon sizes are expressed relative to it. */
const CARD_W = 250;
const CARD_H = 196;
/** NodeCard never draws a label smaller than this, so the block must be wide enough for it. */
const CARD_LABEL_MIN = 30;
const CARD_LABEL_MAX = 42;
const CARD_PAD_X = 26;
/** Extra height over NodeCard's minimum, so the smallest icon is not the usual one. */
const ICON_EASE = 10;

/** Half the width of the commit marker's line. */
const MARKER_HALF = 2.5;
const LANE_GAP = 16;
const MIN_TEXT = 22;
const MIN_CELL_HEIGHT = 56;
/** Line height of the position numbers; the scene draws them with the same value. */
const INDEX_LINE_HEIGHT = 1.15;
const POINTER_LABEL = 'read';
const COMMIT_LABEL = 'commit';

/** Few lanes get bigger blocks and cells so the stage does not look empty. */
const sizing = (laneCount: number): {cardMin: number; cardMax: number; cellMax: number; ratio: number; pitchMax: number} =>
  laneCount === 1
    ? {cardMin: 220, cardMax: 250, cellMax: 150, ratio: 1.3, pitchMax: 0}
    : laneCount === 2
      ? {cardMin: 210, cardMax: 240, cellMax: 132, ratio: 1.14, pitchMax: 400}
      : laneCount === 3
        ? {cardMin: 196, cardMax: 228, cellMax: 116, ratio: 1.1, pitchMax: 310}
        : {cardMin: 184, cardMax: 220, cellMax: 104, ratio: 1.1, pitchMax: 250};

/** The two halves NodeCard would break a label into: at the space nearest the middle. */
const halves = (label: string): string[] => {
  const middle = label.length / 2;
  let split = -1;
  for (let i = 0; i < label.length; i++) {
    if (label[i] === ' ' && (split < 0 || Math.abs(i - middle) < Math.abs(split - middle))) split = i;
  }
  return split < 0 ? [label] : [label.slice(0, split), label.slice(split + 1)];
};

/**
 * Width a NodeCard needs for `label`. One comfortable line when the block may be
 * that wide; otherwise the two halves NodeCard will break it into, or the whole
 * label at the smallest size it is drawn at.
 */
const cardWidthFor = (label: string, widest: number): number => {
  const oneLine = textWidth(label, CARD_LABEL_MAX * 0.86) + CARD_PAD_X + 2;
  if (oneLine <= widest) return oneLine;
  const parts = halves(label);
  const size = parts.length > 1 ? 34 : CARD_LABEL_MIN;
  return Math.max(...parts.map((part) => textWidth(part, size))) + CARD_PAD_X + 4;
};

export function layoutLog(visual: LayoutInput, stage: Rect): LogLayout {
  const capacity = visual.capacity ?? DEFAULT_CAPACITY;
  const laneCount = Math.max(1, visual.lanes.length);
  const size = sizing(laneCount);
  const hasReads = visual.steps.some((s) => s.do === 'read');
  const hasCommit = visual.steps.some((s) => s.do === 'commit');
  const hasIcons = visual.lanes.some((lane) => lane.kind !== undefined);

  // Horizontal: label block, then the cells share what is left.
  const cardW = Math.min(size.cardMax, Math.max(size.cardMin, ...visual.lanes.map((lane) => cardWidthFor(lane.label, size.cardMax))));
  // Long logs give up spacing before they give up cell width: five characters have to fit in a cell.
  const tight = capacity >= 7;
  const gap = tight ? 4 : 8;
  const trackPad = tight ? 5 : 8;
  const cardGap = trackPad + (tight ? 10 : 14);
  // When every cell is committed the marker stands just outside the tape, and needs room there.
  const rightPad = trackPad + (hasCommit ? 3 + 2 * MARKER_HALF + 2 : 2);
  const roomForCells = stage.width - cardW - cardGap - rightPad;
  const cellW = Math.min(size.cellMax, (roomForCells - (capacity - 1) * gap) / capacity);
  const cellsWidth = capacity * cellW + (capacity - 1) * gap;
  const blockLeft = stage.x + (stage.width - (cardW + cardGap + cellsWidth + rightPad)) / 2;
  const cellLeft = blockLeft + cardW + cardGap;

  // What hangs under and above a row of cells.
  const indexFont = Math.round(Math.min(28, Math.max(MIN_TEXT, cellW * 0.25)));
  const indexOffset = 6;
  const indexRoom = indexOffset + indexFont * INDEX_LINE_HEIGHT;
  const pointerFont = cellW >= 96 ? 26 : MIN_TEXT + 1;
  const chipHeight = Math.round(pointerFont * 1.5);
  const caret = 11;
  const pointerOffset = indexRoom + 3;
  const under = indexRoom + (hasReads ? 3 + caret + chipHeight + 4 : 0);
  const commitFont = laneCount <= 2 ? 26 : 24;
  const commitChipH = Math.round(commitFont * 1.55);
  const commitOvershoot = 12;
  const over = hasCommit ? commitOvershoot + 4 + commitChipH : 0;

  // Every block is the same height: enough for the tallest label, plus a small icon when any lane has one.
  // (Scale 0 asks NodeCard for its height with the smallest icon; the icon grows when the block is taller.)
  const cardNeed = Math.max(
    ...visual.lanes.map((lane) => {
      if (hasIcons) return cardMinHeight(lane.label, cardW, 0) + ICON_EASE;
      const fitted = fitLabel(lane.label, cardW - CARD_PAD_X, CARD_LABEL_MAX, CARD_LABEL_MIN);
      return fitted.lines.length * fitted.fontSize * 1.08 + 34;
    }),
  );

  // Vertical: lanes are packed column by column, because a lane's pointer and the
  // next lane's label block never share a column. Cells shrink until that fits.
  const avail = stage.height;
  let cellH = cellW * size.ratio;
  let cardH = 0;
  let above = 0;
  let below = 0;
  let pitch = 0;
  for (;;) {
    // A block with an icon stands taller than its tape; a label on its own lines up with it.
    cardH = Math.max(cardNeed, hasIcons ? Math.min(cellH + 48, CARD_H + 8) : cellH + 2 * trackPad);
    above = Math.max(cardH / 2, cellH / 2 + over);
    below = Math.max(cardH / 2, cellH / 2 + under);
    pitch = laneCount > 1 ? Math.min(size.pitchMax, (avail - above - below) / (laneCount - 1)) : 0;
    const fits = laneCount > 1 ? pitch >= Math.max(cardH, cellH + under) + LANE_GAP : above + below <= avail;
    if (fits || cellH <= MIN_CELL_HEIGHT) break;
    cellH -= 2;
  }
  const total = above + below + pitch * (laneCount - 1);
  const firstY = stage.y + (stage.height - total) / 2 + above;

  const rowY = visual.lanes.map((_, index) => firstY + index * pitch);
  const cards = rowY.map((cy) => ({cx: blockLeft + cardW / 2, cy, w: cardW, h: cardH}));

  // One size for every entry: the longest text in the scene decides.
  const longest = visual.steps.reduce((max, s) => (s.do === 'append' ? Math.max(max, Array.from(s.text).length) : max), 1);
  const entryFit = fitFontSize('x'.repeat(longest), cellW - Math.max(12, cellW * 0.2), 46, 'mono');
  const entryFont = Math.max(MIN_TEXT, Math.min(cellH * 0.36, entryFit));

  const lastY = rowY[rowY.length - 1] ?? firstY;
  return {
    capacity,
    cards,
    rowY,
    scale: Math.min(cardW / CARD_W, cardH / CARD_H, 1.24),
    cell: {left: cellLeft, width: cellW, height: cellH, gap, pitch: cellW + gap, radius: Math.round(Math.min(18, cellW * 0.16))},
    trackPad,
    entryFont,
    entryTracking: entryFit < MIN_TEXT ? -0.4 : 0,
    index: {font: indexFont, offset: indexOffset, room: indexRoom},
    pointer: {
      offset: pointerOffset,
      caret,
      chipHeight,
      chipWidth: Math.round(textWidth(POINTER_LABEL, pointerFont, 'mono') + 22),
      font: pointerFont,
    },
    commit: {
      top: firstY - cellH / 2 - commitOvershoot,
      bottom: lastY + cellH / 2 + commitOvershoot,
      chipHeight: commitChipH,
      chipWidth: Math.round(textWidth(COMMIT_LABEL, commitFont, 'mono') + 26),
      font: commitFont,
    },
    packetRadius: Math.max(9, Math.min(13, cellW * 0.14)),
  };
}

/** Centre of cell `slot` (0-based, may be fractional while something slides) in lane `lane`. */
export const cellCentre = (layout: LogLayout, lane: number, slot: number): {x: number; y: number} => ({
  x: layout.cell.left + slot * layout.cell.pitch + layout.cell.width / 2,
  y: layout.rowY[lane] ?? 0,
});

/**
 * X of the boundary just after `count` cells: where the commit marker stands when
 * `count` entries are committed. After the last cell there is no gap to stand in,
 * so the marker steps outside the tape instead of covering its edge.
 */
export const boundaryX = (layout: LogLayout, count: number): number => {
  const {left, pitch, gap} = layout.cell;
  const past = Math.max(0, count - (layout.capacity - 1));
  return left + count * pitch - gap / 2 + past * (gap / 2 + layout.trackPad + 3 + MARKER_HALF - gap);
};

export type CopyRun = {
  x: number;
  /** Y of the edge of the source cell the copy leaves from. */
  edge: number;
  down: boolean;
  /** The drawn line, one piece per gap between two lanes, each from `start` to `tip` in the direction of travel. */
  pieces: Array<{start: number; tip: number}>;
};

/**
 * The vertical run a copy makes from lane `from` to the same cell of lane `to`.
 * The line is cut into one piece per gap, so that it passes behind a lane in
 * between instead of striking through its tape and its position numbers.
 */
export const copyRun = (layout: LogLayout, from: number, to: number, slot: number): CopyRun => {
  const down = to >= from;
  const half = layout.cell.height / 2;
  const numbers = layout.index.room + 2;
  const tape = layout.trackPad + 3;
  const y = (lane: number): number => layout.rowY[lane] ?? 0;
  const pieces: CopyRun['pieces'] = [];
  for (let lane = from; lane !== to; lane += down ? 1 : -1) {
    pieces.push(down ? {start: y(lane) + half + numbers, tip: y(lane + 1) - half - tape} : {start: y(lane) - half - tape, tip: y(lane - 1) + half + numbers});
  }
  return {x: cellCentre(layout, from, slot).x, edge: y(from) + (down ? half : -half), down, pieces};
};

export {COMMIT_LABEL, INDEX_LINE_HEIGHT, MARKER_HALF, POINTER_LABEL};
