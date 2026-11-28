import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DURATION_SECONDS, MAX_TEMPO, MIN_TAIL_S, VOICE_LEAD_IN_S} from '../../src/core/constants';
import {storyboardSchema} from '../../src/core/storyboard';
import {NarrationTooLongError} from '../../src/core/timing';
import type {Alignment} from '../../src/tts/elevenlabs';
import {SCENE_SEPARATOR, buildNarrationScript, timingFromAlignment} from '../../src/tts/take';

const sample = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

/** An alignment that speaks every character at a constant rate, like the API returns it. */
const uniform = (text: string, secondsPerChar: number, lead = 0.1): Alignment => {
  const characters = Array.from(text);
  return {
    characters,
    starts: characters.map((_, i) => lead + i * secondsPerChar),
    ends: characters.map((_, i) => lead + (i + 1) * secondsPerChar),
  };
};

describe('buildNarrationScript', () => {
  it('joins the scenes without markers and remembers where each one sits', () => {
    const script = buildNarrationScript(sample, 'te');
    expect(script.text).not.toMatch(/[{}]/);
    expect(script.scenes).toHaveLength(sample.scenes.length);
    const chars = Array.from(script.text);
    script.scenes.forEach((scene) => {
      expect(chars.slice(scene.start, scene.end).join('')).toBe(scene.parsed.text);
    });
    expect(script.text.split(SCENE_SEPARATOR)).toHaveLength(sample.scenes.length);
  });

  it('fails clearly when a language is missing', () => {
    const partial = structuredClone(sample);
    delete partial.scenes[1]!.narration.hi;
    expect(() => buildNarrationScript(partial, 'hi')).toThrow(/no hi narration/);
  });
});

describe('timingFromAlignment', () => {
  it('places scenes, cues and words on the 59-second timeline', () => {
    const script = buildNarrationScript(sample, 'en');
    const alignment = uniform(script.text, 0.06);
    const take = timingFromAlignment(script, alignment, alignment.ends[alignment.ends.length - 1]! + 0.2);
    const {timing} = take;

    expect(take.approximate).toBe(false);
    expect(take.timeline.tempo).toBe(1);
    expect(timing.source).toBe('tts');
    expect(timing.scenes[0]!.start).toBeCloseTo(VOICE_LEAD_IN_S, 5);
    expect(timing.scenes[timing.scenes.length - 1]!.end).toBeLessThanOrEqual(DURATION_SECONDS - MIN_TAIL_S + 1e-6);

    timing.scenes.forEach((scene, index) => {
      const parsed = script.scenes[index]!.parsed;
      expect(Object.keys(scene.cueTimes).sort()).toEqual(Object.keys(parsed.cues).sort());
      // A cue fires when the character after its marker starts being spoken.
      for (const [id, offset] of Object.entries(parsed.cues)) {
        expect(scene.cueTimes[id]! - scene.start).toBeCloseTo(offset * 0.06, 3);
      }
      expect(scene.words.map((w) => w.text).join(' ')).toBe(parsed.text);
      for (const word of scene.words) expect(word.end).toBeGreaterThan(word.start);
      if (index > 0) expect(scene.start).toBeGreaterThan(timing.scenes[index - 1]!.end);
    });
  });

  it('speeds up a take that is a little too long and scales every timing with it', () => {
    const script = buildNarrationScript(sample, 'en');
    const perChar = 59.5 / Array.from(script.text).length;
    const alignment = uniform(script.text, perChar);
    const take = timingFromAlignment(script, alignment, 60);
    expect(take.timeline.tempo).toBeGreaterThan(1);
    expect(take.timeline.tempo).toBeLessThanOrEqual(MAX_TEMPO);
    expect(take.timing.scenes[take.timing.scenes.length - 1]!.end).toBeLessThanOrEqual(DURATION_SECONDS - MIN_TAIL_S + 1e-6);
  });

  it('refuses a take that is far too long', () => {
    const script = buildNarrationScript(sample, 'en');
    const alignment = uniform(script.text, 70 / Array.from(script.text).length);
    expect(() => timingFromAlignment(script, alignment, 71)).toThrow(NarrationTooLongError);
  });

  it('still produces timings when the model changed the character count', () => {
    const script = buildNarrationScript(sample, 'hi');
    const alignment = uniform(`${script.text}xx`, 0.06);
    const take = timingFromAlignment(script, alignment, 60);
    expect(take.approximate).toBe(true);
    expect(take.timing.scenes).toHaveLength(sample.scenes.length);
  });

  it('rejects an empty alignment', () => {
    const script = buildNarrationScript(sample, 'en');
    expect(() => timingFromAlignment(script, {characters: [], starts: [], ends: []}, 10)).toThrow(/alignment/);
  });
});
