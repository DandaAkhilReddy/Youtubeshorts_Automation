import {describe, expect, it} from 'vitest';
import {rmsDb} from '../../src/audio/pcm';
import {SPLICE_QUIET_DB, SPLICE_REACH_S, findCuts, peakAround, quietRuns, silentStretches, spliceSilentPoint, voicePauses} from '../../src/audio/quiet';
import {SAMPLE_RATE} from '../../src/core/constants';

const at = (seconds: number): number => Math.round(seconds * SAMPLE_RATE);

/**
 * A take with a tone wherever somebody "speaks" and a noise floor everywhere
 * else. `floor` is the peak of the noise; 0 gives digital silence.
 */
function take(seconds: number, speech: Array<[from: number, to: number]>, floor = 0): Float32Array {
  const samples = new Float32Array(at(seconds));
  let state = 1;
  for (let i = 0; i < samples.length; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    samples[i] = floor * (state / 0x80000000 - 1);
  }
  for (const [from, to] of speech) {
    for (let i = at(from); i < at(to); i++) samples[i]! += 0.4 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
  }
  return samples;
}

describe('quietRuns', () => {
  it('finds the pause between two stretches of speech', () => {
    const runs = quietRuns(take(3, [[0, 1], [1.6, 3]]), 0.8, 1.8);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.start).toBeCloseTo(1, 1);
    expect(runs[0]!.end).toBeCloseTo(1.6, 1);
    expect(runs[0]!.start).toBeGreaterThanOrEqual(1);
    expect(runs[0]!.end).toBeLessThanOrEqual(1.6);
    expect(runs[0]!.peakDb).toBe(-Infinity);
  });

  it('judges quiet against the noise floor of the gap, not against digital silence', () => {
    // About -45 dB of room tone under the pause.
    const samples = take(3, [[0, 1], [1.6, 3]], 0.01);
    const runs = quietRuns(samples, 0.8, 1.8);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.start).toBeGreaterThanOrEqual(1);
    expect(runs[0]!.end).toBeLessThanOrEqual(1.6);
    expect(runs[0]!.peakDb).toBeGreaterThan(-50);
    expect(runs[0]!.peakDb).toBeLessThan(-40);
  });

  it('returns every quiet stretch, earliest first', () => {
    const runs = quietRuns(take(4, [[0.5, 1], [1.5, 2], [2.5, 4]]), 0, 4);
    expect(runs.map((run) => [Math.round(run.start * 10) / 10, Math.round(run.end * 10) / 10])).toEqual([
      [0, 0.5],
      [1, 1.5],
      [2, 2.5],
    ]);
  });

  it('has nothing to say about a range shorter than one window', () => {
    expect(quietRuns(take(1, []), 0.5, 0.51)).toEqual([]);
    expect(quietRuns(take(1, []), 0.9, 0.2)).toEqual([]);
  });
});

describe('silentStretches', () => {
  it('is every point with nothing audible within 20 ms either side, to the sample, as peakAround hears it', () => {
    const samples = take(3, [[0, 1], [1.6, 3]]);
    // From 20 ms and a sample after the last audible sample of the first tone to 20 ms before the first of the second.
    const audible = (i: number): boolean => Math.abs(samples[i]!) > 10 ** (SPLICE_QUIET_DB / 20);
    let lastHeard = at(1);
    while (!audible(lastHeard)) lastHeard--;
    let firstHeard = at(1);
    while (!audible(firstHeard)) firstHeard++;
    expect(silentStretches(samples, 0.5, 2.5)).toEqual([{start: (lastHeard + 961) / SAMPLE_RATE, end: (firstHeard - 960) / SAMPLE_RATE}]);
    const [stretch] = silentStretches(samples, 0.5, 2.5);
    for (const point of [stretch!.start, (stretch!.start + stretch!.end) / 2, stretch!.end]) expect(peakAround(samples, point)).toBeLessThanOrEqual(SPLICE_QUIET_DB);
    for (const point of [stretch!.start - 1 / SAMPLE_RATE, stretch!.end + 1 / SAMPLE_RATE]) expect(peakAround(samples, point)).toBeGreaterThan(SPLICE_QUIET_DB);
    // Clipped to the range asked for.
    expect(silentStretches(samples, 1.2, 1.3)).toEqual([{start: 1.2, end: 1.3}]);
  });

  it('finds none in a range that is all sound, where quietRuns calls the quietest of it quiet', () => {
    const samples = take(2, [[0, 2]]);
    expect(silentStretches(samples, 0.5, 1.5)).toEqual([]);
    expect(quietRuns(samples, 0.5, 1.5).length).toBeGreaterThan(0);
  });

  it('finds none in a pause too short to cut in, and none under room tone over -50 dBFS', () => {
    expect(silentStretches(take(2, [[0, 1], [1.039, 2]]), 0.5, 1.5)).toEqual([]);
    expect(silentStretches(take(2, [[0, 1], [1.041, 2]]), 0.5, 1.5)).toHaveLength(1);
    // About -45 dB of room tone: quiet for its range, not silent.
    expect(silentStretches(take(3, [[0, 1], [1.6, 3]], 0.01), 0.5, 2.5)).toEqual([]);
    expect(silentStretches(take(3, [[0, 1], [1.6, 3]], 0.001), 0.5, 2.5)).toHaveLength(1);
  });
});

