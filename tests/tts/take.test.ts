import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {rmsDb} from '../../src/audio/pcm';
import {DURATION_SECONDS, MAX_TEMPO, MIN_TAIL_S, SAMPLE_RATE, VOICE_LEAD_IN_S} from '../../src/core/constants';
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

/**
 * An alignment shaped like the ones the voice model really returns: letters at a
 * steady rate, and the pause after each scene folded into its closing
 * punctuation mark.
 */
const withPauses = (text: string, secondsPerChar: number, pause: number): Alignment => {
  const characters = Array.from(text);
  const starts: number[] = [];
  const ends: number[] = [];
  let clock = 0;
  characters.forEach((ch, i) => {
    const closesScene = /[.?!।]/u.test(ch) && (characters[i + 1] === '\n' || i === characters.length - 1);
    starts.push(clock);
    clock += closesScene ? pause : secondsPerChar;
    ends.push(clock);
  });
  return {characters, starts, ends};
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

  it('ends a scene with its last letter, not with the pause the model folds into the full stop', () => {
    const script = buildNarrationScript(sample, 'en');
    const alignment = withPauses(script.text, 0.05, 0.4);
    const {timing, timeline} = timingFromAlignment(script, alignment, alignment.ends.at(-1)!);
    expect(timeline.tempo).toBe(1);
    const chars = Array.from(script.text);
    timing.scenes.forEach((scene, index) => {
      const {start, end} = script.scenes[index]!;
      expect(chars[end - 1]).toMatch(/[.?!]/);
      const spoken = alignment.starts[end - 1]! - alignment.starts[start]!;
      expect(scene.end - scene.start).toBeCloseTo(spoken, 5);
      expect(scene.words.at(-1)!.end).toBeCloseTo(scene.end, 5);
    });
  });

  it('cuts the take where the audio is silent when it is given the samples', () => {
    const script = buildNarrationScript(sample, 'en');
    const alignment = withPauses(script.text, 0.05, 0.4);
    const takeSeconds = alignment.ends.at(-1)! + 0.5;
    // A tone while each scene is spoken. Every scene after the first is audible 120 ms before its aligned start.
    const samples = new Float32Array(Math.round(takeSeconds * SAMPLE_RATE));
    const spoken = script.scenes.map((scene, index) => ({
      from: alignment.starts[scene.start]! - (index === 0 ? 0 : 0.12),
      to: alignment.starts[scene.end - 1]!,
    }));
    for (const {from, to} of spoken) {
      for (let i = Math.round(from * SAMPLE_RATE); i < Math.round(to * SAMPLE_RATE); i++) samples[i] = 0.4 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
    }

    const {timeline} = timingFromAlignment(script, alignment, takeSeconds, samples);
    timeline.placements.slice(1).forEach((placement, index) => {
      const cut = placement.sourceStart;
      expect(cut).toBeGreaterThan(spoken[index]!.to);
      expect(cut).toBeLessThan(spoken[index + 1]!.from);
      expect(rmsDb(samples, Math.round((cut - 0.05) * SAMPLE_RATE), Math.round((cut + 0.05) * SAMPLE_RATE))).toBe(-Infinity);
    });
    // The last piece keeps a little silence after the voice stops, and no more than that.
    const lastEnd = timeline.placements.at(-1)!.sourceEnd;
    expect(lastEnd).toBeGreaterThan(spoken.at(-1)!.to);
    expect(lastEnd).toBeLessThan(spoken.at(-1)!.to + 0.2);
  });

  it('rejects an empty alignment', () => {
    const script = buildNarrationScript(sample, 'en');
    expect(() => timingFromAlignment(script, {characters: [], starts: [], ends: []}, 10)).toThrow(/alignment/);
  });
});
