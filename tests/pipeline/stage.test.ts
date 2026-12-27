/**
 * Every check of a storyboard lays it out on the stage its video is drawn on. That is the channel's, from
 * config/channel.json, shorter when the channel burns captions in, unless the caller makes something else, such
 * as a sample with captions. The daily and weekly jobs, the command line, the MCP tools and the script writer's
 * review name no stage and get the channel's; produce names the stage of the video it makes.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {estimateTiming} from '../../src/core/timing';
import type {Issue} from '../../src/core/validate';
import {inspectStoryboard, storyboardStatus, takeOnlyIssues} from '../../src/pipeline/inspect';
import {reviewStoryboard} from '../../src/llm/review';
import {loadStoryboard, produceShort, type ProduceOptions} from '../../src/pipeline/produce';
import {previewOf, stills} from '../../src/pipeline/stills';
import {lintIssues, lintStoryboard, type LintIssue} from '../../src/video/lint';
import {samePicture} from '../../src/video/scenes/carry';
import {STAGE, STAGE_WITH_CAPTIONS, type Rect} from '../../src/video/theme';
import {TOPIC, fakeStages, sampleStoryboard, scratchProject, type ScratchProject} from './project';

// What the layout finds does not matter here, only the stage it is asked to lay the storyboard out on. Its findings
// come from lintStoryboard, or from lintIssues where the fact and the advice are compared (what only a take shows).
vi.mock('../../src/video/lint', () => ({lintStoryboard: vi.fn((): Issue[] => []), lintIssues: vi.fn((): LintIssue[] => [])}));
// Whether a scene carries the picture of the one before on is decided as always; only the stage it is asked about is recorded.
vi.mock('../../src/video/scenes/carry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/video/scenes/carry')>();
  return {...actual, samePicture: vi.fn(actual.samePicture)};
});

const ALL = ['en', 'hi', 'te'] as const;
let project: ScratchProject;

/** The two ways the layout is checked. */
const layoutChecks = () => [vi.mocked(lintStoryboard), vi.mocked(lintIssues)] as const;

beforeEach(() => {
  project = scratchProject();
  project.writeStoryboard(sampleStoryboard());
  for (const check of layoutChecks()) check.mockClear();
});
afterEach(() => project.remove());

/** The channel's choice, written to its config/channel.json as the owner would write it. */
const burnCaptions = (on: boolean): void => {
  project.config.brand.burnCaptions = on;
  project.writeConfig(project.config);
};

/** The stage of every layout check since the last look, in the order they were made. */
const stagesUsed = (): Array<Rect | undefined> => {
  const calls = layoutChecks().flatMap((check) => check.mock.calls.map((call, index) => ({order: check.mock.invocationCallOrder[index]!, stage: call[1]?.stage})));
  for (const check of layoutChecks()) check.mockClear();
  return calls.sort((a, b) => a.order - b.order).map((call) => call.stage);
};

describe('a check of a storyboard', () => {
  for (const on of [false, true]) {
    const stage = on ? STAGE_WITH_CAPTIONS : STAGE;
    it(`is laid out on the channel's stage when it names none: the ${on ? 'shorter one when the channel burns captions in' : 'full one when it does not'}`, () => {
      burnCaptions(on);
      inspectStoryboard(sampleStoryboard(), ALL);
      expect(stagesUsed()).toEqual([stage]);
      takeOnlyIssues(sampleStoryboard(), estimateTiming(sampleStoryboard(), 'hi'));
      expect(stagesUsed()).toEqual([stage, stage]);
      // What the daily and weekly jobs, the command line and the MCP tools call with a topic.
      loadStoryboard(TOPIC, ALL);
      expect(stagesUsed()).toEqual([stage]);
      storyboardStatus(TOPIC, ALL);
      expect(stagesUsed()).toEqual([stage]);
    });
  }

  it('is laid out on the stage it names, whatever the channel says', () => {
    burnCaptions(false);
    inspectStoryboard(sampleStoryboard(), ALL, {stage: STAGE_WITH_CAPTIONS});
    takeOnlyIssues(sampleStoryboard(), estimateTiming(sampleStoryboard(), 'hi'), {stage: STAGE_WITH_CAPTIONS});
    loadStoryboard(TOPIC, ALL, {stage: STAGE_WITH_CAPTIONS});
    storyboardStatus(TOPIC, ALL, {stage: STAGE_WITH_CAPTIONS});
    expect(stagesUsed()).toEqual(Array(5).fill(STAGE_WITH_CAPTIONS));
    burnCaptions(true);
    inspectStoryboard(sampleStoryboard(), ALL, {stage: STAGE});
    expect(stagesUsed()).toEqual([STAGE]);
  });
});

