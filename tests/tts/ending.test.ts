/**
 * A take played in pieces, each at a tempo of its own: the ending of a 3-minute Short, its next scene and its outro,
 * played as recorded after teaching played faster. The take is cut in the pause before the next scene and each side
 * played at its own tempo (src/tts/played.ts, src/audio/stretch.ts), and every time of its alignment is mapped piece by
 * piece. Takes are generated tones with a made-up alignment, as in tempo.test.ts; the voice service is never called.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {decodeTake} from '../../src/audio/assemble';
import {writeWav} from '../../src/audio/pcm';
import {JOIN_FADE_SAMPLES, piecewiseLength, piecesKey, stretchKey, stretchPieces, stretchedLength} from '../../src/audio/stretch';
import {SAMPLE_RATE} from '../../src/core/constants';
import {storyboardV2Schema} from '../../src/core/storyboard';
import type {Alignment, TtsTake} from '../../src/tts/cache';
import {endingCut, playNarration, playTake, playedAlignment} from '../../src/tts/played';
import {buildNarrationScript} from '../../src/tts/take';

const hasRubberband = spawnSync('ffmpeg', ['-hide_banner', '-h', 'filter=rubberband']).stdout?.toString().includes('rubberband AVOptions') ?? false;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-ending-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

const short3 = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));

describe('a take played in pieces', () => {
  it('is exactly as long as its pieces each at its tempo, kept under a name of its own, and the take stretched whole for one piece', () => {
    expect(piecewiseLength(48_000, [{from: 0, tempo: 1.05}])).toBe(stretchedLength(48_000, 1.05));
    expect(piecewiseLength(96_001, [{from: 0, tempo: 1.05}, {from: 48_000, tempo: 1}])).toBe(stretchedLength(48_000, 1.05) + 48_001);
    expect(piecesKey('abc', [{from: 0, tempo: 1.05}])).toBe(stretchKey('abc', 1.05));
    expect(piecesKey('abc', [{from: 0, tempo: 1.05}, {from: 100, tempo: 1}])).not.toBe(piecesKey('abc', [{from: 0, tempo: 1.05}, {from: 101, tempo: 1}]));
    expect(() => piecewiseLength(100, [{from: 10, tempo: 1}])).toThrow(/first sample/);
    expect(() => piecewiseLength(100, [{from: 0, tempo: 1}, {from: 100, tempo: 1}])).toThrow(/in order/);
  });

  it.skipIf(!hasRubberband)('joins its pieces where they meet, faded over a few milliseconds, the piece at a tempo of 1 as it was recorded', async () => {
    // A tone, a silence, a tone: cut in the silence.
    const samples = new Float32Array(3 * SAMPLE_RATE);
    for (let i = 0; i < samples.length; i++) if (i < SAMPLE_RATE || i >= 2 * SAMPLE_RATE) samples[i] = 0.3 * Math.sin((2 * Math.PI * 200 * i) / SAMPLE_RATE);
    const cut = Math.round(1.5 * SAMPLE_RATE);
    const played = await stretchPieces(samples, [{from: 0, tempo: 1.05}, {from: cut, tempo: 1}]);
    const head = stretchedLength(cut, 1.05);
    expect(played).toHaveLength(head + samples.length - cut);
    // The tail is the take itself, past the fade in.
    for (let i = JOIN_FADE_SAMPLES; i < samples.length - cut; i += 997) expect(played[head + i]).toBe(samples[cut + i]);
    // Where they meet, silence on both sides: no step a click is made of.
    let step = 0;
    for (let i = head - 2400; i < head + 2400; i++) step = Math.max(step, Math.abs(played[i + 1]! - played[i]!));
    expect(step).toBeLessThan(1e-3);
  }, 60_000);
});

describe.skipIf(!hasRubberband)("a narration's take played with its ending at a tempo of its own", () => {
  const script = buildNarrationScript(short3, 'en');
  const characters = Array.from(script.text);
  /** Where the ending starts: the next scene. */
  const ending = short3.scenes.findIndex((scene) => scene.role === 'next');

  /** A take that says the script at 14.85 characters a second (the owner's voice, as recorded), pausing between scenes: a tone while it speaks. */
  const take = ((): TtsTake => {
    const starts: number[] = [];
    const ends: number[] = [];
    let clock = 0.15;
    characters.forEach((char, index) => {
      const length = char === '\n' ? (characters[index - 1] === '\n' ? 0 : 0.45) : 1 / 14.85;
      starts.push(clock);
      clock += length;
      ends.push(clock);
    });
    const track = new Float32Array(Math.round((clock + 0.4) * SAMPLE_RATE));
    for (const scene of script.scenes) {
      for (let i = Math.round(starts[scene.start]! * SAMPLE_RATE); i < Math.round(ends[scene.end - 1]! * SAMPLE_RATE); i++) track[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
    }
    const audioFile = path.join(tmp, 'take', 'take.wav');
    writeWav(audioFile, [track]);
    const alignment: Alignment = {characters, starts, ends};
    return {audioFile, alignment, creditsCharged: null, requestId: null, cached: true};
  })();

  it('is cut in the pause before the next scene, played at the voice\'s tempo up to it and as recorded after it, its alignment mapped piece by piece', async () => {
    const recorded = await decodeTake(take.audioFile);
    const played = await playNarration(take, script, {tempo: 1.05, ending: {tempo: 1, scene: ending}}, path.join(tmp, 'tempo-cache'));
    expect(played.tempo).toBe(1.05);
    const cut = played.ending!.cut;
    expect(played.ending!.tempo).toBe(1);
    // In the pause: after the last letter of the scene before, before the first word of the next scene.
    const before = script.scenes[ending - 1]!;
    expect(cut.recorded).toBeGreaterThan(take.alignment.ends[before.end - 2]!);
    expect(cut.recorded).toBeLessThan(take.alignment.starts[script.scenes[ending]!.start]!);
    const cutSample = Math.round(cut.recorded * SAMPLE_RATE);
    expect(cut.played).toBe(stretchedLength(cutSample, 1.05) / SAMPLE_RATE);
    expect(played.samples).toHaveLength(stretchedLength(cutSample, 1.05) + recorded.length - cutSample);
    take.alignment.starts.forEach((start, index) => {
      const expected = start < cut.recorded ? start / 1.05 : cut.played + (start - cut.recorded);
      expect(played.alignment.starts[index], `${index}`).toBeCloseTo(expected, 9);
    });
    expect(endingCut(script, take.alignment, recorded, ending)).toBe(cut.recorded);
    // One tempo throughout, or no ending, is the take played whole.
    for (const playing of [{tempo: 1.05, ending: {tempo: 1.05, scene: ending}}, {tempo: 1.05}]) {
      const whole = await playNarration(take, script, playing, path.join(tmp, 'tempo-cache'));
      const alone = await playTake(take, 1.05, path.join(tmp, 'tempo-cache'));
      expect(whole.ending).toBeUndefined();
      expect(whole.samples).toEqual(alone.samples);
      expect(whole.alignment).toEqual(playedAlignment(take.alignment, 1.05));
    }
  }, 120_000);
});
