/**
 * A 59-second Short is resolved byte for byte as it was before there were formats and a second version of the
 * storyboard.
 *
 * The fingerprints below were taken with the code as it stood at commit 8348991, the last one before formats were
 * threaded through the planner, the resolver, the audio and the gate: each is the SHA-256 of the timing estimated
 * for a committed storyboard, and of the props `resolveStoryboard` makes of it, as `JSON.stringify` writes them
 * (which is how produce writes props.json, and what the renderer is handed). They cover three topics, the three
 * languages, a voice with a pace of its own, and props with and without burned-in caption pages.
 *
 * A fingerprint that changes means a 59-second video would be drawn from other props than before: other frames, or
 * a key that was not there. Nothing about the new format may do that. Update one only for a change to the 59-second
 * Short that is meant, or to the storyboard it is taken of.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {CAST_DESIGN_IDS, DEFAULT_BRAND} from '../../src/core/brand';
import type {Language} from '../../src/core/languages';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardSchema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {languageFingerprint} from '../../src/pipeline/madeFrom';

const sha = (text: string): string => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
const storyboardOf = (topic: string) => storyboardSchema.parse(JSON.parse(fs.readFileSync(`content/storyboards/${topic}.json`, 'utf8')));

/**
 * The props are fingerprinted with the channel's marks in the brand. The pins were renewed when the marks became the
 * doctor's name; with the marks they had before, the same props hash to the pins of before (checked when they were
 * renewed), so nothing but the two marks changed.
 */
const CASES: Array<{topic: string; language: Language; pace: number; captions: boolean; timing: string; props: string}> = [
  {topic: 'load-balancing', language: 'en', pace: 1, captions: false, timing: '5eeb3e36bffe3783', props: 'ed53e0e5069ed18e'},
  {topic: 'load-balancing', language: 'hi', pace: 1, captions: true, timing: 'a14ad978af86034e', props: '40af90a0838441b7'},
  {topic: 'load-balancing', language: 'te', pace: 0.8, captions: false, timing: '5f2241dae7714b46', props: 'c34ec34874c0f4bc'},
  {topic: 'what-is-mcp', language: 'en', pace: 0.9, captions: false, timing: 'c8961fe6816ab3a0', props: 'fd2fe2ee706a0190'},
  {topic: 'mcp-tool-call-flow', language: 'en', pace: 0.9, captions: true, timing: 'ed70e38ed794163a', props: '84b6155f549338bb'},
];

/** The keys the props of a 59-second Short have always had, in the order they are written. */
const KEYS = ['topicId', 'language', 'title', 'kicker', 'hook', 'episode', 'scenes', 'voiceEndFrame', 'captions', 'brand', 'audioSrc'];

describe('a 59-second Short, after formats and storyboard version 2', () => {
  it.each(CASES)('is timed and resolved as before: $topic in $language at pace $pace', ({topic, language, pace, captions, timing: timingBefore, props: propsBefore}) => {
    const storyboard = storyboardOf(topic);
    const timing = estimateTiming(storyboard, language, pace);
    const props = resolveStoryboard(storyboard, timing, {brand: {...DEFAULT_BRAND, template: 'sketch', watermark: 'Dr.Punch', footer: 'Dr. Punch', burnCaptions: captions}, episode: 7});
    expect(sha(JSON.stringify(timing))).toBe(timingBefore);
    expect(sha(JSON.stringify(props))).toBe(propsBefore);
    // No key of the new format: no format, no frame, no length, no parts, no subscribe windows.
    expect(Object.keys(props)).toEqual(KEYS);
    for (const scene of props.scenes) expect(Object.keys(scene)).toEqual(['id', 'from', 'durationInFrames', 'speechStart', 'speechEnd', 'visual']);
  });

  it('is resolved as before when the channel has a cast: a 59-second Short never draws it', () => {
    for (const {topic, language, pace, captions, props: propsBefore} of CASES.filter((entry) => !entry.captions)) {
      const storyboard = storyboardOf(topic);
      const props = resolveStoryboard(storyboard, estimateTiming(storyboard, language, pace), {
        brand: {...DEFAULT_BRAND, template: 'sketch', watermark: 'Dr.Punch', footer: 'Dr. Punch', burnCaptions: captions, cast: {design: CAST_DESIGN_IDS[0]}},
        episode: 7,
      });
      expect(sha(JSON.stringify(props)), `${topic} ${language}`).toBe(propsBefore);
      expect(Object.keys(props)).toEqual(KEYS);
    }
  });

  it('keeps the fingerprint a made video records of its storyboard', () => {
    // As src/pipeline/madeFrom.ts computed them at the same commit: a video made then and waiting to go out still
    // matches its storyboard, and upload does not refuse it.
    const before: Array<[string, Language, string]> = [
      ['load-balancing', 'en', 'aba9f7673856af13d5e90c79bdf4ab126741fe524da8fc2ee472c37372461031'],
      ['load-balancing', 'hi', 'd329a1102de934e62e20954f71307e17fcc1a59ed28151b9c9fa57013ab25106'],
      ['load-balancing', 'te', 'a47c30a0a0997248fad3cb5c059118197bd8e368cd32a6ed074062184fc7011c'],
      ['what-is-mcp', 'en', 'cf3b47e7cacc84288cfdcb584bb9f0d80ada3f8209c31b8f48ec7d3682fdf9cc'],
      ['mcp-tool-call-flow', 'en', 'd31fbe45cdef9102a04e8f103b73ae44fe3090bd667adb12f4a936a59bb4fca9'],
    ];
    for (const [topic, language, fingerprint] of before) expect(languageFingerprint(storyboardOf(topic), language), `${topic} ${language}`).toBe(fingerprint);
  });
});
