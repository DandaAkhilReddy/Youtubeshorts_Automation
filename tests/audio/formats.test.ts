/**
 * The audio of a video that is not 59 seconds long: the voice track is assembled to the samples of that video's
 * length, the caption track ends with it, and the generated bed keeps its pace however long it is. And that for a
 * 59-second Short, where no length is named, each is what it was.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {assembleVoice} from '../../src/audio/assemble';
import {padChords, synthPad} from '../../src/audio/synth';
import {SAMPLE_RATE, TOTAL_SAMPLES} from '../../src/core/constants';
import {FORMATS, longestLength, videoLength} from '../../src/core/format';
import {buildCues} from '../../src/core/srt';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming, planTimeline, videoLengthOf, type TakeSegment} from '../../src/core/timing';
import {voiceTrackProblem} from '../../src/tts/narrate';
import {buildNarrationScript, timingFromAlignment} from '../../src/tts/take';

const SHORT3 = FORMATS.short3;
const long = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));

/** A take of `seconds` in which every sample says where it is, so that a copy can be told from a shift. */
const ramp = (seconds: number): Float32Array => Float32Array.from({length: Math.round(seconds * SAMPLE_RATE)}, (_, i) => 0.25 + (0.5 * i) / (seconds * SAMPLE_RATE));

describe('assembleVoice, for a video of another length', () => {
  /** Twelve scenes of 13 s with 0.4 s between them: 160.4 s of take. */
  const segments: TakeSegment[] = Array.from({length: 12}, (_, i) => ({speechStart: 0.05 + i * 13.4, speechEnd: 0.05 + i * 13.4 + 13}));
  const takeEnd = segments.at(-1)!.speechEnd + 0.1;

  it('makes the track exactly as long as the video, with the take where the plan puts it', () => {
    const plan = planTimeline(segments, takeEnd, undefined, SHORT3);
    const lastWord = plan.placements.at(-1)!.timelineStart + (segments.at(-1)!.speechEnd - plan.placements.at(-1)!.sourceStart);
    const length = videoLength(SHORT3, lastWord);
    const take = ramp(takeEnd);
    const track = assembleVoice(take, plan, length.samples);
    expect(track).toHaveLength(length.samples);
    expect(length.samples).toBeGreaterThan(TOTAL_SAMPLES);
    // Silence through the lead-in, then the take, sample for sample: one stretch, since no pause is added.
    const first = Math.round(plan.placements[0]!.timelineStart * SAMPLE_RATE);
    expect(track.subarray(0, first).every((sample) => sample === 0)).toBe(true);
    const middle = Math.round(80 * SAMPLE_RATE);
    const sourceOfMiddle = middle - first + Math.round(plan.placements[0]!.sourceStart * SAMPLE_RATE);
    expect(track[middle]).toBe(take[sourceOfMiddle]);
    // And nothing after the last cut: the tail is silent.
    const end = Math.round(plan.voiceEnd * SAMPLE_RATE);
    expect(track.subarray(end + 1).every((sample) => sample === 0)).toBe(true);
    expect(length.samples - end).toBeGreaterThanOrEqual(1.4 * SAMPLE_RATE);
  });

  it('is 2,832,000 samples when no length is given, as every 59-second track is', () => {
    const plan = planTimeline([{speechStart: 0.1, speechEnd: 9.9}], 10);
    expect(assembleVoice(ramp(10), plan)).toHaveLength(TOTAL_SAMPLES);
    expect(assembleVoice(ramp(10), plan, TOTAL_SAMPLES)).toEqual(assembleVoice(ramp(10), plan));
  });

  it('never writes past the end of the video, even for a take whose sound runs on after its last word', () => {
    // Five seconds of sound after the last word, all of it kept by the last cut: the video ends a second and a half
    // after that word all the same, and the track with it.
    const cuts = [0, ...segments.slice(1).map((segment) => segment.speechStart - 0.2), takeEnd + 5];
    const plan = planTimeline(segments, takeEnd + 5, cuts, SHORT3);
    const last = plan.placements.at(-1)!;
    const lastWord = last.timelineStart + (segments.at(-1)!.speechEnd - last.sourceStart);
    const length = videoLength(SHORT3, lastWord);
    expect(plan.voiceEnd).toBeGreaterThan(length.seconds + 3);
    const take = ramp(takeEnd + 5);
    const track = assembleVoice(take, plan, length.samples);
    expect(track).toHaveLength(length.samples);
    // The take plays up to the very end of the video, where it is cut off with the short fade of every cut.
    expect(track[length.samples - Math.round(0.1 * SAMPLE_RATE)]).toBeGreaterThan(0.25);
    expect(track[length.samples - 1]).toBe(0);
  });
});

