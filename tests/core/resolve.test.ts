import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {FPS, TOTAL_FRAMES} from '../../src/core/constants';
import {LANGUAGES} from '../../src/core/languages';
import {LATE_STEP_FRAMES, resolveStoryboard, sceneStartSeconds} from '../../src/core/resolve';
import {buildCues, buildSrt} from '../../src/core/srt';
import {storyboardSchema} from '../../src/core/storyboard';
import {estimateTiming, type VoiceTiming} from '../../src/core/timing';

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

  it('brings a step cued on the closing words forward, except in the last scene', () => {
    const late = structuredClone(sample);
    for (const scene of late.scenes) {
      if (scene.visual.type !== 'diagram') throw new Error('sample storyboard should be all diagrams');
      scene.visual.steps = [...(scene.visual.steps ?? []), {at: '@end', do: 'note', text: 'late'}];
    }
    const props = resolveStoryboard(late, estimateTiming(late, 'en'), {brand: DEFAULT_BRAND});
    props.scenes.forEach((scene, index) => {
      if (scene.visual.type !== 'diagram') throw new Error('expected a diagram');
      const note = scene.visual.steps.find((step) => step.do === 'note' && step.text === 'late')!;
      if (index < props.scenes.length - 1) {
        // Enough time to be read before the next scene takes over.
        expect(scene.durationInFrames - 1 - note.frame).toBeGreaterThanOrEqual(LATE_STEP_FRAMES);
        expect(note.frame).toBeLessThanOrEqual(scene.speechEnd);
      } else {
        // The last scene holds to the end of the video, so the step fires exactly when the voice stops.
        expect(note.frame).toBe(scene.speechEnd);
      }
      const frames = scene.visual.steps.map((step) => step.frame);
      expect(frames).toEqual([...frames].sort((a, b) => a - b));
    });
  });

  it('rejects timing that belongs to a different version of the storyboard', () => {
    const timing = estimateTiming(sample, 'en');
    timing.scenes.pop();
    expect(() => resolveStoryboard(sample, timing, {brand: DEFAULT_BRAND})).toThrow(/stale/);
  });
});

describe('sceneStartSeconds', () => {
  const timing = (pause: number): VoiceTiming => ({
    language: 'en',
    source: 'tts',
    scenes: [
      {start: 0.3, end: 10, cueTimes: {}, words: []},
      {start: 10 + pause, end: 20, cueTimes: {}, words: []},
    ],
  });

  it('starts the first scene with the video', () => {
    expect(sceneStartSeconds(timing(1), 0)).toBe(0);
  });

  it('gives a new diagram the pause before its first word to build itself', () => {
    expect(sceneStartSeconds(timing(1), 1)).toBeCloseTo(10.4, 9);
    expect(sceneStartSeconds(timing(2.5), 1)).toBeCloseTo(11.9, 9);
  });

  it('does not replace a scene the instant its last word ends', () => {
    // Half a second of pause: the old scene keeps a quarter of it.
    expect(sceneStartSeconds(timing(0.5), 1)).toBeCloseTo(10.25, 9);
  });

  it('still shows a scene before its first word when there is hardly a pause', () => {
    expect(sceneStartSeconds(timing(0.2), 1)).toBeCloseTo(10.1, 9);
    expect(sceneStartSeconds(timing(0.05), 1)).toBeLessThan(10.05);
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

  it('never makes a cue of punctuation alone: a mark typed after a space goes with its word', () => {
    // Long enough to be split into cues by length, so a mark can come right after a cue was closed.
    const words = 'Every request first hits the load balancer which spreads them out across servers and nobody waits'.split(' ');
    for (const mark of ['।', '...', '—', '?']) {
      for (let at = 0; at <= words.length; at++) {
        const texts = [...words.slice(0, at), mark, ...words.slice(at)];
        const what = texts.join(' ');
        const cues = buildCues({language: 'en', source: 'estimate', scenes: [{start: 0, end: 20, cueTimes: {}, words: texts.map((text, index) => ({text, start: 1 + index * 0.35, end: 1.25 + index * 0.35}))}]});
        for (const cue of cues) expect(cue.text, what).toMatch(/[\p{L}\p{N}]/u);
        // Nothing is lost: the mark is on the word before it, or on the word after it when it opens the narration.
        const joined = at === 0 ? `${mark}${words.join(' ')}` : [...words.slice(0, at - 1), `${words[at - 1]}${mark}`, ...words.slice(at)].join(' ');
        expect(cues.map((cue) => cue.text).join(' '), what).toBe(joined);
      }
    }
  });
});
