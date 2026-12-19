/**
 * Where a lesson's thumbnail puts its pieces, worked out from the font tables alone (src/video/kit/text.ts), so that a
 * test can hold every lesson's title to fitting without a browser. Drawn by src/video/Thumbnail.tsx.
 */
import type {RenderProps} from '../core/resolve';
import {textWidth} from './kit/text';
import type {Face} from './templates/types';
import {theme} from './theme';

/** The thumbnail of a lesson: YouTube's size for one, 16:9. */
export const THUMBNAIL = {width: 1280, height: 720} as const;
/** The room every side of the thumbnail that the title keeps from its edges. */
export const THUMBNAIL_MARGIN = 56;
/** Where the title is written: the left part of the thumbnail, clear of Dr. Punch on the right. */
export const THUMBNAIL_TITLE = {x: THUMBNAIL_MARGIN, y: THUMBNAIL_MARGIN, width: 620, height: THUMBNAIL.height - 2 * THUMBNAIL_MARGIN} as const;
/** Dr. Punch's picture (public/cast/photo/doctor.webp, 597 x 748), drawn this tall, standing on the bottom edge at the right. */
export const THUMBNAIL_DOCTOR = (() => {
  const height = 690;
  const width = Math.round((597 / 748) * height);
  return {x: THUMBNAIL.width - width - 8, y: THUMBNAIL.height - height, width, height};
})();
/** The largest and smallest the title is written, and at most how many lines. */
const TITLE_MOST = 150;
const TITLE_LEAST = 56;
const TITLE_LINES = 3;
/** Line pitch, as a share of the size. */
const TITLE_PITCH = 1.08;
/** Fewer lines are written when the title is still this share of the largest it could be on more. */
const FEWER_LINES = 0.7;
/** How much longer a line may be to break the title where it pauses, after a comma or a colon. */
const PAUSE_BREAK = 0.3;
/** How faint the piece of the day's diagram behind the title is. */
export const THUMBNAIL_DIAGRAM_OPACITY = 0.13;

/** The face the title is written in: the template's handwriting, or its label font when it has none. */
export const thumbnailFace = (): Face => theme.display ?? {family: theme.fontLatin, weight: 800, metrics: 'heavy'};

export type ThumbnailTitle = {size: number; lines: Array<{text: string; width: number}>; pitch: number; top: number};

/**
 * The title broken into lines and sized: as large as it fits `THUMBNAIL_TITLE` on at most `TITLE_LINES` lines, measured
 * with the font tables (never in a browser), each count of lines broken where its longest line is shortest, on fewer
 * lines when that keeps it within a fifth of the largest it could be, and the block centred up and down. A word too
 * long for a line at the least size is written at that size all the same: the test of every lesson's title holds
 * that none is.
 */
export function thumbnailTitle(title: string, face: Face = thumbnailFace()): ThumbnailTitle {
  const words = title.split(/\s+/).filter((word) => word !== '');
  const box = THUMBNAIL_TITLE;
  const em = (text: string): number => textWidth(text, 1, face.metrics);
  /** The words broken into exactly `count` lines so that the longest is shortest, at a size of 1. */
  const balanced = (count: number): string[] | null => {
    if (count > words.length) return null;
    let best: {lines: string[]; widest: number} | null = null;
    const visit = (from: number, left: number, lines: string[]): void => {
      if (left === 1) {
        const all = [...lines, words.slice(from).join(' ')];
        // A line that ends on a comma or a colon is where a reader pauses: such a break may make the longest line
        // a little longer ("MCP," then "end to end", not "MCP, end" then "to end").
        const pauses = all.slice(0, -1).filter((line) => /[,:;]$/u.test(line)).length;
        const widest = Math.max(...all.map(em)) * (1 - PAUSE_BREAK * pauses);
        if (!best || widest < best.widest - 1e-9) best = {lines: all, widest};
        return;
      }
      for (let to = from + 1; to <= words.length - left + 1; to++) visit(to, left - 1, [...lines, words.slice(from, to).join(' ')]);
    };
    visit(0, count, []);
    return best === null ? null : (best as {lines: string[]}).lines;
  };
  /** How large `lines` can be written in the box, in whole px, down to the least size. */
  const sizeOf = (lines: readonly string[]): number =>
    Math.max(TITLE_LEAST, Math.min(TITLE_MOST, Math.floor(Math.min(box.width / Math.max(...lines.map(em)), box.height / (lines.length * TITLE_PITCH)))));
  const options = Array.from({length: Math.min(TITLE_LINES, Math.max(1, words.length))}, (_, k) => balanced(k + 1))
    .filter((lines): lines is string[] => lines !== null)
    .map((lines) => ({lines, size: sizeOf(lines)}));
  const best = Math.max(TITLE_LEAST, ...options.map((option) => option.size));
  // The fewest lines that keep the title within a fifth of its largest: never a word alone on a line for a few px more.
  const picked = options.find((option) => option.size >= FEWER_LINES * best) ?? {lines: words, size: TITLE_LEAST};
  const {size, lines} = picked;
  const pitch = size * TITLE_PITCH;
  return {size, pitch, lines: lines.map((text) => ({text, width: textWidth(text, size, face.metrics)})), top: Math.round(box.y + (box.height - lines.length * pitch) / 2)};
}

/**
 * The frame of a chapter whose picture is drawn faint behind the title: the last frame before the picture with the
 * most boxes of the first chapter starts to leave. Deterministic, from the props alone.
 */
export function thumbnailDiagramFrame(video: RenderProps): number {
  const scored = video.scenes.map((scene, index) => ({scene, index, boxes: scene.visual.type === 'diagram' ? scene.visual.nodes.length : 0}));
  const best = scored.reduce((a, b) => (b.boxes > a.boxes ? b : a), scored[0]!);
  return Math.max(0, best.scene.from + best.scene.durationInFrames - theme.tempo.change.leave - 2);
}

