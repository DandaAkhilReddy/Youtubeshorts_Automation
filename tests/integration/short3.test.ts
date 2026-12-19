/**
 * End-to-end check of a 3-minute Short, whose length is its narration's: the real mix, mux and gate (ffmpeg, with
 * generated pictures and voices; no browser, no network, no credits).
 *
 * First the finished file on its own, as final-file.test.ts does for 59 seconds: a track assembled, mixed and muxed
 * to the frames planned for one video passes the gate held to those frames, and a file that is a frame short, past
 * 179 s, under 150 s or silent too early does not. Then whole produce runs of the small storyboard in
 * tests/fixtures/shorts3: a preview without a voice, with the generated bed, and a narrated run.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {assembleVoice} from '../../src/audio/assemble';
import {mixTrack} from '../../src/audio/mix';
import {writeWav} from '../../src/audio/pcm';
import {synthPad} from '../../src/audio/synth';
import {SAMPLE_RATE} from '../../src/core/constants';
import {FORMATS, shapeOf, videoLength, type VideoLength} from '../../src/core/format';
import type {RenderProps} from '../../src/core/resolve';
import {estimateTiming, planTimeline, takeToTimeline} from '../../src/core/timing';
import {PATHS, ROOT, outputPaths, storyboardPath} from '../../src/pipeline/paths';
import {produceShort, type ProduceReport, type ProduceStages} from '../../src/pipeline/produce';
import {muxShort} from '../../src/render/mux';
import {verifyShort, type VerifyReport} from '../../src/render/verify';
import {NARRATION_STATS, TOPIC, scratchProject, type ScratchProject} from '../pipeline/project';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const SHORT3 = FORMATS.short3;

/** A solid-colour silent video with the exact shape Remotion produces. */
function makeVideo(file: string, frames: number, size = '1080x1920'): void {
  const result = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=0x0b1222:s=${size}:r=30`,
    '-frames:v', String(frames),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    file,
  ]);
  if (result.status !== 0) throw new Error(result.stderr.toString());
}

/** The first `frames` frames of a video, its stream copied: the same picture, shorter. */
function firstFrames(source: string, frames: number, file: string): void {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', source, '-c', 'copy', '-frames:v', String(frames), file]);
  if (result.status !== 0) throw new Error(result.stderr.toString());
}

/** Speech-like sound: a modulated tone. */
const voiced = (track: Float32Array, from: number, to: number): void => {
  for (let i = Math.max(0, Math.round(from * SAMPLE_RATE)); i < Math.min(track.length, Math.round(to * SAMPLE_RATE)); i++) {
    const t = i / SAMPLE_RATE;
    track[i] = 0.35 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t)) * Math.sin(2 * Math.PI * 180 * t);
  }
};

const failed = (report: VerifyReport): string[] => report.checks.filter((check) => !check.ok).map((check) => check.name);
const lengthOf = (frames: number): VideoLength => ({frames, seconds: frames / 30, samples: frames * 1600});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-short3-'));
/** A picture longer than any Short may be, made once: every video below is its first so many frames. */
const picture = path.join(dir, 'picture.mp4');
beforeAll(() => {
  if (hasFfmpeg) makeVideo(picture, 5400);
}, 180_000);
afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

describe.skipIf(!hasFfmpeg)('the finished file of a 3-minute Short', () => {
  const voice = path.join(dir, 'voice.wav');
  const music = path.join(dir, 'pad.wav');
  const mix = path.join(dir, 'mix.wav');
  const video = path.join(dir, 'silent.mp4');
  const final = path.join(dir, 'final.mp4');
  let length: VideoLength;

  beforeAll(() => {
    // Twelve scenes of 13 s of speech with 0.4 s between them, laid out by the real planner for the format.
    const segments = Array.from({length: 12}, (_, i) => ({speechStart: 0.05 + i * 13.4, speechEnd: 0.05 + i * 13.4 + 13}));
    const takeEnd = segments.at(-1)!.speechEnd + 0.1;
    const take = new Float32Array(Math.round(takeEnd * SAMPLE_RATE));
    for (const segment of segments) voiced(take, segment.speechStart, segment.speechEnd);
    const plan = planTimeline(segments, takeEnd, undefined, SHORT3);
    length = videoLength(SHORT3, takeToTimeline(plan, 11, segments[11]!.speechEnd));
    writeWav(voice, [assembleVoice(take, plan, length.samples)]);
    // A bed shorter than the video: the mix plays it round, as it plays any music file.
    const [left, right] = synthPad(75 * SAMPLE_RATE, 7);
    writeWav(music, [left, right]);
    firstFrames(picture, length.frames, video);
  }, 180_000);

  /** `frames` frames of the picture muxed with a track, which is made exactly as long unless another length is given. */
  const made = async (name: string, frames: number, track: string, audio: VideoLength = lengthOf(frames)): Promise<string> => {
    const silent = path.join(dir, `${name}-silent.mp4`);
    const out = path.join(dir, `${name}.mp4`);
    firstFrames(picture, frames, silent);
    await muxShort(silent, track, out, audio);
    return out;
  };

  it('is as long as its narration: a tail after the last word, a whole number of frames', () => {
    // A 0.3 s lead-in, 160.4 s from the first word of the take to the end of its last, and a tail of 1.5 s.
    expect(length.frames).toBe(4866);
    expect(length.seconds).toBeCloseTo(162.2, 9);
    expect(length.samples).toBe(4866 * 1600);
  });

  it('mixes to exactly the samples of that length, at broadcast loudness', async () => {
    const report = await mixTrack({voice, music, musicGainDb: -16, targetLufs: -14, output: mix, totalSamples: length.samples});
    expect(report.samples).toBe(length.samples);
    expect(report.integratedLufs).toBeGreaterThan(-15.5);
    expect(report.integratedLufs).toBeLessThan(-12.5);
    expect(report.truePeakDb).toBeLessThanOrEqual(-0.9);
  }, 180_000);

  it('muxes to a file that is exactly its planned frames in every stream, and passes the gate held to them', async () => {
    await muxShort(video, mix, final, length);
    const report = await verifyShort(final, {deep: true, format: 'short3', frames: length.frames});
    expect(failed(report)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.frames).toBe(length.frames);
    expect(report.durationSeconds).toBeCloseTo(length.seconds, 5);
    // The limits of the format are checks of their own, and the sound is held to the same share of a longer video.
    const named = Object.fromEntries(report.checks.map((check) => [check.name, check.expected]));
    expect(named['container duration']).toBe('162.200 s');
    expect(named['video frames']).toBe('4866');
    expect(named['length limit']).toBe('at most 179.000 s');
    expect(named['least length']).toBe('at least 150.000 s');
    expect(named['audio reaches the end']).toBe('sound until at least 110 s');
    expect(named['resolution']).toBe('1080x1920');
  }, 180_000);

  it('is not a 59-second Short, and the gate says so when no format is named', async () => {
    const report = await verifyShort(final);
    expect(report.ok).toBe(false);
    expect(failed(report)).toEqual(['container duration', 'video frames', 'video duration', 'audio duration']);
  }, 60_000);

  it('rejects a video that is not exactly the frames planned for it', async () => {
    // One frame of picture missing under a track of the planned length.
    const torn = await made('torn', length.frames - 1, mix, length);
    const report = await verifyShort(torn, {format: 'short3', frames: length.frames});
    expect(failed(report)).toEqual(['video frames', 'video duration']);
    expect(report.checks.find((check) => check.name === 'video frames')).toMatchObject({ok: false, expected: '4866', actual: '4865'});
    // Held to a plan of one frame fewer, its picture is whole and its sound, and so the file, runs a frame over.
    expect(failed(await verifyShort(torn, {format: 'short3', frames: length.frames - 1}))).toEqual(['container duration', 'audio duration']);
  }, 180_000);

  it('rejects a video longer than 179.0 s, whatever was planned for it', async () => {
    // One frame over: 179.033 s. Planned or not, it is past the limit of a Short.
    const over = await made('over', 5371, mix);
    for (const held of [{format: 'short3' as const, frames: 5371}, {format: 'short3' as const}]) {
      const report = await verifyShort(over, held);
      expect(report.ok).toBe(false);
      expect(failed(report)).toEqual(['length limit']);
      expect(report.checks.find((check) => check.name === 'length limit')).toMatchObject({expected: 'at most 179.000 s', actual: '179.033333 s'});
    }
    // Exactly 179.000 s is still a Short.
    expect(failed(await verifyShort(await made('longest', 5370, mix), {format: 'short3', frames: 5370}))).toEqual([]);
  }, 180_000);

  it('rejects a video shorter than 150 s', async () => {
    expect(failed(await verifyShort(await made('under', 4499, mix), {format: 'short3'}))).toEqual(['least length']);
    expect(failed(await verifyShort(await made('least', 4500, mix), {format: 'short3'}))).toEqual([]);
  }, 180_000);

  it('rejects the wrong resolution', async () => {
    // Two seconds of a widescreen picture are enough to see it is not the frame of a Short.
    const landscape = path.join(dir, 'landscape-silent.mp4');
    const out = path.join(dir, 'landscape.mp4');
    makeVideo(landscape, 60, '1920x1080');
    await muxShort(landscape, mix, out, lengthOf(60));
    const report = await verifyShort(out, {format: 'short3', frames: 60});
    expect(failed(report)).toEqual(['least length', 'resolution']);
    expect(report.checks.find((check) => check.name === 'resolution')).toMatchObject({expected: '1080x1920', actual: '1920x1080'});
  }, 180_000);

  it('rejects a file whose audio stops early, by the share of its own length', async () => {
    // A minute of sound, then nothing. Of 59 seconds that would be sound to the end; of 162 it is not half.
    const quiet = path.join(dir, 'quiet.wav');
    const samples = new Float32Array(length.samples);
    for (let i = 0; i < 60 * SAMPLE_RATE; i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 200 * i) / SAMPLE_RATE);
    writeWav(quiet, [samples, samples]);
    const report = await verifyShort(await made('quiet', length.frames, quiet), {deep: true, format: 'short3', frames: length.frames});
    expect(report.checks.find((check) => check.name === 'audio reaches the end')).toMatchObject({ok: false, expected: 'sound until at least 110 s', actual: '60.0 s'});
  }, 180_000);
});

describe.skipIf(!hasFfmpeg)('a produce run of a small 3-minute storyboard', () => {
  let project: ScratchProject;
  const rendered: RenderProps[] = [];

  /** The picture is a stand-in of the shape and the length the props ask for; the mix, the mux and the gate are the real ones. */
  const stages: Partial<ProduceStages> = {
    renderShort: async (props, output) => {
      rendered.push(props);
      const shape = shapeOf(props);
      expect([shape.width, shape.height]).toEqual([1080, 1920]);
      firstFrames(picture, shape.durationInFrames, output);
    },
    narrate: async (options) => {
      // A take that reads a little slower than the estimate: the voice decides how long the video is.
      const timing = estimateTiming(options.storyboard, options.language, 0.95);
      const length = videoLength(SHORT3, timing.scenes.at(-1)!.end);
      const track = new Float32Array(length.samples);
      for (const scene of timing.scenes) voiced(track, scene.start, scene.end);
      writeWav(options.outputFile, [track]);
      return {voiceFile: options.outputFile, timing: {...timing, source: 'tts'}, stats: NARRATION_STATS, warnings: []};
    },
  };

  beforeAll(() => {
    project = scratchProject();
    expect(project.config.audio.music).toBe('pad');
    fs.mkdirSync(PATHS.shorts3, {recursive: true});
    fs.copyFileSync(path.join(ROOT, 'tests', 'fixtures', 'shorts3', `${TOPIC}.json`), storyboardPath(TOPIC, 'short3'));
  });
  afterAll(() => project.remove());

  it('makes a silent preview, with the generated bed, that passes every check of the gate', async () => {
    const preview = await produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'silent', format: 'short3'}, stages);
    const out = outputPaths(TOPIC, 'en', 'preview', 'short3');
    expect(preview.video).toBe(out.video);
    expect(preview.verify.ok).toBe(true);
    expect(preview.captions).toBeNull();

    // The length is the estimate's: 2,301 characters at the English rate, a tail after the last of them.
    const props = rendered.at(-1)!;
    expect(props.format).toBe('short3');
    expect(props.durationInFrames).toBe(4549);
    expect(preview.verify.frames).toBe(4549);
    expect(preview.verify.durationSeconds).toBeCloseTo(4549 / 30, 5);
    expect(preview.mix!.samples).toBe(4549 * 1600);

    // Held to the whole gate, sound included, by the frames the run planned.
    const report = await verifyShort(preview.video, {deep: true, format: 'short3', frames: props.durationInFrames});
    expect(failed(report)).toEqual([]);
    expect(report.integratedLufs).toBeGreaterThan(-17);
    expect(report.checks.find((check) => check.name === 'decoded frames')).toMatchObject({ok: true, actual: '4549'});
    // The report says which format and how many frames: what `verify --format short3 --frames 4549` is told.
    expect(JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport).toMatchObject({format: 'short3', frames: 4549});
    // And it is nothing the 59-second gate would pass.
    expect((await verifyShort(preview.video)).ok).toBe(false);
  }, 300_000);

  it('makes a narrated video as long as its voice, with its caption track, that passes the whole gate', async () => {
    const result = await produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'cached', format: 'short3'}, stages);
    const out = outputPaths(TOPIC, 'en', 'final', 'short3');
    expect(result.video).toBe(out.video);
    expect(result.verify.ok).toBe(true);
    expect(failed(result.verify)).toEqual([]);
    // Deep: the run decoded every frame and measured the sound.
    expect(result.verify.checks.map((check) => check.name)).toEqual(expect.arrayContaining(['length limit', 'least length', 'decoded frames', 'loudness', 'true peak', 'audio reaches the end']));
    expect(result.verify.integratedLufs).toBeGreaterThan(-15.5);
    expect(result.verify.integratedLufs).toBeLessThan(-12.5);

    // A slower voice, a longer video than the preview's: the take decided.
    const frames = rendered.at(-1)!.durationInFrames!;
    expect(frames).toBeGreaterThan(4549);
    expect(frames).toBeLessThanOrEqual(5370);
    expect(result.verify.frames).toBe(frames);
    expect(result.mix!.samples).toBe(frames * 1600);
    const captions = fs.readFileSync(result.captions!, 'utf8');
    expect(captions).toContain('Why does your app crash');
    expect(captions.trimEnd().split('\n').at(-1)).toMatch(/the next one\.$/);
    // The preview made before is still there, untouched in its own folder.
    expect(fs.existsSync(outputPaths(TOPIC, 'en', 'preview', 'short3').video)).toBe(true);
  }, 300_000);
});
