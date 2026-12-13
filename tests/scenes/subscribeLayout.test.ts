/**
 * What the review of the subscribe animation asked for, held: a hand large enough to read as a hand, the bell, the
 * button and the hand filling their box evenly with no side of it left empty, and a small animation that never
 * shares the strip under the stage with the hook line or the end card. tests/scenes/subscribe.test.ts holds the
 * rest: every part inside its box at every frame, the order of its story, its words.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type RenderProps, type SubscribeSize, type SubscribeWindow} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {END_CARD_DELAY} from '../../src/video/chrome/EndCard';
import {HOOK_FRAMES} from '../../src/video/chrome/Hook';
import {
  HAND,
  HAND_SHAPE,
  SUBSCRIBE_FRAMES,
  SUBSCRIBE_LEAST,
  SUBSCRIBE_TEXT,
  subscribeBox,
  subscribeInk,
  subscribeParts,
  subscribeState,
  subscribeWindows,
  tapFrame,
  union,
} from '../../src/video/chrome/Subscribe';
import {faceFor} from '../../src/video/design/sketch/faces';
import type {Box} from '../../src/video/kit/geometry';
import {Short} from '../../src/video/Short';
import {STAGE, STAGE_WITH_CAPTIONS, applyTemplate, type Rect} from '../../src/video/theme';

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
  return {...remotion, useCurrentFrame, Sequence};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const SIZES: SubscribeSize[] = ['small', 'full'];
const STAGES: Rect[] = [STAGE, STAGE_WITH_CAPTIONS];
const LENGTHS = [SUBSCRIBE_LEAST, 60, SUBSCRIBE_FRAMES.small, SUBSCRIBE_FRAMES.full, 240];
const LOOKS = ['sketch', 'blackboard'] as const;

const sides = (inner: Box, outer: Box): {left: number; right: number; top: number; bottom: number} => ({
  left: inner.cx - inner.w / 2 - (outer.cx - outer.w / 2),
  right: outer.cx + outer.w / 2 - (inner.cx + inner.w / 2),
  top: inner.cy - inner.h / 2 - (outer.cy - outer.h / 2),
  bottom: outer.cy + outer.h / 2 - (inner.cy + inner.h / 2),
});

describe('the hand of the subscribe animation', () => {
  it('is drawn larger than the other parts: taller than the button it presses, and longer than the button is tall twice over', () => {
    for (const id of LOOKS) {
      applyTemplate(id);
      const face = faceFor(SUBSCRIBE_TEXT.after, 'heavy');
      for (const size of SIZES) {
        expect(HAND[size].scale, size).toBeGreaterThanOrEqual(1.3);
        for (const stage of STAGES) {
          const parts = subscribeParts(subscribeBox(size, stage), size, face);
          expect(parts.handUnit).toBeCloseTo(HAND[size].scale * parts.unit, 9);
          const hand = subscribeInk(parts, subscribeState(tapFrame(90), 90))[2]!;
          expect(hand.h, `${id} ${size}`).toBeGreaterThan(parts.button.h);
          expect(HAND_SHAPE.palm.to * parts.handUnit, `${id} ${size}`).toBeGreaterThan(1.8 * parts.button.h);
        }
      }
      // The one over the end of the video has the room for a hand half as tall again as its button.
      const full = subscribeParts(subscribeBox('full', STAGE), 'full', face);
      expect(subscribeInk(full, subscribeState(tapFrame(150), 150))[2]!.h).toBeGreaterThan(1.4 * full.button.h);
    }
  });

  it('is on the board for as long as the animation is: it waits beside the button, presses it and draws back, and is never taken away', () => {
    for (const length of LENGTHS) {
      const tap = tapFrame(length);
      for (let frame = 0; frame < length; frame++) {
        const state = subscribeState(frame, length);
        // There with the button's outline, before the press, and from then on as long as anything is.
        if (frame >= Math.min(8, tap - 4)) expect(state.hand, `${length} at ${frame}`).toBe(1);
        if (frame > 0) expect(state.hand).toBeGreaterThanOrEqual(subscribeState(frame - 1, length).hand);
      }
      expect(subscribeState(0, length).hand).toBe(0);
      expect(subscribeState(length, length).hand).toBe(0);
    }
    // The ink the tests hold inside the box has the hand in it at every frame it is drawn on.
    applyTemplate('sketch');
    const parts = subscribeParts(subscribeBox('full', STAGE), 'full', faceFor(SUBSCRIBE_TEXT.after, 'heavy'));
    for (let frame = 1; frame < 149; frame++) {
      const state = subscribeState(frame, 150);
      if (state.shown > 0.001) expect(subscribeInk(parts, state).length, `at ${frame}`).toBe(3);
    }
    // It moves only along its row: in to the button and back out to where it waited.
    const waiting = subscribeInk(parts, subscribeState(2, 150))[2]!;
    const pressing = subscribeInk(parts, subscribeState(tapFrame(150), 150))[2]!;
    const back = subscribeInk(parts, subscribeState(tapFrame(150) + 30, 150))[2]!;
    expect(waiting.cx - pressing.cx).toBeCloseTo(parts.travel, 6);
    expect(back.cx).toBeCloseTo(waiting.cx, 6);
    for (const at of [pressing, back]) expect(at.cy).toBeCloseTo(waiting.cy, 6);
  });
});

describe('the layout of the subscribe animation', () => {
  it('has the bell, the button and the hand together in the middle of the box: what they reach is as far from one side as from the other', () => {
    for (const id of LOOKS) {
      applyTemplate(id);
      const face = faceFor(SUBSCRIBE_TEXT.after, 'heavy');
      for (const size of SIZES) {
        for (const stage of STAGES) {
          const box = subscribeBox(size, stage);
          const parts = subscribeParts(box, size, face);
          for (const length of LENGTHS) {
            const reached: Box[] = [];
            for (let frame = 0; frame < length; frame++) {
              const state = subscribeState(frame, length);
              const ink = subscribeInk(parts, state);
              reached.push(...ink);
              if (state.shown <= 0.5) continue;
              // On no frame is one side empty: the hand moves in and out by less than a tenth of the box.
              const now = sides(union(ink), box);
              expect(Math.abs(now.left - now.right), `${id} ${size} ${length} at ${frame}`).toBeLessThan(0.08 * box.w);
              expect(Math.max(now.left, now.right), `${id} ${size} ${length} at ${frame}`).toBeLessThan(0.17 * box.w);
            }
            const whole = sides(union(reached), box);
            expect(whole.left, `${id} ${size} ${length}`).toBeCloseTo(whole.right, 0);
            expect(whole.top, `${id} ${size} ${length}`).toBeCloseTo(whole.bottom, 0);
            expect(whole.left).toBeGreaterThan(0);
            expect(whole.top).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('gives the full one a card wide enough for a button whose words are as large as a headline note', () => {
    applyTemplate('sketch');
    const box = subscribeBox('full', STAGE);
    // Inside the stage, 12 px clear either side.
    expect(box.w).toBe(STAGE.width - 24);
    const parts = subscribeParts(box, 'full', faceFor(SUBSCRIBE_TEXT.after, 'heavy'));
    expect(parts.button.h).toBeGreaterThanOrEqual(96);
    expect(parts.label.size).toBeGreaterThanOrEqual(44);
  });
});

describe('a small subscribe animation and the strip under the stage', () => {
  const strip = {from: HOOK_FRAMES, to: 1000};
  const small = (from: number, durationInFrames: number): SubscribeWindow => ({from, durationInFrames, size: 'small'});

  it('is left as it is when its window is clear of the hook line and the end card, and so is every full one', () => {
    const windows: SubscribeWindow[] = [small(HOOK_FRAMES, 90), small(400, 90), small(910, 90), {from: 0, durationInFrames: 150, size: 'full'}, {from: 950, durationInFrames: 150, size: 'full'}];
    const kept = subscribeWindows(windows, strip);
    expect(kept).toEqual(windows);
    kept.forEach((window, index) => expect(window).toBe(windows[index]));
    // A video without a hook line has the strip free from its first frame.
    expect(subscribeWindows([small(0, 90)], {from: 0, to: 1000})).toEqual([small(0, 90)]);
    expect(subscribeWindows([], strip)).toEqual([]);
  });

  it('starts when the hook line has gone, if its window would start under it, and still ends where it would', () => {
    expect(subscribeWindows([small(10, 120)], strip)).toEqual([small(HOOK_FRAMES, 130 - HOOK_FRAMES)]);
    expect(subscribeWindows([small(HOOK_FRAMES - 1, 90)], strip)).toEqual([small(HOOK_FRAMES, 89)]);
  });

  it('ends before the end card comes, if its window would run into it', () => {
    expect(subscribeWindows([small(940, 90)], strip)).toEqual([small(940, 60)]);
    expect(subscribeWindows([small(20, 2000)], strip)).toEqual([small(HOOK_FRAMES, 1000 - HOOK_FRAMES)]);
  });

  it('is not drawn at all when the strip is free for too short a time to play in', () => {
    // Under the hook from start to end, and one the hook leaves less than the shortest animation.
    expect(subscribeWindows([small(0, HOOK_FRAMES)], strip)).toEqual([]);
    expect(subscribeWindows([small(10, HOOK_FRAMES + SUBSCRIBE_LEAST - 11)], strip)).toEqual([]);
    expect(subscribeWindows([small(10, HOOK_FRAMES + SUBSCRIBE_LEAST - 10)], strip)).toEqual([small(HOOK_FRAMES, SUBSCRIBE_LEAST)]);
    expect(subscribeWindows([small(1000 - SUBSCRIBE_LEAST + 1, 90)], strip)).toEqual([]);
    expect(subscribeWindows([small(1200, 90)], strip)).toEqual([]);
    // The others of the video are kept, in their order.
    const full: SubscribeWindow = {from: 900, durationInFrames: 150, size: 'full'};
    expect(subscribeWindows([small(0, 40), small(300, 90), full], strip)).toEqual([small(300, 90), full]);
  });

  const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
  const props: RenderProps = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
  const draw = (video: RenderProps, frame: number): string => {
    clock.frame = frame;
    return renderToStaticMarkup(React.createElement(Short, video));
  };
  const asks = (html: string): number => html.split('data-subscribe=""').length - 1;

  it('is kept out of the strip by Short while the hook line has it, and drawn from the frame the hook has gone', () => {
    expect(props.hook).not.toBeNull();
    const early: RenderProps = {...props, subscribe: [small(20, 150)]};
    for (const frame of [20, 40, HOOK_FRAMES - 1]) {
      const html = draw(early, frame);
      expect(asks(html), `frame ${frame}`).toBe(0);
      expect(html, `frame ${frame}`).toContain(props.hook!);
    }
    for (const frame of [HOOK_FRAMES + 1, HOOK_FRAMES + 20, 160]) {
      const html = draw(early, frame);
      expect(asks(html), `frame ${frame}`).toBe(1);
      expect(html, `frame ${frame}`).not.toContain(props.hook!);
    }
    expect(asks(draw(early, 170))).toBe(0);
    // Without a hook line the same window plays from its own first frame.
    expect(asks(draw({...early, hook: null}, 40))).toBe(1);
  });

  it('is kept out of the strip by Short once the end card has it', () => {
    const end = props.voiceEndFrame + END_CARD_DELAY;
    const late: RenderProps = {...props, subscribe: [small(end - 60, 150)]};
    expect(asks(draw(late, end - 30))).toBe(1);
    for (const frame of [end, end + 10, end + 60]) expect(asks(draw(late, frame)), `frame ${frame}`).toBe(0);
  });

  it('plays where the storyboard puts it in a 3-minute Short as it is written: the windows of the fixture are drawn as they are', () => {
    const windows = props.subscribe!;
    expect(windows.map((window) => window.size)).toEqual(['small', 'full']);
    expect(subscribeWindows(windows, {from: HOOK_FRAMES, to: props.voiceEndFrame + END_CARD_DELAY})).toEqual(windows);
    for (const window of windows) {
      expect(asks(draw(props, window.from + tapFrame(window.durationInFrames)))).toBe(1);
      expect(asks(draw(props, window.from - 1))).toBe(0);
    }
  });
});
