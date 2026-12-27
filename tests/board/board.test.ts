/**
 * The board of a 3-minute Short with low captions, as it is drawn on the frame: laid out and checked on its stage
 * (`STAGE_LOW_CAPTIONS`, `LOW_CAPTION_BAND`), then drawn larger in one transform (`GROWN_BOARD`), so that the diagram is
 * about 15 percent larger and the burned-in captions end on the line just above the Shorts player's title
 * (`SHORTS_CAPTION_LINE`). The captions are written straight on the board, with no box under them; nothing they are
 * written over is a box of the stage, and no word goes under the player's button column.
 */
import fs from 'node:fs';
import path from 'node:path';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {HEIGHT, WIDTH} from '../../src/core/constants';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardSchema, storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {SketchCaptions} from '../../src/video/design/sketch/Captions';
import {subscribeBox} from '../../src/video/chrome/Subscribe';
import {boardTransform, headerExitFor} from '../../src/video/chrome/headerExit';
import {shortSchedule} from '../../src/video/scenes/schedule';
import {DISSOLVE_FRAMES} from '../../src/video/scenes/transition';
import {HEADER_BOTTOM} from '../../src/video/lint';
import {Short} from '../../src/video/Short';
import {
  GROWN_BOARD,
  GROWN_BOARD_OPEN,
  LOW_CAPTION_BAND,
  LOW_CAPTIONS,
  GROWN_SAFE_RIGHT,
  HEADER,
  SAFE,
  SHORTS_CAPTION_LINE,
  STAGE,
  STAGE_LOW_CAPTIONS,
  STRIP_REACH,
  applyTemplate,
  calloutCentre,
  grownBoardFor,
  onScreen,
  theme,
} from '../../src/video/theme';
import {boardBoxes, type BoardBox} from '../scenes/boardBoxes';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => {
  const remotion = await importOriginal<typeof import('remotion')>();
  const {createContext, createElement, useContext} = await import('react');
  const Frame = createContext<number | null>(null);
  const useCurrentFrame = (): number => useContext(Frame) ?? clock.frame;
  const Sequence = ({from = 0, durationInFrames = Infinity, children}: {from?: number; durationInFrames?: number; children?: ReactNode}): ReactNode => {
    const frame = useCurrentFrame() - from;
    return frame < 0 || frame >= durationInFrames ? null : createElement(Frame.Provider, {value: frame}, children);
  };
  return {...remotion, useCurrentFrame, Sequence, Img: (props: Record<string, unknown>) => createElement('img', props), staticFile: (name: string) => `/${name}`};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

const BRAND = {...DEFAULT_BRAND, template: 'sketch' as const, burnCaptions: 'low' as const};
const bottom = (r: {y: number; height: number}): number => r.y + r.height;
const right = (r: {x: number; width: number}): number => r.x + r.width;
const DIR = 'content/shorts3';
const storyboards: Array<{name: string; storyboard: StoryboardV2}> = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file) => ({name: path.basename(file, '.json'), storyboard: storyboardV2Schema.parse(JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')))}));

beforeAll(() => applyTemplate('sketch', 'short3'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

describe('the safe line of the captions', () => {
  it('is 1650: 40 px above the bottom 12 percent the player writes its title in, below the conservative SAFE.bottom', () => {
    expect(SHORTS_CAPTION_LINE).toBe(1650);
    expect(SHORTS_CAPTION_LINE).toBeLessThanOrEqual(Math.round(0.88 * HEIGHT) - 40);
    expect(SHORTS_CAPTION_LINE).toBeGreaterThan(SAFE.bottom);
  });
});

describe('the board drawn larger', () => {
  it('is drawn larger only in a video with low captions', () => {
    expect(grownBoardFor(BRAND, 'short3')).toBe(GROWN_BOARD);
    expect(grownBoardFor(BRAND, 'short59')).toBeNull();
    expect(grownBoardFor(BRAND, undefined)).toBeNull();
    expect(grownBoardFor({...BRAND, burnCaptions: false}, 'short3')).toBeNull();
    expect(grownBoardFor({...BRAND, burnCaptions: true}, 'short3')).toBeNull();
  });

  it('is about 15 percent larger: the stage and the captions alike, laid out as before', () => {
    expect(GROWN_BOARD.scale).toBeGreaterThanOrEqual(1.14);
    expect(GROWN_BOARD.scale).toBeLessThanOrEqual(1.2);
    // Laid out as before: every check of a storyboard is made on these, unchanged.
    expect(STAGE_LOW_CAPTIONS).toEqual({x: 56, y: 380, width: 880, height: 656});
    expect(LOW_CAPTION_BAND).toEqual({x: 56, y: 1410, width: 880, height: 80});
    const stage = onScreen(STAGE_LOW_CAPTIONS);
    const band = onScreen(LOW_CAPTION_BAND);
    expect(stage.width / STAGE_LOW_CAPTIONS.width).toBeCloseTo(GROWN_BOARD.scale, 9);
    expect(stage.height / STAGE_LOW_CAPTIONS.height).toBeCloseTo(GROWN_BOARD.scale, 9);
    expect(band.width / LOW_CAPTION_BAND.width).toBeCloseTo(GROWN_BOARD.scale, 9);
    expect(band.height / LOW_CAPTION_BAND.height).toBeCloseTo(GROWN_BOARD.scale, 9);
  });

  it('keeps the stage under the header, centred across the frame, inside it with a margin', () => {
    const stage = onScreen(STAGE_LOW_CAPTIONS);
    expect(stage.y).toBe(STAGE.y);
    expect(stage.y).toBeGreaterThan(bottom(HEADER));
    expect(stage.x + stage.width / 2).toBeCloseTo(WIDTH / 2, 6);
    expect(stage.x).toBeGreaterThanOrEqual(32);
    expect(right(stage)).toBeLessThanOrEqual(WIDTH - 32);
  });

  it('puts the bottom of the band of captions on the safe line, and the words inside the safe area across', () => {
    expect(bottom(onScreen(LOW_CAPTION_BAND))).toBeCloseTo(SHORTS_CAPTION_LINE, 6);
    expect(bottom(LOW_CAPTION_BAND)).toBe(SAFE.bottom);
    const words = onScreen(LOW_CAPTIONS);
    expect(words.x).toBeGreaterThanOrEqual(SAFE.left);
    expect(right(words)).toBeLessThanOrEqual(SAFE.right);
    expect(bottom(words)).toBeLessThanOrEqual(SHORTS_CAPTION_LINE);
    // Larger on the frame than the band was before: 82 px tall, about 876 across.
    expect(words.height).toBeGreaterThan(LOW_CAPTIONS.height);
    expect(words.width).toBeGreaterThan(860);
  });

  it('writes the captions under the stage and the strip, never over a box of the stage', () => {
    const stripBottom = calloutCentre(STAGE_LOW_CAPTIONS).y + STRIP_REACH;
    expect(bottom(STAGE_LOW_CAPTIONS)).toBeLessThan(stripBottom);
    // On the board and on the frame alike: one transform keeps the order.
    expect(stripBottom).toBeLessThan(LOW_CAPTION_BAND.y);
    expect(onScreen({x: 0, y: stripBottom, width: 0, height: 0}).y).toBeLessThan(onScreen(LOW_CAPTION_BAND).y - 200);
    // Every box any scene of the 3-minute Shorts lays out starts below the header and ends by the strip's lower reach,
    // far above the captions, within a few px of the stage's sides.
    for (const {name, storyboard} of storyboards) {
      const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: BRAND, episode: 1});
      const boxes = boardBoxes(props, STAGE_LOW_CAPTIONS, theme.tempo);
      expect(boxes.length, name).toBeGreaterThan(100);
      for (const {id, where, box} of boxes) {
        const what = `${name}: ${id} at ${JSON.stringify(box)}`;
        // A note by a box of the top row is placed on the line the lint holds such a note to.
        expect(box.cy - box.h / 2, what).toBeGreaterThanOrEqual(where === 'note' ? HEADER_BOTTOM : STAGE_LOW_CAPTIONS.y - 40);
        expect(box.cy + box.h / 2, what).toBeLessThanOrEqual(stripBottom);
        expect(box.cx - box.w / 2, what).toBeGreaterThanOrEqual(STAGE_LOW_CAPTIONS.x - 24);
        expect(box.cx + box.w / 2, what).toBeLessThanOrEqual(right(STAGE_LOW_CAPTIONS) + 24);
      }
    }
  });
});

describe('the lower right of the scaled board, under the player\'s button column', () => {
  const planned = storyboards.map(({name, storyboard}) => {
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: BRAND, episode: 1});
    return {name, props};
  });
  const edge = (box: {cx: number; cy: number; w: number; h: number}, board: typeof GROWN_BOARD = GROWN_BOARD) => onScreen({x: box.cx - box.w / 2, y: box.cy - box.h / 2, width: box.w, height: box.h}, board);

  it('keeps the x drawn at SAFE.right as the line the captions keep to: 842 on the board', () => {
    expect(GROWN_SAFE_RIGHT).toBe(842);
    expect(onScreen({x: GROWN_SAFE_RIGHT, y: 0, width: 0, height: 0}).x).toBeLessThanOrEqual(SAFE.right);
    expect(onScreen({x: GROWN_SAFE_RIGHT + 1, y: 0, width: 0, height: 0}).x).toBeGreaterThan(SAFE.right);
  });

  it('keeps the small subscribe button, bell and all, left of SAFE.right on the frame, in every 3-minute Short', () => {
    for (const {name, props} of planned) {
      const small = shortSchedule(props, STAGE_LOW_CAPTIONS).subscribe.filter((window) => window.size === 'small');
      expect(small.length, name).toBeGreaterThan(0);
      const box = subscribeBox('small', STAGE_LOW_CAPTIONS);
      for (const board of [GROWN_BOARD, GROWN_BOARD_OPEN]) expect(right(edge(box, board)), name).toBeLessThanOrEqual(SAFE.right);
    }
  });

  /*
   * The scaled board is 1007 px wide, wider than SAFE.left..SAFE.right (888): with one uniform scale the right edge of
   * the stage's lower boxes reaches past SAFE.right. These pin how far, so that it cannot grow unnoticed: no box of the
   * stage that reaches past SAFE.right ends lower than y 1100 on the frame (the top of the button column, about where
   * its first button starts), and the strip's notes end within 24 px of SAFE.right. A badge may stand past the stage's edge (to x 1057 today), never
   * off the frame. The strip's hook box is the whole
   * strip; its line is centred in it.
   *
   * On the frame, so each scene is measured where the board is drawn while that scene is on it: under the header
   * (`GROWN_BOARD`) through the hook, on its way up while the title leaves, and higher (`GROWN_BOARD_OPEN`) from then
   * on (`boardTransform`). A scene that comes after the title has left is never drawn under the header, where its
   * lowest boxes would be some 90 px lower than any frame shows them: measuring it there pinned a picture no video has.
   */
  it('pins how far the stage\'s boxes reach under the column', () => {
    let lowest = 0;
    let notes = 0;
    for (const {name, props} of planned) {
      const boxes: BoardBox[] = boardBoxes(props, STAGE_LOW_CAPTIONS, theme.tempo);
      const exit = headerExitFor(props.scenes, true, theme.tempo)!;
      const gone = exit.from + exit.frames;
      /** Every way the board is drawn while a scene is on it, the frames it stays on while the next one dissolves over it included. */
      const drawnOn = (index: number): Array<typeof GROWN_BOARD> => {
        const scene = props.scenes[index]!;
        const until = scene.from + scene.durationInFrames + DISSOLVE_FRAMES;
        const moving = Array.from({length: Math.max(0, Math.min(until, gone) - Math.max(scene.from, exit.from + 1))}, (_, k) => boardTransform(Math.max(scene.from, exit.from + 1) + k, exit));
        return [...(scene.from <= exit.from ? [GROWN_BOARD] : []), ...moving, ...(until > gone ? [GROWN_BOARD_OPEN] : [])];
      };
      // The hook is drawn under the header, the scene after it as the title leaves, and every later one higher only.
      expect(drawnOn(0)[0], name).toBe(GROWN_BOARD);
      expect(drawnOn(props.scenes.length - 1), name).toEqual([GROWN_BOARD_OPEN]);
      for (const {id, scene, where, box} of boxes) {
        if (where === 'strip') {
          notes = Math.max(notes, right(edge(box)));
          continue;
        }
        for (const board of drawnOn(scene)) {
          const r = edge(box, board);
          if (right(r) > SAFE.right) lowest = Math.max(lowest, bottom(r));
          // A badge can stand a little past the stage's edge: on the frame, still 16 px inside it.
          expect(right(r), `${name}: ${id}`).toBeLessThanOrEqual(WIDTH - 16);
        }
      }
    }
    expect(lowest).toBeGreaterThan(960);
    expect(lowest).toBeLessThanOrEqual(1100);
    expect(notes).toBeLessThanOrEqual(SAFE.right + 24);
  });
});

describe('the board in the Short', () => {
  const long = storyboards.find((entry) => entry.name === 'what-is-mcp')!.storyboard;
  const draw = (props: Parameters<typeof Short>[0], frame: number): string => {
    clock.frame = frame;
    return renderToStaticMarkup(React.createElement(Short, props));
  };

  it('is drawn in one scaled layer with low captions, and as it is laid out without them', () => {
    const props = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: BRAND, episode: 1});
    // During the hook, while the header's title is on (after it, `GROWN_BOARD_OPEN`: tests/board/headerExit.test.ts).
    const html = draw(props, 100);
    expect(html).toContain(`data-board-scale="${GROWN_BOARD.scale.toFixed(4)}"`);
    expect(html).toContain(`scale(${GROWN_BOARD.scale.toFixed(5)})`);
    expect(draw(props, 100)).toBe(html);
    expect(html).not.toContain('blur(');
    const plain = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: {...BRAND, burnCaptions: false}, episode: 1});
    expect(draw(plain, 900)).not.toContain('data-board-scale');
    const short = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/what-is-mcp.json', 'utf8')));
    const fiftyNine = resolveStoryboard(short, estimateTiming(short, 'en', 0.9), {brand: BRAND, episode: 1});
    expect(draw(fiftyNine, 300)).not.toContain('data-board-scale');
  });
});

