import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, expect, it, onTestFinished} from 'vitest';
import {assembleVoice} from '../../src/audio/assemble';
import {lastAudibleSample, readWavMono, rmsDb, writeWav} from '../../src/audio/pcm';
import {seedFromText, synthPad} from '../../src/audio/synth';
import {SAMPLE_RATE, TOTAL_SAMPLES, VOICE_LEAD_IN_S} from '../../src/core/constants';
import {planTimeline} from '../../src/core/timing';

const tone = (seconds: number, level = 0.5): Float32Array => {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  for (let i = 0; i < samples.length; i++) samples[i] = level * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE);
  return samples;
};

describe('assembleVoice', () => {
  it('always returns exactly 59 seconds of samples', () => {
    const plan = planTimeline([{speechStart: 0.1, speechEnd: 9.9}], 10);
    expect(assembleVoice(tone(10), plan)).toHaveLength(TOTAL_SAMPLES);
  });

  it('puts each scene where the plan says, with silence in between', () => {
    const segments = [
      {speechStart: 0, speechEnd: 10},
      {speechStart: 10.2, speechEnd: 20},
    ];
    const plan = planTimeline(segments, 20);
    const out = assembleVoice(tone(20), plan);
    const second = plan.placements[1]!;
    const firstEnd = plan.placements[0]!.timelineStart + (plan.placements[0]!.sourceEnd - plan.placements[0]!.sourceStart);

    // Lead-in is silent, the first scene is audible right after it.
    expect(rmsDb(out, 0, Math.round((VOICE_LEAD_IN_S - 0.01) * SAMPLE_RATE))).toBe(-Infinity);
    expect(rmsDb(out, Math.round((VOICE_LEAD_IN_S + 0.1) * SAMPLE_RATE), Math.round((VOICE_LEAD_IN_S + 1) * SAMPLE_RATE))).toBeGreaterThan(-12);
    // The inserted pause between the scenes is digital silence.
    expect(second.timelineStart - firstEnd).toBeCloseTo(plan.extraGap, 5);
    expect(rmsDb(out, Math.round((firstEnd + 0.01) * SAMPLE_RATE), Math.round((second.timelineStart - 0.01) * SAMPLE_RATE))).toBe(-Infinity);
    // Nothing after the narration ends.
    expect(lastAudibleSample(out) / SAMPLE_RATE).toBeLessThanOrEqual(plan.voiceEnd + 0.001);
  });

  it('fades every cut so a splice cannot click', () => {
    const plan = planTimeline([{speechStart: 0, speechEnd: 5}], 5);
    const out = assembleVoice(new Float32Array(5 * SAMPLE_RATE).fill(0.8), plan);
    const start = Math.round(plan.placements[0]!.timelineStart * SAMPLE_RATE);
    expect(out[start]).toBe(0);
    expect(out[start + 1000]).toBeCloseTo(0.8, 5);
  });
});

describe('assembleVoice: pieces that touch', () => {
  const level = new Float32Array(4 * SAMPLE_RATE).fill(0.8);
  const pieces = (gap: number) => ({
    tempo: 1,
    extraGap: gap,
    placements: [
      {sourceStart: 0, sourceEnd: 2, timelineStart: 0.3},
      {sourceStart: 2, sourceEnd: 4, timelineStart: 2.3 + gap},
    ],
    voiceEnd: 4.3 + gap,
  });

  it('plays two pieces that follow each other as one stretch of audio, with no dip at the join', () => {
    const out = assembleVoice(level, pieces(0));
    const join = Math.round(2.3 * SAMPLE_RATE);
    for (let i = join - 300; i < join + 300; i++) expect(out[i]).toBeCloseTo(0.8, 5);
  });

  it('still fades both sides of a real gap', () => {
    const out = assembleVoice(level, pieces(0.5));
    const join = Math.round(2.3 * SAMPLE_RATE);
    expect(out[join - 1]).toBe(0);
    expect(out[join - 1000]).toBeCloseTo(0.8, 5);
    expect(out[Math.round(2.8 * SAMPLE_RATE)]).toBe(0);
  });
});

describe('writeWav', () => {
  it('writes a 16-bit PCM file of the expected size', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-wav-'));
    onTestFinished(() => fs.rmSync(dir, {recursive: true, force: true}));
    const file = path.join(dir, 'a.wav');
    writeWav(file, [tone(0.5), tone(0.5)]);
    const bytes = fs.readFileSync(file);
    expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
    expect(bytes.readUInt16LE(22)).toBe(2);
    expect(bytes.readUInt32LE(24)).toBe(SAMPLE_RATE);
    expect(bytes.length).toBe(44 + 0.5 * SAMPLE_RATE * 2 * 2);
  });
});

describe('readWavMono', () => {
  it('reads back what writeWav wrote, its channels mixed down to one, and nothing else', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-wav-'));
    onTestFinished(() => fs.rmSync(dir, {recursive: true, force: true}));
    const file = (name: string): string => path.join(dir, name);
    writeWav(file('mono.wav'), [tone(0.5, 0.5)]);
    const mono = readWavMono(file('mono.wav'))!;
    expect(mono).toHaveLength(0.5 * SAMPLE_RATE);
    expect(mono[1234]).toBeCloseTo(tone(0.5, 0.5)[1234]!, 4);
    writeWav(file('stereo.wav'), [tone(0.5, 0.5), new Float32Array(0.5 * SAMPLE_RATE)]);
    expect(readWavMono(file('stereo.wav'))![1234]).toBeCloseTo(tone(0.5, 0.25)[1234]!, 4);
    // Not a WAV, or one at another rate than the pipeline's.
    fs.writeFileSync(file('voice'), 'voice');
    expect(readWavMono(file('voice'))).toBeNull();
    writeWav(file('44k.wav'), [tone(0.5)], 44_100);
    expect(readWavMono(file('44k.wav'))).toBeNull();
  });
});

describe('synthPad', () => {
  it('is deterministic, quiet and exactly as long as asked', () => {
    const [left, right] = synthPad(SAMPLE_RATE * 4, 7);
    const [again] = synthPad(SAMPLE_RATE * 4, 7);
    expect(left).toHaveLength(SAMPLE_RATE * 4);
    expect(right).toHaveLength(SAMPLE_RATE * 4);
    expect(Array.from(left.subarray(1000, 1100))).toEqual(Array.from(again.subarray(1000, 1100)));
    let peak = 0;
    for (const sample of left) peak = Math.max(peak, Math.abs(sample));
    expect(peak).toBeLessThanOrEqual(0.2501);
    expect(peak).toBeGreaterThan(0.05);
  });

  it('gives different topics different beds', () => {
    const a = seedFromText('load-balancing');
    const b = seedFromText('mcp-tool-call-flow');
    expect(a).not.toBe(b);
    expect(seedFromText('load-balancing')).toBe(a);
    const [first] = synthPad(SAMPLE_RATE * 2, a);
    const [second] = synthPad(SAMPLE_RATE * 2, b);
    let difference = 0;
    for (let i = 0; i < first.length; i++) difference += Math.abs(first[i]! - second[i]!);
    expect(difference / first.length).toBeGreaterThan(0.005);
  });
});
