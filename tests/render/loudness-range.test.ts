/**
 * Every loudness target the config accepts must produce a file the verification
 * gate passes. Otherwise a setting that loads without complaint would only fail at
 * the last stage, after the voice-over has been paid for and the video rendered.
 * Uses ffmpeg with generated inputs; no browser, no network, no credits.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {mixTrack} from '../../src/audio/mix';
import {writeWav} from '../../src/audio/pcm';
import {synthPad} from '../../src/audio/synth';
import {SAMPLE_RATE, TOTAL_FRAMES, TOTAL_SAMPLES} from '../../src/core/constants';
import {TARGET_LUFS_RANGE} from '../../src/pipeline/config';
import {muxShort} from '../../src/render/mux';
import {verifyShort} from '../../src/render/verify';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

describe.skipIf(!hasFfmpeg)('the loudness targets the config accepts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-loudness-'));
  const voice = path.join(dir, 'voice.wav');
  const music = path.join(dir, 'pad.wav');
  const video = path.join(dir, 'silent.mp4');

  beforeAll(() => {
    // Speech-like stand-in: a tone that swells and fades four times a second.
    const speech = new Float32Array(TOTAL_SAMPLES);
    for (let i = 0; i < 55 * SAMPLE_RATE; i++) {
      const t = i / SAMPLE_RATE;
      speech[i] = 0.35 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t)) * Math.sin(2 * Math.PI * 180 * t);
    }
    writeWav(voice, [speech]);
    const [left, right] = synthPad();
    writeWav(music, [left, right]);
    // Only the audio is judged here, so the picture can be small.
    const made = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x0b1222:s=108x192:r=30', '-frames:v', String(TOTAL_FRAMES), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', video]);
    if (made.status !== 0) throw new Error(made.stderr.toString());
  }, 120_000);

  afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

  it.each([TARGET_LUFS_RANGE.min, TARGET_LUFS_RANGE.max])('a target of %d LUFS passes the loudness check of the gate', async (target) => {
    const mix = path.join(dir, `mix${target}.wav`);
    const final = path.join(dir, `final${target}.mp4`);
    const mixed = await mixTrack({voice, music, musicGainDb: -16, targetLufs: target, output: mix});
    expect(Math.abs(mixed.integratedLufs - target)).toBeLessThan(0.3);

    await muxShort(video, mix, final);
    const report = await verifyShort(final, {deep: true});
    const loudness = report.checks.find((check) => check.name === 'loudness');
    expect(loudness).toMatchObject({ok: true});
    expect(report.checks.find((check) => check.name === 'true peak')).toMatchObject({ok: true});
    // The finished file still sits where it was aimed, so neither end is a coin toss at the gate.
    expect(Math.abs((report.integratedLufs ?? NaN) - target)).toBeLessThan(0.5);
  }, 180_000);
});
