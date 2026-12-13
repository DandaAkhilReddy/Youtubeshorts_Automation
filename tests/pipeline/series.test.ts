/**
 * A 3-minute storyboard is held to the opening and ending of its channel's series (`series` in src/core/validate.ts)
 * by every check of a topic's storyboard: the series of config/channel.json (brand.spokenName, brand.subscribeLine)
 * when the caller names none, as with the stage, and that of the config handed to produce and to a preview. A channel
 * without those settings holds its storyboards to the template of a 3-minute Short alone, as before.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {Issue} from '../../src/core/validate';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import type {Config} from '../../src/pipeline/config';
import {inspectStoryboard} from '../../src/pipeline/inspect';
import {PATHS, ROOT, storyboardPath} from '../../src/pipeline/paths';
import {loadStoryboard, produceShort} from '../../src/pipeline/produce';
import {checkPreviewFileOfAnyFormat, previewOf} from '../../src/pipeline/stills';
import type {LintIssue} from '../../src/video/lint';
import {TOPIC, fakeStages, scratchProject, type ScratchProject} from './project';

// What the layout finds is no business of the series: only what the validator finds is looked at here.
vi.mock('../../src/video/lint', () => ({lintStoryboard: vi.fn((): Issue[] => []), lintIssues: vi.fn((): LintIssue[] => [])}));

const read = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')));
/** A 3-minute storyboard older than the series: its subscribe line, next scene and outro are its own. */
const fixture = (): StoryboardV2 => read(`tests/fixtures/shorts3/${TOPIC}.json`);
/** Video 1, which opens and ends as the series does. */
const video1 = (): StoryboardV2 => read('content/shorts3/what-is-mcp.json');

/**
 * What is found in the narration of the scenes, as "level path": in the fixture and in video 1, only what the series
 * finds (the subscribe line, the next scene and the outro of the fixture).
 */
const SERIES_FINDINGS = ['warning scenes[4].narration.en', 'error scenes[11].narration.en', 'error scenes[11].narration.en', 'error scenes[12].narration.en', 'error scenes[12].narration.en'];
const seriesFindings = (issues: readonly Issue[]): string[] => issues.filter((issue) => /^scenes\[\d+\]\.narration\./.test(issue.path)).map((issue) => `${issue.level} ${issue.path}`);

let project: ScratchProject;
beforeEach(() => {
  project = scratchProject();
  project.config.audio.music = 'none';
  fs.mkdirSync(PATHS.shorts3, {recursive: true});
  fs.writeFileSync(storyboardPath(TOPIC, 'short3'), JSON.stringify(fixture(), null, 2));
});
afterEach(() => project.remove());

/** The channel with the owner's settings: a series. */
const asSeries = (config: Config): Config => ({...config, brand: {...config.brand, spokenName: 'Doctor Agent Chains', subscribeLine: 'If this is helping, tap subscribe.'}});

describe('a check of a 3-minute storyboard', () => {
  it("holds it to the channel's series when the caller names none, as config/channel.json has it now", () => {
    // The channel the tests are written for has neither setting: no series, and the fixture passes as it did.
    expect(inspectStoryboard(fixture(), ['en'], {format: 'short3'}).issues).toEqual([]);
    project.writeConfig(asSeries(project.config));
    const held = inspectStoryboard(fixture(), ['en'], {format: 'short3'});
    expect(held.ok).toBe(false);
    expect(seriesFindings(held.issues)).toEqual(SERIES_FINDINGS);
    // Video 1 ends as the series does.
    const first = inspectStoryboard(video1(), ['en'], {format: 'short3'});
    expect(first.ok).toBe(true);
    expect(seriesFindings(first.issues)).toEqual([]);
  });

  it('holds it to the series a caller names, whatever the channel says', () => {
    project.writeConfig(asSeries(project.config));
    expect(inspectStoryboard(fixture(), ['en'], {format: 'short3', series: {}}).ok).toBe(true);
    project.writeConfig(project.config);
    expect(seriesFindings(inspectStoryboard(fixture(), ['en'], {format: 'short3', series: asSeries(project.config).brand}).issues)).toEqual(SERIES_FINDINGS);
  });

  it('holds a 59-second storyboard to none of it', () => {
    project.writeConfig(asSeries(project.config));
    const short = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'storyboards', `${TOPIC}.json`), 'utf8'));
    expect(inspectStoryboard(short, ['en']).issues).toEqual(inspectStoryboard(short, ['en'], {series: {}}).issues);
  });
});

describe('produce and a preview', () => {
  const OUTRO = /scenes\[12\]\.narration\.en: the outro opens with "That was load balancing in three minutes\."/;

  it('refuse a storyboard the series of the config they are handed does not pass, before anything is voiced', async () => {
    // The file says one thing and the config handed over another: what is handed over is the channel they make for.
    const series = asSeries(project.config);
    const {stages, calls} = fakeStages();
    await expect(produceShort({topicId: TOPIC, language: 'en', config: series, voice: 'tts', format: 'short3'}, stages)).rejects.toThrow(OUTRO);
    expect(calls).toEqual([]);
    expect(() => previewOf(TOPIC, 'en', series, {episode: 1, format: 'short3'})).toThrow(OUTRO);
    // Handed the channel without the settings, both go ahead.
    expect(previewOf(TOPIC, 'en', project.config, {episode: 1, format: 'short3'}).storyboard.topicId).toBe(TOPIC);
  });

  it('the loader the daily and weekly runs share takes the channel\'s series too', () => {
    expect(loadStoryboard(TOPIC, ['en'], {format: 'short3'}).storyboard.topicId).toBe(TOPIC);
    project.writeConfig(asSeries(project.config));
    expect(() => loadStoryboard(TOPIC, ['en'], {format: 'short3'})).toThrow(OUTRO);
  });

  it('leave a file drawn by scripts/stills.ts, which need not be one of the channel\'s videos, to the template alone', () => {
    expect(checkPreviewFileOfAnyFormat(fixture(), 'en', asSeries(project.config)).ok).toBe(true);
  });
});
