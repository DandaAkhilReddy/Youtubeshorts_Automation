/**
 * Burned-in captions low on the frame (`brand.burnCaptions` 'low'): the words are written on a slim line at the bottom
 * of the board (`LOW_CAPTION_BAND`), straight on it with nothing laid under them (tests/board/board.test.ts: where it is
 * drawn on the frame). The line is inside the safe area and under the strip of the stage. A page is up while its words
 * are said and none in a long silence; no delivery tag is ever written; every page of every 3-minute Short, in every
 * language, fits the line at a size that reads on a phone; and what is drawn is the same every time.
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
import {SketchCaptions} from '../../src/video/design/sketch/Captions';
import {CAPTION, layoutCaptions} from '../../src/video/design/sketch/captionLayout';
import {
  LOW_CAPTION_BAND,
  LOW_CAPTIONS,
  SAFE,
  STAGE_LOW_CAPTIONS,
  STRIP_REACH,
  applyTemplate,
  calloutCentre,
  captionsFor,
} from '../../src/video/theme';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => {
  const remotion = await importOriginal<typeof import('remotion')>();
  const {createElement} = await import('react');
  return {...remotion, useCurrentFrame: () => clock.frame, Img: (props: Record<string, unknown>) => createElement('img', props), staticFile: (name: string) => `/${name}`};
});

const BRAND = {...DEFAULT_BRAND, template: 'sketch' as const, burnCaptions: 'low' as const};
const DIR = 'content/shorts3';
const storyboards: Array<{name: string; storyboard: StoryboardV2}> = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file) => ({name: path.basename(file, '.json'), storyboard: storyboardV2Schema.parse(JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')))}));

const bottom = (r: {y: number; height: number}): number => r.y + r.height;
const right = (r: {x: number; width: number}): number => r.x + r.width;

let props: RenderProps;

beforeAll(() => {
  applyTemplate('sketch', 'short3');
  const storyboard = storyboards.find((entry) => entry.name === 'what-is-mcp')!.storyboard;
  props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: BRAND, episode: 1});
});

describe('the line of low captions', () => {
  it('is what a 3-minute Short writes them in when the channel burns them in low, under a stage 656 px tall', () => {
    expect(captionsFor(BRAND, 'short3')).toEqual(LOW_CAPTIONS);
    expect(captionsFor({...BRAND, burnCaptions: false}, 'short3')).toBeNull();
    expect(STAGE_LOW_CAPTIONS.height).toBe(656);
  });

  it('lies inside the safe area, under the strip of the stage, with the words inside it', () => {
    expect(LOW_CAPTION_BAND.x).toBeGreaterThanOrEqual(SAFE.left);
    expect(right(LOW_CAPTION_BAND)).toBeLessThanOrEqual(SAFE.right);
    expect(bottom(LOW_CAPTION_BAND)).toBeLessThanOrEqual(SAFE.bottom);
    // The strip under the stage (the hook, the notes) ends far above it: they never meet.
    expect(calloutCentre(STAGE_LOW_CAPTIONS).y + STRIP_REACH).toBeLessThan(LOW_CAPTION_BAND.y - 200);
    expect(LOW_CAPTIONS.x).toBeGreaterThanOrEqual(LOW_CAPTION_BAND.x);
    expect(LOW_CAPTIONS.y).toBeGreaterThanOrEqual(LOW_CAPTION_BAND.y);
    expect(right(LOW_CAPTIONS)).toBeLessThanOrEqual(right(LOW_CAPTION_BAND));
    expect(bottom(LOW_CAPTIONS)).toBeLessThanOrEqual(bottom(LOW_CAPTION_BAND));
    // Room for one line at a size that reads on a phone, in every script (Telugu's line is the tallest, 1.36 of the size).
    expect(LOW_CAPTIONS.height).toBeGreaterThanOrEqual(1.36 * CAPTION.oneLine);
  });

  it('is slim: 80 px, one line of words, its bottom on the safe area\'s', () => {
    expect(LOW_CAPTION_BAND.height).toBe(80);
    expect(bottom(LOW_CAPTION_BAND)).toBe(SAFE.bottom);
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
            LOW_CAPTIONS,
          );
          const what = `${name} ${language} "${page.words.map((word) => word.text).join(' ')}"`;
          pages += 1;
          expect(layout.lines.length, what).toBe(1);
          for (const line of layout.lines) expect(line.width + 2 * layout.reach, what).toBeLessThanOrEqual(LOW_CAPTIONS.width + 0.5);
          expect(layout.pitch * layout.lines.length, what).toBeLessThanOrEqual(LOW_CAPTIONS.height + 0.5);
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
            LOW_CAPTIONS,
          );
          const what = `${file} ${language} "${page.words.map((word) => word.text).join(' ')}"`;
          for (const line of layout.lines) expect(line.width + 2 * layout.reach, what).toBeLessThanOrEqual(LOW_CAPTIONS.width + 0.5);
          expect(layout.pitch * layout.lines.length, what).toBeLessThanOrEqual(LOW_CAPTIONS.height + 0.5);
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
      return renderToStaticMarkup(React.createElement(SketchCaptions, {pages: props.captions, language: 'en', accent: '#22D3EE', box: LOW_CAPTIONS}));
    };
    const at = page.from + 2;
    expect(draw(at)).toBe(draw(at));
    expect(draw(at)).toContain(page.words[0]!.text.replace(/[.,;:]+$/u, ''));
    expect(draw(at)).toContain(`top:${LOW_CAPTIONS.y}px`);
    // No band, box or pill under the words: nothing is drawn at the band's own place, and in a silence nothing at all.
    expect(draw(at)).not.toContain(`top:${LOW_CAPTION_BAND.y}px`);
    const silent = props.captions.findIndex((p, i) => i > 0 && p.from - props.captions[i - 1]!.to > 20);
    expect(draw(props.captions[silent]!.from - 5)).toBe('');
  });
});
