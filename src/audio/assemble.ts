/**
 * Lay a narration take onto the timeline of its video, sample-exactly.
 *
 * The take is cut in the pauses between scenes and each piece is copied to the
 * position the timeline plan gives it. The result is always exactly as long as
 * the video: TOTAL_SAMPLES for a 59-second Short, which is what makes the final
 * video exactly 59.000 s, and for another format the samples of its length
 * (`videoLength` in src/core/format.ts).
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

/**
 * Copy each scene's slice of the take to its place on the timeline. `take` must already be tempo-adjusted.
 * `totalSamples` is the length of the video in samples: a 59-second Short's unless given.
 */
export function assembleVoice(take: Float32Array, plan: TimelinePlan, totalSamples: number = TOTAL_SAMPLES): Float32Array {
  const out = new Float32Array(totalSamples);
  placeVoice(out, take, plan);
  return out;
}

/**
 * Copy each slice of a take that a plan places (`placements`) to its place in `out`, which is the whole track of a
 * video: what `assembleVoice` does for a Short, and what the lesson does for each of its chapters, into one track.
 * A slice is cut off where the track ends. Where two slices meet that are not one stretch of the take, each is faded
 * over a few milliseconds, so that the splice never clicks.
 */
export function placeVoice(out: Float32Array, take: Float32Array, plan: Pick<TimelinePlan, 'placements'>): void {
  const totalSamples = out.length;
  const pieces = plan.placements.map((placement) => {
    const sourceStart = Math.max(0, Math.round(placement.sourceStart * SAMPLE_RATE));
    const sourceEnd = Math.min(take.length, Math.round(placement.sourceEnd * SAMPLE_RATE));
    const target = Math.round(placement.timelineStart * SAMPLE_RATE);
    return {sourceStart, target, length: Math.min(sourceEnd - sourceStart, totalSamples - target)};
  });
  /** Two pieces that follow each other in the take and on the timeline are one stretch of audio: no splice, no fade. */
  const joined = (a: (typeof pieces)[number] | undefined, b: (typeof pieces)[number] | undefined): boolean =>
    a !== undefined && b !== undefined && a.length > 0 && a.sourceStart + a.length === b.sourceStart && a.target + a.length === b.target;

  pieces.forEach((piece, index) => {
    const {sourceStart, target, length} = piece;
    if (length <= 0) return;
    const fade = Math.min(FADE_SAMPLES, Math.floor(length / 2));
    const fadeIn = joined(pieces[index - 1], piece) ? 0 : fade;
    const fadeOut = joined(piece, pieces[index + 1]) ? 0 : fade;
    for (let i = 0; i < length; i++) {
      let gain = 1;
      if (i < fadeIn) gain = i / fadeIn;
      else if (i >= length - fadeOut) gain = (length - 1 - i) / fadeOut;
      out[target + i] = take[sourceStart + i]! * gain;
    }
  });
}

/** Decode an audio file (mp3, wav, ...) to the mono float take the assembler works on. */
export const decodeTake = (file: string): Promise<Float32Array> => decodeMono(file);

/** Convert an arbitrary audio buffer on disk to a WAV with ffmpeg (used by tests and tools). */
export async function transcodeToWav(input: string, output: string): Promise<void> {
  await ffmpeg(['-i', input, '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', output]);
}
