/**
 * Laying stretches of a take into a longer track (`placeVoice` in src/audio/assemble.ts), as a lesson lays each of its
 * chapters into one voice: to the sample, cut where the track ends, and never with a click where two stretches that
 * were apart in the take are joined.
 */
import {describe, expect, it} from 'vitest';
import {assembleVoice, placeVoice} from '../../src/audio/assemble';
import {SAMPLE_RATE} from '../../src/core/constants';

/** A take that is loud everywhere: a splice in it would jump unless it is faded. */
const loud = (seconds: number): Float32Array => new Float32Array(Math.round(seconds * SAMPLE_RATE)).fill(0.5);

describe('placeVoice', () => {
  it('copies each stretch to its place in the track, to the sample', () => {
    const take = new Float32Array(SAMPLE_RATE * 4).map((_, i) => (i % 97) / 200);
    const out = new Float32Array(SAMPLE_RATE * 10);
    // One stretch at a whole frame of a later chapter: frame 150 is sample 240,000.
    placeVoice(out, take, {placements: [{sourceStart: 1, sourceEnd: 2, timelineStart: 150 / 30}]});
    expect(out[240_000 + 1000]).toBe(take[SAMPLE_RATE + 1000]);
    expect(out[240_000 + 30_000]).toBe(take[SAMPLE_RATE + 30_000]);
    // Nothing outside the stretch.
    expect(out.subarray(0, 240_000).every((sample) => sample === 0)).toBe(true);
    expect(out.subarray(240_000 + SAMPLE_RATE).every((sample) => sample === 0)).toBe(true);
  });

  it('is what assembleVoice lays out for a Short, sample for sample', () => {
    const take = new Float32Array(SAMPLE_RATE * 6).map((_, i) => Math.sin(i / 50) * 0.3);
    const plan = {tempo: 1, extraGap: 0.2, voiceEnd: 5, placements: [{sourceStart: 0.1, sourceEnd: 2, timelineStart: 0.3}, {sourceStart: 2, sourceEnd: 5, timelineStart: 2.4}]};
    const out = new Float32Array(SAMPLE_RATE * 6);
    placeVoice(out, take, plan);
    expect(out).toEqual(assembleVoice(take, plan, SAMPLE_RATE * 6));
  });

  it('fades both sides of a splice, so that it never clicks, and leaves a stretch that goes on in the take whole', () => {
    const take = loud(6);
    const out = new Float32Array(SAMPLE_RATE * 6);
    // Two stretches that follow each other in the take and on the track, then one from further on: a scene left out.
    placeVoice(out, take, {placements: [{sourceStart: 0, sourceEnd: 1, timelineStart: 1}, {sourceStart: 1, sourceEnd: 2, timelineStart: 2}, {sourceStart: 4, sourceEnd: 5, timelineStart: 3}]});
    let jump = 0;
    for (let i = 1; i < out.length; i++) jump = Math.max(jump, Math.abs(out[i]! - out[i - 1]!));
    // The steepest step is that of a 5 ms fade of the take's level: no click anywhere.
    expect(jump).toBeLessThanOrEqual(0.5 / (0.005 * SAMPLE_RATE) + 1e-6);
    // Where the take goes on, nothing is faded: the join at 2 s is the take's own sound.
    expect(out[2 * SAMPLE_RATE - 1]).toBe(0.5);
    expect(out[2 * SAMPLE_RATE]).toBe(0.5);
    // Where a scene was left out, both sides are faded to silence at the splice.
    expect(out[3 * SAMPLE_RATE - 1]).toBe(0);
    expect(out[3 * SAMPLE_RATE]).toBe(0);
  });

  it('cuts a stretch off where the track ends, faded there as at any cut', () => {
    const take = loud(3);
    const out = new Float32Array(SAMPLE_RATE);
    placeVoice(out, take, {placements: [{sourceStart: 0, sourceEnd: 3, timelineStart: 0.5}]});
    expect(out.length).toBe(SAMPLE_RATE);
    expect(out[SAMPLE_RATE - 0.005 * SAMPLE_RATE - 1]).toBe(0.5);
    expect(out[SAMPLE_RATE - 1]).toBe(0);
  });
});
