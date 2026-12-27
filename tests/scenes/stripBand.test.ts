/**
 * What is drawn in the strip under the stage stays in the strip's band (`calloutCentre(stage).y` ± `STRIP_REACH`) on
 * every frame, on every stage: the hook's note as it peels off, a note of the diagram, the small subscribe animation.
 * In a video with low captions they are written under that band, so nothing of the strip ever shares a pixel with them.
 */
import {describe, expect, it} from 'vitest';
import {subscribeBox} from '../../src/video/chrome/Subscribe';
import {HOOK_FRAMES} from '../../src/video/chrome/Hook';
import {sketchHookPlace} from '../../src/video/design/sketch/Hook';
import {noteBox} from '../../src/video/scenes/diagram/layout';
import {LOW_CAPTION_BAND, STAGE, STAGE_WITH_CAPTIONS, STAGE_LOW_CAPTIONS, STRIP_REACH, calloutCentre, type Rect} from '../../src/video/theme';

const STAGES: Array<[string, Rect]> = [
  ['the full stage', STAGE],
  ['the stage with captions', STAGE_WITH_CAPTIONS],
  ['the stage with low captions', STAGE_LOW_CAPTIONS],
];
/** How far a sticky note's shadow reaches under its paper, in px (`StickyNote`: 16 down, 12 in, 14 of blur). */
const SHADOW_BELOW = 18;
/** Hooks of the length the schema allows, short and long. */
const HOOKS = ['Why?', 'Poems, yes. Order 42, no. Why?', 'Order 42, yes. Whole chat? No.', 'One tiny change, huge outage!!'];

describe('the strip under the stage', () => {
  for (const [name, stage] of STAGES) {
    const band = {top: calloutCentre(stage).y - STRIP_REACH, bottom: calloutCentre(stage).y + STRIP_REACH};

    it(`keeps the sketch hook's note in its band on every frame, as it peels off too: ${name}`, () => {
      for (const text of HOOKS) {
        for (let frame = 0; frame < HOOK_FRAMES; frame++) {
          const ys = sketchHookPlace(text, stage, frame).corners.map((corner) => corner.y);
          expect(Math.max(...ys), `${text} at frame ${frame}`).toBeLessThanOrEqual(band.bottom);
          expect(Math.min(...ys), `${text} at frame ${frame}`).toBeGreaterThanOrEqual(band.top);
        }
      }
    });

    it(`keeps a note and the small subscribe animation in its band: ${name}`, () => {
      for (const text of ['MCP', 'One protocol for every tool', 'A host runs one client per server']) {
        const note = noteBox(text, undefined, stage);
        expect(note.cy + note.h / 2, text).toBeLessThanOrEqual(band.bottom);
        expect(note.cy - note.h / 2, text).toBeGreaterThanOrEqual(band.top);
      }
      const small = subscribeBox('small', stage);
      expect(small.cy + small.h / 2).toBeLessThanOrEqual(band.bottom);
      expect(small.cy - small.h / 2).toBeGreaterThanOrEqual(band.top);
    });
  }

  it("keeps the hook's note, its shadow too, above the low captions on every frame", () => {
    for (const text of [...HOOKS, 'Can an AI that only writes words find a real order?']) {
      for (let frame = 0; frame < HOOK_FRAMES; frame++) {
        const ys = sketchHookPlace(text, STAGE_LOW_CAPTIONS, frame).corners.map((corner) => corner.y);
        expect(Math.max(...ys) + SHADOW_BELOW, `${text} at frame ${frame}`).toBeLessThan(LOW_CAPTION_BAND.y);
      }
    }
  });

  it('ends far above the band low captions are written in', () => {
    expect(calloutCentre(STAGE_LOW_CAPTIONS).y + STRIP_REACH).toBeLessThan(LOW_CAPTION_BAND.y - 200);
  });

  it('drops the peeling hook as far as it always did where the band has room for it', () => {
    // Only the last ten frames peel; before them the note is where it always was.
    const rest = sketchHookPlace(HOOKS[0]!, STAGE, 0);
    expect(sketchHookPlace(HOOKS[0]!, STAGE, HOOK_FRAMES - 11)).toEqual(rest);
    const peeled = sketchHookPlace(HOOKS[0]!, STAGE, HOOK_FRAMES - 1);
    expect(peeled.drop).toBeGreaterThan(rest.drop);
    expect(peeled.tilt).toBeLessThan(rest.tilt);
  });
});
