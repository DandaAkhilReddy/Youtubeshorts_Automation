/**
 * The music bed is looped under the voice, so a file that cannot be looped has to
 * be refused before the mix starts. Uses ffmpeg with generated inputs.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {checkMusic, mixTrack} from '../../src/audio/mix';
import {writeWav} from '../../src/audio/pcm';
import {SAMPLE_RATE, TOTAL_SAMPLES} from '../../src/core/constants';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

const tone = (seconds: number, hz: number, level: number): Float32Array => {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  for (let i = 0; i < samples.length; i++) samples[i] = level * Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE);
  return samples;
};

describe.skipIf(!hasFfmpeg)('the music bed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-mixtest-'));
  const file = (name: string): string => path.join(dir, name);
  // The mix works in the temp directory; giving it one of its own shows what it leaves behind.
  const temp = file('tmp');
  const mixTemps = (): string[] => fs.readdirSync(temp).filter((name) => name.startsWith('yts-mix-'));
  const mixOf = (music: string) => mixTrack({voice: file('voice.wav'), music, musicGainDb: -16, targetLufs: -14, output: file('mix.wav')});

  beforeAll(() => {
    fs.mkdirSync(temp);
    vi.stubEnv('TMPDIR', temp);
    writeWav(file('voice.wav'), [tone(TOTAL_SAMPLES / SAMPLE_RATE, 180, 0.3)]);
    // A valid WAV header with nothing after it: the case ffmpeg would loop for ever.
    writeWav(file('empty.wav'), [new Float32Array(0)]);
    writeWav(file('blip.wav'), [tone(0.4, 220, 0.2)]);
    writeWav(file('short.wav'), [tone(2, 220, 0.2), tone(2, 277, 0.2)]);
    fs.writeFileSync(file('notes.mp3'), 'not audio at all\n');
    const video = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=s=16x16:d=0.2', '-c:v', 'rawvideo', file('silent-video.nut')]);
    if (video.status !== 0) throw new Error(video.stderr.toString());
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    fs.rmSync(dir, {recursive: true, force: true});
  });

  it('refuses a file with no samples before starting, instead of looping it for ever', async () => {
    const started = Date.now();
    await expect(mixOf(file('empty.wav'))).rejects.toThrow(/empty\.wav" holds no audio samples/);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(fs.existsSync(file('mix.wav'))).toBe(false);
    expect(mixTemps()).toEqual([]);
  });

  it('cleans up after a mix that fails part-way', async () => {
    await expect(mixTrack({voice: file('absent.wav'), music: null, musicGainDb: -16, targetLufs: -14, output: file('mix.wav')})).rejects.toThrow();
    expect(mixTemps()).toEqual([]);
  });

  it('refuses a file shorter than a second and says how long it is', async () => {
    await expect(mixOf(file('blip.wav'))).rejects.toThrow(/blip\.wav" holds only 0\.40 s of audio; a bed needs at least 1 s/);
  });

  it('refuses a file with no audio stream', async () => {
    await expect(checkMusic(file('silent-video.nut'))).rejects.toThrow(/has no audio stream/);
  });

  it('refuses a file that is not media and one that does not exist', async () => {
    await expect(checkMusic(file('notes.mp3'))).rejects.toThrow(/notes\.mp3" could not be read as audio/);
    await expect(checkMusic(file('absent.mp3'))).rejects.toThrow(/absent\.mp3" could not be read as audio/);
  });

  it('loops a short bed under the whole voice track', async () => {
    await checkMusic(file('short.wav'));
    const report = await mixOf(file('short.wav'));
    expect(report.samples).toBe(TOTAL_SAMPLES);
    expect(report.integratedLufs).toBeGreaterThan(-14.6);
    expect(report.integratedLufs).toBeLessThan(-13.4);
  });
});
