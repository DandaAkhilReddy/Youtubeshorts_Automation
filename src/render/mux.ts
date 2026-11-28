import fs from 'node:fs';
import path from 'node:path';
import {ffmpeg} from '../audio/ffmpeg';
import {DURATION_SECONDS, SAMPLE_RATE, TOTAL_SAMPLES} from '../core/constants';

/**
 * Join the silent video and the mixed track into the final MP4.
 *
 * The video stream is copied untouched. The audio is padded and trimmed to
 * exactly 2,832,000 samples before encoding, which is what makes the container,
 * video and audio durations all report 59.000000 s.
 */
export async function muxShort(videoFile: string, audioFile: string, outputFile: string): Promise<void> {
  fs.mkdirSync(path.dirname(outputFile), {recursive: true});
  await ffmpeg([
    '-i', videoFile,
    '-i', audioFile,
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-c:v', 'copy',
    '-af', `aresample=${SAMPLE_RATE},aformat=sample_fmts=fltp:sample_rates=${SAMPLE_RATE}:channel_layouts=stereo,apad=whole_len=${TOTAL_SAMPLES},atrim=end_sample=${TOTAL_SAMPLES}`,
    '-c:a', 'aac',
    '-b:a', '256k',
    '-ar', String(SAMPLE_RATE),
    '-ac', '2',
    '-t', String(DURATION_SECONDS),
    '-movflags', '+faststart',
    outputFile,
  ]);
}
