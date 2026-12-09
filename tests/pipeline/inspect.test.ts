import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {resolveStoryboard} from '../../src/core/resolve';
import {DEFAULT_BRAND} from '../../src/core/brand';
import type {Storyboard} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import type {Issue} from '../../src/core/validate';
import {formatInspection, inspectStoryboard, missingLanguagesNote, narrationFingerprint, previewTiming, storyboardStatus, type SavedTiming, type VoiceNow} from '../../src/pipeline/inspect';
import {lintStoryboard} from '../../src/video/lint';
import {TOPIC, onlyLanguages, sampleStoryboard, scratchProject, useTestChannel} from './project';

// What this file's code checks a storyboard with reads config/channel.json for the channel's pace and stage:
// the channel the tests are written for, not the owner's.
useTestChannel();

// What the layout checks find is their own business. Here they are given findings to hand over.
vi.mock('../../src/video/lint', () => ({lintStoryboard: vi.fn((): Issue[] => [])}));
const layoutFinds = (...issues: Issue[]): void => {
  vi.mocked(lintStoryboard).mockReturnValue(issues);
};
beforeEach(() => layoutFinds());

const ALL = ['en', 'hi', 'te'] as const;

describe('inspectStoryboard', () => {
  it('finds a complete storyboard ready for the daily job', () => {
    const inspection = inspectStoryboard(sampleStoryboard(), ALL);
    expect(inspection.ok).toBe(true);
    expect(inspection.missingLanguages).toEqual([]);
    expect(inspection.readyForDaily).toBe(true);
    expect(missingLanguagesNote(inspection.missingLanguages)).toBeNull();
  });

  it('accepts a storyboard that lacks configured languages, and says which and what that blocks', () => {
    const inspection = inspectStoryboard(onlyLanguages(sampleStoryboard(), ['en']), ALL);
    expect(inspection.ok).toBe(true);
    expect(inspection.storyboard).not.toBeNull();
    expect(inspection.missingLanguages).toEqual(['hi', 'te']);
    expect(inspection.readyForDaily).toBe(false);
    const text = formatInspection(inspection);
    expect(text).toContain('Not ready for the daily job');
    expect(text).toContain('Hindi, Telugu');
    expect(text).toContain('narration.hi and narration.te');
  });

  it('only counts the languages the channel publishes in', () => {
    const inspection = inspectStoryboard(onlyLanguages(sampleStoryboard(), ['en', 'te']), ['en', 'te']);
    expect(inspection.missingLanguages).toEqual([]);
    expect(inspection.readyForDaily).toBe(true);
  });

  it('treats a layout error like a validator error: the storyboard is not usable', () => {
    layoutFinds({level: 'error', path: 'scenes[0].visual.rows', message: 'does not fit'});
    const inspection = inspectStoryboard(sampleStoryboard(), ALL);
    expect(inspection.ok).toBe(false);
    expect(inspection.storyboard).toBeNull();
    expect(inspection.readyForDaily).toBe(false);
    expect(formatInspection(inspection)).toContain('ERROR scenes[0].visual.rows: does not fit');
  });

  it('passes a layout warning on next to the validator warnings without failing the storyboard', () => {
    layoutFinds({level: 'warning', path: 'scenes[1].visual.nodes[2]', message: 'label is tight'});
    const inspection = inspectStoryboard(sampleStoryboard(), ALL);
    expect(inspection.ok).toBe(true);
    expect(inspection.issues).toContainEqual({level: 'warning', path: 'scenes[1].visual.nodes[2]', message: 'label is tight'});
  });

  it('does not measure the layout of a storyboard the validator rejects', () => {
    const broken = structuredClone(sampleStoryboard()) as Storyboard & {scenes: Array<{id: string}>};
    broken.scenes[1]!.id = broken.scenes[0]!.id;
    vi.mocked(lintStoryboard).mockClear();
    const inspection = inspectStoryboard(broken, ALL);
    expect(inspection.ok).toBe(false);
    expect(lintStoryboard).not.toHaveBeenCalled();
  });

  it('says "No issues." only when there is nothing to say', () => {
    const complete = inspectStoryboard(sampleStoryboard(), ALL);
    expect(formatInspection({...complete, issues: []})).toBe('No issues.');
  });
});