describe('findCuts', () => {
  it('cuts in the middle of the real pause when the next word is audible before its aligned start', () => {
    // The alignment says scene two starts at 1.6 s, but the voice is already there at 1.45 s.
    const samples = take(3, [[0.2, 1], [1.45, 2.8]]);
    const segments = [
      {speechStart: 0.2, speechEnd: 1},
      {speechStart: 1.6, speechEnd: 2.8},
    ];
    const cuts = findCuts(samples, segments, 3);
    expect(cuts).toHaveLength(3);
    expect(cuts[1]).toBeCloseTo((1 + 1.45) / 2, 1);
    // The old rule, halfway between the two aligned times, would have been 1.3 s here and
    // inside the word whenever the model folds the pause into the full stop.
    expect(rmsDb(samples, at(cuts[1]! - 0.1), at(cuts[1]! + 0.1))).toBe(-Infinity);
  });

  it('starts just before the first word and stops just after the last one has died away', () => {
    const samples = take(5, [[0.9, 2], [2.5, 3.95]]);
    const segments = [
      {speechStart: 0.9, speechEnd: 2},
      // The last letter is aligned to end at 3.85 s; the voice carries on for another 100 ms.
      {speechStart: 2.5, speechEnd: 3.85},
    ];
    const [start, , end] = findCuts(samples, segments, 5) as [number, number, number];
    expect(start).toBeGreaterThan(0.8);
    expect(start).toBeLessThan(0.9);
    expect(end).toBeGreaterThan(3.95);
    expect(end).toBeLessThan(4.2);
  });

  it('keeps a word that is audible before its aligned start at the very beginning', () => {
    const samples = take(3, [[0.8, 2.5]]);
    const [start] = findCuts(samples, [{speechStart: 0.9, speechEnd: 2.5}], 3) as [number, number];
    expect(start).toBeLessThan(0.8);
    expect(start).toBeGreaterThan(0.7);
  });

  it('trims nothing from a take that never goes quiet at its ends', () => {
    // Room tone at about -25 dB all the way through: too loud to call silence.
    const samples = take(4, [[1, 3]], 0.1);
    const cuts = findCuts(samples, [{speechStart: 1, speechEnd: 3}], 4);
    expect(cuts[0]).toBeCloseTo(0.4, 5);
    expect(cuts[1]).toBe(4);
  });

  it('falls back to the middle of the gap when it is too short to listen to', () => {
    const samples = take(3, [[0, 3]]);
    const segments = [
      {speechStart: 0, speechEnd: 1.5},
      {speechStart: 1.51, speechEnd: 3},
    ];
    const cuts = findCuts(samples, segments, 3);
    expect(cuts[1]).toBeCloseTo(1.505, 5);
    expect(cuts[0]).toBe(0);
  });
});

describe('voicePauses', () => {
  /** Speech, a pause with a breath in it (noise about 45 dB under the speech), and speech that starts softly. */
  function breathAndSoftStart(): Float32Array {
    const samples = take(3, [[0, 1], [1.7, 3]]);
    let state = 7;
    for (let i = at(1.3); i < at(1.5); i++) {
      state = (state * 1664525 + 1013904223) >>> 0;
      samples[i] = 0.003 * (state / 0x80000000 - 1);
    }
    // A soft consonant 22 dB under the speech, before the word gets loud.
    for (let i = at(1.6); i < at(1.7); i++) samples[i] = 0.032 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
    return samples;
  }

  it('counts a breath as part of the pause, which ends as the next word is heard', () => {
    const pauses = voicePauses(breathAndSoftStart());
    const between = pauses.filter((pause) => pause.end > 1 && pause.start < 1.7);
    expect(between).toHaveLength(1);
    expect(between[0]!.start).toBeCloseTo(1, 1);
    // Within a 20 ms window of the soft start at 1.6 s.
    expect(between[0]!.end).toBeGreaterThan(1.585);
    expect(between[0]!.end).toBeLessThan(1.615);
    // Measured against silence alone, the breath would end the pause 0.3 s before the word.
    expect(quietRuns(breathAndSoftStart(), 0.8, 1.8)[0]!.end).toBeLessThan(1.32);
  });

  it('is the whole track when nobody speaks in it', () => {
    expect(voicePauses(take(2, []))).toEqual([{start: 0, end: 2, peakDb: -Infinity}]);
  });
});