describe('produce', () => {
  const produce = (options: Partial<ProduceOptions>) => produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice: 'cached', ...options}, fakeStages().stages);

  it('lays a sample with captions out on the shorter stage: the storyboard, and what only the recorded take shows', async () => {
    burnCaptions(false);
    await produce({sample: 'sketch', captions: true});
    expect(stagesUsed()).toEqual([STAGE_WITH_CAPTIONS, STAGE_WITH_CAPTIONS, STAGE_WITH_CAPTIONS]);
    // The same sample without captions is drawn on the channel's stage.
    await produce({sample: 'sketch'});
    expect(stagesUsed()).toEqual([STAGE, STAGE, STAGE]);
  });

  it("lays the channel's own video out on the channel's stage", async () => {
    for (const on of [false, true]) {
      burnCaptions(on);
      await produce({});
      const stage = on ? STAGE_WITH_CAPTIONS : STAGE;
      expect(stagesUsed(), `burnCaptions ${on}`).toEqual([stage, stage, stage]);
    }
  });
});

describe('a preview (stills, preview_frames)', () => {
  it('is checked on the stage it is drawn on: the channel\'s, or the shorter one when it is drawn with captions', () => {
    burnCaptions(false);
    previewOf(TOPIC, 'hi', project.config, {episode: 1});
    expect(stagesUsed()).toEqual([STAGE]);
    // stills --captions, whatever the channel says.
    previewOf(TOPIC, 'hi', project.config, {captions: true, episode: 1});
    expect(stagesUsed()).toEqual([STAGE_WITH_CAPTIONS]);
    previewOf(TOPIC, 'hi', project.config, {template: 'paper', episode: 1});
    expect(stagesUsed()).toEqual([STAGE]);
    burnCaptions(true);
    previewOf(TOPIC, 'hi', project.config, {episode: 1});
    expect(stagesUsed()).toEqual([STAGE_WITH_CAPTIONS]);
  });

  it('is checked on the shorter stage when the stills command is given --captions, and on the channel\'s without', async () => {
    burnCaptions(false);
    const deps = {renderStills: async () => [], log: () => undefined};
    // The options as the command line parses them.
    await stills(TOPIC, {language: 'hi', captions: true}, project.config, 1, deps);
    expect(stagesUsed()).toEqual([STAGE_WITH_CAPTIONS]);
    await stills(TOPIC, {language: 'hi'}, project.config, 1, deps);
    expect(stagesUsed()).toEqual([STAGE]);
  });
});

describe("the script writer's review", () => {
  const stagesAsked = (): Array<Rect | undefined> => {
    const stages = vi.mocked(samePicture).mock.calls.map((call) => call[2]);
    vi.mocked(samePicture).mockClear();
    return [...new Set(stages)];
  };

  it("decides on the channel's stage whether a scene carries the picture before it on, unless it is given one", () => {
    vi.mocked(samePicture).mockClear();
    for (const on of [false, true]) {
      burnCaptions(on);
      reviewStoryboard(sampleStoryboard(), {languages: ALL});
      expect(stagesAsked(), `burnCaptions ${on}`).toEqual([on ? STAGE_WITH_CAPTIONS : STAGE]);
    }
    reviewStoryboard(sampleStoryboard(), {languages: ALL, stage: STAGE});
    expect(stagesAsked()).toEqual([STAGE]);
  });
});
