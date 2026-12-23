/**
 * The board of a 3-minute Short with the cast, as it is drawn on the frame: laid out and checked as before
 * (`STAGE_WITH_CAST`, `CAST_LANE`, `CAST_CAPTION_BAND`), then drawn larger in one transform (`CAST_BOARD`), so that
 * the diagram and the doctor are about 15 percent larger and the burned-in captions end on the line just above the
 * Shorts player's title (`SHORTS_CAPTION_LINE`). The captions are written straight on the board, with no box under
 * them; nothing they are written over is a box of the stage or the doctor's face, and no word and no face goes under
 * the player's button column.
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
import {CASTS} from '../../src/video/cast';
import {planActing} from '../../src/video/cast/acting';
import {castAt} from '../../src/video/cast/engine';
import {PICTURE, apply, placeDoctor} from '../../src/video/cast/photo/pose';
import {SketchCaptions} from '../../src/video/design/sketch/Captions';
import {boardTransform, headerExitFor} from '../../src/video/chrome/headerExit';
import {planBoard} from '../../src/video/scenes/board';
import {DISSOLVE_FRAMES} from '../../src/video/scenes/transition';
import {Short} from '../../src/video/Short';
import {
  CAST_BAND_FADE,
  CAST_BOARD,
  CAST_BOARD_OPEN,
  CAST_CAPTION_BAND,
  CAST_CAPTIONS,
  CAST_CAPTIONS_UNSCALED,
  CAST_LANE,
  CAST_SAFE_RIGHT,
  HEADER,
  SAFE,
  SHORTS_CAPTION_LINE,
  STAGE,
  STAGE_WITH_CAST,
  STRIP_REACH,
  applyTemplate,
  calloutCentre,
  captionsFor,
  castBoardFor,
  onScreen,
  theme,
} from '../../src/video/theme';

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

const BRAND = {...DEFAULT_BRAND, template: 'sketch' as const, cast: {design: 'photo' as const}, burnCaptions: true};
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
  it('is drawn larger only in a video that draws the cast', () => {
    expect(castBoardFor(BRAND, 'short3')).toBe(CAST_BOARD);
    expect(castBoardFor(BRAND, 'short59')).toBeNull();
    expect(castBoardFor(BRAND, undefined)).toBeNull();
    expect(castBoardFor({...BRAND, cast: undefined}, 'short3')).toBeNull();
  });

  it('is about 15 percent larger: the stage and the cast lane alike, laid out as before', () => {
    expect(CAST_BOARD.scale).toBeGreaterThanOrEqual(1.14);
    expect(CAST_BOARD.scale).toBeLessThanOrEqual(1.2);
    // Laid out as before: every check of a storyboard is made on these, unchanged.
    expect(STAGE_WITH_CAST).toEqual({x: 56, y: 380, width: 880, height: 656});
    expect(CAST_LANE).toEqual({x: 56, y: 1160, width: 880, height: 330});
    const stage = onScreen(STAGE_WITH_CAST);
    const lane = onScreen(CAST_LANE);
    expect(stage.width / STAGE_WITH_CAST.width).toBeCloseTo(CAST_BOARD.scale, 9);
    expect(stage.height / STAGE_WITH_CAST.height).toBeCloseTo(CAST_BOARD.scale, 9);
    expect(lane.width / CAST_LANE.width).toBeCloseTo(CAST_BOARD.scale, 9);
    expect(lane.height / CAST_LANE.height).toBeCloseTo(CAST_BOARD.scale, 9);
  });

  it('keeps the stage under the header, centred across the frame, inside it with a margin', () => {
    const stage = onScreen(STAGE_WITH_CAST);
    expect(stage.y).toBe(STAGE.y);
    expect(stage.y).toBeGreaterThan(bottom(HEADER));
    expect(stage.x + stage.width / 2).toBeCloseTo(WIDTH / 2, 6);
    expect(stage.x).toBeGreaterThanOrEqual(32);
    expect(right(stage)).toBeLessThanOrEqual(WIDTH - 32);
  });

  it('puts the bottom of the band of captions on the safe line, and the words inside the safe area across', () => {
    expect(bottom(onScreen(CAST_CAPTION_BAND))).toBeCloseTo(SHORTS_CAPTION_LINE, 6);
    expect(bottom(CAST_CAPTION_BAND)).toBe(SAFE.bottom);
    const words = onScreen(CAST_CAPTIONS);
    expect(words.x).toBeGreaterThanOrEqual(SAFE.left);
    expect(right(words)).toBeLessThanOrEqual(SAFE.right);
    expect(bottom(words)).toBeLessThanOrEqual(SHORTS_CAPTION_LINE);
    // Larger on the frame than the band was before: 82 px tall, about 876 across.
    expect(words.height).toBeGreaterThan(CAST_CAPTIONS.height);
    expect(words.width).toBeGreaterThan(860);
  });

  it('writes the captions under the stage and the strip, never over a box of the stage', () => {
    const stripBottom = calloutCentre(STAGE_WITH_CAST).y + STRIP_REACH;
    expect(bottom(STAGE_WITH_CAST)).toBeLessThan(stripBottom);
    // On the board and on the frame alike: one transform keeps the order.
    expect(stripBottom).toBeLessThan(CAST_CAPTION_BAND.y);
    expect(onScreen({x: 0, y: stripBottom, width: 0, height: 0}).y).toBeLessThan(onScreen(CAST_CAPTION_BAND).y - 200);
    // Every box any scene of the 3-minute Shorts lays out ends above the strip, far above the captions.
    for (const {name, storyboard} of storyboards) {
      const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: BRAND, episode: 1});
      const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo, band: CAST_CAPTION_BAND});
      const targets = [...plan.scenes.flatMap((scene) => scene.targets), ...plan.beats.flatMap((beat) => beat.targets), ...plan.stripUses.map((use) => ({id: use.what, box: use.box}))];
      expect(targets.length, name).toBeGreaterThan(100);
      for (const target of targets) expect(target.box.cy + target.box.h / 2, `${name}: ${target.id}`).toBeLessThan(CAST_CAPTION_BAND.y);
    }
  });

  it('never puts the doctor\'s face under the captions or under the player\'s button column, in any 3-minute Short', () => {
    for (const {name, storyboard} of storyboards) {
      const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: BRAND, episode: 1});
      const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo, band: CAST_CAPTION_BAND});
      let faceRight = -Infinity;
      let faceBottom = -Infinity;
      for (let frame = 0; frame < plan.frames; frame += 2) {
        const m = placeDoctor(castAt(plan, CASTS.photo.rig, frame)).m;
        const [y0, y1, x0, x1] = PICTURE.doctor.face;
        for (const corner of [{x: x0, y: y0}, {x: x1, y: y0}, {x: x0, y: y1}, {x: x1, y: y1}].map((p) => apply(m, p))) {
          faceRight = Math.max(faceRight, corner.x);
          faceBottom = Math.max(faceBottom, corner.y);
        }
      }
      const face = onScreen({x: faceRight, y: faceBottom, width: 0, height: 0});
      expect(face.x, name).toBeLessThanOrEqual(SAFE.right);
      expect(face.y, name).toBeLessThan(onScreen(CAST_CAPTION_BAND).y);
    }
  });
});

describe('the lower right of the scaled board, under the player\'s button column', () => {
  const planned = storyboards.map(({name, storyboard}) => {
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: BRAND, episode: 1});
    return {name, props};
  });
  const edge = (box: {cx: number; cy: number; w: number; h: number}, board: typeof CAST_BOARD = CAST_BOARD) => onScreen({x: box.cx - box.w / 2, y: box.cy - box.h / 2, width: box.w, height: box.h}, board);

  it('keeps the x drawn at SAFE.right as the line the lane keeps to: 842 on the board', () => {
    expect(CAST_SAFE_RIGHT).toBe(842);
    expect(onScreen({x: CAST_SAFE_RIGHT, y: 0, width: 0, height: 0}).x).toBeLessThanOrEqual(SAFE.right);
    expect(onScreen({x: CAST_SAFE_RIGHT + 1, y: 0, width: 0, height: 0}).x).toBeGreaterThan(SAFE.right);
  });

  it('keeps the lane\'s subscribe button, bell and all, left of SAFE.right on the frame, in every 3-minute Short', () => {
    for (const {name, props} of planned) {
      const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo, band: CAST_CAPTION_BAND, reach: CAST_SAFE_RIGHT});
      const acting = planActing(plan, CASTS.photo.rig);
      expect(acting.buttons.length, name).toBeGreaterThan(0);
      for (const button of acting.buttons) {
        expect(button.box.cx + button.box.w / 2, name).toBeLessThanOrEqual(CAST_SAFE_RIGHT);
        expect(right(edge(button.box)), name).toBeLessThanOrEqual(SAFE.right);
        expect(button.box.cx - button.box.w / 2, name).toBeGreaterThanOrEqual(CAST_LANE.x);
      }
      // And as drawn, at every frame the button stands.
      for (const button of acting.buttons) {
        for (let frame = button.from; frame < button.to; frame += 3) {
          const prop = castAt(plan, CASTS.photo.rig, frame).prop;
          expect(prop?.kind, `${name} @${frame}`).toBe('subscribe');
          if (prop?.kind === 'subscribe') expect(right(edge(prop.box)), `${name} @${frame}`).toBeLessThanOrEqual(SAFE.right);
        }
      }
    }
  });

  it('would put it under the column without the limit: the limit is what keeps it out', () => {
    const reached = planned.some(({props}) => {
      const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo, band: CAST_CAPTION_BAND});
      return planActing(plan, CASTS.photo.rig).buttons.some((button) => right(edge(button.box)) > SAFE.right);
    });
    expect(reached).toBe(true);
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
   * (`CAST_BOARD`) through the hook, on its way up while the title leaves, and higher (`CAST_BOARD_OPEN`) from then
   * on (`boardTransform`). A scene that comes after the title has left is never drawn under the header, where its
   * lowest boxes would be some 90 px lower than any frame shows them: measuring it there pinned a picture no video has.
   */
  it('pins how far the stage\'s boxes reach under the column', () => {
    let lowest = 0;
    let notes = 0;
    for (const {name, props} of planned) {
      const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo, band: CAST_CAPTION_BAND, reach: CAST_SAFE_RIGHT});
      const exit = headerExitFor(props.scenes, true, theme.tempo)!;
      const gone = exit.from + exit.frames;
      /** Every way the board is drawn while a scene is on it, the frames it stays on while the next one dissolves over it included. */
      const drawnOn = (index: number): Array<typeof CAST_BOARD> => {
        const scene = plan.scenes[index]!;
        const until = scene.to + DISSOLVE_FRAMES;
        const moving = Array.from({length: Math.max(0, Math.min(until, gone) - Math.max(scene.from, exit.from + 1))}, (_, k) => boardTransform(Math.max(scene.from, exit.from + 1) + k, exit));
        return [...(scene.from <= exit.from ? [CAST_BOARD] : []), ...moving, ...(until > gone ? [CAST_BOARD_OPEN] : [])];
      };
      // The hook is drawn under the header, the scene after it as the title leaves, and every later one higher only.
      expect(drawnOn(0)[0], name).toBe(CAST_BOARD);
      expect(drawnOn(plan.scenes.length - 1), name).toEqual([CAST_BOARD_OPEN]);
      const targets = [...plan.scenes.flatMap((scene) => scene.targets.map((target) => ({target, scene: scene.index}))), ...plan.beats.flatMap((beat) => beat.targets.map((target) => ({target, scene: beat.scene})))].filter(
        ({target}) => !target.id.startsWith('strip:'),
      );
      for (const {target, scene} of targets) {
        for (const board of drawnOn(scene)) {
          const r = edge(target.box, board);
          if (right(r) > SAFE.right) lowest = Math.max(lowest, bottom(r));
          // A badge can stand a little past the stage's edge: on the frame, still 16 px inside it.
          expect(right(r), `${name}: ${target.id}`).toBeLessThanOrEqual(WIDTH - 16);
        }
      }
      for (const use of plan.stripUses.filter((entry) => entry.what === 'note')) notes = Math.max(notes, right(edge(use.box)));
    }
    expect(lowest).toBeGreaterThan(960);
    expect(lowest).toBeLessThanOrEqual(1100);
    expect(notes).toBeLessThanOrEqual(SAFE.right + 24);
  });
});

