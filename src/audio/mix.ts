/**
 * Voice (+ optional music bed) -> one stereo track of exactly the length of its
 * video (59 s unless another is given) at broadcast loudness. The recipe was
 * measured on this ffmpeg build: premix to a float WAV, measure it in a separate
 * run, then apply loudnorm as a pure gain.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {SAMPLE_RATE, TOTAL_SAMPLES} from '../core/constants';
import {ffmpeg, ffmpegVerbose, ffprobeJson} from './ffmpeg';

export type MixOptions = {
  /** Mono or stereo voice track, already laid out on the timeline of the video. */
  voice: string;
  /** Background bed; looped if shorter than the video. Null for voice only. */
  music: string | null;
  /** Bed level before ducking, in dB relative to the file. */
  musicGainDb: number;
  /** Integrated loudness target. YouTube plays back around -14 LUFS. */
  targetLufs: number;
  output: string;
  /** The length of the video in samples, which the track is made exactly: a 59-second Short's unless given. */
  totalSamples?: number;
};

export type MixReport = {
  integratedLufs: number;
  truePeakDb: number;
  /** "linear" means loudness was set with a plain gain; "dynamic" means loudnorm had to compress. */
  normalization: 'linear' | 'dynamic';
  samples: number;
};

type LoudnormStats = {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
  normalization_type?: string;
  output_i?: string;
  output_tp?: string;
};

const FORMAT = `aformat=sample_fmts=fltp:sample_rates=${SAMPLE_RATE}:channel_layouts=stereo`;
const TRUE_PEAK = -1;
/** How long the bed takes to fade out at the end of a video, in seconds. */
const MUSIC_FADE_OUT_S = 1.5;

/** loudnorm prints its measurements as the last JSON object on stderr. */
function parseLoudnorm(stderr: string): LoudnormStats {
  const start = stderr.lastIndexOf('{');
  const end = stderr.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Could not read loudness measurements from ffmpeg');
  return JSON.parse(stderr.slice(start, end + 1)) as LoudnormStats;
}

async function measure(file: string, target: number): Promise<LoudnormStats> {
  const {stderr} = await ffmpegVerbose(['-i', file, '-af', `loudnorm=I=${target}:TP=${TRUE_PEAK}:LRA=20:print_format=json`, '-f', 'null', '-']);
  return parseLoudnorm(stderr);
}

/** The shortest file that can serve as a bed. Anything shorter is a broken export, not music. */
export const MIN_MUSIC_SECONDS = 1;

type MusicProbe = {streams?: Array<{duration?: string}>; format?: {duration?: string}};

/**
 * Refuse a music file the mix cannot loop. The bed is read with `-stream_loop -1`,
 * and ffmpeg loops a file that holds no samples for ever without writing anything,
 * so a file like that has to be turned away before the mix starts.
 */
export async function checkMusic(file: string): Promise<void> {
  let probe: MusicProbe;
  try {
    probe = await ffprobeJson<MusicProbe>(['-select_streams', 'a:0', '-show_entries', 'stream=duration:format=duration', file], {timeoutMs: 60_000});
  } catch (error) {
    throw new Error(`The music file "${file}" could not be read as audio: ${(error as Error).message}`, {cause: error});
  }
  const stream = probe.streams?.[0];
  if (!stream) throw new Error(`The music file "${file}" has no audio stream. Point audio.music at an audio file, or use "pad" or "none".`);
  // Some containers only give a duration for the whole file. A file without samples gives none at all.
  const seconds = Number(stream.duration ?? probe.format?.duration ?? 0);
  if (!(seconds >= MIN_MUSIC_SECONDS)) {
    const found = seconds > 0 ? `only ${seconds.toFixed(2)} s of audio` : 'no audio samples';
    throw new Error(`The music file "${file}" holds ${found}; a bed needs at least ${MIN_MUSIC_SECONDS} s. Point audio.music at another file, or use "pad" or "none".`);
  }
}

