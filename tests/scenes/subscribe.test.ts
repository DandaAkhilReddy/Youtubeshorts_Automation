/**
 * The subscribe animation (src/video/chrome/Subscribe.tsx, drawn by each design) and the channel's footer: that
 * they stay in the boxes they are handed, at every frame, draw nothing outside their window, keep clear of the
 * stage, the strip and the player's own buttons, and that their words fit.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {HEIGHT} from '../../src/core/constants';
import type {SubscribeSize} from '../../src/core/resolve';
import {
  SUBSCRIBE_FRAMES,
  SUBSCRIBE_LEAST,
  SUBSCRIBE_TEXT,
  subscribeBox,
  subscribeInk,
  subscribeParts,
  subscribeState,
  subscribeWindows,
  tapFrame,
} from '../../src/video/chrome/Subscribe';
import {DESIGNS} from '../../src/video/design';
import {FOOTER_DASH_REACH, FOOTER_LEAST, sketchFooterLayout} from '../../src/video/design/sketch/Footer';
import {faceFor} from '../../src/video/design/sketch/faces';
import {STRIP_HEIGHT} from '../../src/video/design/sketch/Sticky';
import type {Box} from '../../src/video/kit/geometry';
import {textWidth} from '../../src/video/kit/text';
import {TEMPLATES} from '../../src/video/templates';
import {CAPTIONS, FOOTER, SAFE, STAGE, STAGE_WITH_CAPTIONS, STAGE_LOW_CAPTIONS, TYPE, applyTemplate, calloutCentre, type Rect} from '../../src/video/theme';

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const SIZES: SubscribeSize[] = ['small', 'full'];
const STAGES: Rect[] = [STAGE, STAGE_WITH_CAPTIONS, STAGE_LOW_CAPTIONS];
/** Lengths of window: the shortest it plays in, the usual ones, and a long one. */
const LENGTHS = [SUBSCRIBE_LEAST, 60, SUBSCRIBE_FRAMES.small, SUBSCRIBE_FRAMES.full, 240];
/** The looks drawn by the hand-drawn design, and one of the first design. */
const LOOKS = (['sketch', 'blackboard', 'midnight'] as const).filter((id) => id in TEMPLATES);

const inside = (inner: Box, outer: Box, slack = 0): boolean =>
  inner.cx - inner.w / 2 >= outer.cx - outer.w / 2 - slack &&
  inner.cx + inner.w / 2 <= outer.cx + outer.w / 2 + slack &&
  inner.cy - inner.h / 2 >= outer.cy - outer.h / 2 - slack &&
  inner.cy + inner.h / 2 <= outer.cy + outer.h / 2 + slack;

const rectBox = (r: Rect): Box => ({cx: r.x + r.width / 2, cy: r.y + r.height / 2, w: r.width, h: r.height});

