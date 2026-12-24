/**
 * A 3-minute storyboard is held to the template of its channel's series (`series` in src/core/validate.ts) by every
 * check of a topic's storyboard: the series of config/channel.json (brand.spokenName, brand.hookLine,
 * brand.subscribeLine, brand.outroAsk) when the caller names none, as with the stage, and that of the config handed to produce and to a
 * preview; to the question the episode before left open, as content/lessons.json and content/shorts3 have it; and to
 * what comes after it, as content/lessons.json has it, which its outro names. A channel without those settings holds
 * its storyboards to the template of a 3-minute Short alone, as before.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {Issue} from '../../src/core/validate';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import type {Config} from '../../src/pipeline/config';
import {inspectStoryboard, type InspectOptions} from '../../src/pipeline/inspect';
import {PATHS, ROOT, storyboardPath} from '../../src/pipeline/paths';
import {loadStoryboard, produceShort} from '../../src/pipeline/produce';
import {checkPreviewFileOfAnyFormat, previewOf} from '../../src/pipeline/stills';
import type {LintIssue} from '../../src/video/lint';
import {TOPIC, fakeStages, scratchProject, type ScratchProject} from './project';

// What the layout finds is no business of the series: only what the validator finds is looked at here.
vi.mock('../../src/video/lint', () => ({lintStoryboard: vi.fn((): Issue[] => []), lintIssues: vi.fn((): LintIssue[] => [])}));

const read = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')));
/** A 3-minute storyboard older than the series: its hook, its agenda, its part lines, its recap, its subscribe line, next scene and outro are its own. */
const fixture = (): StoryboardV2 => read(`tests/fixtures/shorts3/${TOPIC}.json`);
/** Video 1 remade on the template, which passes it with nothing to say. */
const video1 = (): StoryboardV2 => read('tests/fixtures/shorts3/the-template.json');

/**
 * What is found in the narration of the scenes, as "level path": in the fixture and in video 1, only what the series
 * finds (in the fixture: its hook, its agenda, its part lines, its long sentences, its recap, its subscribe line, its
 * next scene and its outro).
 */
const SERIES_FINDINGS = [
  'error scenes[4].narration.en',
  'error scenes[11].narration.en',
  'error scenes[11].narration.en',
  'error scenes[12].narration.en',
  'error scenes[0].narration.en',
  'error scenes[0].narration.en',
  'error scenes[0].narration.en',
  'warning scenes[0].narration.en',
  'error scenes[12].narration.en',
  'error scenes[12].narration.en',
  'error scenes[1].narration.en',
  'error scenes[1].narration.en',
  'error scenes[2].narration.en',
  'warning scenes[3].narration.en',
  'error scenes[5].narration.en',
  'warning scenes[5].narration.en',
  'warning scenes[6].narration.en',
  'warning scenes[7].narration.en',
  'error scenes[8].narration.en',
  'error scenes[10].narration.en',
  'warning scenes[11].narration.en',
  'warning scenes[12].narration.en',
];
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
const asSeries = (config: Config): Config => ({
  ...config,
  brand: {...config.brand, spokenName: 'Akhil Reddy Danda', hookLine: "Want to know how? Here's how.", subscribeLine: 'If this is helping, tap subscribe.', outroAsk: 'Want to know?'},
});
/**
 * And the owner's English voice as config/channel.json plays it (0.98 as recorded, 1.05 while it teaches, its ending as
 * recorded), which video 1 remade is written for: its budget is held by how that voice's takes played (21 December
 * 2026), and a stock voice at the language's rate says it in too long a video. The older fixture is written for a stock
 * voice.
 */
const asOwners = (config: Config): Config => ({
  ...asSeries(config),
  voice: {...config.voice, voices: {...config.voice.voices, en: {...config.voice.voices.en!, pace: 0.98, tempo: 1.05, endingTempo: 1}}},
});