describe('spliceSilentPoint', () => {
  it('moves a cut that falls on sound into the silence of the pause before it, at its middle', () => {
    // A word ends at 1.0 s, the pause is silent to 1.3 s, and the next word is heard from 1.3 s: a cut at 1.35 s,
    // where an alignment that lags the voice would put it, is on the next word.
    const samples = take(3, [[0, 1], [1.3, 3]]);
    expect(peakAround(samples, 1.35)).toBeGreaterThan(SPLICE_QUIET_DB);
    const point = spliceSilentPoint(samples, 0.8, 1.4)!;
    expect(point).not.toBeNull();
    expect(point).toBeCloseTo(1.15, 2);
    expect(peakAround(samples, point)).toBeLessThanOrEqual(SPLICE_QUIET_DB);
    // To the sample.
    expect(Math.abs(point * SAMPLE_RATE - Math.round(point * SAMPLE_RATE))).toBeLessThan(1e-6);
  });

  it('is null when nothing between the two times is silent: a pause the voice runs on through', () => {
    const samples = take(3, [[0, 3]]);
    expect(spliceSilentPoint(samples, 0.8, 1.4)).toBeNull();
    // A silence too short to be out of reach of both sounds is not one either.
    expect(spliceSilentPoint(take(3, [[0, 1], [1 + SPLICE_REACH_S, 3]]), 0.8, 1.4)).toBeNull();
  });

  it('never cuts into a word: it takes the pause before the next word, not a gap inside the word before it', () => {
    // The last word has a closure of 60 ms in it (from 0.6 s), longer than the pause the cut is in reach of; the pause
    // before the next word, from 1.0 to 1.2 s, is the last silence before it, and the cut goes there.
    const samples = take(3, [[0, 0.6], [0.66, 1], [1.2, 3]]);
    expect(silentStretches(samples, 0.4, 1.25)).toHaveLength(2);
    const point = spliceSilentPoint(samples, 0.4, 1.25)!;
    expect(point).toBeGreaterThan(1 + SPLICE_REACH_S);
    expect(point).toBeLessThan(1.2 - SPLICE_REACH_S);
  });

  it('never cuts into the first word after the pause: a closure inside it, before its aligned start, is not the pause', () => {
    // As in a real take ("ask" to "But radio"): the pause is silent from 1.0 to 1.32 s, "Bu" is spoken from 1.32 to
    // 1.48 s, the "t" closes for 54 ms, and the next sound starts at 1.534 s, where the alignment, lagging the voice,
    // puts the start of "But" at 1.55 s. The closure is the latest silent stretch in the range, the pause the longest.
    const samples = take(3, [[0, 1], [1.32, 1.48], [1.534, 3]]);
    expect(silentStretches(samples, 0.8, 1.55)).toHaveLength(2);
    const point = spliceSilentPoint(samples, 0.8, 1.55)!;
    expect(point).toBeGreaterThan(1 + SPLICE_REACH_S);
    expect(point).toBeLessThan(1.32 - SPLICE_REACH_S);
    expect(point).toBeCloseTo(1.16, 2);
  });

  it('takes the later of two silent stretches of the same length', () => {
    const samples = take(3, [[0, 1], [1.2, 1.5], [1.7, 3]]);
    const stretches = silentStretches(samples, 0.8, 1.8);
    expect(stretches).toHaveLength(2);
    expect(spliceSilentPoint(samples, 0.8, 1.8)).toBeCloseTo(1.6, 2);
  });

  it('is the same point for the same samples and range, every time', () => {
    const samples = take(3, [[0, 1], [1.3, 3]], 0.001);
    const points = Array.from({length: 3}, () => spliceSilentPoint(samples, 0.8, 1.4));
    expect(new Set(points).size).toBe(1);
    expect(points[0]).not.toBeNull();
  });
});
