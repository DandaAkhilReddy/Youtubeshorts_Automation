import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DURATION_SECONDS, MAX_SCENE_GAP_S, MAX_TEMPO, MAX_VOICE_S, MIN_TAIL_S, VOICE_LEAD_IN_S} from '../../src/core/constants';
import {LANGUAGES} from '../../src/core/languages';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {NarrationTooLongError, estimateSpeechSeconds, estimateTiming, planTimeline, takeToTimeline, type TakeSegment} from '../../src/core/timing';

const sample = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

/** `count` scenes of `speech` seconds each, separated by `pause` seconds, starting at `lead`. */
const take = (count: number, speech: number, pause = 0.1, lead = 0.05): TakeSegment[] =>
  Array.from({length: count}, (_, i) => {
    const speechStart = lead + i * (speech + pause);
    return {speechStart, speechEnd: speechStart + speech};
  });

describe('planTimeline', () => {
  it('leaves a short take at natural speed and spreads the spare time between scenes', () => {
    const segments = take(4, 12);
    const plan = planTimeline(segments, 50);
    expect(plan.tempo).toBe(1);
    expect(plan.extraGap).toBeGreaterThan(0);
    expect(plan.extraGap).toBeLessThanOrEqual(MAX_SCENE_GAP_S);
    expect(plan.placements[0]!.timelineStart).toBeCloseTo(VOICE_LEAD_IN_S);
    expect(plan.voiceEnd).toBeLessThanOrEqual(DURATION_SECONDS - MIN_TAIL_S + 1e-9);
  });

  it('never lets scenes overlap on the timeline', () => {
    const plan = planTimeline(take(6, 8.5), 60);
    for (let i = 1; i < plan.placements.length; i++) {
      const previous = plan.placements[i - 1]!;
      const end = previous.timelineStart + (previous.sourceEnd - previous.sourceStart);
      expect(plan.placements[i]!.timelineStart).toBeGreaterThanOrEqual(end - 1e-9);
    }
  });

  it('speeds up a take that runs slightly long and still ends in time', () => {
    const segments = take(4, 14.8, 0.1);
    const raw = segments[3]!.speechEnd - segments[0]!.speechStart;
    expect(raw).toBeGreaterThan(MAX_VOICE_S);
    const plan = planTimeline(segments, raw + 0.5);
    expect(plan.tempo).toBeGreaterThan(1);
    expect(plan.tempo).toBeLessThanOrEqual(MAX_TEMPO);
    expect(plan.extraGap).toBe(0);
    expect(plan.voiceEnd).toBeLessThanOrEqual(DURATION_SECONDS - MIN_TAIL_S + 1e-6);
  });

  it('refuses a take that cannot fit even when sped up', () => {
    expect(() => planTimeline(take(4, 17), 70)).toThrow(NarrationTooLongError);
  });

  it('cuts where it is told to', () => {
    const segments = [
      {speechStart: 0.5, speechEnd: 10},
      {speechStart: 10.6, speechEnd: 20},
    ];
    const plan = planTimeline(segments, 21, [0.2, 10.25, 20.4]);
    expect(plan.placements.map((p) => [p.sourceStart, p.sourceEnd])).toEqual([
      [0.2, 10.25],
      [10.25, 20.4],
    ]);
    expect(plan.voiceEnd).toBeCloseTo(VOICE_LEAD_IN_S + 20.2 + plan.extraGap);
    // A time in the take still maps to the same place relative to its piece.
    expect(takeToTimeline(plan, 0, 0.5)).toBeCloseTo(VOICE_LEAD_IN_S + 0.3);
  });

  it('keeps every cut inside the gap it belongs to, so no cut can remove part of a word', () => {
    const segments = [
      {speechStart: 0.5, speechEnd: 10},
      {speechStart: 10.6, speechEnd: 20},
    ];
    const plan = planTimeline(segments, 21, [0.9, 9, 25]);
    expect(plan.placements[0]!.sourceStart).toBe(0.5);
    expect(plan.placements[1]!.sourceStart).toBe(10);
    expect(plan.placements[1]!.sourceEnd).toBe(21);
    expect(() => planTimeline(segments, 21, [0.2, 10.3])).toThrow(/3 cuts for 2 scenes/);
  });

  it('counts everything between the first and the last cut against the 59 seconds', () => {
    const segments = [{speechStart: 0.5, speechEnd: 57.5}];
    expect(planTimeline(segments, 58).tempo).toBe(1);
    // The same speech with half a second kept on either side no longer fits untouched.
    const padded = planTimeline(segments, 58, [0, 58]);
    expect(padded.tempo).toBeCloseTo(58 / MAX_VOICE_S, 9);
    expect(padded.voiceEnd).toBeLessThanOrEqual(DURATION_SECONDS - MIN_TAIL_S + 1e-9);
  });

  it('maps take times onto the timeline monotonically within a scene', () => {
    const segments = take(3, 15);
    const plan = planTimeline(segments, 46);
    const a = takeToTimeline(plan, 1, segments[1]!.speechStart);
    const b = takeToTimeline(plan, 1, segments[1]!.speechStart + 5);
    expect(b - a).toBeCloseTo(5 / plan.tempo);
    expect(takeToTimeline(plan, 0, segments[0]!.speechStart)).toBeCloseTo(VOICE_LEAD_IN_S);
  });
});