describe('a take of a 3-minute narration', () => {
  /** An alignment that speaks the script at `cps` characters a second, with `pause` seconds after every scene. */
  const aligned = (cps: number, pause = 0.4) => {
    const script = buildNarrationScript(long, 'en');
    const chars = Array.from(script.text);
    const starts: number[] = [];
    const ends: number[] = [];
    let clock = 0.2;
    chars.forEach((char, index) => {
      // The break between two scenes is two line feeds: the pause is laid on the first.
      const length = char === '\n' ? (chars[index - 1] === '\n' ? 0 : pause) : 1 / cps;
      starts.push(clock);
      clock += length;
      ends.push(clock);
    });
    return {script, alignment: {characters: chars, starts, ends}, takeSeconds: clock + 0.3};
  };

  it('is laid on the timeline of the 3-minute Short, and gives a video a tail longer than its last word', () => {
    const {script, alignment, takeSeconds} = aligned(15.6);
    const take = timingFromAlignment(script, alignment, takeSeconds, undefined, SHORT3);
    expect(take.timeline.tempo).toBe(1);
    expect(take.timeline.extraGap).toBe(0);
    expect(take.timing.scenes).toHaveLength(long.scenes.length);
    const length = videoLengthOf(take.timing, SHORT3);
    const lastWord = take.timing.scenes.at(-1)!.end;
    expect(length.seconds).toBeGreaterThan(160);
    expect(length.seconds).toBeLessThan(179);
    expect(length.seconds - lastWord).toBeGreaterThanOrEqual(1.5 - 1e-6);
    expect(length.seconds - lastWord).toBeLessThan(1.5 + 1 / 30);
    // The same take is three times too long for a 59-second Short.
    expect(() => timingFromAlignment(script, alignment, takeSeconds)).toThrow(/Narration runs 16\d\.\ds but at most 61\.2s fits/);
  });

  it('is sped up when it would run over 179 s, and its voice track still holds every scene', () => {
    // At 13.8 characters a second the fixture's 2,523 characters (lengthened on 20 December 2026) take just over three minutes.
    const {script, alignment, takeSeconds} = aligned(13.8);
    const take = timingFromAlignment(script, alignment, takeSeconds, undefined, SHORT3);
    expect(take.timeline.tempo).toBeGreaterThan(1);
    expect(take.timeline.tempo).toBeLessThanOrEqual(1.07);
    // The last cut, after the closing full stop, lands on 177.5 s: a tail before the 179 s the format allows. The
    // video ends a tail after the last letter, a frame or two earlier.
    expect(take.timeline.voiceEnd).toBeCloseTo(177.5, 6);
    const length = videoLengthOf(take.timing, SHORT3);
    expect(length.frames).toBeLessThanOrEqual(longestLength(SHORT3).frames);
    expect(length.frames).toBeGreaterThanOrEqual(longestLength(SHORT3).frames - 3);
    // A stand-in for the take at the new tempo: sound wherever a scene is spoken.
    const track = new Float32Array(length.samples);
    for (const scene of take.timing.scenes) track.fill(0.2, Math.round(scene.start * SAMPLE_RATE), Math.round(scene.end * SAMPLE_RATE));
    expect(voiceTrackProblem(track, take.timing.scenes)).toBeNull();
    expect(take.timing.scenes.at(-1)!.end).toBeLessThanOrEqual(179 - 1.5 + 1e-6);
  });

  it('is refused when even the speed-up cannot fit it', () => {
    const {script, alignment, takeSeconds} = aligned(12.5);
    expect(() => timingFromAlignment(script, alignment, takeSeconds, undefined, SHORT3)).toThrow(/Narration runs 20\d\.\ds but at most 189\.6s fits \(even after speeding up by 7%\)\. Shorten the script by about \d+%\./);
  });
});

