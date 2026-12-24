/**
 * The gate every video must pass before it can be uploaded.
 *
 * Checks the finished file, not the intentions of the code that made it:
 * exactly 1770 frames at 30 fps, 1080x1920, durations of exactly 59.000 s, and
 * an audio track that actually contains sound all the way through.
 *
 * Those are the numbers of the 59-second Short, which is what a file is held
 * to unless another format is named. A format that fits its narration is held
 * as exactly to the frames planned for that one video, and to the limits of the
 * format besides: a 3-minute Short is never longer than 179.000 s. A lesson is
 * held to its frame, a Short's 1080x1920, to the frames its plan gave it, to its cap,
 * and to sound that runs to its last seconds.
 */
import fs from 'node:fs';
import path from 'node:path';
import {DEFAULT_TIMEOUT_MS, ffmpegVerbose, ffprobeJson, run, FFMPEG} from '../audio/ffmpeg';
import {DURATION_SECONDS, FPS, SAMPLE_RATE} from '../core/constants';
import {FORMATS, longestLength, shortestLength, type VideoFormatId} from '../core/format';

export type Check = {name: string; ok: boolean; expected: string; actual: string};

export type VerifyReport = {
  ok: boolean;
  file: string;
  checks: Check[];
  durationSeconds: number;
  frames: number;
  integratedLufs: number | null;
  truePeakDb: number | null;
};

type ProbeStream = {
  codec_type?: string;
  codec_name?: string;
  profile?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  start_time?: string;
  duration?: string;
  nb_frames?: string;
  nb_read_packets?: string;
  sample_rate?: string;
  channels?: number;
  color_space?: string;
  color_range?: string;
};
type Probe = {format: {duration?: string; start_time?: string; format_name?: string}; streams: ProbeStream[]};

/** Tolerance for "exactly 59 seconds": half a millisecond, far below one frame (33 ms). */
const DURATION_TOLERANCE = 0.0005;

/**
 * The share of a video its sound has to reach before it may fall silent for good: 40 s of a 59-second Short. A
 * video of another length is held to the same share of its own.
 */
const SOUND_REACHES = 40 / DURATION_SECONDS;

export type VerifyOptions = {
  /** Decode every frame and listen to the whole track too: loudness, peaks, and sound that reaches the end. */
  deep?: boolean;
  /** The format the file is held to: the 59-second Short unless another is named. */
  format?: VideoFormatId;
  /**
   * The frames planned for this one video, which it must have exactly, in a format that fits its narration
   * (`videoLength` in src/core/format.ts). A format of a fixed length has its own, and this is not asked. Without
   * it, such a file is only held to a length of whole frames inside its format's limits.
   */
  frames?: number;
};

/** A length in seconds as the checks write it: "59.000 s". */
const written = (seconds: number): string => `${Number.isInteger(seconds) ? `${seconds}.000` : seconds.toFixed(3)} s`;

