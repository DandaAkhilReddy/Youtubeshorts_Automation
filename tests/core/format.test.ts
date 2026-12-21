/**
 * The formats (src/core/format.ts) and how the timeline planner lays a take out in each: the 59-second Short as it
 * always was, with no format named or with its own, and the 3-minute Short, whose video is as long as its narration.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DURATION_SECONDS, FPS, HEIGHT, MAX_SCENE_GAP_S, MAX_TEMPO, MAX_VOICE_S, MIN_TAIL_S, SAMPLE_RATE, TOTAL_FRAMES, TOTAL_SAMPLES, VOICE_LEAD_IN_S, WIDTH} from '../../src/core/constants';
import {DEFAULT_FORMAT, FORMATS, FORMAT_IDS, SAMPLES_PER_FRAME, formatFor, isFormatId, longestLength, maxVoiceSeconds, shapeOf, shortestLength, videoLength} from '../../src/core/format';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {NarrationTooLongError, estimateTiming, formatOf, planTimeline, takeToTimeline, videoLengthOf, type TakeSegment} from '../../src/core/timing';

const SHORT59 = FORMATS.short59;
const SHORT3 = FORMATS.short3;

const sample = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));
const long = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));

/** `count` scenes of `speech` seconds each, separated by `pause` seconds, starting at `lead`. */
const take = (count: number, speech: number, pause = 0.4, lead = 0.05): TakeSegment[] =>
  Array.from({length: count}, (_, i) => {
    const speechStart = lead + i * (speech + pause);
    return {speechStart, speechEnd: speechStart + speech};
  });

describe('the formats', () => {
  it('has the 59-second Short as the default, with exactly the numbers of the constants', () => {
    expect(DEFAULT_FORMAT).toBe('short59');
    expect(formatFor(undefined)).toBe(SHORT59);
    expect(SHORT59).toMatchObject({width: WIDTH, height: HEIGHT, length: {kind: 'exact', seconds: DURATION_SECONDS}, leadInSeconds: VOICE_LEAD_IN_S, tailSeconds: MIN_TAIL_S, maxSceneGapSeconds: MAX_SCENE_GAP_S});
    expect(longestLength(SHORT59)).toEqual({frames: TOTAL_FRAMES, seconds: DURATION_SECONDS, samples: TOTAL_SAMPLES});
    expect(shortestLength(SHORT59)).toEqual(longestLength(SHORT59));
    // The very number the planner compared a take with before there were formats, bit for bit.
    expect(maxVoiceSeconds(SHORT59)).toBe(MAX_VOICE_S);
    // Whatever the narration, a 59-second Short is 59 seconds.
    for (const voiceEnd of [0, 12.3, 57.2, 59, 400]) expect(videoLength(SHORT59, voiceEnd)).toEqual({frames: 1770, seconds: 59, samples: 2_832_000});
  });

  it('makes a 3-minute Short as long as its narration: a tail after the last word, on a whole frame', () => {
    expect(SHORT3).toMatchObject({width: 1080, height: 1920, length: {kind: 'fitted', minSeconds: 150, maxSeconds: 179}, maxSceneGapSeconds: 0});
    // 160.0 s of voice and a 1.5 s tail: 161.5 s, 4845 frames, 7,752,000 samples.
    expect(videoLength(SHORT3, 160)).toEqual({frames: 4845, seconds: 161.5, samples: 4845 * 1600});
    // The end of a word is not on a frame: the video ends on the first frame at or after the tail.
    expect(videoLength(SHORT3, 160.01).frames).toBe(4846);
    expect(videoLength(SHORT3, 160 + 1 / 30).frames).toBe(4846);
    expect(videoLength(SHORT3, 160 + 1 / 30 + 0.001).frames).toBe(4847);
    for (const voiceEnd of [151, 163.37, 170.123456, 177.4]) {
      const length = videoLength(SHORT3, voiceEnd);
      expect(length.seconds).toBe(length.frames / FPS);
      expect(length.samples).toBe(length.frames * SAMPLES_PER_FRAME);
      expect(length.seconds - (voiceEnd + SHORT3.tailSeconds)).toBeGreaterThanOrEqual(-1e-6);
      expect(length.seconds - (voiceEnd + SHORT3.tailSeconds)).toBeLessThan(1 / FPS);
    }
    expect(SAMPLES_PER_FRAME).toBe(1600);
    expect(SAMPLES_PER_FRAME).toBe(SAMPLE_RATE / FPS);
  });

  it('never makes a 3-minute Short shorter than 150 s or longer than 179.0 s', () => {
    expect(shortestLength(SHORT3)).toEqual({frames: 4500, seconds: 150, samples: 7_200_000});
    expect(longestLength(SHORT3)).toEqual({frames: 5370, seconds: 179, samples: 8_592_000});
    for (const voiceEnd of [0, 30, 148.4, 148.5]) expect(videoLength(SHORT3, voiceEnd).frames).toBe(4500);
    expect(videoLength(SHORT3, 148.6).frames).toBe(4503);
    for (const voiceEnd of [177.5, 177.6, 180, 1000]) expect(videoLength(SHORT3, voiceEnd).frames).toBe(5370);
    expect(maxVoiceSeconds(SHORT3)).toBeCloseTo(177.2, 9);
  });

  it('knows its ids, and reads the shape of a video from its props, which for a 59-second Short say nothing', () => {
    expect(FORMAT_IDS).toEqual(['short59', 'short3']);
    expect(isFormatId('short3')).toBe(true);
    expect(isFormatId('wide')).toBe(false);
    expect(shapeOf({})).toEqual({format: 'short59', width: 1080, height: 1920, fps: 30, durationInFrames: 1770});
    expect(shapeOf({format: 'short3', width: 1080, height: 1920, durationInFrames: 4845})).toEqual({format: 'short3', width: 1080, height: 1920, fps: 30, durationInFrames: 4845});
  });

  it('takes the format of a storyboard from the storyboard: none named is the 59-second Short', () => {
    expect(formatOf(sample)).toBe(SHORT59);
    expect(formatOf(long)).toBe(SHORT3);
    expect(videoLengthOf(estimateTiming(sample, 'en'), formatOf(sample)).frames).toBe(TOTAL_FRAMES);
  });
});