describe('estimateTiming', () => {
  it.each(LANGUAGES)('lays out the sample storyboard inside 59 seconds for %s', (language) => {
    const timing = estimateTiming(sample, language);
    expect(timing.source).toBe('estimate');
    expect(timing.scenes).toHaveLength(sample.scenes.length);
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
    expect(previousEnd).toBeLessThanOrEqual(DURATION_SECONDS - MIN_TAIL_S + 1e-6);
  });

  it('squeezes an over-long script instead of throwing, so previews always render', () => {
    const long = structuredClone(sample);
    for (const scene of long.scenes) scene.narration.en = `${scene.narration.en} ${'and more words '.repeat(12)}`;
    const timing = estimateTiming(long, 'en');
    expect(timing.scenes[timing.scenes.length - 1]!.end).toBeLessThanOrEqual(DURATION_SECONDS);
  });
});

describe('the estimate of a narration with pause tags', () => {
  /** A 3-minute Short, laid out as it is spoken with no time shared out between scenes, its scene at `index` written anew. */
  const long = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
  const saying = (index: number, narration: string) => {
    const board = structuredClone(long);
    board.scenes[index]!.narration.en = narration;
    return board;
  };
  const SCENE = long.scenes[3]!.narration.en;

  it('adds the seconds of each pause tag to the length, and nothing for a tag that only says how to read', () => {
    const plain = estimateSpeechSeconds(long, 'en');
    expect(estimateSpeechSeconds(saying(3, `[curious] ${SCENE.replace('Ten thousand', '[thoughtful] Ten thousand')}`), 'en')).toBe(plain);
    expect(estimateSpeechSeconds(saying(3, SCENE.replace('Ten thousand', '[pause] Ten thousand')), 'en')).toBeCloseTo(plain + 0.5, 9);
    expect(estimateSpeechSeconds(saying(3, `${SCENE} [long pause]`), 'en')).toBeCloseTo(plain + 1.1, 9);
    // Before the first word of the narration, or after its last, a pause is cut off with the silence around the take.
    expect(estimateSpeechSeconds(saying(0, `[pause] ${long.scenes[0]!.narration.en}`), 'en')).toBe(plain);
    const last = long.scenes.length - 1;
    expect(estimateSpeechSeconds(saying(last, `${long.scenes[last]!.narration.en} [long pause]`), 'en')).toBe(plain);
  });

  it('fires a cue after a [pause] later by the pause, and leaves the words before it where they were', () => {
    const plain = estimateTiming(long, 'en').scenes[3]!;
    const paused = estimateTiming(saying(3, SCENE.replace('{flood}', '[pause] {flood}')), 'en').scenes[3]!;
    expect(paused.start).toBeCloseTo(plain.start, 9);
    expect(paused.cueTimes.viral).toBeCloseTo(plain.cueTimes.viral!, 9);
    expect(paused.cueTimes.flood! - plain.cueTimes.flood!).toBeCloseTo(0.5, 9);
    expect(paused.end - plain.end).toBeCloseTo(0.5, 9);
    // A [long pause] at the end of a scene is the gap after it: the scene ends with its last word, and the next starts later.
    const ended = estimateTiming(saying(3, `${SCENE} [long pause]`), 'en');
    expect(ended.scenes[3]!.end).toBeCloseTo(plain.end, 9);
    expect(ended.scenes[4]!.start - estimateTiming(long, 'en').scenes[4]!.start).toBeCloseTo(1.1, 9);
  });
});