export async function verifyShort(file: string, options: VerifyOptions = {}): Promise<VerifyReport> {
  const format = FORMATS[options.format ?? 'short59'];
  const probe = await ffprobeJson<Probe>([
    '-count_packets',
    '-show_entries',
    'format=format_name,duration,start_time:stream=codec_type,codec_name,profile,width,height,pix_fmt,r_frame_rate,avg_frame_rate,start_time,duration,nb_frames,nb_read_packets,sample_rate,channels,color_space,color_range',
    file,
  ]);
  const video = probe.streams.find((s) => s.codec_type === 'video');
  const audio = probe.streams.find((s) => s.codec_type === 'audio');
  const checks: Check[] = [];
  const check = (name: string, ok: boolean, expected: string, actual: unknown): void => {
    checks.push({name, ok, expected, actual: String(actual)});
  };
  const near = (value: string | undefined, target: number): boolean => Math.abs(Number(value) - target) <= DURATION_TOLERANCE;

  const formatDuration = Number(probe.format.duration);
  const frames = Number(video?.nb_read_packets ?? video?.nb_frames ?? 0);
  // The frames this file must have, and so how long it must be: the format's own when its length is fixed, the
  // frames planned for this video when it fits its narration. Without a plan, the frames the file has stand in,
  // which still holds every duration to that whole number of frames.
  const totalFrames = format.length.kind === 'exact' ? longestLength(format).frames : (options.frames ?? frames);
  const totalSeconds = totalFrames / FPS;
  const exactly = written(totalSeconds);
  check('container duration', near(probe.format.duration, totalSeconds), exactly, `${formatDuration.toFixed(6)} s`);
  check('container start', Number(probe.format.start_time ?? 0) === 0, '0', probe.format.start_time);
  if (format.length.kind === 'fitted') {
    // The limits of the format, held on the file itself: whatever was planned, a Short past its limit is not a Short.
    const least = shortestLength(format);
    const most = longestLength(format);
    check('length limit', formatDuration <= most.seconds + DURATION_TOLERANCE && frames <= most.frames, `at most ${written(most.seconds)}`, `${formatDuration.toFixed(6)} s`);
    check('least length', formatDuration >= least.seconds - DURATION_TOLERANCE && frames >= least.frames, `at least ${written(least.seconds)}`, `${formatDuration.toFixed(6)} s`);
  }

  check('video stream', video !== undefined, 'present', video ? 'present' : 'missing');
  if (video) {
    check('video frames', frames === totalFrames, String(totalFrames), frames);
    check('frame rate', video.r_frame_rate === `${FPS}/1` && video.avg_frame_rate === `${FPS}/1`, `${FPS}/1`, `${video.r_frame_rate} (avg ${video.avg_frame_rate})`);
    check('resolution', video.width === format.width && video.height === format.height, `${format.width}x${format.height}`, `${video.width}x${video.height}`);
    check('video codec', video.codec_name === 'h264', 'h264', video.codec_name);
    check('pixel format', video.pix_fmt === 'yuv420p', 'yuv420p', video.pix_fmt);
    check('colour space', video.color_space === 'bt709', 'bt709', video.color_space);
    check('video duration', near(video.duration, totalSeconds), exactly, `${Number(video.duration).toFixed(6)} s`);
    check('video start', Number(video.start_time ?? 0) === 0, '0', video.start_time);
  }

  check('audio stream', audio !== undefined, 'present', audio ? 'present' : 'missing');
  if (audio) {
    check('audio codec', audio.codec_name === 'aac', 'aac', audio.codec_name);
    check('audio sample rate', audio.sample_rate === String(SAMPLE_RATE), String(SAMPLE_RATE), audio.sample_rate);
    check('audio channels', audio.channels === 2, '2', audio.channels);
    const audioDuration = Number(audio.duration);
    check('audio duration', audioDuration <= totalSeconds + DURATION_TOLERANCE && audioDuration >= totalSeconds - 0.03, exactly, `${audioDuration.toFixed(6)} s`);
    check('audio start', Number(audio.start_time ?? 0) === 0, '0', audio.start_time);
  }

  let integratedLufs: number | null = null;
  let truePeakDb: number | null = null;
  if (options.deep && audio && video) {
    // Each pass reads the whole file. A Short's take seconds; a lesson of many minutes is given a second for each of its own.
    const long = {timeoutMs: Math.max(DEFAULT_TIMEOUT_MS, totalSeconds * 1000)};
    // Decode every frame: catches a file whose headers claim more than it holds.
    const decoded = await ffprobeJson<{streams: Array<{nb_read_frames?: string}>}>(['-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', file], long);
    const decodedFrames = Number(decoded.streams[0]?.nb_read_frames ?? 0);
    check('decoded frames', decodedFrames === totalFrames, String(totalFrames), decodedFrames);

    const {stderr} = await ffmpegVerbose(['-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'], long);
    const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
    integratedLufs = Number(/I:\s*(-?[\d.]+) LUFS/.exec(summary)?.[1] ?? NaN);
    truePeakDb = Number(/Peak:\s*(-?[\d.]+) dBFS/.exec(summary)?.[1] ?? NaN);
    check('loudness', integratedLufs >= -17 && integratedLufs <= -12, '-17 to -12 LUFS', `${integratedLufs} LUFS`);
    check('true peak', truePeakDb <= -0.5, 'at most -0.5 dBFS', `${truePeakDb} dBFS`);

    // The sound must reach deep into the video. A track that goes quiet early means
    // the audio was cut somewhere, even if every duration above reads 59 s. How deep
    // is a share of the video's own length: 40 s of 59, and as much of a longer one.
    // This listens to the finished mix, where a music bed plays to the end whether or
    // not anyone is speaking, so it says nothing about the narration. The voice is
    // checked on its own before it is mixed: see voiceTrackProblem in src/tts/narrate.ts.
    const silence = await run(FFMPEG, ['-hide_banner', '-nostdin', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'silencedetect=noise=-45dB:d=0.5', '-f', 'null', '-'], undefined, long);
    const starts = [...silence.stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Number(m[1]));
    const ends = [...silence.stderr.matchAll(/silence_end: (-?[\d.]+)/g)].map((m) => Number(m[1]));
    // The last silence is "trailing" when it runs to the end of the file; ffmpeg may or may not print its end.
    const lastStart = starts[starts.length - 1];
    const lastEnd = ends.length === starts.length ? ends[ends.length - 1] : undefined;
    const runsToEnd = lastStart !== undefined && (lastEnd === undefined || lastEnd >= totalSeconds - 0.3);
    const trailingSilenceFrom = runsToEnd ? lastStart : totalSeconds;
    // A format that names how long it may end in silence (the lesson) is held to sound until that close to its end.
    const reach = format.length.kind === 'exact' ? 40 : format.quietEndSeconds !== undefined ? Math.floor(totalSeconds - format.quietEndSeconds) : Math.ceil(SOUND_REACHES * totalSeconds);
    check('audio reaches the end', trailingSilenceFrom >= reach, `sound until at least ${reach} s`, `${trailingSilenceFrom.toFixed(1)} s`);
  }

  return {
    ok: checks.every((c) => c.ok),
    file,
    checks,
    durationSeconds: formatDuration,
    frames,
    integratedLufs,
    truePeakDb,
  };
}

export const formatReport = (report: VerifyReport): string =>
  [
    `${report.ok ? 'PASS' : 'FAIL'} ${report.file}`,
    ...report.checks.map((c) => `  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.actual}${c.ok ? '' : ` (expected ${c.expected})`}`),
  ].join('\n');

/**
 * The frames a run planned for a video of a format, from the report.json it wrote in the same folder: what a format
 * that fits its narration has to be held to, when the caller names no count. Null when there is no such record, it
 * is of another format, or it names no whole number of frames. It reads the record only; it decides no check.
 */
export function plannedFramesBeside(file: string, format: VideoFormatId): number | null {
  const report = path.join(path.dirname(file), 'report.json');
  if (!fs.existsSync(report)) return null;
  try {
    const recorded = JSON.parse(fs.readFileSync(report, 'utf8')) as {format?: unknown; frames?: unknown};
    if (recorded.format !== format) return null;
    return typeof recorded.frames === 'number' && Number.isInteger(recorded.frames) && recorded.frames > 0 ? recorded.frames : null;
  } catch {
    return null;
  }
}
