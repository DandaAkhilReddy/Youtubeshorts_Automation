/**
 * Burned-in captions with the cast (`brand.burnCaptions` and `brand.cast` both on): the words are written on a slim band
 * at the bottom of the cast's lane (`CAST_CAPTION_BAND`), straight on the board with nothing laid under them, which the
 * doctor stands behind as behind a counter (tests/cast/castBoard.test.ts: where it is drawn on the frame). The band is
 * inside the safe area, under the strip of the stage, and never over his face, his collar, his tie, his stethoscope's
 * tubes or the top of his name badge, at any frame of a whole video; he is at most a tenth smaller for it; the plush
 * and the lane's subscribe button stand on it, never under it. A page is up while its words are said and none in a long
 * silence; no delivery tag is ever written; every page of every 3-minute Short, in every language, fits the band at a
 * size that reads on a phone; and what is drawn is the same every time.
 */
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {LANGUAGES} from '../../src/core/languages';
import {buildCaptionPages, resolveStoryboard, type CaptionPage, type RenderProps} from '../../src/core/resolve';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {CASTS} from '../../src/video/cast';
import {castAt} from '../../src/video/cast/engine';
import {PhotoCast} from '../../src/video/cast/photo/Cast';
import {PICTURE, apply, placeDoctor, placePlush} from '../../src/video/cast/photo/pose';
import type {CastState} from '../../src/video/cast/types';
import {SketchCaptions} from '../../src/video/design/sketch/Captions';
import {CAPTION, layoutCaptions} from '../../src/video/design/sketch/captionLayout';
import {planBoard, type BoardPlan} from '../../src/video/scenes/board';
import {
  CAST_BAND_LIFT,
  CAST_BAND_SHRINK,
  CAST_CAPTION_BAND,
  CAST_CAPTIONS,
  CAST_LANE,
  CAST_SHELF,
  SAFE,
  STAGE_WITH_CAST,
  STRIP_REACH,
  applyTemplate,
  calloutCentre,
  captionsFor,
  theme,
} from '../../src/video/theme';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => {
  const remotion = await importOriginal<typeof import('remotion')>();
  const {createElement} = await import('react');
  return {...remotion, useCurrentFrame: () => clock.frame, Img: (props: Record<string, unknown>) => createElement('img', props), staticFile: (name: string) => `/${name}`};
});

const BRAND = {...DEFAULT_BRAND, template: 'sketch' as const, cast: {design: 'photo' as const}, burnCaptions: true};
const DIR = 'content/shorts3';
const storyboards: Array<{name: string; storyboard: StoryboardV2}> = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file) => ({name: path.basename(file, '.json'), storyboard: storyboardV2Schema.parse(JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')))}));

const bottom = (r: {y: number; height: number}): number => r.y + r.height;
const right = (r: {x: number; width: number}): number => r.x + r.width;

/** The lowest placed corner of a box of the bust ([first row, row after the last, leftmost column, column after the rightmost]), as the photo design draws it at a state. */
function lowestOf(state: CastState, [y0, y1, x0, x1]: readonly [number, number, number, number]): number {
  const m = placeDoctor(state).m;
  return Math.max(...[{x: x0, y: y0}, {x: x1, y: y0}, {x: x0, y: y1}, {x: x1, y: y1}].map((p) => apply(m, p).y));
}
const faceBottom = (state: CastState): number => lowestOf(state, PICTURE.doctor.face);
/**
 * What of his outfit has to show above the band, in the bust's pixels (doctor.webp): his collar and the knot and blade
 * of his tie, both tubes of his stethoscope down to the top of the earpiece on his chest, and the top edge of his name badge (its
 * blue bar, rows 580 to 588).
 */
const OUTFIT: ReadonlyArray<{what: string; box: readonly [number, number, number, number]}> = [
  {what: 'collar', box: [420, 470, 240, 360]},
  {what: 'tie', box: [455, 560, 262, 325]},
  {what: 'stethoscope tubes', box: [440, 575, 210, 420]},
  {what: 'badge top', box: [580, 588, 420, 545]},
];

let props: RenderProps;
let plan: BoardPlan;
let states: CastState[];

beforeAll(() => {
  applyTemplate('sketch', 'short3');
  const storyboard = storyboards.find((entry) => entry.name === 'what-is-mcp')!.storyboard;
  props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: BRAND, episode: 1});
  plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo, band: CAST_CAPTION_BAND});
  states = Array.from({length: plan.frames}, (_, frame) => castAt(plan, CASTS.photo.rig, frame));
});

