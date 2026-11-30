/**
 * What `stills` and the MCP tool preview_frames draw a preview frame from (src/pipeline/stills.ts): the look asked
 * for, kept apart from the channel's own frames, and the timing of the take the narration would be recorded as now.
 */
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {RenderProps} from '../../src/core/resolve';
import {outputPaths} from '../../src/pipeline/paths';
import {produceShort} from '../../src/pipeline/produce';
import {previewOf, stills, type StillsRequest} from '../../src/pipeline/stills';
import {TOPIC, fakeStages, sampleStoryboard, scratchProject, type ScratchProject} from './project';

let project: ScratchProject;

beforeEach(() => {
  project = scratchProject();
  project.config.audio.music = 'none';
  project.config.brand.burnCaptions = false;
  project.writeConfig(project.config);
  project.writeStoryboard(sampleStoryboard());
});
afterEach(() => project.remove());

describe('previewOf', () => {
  it('times a preview by the recorded take only while the narration would be recorded as that take now', async () => {
    expect(previewOf(TOPIC, 'en', project.config, {episode: 1}).reason).toMatch(/has not been voiced yet/);
    await produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'cached'}, fakeStages().stages);
    const recorded = previewOf(TOPIC, 'en', project.config, {episode: 1});
    expect(recorded.timing.source).toBe('tts');
    expect(recorded.reason).toBe('Measured from the recorded voice take of this narration.');
    // The channel gives English another voice: the next voice-over is another take, at another pace.
    project.config.voice.voices.en = {...project.config.voice.voices.en, id: 'AnotherVoiceId0000000'};
    const voiced = previewOf(TOPIC, 'en', project.config, {episode: 1});
    expect(voiced.timing.source).toBe('estimate');
    expect(voiced.reason).toMatch(/the narrator, its voice, the model or the voice settings changed after the voice take was recorded/);
  });

  it('draws the look asked for, and keeps frames in another template or with captions apart from the channel\'s own', () => {
    const own = previewOf(TOPIC, 'hi', project.config, {episode: 7});
    expect(own.props.brand).toMatchObject({template: project.config.brand.template, burnCaptions: false});
    expect(own.props.episode).toBe(7);
    expect(own.folder).toBe(outputPaths(TOPIC, 'hi').stills);
    const captioned = previewOf(TOPIC, 'hi', project.config, {captions: true, episode: 7});
    expect(captioned.props.brand.burnCaptions).toBe(true);
    expect(captioned.props.captions.length).toBeGreaterThan(0);
    expect(captioned.folder).toBe(outputPaths(TOPIC, 'hi', {sample: project.config.brand.template, captions: true}).stills);
    const paper = previewOf(TOPIC, 'hi', project.config, {template: 'paper', episode: 7});
    expect(paper.props.brand).toMatchObject({template: 'paper', burnCaptions: false});
    expect(paper.folder).toBe(outputPaths(TOPIC, 'hi', {sample: 'paper', captions: false}).stills);
  });
});

describe('the stills command', () => {
  /** What the command drew, as the renderer was handed it, and what it printed: given options as the command line parses them. */
  const run = async (request: StillsRequest) => {
    const drawn: Array<{props: RenderProps; frames: number[]; folder: string}> = [];
    const lines: string[] = [];
    const files = await stills(TOPIC, request, project.config, 3, {
      renderStills: async (props, frames, folder) => {
        drawn.push({props, frames, folder});
        return frames.map((frame) => path.join(folder, `frame-${frame}.png`));
      },
      log: (line) => lines.push(line),
    });
    expect(drawn).toHaveLength(1);
    return {...drawn[0]!, lines, files};
  };

  it('draws with burned-in captions when asked with --captions, into a folder of their own, and in the channel\'s look without', async () => {
    const captioned = await run({language: 'hi', captions: true});
    expect(captioned.props.brand).toMatchObject({template: project.config.brand.template, burnCaptions: true});
    expect(captioned.props.captions.length).toBeGreaterThan(0);
    expect(captioned.folder).toBe(outputPaths(TOPIC, 'hi', {sample: project.config.brand.template, captions: true}).stills);

    const own = await run({language: 'hi'});
    expect(own.props.brand).toMatchObject({template: project.config.brand.template, burnCaptions: false});
    expect(own.props.captions).toEqual([]);
    expect(own.props.episode).toBe(3);
    expect(own.folder).toBe(outputPaths(TOPIC, 'hi').stills);
    // By default the middle of each scene; it says where each scene is, and what the timing is.
    expect(own.frames).toEqual(own.props.scenes.map((scene) => scene.from + Math.floor(scene.durationInFrames / 2)));
    expect(own.lines.filter((line) => /^\S+ \((diagram|sequence|ring|log)\): frames \d+-\d+, steps at /.test(line))).toHaveLength(own.props.scenes.length);
    expect(own.lines.at(-1)).toMatch(/^Timing: estimate\. /);
  });

  it('draws the frames and the template it is asked for', async () => {
    const paper = await run({language: 'en', template: 'paper', frames: [0, 300]});
    expect(paper.props.brand).toMatchObject({template: 'paper', burnCaptions: false});
    expect(paper.frames).toEqual([0, 300]);
    expect(paper.folder).toBe(outputPaths(TOPIC, 'en', {sample: 'paper', captions: false}).stills);
    expect(paper.files).toEqual([0, 300].map((frame) => path.join(paper.folder, `frame-${frame}.png`)));
  });
});
