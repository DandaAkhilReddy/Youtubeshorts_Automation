/**
 * How the takes of the 3-minute Shorts played against their estimate (SHORT3_RULES.takes in src/core/validate.ts), and
 * what that makes of the budget: the owner's rule of 20 December 2026 is that every 3-minute Short plays 2:45 to 3:00
 * (165 to 178 s, under the format's 179). Measured 21 December 2026 from the report.json of every 3-minute Short voiced
 * from the template on (tests/fixtures/measured/short3-takes.json). The English clone, at its measured pace of 0.98,
 * still played 1 to 6% shorter than the estimate, so a budget worked out from its pace alone (2,500 to 2,650 for 21
 * scenes) let Day 3's and Day 4's narrations play 2:39 to 2:47.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {FORMATS} from '../../src/core/format';
import {LANGUAGE_INFO, type Language} from '../../src/core/languages';
import {codePointLength, parseNarration} from '../../src/core/narration';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateSpeechSeconds, pacingAt, playedPace} from '../../src/core/timing';
import {SHORT3_RULES, UNMEASURED_TAKES, checkStoryboard, narrationCharsAt, takeSpread} from '../../src/core/validate';
import {spokenFingerprint} from '../../src/pipeline/inspect';

type Take = {topic: string; language: Language; spokenSha256: string; spokenCharacters: number; scenes: number; estimatedSeconds: number; frames: number};
type Measured = {voices: Record<'en' | 'te', {pace: number; tempo: number; endingTempo: number}>; fps: number; takes: Take[]};

const MEASURED = JSON.parse(fs.readFileSync('tests/fixtures/measured/short3-takes.json', 'utf8')) as Measured;
const played = (take: Take): number => take.frames / MEASURED.fps;
const ratios = (language: 'en' | 'te'): number[] => MEASURED.takes.filter((take) => take.language === language).map((take) => played(take) / take.estimatedSeconds);
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** How the takes of the voice a language's takes were measured with played, as validate holds that voice. */
const spreadOf = (language: 'en' | 'te') => takeSpread(language, MEASURED.voices[language].pace, MEASURED.voices[language].tempo, MEASURED.voices[language].endingTempo);
/** The voice a language's takes were measured with, as narrationCharsAt takes it, with its spread. */
const voiceOf = (language: 'en' | 'te') => ({charsPerSecond: LANGUAGE_INFO[language].charsPerSecond, pace: MEASURED.voices[language].pace, takes: spreadOf(language)});
/** The estimate of a whole narration of `characters` in a video of the template's shape, as narrationCharsAt works it out, inverted. */
function estimatedAt(characters: number, language: 'en' | 'te', scenes: number): number {
  const {pace, tempo, endingTempo} = MEASURED.voices[language];
  const {ending} = SHORT3_RULES.budget;
  const rate = (at: number): number => LANGUAGE_INFO[language].charsPerSecond * playedPace(pace, at);
  const format = FORMATS.short3;
  return format.leadInSeconds + format.tailSeconds + SHORT3_RULES.budget.ending.pauseSeconds + 0.35 * (scenes - 1) + (characters - ending.characters) / rate(tempo) + ending.characters / rate(endingTempo);
}