describe('the band of captions with the cast', () => {
  it('is what a 3-minute Short with the cast and captions writes them in; the stage of the cast does not change', () => {
    expect(captionsFor(BRAND, 'short3')).toEqual({box: CAST_CAPTIONS, backing: CAST_CAPTION_BAND});
    expect(captionsFor({...BRAND, burnCaptions: false}, 'short3')).toBeNull();
    expect(STAGE_WITH_CAST.height).toBe(656);
  });

  it('lies at the bottom of the lane, inside the safe area, under the strip of the stage, with the words inside it', () => {
    expect(CAST_CAPTION_BAND.x).toBeGreaterThanOrEqual(SAFE.left);
    expect(right(CAST_CAPTION_BAND)).toBeLessThanOrEqual(SAFE.right);
    expect(bottom(CAST_CAPTION_BAND)).toBeLessThanOrEqual(SAFE.bottom);
    expect(CAST_CAPTION_BAND.x).toBeGreaterThanOrEqual(CAST_LANE.x);
    expect(right(CAST_CAPTION_BAND)).toBeLessThanOrEqual(right(CAST_LANE));
    expect(bottom(CAST_CAPTION_BAND)).toBeLessThanOrEqual(bottom(CAST_LANE));
    // The strip under the stage (the hook, the notes) ends far above it: they never meet.
    expect(calloutCentre(STAGE_WITH_CAST).y + STRIP_REACH).toBeLessThan(CAST_CAPTION_BAND.y - 200);
    expect(CAST_CAPTIONS.x).toBeGreaterThanOrEqual(CAST_CAPTION_BAND.x);
    expect(CAST_CAPTIONS.y).toBeGreaterThanOrEqual(CAST_CAPTION_BAND.y);
    expect(right(CAST_CAPTIONS)).toBeLessThanOrEqual(right(CAST_CAPTION_BAND));
    expect(bottom(CAST_CAPTIONS)).toBeLessThanOrEqual(bottom(CAST_CAPTION_BAND));
    // Room for one line at a size that reads on a phone, in every script (Telugu's line is the tallest, 1.36 of the size).
    expect(CAST_CAPTIONS.height).toBeGreaterThanOrEqual(1.36 * CAPTION.oneLine);
  });

  it('is slim: 80 px, one line of words, its bottom on the safe area\'s', () => {
    expect(CAST_CAPTION_BAND.height).toBe(80);
    expect(bottom(CAST_CAPTION_BAND)).toBe(SAFE.bottom);
  });

  it('never covers his face, at any frame of a whole video', () => {
    let lowest = 0;
    for (const state of states) lowest = Math.max(lowest, faceBottom(state));
    expect(lowest).toBeLessThan(CAST_CAPTION_BAND.y - 4);
  });

  it('leaves his collar, his tie, his stethoscope and the top of his name badge in sight above it, at any frame of a whole video', () => {
    for (const {what, box} of OUTFIT) {
      let lowest = 0;
      for (const state of states) lowest = Math.max(lowest, lowestOf(state, box));
      expect(lowest, what).toBeLessThanOrEqual(CAST_CAPTION_BAND.y);
    }
  });

  it('shrinks him by at most a tenth and raises him as much and a little more: his head is about where it is without the band', () => {
    expect(CAST_BAND_SHRINK).toBeGreaterThanOrEqual(0.9);
    expect(CAST_BAND_SHRINK).toBeLessThan(1);
    const without = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
    for (const frame of [0, 500, 1500, 3000, plan.frames - 1]) {
      const a = states[frame]!;
      const b = castAt(without, CASTS.photo.rig, frame);
      expect(a.doctor.scale / b.doctor.scale, `frame ${frame}`).toBeCloseTo(CAST_BAND_SHRINK, 6);
      // The top of his head (the bust's first row of ink), within a couple of pixels of where it is without the band.
      const top = (state: CastState) => placeDoctor(state).ink.cy - placeDoctor(state).ink.h / 2;
      // Raised CAST_BAND_LIFT more, under the same ceiling; turned or leaning, the smaller bust's top swings a little less.
      expect(Math.abs(top(a) - top(b)), `frame ${frame}`).toBeLessThanOrEqual(CAST_BAND_LIFT + 4);
      expect(top(a), `frame ${frame}`).toBeGreaterThanOrEqual(a.ceiling);
    }
  });

  it('is what the plush sits on and the lane\'s subscribe button stands on, never over them', () => {
    // How far the plush's ink reaches past the line it sits on, as it rocks or lands a hop: on the floor without the band.
    const without = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
    let sinks = 0;
    for (let frame = 0; frame < without.frames; frame++) {
      const state = castAt(without, CASTS.photo.rig, frame);
      const plush = placePlush(state);
      if (plush && plush.opacity > 0) sinks = Math.max(sinks, plush.ink.cy + plush.ink.h / 2 - state.floor);
    }
    let plushFrames = 0;
    let buttonFrames = 0;
    let sunk = -Infinity;
    for (const state of states) {
      expect(state.shelf, `frame ${state.frame}`).toBe(CAST_SHELF);
      const plush = placePlush(state);
      if (plush && plush.opacity > 0) {
        plushFrames += 1;
        sunk = Math.max(sunk, plush.ink.cy + plush.ink.h / 2 - CAST_SHELF);
      }
      if (state.prop?.kind === 'subscribe') {
        buttonFrames += 1;
        expect(state.prop.box.cy + state.prop.box.h / 2, `button at ${state.frame}`).toBeLessThanOrEqual(CAST_CAPTION_BAND.y);
      }
    }
    // It sits on the band as it sits on the floor without it: no deeper into its edge than into the floor, give or take
    // the two pixels the corner of its box dips when the doctor, a tenth smaller behind the band, hugs it at the end
    // and tips it a little further.
    expect(sunk).toBeLessThanOrEqual(sinks + 2.5);
    expect(plushFrames).toBeGreaterThan(100);
    expect(buttonFrames).toBeGreaterThan(30);
  });
});