describe('planTimeline, in the 59-second Short', () => {
  it('plans exactly what it planned before a format could be named', () => {
    const cases: Array<[TakeSegment[], number, number[] | undefined]> = [
      [take(4, 12, 0.1), 50, undefined],
      [take(6, 8.5, 0.1), 60, undefined],
      [take(4, 14.8, 0.1), 60.2, undefined],
      [[{speechStart: 0.5, speechEnd: 10}, {speechStart: 10.6, speechEnd: 20}], 21, [0.2, 10.25, 20.4]],
      [[{speechStart: 0.5, speechEnd: 57.5}], 58, [0, 58]],
    ];
    for (const [segments, takeEnd, cuts] of cases) expect(planTimeline(segments, takeEnd, cuts, SHORT59)).toEqual(planTimeline(segments, takeEnd, cuts));
    expect(() => planTimeline(take(4, 17, 0.1), 70, undefined, SHORT59)).toThrow(NarrationTooLongError);
  });
});

describe('planTimeline, in the 3-minute Short', () => {
  it('lays the take out as it was spoken: its own pauses, none added, from the lead-in on', () => {
    const segments = take(12, 13);
    const takeEnd = segments.at(-1)!.speechEnd + 0.3;
    const plan = planTimeline(segments, takeEnd, undefined, SHORT3);
    expect(plan.tempo).toBe(1);
    expect(plan.extraGap).toBe(0);
    expect(plan.placements[0]!.timelineStart).toBe(VOICE_LEAD_IN_S);
    // Each piece follows the one before it with nothing in between, so the pauses are the take's.
    for (let i = 1; i < plan.placements.length; i++) {
      const previous = plan.placements[i - 1]!;
      expect(plan.placements[i]!.timelineStart).toBeCloseTo(previous.timelineStart + (previous.sourceEnd - previous.sourceStart), 9);
    }
    const span = plan.placements.at(-1)!.sourceEnd - plan.placements[0]!.sourceStart;
    expect(plan.voiceEnd).toBeCloseTo(VOICE_LEAD_IN_S + span, 9);
    // The same take is refused by the 59-second Short: it is nearly three times too long for it.
    expect(() => planTimeline(segments, takeEnd)).toThrow(NarrationTooLongError);
  });

  it('gives a video that ends a tail after the last word, between 150 and 179 s', () => {
    const segments = take(12, 13);
    const plan = planTimeline(segments, segments.at(-1)!.speechEnd + 0.3, undefined, SHORT3);
    const lastWord = takeToTimeline(plan, 11, segments[11]!.speechEnd);
    const length = videoLength(SHORT3, lastWord);
    expect(length.seconds).toBeGreaterThanOrEqual(lastWord + 1.5 - 1e-6);
    expect(length.seconds).toBeLessThan(lastWord + 1.5 + 1 / FPS);
    expect(length.seconds).toBeGreaterThan(150);
    expect(length.seconds).toBeLessThan(179);
  });

  it('speeds up a take that would run over 179.0 s, by at most MAX_TEMPO, and still ends in time', () => {
    // 12 scenes of 14.6 s with 0.4 s between them: 179.6 s from the first cut to the last, 2.4 s too many.
    const segments = take(12, 14.6);
    const raw = segments.at(-1)!.speechEnd - segments[0]!.speechStart;
    expect(raw).toBeGreaterThan(maxVoiceSeconds(SHORT3));
    const plan = planTimeline(segments, raw + 0.05, undefined, SHORT3);
    expect(plan.tempo).toBeGreaterThan(1);
    expect(plan.tempo).toBeLessThanOrEqual(MAX_TEMPO);
    expect(plan.tempo).toBeCloseTo(raw / 177.2, 9);
    expect(plan.voiceEnd).toBeLessThanOrEqual(179 - 1.5 + 1e-6);
    expect(videoLength(SHORT3, plan.voiceEnd).frames).toBe(5370);
  });

  it('refuses a take that would not fit even sped up, and says by how much to shorten it', () => {
    // 12 scenes of 16 s: 196.4 s, and 177.2 s sped up by 7% only holds 189.6 s.
    const segments = take(12, 16);
    let thrown: unknown;
    try {
      planTimeline(segments, 200, undefined, SHORT3);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(NarrationTooLongError);
    const error = thrown as NarrationTooLongError;
    expect(error.maxSeconds).toBeCloseTo(177.2 * MAX_TEMPO, 9);
    expect(error.speechSeconds).toBeCloseTo(196.4, 6);
    expect(error.message).toMatch(/at most 189\.6s fits .*Shorten the script by about 4%/);
    // Just inside what the speed-up can take.
    expect(planTimeline(take(12, 15.4), 200, undefined, SHORT3).tempo).toBeLessThanOrEqual(MAX_TEMPO);
  });
});

describe('estimateTiming, for a 3-minute storyboard', () => {
  it('lays the narration out at its own length, cues inside their scenes, and the video inside the format', () => {
    // At the English rate and at the owner's pace as measured on 20 December 2026, for the fixture lengthened then.
    for (const pace of [1, 0.98]) {
      const timing = estimateTiming(long, 'en', pace);
      expect(timing.scenes).toHaveLength(long.scenes.length);
      let previousEnd = 0;
      for (const scene of timing.scenes) {
        expect(scene.start).toBeGreaterThanOrEqual(previousEnd);
        expect(scene.end).toBeGreaterThan(scene.start);
        for (const time of Object.values(scene.cueTimes)) {
          expect(time).toBeGreaterThanOrEqual(scene.start - 1e-9);
          expect(time).toBeLessThanOrEqual(scene.end + 1e-9);
        }
        previousEnd = scene.end;
      }
      const length = videoLengthOf(timing, SHORT3);
      expect(length.seconds).toBeGreaterThanOrEqual(150);
      expect(length.seconds).toBeLessThanOrEqual(176);
      // Nothing is squeezed: the last word ends where the characters before it, at this pace, put it.
      expect(length.seconds - previousEnd).toBeGreaterThanOrEqual(1.5 - 1e-6);
      expect(length.seconds - previousEnd).toBeLessThan(1.5 + 1 / FPS);
    }
    // A slower voice makes a longer video of the same words.
    expect(videoLengthOf(estimateTiming(long, 'en', 0.9), SHORT3).frames).toBeGreaterThan(videoLengthOf(estimateTiming(long, 'en', 1), SHORT3).frames);
  });

  it('squeezes a narration far too long into the longest video instead of throwing, so a preview always renders', () => {
    const endless = structuredClone(long);
    for (const scene of endless.scenes) scene.narration.en = `${scene.narration.en} ${'and a few more words '.repeat(6)}`;
    const timing = estimateTiming(endless, 'en');
    expect(timing.scenes.at(-1)!.end).toBeLessThanOrEqual(179 - 1.5 + 1e-6);
    expect(videoLengthOf(timing, SHORT3).frames).toBe(5370);
  });
});