describe('the takes of the 3-minute Shorts, against their estimate', () => {
  it('are the spread SHORT3_RULES.takes holds, rounded outwards, over every take measured', () => {
    for (const language of ['en', 'te'] as const) {
      const each = ratios(language);
      const rules = SHORT3_RULES.takes[language]!;
      expect(rules.takes, language).toBe(each.length);
      expect(rules.low, language).toBe(Math.floor(Math.min(...each) * 1000) / 1000);
      expect(rules.high, language).toBe(Math.ceil(Math.max(...each) * 1000) / 1000);
    }
    // Measured 21 December 2026: the English clone plays its videos 0.7% to 6% shorter than estimated, 3% on average;
    // the Telugu clone 4.5% shorter to 3.5% longer, 0.7% longer on average.
    expect(SHORT3_RULES.takes.en).toEqual({...MEASURED.voices.en, low: 0.939, high: 0.993, takes: 12});
    expect(SHORT3_RULES.takes.te).toEqual({...MEASURED.voices.te, low: 0.954, high: 1.035, takes: 11});
    expect(mean(ratios('en'))).toBeCloseTo(0.970, 3);
    expect(mean(ratios('te'))).toBeCloseTo(1.007, 3);
  });

  it('are measured at the voices config/channel.json has', () => {
    const config = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {voice: {voices: Record<string, {pace?: number; tempo?: number; endingTempo?: number}>}};
    for (const language of ['en', 'te'] as const) {
      const voice = config.voice.voices[language]!;
      expect({pace: voice.pace, tempo: voice.tempo, endingTempo: voice.endingTempo ?? voice.tempo}, language).toEqual(MEASURED.voices[language]);
    }
  });

  it('are of the narrations as content/shorts3 has them, where it still says them: the estimate of each is the one recorded', () => {
    let matched = 0;
    for (const take of MEASURED.takes) {
      const file = path.join('content', 'shorts3', `${take.topic}.json`);
      if (!fs.existsSync(file)) continue;
      const board = storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
      if (spokenFingerprint(board, take.language) !== take.spokenSha256) continue;
      matched++;
      const {pace, tempo, endingTempo} = MEASURED.voices[take.language as 'en' | 'te'];
      const estimate = FORMATS.short3.leadInSeconds + estimateSpeechSeconds(board, take.language, pacingAt(playedPace(pace, tempo), tempo, endingTempo)) + FORMATS.short3.tailSeconds;
      expect(estimate, `${take.topic} ${take.language}`).toBeCloseTo(take.estimatedSeconds, 1);
      expect(board.scenes.reduce((sum, scene) => sum + codePointLength(parseNarration(scene.narration[take.language]!).text), 0), `${take.topic} ${take.language}`).toBe(take.spokenCharacters);
      expect(board.scenes, `${take.topic} ${take.language}`).toHaveLength(take.scenes);
    }
    // On 21 December 2026 every one of them; a storyboard written again since is no longer the narration its take says.
    expect(matched).toBeGreaterThan(0);
  });

  it('put a calibrated estimate, the mean of the spread, within a few seconds of what each take played, and the spread around every one', () => {
    for (const language of ['en', 'te'] as const) {
      const takes = MEASURED.takes.filter((take) => take.language === language);
      const middle = mean(ratios(language));
      const errors = takes.map((take) => take.estimatedSeconds * middle - played(take));
      // On average within two to three and a half seconds, each within six in English and nine and a half in Telugu: a take can differ that much from another of
      // the same length of text, which is why the budget holds the whole spread and not the mean.
      expect(mean(errors.map(Math.abs)), language).toBeLessThan(language === 'en' ? 2.5 : 3.5);
      for (const [index, take] of takes.entries()) {
        // Telugu's Day 1 take of what-is-mcp played 4.5% shorter than estimated, 9 s off the mean.
        expect(Math.abs(errors[index]!), take.topic).toBeLessThan(language === 'en' ? 6 : 9.5);
        const {low, high} = spreadOf(language);
        expect(played(take), take.topic).toBeGreaterThanOrEqual(take.estimatedSeconds * low - 0.05);
        expect(played(take), take.topic).toBeLessThanOrEqual(take.estimatedSeconds * high + 0.05);
      }
    }
  });
});