export async function mixTrack(options: MixOptions): Promise<MixReport> {
  if (options.music) await checkMusic(options.music);
  const totalSamples = options.totalSamples ?? TOTAL_SAMPLES;
  const exact = `apad=whole_len=${totalSamples},atrim=end_sample=${totalSamples}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-mix-'));
  try {
    let premix = path.join(dir, 'premix.wav');
    const voiceChain = `[0:a]aresample=${SAMPLE_RATE}:resampler=soxr,${FORMAT},highpass=f=70,${exact}`;

    if (options.music) {
      // The bed fades out over the last second and a half of the video, however long the video is.
      const fadeOutStart = totalSamples / SAMPLE_RATE - MUSIC_FADE_OUT_S;
      const graph = [
        `${voiceChain},asplit=2[vox][sc]`,
        `[1:a]aresample=${SAMPLE_RATE}:resampler=soxr,${FORMAT},atrim=end_sample=${totalSamples},volume=${options.musicGainDb}dB,afade=t=in:st=0:d=0.5,afade=t=out:st=${fadeOutStart}:d=${MUSIC_FADE_OUT_S}[bed]`,
        '[bed][sc]sidechaincompress=threshold=0.03:ratio=4:attack=15:release=400:knee=4:detection=rms:link=average[duck]',
        `[vox][duck]amix=inputs=2:normalize=0:duration=first:dropout_transition=0,${FORMAT},atrim=end_sample=${totalSamples}[premix]`,
      ].join(';');
      await ffmpeg(['-i', options.voice, '-stream_loop', '-1', '-i', options.music, '-filter_complex', graph, '-map', '[premix]', '-c:a', 'pcm_f32le', premix]);
    } else {
      await ffmpeg(['-i', options.voice, '-filter_complex', `${voiceChain}[premix]`, '-map', '[premix]', '-c:a', 'pcm_f32le', premix]);
    }

    // Measure the file in its own run. Hanging the measurement off the mix graph changes
    // the graph's sample rate and silently breaks the sample-counted trims.
    let stats = await measure(premix, options.targetLufs);
    if (!Number.isFinite(Number(stats.input_i))) throw new Error('The mix is silent; there is nothing to normalise');

    // If a plain gain would push peaks over the ceiling, tame them first so loudnorm can stay linear.
    for (let attempt = 0; attempt < 3; attempt++) {
      const gain = options.targetLufs - Number(stats.input_i);
      if (Number(stats.input_tp) + gain <= TRUE_PEAK - 0.05) break;
      const limited = path.join(dir, `limited-${attempt}.wav`);
      await ffmpeg(['-i', premix, '-af', `${FORMAT},volume=${gain.toFixed(2)}dB,alimiter=limit=-2dB:level=false:attack=5:release=80:latency=1,atrim=end_sample=${totalSamples}`, '-c:a', 'pcm_f32le', limited]);
      premix = limited;
      stats = await measure(premix, options.targetLufs);
    }

    const normalise =
      `loudnorm=I=${options.targetLufs}:TP=${TRUE_PEAK}:LRA=20:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}` +
      `:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}:linear=true:print_format=json`;
    fs.mkdirSync(path.dirname(options.output), {recursive: true});
    const {stderr} = await ffmpegVerbose([
      '-i', premix,
      '-af', `${FORMAT},${normalise},aresample=${SAMPLE_RATE}:resampler=soxr,${FORMAT},${exact}`,
      '-ar', String(SAMPLE_RATE), '-ac', '2', '-c:a', 'pcm_s16le', options.output,
    ]);
    const result = parseLoudnorm(stderr);

    const probe = await ffprobeJson<{streams: Array<{duration_ts?: number; sample_rate?: string}>}>(['-show_entries', 'stream=duration_ts,sample_rate', options.output]);
    const samples = probe.streams[0]?.duration_ts ?? 0;
    if (samples !== totalSamples || probe.streams[0]?.sample_rate !== String(SAMPLE_RATE)) {
      throw new Error(`Mixed track has ${samples} samples at ${probe.streams[0]?.sample_rate} Hz; expected exactly ${totalSamples} at ${SAMPLE_RATE} Hz`);
    }

    return {
      integratedLufs: Number(result.output_i),
      truePeakDb: Number(result.output_tp),
      normalization: result.normalization_type === 'linear' ? 'linear' : 'dynamic',
      samples,
    };
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}