describe('storyboardStatus', () => {
  it('reports what a listing needs: present, valid, and which languages are missing', () => {
    const project = scratchProject();
    try {
      expect(storyboardStatus(TOPIC, ALL)).toEqual({hasStoryboard: false, valid: null, missingLanguages: [], readyForDaily: false});
      project.writeStoryboard(onlyLanguages(sampleStoryboard(), ['en', 'hi']));
      expect(storyboardStatus(TOPIC, ALL)).toEqual({hasStoryboard: true, valid: true, missingLanguages: ['te'], readyForDaily: false});
      project.writeStoryboard(sampleStoryboard());
      expect(storyboardStatus(TOPIC, ALL)).toEqual({hasStoryboard: true, valid: true, missingLanguages: [], readyForDaily: true});
      fs.writeFileSync(path.join(project.root, 'content', 'storyboards', `${TOPIC}.json`), '{not json');
      expect(storyboardStatus(TOPIC, ALL)).toEqual({hasStoryboard: true, valid: false, missingLanguages: [], readyForDaily: false});
    } finally {
      project.remove();
    }
  });

  it('agrees with validate about a narrator the config cannot voice: invalid until the language is published, then a warning only', () => {
    const project = scratchProject();
    try {
      project.writeStoryboard({...sampleStoryboard(), persona: {en: 'ghost'}});
      expect(storyboardStatus(TOPIC, ALL)).toEqual({hasStoryboard: true, valid: false, missingLanguages: [], readyForDaily: false});
      fs.writeFileSync(
        path.join(project.root, 'content', 'ledger.json'),
        JSON.stringify({published: [{topicId: TOPIC, language: 'en', videoId: 'v1', url: 'https://youtu.be/v1', channelId: null, privacyStatus: 'private', publishedAt: '2026-11-01T12:00:00Z'}]}),
      );
      expect(storyboardStatus(TOPIC, ALL)).toEqual({hasStoryboard: true, valid: true, missingLanguages: [], readyForDaily: true});
    } finally {
      project.remove();
    }
  });
});