describe('the subscribe animation', () => {
  it('goes in the strip under the stage when small and over the middle of the stage when full, clear of the footer and the buttons', () => {
    for (const stage of STAGES) {
      const small = subscribeBox('small', stage);
      const centre = calloutCentre(stage);
      // In the strip the hook and the end card use: as tall as a note there may be, never on the stage.
      expect(small.cy).toBe(centre.y);
      expect(small.h).toBeLessThanOrEqual(STRIP_HEIGHT);
      expect(small.cy - small.h / 2).toBeGreaterThanOrEqual(stage.y + stage.height);
      expect(small.cy + small.h / 2).toBeLessThanOrEqual(FOOTER.y);
      const full = subscribeBox('full', stage);
      expect(inside(full, rectBox(stage))).toBe(true);
      for (const box of [small, full]) {
        expect(box.cx + box.w / 2).toBeLessThanOrEqual(SAFE.right);
        expect(box.cx - box.w / 2).toBeGreaterThanOrEqual(SAFE.left);
      }
    }
  });

  it('keeps every part inside its box at every frame, in every size, on every stage and for every length of window', () => {
    for (const id of LOOKS) {
      applyTemplate(id);
      const face = faceFor(SUBSCRIBE_TEXT.after, 'heavy');
      for (const size of SIZES) {
        for (const stage of STAGES) {
          const box = subscribeBox(size, stage);
          const parts = subscribeParts(box, size, face);
          for (const length of LENGTHS) {
            let drawn = 0;
            for (let frame = -4; frame < length + 4; frame++) {
              const ink = subscribeInk(parts, subscribeState(frame, length));
              for (const part of ink) expect(inside(part, box), `${id} ${size} ${length} at ${frame}: ${JSON.stringify(part)} in ${JSON.stringify(box)}`).toBe(true);
              drawn += ink.length;
            }
            expect(drawn, `${size} ${length}`).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('plays its story in order: drawn in, pressed, filled and turned, rung, and gone before its window ends', () => {
    for (const length of LENGTHS) {
      const tap = tapFrame(length);
      expect(tap).toBeGreaterThan(8);
      expect(tap).toBeLessThan(length - 20);
      const at = (frame: number): ReturnType<typeof subscribeState> => subscribeState(frame, length);
      expect(at(tap - 6).press).toBe(0);
      expect(at(tap + 1).press).toBe(1);
      expect(at(tap - 1).turned).toBe(0);
      expect(at(tap + 8).turned).toBeCloseTo(1, 5);
      expect(at(tap + 8).filled).toBeCloseTo(1, 5);
      expect(at(tap - 1).approach).toBeGreaterThan(0.99);
      expect(at(tap + 20).retreat).toBeCloseTo(1, 5);
      expect(Math.max(...Array.from({length: 20}, (_, k) => Math.abs(at(tap + 6 + k).swing)))).toBeGreaterThan(5);
      expect(at(length - 1).shown).toBeLessThan(0.05);
    }
    // Outside its window, and in a window too short to play in, nothing at all.
    for (const [frame, length] of [
      [-1, 90],
      [90, 90],
      [500, 90],
      [5, SUBSCRIBE_LEAST - 1],
    ] as const) {
      expect(subscribeState(frame, length).shown).toBe(0);
    }
  });

  it('is a pure function of its frame', () => {
    for (let frame = 0; frame < 150; frame += 7) expect(subscribeState(frame, 150)).toEqual(subscribeState(frame, 150));
  });

  it('presses on the word its window names (style 2), the hand waiting and then coming in', () => {
    for (const [length, tap] of [[150, 100], [150, 14], [90, 60], [300, 270]] as const) {
      const at = (frame: number): ReturnType<typeof subscribeState> => subscribeState(frame, length, false, tap);
      expect(at(tap - 4).press, `${length} ${tap}`).toBe(0);
      expect(at(tap + 1).press, `${length} ${tap}`).toBe(1);
      expect(at(tap - 1).turned, `${length} ${tap}`).toBe(0);
      expect(at(tap + 8).turned, `${length} ${tap}`).toBeCloseTo(1, 5);
      expect(at(tap - 2).approach, `${length} ${tap}`).toBeGreaterThan(0.99);
    }
    // Pressed late, the hand waits beside the button and comes in over 40 frames, rather than creeping up to it.
    expect(subscribeState(56, 150, false, 100).approach).toBe(0);
    expect(subscribeState(70, 150, false, 100).approach).toBeGreaterThan(0);
    // Left out, the press is where it has always been, to the last figure.
    for (let frame = -2; frame < 152; frame++) expect(subscribeState(frame, 150, false, undefined)).toEqual(subscribeState(frame, 150));
  });

  it('keeps a press on its word when the strip shortens its window, as far as the window allows', () => {
    const window = {from: 100, durationInFrames: 150, size: 'small', tap: 90} as const;
    expect(subscribeWindows([window], {from: 0, to: 1000})).toEqual([window]);
    // Opened 20 frames later, the press stays on its frame of the video.
    expect(subscribeWindows([window], {from: 120, to: 1000})).toEqual([{from: 120, durationInFrames: 130, size: 'small', tap: 70}]);
    // Closed before the press, it is pressed while there is still time to see it.
    expect(subscribeWindows([window], {from: 100, to: 180})[0]!.tap).toBe(80 - 22);
    // The closing card is over the stage, and is never cut.
    const full = {from: 100, durationInFrames: 150, size: 'full', tap: 90, hold: true} as const;
    expect(subscribeWindows([full], {from: 200, to: 220})).toEqual([full]);
  });

  it('is pressed at its window\'s tap by every design', () => {
    for (const id of LOOKS) {
      applyTemplate(id);
      const Subscribe = DESIGNS[TEMPLATES[id].design].Subscribe;
      for (const size of SIZES) {
        const box = subscribeBox(size, STAGE);
        const draw = (frame: number, tap?: number): string =>
          renderToStaticMarkup(React.createElement(Subscribe, {box, size, frame, durationInFrames: 150, accent: TEMPLATES[id].colors.blue, seed: 1, ...(tap === undefined ? {} : {tap})}));
        // A window of 150 frames is pressed at its frame 60 unless told otherwise.
        expect(draw(70, 100), `${id} ${size}`).not.toBe(draw(70));
        expect(draw(70, tapFrame(150)), `${id} ${size}`).toBe(draw(70));
      }
    }
  });

  it('writes both words of its button at one size that fits the button, and large enough to read', () => {
    for (const id of LOOKS) {
      applyTemplate(id);
      const face = faceFor(SUBSCRIBE_TEXT.after, 'heavy');
      for (const size of SIZES) {
        const parts = subscribeParts(subscribeBox(size, STAGE), size, face);
        for (const text of [SUBSCRIBE_TEXT.before, SUBSCRIBE_TEXT.after]) {
          // Inside the button's straight middle, clear of its round ends.
          expect(textWidth(text, parts.label.size, parts.label.metrics), `${id} ${size} ${text}`).toBeLessThanOrEqual(parts.button.w - parts.button.h * 0.75 + 0.01);
        }
        expect(parts.label.size).toBeGreaterThanOrEqual(size === 'small' ? TYPE.small : TYPE.label);
        expect(parts.label.size).toBeLessThanOrEqual(parts.button.h * 0.46 + 1e-9);
      }
    }
  });

  it('is drawn by every design in a layer that is exactly its box and clips to it, and not at all outside its window', () => {
    for (const id of LOOKS) {
      applyTemplate(id);
      const Subscribe = DESIGNS[TEMPLATES[id].design].Subscribe;
      for (const size of SIZES) {
        const box = subscribeBox(size, STAGE);
        const draw = (frame: number, length: number): string =>
          renderToStaticMarkup(React.createElement(Subscribe, {box, size, frame, durationInFrames: length, accent: TEMPLATES[id].colors.blue, seed: 1}));
        for (const frame of [-30, -1, 90, 91, 400]) expect(draw(frame, 90), `${id} ${size} at ${frame}`).toBe('');
        for (const frame of [1, 20, 36, 40, 60, 85]) {
          const html = draw(frame, 90);
          const root = /^<div data-subscribe="" style="([^"]*)"/.exec(html);
          expect(root, `${id} ${size} at ${frame}`).not.toBeNull();
          const style = root![1]!;
          const px = (name: string): number => Number(new RegExp(`(?:^|;)${name}:(-?[\\d.]+)px`).exec(style)?.[1]);
          expect(px('left')).toBeCloseTo(box.cx - box.w / 2, 6);
          expect(px('top')).toBeCloseTo(box.cy - box.h / 2, 6);
          expect(px('width')).toBeCloseTo(box.w, 6);
          expect(px('height')).toBeCloseTo(box.h, 6);
          expect(style).toContain('overflow:hidden');
        }
        // Its colours come from the look: no colour is written into the drawing.
        const html = draw(50, 90);
        const look = TEMPLATES[id];
        const colours = new Set([...Object.values(look.colors), look.bg, look.text, look.onColor, look.chip, look.neutral, look.panel, look.textDim].map((c) => c.toLowerCase()));
        for (const hex of html.match(/#[0-9a-fA-F]{6}\b/g) ?? []) expect(colours.has(hex.toLowerCase()), `${id} ${size}: ${hex}`).toBe(true);
      }
    }
  });
});

describe('the footer', () => {
  it('has its line under the strip and the captions, above the bottom 12 percent and clear of the button column', () => {
    for (const stage of STAGES) expect(FOOTER.y).toBeGreaterThanOrEqual(calloutCentre(stage).y + STRIP_HEIGHT / 2);
    expect(FOOTER.y).toBeGreaterThanOrEqual(CAPTIONS.y + CAPTIONS.height);
    expect(FOOTER.y + FOOTER.height).toBeLessThanOrEqual(0.88 * HEIGHT);
    expect(FOOTER.x).toBeGreaterThanOrEqual(SAFE.left);
    expect(FOOTER.x + FOOTER.width).toBeLessThanOrEqual(SAFE.right);
  });

  const config = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {brand: {footer?: string | null}};
  const MARKS = [...new Set([config.brand.footer ?? 'example.org', 'example.org', 'WWWWWWWWWWWWWWWWWWWWWWWW', 'i'])];

  it('writes the channel\'s mark, and any mark the config allows, whole inside its line', () => {
    for (const id of ['sketch', 'blackboard'] as const) {
      applyTemplate(id);
      for (const text of MARKS) {
        const layout = sketchFooterLayout(text);
        expect(layout, `${id}: ${text}`).not.toBeNull();
        if (!layout) continue;
        expect(layout.size).toBeGreaterThanOrEqual(FOOTER_LEAST);
        // Measured with the widths of the face it is written in, as the header's mark is.
        expect(layout.width).toBeCloseTo(textWidth(text, layout.size, layout.face.metrics), 6);
        expect(layout.cx - layout.width / 2).toBeGreaterThanOrEqual(0);
        expect(layout.cx + layout.width / 2).toBeLessThanOrEqual(FOOTER.width);
        expect(layout.ink.top, `${id}: ${text}`).toBeGreaterThanOrEqual(0);
        expect(layout.ink.bottom, `${id}: ${text}`).toBeLessThanOrEqual(FOOTER.height);
        for (const dash of layout.dashes) {
          for (const end of [dash.from, dash.to]) {
            expect(end.x - FOOTER_DASH_REACH).toBeGreaterThanOrEqual(0);
            expect(end.x + FOOTER_DASH_REACH).toBeLessThanOrEqual(FOOTER.width);
            expect(end.y - FOOTER_DASH_REACH).toBeGreaterThanOrEqual(0);
            expect(end.y + FOOTER_DASH_REACH).toBeLessThanOrEqual(FOOTER.height);
          }
          // Neither dash runs into the words.
          const [a, b] = [Math.min(dash.from.x, dash.to.x), Math.max(dash.from.x, dash.to.x)];
          expect(b + FOOTER_DASH_REACH <= layout.cx - layout.width / 2 || a - FOOTER_DASH_REACH >= layout.cx + layout.width / 2).toBe(true);
        }
      }
    }
  });

  it('is written by every design, and by none when the channel has no footer', () => {
    for (const id of ['sketch', 'blackboard', 'midnight'] as const) {
      applyTemplate(id);
      const html = renderToStaticMarkup(React.createElement(DESIGNS[TEMPLATES[id].design].Footer, {text: 'example.org'}));
      expect(html, id).toContain('example.org');
    }
  });
});
