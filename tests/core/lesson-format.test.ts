/**
 * The lesson as a format (src/core/format.ts): the long widescreen video of a day (1920x1080, a regular YouTube video), made of its 3-minute Shorts. It
 * is a format a video is made in, never one a storyboard is written in, and its length is a whole number of frames
 * that is sample-exact, as for the Shorts.
 */
import {describe, expect, it} from 'vitest';
import {FPS, MIN_TAIL_S, SAMPLE_RATE, VOICE_LEAD_IN_S} from '../../src/core/constants';
import {FORMATS, FORMAT_IDS, SAMPLES_PER_FRAME, VIDEO_FORMAT_IDS, formatFor, isFormatId, isVideoFormatId, lengthOf, longestLength, shapeOf, shortestLength, videoLength} from '../../src/core/format';

const LESSON = FORMATS.lesson;

describe('the lesson format', () => {
  it('is widescreen, 1920x1080, 30 fps, fitted to its content under a cap of 900 s, and has no end card', () => {
    expect(LESSON).toMatchObject({id: 'lesson', width: 1920, height: 1080, length: {kind: 'fitted', minSeconds: 60, maxSeconds: 900}, endCard: false});
    expect(formatFor('lesson')).toBe(LESSON);
    expect(longestLength(LESSON)).toEqual({frames: 27_000, seconds: 900, samples: 27_000 * 1600});
    expect(shortestLength(LESSON)).toEqual({frames: 1800, seconds: 60, samples: 1800 * 1600});
    // A chapter is laid out as its Short is: the same lead-in and tail.
    expect(LESSON.leadInSeconds).toBe(VOICE_LEAD_IN_S);
    expect(LESSON.tailSeconds).toBe(MIN_TAIL_S);
    // It ends on its outro held for YouTube's end screen, 20 s: its sound has to reach that close to its end, and a
    // second more, not only a share of it as a Short's.
    expect(LESSON.endScreenSeconds).toBe(20);
    expect(LESSON.quietEndSeconds).toBe(21);
    expect(FORMATS.short59.endScreenSeconds).toBeUndefined();
    expect(FORMATS.short3.endScreenSeconds).toBeUndefined();
    expect(FORMATS.short59.quietEndSeconds).toBeUndefined();
    expect(FORMATS.short3.quietEndSeconds).toBeUndefined();
  });

  it('is a format a video is made in, never one a storyboard is written in', () => {
    expect(FORMAT_IDS).not.toContain('lesson');
    expect(isFormatId('lesson')).toBe(false);
    expect(VIDEO_FORMAT_IDS).toEqual(['short59', 'short3', 'lesson']);
    expect(isVideoFormatId('lesson')).toBe(true);
    expect(isVideoFormatId('short3')).toBe(true);
    expect(isVideoFormatId('wide')).toBe(false);
  });

  it('measures a length in whole frames, each exactly 1,600 samples', () => {
    expect(SAMPLES_PER_FRAME).toBe(SAMPLE_RATE / FPS);
    for (const frames of [1, 1800, 9581, 16_237, 27_000]) {
      const length = lengthOf(frames);
      expect(length.samples).toBe(frames * 1600);
      expect(Number.isInteger(length.samples)).toBe(true);
      expect(length.seconds).toBe(frames / 30);
    }
    // The length of a fitted video is the first whole frame at or after a tail past its last word, inside the cap.
    expect(videoLength(LESSON, 500)).toEqual(lengthOf(15_045));
    expect(videoLength(LESSON, 10_000).frames).toBe(27_000);
  });

  it('reads its shape from the props of a lesson', () => {
    expect(shapeOf({format: 'lesson', width: 1920, height: 1080, durationInFrames: 9581})).toEqual({format: 'lesson', width: 1920, height: 1080, fps: 30, durationInFrames: 9581});
  });
});