describe('the pages written on it', () => {
  it('are up while their words are said, and gone in a long silence', () => {
    const pages = props.captions;
    const words = pages.flatMap((page) => page.words);
    expect(words.length).toBeGreaterThan(300);
    const pageAt = (frame: number): CaptionPage | undefined => pages.find((page) => frame >= page.from && frame < page.to);
    // Every word is on the page that is up while it is said.
    for (const word of words) {
      const middle = Math.floor((word.from + word.to) / 2);
      expect(pageAt(middle)?.words.includes(word), `"${word.text}" at ${middle}`).toBe(true);
    }
    // In a silence longer than a page is held after its last word (8 frames) and a little more, the band is clear
    // before the next word starts.
    let silences = 0;
    for (let i = 1; i < words.length; i++) {
      const gap = words[i]!.from - words[i - 1]!.to;
      if (gap <= 12) continue;
      silences += 1;
      expect(pageAt(words[i]!.from - 1), `before "${words[i]!.text}" at ${words[i]!.from}`).toBeUndefined();
    }
    expect(silences).toBeGreaterThan(3);
  });

  it('never write a delivery tag, in any language of any 3-minute Short', () => {
    for (const {name, storyboard} of storyboards) {
      for (const language of LANGUAGES) {
        if (!storyboard.scenes.every((scene) => scene.narration[language])) continue;
        const shown = buildCaptionPages(estimateTiming(storyboard, language, 1), 6000).flatMap((page) => page.words.map((word) => word.text));
        expect(shown.length, `${name} ${language}`).toBeGreaterThan(100);
        for (const text of shown) expect(text, `${name} ${language}`).not.toMatch(/[[\]{}]/);
      }
    }
  });

  it('fit the band on one line, at a size that reads on a phone, in English, Hindi and Telugu', () => {
    let smallest = Infinity;
    let pages = 0;
    for (const {name, storyboard} of storyboards) {
      for (const language of LANGUAGES) {
        if (!storyboard.scenes.every((scene) => scene.narration[language])) continue;
        for (const page of buildCaptionPages(estimateTiming(storyboard, language, 1), 6000)) {
          const layout = layoutCaptions(
            page.words.map((word) => word.text),
            CAST_CAPTIONS,
          );
          const what = `${name} ${language} "${page.words.map((word) => word.text).join(' ')}"`;
          pages += 1;
          expect(layout.lines.length, what).toBe(1);
          for (const line of layout.lines) expect(line.width + 2 * layout.reach, what).toBeLessThanOrEqual(CAST_CAPTIONS.width + 0.5);
          expect(layout.pitch * layout.lines.length, what).toBeLessThanOrEqual(CAST_CAPTIONS.height + 0.5);
          smallest = Math.min(smallest, layout.fontSize);
        }
      }
    }
    expect(pages).toBeGreaterThan(500);
    expect(smallest).toBeGreaterThanOrEqual(CAPTION.oneLine);
  });

  it('fit the band in Hindi and Telugu too, measured with their shaping rules: every page of the channel\'s storyboards', () => {
    // The 3-minute Shorts are narrated in English so far: the 59-second storyboards hold the channel's Hindi and Telugu.
    const dir = path.join('content', 'storyboards');
    const sizes: Record<string, number> = {};
    for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort()) {
      const result = validateStoryboard(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
      if (!result.ok) continue;
      const storyboard = result.storyboard;
      for (const language of ['hi', 'te'] as const) {
        if (!storyboard.scenes.every((scene) => scene.narration[language] !== undefined)) continue;
        for (const page of resolveStoryboard(storyboard, estimateTiming(storyboard, language), {brand: {...DEFAULT_BRAND, burnCaptions: true}}).captions) {
          const layout = layoutCaptions(
            page.words.map((word) => word.text),
            CAST_CAPTIONS,
          );
          const what = `${file} ${language} "${page.words.map((word) => word.text).join(' ')}"`;
          for (const line of layout.lines) expect(line.width + 2 * layout.reach, what).toBeLessThanOrEqual(CAST_CAPTIONS.width + 0.5);
          expect(layout.pitch * layout.lines.length, what).toBeLessThanOrEqual(CAST_CAPTIONS.height + 0.5);
          sizes[language] = Math.min(sizes[language] ?? Infinity, layout.fontSize);
        }
      }
    }
    expect(Object.keys(sizes).sort()).toEqual(['hi', 'te']);
    for (const size of Object.values(sizes)) expect(size).toBeGreaterThanOrEqual(CAPTION.oneLine);
  });

  it('are drawn the same every time, straight on the board: nothing is laid on the band, with or without a page', () => {
    const page = props.captions[10]!;
    const draw = (frame: number): string => {
      clock.frame = frame;
      return renderToStaticMarkup(React.createElement(SketchCaptions, {pages: props.captions, language: 'en', accent: '#22D3EE', box: CAST_CAPTIONS, backing: CAST_CAPTION_BAND}));
    };
    const at = page.from + 2;
    expect(draw(at)).toBe(draw(at));
    expect(draw(at)).toContain(page.words[0]!.text.replace(/[.,;:]+$/u, ''));
    expect(draw(at)).toContain(`top:${CAST_CAPTIONS.y}px`);
    // No band, box or pill under the words: nothing is drawn at the band's own place, and in a silence nothing at all.
    expect(draw(at)).not.toContain(`top:${CAST_CAPTION_BAND.y}px`);
    const silent = props.captions.findIndex((p, i) => i > 0 && p.from - props.captions[i - 1]!.to > 20);
    expect(draw(props.captions[silent]!.from - 5)).toBe('');
    // The cast at the same frame is drawn the same every time too.
    clock.frame = at;
    expect(renderToStaticMarkup(React.createElement(PhotoCast, {state: castAt(plan, CASTS.photo.rig, at)}))).toBe(
      renderToStaticMarkup(React.createElement(PhotoCast, {state: castAt(plan, CASTS.photo.rig, at)})),
    );
  });
});