describe('the budget of a 3-minute Short, by how the takes played', () => {
  it('lets the English narration of 21 scenes play 2:45 to 2:57 by every take measured, and fits each scene count', () => {
    const english = narrationCharsAt(1.05, 1, 21);
    expect(english).toEqual({min: 2675, max: 2710});
    expect(narrationCharsAt(1.05, 1, 21, voiceOf('en'))).toEqual(english);
    const {low, high} = spreadOf('en');
    for (const scenes of [8, 13, 20, 21, 24, 28]) {
      const {min, max} = narrationCharsAt(1.05, 1, scenes);
      // The floor, played by the take that played shortest against its estimate, is still 2:45 or more.
      expect(estimatedAt(min, 'en', scenes) * low, `${scenes}`).toBeGreaterThanOrEqual(SHORT3_RULES.budget.seconds.min);
      // The top, played by the take that played longest, is 2:57 or less: a second of room for a pause tag under 2:58.
      expect(estimatedAt(max, 'en', scenes) * high, `${scenes}`).toBeLessThanOrEqual(SHORT3_RULES.budget.seconds.max);
      expect(SHORT3_RULES.budget.seconds.max).toBeLessThan(SHORT3_RULES.maxPlayedSeconds);
    }
  });

  it('would have refused the English narrations of days 1 to 4, each of which played under 2:48, nine of the twelve under 2:45', () => {
    const takes = MEASURED.takes.filter((take) => take.language === 'en');
    for (const take of takes) {
      expect(take.spokenCharacters, take.topic).toBeLessThan(narrationCharsAt(1.05, 1, take.scenes).min);
      expect(played(take), take.topic).toBeLessThan(168);
    }
    expect(takes.filter((take) => played(take) < 165).length).toBe(9);
  });

  it('keeps the Telugu top where the take that played longest stays under 2:58, and its floor 40 characters under it', () => {
    const telugu = narrationCharsAt(0.94, 0.94, 21, voiceOf('te'));
    expect(telugu).toEqual({min: 2380, max: 2420});
    expect(estimatedAt(telugu.max, 'te', 21) * spreadOf('te').high).toBeLessThanOrEqual(SHORT3_RULES.budget.seconds.max);
    // The Telugu takes spread wider than the window: at the floor, the take that played shortest would play under 2:45
    // (Day 1's what-is-mcp, 4.5% shorter than estimated); a take of the mean, 0.7% longer, would play it at about 2:49.
    expect(estimatedAt(telugu.min, 'te', 21) * spreadOf('te').low).toBeLessThan(165);
    expect(estimatedAt(telugu.min, 'te', 21) * mean(ratios('te'))).toBeGreaterThan(169);
    // Two Telugu takes of narrations over that top, Day 2's mcp-transports and mcp-message-hardware, played 178.9 s, a
    // tenth under the format's 179.
    const longest = MEASURED.takes.filter((each) => each.language === 'te' && played(each) > 178).map((each) => [each.topic, each.spokenCharacters > telugu.max]);
    expect(longest).toEqual([['mcp-message-hardware', true], ['mcp-transports', true]]);
  });

  it("refuses a narration that the take that played longest would play over 2:58, and holds a voice of unmeasured takes to an estimate of 176 s as before", () => {
    const board = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/the-template.json', 'utf8')));
    const channel = {pace: () => playedPace(0.98, 1.05), voiceTempo: () => 1.05, endingTempo: () => 1};
    expect(checkStoryboard(board, channel).filter((issue) => issue.path === 'narration.en')).toEqual([]);
    // Ten words more on the request scene: over the budget, and over the cap by the take that played longest.
    const longer = structuredClone(board);
    const request = longer.scenes.find((scene) => scene.id === 'request')!;
    request.narration.en = `${request.narration.en} It writes it once, and only once, in a single short line of plain text, with nothing more in it at all, and nothing less.`;
    const lines = checkStoryboard(longer, channel).filter((issue) => issue.path === 'narration.en').map((issue) => `${issue.level}: ${issue.message}`);
    expect(lines[0]).toMatch(/^error: English narration is 28\d\d spoken characters; a 3-minute Short of 21 scenes takes 2675 to 2710 /);
    expect(lines[1]).toMatch(/^error: the English video is estimated at 18\ds at the pace of its voice .*, which the take of its voice that played longest against its estimate would play at 18\ds; at most 178s played keeps it safely a Short\. Cut about \d+ characters\.$/);
    // Hindi's voice has no measured takes, nor has a voice played otherwise than the takes were, such as a stock voice at
    // the language's rate: an estimate over 176 s is refused as it always was, and the budget is the window as estimated.
    expect(takeSpread('hi', 1, 1)).toEqual({low: 1, high: 178 / 176});
    expect(takeSpread('en', 1, 1)).toBe(UNMEASURED_TAKES);
    expect(takeSpread('en', 0.98, 1, 1)).toBe(UNMEASURED_TAKES);
    expect(SHORT3_RULES.maxEstimatedSeconds).toBe(176);
    const stock = checkStoryboard(longer, {pace: () => 1}).filter((issue) => issue.path === 'narration.en').map((issue) => issue.message);
    expect(stock.at(-1)).toMatch(/^the English video is estimated at 19\ds; at most 176s keeps it safely a Short\./);
  });
});
