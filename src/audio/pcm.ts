/**
 * Raw audio in and out. Everything inside the pipeline is 48 kHz 32-bit float
 * so that cutting and padding can be done by sample index.
 */
import fs from 'node:fs';
import path from 'node:path';
import {SAMPLE_RATE} from '../core/constants';
import {ffmpeg} from './ffmpeg';

/** Decode any audio file to mono 48 kHz float samples. */
export async function decodeMono(file: string, filters: string[] = []): Promise<Float32Array> {
  const chain = ['aresample=48000:resampler=soxr', ...filters].join(',');
  const {stdout} = await ffmpeg(['-i', file, '-vn', '-af', chain, '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', '-']);
  // Copy into an aligned buffer; a Buffer's byteOffset is not guaranteed to be a multiple of 4.
  const aligned = new Uint8Array(stdout.byteLength - (stdout.byteLength % 4));
  aligned.set(stdout.subarray(0, aligned.byteLength));
  return new Float32Array(aligned.buffer);
}

/** Write float samples as a 16-bit PCM WAV. `channels` are equal-length arrays (1 = mono, 2 = stereo). */
export function writeWav(file: string, channels: Float32Array[], sampleRate = SAMPLE_RATE): void {
  const channelCount = channels.length;
  const frames = channels[0]?.length ?? 0;
  if (channelCount === 0 || channels.some((c) => c.length !== frames)) throw new Error('writeWav needs equal-length channels');
  const bytesPerSample = 2;
  const dataSize = frames * channelCount * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(channelCount, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channelCount * bytesPerSample, 28);
  buffer.writeUInt16LE(channelCount * bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channelCount; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c]![i]!));
      buffer.writeInt16LE(Math.round(sample * 32767), offset);
      offset += 2;
    }
  }
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, buffer);
}

/**
 * The samples of a 16-bit PCM WAV at `SAMPLE_RATE`, such as `writeWav` writes, with its channels mixed down to one.
 * Null for any other file.
 */
export function readWavMono(file: string): Float32Array | null {
  const bytes = fs.readFileSync(file);
  if (bytes.length < 12 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') return null;
  let channels = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = bytes.toString('ascii', at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === 'fmt ') {
      const pcm = bytes.readUInt16LE(body) === 1 && bytes.readUInt32LE(body + 4) === SAMPLE_RATE && bytes.readUInt16LE(body + 14) === 16;
      if (!pcm) return null;
      channels = bytes.readUInt16LE(body + 2);
    } else if (id === 'data') {
      if (channels < 1) return null;
      const frames = Math.floor(Math.min(size, bytes.length - body) / (2 * channels));
      const samples = new Float32Array(frames);
      for (let frame = 0; frame < frames; frame++) {
        let sum = 0;
        for (let channel = 0; channel < channels; channel++) sum += bytes.readInt16LE(body + 2 * (frame * channels + channel));
        samples[frame] = sum / channels / 32768;
      }
      return samples;
    }
    at = body + size + (size % 2);
  }
  return null;
}

/** Root-mean-square level in dBFS over a range of samples. Silence returns -Infinity. */
export function rmsDb(samples: Float32Array, start = 0, end = samples.length): number {
  let sum = 0;
  const from = Math.max(0, start);
  const to = Math.min(samples.length, end);
  for (let i = from; i < to; i++) sum += samples[i]! * samples[i]!;
  const count = to - from;
  return count <= 0 || sum === 0 ? -Infinity : 10 * Math.log10(sum / count);
}

/** Index of the last sample louder than `thresholdDb`, or -1 if there is none. */
export function lastAudibleSample(samples: Float32Array, thresholdDb = -50): number {
  const threshold = Math.pow(10, thresholdDb / 20);
  for (let i = samples.length - 1; i >= 0; i--) if (Math.abs(samples[i]!) > threshold) return i;
  return -1;
}