describe('previewTiming', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-timing-'));
  const file = path.join(dir, 'timing.json');
  afterEach(() => fs.rmSync(file, {force: true}));

  /** How the narration would be voiced now: as the take a narrated run saved below. */
  const NOW: VoiceNow = {takeKey: 'take-a', pace: 1};

  /** What a narrated run of `storyboard` would have saved. The take runs a little later than the estimate, so the two can be told apart. */
  const saveTake = (storyboard: Storyboard, extra: Partial<SavedTiming> = {}): SavedTiming => {
    const estimate = estimateTiming(storyboard, 'en');
    const saved: SavedTiming = {
      timing: {...estimate, source: 'tts', scenes: estimate.scenes.map((scene) => ({...scene, start: scene.start + 0.25}))},
      narrationSha256: narrationFingerprint(storyboard, 'en'),
      takeKey: NOW.takeKey!,
      ...extra,
    };
    fs.writeFileSync(file, JSON.stringify(saved));
    return saved;
  };

  it('estimates when the narration has never been voiced, and says so', () => {
    const {timing, reason} = previewTiming(sampleStoryboard(), 'en', file, NOW);
    expect(timing).toEqual(estimateTiming(sampleStoryboard(), 'en'));
    expect(reason).toMatch(/^Estimated from the length of the text: the English narration has not been voiced yet/);
  });

  it('uses the take while the narration is exactly the one that was recorded', () => {
    const saved = saveTake(sampleStoryboard());
    const {timing, reason} = previewTiming(sampleStoryboard(), 'en', file, NOW);
    expect(timing).toEqual(saved.timing);
    expect(timing.source).toBe('tts');
    expect(reason).toMatch(/Measured from the recorded voice take/);
  });

  it('goes back to an estimate when a word of the narration changed', () => {
    saveTake(sampleStoryboard());
    const edited = sampleStoryboard();
    edited.scenes[0]!.narration.en = `${edited.scenes[0]!.narration.en} And one more sentence.`;
    const {timing, reason} = previewTiming(edited, 'en', file, NOW);
    expect(timing).toEqual(estimateTiming(edited, 'en'));
    expect(timing.source).toBe('estimate');
    expect(reason).toMatch(/narration changed after the voice take was recorded/);
  });

  it('goes back to an estimate when only a cue marker moved', () => {
    const original = sampleStoryboard();
    saveTake(original);
    const edited = sampleStoryboard();
    const narration = edited.scenes[0]!.narration.en;
    const marker = /\{[a-z0-9-]+\}/.exec(narration)![0];
    // The same words; the first marker now sits at the very start.
    edited.scenes[0]!.narration.en = marker + narration.replace(marker, '');
    expect(edited.scenes[0]!.narration.en).not.toBe(narration);
    expect(previewTiming(edited, 'en', file, NOW).timing.source).toBe('estimate');
  });

  it('can preview a cue that was added after the take: the old timing does not get the chance to miss it', () => {
    saveTake(sampleStoryboard());
    const edited = sampleStoryboard();
    edited.scenes[0]!.narration.en = `{added-later}${edited.scenes[0]!.narration.en}`;
    const {timing} = previewTiming(edited, 'en', file, NOW);
    expect(timing.scenes[0]!.cueTimes).toHaveProperty('added-later');
    expect(() => resolveStoryboard(edited, timing, {brand: DEFAULT_BRAND, episode: 1})).not.toThrow();
  });

  it('is not fooled by a change to another language only', () => {
    saveTake(sampleStoryboard());
    const edited = sampleStoryboard();
    edited.scenes[0]!.narration.hi = `${edited.scenes[0]!.narration.hi} और एक बात.`;
    expect(previewTiming(edited, 'en', file, NOW).timing.source).toBe('tts');
  });

  it('never reuses a saved timing that was itself an estimate', () => {
    const storyboard = sampleStoryboard();
    fs.writeFileSync(file, JSON.stringify({timing: estimateTiming(storyboard, 'en'), narrationSha256: narrationFingerprint(storyboard, 'en')}));
    const {timing, reason} = previewTiming(storyboard, 'en', file, NOW);
    expect(timing.source).toBe('estimate');
    expect(reason).toMatch(/not measured from a voice take/);
  });

  it('never reuses a timing that does not say which narration it was measured from', () => {
    saveTake(sampleStoryboard(), {narrationSha256: undefined});
    const {timing, reason} = previewTiming(sampleStoryboard(), 'en', file, NOW);
    expect(timing.source).toBe('estimate');
    expect(reason).toMatch(/does not record which narration/);
  });

  it("goes back to an estimate when the narration would be voiced as another take: another narrator, voice, model or setting", () => {
    const saved = saveTake(sampleStoryboard(), {takeKey: 'take-a'});
    expect(previewTiming(sampleStoryboard(), 'en', file, {takeKey: 'take-a', pace: 1}).timing).toEqual(saved.timing);
    const changed = previewTiming(sampleStoryboard(), 'en', file, {takeKey: 'take-b', pace: 1});
    expect(changed.timing.source).toBe('estimate');
    expect(changed.reason).toMatch(/the narrator, its voice, the model or the voice settings changed after the voice take was recorded/);
    expect(previewTiming(sampleStoryboard(), 'en', file, {takeKey: null, pace: 1}).reason).toMatch(/cannot voice the narrator the storyboard names for English/);
    // A timing saved before takes were recorded with it cannot say which voice spoke it, so it is never trusted.
    saveTake(sampleStoryboard(), {takeKey: undefined});
    expect(previewTiming(sampleStoryboard(), 'en', file, {takeKey: 'take-a', pace: 1}).reason).toMatch(/does not record which voice spoke it/);
  });

  it('estimates at the pace of the voice that will read the narration, and says so', () => {
    const {timing, reason} = previewTiming(sampleStoryboard(), 'en', file, {takeKey: 'take-a', pace: 0.8});
    expect(timing).toEqual(estimateTiming(sampleStoryboard(), 'en', 0.8));
    expect(timing.scenes.at(-1)!.end).toBeGreaterThan(estimateTiming(sampleStoryboard(), 'en').scenes.at(-1)!.end);
    expect(reason).toMatch(/^Estimated from the length of the text at the pace of its voice \(0\.8\): the English narration has not been voiced yet/);
  });

  it('cannot be asked without saying how the narration would be voiced now', () => {
    saveTake(sampleStoryboard());
    // @ts-expect-error A saved timing is the take's only for the same take, so every caller has to say which take that is.
    expect(() => previewTiming(sampleStoryboard(), 'en', file)).toThrow();
  });

  it('estimates when the saved file cannot be read', () => {
    fs.writeFileSync(file, '{"timing": ');
    expect(previewTiming(sampleStoryboard(), 'en', file, NOW).reason).toMatch(/could not be read/);
  });
});