describe('a board drawn unscaled (ShortBoard without BoardOnFrame)', () => {
  it('writes the captions across the band, as the button column is not over it there', () => {
    expect(captionsFor(BRAND, 'short3')).toEqual({box: CAST_CAPTIONS, backing: CAST_CAPTION_BAND});
    expect(captionsFor(BRAND, 'short3', false)).toEqual({box: CAST_CAPTIONS_UNSCALED, backing: CAST_CAPTION_BAND});
    expect(CAST_CAPTIONS_UNSCALED.width).toBe(CAST_CAPTION_BAND.width - 40);
    expect(CAST_CAPTIONS_UNSCALED.width).toBeGreaterThan(CAST_CAPTIONS.width);
    expect({...CAST_CAPTIONS_UNSCALED, width: CAST_CAPTIONS.width}).toEqual(CAST_CAPTIONS);
  });
});

describe('the board in the Short', () => {
  const long = storyboards.find((entry) => entry.name === 'what-is-mcp')!.storyboard;
  const draw = (props: Parameters<typeof Short>[0], frame: number): string => {
    clock.frame = frame;
    return renderToStaticMarkup(React.createElement(Short, props));
  };

  it('is drawn in one scaled layer with the cast, and as it is laid out without it', () => {
    const props = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: BRAND, episode: 1});
    // During the hook, while the header's title is on (after it, `CAST_BOARD_OPEN`: tests/cast/headerExit.test.ts).
    const html = draw(props, 100);
    expect(html).toContain(`data-board-scale="${CAST_BOARD.scale.toFixed(4)}"`);
    expect(html).toContain(`scale(${CAST_BOARD.scale.toFixed(5)})`);
    expect(draw(props, 100)).toBe(html);
    // The cast fades out down the band of captions, from its top edge, with a mask (no blur).
    const top = (CAST_CAPTION_BAND.y - CAST_LANE.y).toFixed(1);
    expect(html).toContain(`mask-image:linear-gradient(to bottom, #000 ${top}px, transparent ${(CAST_CAPTION_BAND.y - CAST_LANE.y + CAST_BAND_FADE).toFixed(1)}px)`);
    expect(html).not.toContain('blur(');
    const plain = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: {...BRAND, cast: undefined}, episode: 1});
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
    return renderToStaticMarkup(React.createElement(SketchCaptions, {pages: props.captions, language: 'en', accent: '#22D3EE', box: CAST_CAPTIONS, backing: CAST_CAPTION_BAND}));
  };

  it('draw no box, band or pill under the words, with the cast or without it', () => {
    const props = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: BRAND, episode: 1});
    const page = props.captions[10]!;
    const html = caption(page.from + 2);
    expect(html).toContain(page.words[0]!.text.replace(/[.,;:]+$/u, ''));
    expect(html).not.toContain('border:2px solid');
    expect(html).not.toContain(theme.captionDesk.edge);
    expect(html).not.toContain('border-radius');
    expect(html).not.toContain('box-shadow');
    expect(html).not.toContain('background');
    expect(html).not.toContain(`top:${CAST_CAPTION_BAND.y}px`);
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
