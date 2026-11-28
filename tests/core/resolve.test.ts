import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {FPS, TOTAL_FRAMES} from '../../src/core/constants';
import {LANGUAGES} from '../../src/core/languages';
import {resolveStoryboard} from '../../src/core/resolve';
import {buildCues, buildSrt} from '../../src/core/srt';
import {storyboardSchema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';

const sample = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

describe('resolveStoryboard', () => {
  it.each(LANGUAGES)('covers exactly 1770 frames with back-to-back scenes for %s', (language) => {
    const props = resolveStoryboard(sample, estimateTiming(sample, language), {brand: DEFAULT_BRAND, episode: 7});
    expect(props.scenes[0]!.from).toBe(0);
    let cursor = 0;
    for (const scene of props.scenes) {
      expect(scene.from).toBe(cursor);
      expect(scene.durationInFrames).toBeGreaterThanOrEqual(FPS);
      cursor += scene.durationInFrames;
    }
    expect(cursor).toBe(TOTAL_FRAMES);
    expect(props.voiceEndFrame).toBeLessThan(TOTAL_FRAMES);
    expect(props.episode).toBe(7);
    expect(props.language).toBe(language);
  });

  it('turns every cue into a frame inside its scene, in order', () => {
    const props = resolveStoryboard(sample, estimateTiming(sample, 'en'), {brand: DEFAULT_BRAND});
    for (const scene of props.scenes) {
      const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
      const frames = steps.map((s) => s.frame);
      expect(frames).toEqual([...frames].sort((a, b) => a - b));
      for (const frame of frames) {
        expect(frame).toBeGreaterThanOrEqual(0);
        expect(frame).toBeLessThan(scene.durationInFrames);
      }
      for (const s of steps) expect(s).not.toHaveProperty('at');
    }
  });

  it('keeps the same visual steps in every language, only at different frames', () => {
    const shape = (language: (typeof LANGUAGES)[number]) =>
      resolveStoryboard(sample, estimateTiming(sample, language), {brand: DEFAULT_BRAND}).scenes.map((scene) => {
        const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
        return steps.map((s) => ('do' in s ? s.do : 'message')).sort();
      });
    expect(shape('hi')).toEqual(shape('en'));
    expect(shape('te')).toEqual(shape('en'));
  });

  it('only builds subtitle pages when the brand asks for burned-in captions', () => {
    const timing = estimateTiming(sample, 'hi');
    expect(resolveStoryboard(sample, timing, {brand: DEFAULT_BRAND}).captions).toEqual([]);
    const pages = resolveStoryboard(sample, timing, {brand: {...DEFAULT_BRAND, burnCaptions: true}}).captions;
    expect(pages.length).toBeGreaterThan(10);
    for (let i = 1; i < pages.length; i++) expect(pages[i]!.from).toBeGreaterThanOrEqual(pages[i - 1]!.to);
  });

  it('rejects timing that belongs to a different version of the storyboard', () => {
    const timing = estimateTiming(sample, 'en');
    timing.scenes.pop();
    expect(() => resolveStoryboard(sample, timing, {brand: DEFAULT_BRAND})).toThrow(/stale/);
  });
});

describe('buildSrt', () => {
  it('produces numbered, ordered, non-overlapping cues', () => {
    const timing = estimateTiming(sample, 'te');
    const cues = buildCues(timing);
    expect(cues.length).toBeGreaterThan(8);
    for (let i = 0; i < cues.length; i++) {
      expect(cues[i]!.end).toBeGreaterThan(cues[i]!.start);
      if (i > 0) expect(cues[i]!.start).toBeGreaterThanOrEqual(cues[i - 1]!.end - 1e-9);
    }
    const srt = buildSrt(timing);
    expect(srt.startsWith('1\n00:00:00,')).toBe(true);
    expect(srt).toMatch(/\d\d:\d\d:\d\d,\d\d\d --> \d\d:\d\d:\d\d,\d\d\d/);
    expect(srt).not.toContain('{');
  });
});
