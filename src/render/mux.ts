import fs from 'node:fs';
import path from 'node:path';
import {ffmpeg} from '../audio/ffmpeg';
import {SAMPLE_RATE} from '../core/constants';
import {FORMATS, longestLength, type VideoLength} from '../core/format';

/**
 * Join the silent video and the mixed track into the final MP4.
 *
 * The video stream is copied untouched. The audio is padded and trimmed to
 * exactly the samples of the video's length before encoding: 2,832,000 for a
 * 59-second Short, which is what makes the container, video and audio durations
 * all report 59.000000 s, and for a video of another format the length handed
 * in (`videoLength` in src/core/format.ts), a whole number of frames.
 */
export async function muxShort(videoFile: string, audioFile: string, outputFile: string, length: Pick<VideoLength, 'seconds' | 'samples'> = longestLength(FORMATS.short59)): Promise<void> {
  fs.mkdirSync(path.dirname(outputFile), {recursive: true});
  await ffmpeg([
    '-i', videoFile,
    '-i', audioFile,
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-c:v', 'copy',
    '-af', `aresample=${SAMPLE_RATE},aformat=sample_fmts=fltp:sample_rates=${SAMPLE_RATE}:channel_layouts=stereo,apad=whole_len=${length.samples},atrim=end_sample=${length.samples}`,
    '-c:a', 'aac',
    '-b:a', '256k',
    '-ar', String(SAMPLE_RATE),
    '-ac', '2',
    '-t', String(length.seconds),
    '-movflags', '+faststart',
    outputFile,
  ]);
}
