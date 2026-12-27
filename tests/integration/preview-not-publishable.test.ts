/**
 * A preview without a voice, mixed with the default music bed, is a well-formed
 * 59-second file at the right loudness: the verifier cannot tell it from a
 * narrated video. This runs the real mix, mux and verification (ffmpeg, with a
 * generated picture and voice; no browser, no network, no credits) to show that
 * such a file still cannot be uploaded, and that making one leaves the narrated
 * video as it was.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {writeWav} from '../../src/audio/pcm';
import {SAMPLE_RATE, TOTAL_FRAMES, TOTAL_SAMPLES} from '../../src/core/constants';
import {estimateTiming} from '../../src/core/timing';
import {publishShort, unpublishableReason, type PublishDeps} from '../../src/pipeline/daily';
import {outputPaths} from '../../src/pipeline/paths';
import {produceShort, type ProduceStages} from '../../src/pipeline/produce';
import {loadLedger} from '../../src/pipeline/topics';
import {verifyShort} from '../../src/render/verify';
import {NARRATION_STATS, TOPIC, sampleStoryboard, scratchProject, snapshot, type ScratchProject} from '../pipeline/project';
import {NEW_VIDEO_ID, fakeYoutube} from '../youtube/fake';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

describe.skipIf(!hasFfmpeg)('a preview without a voice, with the default music bed', () => {
  let project: ScratchProject;
  let picture: string;
  let youtube: ReturnType<typeof fakeYoutube>;
  let deps: Partial<PublishDeps>;

  /** The voice and the picture are stand-ins; the mix, the mux and the verification are the real ones. */
  const stages: Partial<ProduceStages> = {
    narrate: async (options) => {
      const timing = estimateTiming(options.storyboard, options.language);
      // Speech-like: a modulated tone wherever a scene is spoken.
      const voice = new Float32Array(TOTAL_SAMPLES);
      for (const scene of timing.scenes) {
        for (let i = Math.round(scene.start * SAMPLE_RATE); i < Math.round(scene.end * SAMPLE_RATE); i++) {
          const t = i / SAMPLE_RATE;
          voice[i] = 0.35 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t)) * Math.sin(2 * Math.PI * 180 * t);
        }
      }
      writeWav(options.outputFile, [voice]);
      return {voiceFile: options.outputFile, timing: {...timing, source: 'tts'}, stats: NARRATION_STATS, warnings: []};
    },
    renderShort: async (_props, output) => fs.copyFileSync(picture, output),
  };

  const produce = (language: 'en' | 'te', voice: 'cached' | 'silent') => produceShort({topicId: TOPIC, language, config: project.config, voice}, stages);
  const publish = (language: 'en' | 'te') => publishShort({topicId: TOPIC, language, config: project.config, privacyStatus: 'private'}, deps);

  beforeAll(() => {
    project = scratchProject();
    expect(project.config.audio.music).toBe('pad');
    project.writeStoryboard(sampleStoryboard());
    picture = path.join(project.root, 'picture.mp4');
    const made = spawnSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=0x0b1222:s=1080x1920:r=30',
      '-frames:v', String(TOTAL_FRAMES),
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      picture,
    ]);
    if (made.status !== 0) throw new Error(made.stderr.toString());
    youtube = fakeYoutube();
    deps = {env: {YT_CLIENT_ID: 'client-id', YT_CLIENT_SECRET: 'client-secret', YT_REFRESH_TOKEN_EN: 'token-en', YT_REFRESH_TOKEN_TE: 'token-te'}, youtube: youtube.deps};
  }, 120_000);

  afterAll(() => project.remove());

  it('passes every check of the verifier, which is why the verifier cannot be the only gate', async () => {
    const preview = await produce('en', 'silent');
    expect(preview.video).toBe(outputPaths(TOPIC, 'en', 'preview').video);
    const report = await verifyShort(preview.video, {deep: true});
    expect(report.checks.filter((check) => !check.ok)).toEqual([]);
    expect(report.integratedLufs).toBeGreaterThan(-17);
  }, 180_000);

  it('is refused by the upload all the same, and nothing is sent', async () => {
    expect(fs.existsSync(outputPaths(TOPIC, 'en').video)).toBe(false);
    await expect(publish('en')).rejects.toThrow(/Refusing to upload "load-balancing" in English: there is no finished video/);

    // Not even when the preview is copied to where the finished video belongs.
    const out = outputPaths(TOPIC, 'en');
    const preview = outputPaths(TOPIC, 'en', 'preview');
    fs.copyFileSync(preview.video, out.video);
    await expect(publish('en')).rejects.toThrow(/Refusing to upload/);
    fs.copyFileSync(preview.report, out.report);
    await expect(publish('en')).rejects.toThrow(/made without a voice-over/);

    expect(youtube.state.order).toEqual([]);
    expect(loadLedger().published).toEqual([]);
  }, 60_000);

  it('leaves a narrated video exactly as it was, still the one that is uploaded', async () => {
    const narrated = await produce('te', 'cached');
    const out = outputPaths(TOPIC, 'te');
    expect(narrated.video).toBe(out.video);
    expect(narrated.verify.ok).toBe(true);
    const insidePreview = (relative: string): boolean => relative.split(path.sep)[0] === 'preview';
    const before = snapshot(out.dir, insidePreview);

    await produce('te', 'silent');

    expect(snapshot(out.dir, insidePreview)).toEqual(before);
    expect(unpublishableReason(TOPIC, 'te')).toBeNull();
    const {publication} = await publish('te');
    expect(publication.videoId).toBe(NEW_VIDEO_ID);
    expect(youtube.state.videoBodies[0]).toEqual(fs.readFileSync(out.video));
    expect(youtube.state.captionBodies[0]).toEqual(fs.readFileSync(out.captions));
  }, 300_000);
});
