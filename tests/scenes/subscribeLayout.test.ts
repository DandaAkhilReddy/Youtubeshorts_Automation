/**
 * What the review of the subscribe animation asked for, held: a hand large enough to read as a hand, and the bell,
 * the button and the hand filling their box evenly with no side of it left empty. tests/scenes/subscribe.test.ts
 * holds the rest: every part inside its box at every frame, the order of its story, its words.
 */
import {afterAll, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import type {SubscribeSize} from '../../src/core/resolve';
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
  tapFrame,
  union,
} from '../../src/video/chrome/Subscribe';
import {faceFor} from '../../src/video/design/sketch/faces';
import type {Box} from '../../src/video/kit/geometry';
import {STAGE, STAGE_WITH_CAPTIONS, applyTemplate, type Rect} from '../../src/video/theme';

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
