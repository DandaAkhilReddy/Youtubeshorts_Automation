/**
 * Where the widescreen lesson draws everything (theme.ts `LESSON_WIDE_*`), worked out, not chosen: the board in the
 * middle as large as the frame's height lets it be, the captions in a band under it, the chapter's title at the top left and the channel's mark at the top right. None of them overlaps another, on any
 * frame of the header leaving or of the end screen coming, and each keeps the margin from the frame's edges. The
 * thumbnail's title fits in the handwriting by the font tables. All of it is a pure function of its inputs.
 */
import fs from 'node:fs';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {LESSON_END_SCREEN_S} from '../../src/core/format';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {LESSON_BOARD_GROW, LESSON_END_FRAMES, headerExitFor, headerPresence, lessonBoardTransform, lessonEndPresence} from '../../src/video/chrome/headerExit';
import {textWidth} from '../../src/video/kit/text';
import {THUMBNAIL, THUMBNAIL_MARGIN, THUMBNAIL_TITLE, thumbnailFace, thumbnailTitle} from '../../src/video/thumbnailLayout';
import {
  HEADER,
  LESSON_WIDE_BOARD,
  LESSON_WIDE_BOARD_AREA,
  LESSON_WIDE_BOARD_END,
  LESSON_WIDE_BOARD_OPEN,
  LESSON_WIDE_CAPTIONS,
  LESSON_WIDE_CARD,
  LESSON_WIDE_FRAME,
  LESSON_WIDE_GAP,
  LESSON_WIDE_HEADER,
  LESSON_WIDE_MARGIN,
  LESSON_WIDE_MARK,
  STAGE_LOW_CAPTIONS,
  STRIP_REACH,
  applyTemplate,
  calloutCentre,
  onScreen,
  theme,
  type Rect,
} from '../../src/video/theme';

beforeAll(() => applyTemplate('sketch', 'short3'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const right = (r: Rect): number => r.x + r.width;
const bottom = (r: Rect): number => r.y + r.height;
const apart = (a: Rect, b: Rect): boolean => right(a) <= b.x || right(b) <= a.x || bottom(a) <= b.y || bottom(b) <= a.y;
const gapBetween = (a: Rect, b: Rect): number => Math.max(b.x - right(a), a.x - right(b), b.y - bottom(a), a.y - bottom(b));
const inMargins = (r: Rect): boolean =>
  r.x >= LESSON_WIDE_MARGIN && r.y >= LESSON_WIDE_MARGIN && right(r) <= LESSON_WIDE_FRAME.width - LESSON_WIDE_MARGIN && bottom(r) <= LESSON_WIDE_FRAME.height - LESSON_WIDE_MARGIN;

const BRAND = {...DEFAULT_BRAND, template: 'sketch' as const, burnCaptions: 'low' as const, watermark: 'Akhilreddydanda'};
const storyboards = ['what-is-mcp', 'mcp-call-network', 'mcp-call-hardware'].map((name) => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(`content/shorts3/${name}.json`, 'utf8'))));
const propsOf = (index: number) => resolveStoryboard(storyboards[index]!, estimateTiming(storyboards[index]!, 'en', 0.9), {brand: BRAND, episode: index + 1});

