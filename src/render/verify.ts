/**
 * The gate every video must pass before it can be uploaded.
 *
 * Checks the finished file, not the intentions of the code that made it:
 * exactly 1770 frames at 30 fps, 1080x1920, durations of exactly 59.000 s, and
 * an audio track that actually contains sound all the way through.
 */
import {ffmpegVerbose, ffprobeJson, run, FFMPEG} from '../audio/ffmpeg';
import {DURATION_SECONDS, FPS, HEIGHT, SAMPLE_RATE, TOTAL_FRAMES, WIDTH} from '../core/constants';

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

export async function verifyShort(file: string, options: {deep?: boolean} = {}): Promise<VerifyReport> {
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
  check('container duration', near(probe.format.duration, DURATION_SECONDS), `${DURATION_SECONDS}.000 s`, `${formatDuration.toFixed(6)} s`);
  check('container start', Number(probe.format.start_time ?? 0) === 0, '0', probe.format.start_time);

  check('video stream', video !== undefined, 'present', video ? 'present' : 'missing');
  const frames = Number(video?.nb_read_packets ?? video?.nb_frames ?? 0);
  if (video) {
    check('video frames', frames === TOTAL_FRAMES, String(TOTAL_FRAMES), frames);
    check('frame rate', video.r_frame_rate === `${FPS}/1` && video.avg_frame_rate === `${FPS}/1`, `${FPS}/1`, `${video.r_frame_rate} (avg ${video.avg_frame_rate})`);
    check('resolution', video.width === WIDTH && video.height === HEIGHT, `${WIDTH}x${HEIGHT}`, `${video.width}x${video.height}`);
    check('video codec', video.codec_name === 'h264', 'h264', video.codec_name);
    check('pixel format', video.pix_fmt === 'yuv420p', 'yuv420p', video.pix_fmt);
    check('colour space', video.color_space === 'bt709', 'bt709', video.color_space);
    check('video duration', near(video.duration, DURATION_SECONDS), `${DURATION_SECONDS}.000 s`, `${Number(video.duration).toFixed(6)} s`);
    check('video start', Number(video.start_time ?? 0) === 0, '0', video.start_time);
  }

  check('audio stream', audio !== undefined, 'present', audio ? 'present' : 'missing');
  if (audio) {
    check('audio codec', audio.codec_name === 'aac', 'aac', audio.codec_name);
    check('audio sample rate', audio.sample_rate === String(SAMPLE_RATE), String(SAMPLE_RATE), audio.sample_rate);
    check('audio channels', audio.channels === 2, '2', audio.channels);
    const audioDuration = Number(audio.duration);
    check('audio duration', audioDuration <= DURATION_SECONDS + DURATION_TOLERANCE && audioDuration >= DURATION_SECONDS - 0.03, `${DURATION_SECONDS}.000 s`, `${audioDuration.toFixed(6)} s`);
    check('audio start', Number(audio.start_time ?? 0) === 0, '0', audio.start_time);
  }

  let integratedLufs: number | null = null;
  let truePeakDb: number | null = null;
  if (options.deep && audio && video) {
    // Decode every frame: catches a file whose headers claim more than it holds.
    const decoded = await ffprobeJson<{streams: Array<{nb_read_frames?: string}>}>(['-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', file]);
    const decodedFrames = Number(decoded.streams[0]?.nb_read_frames ?? 0);
    check('decoded frames', decodedFrames === TOTAL_FRAMES, String(TOTAL_FRAMES), decodedFrames);

    const {stderr} = await ffmpegVerbose(['-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-']);
    const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
    integratedLufs = Number(/I:\s*(-?[\d.]+) LUFS/.exec(summary)?.[1] ?? NaN);
    truePeakDb = Number(/Peak:\s*(-?[\d.]+) dBFS/.exec(summary)?.[1] ?? NaN);
    check('loudness', integratedLufs >= -17 && integratedLufs <= -12, '-17 to -12 LUFS', `${integratedLufs} LUFS`);
    check('true peak', truePeakDb <= -0.5, 'at most -0.5 dBFS', `${truePeakDb} dBFS`);

    // The sound must reach deep into the video. A track that goes quiet early means
    // the audio was cut somewhere, even if every duration above reads 59 s.
    // This listens to the finished mix, where a music bed plays to the end whether or
    // not anyone is speaking, so it says nothing about the narration. The voice is
    // checked on its own before it is mixed: see voiceTrackProblem in src/tts/narrate.ts.
    const silence = await run(FFMPEG, ['-hide_banner', '-nostdin', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'silencedetect=noise=-45dB:d=0.5', '-f', 'null', '-']);
    const starts = [...silence.stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Number(m[1]));
    const ends = [...silence.stderr.matchAll(/silence_end: (-?[\d.]+)/g)].map((m) => Number(m[1]));
    // The last silence is "trailing" when it runs to the end of the file; ffmpeg may or may not print its end.
    const lastStart = starts[starts.length - 1];
    const lastEnd = ends.length === starts.length ? ends[ends.length - 1] : undefined;
    const runsToEnd = lastStart !== undefined && (lastEnd === undefined || lastEnd >= DURATION_SECONDS - 0.3);
    const trailingSilenceFrom = runsToEnd ? lastStart : DURATION_SECONDS;
    check('audio reaches the end', trailingSilenceFrom >= 40, 'sound until at least 40 s', `${trailingSilenceFrom.toFixed(1)} s`);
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
