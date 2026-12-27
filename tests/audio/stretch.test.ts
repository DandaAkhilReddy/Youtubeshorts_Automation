/**
 * A take played at its voice's tempo (src/audio/stretch.ts): stretched in time by FFmpeg's rubberband filter with its
 * pitch kept, exactly its length divided by the tempo, the same bytes every time, and kept in .cache/tempo by the
 * take's audio, the tempo and the filter. Takes are generated sounds; nothing is recorded.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {writeWav} from '../../src/audio/pcm';
import {STRETCH_OPTIONS, STRETCH_TOLERANCE_SAMPLES, fitLength, rubberband, stretchFilter, stretchKey, stretchSamples, stretchTake, stretchedLength} from '../../src/audio/stretch';
import {SAMPLE_RATE} from '../../src/core/constants';

const hasRubberband = spawnSync('ffmpeg', ['-hide_banner', '-h', 'filter=rubberband']).stdout?.toString().includes('rubberband AVOptions') ?? false;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-stretch-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

/** Bursts of a 1 kHz tone, 20 ms each with a smooth envelope, every half second from 0.25 s: where each one is is known. */
function bursts(seconds: number): {samples: Float32Array; centres: number[]} {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  const length = Math.round(0.02 * SAMPLE_RATE);
  const centres: number[] = [];
  for (let at = 0.25; at + 0.02 < seconds - 0.25; at += 0.5) {
    const from = Math.round(at * SAMPLE_RATE);
    for (let i = 0; i < length; i++) samples[from + i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / SAMPLE_RATE) * Math.sin((Math.PI * i) / length) ** 2;
    centres.push(from + length / 2);
  }
  return {samples, centres};
}

/** Something like speech: a voiced tone that glides, with gaps and noisy consonants, from a fixed seed. */
function speechLike(seconds: number): Float32Array {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  let seed = 59;
  const noise = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0xffffffff - 0.5;
  };
  let phase = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / SAMPLE_RATE;
    const syllable = t % 0.25;
    const pitch = 140 + 30 * Math.sin(2 * Math.PI * 0.7 * t);
    phase += (2 * Math.PI * pitch) / SAMPLE_RATE;
    const voiced = syllable > 0.03 && syllable < 0.2 && t % 2 < 1.7 ? 0.3 * (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase)) : 0;
    const consonant = syllable < 0.03 && t % 2 < 1.7 ? 0.2 * noise() : 0;
    samples[i] = voiced + consonant;
  }
  return samples;
}

/** Where the energy of a stretch of samples is, as a sample index: the middle of a burst. */
function centroid(samples: Float32Array, from: number, to: number): number {
  let weight = 0;
  let sum = 0;
  for (let i = Math.max(0, from); i < Math.min(samples.length, to); i++) {
    const energy = samples[i]! * samples[i]!;
    weight += energy;
    sum += energy * i;
  }
  return sum / weight;
}

/** How many cycles of its fundamental a voiced sound has: its upward zero crossings, overtones smoothed away. */
function cycles(samples: Float32Array): number {
  const width = Math.round(SAMPLE_RATE / 600);
  let sum = 0;
  let previous = 0;
  let count = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i]! - (i >= width ? samples[i - width]! : 0);
    const smoothed = sum / width;
    if (i > 0 && previous < 0 && smoothed >= 0) count++;
    previous = smoothed;
  }
  return count;
}

const bytesOf = (samples: Float32Array): Buffer => Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);