describe('the widescreen lesson\'s frame', () => {
  it('is 1920x1080, with a margin of 48 px and a gap of 24 px', () => {
    expect(LESSON_WIDE_FRAME).toEqual({width: 1920, height: 1080});
    expect(LESSON_WIDE_MARGIN).toBe(48);
    expect(LESSON_WIDE_GAP).toBe(24);
  });

  it('works out the board from the room: under the header through the hook, from the top margin once it has left', () => {
    // The board is the stage low captions leave and the strip under it, to the strip's lower reach.
    expect(LESSON_WIDE_BOARD_AREA).toEqual({x: STAGE_LOW_CAPTIONS.x, y: STAGE_LOW_CAPTIONS.y, width: STAGE_LOW_CAPTIONS.width, height: calloutCentre(STAGE_LOW_CAPTIONS).y + STRIP_REACH - STAGE_LOW_CAPTIONS.y});
    const floor = LESSON_WIDE_CAPTIONS.y - LESSON_WIDE_GAP;
    const withHeader = onScreen(LESSON_WIDE_BOARD_AREA, LESSON_WIDE_BOARD);
    const open = onScreen(LESSON_WIDE_BOARD_AREA, LESSON_WIDE_BOARD_OPEN);
    expect(withHeader.y).toBe(bottom(LESSON_WIDE_HEADER) + LESSON_WIDE_GAP);
    expect(open.y).toBe(LESSON_WIDE_MARGIN);
    for (const board of [withHeader, open]) {
      expect(board.x + board.width / 2).toBeCloseTo(LESSON_WIDE_FRAME.width / 2, 1);
      expect(inMargins(board)).toBe(true);
      // The height binds: down to the gap above the captions, within a pixel.
      expect(bottom(board)).toBeLessThanOrEqual(floor);
      expect(bottom(board)).toBeGreaterThan(floor - 1);
    }
    expect(LESSON_WIDE_BOARD_OPEN.scale).toBeCloseTo(1.1311, 4);
    expect(LESSON_WIDE_BOARD.scale).toBeCloseTo(0.9241, 4);
    // Over half the frame's width once the title has left.
    expect(open.width / LESSON_WIDE_FRAME.width).toBeGreaterThan(0.5);
    // In the last seconds, inside the left half.
    const end = onScreen(LESSON_WIDE_BOARD_AREA, LESSON_WIDE_BOARD_END);
    expect(right(end)).toBeLessThanOrEqual(LESSON_WIDE_FRAME.width / 2 - LESSON_WIDE_GAP);
    expect(inMargins(end)).toBe(true);
  });

  it('keeps the board, the captions, the header and the mark apart, the gap between them, on every frame', () => {
    const fixed = {captions: LESSON_WIDE_CAPTIONS, header: LESSON_WIDE_HEADER, mark: LESSON_WIDE_MARK};
    for (const [name, rect] of Object.entries(fixed)) expect(inMargins(rect), name).toBe(true);
    const names = Object.keys(fixed) as Array<keyof typeof fixed>;
    for (const a of names) for (const b of names) if (a < b) expect(gapBetween(fixed[a], fixed[b]), `${a} and ${b}`).toBeGreaterThanOrEqual(LESSON_WIDE_GAP);
    // The header's own box: a Short's, drawn smaller at the top left.
    expect(LESSON_WIDE_HEADER.width).toBe(Math.round(HEADER.width * 0.72));
    // The board on every frame of a chapter that leaves its header and ends on the end screen.
    const props = propsOf(0);
    const exit = headerExitFor(props.scenes, true, theme.tempo)!;
    const endFrom = 3000;
    const frames = [...Array.from({length: exit.frames + LESSON_BOARD_GROW + 4}, (_, k) => exit.from - 2 + k), ...Array.from({length: LESSON_END_FRAMES + 4}, (_, k) => endFrom - 2 + k), 0, 900, 2000, 4000];
    for (const frame of frames) {
      const board = onScreen(LESSON_WIDE_BOARD_AREA, lessonBoardTransform(frame, exit, endFrom));
      expect(inMargins({...board, x: Math.max(board.x, LESSON_WIDE_MARGIN)}), `board @${frame}`).toBe(true);
      expect(board.x, `board @${frame}`).toBeGreaterThan(LESSON_WIDE_MARGIN - 0.01);
      expect(gapBetween(board, LESSON_WIDE_CAPTIONS), `board and captions @${frame}`).toBeGreaterThanOrEqual(LESSON_WIDE_GAP - 1);
      expect(apart(board, LESSON_WIDE_MARK), `board and mark @${frame}`).toBe(true);
      // While the title is there at all, the board stays where it is under it: it grows once the title has gone.
      if (headerPresence(frame, exit) < 1) {
        expect(lessonBoardTransform(frame, exit, endFrom), `board @${frame}`).toEqual(LESSON_WIDE_BOARD);
        expect(apart(board, LESSON_WIDE_HEADER), `board and header @${frame}`).toBe(true);
      }
    }
    // The card fills the frame inside the margins.
    expect(LESSON_WIDE_CARD).toEqual({x: 48, y: 48, width: 1824, height: 984});
  });

  it('writes the captions in the middle, under the board, on a line tall enough for the largest', () => {
    expect(LESSON_WIDE_CAPTIONS.x + LESSON_WIDE_CAPTIONS.width / 2).toBe(LESSON_WIDE_FRAME.width / 2);
    expect(LESSON_WIDE_CAPTIONS.height).toBeGreaterThanOrEqual(Math.ceil(62 * 1.22));
  });

  it('makes room for the end screen over its last 20 seconds, calmly', () => {
    expect(LESSON_END_SCREEN_S).toBe(20);
    expect(LESSON_END_FRAMES).toBe(30);
    expect(lessonEndPresence(100, null)).toBe(0);
    expect(lessonEndPresence(999, 1000)).toBe(0);
    expect(lessonEndPresence(1000 + LESSON_END_FRAMES, 1000)).toBe(1);
    let last = 0;
    for (let frame = 1000; frame <= 1000 + LESSON_END_FRAMES; frame++) {
      const now = lessonEndPresence(frame, 1000);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    expect(lessonBoardTransform(5000, null, 1000)).toEqual(LESSON_WIDE_BOARD_END);
  });
});

describe('the lesson\'s thumbnail', () => {
  it('is 1280x720, with the title across it inside its margins', () => {
    expect(THUMBNAIL).toEqual({width: 1280, height: 720});
    expect(THUMBNAIL_TITLE).toEqual({x: THUMBNAIL_MARGIN, y: THUMBNAIL_MARGIN, width: THUMBNAIL.width - 2 * THUMBNAIL_MARGIN, height: THUMBNAIL.height - 2 * THUMBNAIL_MARGIN});
  });

  it('writes every lesson\'s title, in plain Latin, in the handwriting, large, fitted by the font tables', () => {
    const lessons = (JSON.parse(fs.readFileSync('content/lessons.json', 'utf8')) as {lessons: Array<{title: string}>}).lessons;
    expect(lessons.length).toBeGreaterThan(0);
    const face = thumbnailFace();
    expect(face.metrics).toBe('shantell');
    for (const {title} of lessons) {
      expect(title, title).toMatch(/^[\x20-\x7e]+$/u);
      const laid = thumbnailTitle(title, face);
      expect(laid.lines.length, title).toBeLessThanOrEqual(3);
      expect(laid.size, title).toBeGreaterThanOrEqual(72);
      expect(laid.lines.map((line) => line.text).join(' '), title).toBe(title.split(/\s+/).join(' '));
      for (const line of laid.lines) {
        expect(line.width, `${title}: ${line.text}`).toBeLessThanOrEqual(THUMBNAIL_TITLE.width);
        expect(line.width).toBe(textWidth(line.text, laid.size, face.metrics));
      }
      expect(laid.top, title).toBeGreaterThanOrEqual(THUMBNAIL_TITLE.y);
      expect(laid.top + laid.lines.length * laid.pitch, title).toBeLessThanOrEqual(THUMBNAIL_TITLE.y + THUMBNAIL_TITLE.height);
      expect(thumbnailTitle(title, face)).toEqual(laid);
    }
    // A short title stands on one line across the thumbnail; a longer one breaks where it pauses, with no word left alone.
    expect(thumbnailTitle('MCP, end to end', face).lines.map((line) => line.text)).toEqual(['MCP, end to end']);
    expect(thumbnailTitle('Every request, from the app to the disk and back', face).lines.map((line) => line.text)).toEqual(['Every request,', 'from the app to', 'the disk and back']);
  });
});