describe('a check of a 3-minute storyboard', () => {
  it("holds it to the channel's series when the caller names none, as config/channel.json has it now", () => {
    // The channel the tests are written for has neither setting: no series, and the fixture passes as it did.
    expect(inspectStoryboard(fixture(), ['en'], {format: 'short3'}).issues).toEqual([]);
    project.writeConfig(asSeries(project.config));
    const held = inspectStoryboard(fixture(), ['en'], {format: 'short3'});
    expect(held.ok).toBe(false);
    expect(seriesFindings(held.issues)).toEqual(SERIES_FINDINGS);
    // Video 1 remade follows the template, read by the owner's voice.
    project.writeConfig(asOwners(project.config));
    const first = inspectStoryboard(video1(), ['en'], {format: 'short3'});
    expect(first.ok).toBe(true);
    expect(first.issues).toEqual([]);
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

describe('the question the episode before left open', () => {
  const ASK_BACK = /^warning: the hook's question shares no word with the question the episode before left open/;
  const askedBack = (board: StoryboardV2): string[] =>
    inspectStoryboard(board, ['en'], {format: 'short3'}).issues.filter((issue) => issue.path === 'scenes[0].narration.en').map((issue) => `${issue.level}: ${issue.message}`).filter((line) => ASK_BACK.test(line));
  /** Video 1 remade, as the episode before, its next scene saying `next`. */
  const writeBefore = (next: string): void => {
    const before = video1();
    const at = before.scenes.findIndex((scene) => scene.role === 'next');
    before.scenes[at]!.narration.en = next;
    fs.writeFileSync(storyboardPath(before.topicId, 'short3'), JSON.stringify(before));
  };

  it('is read from content/lessons.json and the storyboard of the topic before, for the hook to ask back', () => {
    project.writeConfig(asOwners(project.config));
    const second = {...video1(), topicId: 'second-topic'};
    // No lessons: no episode before.
    writeBefore('Send two calls at once: which result is which?');
    expect(askedBack(second)).toEqual([]);
    fs.writeFileSync(PATHS.lessons, JSON.stringify({lessons: [{id: 'day-one', title: 'Day one', topics: ['what-is-mcp', 'second-topic', 'third-topic']}]}));
    // The episode before left open a question the hook shares no word with.
    expect(askedBack(second)).toEqual([
      'warning: the hook\'s question shares no word with the question the episode before left open ("Send two calls at once: which result is which?"): ask that question back, as if for the first time.',
    ]);
    // One it shares a word with ("order"), cue markers and all.
    writeBefore('{srv}The server found order forty two, but never saw your whole chat. {how}How?');
    expect(askedBack(second)).toEqual([]);
    // The first episode has none, nor has a topic no lesson lists, nor one whose episode before has no storyboard yet.
    writeBefore('Send two calls at once: which result is which?');
    expect(askedBack(video1())).toEqual([]);
    expect(askedBack({...video1(), topicId: 'not-in-a-lesson'})).toEqual([]);
    expect(askedBack({...video1(), topicId: 'third-topic'})).toEqual([]);
    // A caller may name it, as for the series. Video 1 was handed over before the day line, which a caller names the same
    // way: of no day, it is asked none.
    expect(inspectStoryboard(second, ['en'], {format: 'short3', previousNext: () => undefined, day: () => undefined}).issues).toEqual([]);
    // Of the plan's day one, it is told it does not say its day.
    expect(inspectStoryboard(second, ['en'], {format: 'short3', previousNext: () => undefined}).issues.map((issue) => `${issue.level} ${issue.path}: ${issue.message}`)).toEqual([
      'error scenes[0].narration.en: the hook does not say which day of the series this is: this video is in day 1 of content/lessons.json. Right after the hook\'s question, say the day line: "Day one of learning AI, from zero to hero."',
    ]);
  });
});

describe('what comes after a video in the plan of the series', () => {
  const PLAN = /^error: the outro names "[^"]+", but this is the last video of its day in content\/lessons\.json, and the next video starts the next lesson: the series names it by that lesson's title, "Watch the next video: Day two\."$/;
  /** What the check of a topic's storyboard finds in its outro. */
  const outroFindings = (board: StoryboardV2, options: Pick<InspectOptions<'short3'>, 'comesNext'> = {}): string[] => {
    const at = `scenes[${board.scenes.findIndex((scene) => scene.role === 'outro')}].narration.en`;
    return inspectStoryboard(board, ['en'], {format: 'short3', ...options}).issues.filter((issue) => issue.path === at).map((issue) => `${issue.level}: ${issue.message}`);
  };

  it('is read from content/lessons.json, for the outro to name, and a caller may name it', () => {
    project.writeConfig(asSeries(project.config));
    // Video 1 remade, whose outro names the next video, as the last video of a day.
    const last = {...video1(), topicId: 'third-topic'};
    // No lessons: nothing is known to come next.
    expect(outroFindings(last)).toEqual([]);
    const days = [
      {id: 'day-one', title: 'Day one', topics: ['what-is-mcp', 'second-topic', 'third-topic']},
      {id: 'day-two', title: 'Day two', topics: ['fourth-topic', 'fifth-topic', 'sixth-topic']},
    ];
    fs.writeFileSync(PATHS.lessons, JSON.stringify({lessons: days}));
    expect(outroFindings(last)).toEqual([expect.stringMatching(PLAN)]);
    expect(outroFindings(video1())).toEqual([]);
    // A caller may name it, as for the series.
    expect(outroFindings(last, {comesNext: () => undefined})).toEqual([]);
    expect(outroFindings(video1(), {comesNext: () => ({kind: 'lesson', title: 'Day two'})})).toEqual([expect.stringMatching(PLAN)]);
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
