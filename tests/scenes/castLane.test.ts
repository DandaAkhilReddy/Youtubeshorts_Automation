/**
 * Where the channel's cast is drawn, and what turning it on changes: a lane of its own under the strip of a shorter
 * stage, only in the formats that draw it (the 3-minute Short and the lesson), never together with burned-in captions,
 * and nothing at all while the channel has no cast.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {CAST_DESIGN_IDS, DEFAULT_BRAND, type Brand} from '../../src/core/brand';
import {FPS} from '../../src/core/constants';
import {FORMATS, VIDEO_FORMAT_IDS, burnsCaptions, drawsCast} from '../../src/core/format';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {brandFor, castOf, configSchema, loadConfig} from '../../src/pipeline/config';
import {subscribeBox} from '../../src/video/chrome/Subscribe';
import {LESSON_WIDE_LANE} from '../../src/video/theme';
import {
  CAPTIONS,
  CAST_CAPTIONS,
  CAST_CAPTION_BAND,
  CAST_FLOOR,
  CAST_LANE,
  FOOTER,
  SAFE,
  STAGE,
  STAGE_WITH_CAPTIONS,
  STAGE_WITH_CAST,
  STRIP_REACH,
  calloutCentre,
  captionsFor,
  castLaneFor,
  stageFor,
} from '../../src/video/theme';

const shipped = loadConfig();
const CAST = {design: CAST_DESIGN_IDS[0]} as const;
const bottomOf = (rect: {y: number; height: number}): number => rect.y + rect.height;

describe('the cast lane', () => {
  it('lies under the strip of the shorter stage, inside the safe area, above the footer', () => {
    expect(CAST_LANE).toEqual({x: 56, y: 1160, width: 880, height: 330});
    expect(STAGE_WITH_CAST).toEqual({x: 56, y: 380, width: 880, height: 656});
    const strip = calloutCentre(STAGE_WITH_CAST);
    // The strip's band, with the pixel either side of it the stage and the lane keep.
    expect(CAST_LANE.y).toBeGreaterThan(strip.y + STRIP_REACH);
    expect(bottomOf(STAGE_WITH_CAST)).toBeLessThan(strip.y - STRIP_REACH);
    expect(bottomOf(CAST_LANE)).toBeLessThanOrEqual(SAFE.bottom);
    expect(bottomOf(CAST_LANE)).toBeLessThanOrEqual(FOOTER.y);
    expect(CAST_LANE.x + CAST_LANE.width).toBeLessThanOrEqual(SAFE.right);
    expect(CAST_LANE.x).toBeGreaterThanOrEqual(SAFE.left);
    expect(CAST_FLOOR).toBeGreaterThan(CAST_LANE.y);
    expect(CAST_FLOOR).toBeLessThan(bottomOf(CAST_LANE));
  });

  it('is a Short\'s lane in a lesson too, whose chapters are laid out as their Shorts; the widescreen lesson draws him in a lane of its own', () => {
    expect({width: FORMATS.lesson.width, height: FORMATS.lesson.height}).toEqual({width: 1920, height: 1080});
    expect(castLaneFor({cast: {design: CAST_DESIGN_IDS[0]}}, 'lesson')).toEqual(CAST_LANE);
    // The lesson's own lane is beside the stage, on its right, never under the strip as a Short's.
    expect(LESSON_WIDE_LANE.x).toBeGreaterThan(CAST_LANE.x + CAST_LANE.width);
  });

  it('holds where burned-in captions are written, which is why the two are never on together', () => {
    expect(CAPTIONS.y).toBeGreaterThan(CAST_LANE.y);
    expect(bottomOf(CAPTIONS)).toBeLessThan(bottomOf(CAST_LANE));
  });

  it("keeps the small subscribe animation in the strip and the full one over the stage", () => {
    const small = subscribeBox('small', STAGE_WITH_CAST);
    expect(small.cy - small.h / 2).toBeGreaterThan(bottomOf(STAGE_WITH_CAST));
    expect(small.cy + small.h / 2).toBeLessThan(CAST_LANE.y);
    const full = subscribeBox('full', STAGE_WITH_CAST);
    expect(full.cy - full.h / 2).toBeGreaterThan(STAGE_WITH_CAST.y);
    expect(full.cy + full.h / 2).toBeLessThan(bottomOf(STAGE_WITH_CAST));
  });
});

describe('which videos draw the cast', () => {
  it('none while the channel has no cast; with one, the 3-minute Short and the lesson, never the 59-second Short', () => {
    for (const format of [undefined, ...VIDEO_FORMAT_IDS]) {
      expect(drawsCast({}, format), String(format)).toBe(false);
      expect(drawsCast({cast: CAST}, format), String(format)).toBe(format === 'short3' || format === 'lesson');
    }
    expect(FORMATS.short59.cast).toBe(false);
  });

  it('lays their diagrams out on the shorter stage, and nothing else', () => {
    expect(stageFor({burnCaptions: false}, 'short3')).toBe(STAGE);
    expect(stageFor({burnCaptions: false, cast: CAST}, 'short3')).toBe(STAGE_WITH_CAST);
    expect(stageFor({burnCaptions: false, cast: CAST}, 'lesson')).toBe(STAGE_WITH_CAST);
    expect(stageFor({burnCaptions: false, cast: CAST}, 'short59')).toBe(STAGE);
    expect(stageFor({burnCaptions: false, cast: CAST}, undefined)).toBe(STAGE);
    expect(stageFor({burnCaptions: true}, 'short59')).toBe(STAGE_WITH_CAPTIONS);
    expect(castLaneFor({cast: CAST}, 'short3')).toBe(CAST_LANE);
    expect(castLaneFor({cast: CAST}, 'short59')).toBeNull();
    expect(castLaneFor({}, 'short3')).toBeNull();
  });
});

describe('brand.cast in config/channel.json', () => {
  it('is the photo design in the committed config (the owner turned it on), which the brand a video is drawn with carries', () => {
    expect(shipped.brand.cast).toEqual({design: 'photo'});
    expect(castOf(shipped)).toEqual({design: 'photo'});
    expect(brandFor(shipped, 'en').cast).toEqual({design: 'photo'});
    expect('cast' in DEFAULT_BRAND).toBe(false);
  });

  it('takes a design, or false for none, and nothing else', () => {
    for (const design of CAST_DESIGN_IDS) {
      const config = configSchema.parse({...shipped, brand: {...shipped.brand, cast: {design}}});
      expect(brandFor(config, 'en').cast).toEqual({design});
      expect(castOf(config)).toEqual({design});
    }
    const off = configSchema.parse({...shipped, brand: {...shipped.brand, cast: false}});
    expect(castOf(off)).toBeUndefined();
    expect('cast' in brandFor(off, 'en')).toBe(false);
    expect(configSchema.safeParse({...shipped, brand: {...shipped.brand, cast: {design: 'nobody'}}}).success).toBe(false);
    expect(configSchema.safeParse({...shipped, brand: {...shipped.brand, cast: true}}).success).toBe(false);
  });

  it('goes together with burned-in captions, which are written on a band at the bottom of its lane', () => {
    const both = configSchema.parse({...shipped, brand: {...shipped.brand, burnCaptions: true, cast: CAST}});
    const brand = brandFor(both, 'en');
    expect(stageFor(brand, 'short3')).toBe(STAGE_WITH_CAST);
    expect(castLaneFor(brand, 'short3')).toBe(CAST_LANE);
    expect(captionsFor(brand, 'short3')).toEqual({box: CAST_CAPTIONS, backing: CAST_CAPTION_BAND});
    // A 59-second Short draws no cast: its captions go in the strip under the shortened stage, as they always have.
    expect(stageFor(brand, undefined)).toBe(STAGE_WITH_CAPTIONS);
    expect(captionsFor(brand, undefined)).toEqual({box: CAPTIONS, backing: null});
    expect(configSchema.safeParse({...shipped, brand: {...shipped.brand, burnCaptions: true, cast: false}}).success).toBe(true);
  });

  it('burns captions only under the cast with "cast": the 59-second Short keeps its whole stage and has none', () => {
    const config = configSchema.parse({...shipped, brand: {...shipped.brand, burnCaptions: 'cast', cast: CAST}});
    const brand = brandFor(config, 'en');
    expect(burnsCaptions(brand, 'short3')).toBe(true);
    expect(burnsCaptions(brand, 'lesson')).toBe(true);
    expect(burnsCaptions(brand, 'short59')).toBe(false);
    expect(burnsCaptions(brand, undefined)).toBe(false);
    expect(captionsFor(brand, 'short3')).toEqual({box: CAST_CAPTIONS, backing: CAST_CAPTION_BAND});
    expect(captionsFor(brand, 'short59')).toBeNull();
    expect(stageFor(brand, 'short59')).toBe(STAGE);
    expect(stageFor(brand, 'short3')).toBe(STAGE_WITH_CAST);
    // Without a cast, "cast" burns none anywhere.
    const alone = brandFor(configSchema.parse({...shipped, brand: {...shipped.brand, burnCaptions: 'cast', cast: false}}), 'en');
    for (const format of ['short59', 'short3', 'lesson'] as const) expect(burnsCaptions(alone, format), format).toBe(false);
    expect(configSchema.safeParse({...shipped, brand: {...shipped.brand, burnCaptions: 'always'}}).success).toBe(false);
  });
});

describe('the props of a video', () => {
  const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
  const timing = estimateTiming(storyboard, 'en', 0.9);
  const brand: Brand = {...DEFAULT_BRAND, template: 'sketch'};

  it("of a 3-minute Short that draws the cast hold the narration's words, as long as the video", () => {
    const props = resolveStoryboard(storyboard, timing, {brand: {...brand, cast: CAST}, episode: 1});
    expect(props.brand.cast).toEqual(CAST);
    const words = timing.scenes.flatMap((scene) => scene.words);
    expect(props.speech).toEqual(words);
    // A chapter of a lesson cut shorter than its take keeps the words it plays.
    const cut = resolveStoryboard(storyboard, timing, {brand: {...brand, cast: CAST}, episode: 1, frames: 900});
    expect(cut.speech).toEqual(words.filter((word) => word.start < 900 / FPS));
    expect(cut.speech!.length).toBeLessThan(words.length);
  });

  it('without the cast are what they were: no words, no cast key', () => {
    const props = resolveStoryboard(storyboard, timing, {brand, episode: 1});
    expect('speech' in props).toBe(false);
    expect('speechLevels' in props).toBe(false);
    expect('cast' in props.brand).toBe(false);
  });
});
