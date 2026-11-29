/**
 * What a produce run leaves on disk, and what that allows to be uploaded.
 * The heavy stages are stand-ins, so these run in milliseconds.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {narrationFingerprint} from '../../src/pipeline/inspect';
import {unpublishableReason} from '../../src/pipeline/daily';
import {outputPaths} from '../../src/pipeline/paths';
import {loadStoryboard, produceShort, sha256File, type ProduceReport} from '../../src/pipeline/produce';
import {TOPIC, fakeStages, onlyLanguages, sampleStoryboard, scratchProject, snapshot, type ScratchProject} from './project';

let project: ScratchProject;

beforeEach(() => {
  project = scratchProject();
  // The generated music bed takes seconds to synthesise and is beside the point here; tests/integration covers it.
  project.config.audio.music = 'none';
  project.writeStoryboard(sampleStoryboard());
});
afterEach(() => project.remove());

const produce = (voice: 'tts' | 'cached' | 'silent', stages = fakeStages().stages) => produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice}, stages);

describe('a narrated run', () => {
  it('records which storyboard and which file it made, and that is what makes the video uploadable', async () => {
    const result = await produce('cached');
    const out = outputPaths(TOPIC, 'hi');
    expect(result.video).toBe(out.video);
    expect(result.captions).toBe(out.captions);

    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    expect(report.verify.ok).toBe(true);
    expect(report.narration).not.toBeNull();
    expect(report.storyboardSha256).toBe(loadStoryboard(TOPIC, project.config.languages).sha256);
    expect(report.videoSha256).toBe(sha256File(out.video));
    expect(unpublishableReason(TOPIC, 'hi')).toBeNull();
  });

  it('saves the timing together with the narration it was measured from', async () => {
    await produce('cached');
    const saved = JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'hi').timing, 'utf8')) as {timing: {source: string}; narrationSha256: string};
    expect(saved.timing.source).toBe('tts');
    expect(saved.narrationSha256).toBe(narrationFingerprint(sampleStoryboard(), 'hi'));
  });

  it('leaves nothing uploadable when it fails at the voice, even though an earlier run had succeeded', async () => {
    await produce('cached');
    const out = outputPaths(TOPIC, 'hi');
    const failing = fakeStages().stages;
    failing.narrate = async () => {
      throw new Error('No recorded take matches this Hindi narration');
    };

    await expect(produce('cached', failing)).rejects.toThrow(/No recorded take/);

    expect(fs.existsSync(out.video)).toBe(false);
    expect(fs.existsSync(out.captions)).toBe(false);
    expect(fs.existsSync(out.report)).toBe(false);
    expect(unpublishableReason(TOPIC, 'hi')).toMatch(/no finished video/);
  });

  it('finds out that the music cannot be used before the voice is paid for', async () => {
    const bed = path.join(project.root, 'bed.mp3');
    fs.writeFileSync(bed, 'not audio');
    project.config.audio.music = bed;
    const {stages, calls} = fakeStages();
    stages.checkMusic = async (file) => {
      calls.push(`music ${path.basename(file)}`);
      throw new Error(`The music file "${file}" has no audio stream.`);
    };

    await expect(produce('tts', stages)).rejects.toThrow(/no audio stream/);

    expect(calls).toEqual(['music bed.mp3']);
  });

  it('checks a usable music file once, before the voice', async () => {
    const bed = path.join(project.root, 'bed.mp3');
    fs.writeFileSync(bed, 'stands in for audio');
    project.config.audio.music = bed;
    const {stages, calls} = fakeStages();

    await produce('tts', stages);

    expect(calls.slice(0, 2)).toEqual(['music', 'narrate hi']);
  });

  it('leaves nothing uploadable when the render fails', async () => {
    await produce('cached');
    const failing = fakeStages().stages;
    failing.renderShort = async () => {
      throw new Error('the browser crashed');
    };
    await expect(produce('cached', failing)).rejects.toThrow(/browser crashed/);
    expect(unpublishableReason(TOPIC, 'hi')).not.toBeNull();
    expect(fs.existsSync(outputPaths(TOPIC, 'hi').report)).toBe(false);
  });

  it('removes the old video before the storyboard is even read, so an invalid storyboard cannot keep one alive', async () => {
    await produce('cached');
    fs.writeFileSync(path.join(project.root, 'content', 'storyboards', `${TOPIC}.json`), '{"schemaVersion": 1}');
    await expect(produce('cached')).rejects.toThrow(/invalid/);
    expect(fs.existsSync(outputPaths(TOPIC, 'hi').video)).toBe(false);
  });

  it('keeps a video that fails verification from being uploaded', async () => {
    const failing = fakeStages().stages;
    failing.verifyShort = async (file) => ({ok: false, file, checks: [{name: 'video frames', ok: false, expected: '1770', actual: '1769'}], durationSeconds: 58.967, frames: 1769, integratedLufs: null, truePeakDb: null});
    await expect(produce('cached', failing)).rejects.toThrow(/failed verification/);
    expect(unpublishableReason(TOPIC, 'hi')).toMatch(/did not pass verification/);
  });
});

describe('a run without a voice', () => {
  it('writes a preview in a folder of its own and reports that file', async () => {
    const {stages, calls} = fakeStages();
    const result = await produce('silent', stages);
    const preview = outputPaths(TOPIC, 'hi', 'preview');
    expect(result.video).toBe(preview.video);
    expect(path.dirname(result.video)).toBe(path.join(project.root, 'out', TOPIC, 'hi', 'preview'));
    expect(result.captions).toBeNull();
    expect(result.narration).toBeNull();
    expect(calls).not.toContain('narrate hi');
    expect(fs.existsSync(preview.report)).toBe(true);
  });

  it('cannot be uploaded: the upload only ever looks at the narrated video', async () => {
    await produce('silent');
    expect(fs.existsSync(outputPaths(TOPIC, 'hi').video)).toBe(false);
    expect(unpublishableReason(TOPIC, 'hi')).toMatch(/no finished video/);
  });

  it('does not touch the narrated video, its captions, its timing or its report', async () => {
    await produce('cached');
    const dir = outputPaths(TOPIC, 'hi').dir;
    const insidePreview = (relative: string): boolean => relative.split(path.sep)[0] === 'preview';
    const before = snapshot(dir, insidePreview);
    expect(Object.keys(before).sort()).toEqual([`${TOPIC}-hi.mp4`, `${TOPIC}-hi.srt`, 'mix.wav', 'props.json', 'report.json', 'timing.json', 'video-silent.mp4', 'voice.wav']);

    await produce('silent');

    expect(snapshot(dir, insidePreview)).toEqual(before);
    expect(unpublishableReason(TOPIC, 'hi')).toBeNull();
  });
});

describe('loadStoryboard', () => {
  it('loads a storyboard that lacks configured languages and says which', () => {
    project.writeStoryboard(onlyLanguages(sampleStoryboard(), ['en']));
    const loaded = loadStoryboard(TOPIC, ['en', 'hi', 'te']);
    expect(loaded.missingLanguages).toEqual(['hi', 'te']);
    expect(loaded.warnings.join('\n')).toMatch(/Not ready for the daily job.*Hindi, Telugu/);
  });

  it('has nothing to say about a complete storyboard', () => {
    expect(loadStoryboard(TOPIC, ['en', 'hi', 'te']).missingLanguages).toEqual([]);
  });

  it('names the missing language when asked to produce it', async () => {
    project.writeStoryboard(onlyLanguages(sampleStoryboard(), ['en']));
    await expect(produce('silent')).rejects.toThrow(/no Hindi narration/);
  });
});