describe('the filter a take is stretched with', () => {
  it('is rubberband at the tempo, with the pitch kept and every option for speech spelled out', () => {
    expect(stretchFilter(1.1)).toBe('rubberband=tempo=1.1:pitch=1:pitchq=quality:transients=crisp:detector=compound:phase=laminar:window=standard:smoothing=off');
    expect(STRETCH_OPTIONS).toContain('pitch=1');
    // One frame of video at 30 fps is how far the filter's own length may be from the length asked.
    expect(STRETCH_TOLERANCE_SAMPLES).toBe(1600);
  });

  it('gives a take its length divided by the tempo, to the sample', () => {
    expect(stretchedLength(7_645_440, 1.1)).toBe(6_950_400);
    expect(stretchedLength(48_000, 1.1)).toBe(43_636);
    expect(stretchedLength(48_000, 0.8)).toBe(60_000);
    expect(stretchedLength(48_000, 1)).toBe(48_000);
  });

  it('cuts a stretch to that length, or pads it with silence', () => {
    const samples = Float32Array.from([0.1, 0.2, 0.3]);
    expect(fitLength(samples, 3)).toBe(samples);
    expect(Array.from(fitLength(samples, 2))).toEqual([Math.fround(0.1), Math.fround(0.2)]);
    expect(Array.from(fitLength(samples, 5))).toEqual([Math.fround(0.1), Math.fround(0.2), Math.fround(0.3), 0, 0]);
  });

  it('keeps a take under the hash of its audio, the tempo and the filter', () => {
    expect(stretchKey('a'.repeat(64), 1.1)).toMatch(/^[0-9a-f]{24}$/);
    expect(stretchKey('a'.repeat(64), 1.1)).toBe(stretchKey('a'.repeat(64), 1.1));
    expect(stretchKey('a'.repeat(64), 1.1)).not.toBe(stretchKey('b'.repeat(64), 1.1));
    expect(stretchKey('a'.repeat(64), 1.1)).not.toBe(stretchKey('a'.repeat(64), 1.05));
  });
});

