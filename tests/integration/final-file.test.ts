/**
 * End-to-end check of the part that makes a video "exactly 59 seconds":
 * assemble a voice track, mix it, mux it onto a 1770-frame video, verify the file.
 * Uses ffmpeg with generated inputs; no browser, no network, no credits.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {assembleVoice} from '../../src/audio/assemble';
import {mixTrack} from '../../src/audio/mix';
import {writeWav} from '../../src/audio/pcm';
import {synthPad} from '../../src/audio/synth';
import {SAMPLE_RATE, TOTAL_FRAMES, TOTAL_SAMPLES} from '../../src/core/constants';
import {planTimeline} from '../../src/core/timing';
import {muxShort} from '../../src/render/mux';
import {verifyShort} from '../../src/render/verify';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

/** A solid-colour silent video with the exact shape Remotion produces. */
function makeVideo(file: string, frames: number, size = '1080x1920'): void {
  const result = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=0x0b1222:s=${size}:r=30`,
    '-frames:v', String(frames),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    file,
  ]);
  if (result.status !== 0) throw new Error(result.stderr.toString());
}

describe.skipIf(!hasFfmpeg)('the finished file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-final-'));
  const voice = path.join(dir, 'voice.wav');
  const music = path.join(dir, 'pad.wav');
  const mix = path.join(dir, 'mix.wav');
  const video = path.join(dir, 'silent.mp4');
  const final = path.join(dir, 'final.mp4');

  beforeAll(() => {
    // Speech-like stand-in: four bursts of a modulated tone, laid out by the real timeline planner.
    const take = new Float32Array(52 * SAMPLE_RATE);
    for (let i = 0; i < take.length; i++) {
      const t = i / SAMPLE_RATE;
      const syllable = 0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t);
      take[i] = 0.35 * syllable * Math.sin(2 * Math.PI * 180 * t);
    }
    const segments = [0, 13, 26, 39].map((start) => ({speechStart: start + 0.05, speechEnd: start + 12.9}));
    writeWav(voice, [assembleVoice(take, planTimeline(segments, 52))]);
    const [left, right] = synthPad();
    writeWav(music, [left, right]);
    makeVideo(video, TOTAL_FRAMES);
  }, 120_000);

  afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

  it('mixes to exactly 2,832,000 samples at broadcast loudness', async () => {
    const report = await mixTrack({voice, music, musicGainDb: -16, targetLufs: -14, output: mix});
    expect(report.samples).toBe(TOTAL_SAMPLES);
    expect(report.integratedLufs).toBeGreaterThan(-15.5);
    expect(report.integratedLufs).toBeLessThan(-12.5);
    expect(report.truePeakDb).toBeLessThanOrEqual(-0.9);
  }, 120_000);

  it('muxes to a file that is exactly 59.000 s in every stream', async () => {
    await muxShort(video, mix, final);
    const report = await verifyShort(final, {deep: true});
    const failed = report.checks.filter((check) => !check.ok);
    expect(failed).toEqual([]);
    expect(report.durationSeconds).toBe(59);
    expect(report.frames).toBe(TOTAL_FRAMES);
  }, 180_000);

  it('rejects a video that is one frame short', async () => {
    const short = path.join(dir, 'short.mp4');
    const out = path.join(dir, 'short-final.mp4');
    makeVideo(short, TOTAL_FRAMES - 1);
    await muxShort(short, mix, out);
    const report = await verifyShort(out);
    expect(report.ok).toBe(false);
    expect(report.checks.find((check) => check.name === 'video frames')?.ok).toBe(false);
  }, 180_000);

  it('rejects the wrong resolution', async () => {
    const landscape = path.join(dir, 'landscape.mp4');
    const out = path.join(dir, 'landscape-final.mp4');
    makeVideo(landscape, TOTAL_FRAMES, '1920x1080');
    await muxShort(landscape, mix, out);
    const report = await verifyShort(out);
    expect(report.checks.find((check) => check.name === 'resolution')?.ok).toBe(false);
  }, 180_000);

  it('rejects a file whose audio stops early', async () => {
    const quiet = path.join(dir, 'quiet.wav');
    const out = path.join(dir, 'quiet-final.mp4');
    const samples = new Float32Array(TOTAL_SAMPLES);
    for (let i = 0; i < 20 * SAMPLE_RATE; i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 200 * i) / SAMPLE_RATE);
    writeWav(quiet, [samples, samples]);
    await muxShort(video, quiet, out);
    const report = await verifyShort(out, {deep: true});
    expect(report.checks.find((check) => check.name === 'audio reaches the end')?.ok).toBe(false);
  }, 180_000);
});
