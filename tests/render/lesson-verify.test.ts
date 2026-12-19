/**
 * The gate held to a lesson (src/render/verify.ts with the lesson format): the real mix, mux and checks, with a
 * generated picture and voice; no browser, no network, no credits. A lesson is 1920x1080, widescreen, 30 fps, exactly the
 * frames its plan gave it, at a Short's loudness and true peak, with sound until its end screen's last seconds; and a
 * file of a Short's length, vertical, a frame short, or quiet long before its end is not one.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {mixTrack} from '../../src/audio/mix';
import {writeWav} from '../../src/audio/pcm';
import {synthPad} from '../../src/audio/synth';
import {SAMPLE_RATE} from '../../src/core/constants';
import {FORMATS, lengthOf, type VideoLength} from '../../src/core/format';
import {muxShort} from '../../src/render/mux';
import {plannedFramesBeside, verifyShort, type VerifyReport} from '../../src/render/verify';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-lesson-verify-'));
afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

/** A solid-colour silent video of `frames` frames, in the shape Remotion renders. */
function makeVideo(file: string, frames: number, size = '1920x1080'): void {
  const result = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=0xf6f8fa:s=${size}:r=30`,
    '-frames:v', String(frames),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    file,
  ]);
  if (result.status !== 0) throw new Error(result.stderr.toString());
}

/** Speech-like sound from `from` to `to` seconds: a modulated tone. */
const voiced = (track: Float32Array, from: number, to: number): void => {
  for (let i = Math.max(0, Math.round(from * SAMPLE_RATE)); i < Math.min(track.length, Math.round(to * SAMPLE_RATE)); i++) {
    const t = i / SAMPLE_RATE;
    track[i] = 0.35 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t)) * Math.sin(2 * Math.PI * 180 * t);
  }
};

const failed = (report: VerifyReport): string[] => report.checks.filter((check) => !check.ok).map((check) => check.name);

describe.skipIf(!hasFfmpeg)('the gate of a lesson', () => {
  // Two chapters of voice with a silent card of two seconds between them, under a bed: 70 s, 2,100 frames.
  const length: VideoLength = lengthOf(2100);
  const picture = path.join(dir, 'picture.mp4');
  const mix = path.join(dir, 'mix.wav');
  const final = path.join(dir, 'lesson.mp4');

  beforeAll(async () => {
    makeVideo(picture, length.frames);
    const voice = new Float32Array(length.samples);
    voiced(voice, 0.3, 33);
    voiced(voice, 36.3, 68.4);
    const voiceFile = path.join(dir, 'voice.wav');
    writeWav(voiceFile, [voice]);
    const bed = path.join(dir, 'pad.wav');
    writeWav(bed, synthPad(length.samples, 11));
    const report = await mixTrack({voice: voiceFile, music: bed, musicGainDb: -16, targetLufs: -14, output: mix, totalSamples: length.samples});
    expect(report.samples).toBe(length.samples);
    await muxShort(picture, mix, final, length);
  }, 180_000);

  it('passes a lesson of exactly its planned frames, 1920x1080, at broadcast loudness, with sound to its end', async () => {
    const report = await verifyShort(final, {deep: true, format: 'lesson', frames: length.frames});
    expect(failed(report)).toEqual([]);
    expect(report.frames).toBe(2100);
    const expected = Object.fromEntries(report.checks.map((check) => [check.name, check.expected]));
    expect(expected).toMatchObject({
      'container duration': '70.000 s',
      'video frames': '2100',
      resolution: '1920x1080',
      'frame rate': '30/1',
      'length limit': 'at most 900.000 s',
      'least length': 'at least 60.000 s',
      'decoded frames': '2100',
      loudness: '-17 to -12 LUFS',
      'true peak': 'at most -0.5 dBFS',
      // Sound until its end screen (its last 20 s) and a second more, not only a share of it as a Short's.
      'audio reaches the end': 'sound until at least 49 s',
    });
    expect(report.integratedLufs).toBeGreaterThan(-15.5);
    expect(report.integratedLufs).toBeLessThan(-12.5);
  }, 180_000);

  it('is no Short: the gate of either Short refuses it', async () => {
    // Widescreen and longer than a 3-minute Short may be: the gate of one refuses both.
    expect(failed(await verifyShort(final, {format: 'short3', frames: length.frames}))).toEqual(['least length', 'resolution']);
    expect((await verifyShort(final)).ok).toBe(false);
  }, 60_000);

  it('refuses a lesson a frame short of its plan, or vertical as it was once drawn', async () => {
    const short = path.join(dir, 'short.mp4');
    const silent = path.join(dir, 'short-silent.mp4');
    makeVideo(silent, length.frames - 1);
    await muxShort(silent, mix, short, length);
    expect(failed(await verifyShort(short, {format: 'lesson', frames: length.frames}))).toEqual(['video frames', 'video duration']);

    const tall = path.join(dir, 'tall.mp4');
    const tallSilent = path.join(dir, 'tall-silent.mp4');
    makeVideo(tallSilent, length.frames, '1080x1920');
    await muxShort(tallSilent, mix, tall, length);
    const report = await verifyShort(tall, {format: 'lesson', frames: length.frames});
    expect(failed(report)).toEqual(['resolution']);
    expect(report.checks.find((check) => check.name === 'resolution')).toMatchObject({expected: '1920x1080', actual: '1080x1920'});
  }, 180_000);

  it('refuses a lesson whose sound stops seconds before its end, which a Short\'s share of its length would let pass', async () => {
    // Sound for 45 of its 70 seconds: a Short's share of its length (68%, 48 s) would nearly let it pass; a lesson is
    // held to sound until its end screen's 20 s and a second more.
    const quiet = path.join(dir, 'quiet.wav');
    const samples = new Float32Array(length.samples);
    voiced(samples, 0, 45);
    writeWav(quiet, [samples, samples]);
    const early = path.join(dir, 'early.mp4');
    await muxShort(picture, quiet, early, length);
    const report = await verifyShort(early, {deep: true, format: 'lesson', frames: length.frames});
    expect(report.checks.find((check) => check.name === 'audio reaches the end')).toMatchObject({ok: false, expected: 'sound until at least 49 s', actual: '45.0 s'});
    expect(FORMATS.short3.quietEndSeconds).toBeUndefined();
  }, 180_000);

  it('reads the frames planned for a lesson from the report beside it', () => {
    const folder = path.join(dir, 'beside');
    fs.mkdirSync(folder);
    const file = path.join(folder, 'lesson.mp4');
    fs.writeFileSync(path.join(folder, 'report.json'), JSON.stringify({format: 'lesson', frames: 2100}));
    expect(plannedFramesBeside(file, 'lesson')).toBe(2100);
    expect(plannedFramesBeside(file, 'short3')).toBeNull();
  });
});
