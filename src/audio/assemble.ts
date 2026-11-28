/**
 * Lay a narration take onto the 59-second timeline, sample-exactly.
 *
 * The take is cut in the pauses between scenes and each piece is copied to the
 * position the timeline plan gives it. The result is always exactly
 * TOTAL_SAMPLES long, which is what makes the final video exactly 59.000 s.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {SAMPLE_RATE, TOTAL_SAMPLES} from '../core/constants';
import type {TimelinePlan} from '../core/timing';
import {ffmpeg} from './ffmpeg';
import {decodeMono, writeWav} from './pcm';

/** Fade applied at every cut so a splice can never click. */
const FADE_SAMPLES = Math.round(0.005 * SAMPLE_RATE);

/** Speed a take up without changing its pitch. Returns the take unchanged when tempo is 1. */
export async function applyTempo(take: Float32Array, tempo: number): Promise<Float32Array> {
  if (Math.abs(tempo - 1) < 1e-4) return take;
  if (tempo < 1) throw new Error('Narration is never slowed down; pauses are added instead');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-tempo-'));
  try {
    const input = path.join(dir, 'take.wav');
    writeWav(input, [take]);
    // A short pad before the stretch protects the last syllable; the pad is trimmed again below.
    const stretched = await decodeMono(input, ['apad=pad_dur=0.3', `atempo=${tempo.toFixed(5)}`]);
    const expected = Math.round(take.length / tempo);
    return stretched.length > expected ? stretched.subarray(0, expected) : stretched;
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}

/** Copy each scene's slice of the take to its place on the timeline. `take` must already be tempo-adjusted. */
export function assembleVoice(take: Float32Array, plan: TimelinePlan): Float32Array {
  const out = new Float32Array(TOTAL_SAMPLES);
  for (const placement of plan.placements) {
    const sourceStart = Math.max(0, Math.round(placement.sourceStart * SAMPLE_RATE));
    const sourceEnd = Math.min(take.length, Math.round(placement.sourceEnd * SAMPLE_RATE));
    const target = Math.round(placement.timelineStart * SAMPLE_RATE);
    const length = Math.min(sourceEnd - sourceStart, TOTAL_SAMPLES - target);
    if (length <= 0) continue;
    const fade = Math.min(FADE_SAMPLES, Math.floor(length / 2));
    for (let i = 0; i < length; i++) {
      let gain = 1;
      if (i < fade) gain = i / fade;
      else if (i >= length - fade) gain = (length - 1 - i) / fade;
      out[target + i] = take[sourceStart + i]! * gain;
    }
  }
  return out;
}

/** Decode an audio file (mp3, wav, ...) to the mono float take the assembler works on. */
export const decodeTake = (file: string): Promise<Float32Array> => decodeMono(file);

/** Convert an arbitrary audio buffer on disk to a WAV with ffmpeg (used by tests and tools). */
export async function transcodeToWav(input: string, output: string): Promise<void> {
  await ffmpeg(['-i', input, '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', output]);
}