describe.skipIf(!hasRubberband)('a take played at a tempo', () => {
  it('is within a frame of its length divided by the tempo as the filter writes it, and exactly that once fitted', async () => {
    const samples = speechLike(10);
    for (const tempo of [1.1, 1.25, 0.8, 1.07]) {
      const raw = await rubberband(samples, tempo);
      expect(Math.abs(raw.length - samples.length / tempo), `tempo ${tempo}`).toBeLessThanOrEqual(STRETCH_TOLERANCE_SAMPLES);
      const fitted = await stretchSamples(samples, tempo);
      expect(fitted.length, `tempo ${tempo}`).toBe(stretchedLength(samples.length, tempo));
    }
  });

  it('keeps the end of a take that is a whole number of the filter\'s blocks, which the filter alone loses', async () => {
    // A sound right to the end, 1024 times 200 samples long: FFmpeg's filter never tells the library it has ended.
    const samples = new Float32Array(1024 * 200);
    for (let i = 0; i < samples.length; i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
    const alone = await rubberband(samples, 1.1);
    expect(samples.length / 1.1 - alone.length).toBeGreaterThan(STRETCH_TOLERANCE_SAMPLES);
    // With its silence after it, the whole is written: exactly its length divided by the tempo, sounding to the end.
    const stretched = await stretchSamples(samples, 1.1);
    expect(stretched.length).toBe(stretchedLength(samples.length, 1.1));
    let tail = 0;
    for (let i = stretched.length - 480; i < stretched.length; i++) tail = Math.max(tail, Math.abs(stretched[i]!));
    expect(tail).toBeGreaterThan(0.2);
    // And so is a take of any other length, odd or even.
    for (const length of [1024 * 200 - 1, 1024 * 199 + 512, 48_000 * 3]) {
      expect((await stretchSamples(samples.subarray(0, length), 1.1)).length, `${length} samples`).toBe(stretchedLength(length, 1.1));
    }
  });

  it('is the same bytes every time it is made', async () => {
    const samples = speechLike(6);
    const first = await stretchSamples(samples, 1.1);
    const second = await stretchSamples(samples, 1.1);
    expect(bytesOf(first).equals(bytesOf(second))).toBe(true);
    // And not the take itself: it is shorter, and so are its sounds.
    expect(first.length).toBeLessThan(samples.length);
  });

  it('moves every sound to its time divided by the tempo, within a tenth of a frame', async () => {
    const {samples, centres} = bursts(10);
    for (const tempo of [1.1, 1.25]) {
      const stretched = await stretchSamples(samples, tempo);
      const half = Math.round(0.2 * SAMPLE_RATE);
      const offsets = centres.map((centre) => {
        const expected = centre / tempo;
        return (centroid(stretched, Math.round(expected) - half, Math.round(expected) + half) - expected) / SAMPLE_RATE;
      });
      // Rubber Band's own latency is a few milliseconds, the same for every sound: a frame is 33 ms.
      expect(Math.max(...offsets.map(Math.abs)), `tempo ${tempo}`).toBeLessThan(0.0075);
      expect(Math.max(...offsets) - Math.min(...offsets), `tempo ${tempo}`).toBeLessThan(0.002);
    }
  });

  it('keeps the pitch: a voice played a tenth faster says a tenth fewer cycles in a tenth less time, and keeps its level', async () => {
    // A voiced sound whose pitch glides around 140 Hz, as a voice's does, with two overtones.
    const samples = new Float32Array(4 * SAMPLE_RATE);
    let phase = 0;
    for (let i = 0; i < samples.length; i++) {
      phase += (2 * Math.PI * (140 + 30 * Math.sin((2 * Math.PI * 0.7 * i) / SAMPLE_RATE))) / SAMPLE_RATE;
      samples[i] = 0.3 * (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase));
    }
    const stretched = await stretchSamples(samples, 1.1);
    // The cycles of the voice in all of it: at its pitch, a tenth less time holds a tenth fewer, where a take simply
    // played faster would keep every cycle and be a semitone and a half higher.
    const ratio = cycles(stretched) / cycles(samples);
    expect(Math.abs(ratio - 1 / 1.1)).toBeLessThan(0.01);
    let peak = 0;
    for (let i = 0; i < stretched.length; i++) peak = Math.max(peak, Math.abs(stretched[i]!));
    let original = 0;
    for (let i = 0; i < samples.length; i++) original = Math.max(original, Math.abs(samples[i]!));
    expect(peak / original).toBeGreaterThan(0.85);
    expect(peak / original).toBeLessThan(1.15);
    // The last of the sound is there to the end: nothing of the take is cut off.
    let tail = 0;
    for (let i = stretched.length - 2400; i < stretched.length; i++) tail = Math.max(tail, Math.abs(stretched[i]!));
    expect(tail).toBeGreaterThan(0.2);
  });

  it('is left as it is at a tempo of 1: the same array, nothing run', async () => {
    const samples = speechLike(1);
    expect(await stretchSamples(samples, 1)).toBe(samples);
    await expect(stretchSamples(samples, 0)).rejects.toThrow(/cannot be played at a tempo of 0/);
  });

  it('is kept in its cache folder and read from there the next time, as the same bytes', async () => {
    const cacheDir = path.join(tmp, 'cache');
    const audioFile = path.join(tmp, 'take.wav');
    const samples = speechLike(4);
    writeWav(audioFile, [samples]);
    const first = await stretchTake(audioFile, samples, 1.1, cacheDir);
    const kept = fs.readdirSync(cacheDir);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatch(/^[0-9a-f]{24}\.f32$/);
    expect(fs.statSync(path.join(cacheDir, kept[0]!)).size).toBe(stretchedLength(samples.length, 1.1) * 4);
    // Read back, not made again: a file left in its place is what is returned.
    const marked = new Float32Array(first.length).fill(0.25);
    fs.writeFileSync(path.join(cacheDir, kept[0]!), bytesOf(marked));
    expect(bytesOf(await stretchTake(audioFile, samples, 1.1, cacheDir)).equals(bytesOf(marked))).toBe(true);
    // One of another length is not this stretch, and is made again.
    fs.writeFileSync(path.join(cacheDir, kept[0]!), bytesOf(marked.subarray(1)));
    expect(bytesOf(await stretchTake(audioFile, samples, 1.1, cacheDir)).equals(bytesOf(first))).toBe(true);
    // Another tempo is another stretch, beside it; a tempo of 1 reads and writes nothing.
    await stretchTake(audioFile, samples, 1.05, cacheDir);
    expect(fs.readdirSync(cacheDir)).toHaveLength(2);
    expect(await stretchTake(audioFile, samples, 1, path.join(tmp, 'never'))).toBe(samples);
    expect(fs.existsSync(path.join(tmp, 'never'))).toBe(false);
  });
});
