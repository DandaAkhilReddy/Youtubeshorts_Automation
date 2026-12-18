/**
 * The channel's cast, seen before it is turned on: `stills --cast` and `produce --cast` draw a 3-minute Short with the
 * cast whatever config/channel.json says, as a sample in a folder of its own that is never uploaded, never paying for
 * a voice and never for a 59-second Short; with burned-in captions, on the band the cast stands behind. The run
 * records the cast it drew.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {writeWav} from '../../src/audio/pcm';
import {CAST_DESIGN_IDS} from '../../src/core/brand';
import {SAMPLE_RATE} from '../../src/core/constants';
import type {RenderProps} from '../../src/core/resolve';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {PATHS, ROOT, outputPaths, storyboardPath} from '../../src/pipeline/paths';
import {produceShort, type ProduceReport, type ProduceStages} from '../../src/pipeline/produce';
import {previewOf} from '../../src/pipeline/stills';
import {decodeLevels} from '../../src/video/cast/lipsync';
import {CAST_CAPTION_BAND, CAST_CAPTIONS, STAGE, STAGE_WITH_CAST, captionsFor} from '../../src/video/theme';
import {TOPIC, fakeStages, sampleStoryboard, scratchProject, type ScratchProject} from './project';

const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'shorts3', `${TOPIC}.json`);
const DESIGN = CAST_DESIGN_IDS[0];
let project: ScratchProject;

beforeEach(() => {
  project = scratchProject();
  project.config.audio.music = 'none';
  project.writeStoryboard(sampleStoryboard());
  const long: StoryboardV2 = storyboardV2Schema.parse(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));
  fs.mkdirSync(PATHS.shorts3, {recursive: true});
  fs.writeFileSync(storyboardPath(long.topicId, 'short3'), `${JSON.stringify(long, null, 2)}\n`);
});
afterEach(() => project.remove());

/** Stand-in stages whose take is a real voice track (a tone from 1 s to 2 s), and which keep the props handed to the render. */
function stages(): {stages: ProduceStages; rendered: RenderProps[]} {
  const fake = fakeStages().stages;
  const rendered: RenderProps[] = [];
  return {
    rendered,
    stages: {
      ...fake,
      narrate: async (options) => {
        const result = await fake.narrate(options);
        const samples = new Float32Array(SAMPLE_RATE * 3);
        for (let i = SAMPLE_RATE; i < 2 * SAMPLE_RATE; i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE);
        writeWav(options.outputFile, [samples]);
        return result;
      },
      renderShort: async (props, output, options) => {
        rendered.push(props);
        return fake.renderShort(props, output, options);
      },
    },
  };
}

const produce = (options: {voice: 'tts' | 'cached' | 'silent'; format?: 'short3'; cast?: typeof DESIGN; captions?: boolean; sample?: 'sketch'}, run = stages()) =>
  produceShort({topicId: TOPIC, language: 'en', config: project.config, format: 'short3', sample: 'sketch', ...options}, run.stages);

describe('produce --cast', () => {
  it('makes a sample with the cast in a folder of its own, its mouth timed by the words and by the recorded voice', async () => {
    const run = stages();
    const result = await produce({voice: 'cached', cast: DESIGN}, run);
    const out = outputPaths(TOPIC, 'en', {sample: 'sketch', cast: DESIGN}, 'short3');
    expect(result.video).toBe(out.video);
    expect(path.relative(path.join(project.root, 'out', TOPIC, 'en'), out.dir)).toBe(path.join('short3', 'templates', `sketch-cast-${DESIGN}`));
    const props = run.rendered[0]!;
    expect(props.brand.cast).toEqual({design: DESIGN});
    expect(props.speech!.length).toBeGreaterThan(100);
    // One loudness a frame, loud only while the tone sounds.
    const levels = decodeLevels(props.speechLevels!);
    expect(levels[15]!).toBeLessThan(-80);
    expect(levels[45]!).toBeGreaterThan(-20);
    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    expect(report.cast).toBe(DESIGN);
  });

  it('times the mouth from the words alone without a voice', async () => {
    const run = stages();
    await produce({voice: 'silent', cast: DESIGN}, run);
    expect(run.rendered[0]!.speech!.length).toBeGreaterThan(100);
    expect(run.rendered[0]!.speechLevels).toBeUndefined();
  });

  it('records that a video without the cast has none, and hands it no words', async () => {
    const run = stages();
    const result = await produceShort({topicId: TOPIC, language: 'en', config: project.config, format: 'short3', voice: 'cached'}, run.stages);
    expect(run.rendered[0]!.speech).toBeUndefined();
    expect(run.rendered[0]!.speechLevels).toBeUndefined();
    const report = JSON.parse(fs.readFileSync(path.join(path.dirname(result.video), 'report.json'), 'utf8')) as ProduceReport;
    expect(report.cast).toBeNull();
  });

  it('draws the captions with the cast, on the band at the bottom of its lane, on the stage of the cast', async () => {
    const run = stages();
    await produce({voice: 'cached', cast: DESIGN, captions: true}, run);
    const props = run.rendered[0]!;
    expect(props.brand.burnCaptions).toBe(true);
    expect(props.captions.length).toBeGreaterThan(10);
    expect(captionsFor(props.brand, props.format)).toEqual({box: CAST_CAPTIONS, backing: CAST_CAPTION_BAND});
  });

  it('is refused for a voice-over to pay for, for a 59-second Short, and for the channel\'s own video', async () => {
    await expect(produce({voice: 'tts', cast: DESIGN})).rejects.toThrow(/never pays for a voice-over/);
    await expect(produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'cached', sample: 'sketch', cast: DESIGN}, stages().stages)).rejects.toThrow(/3-minute Shorts only/);
    await expect(produceShort({topicId: TOPIC, language: 'en', config: project.config, format: 'short3', voice: 'cached', cast: DESIGN}, stages().stages)).rejects.toThrow(/sample only/);
  });
});

describe('stills --cast', () => {
  it('draws a 3-minute Short with the cast on the shorter stage, into the sample\'s own folder', () => {
    const preview = previewOf(TOPIC, 'en', project.config, {episode: 1, format: 'short3', cast: DESIGN});
    expect(preview.stage).toBe(STAGE_WITH_CAST);
    expect(preview.props.brand.cast).toEqual({design: DESIGN});
    // Every word of the timing the preview is drawn with: the video runs a tail past the last of them.
    expect(preview.props.speech).toEqual(preview.timing.scenes.flatMap((scene) => scene.words));
    expect(preview.folder).toBe(outputPaths(TOPIC, 'en', {sample: project.config.brand.template, cast: DESIGN}, 'short3').stills);
    // Without it, the channel's own stage and folder.
    const plain = previewOf(TOPIC, 'en', project.config, {episode: 1, format: 'short3'});
    expect(plain.stage).toBe(STAGE);
    expect(plain.props.speech).toBeUndefined();
  });

  it('keeps the stage of the cast with captions, and is refused for a 59-second Short', () => {
    expect(previewOf(TOPIC, 'en', project.config, {episode: 1, format: 'short3', cast: DESIGN, captions: true}).stage).toBe(STAGE_WITH_CAST);
    expect(() => previewOf(TOPIC, 'en', project.config, {episode: 1, cast: DESIGN})).toThrow(/3-minute Shorts only/);
  });
});