describe('the captions written on the board', () => {
  const long = storyboards.find((entry) => entry.name === 'what-is-mcp')!.storyboard;
  const caption = (frame: number): string => {
    const props = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: BRAND, episode: 1});
    clock.frame = frame;
    return renderToStaticMarkup(React.createElement(SketchCaptions, {pages: props.captions, language: 'en', accent: '#22D3EE', box: LOW_CAPTIONS}));
  };

  it('draw no box, band or pill under the words', () => {
    const props = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: BRAND, episode: 1});
    const page = props.captions[10]!;
    const html = caption(page.from + 2);
    expect(html).toContain(page.words[0]!.text.replace(/[.,;:]+$/u, ''));
    expect(html).not.toContain('border:2px solid');
    expect(html).not.toContain('border-radius');
    expect(html).not.toContain('box-shadow');
    expect(html).not.toContain('background');
    expect(html).not.toContain(`top:${LOW_CAPTION_BAND.y}px`);
    // In a silence nothing at all is drawn.
    const silent = props.captions.findIndex((p, i) => i > 0 && p.from - props.captions[i - 1]!.to > 20);
    expect(caption(props.captions[silent]!.from - 5)).toBe('');
  });

  it('ring every letter in the look\'s caption ink, with text shadows and no blur filter', () => {
    const props = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: BRAND, episode: 1});
    const html = caption(props.captions[10]!.from + 2);
    expect(html).toContain('data-caption-halo="true"');
    expect(html).toContain('text-shadow');
    expect(html).not.toContain('filter');
    const ink = theme.captionInk;
    expect(ink.width).toBeGreaterThan(0);
    expect(ink.alpha).toBeGreaterThan(0.5);
  });
});