describe('the caption track of a longer video', () => {
  it('lets its last cue stay up through the pause after it, as far as its own video runs', () => {
    const timing = estimateTiming(long, 'en');
    const length = videoLengthOf(timing, SHORT3);
    const cues = buildCues(timing, [], length.seconds);
    const last = cues.at(-1)!;
    expect(last.start).toBeGreaterThan(59);
    expect(last.end).toBeGreaterThan(timing.scenes.at(-1)!.end);
    expect(last.end).toBeLessThanOrEqual(length.seconds);
    for (let i = 1; i < cues.length; i++) expect(cues[i]!.start).toBeGreaterThanOrEqual(cues[i - 1]!.end - 1e-9);
    // Held to 59 seconds, as a track with no length named is, the same cue could not outlast its own start.
    expect(buildCues(timing, []).at(-1)!.end).toBeLessThan(last.end);
  });
});

describe('the generated bed', () => {
  const sha = (left: Float32Array, right: Float32Array): string => crypto.createHash('sha256').update(Buffer.from(left.buffer)).update(Buffer.from(right.buffer)).digest('hex').slice(0, 16);

  it('plays eight chords in 59 seconds, and as many at the same pace in a longer video', () => {
    expect(padChords(TOTAL_SAMPLES)).toBe(8);
    for (const seconds of [1, 4, 30, 59, 62]) expect(padChords(seconds * SAMPLE_RATE), `${seconds} s`).toBe(8);
    expect(padChords(longestLength(SHORT3).samples)).toBe(24);
    expect(padChords(150 * SAMPLE_RATE)).toBe(20);
    // About seven and a half seconds a chord, whatever the length.
    for (const seconds of [59, 150, 179]) {
      const each = seconds / padChords(seconds * SAMPLE_RATE);
      expect(each).toBeGreaterThan(7.3);
      expect(each).toBeLessThan(7.6);
    }
  });

  it('is, for a 59-second Short and anything shorter, sample for sample the bed it was before formats', () => {
    // The fingerprint of four seconds at seed 7, taken with the code at commit 8348991.
    const [left, right] = synthPad(SAMPLE_RATE * 4, 7);
    expect(sha(left, right)).toBe('d6bb65d01257a241');
  });

  it('fills a longer video to its end without a hard edge', () => {
    const samples = 75 * SAMPLE_RATE;
    expect(padChords(samples)).toBe(10);
    const [left, right] = synthPad(samples, 11);
    expect(left).toHaveLength(samples);
    expect(right).toHaveLength(samples);
    const rms = (from: number, to: number): number => Math.sqrt(left.subarray(from, to).reduce((sum, sample) => sum + sample * sample, 0) / (to - from));
    // Sound in every ten seconds of it, also where the eight chords of a 59-second bed would have ended.
    for (let second = 0; second + 10 <= 75; second += 10) expect(rms(second * SAMPLE_RATE, (second + 10) * SAMPLE_RATE), `from ${second} s`).toBeGreaterThan(0.01);
    expect(Math.abs(left[0]!)).toBeLessThan(0.001);
    expect(Math.abs(left[samples - 1]!)).toBeLessThan(0.001);
    let peak = 0;
    for (let i = 0; i < samples; i++) peak = Math.max(peak, Math.abs(left[i]!), Math.abs(right[i]!));
    expect(peak).toBeCloseTo(0.25, 5);
  }, 60_000);
});
