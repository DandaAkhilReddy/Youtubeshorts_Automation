/**
 * How the takes of the 3-minute Shorts played against their estimate (SHORT3_RULES.takes in src/core/validate.ts), and
 * what that makes of the budget: the owner's rule of 20 December 2026 is that every 3-minute Short plays 2:45 to 3:00
 * (165 to 178 s, under the format's 179). Measured 21 December 2026 from the report.json of every 3-minute Short voiced
 * from the template on (tests/fixtures/measured/short3-takes.json). The English clone, at its measured pace of 0.98,
 * still played 1 to 6% shorter than the estimate, so a budget worked out from its pace alone (2,500 to 2,650 for 21
 * scenes) let Day 3's and Day 4's narrations play 2:39 to 2:47.
 *
 * Later on 21 December the four English narrations of days 3 and 4 that had played under 2:45 (Day 3's videos 2 and 3,
 * Day 4's videos 1 and 2) were lengthened into the budget those takes gave, 2,675 to 2,710 for 21 scenes, and recorded
 * again. Their second takes, the rows of the fixture whose `budget` is `calibrated`, played 2:47 to 2:53: the
 * calibration did what it was for. One of them played 0.9378 of its estimate, under the 0.939 that was the shortest
 * until then, so the four are in the measurement too: 16 English takes, a low of 0.937, and for 21 scenes 2,680 to
 * 2,710. Their first takes stay, as takes of the narrations they were recorded from, which content/shorts3 no longer
 * says.
 *
 * One take was missing from the first measurement, the Telugu one of Day 4's video 3 (mcp-resources-hardware), found on
 * review that day: 12 Telugu takes, their spread and budget where the other eleven had them. So that none goes missing
 * again, the rows are held to content/manual-posts.json: every video of days 1 to 5, as it was last handed over, has
 * its take here.
 *
 * Day 5 (mcp-errors, handed over for 23 December 2026) was the first day written to the calibrated budget in both
 * languages: its six takes are rows whose `budget` is `calibrated` too, 19 English takes and 15 Telugu in all. The
 * English three played 2:50 to 2:57.7, inside the English spread. The Telugu take of mcp-errors-network played
 * 178.93 s, 1.0440 of its estimate, over the 1.035 the Telugu takes had played at most: the Telugu top of the spread is
 * 1.045 now, and the Telugu budget 25 characters lower, 2,355 to 2,395 for 21 scenes where it was 2,380 to 2,420.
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
import {loadLessons, loadManualPosts, type ManualPost} from '../../src/pipeline/topics';

/** A take of the fixture. `budget` is `calibrated` on one recorded from a narration written to the budget the takes before it gave. */
type Take = {topic: string; language: Language; spokenSha256: string; spokenCharacters: number; scenes: number; estimatedSeconds: number; frames: number; budget?: 'calibrated'};
type Measured = {voices: Record<'en' | 'te', {pace: number; tempo: number; endingTempo: number}>; fps: number; takes: Take[]};

const MEASURED = JSON.parse(fs.readFileSync('tests/fixtures/measured/short3-takes.json', 'utf8')) as Measured;
const played = (take: Take): number => take.frames / MEASURED.fps;
/** How long a take played, against the estimate of the narration it says. */
const ratio = (take: Take): number => played(take) / take.estimatedSeconds;
const ratios = (language: 'en' | 'te'): number[] => MEASURED.takes.filter((take) => take.language === language).map(ratio);
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
/** The spread of some takes as SHORT3_RULES.takes holds one: the shortest and the longest against their estimate, rounded outwards to three decimals. */
const spreadOver = (takes: readonly Take[]) => ({low: Math.floor(Math.min(...takes.map(ratio)) * 1000) / 1000, high: Math.ceil(Math.max(...takes.map(ratio)) * 1000) / 1000});
/** Whether a take was recorded from a narration written to the calibrated budget: the second takes of 21 December 2026, and Day 5's. */
const calibrated = (take: Take): boolean => take.budget === 'calibrated';
/** The topics of a day of content/lessons.json, counted from 1. */
const dayOf = (day: number): string[] => loadLessons().lessons[day - 1]!.topics;
/** The takes of Day 5, the first day whose narrations in both languages were written to the calibrated budget. */
const day5 = (): Take[] => MEASURED.takes.filter((take) => dayOf(5).includes(take.topic));
/** The second takes of 21 December 2026: the four English narrations of days 3 and 4 lengthened into the calibrated budget. */
const secondTakes = (): Take[] => MEASURED.takes.filter((take) => calibrated(take) && !dayOf(5).includes(take.topic));
/** The English takes the budget was calibrated from: each of a narration written before there was a calibrated budget. */
const firstEnglish = (): Take[] => MEASURED.takes.filter((take) => take.language === 'en' && !calibrated(take));
/** The owner's rule of 20 December 2026: every 3-minute Short plays 2:45 to 3:00, 165 to 178 s, a second under the format's 179. */
const OWNER_WINDOW = {min: 165, max: 178} as const;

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
    // Measured 21 December 2026, and with Day 5's takes: the English clone plays its videos 0.7% to 6.2% shorter than
    // estimated, 3.3% on average; the Telugu clone 4.5% shorter to 4.4% longer, 0.5% longer on average.
    expect(SHORT3_RULES.takes.en).toEqual({...MEASURED.voices.en, low: 0.937, high: 0.993, takes: 19});
    expect(SHORT3_RULES.takes.te).toEqual({...MEASURED.voices.te, low: 0.954, high: 1.045, takes: 15});
    expect(mean(ratios('en'))).toBeCloseTo(0.967, 3);
    expect(mean(ratios('te'))).toBeCloseTo(1.005, 3);
    // One of the twelve Telugu takes, of Day 4's mcp-resources-hardware, was recorded before the first measurement and
    // left out of it, and added on review later that day. It played 1.8% longer than estimated, inside the spread of the
    // other eleven: the Telugu spread, and the budget calibrated from it, are what those eleven gave.
    const leftOut = (take: Take): boolean => take.language === 'te' && take.topic === 'mcp-resources-hardware';
    expect(MEASURED.takes.filter(leftOut).map((take) => Number(ratio(take).toFixed(4)))).toEqual([1.0179]);
    const eleven = MEASURED.takes.filter((take) => take.language === 'te' && !leftOut(take) && !calibrated(take));
    expect(eleven).toHaveLength(11);
    expect(spreadOver(eleven)).toEqual({low: 0.954, high: 1.035});
    // The English spread was 0.939 to 0.993 over the twelve first takes, 3% shorter on average, until the four second
    // takes of that day were in: one of them, of Day 3's mcp-tools-network, is the shortest of the nineteen.
    const first = firstEnglish();
    expect(first).toHaveLength(12);
    expect(spreadOver(first)).toEqual({low: 0.939, high: 0.993});
    expect(mean(first.map(ratio))).toBeCloseTo(0.970, 3);
    const shortest = MEASURED.takes.filter((take) => take.language === 'en').reduce((least, take) => (ratio(take) < ratio(least) ? take : least));
    expect([shortest.topic, shortest.budget, Number(ratio(shortest).toFixed(4))]).toEqual(['mcp-tools-network', 'calibrated', 0.9378]);
    // The Telugu spread was 0.954 to 1.035 over the twelve first takes, until Day 5's were in: its mcp-errors-network is
    // the longest of the fifteen against its estimate, and the only take over the twelve's top.
    const firstTelugu = MEASURED.takes.filter((take) => take.language === 'te' && !calibrated(take));
    expect(firstTelugu).toHaveLength(12);
    expect(spreadOver(firstTelugu)).toEqual({low: 0.954, high: 1.035});
    const longest = MEASURED.takes.filter((take) => take.language === 'te').reduce((most, take) => (ratio(take) > ratio(most) ? take : most));
    expect([longest.topic, longest.budget, Number(ratio(longest).toFixed(4))]).toEqual(['mcp-errors-network', 'calibrated', 1.044]);
    expect(MEASURED.takes.filter((take) => take.language === 'te' && ratio(take) > 1.035).map((take) => take.topic)).toEqual(['mcp-errors-network']);
  });

  it('are measured at the voices config/channel.json has', () => {
    const config = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {voice: {voices: Record<string, {pace?: number; tempo?: number; endingTempo?: number}>}};
    for (const language of ['en', 'te'] as const) {
      const voice = config.voice.voices[language]!;
      expect({pace: voice.pace, tempo: voice.tempo, endingTempo: voice.endingTempo ?? voice.tempo}, language).toEqual(MEASURED.voices[language]);
    }
  });

  it('have a row for every 3-minute Short of days 1 to 5 as it was last handed over, in each language whose voice is measured', () => {
    // content/manual-posts.json records the narration each video was handed over with (`spokenSha256`, from the
    // report.json of the run that made it); of a video handed over more than once, the latest post is the take it plays
    // now. Each of those takes is measured, or "every take" is not true of the spread: Day 4's Telugu
    // mcp-resources-hardware was left out of the first measurement, and nothing said so until a review. A video of these
    // days recorded again and handed over fails here until its take is a row of the fixture, and the spread is worked
    // out again with it. The ledger records the words, not the take: one recorded again from the same words is not told
    // apart here.
    const topics = loadLessons().lessons.slice(0, 5).flatMap((lesson) => lesson.topics);
    const posts = loadManualPosts().filter((post) => post.format === 'short3');
    const rows = MEASURED.takes.map((take) => `${take.topic} ${take.language} ${take.spokenSha256}`);
    // No take is a row twice.
    expect(new Set(rows).size).toBe(rows.length);
    const unmeasured: string[] = [];
    for (const topic of topics) {
      for (const language of Object.keys(MEASURED.voices) as Array<'en' | 'te'>) {
        // The latest post of the video; of two of one day, the later in the file.
        const handed = posts
          .filter((post) => post.topicId === topic && post.language === language)
          .reduce<ManualPost | undefined>((latest, post) => (latest === undefined || post.date >= latest.date ? post : latest), undefined);
        expect(handed?.spokenSha256, `${topic} ${language}`).toBeDefined();
        if (!rows.includes(`${topic} ${language} ${handed!.spokenSha256}`)) unmeasured.push(`${topic} ${language}`);
      }
    }
    // Fifteen videos, each in English and in Telugu: 30 takes, the four second takes and Day 5's six among them. The
    // first takes of those four are rows besides, of narrations no longer handed over.
    expect(topics).toHaveLength(15);
    expect(unmeasured).toEqual([]);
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
    // On 21 December 2026 every one of the 24 first takes, and when Day 5 was handed over its six; a storyboard written
    // again since is no longer the narration its take says. The four English narrations lengthened on 21 December are
    // what their second takes say, and no longer what their first takes do.
    expect(matched).toBeGreaterThan(0);
  });

  it('put a calibrated estimate, the mean of the spread, within a few seconds of what each take played, and the spread around every one', () => {
    for (const language of ['en', 'te'] as const) {
      const takes = MEASURED.takes.filter((take) => take.language === language);
      const middle = mean(ratios(language));
      const errors = takes.map((take) => take.estimatedSeconds * middle - played(take));
      // On average within two and a half seconds in English and four in Telugu, each within six in English and nine and a
      // half in Telugu: a take can differ that much from another of the same length of text, which is why the budget
      // holds the whole spread and not the mean.
      expect(mean(errors.map(Math.abs)), language).toBeLessThan(language === 'en' ? 2.5 : 4);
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
    expect(english).toEqual({min: 2680, max: 2710});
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

  it('would have refused the English narrations of days 1 to 4 as they were first recorded, each of which played under 2:48, nine of the twelve under 2:45', () => {
    // The twelve first takes: each of a narration written before the budget was calibrated.
    const takes = firstEnglish();
    expect(takes).toHaveLength(12);
    for (const take of takes) {
      expect(take.spokenCharacters, take.topic).toBeLessThan(narrationCharsAt(1.05, 1, take.scenes).min);
      expect(played(take), take.topic).toBeLessThan(168);
    }
    expect(takes.filter((take) => played(take) < OWNER_WINDOW.min).length).toBe(9);
  });

  it("has had every English narration written to it play inside the owner's 2:45 to 2:58, and two of the three Telugu ones: Day 5's Telugu mcp-errors-network played 2:58.9", () => {
    // The takes recorded from a narration written to the calibrated budget: the second takes of 21 December 2026, of the
    // four English narrations of days 3 and 4 that had played under 2:45 (Day 3's videos 2 and 3, Day 4's videos 1 and
    // 2), and the six takes of Day 5, the first day written to it in English and in Telugu.
    const takes = MEASURED.takes.filter(calibrated);
    expect(takes.map((take) => `${take.topic} ${take.language}`)).toEqual([
      'mcp-tools-network en',
      'mcp-tools-hardware en',
      'mcp-tools-resources-prompts en',
      'mcp-resources-network en',
      'mcp-tool-errors en',
      'mcp-tool-errors te',
      'mcp-errors-network en',
      'mcp-errors-network te',
      'mcp-errors-hardware en',
      'mcp-errors-hardware te',
    ]);
    expect(secondTakes()).toHaveLength(4);
    expect(day5()).toHaveLength(6);
    expect(day5().every(calibrated)).toBe(true);
    expect({min: SHORT3_RULES.budget.seconds.min, max: SHORT3_RULES.maxPlayedSeconds}).toEqual(OWNER_WINDOW);
    for (const take of takes) {
      const language = take.language as 'en' | 'te';
      const at = `${take.topic} ${language}`;
      // Each is inside the spread the rules now hold for its voice, with nothing given.
      const {low, high} = spreadOf(language);
      expect(ratio(take), at).toBeGreaterThanOrEqual(low);
      expect(ratio(take), at).toBeLessThanOrEqual(high);
      if (language !== 'en') continue;
      // An English narration is inside the budget of its own scenes, as the rules now hold it for its voice, and its
      // take played inside the owner's window.
      const {min, max} = narrationCharsAt(MEASURED.voices.en.tempo, MEASURED.voices.en.endingTempo, take.scenes, voiceOf('en'));
      expect(take.spokenCharacters, at).toBeGreaterThanOrEqual(min);
      expect(take.spokenCharacters, at).toBeLessThanOrEqual(max);
      expect(played(take), at).toBeGreaterThanOrEqual(OWNER_WINDOW.min);
      expect(played(take), at).toBeLessThanOrEqual(OWNER_WINDOW.max);
    }
    // 2:47.4, 2:52.8, 2:50.5 and 2:52.2, where their first takes had played 2:38.8, 2:42.7, 2:39.0 and 2:43.8.
    expect(secondTakes().map((take) => Number(played(take).toFixed(2)))).toEqual([167.4, 172.77, 170.53, 172.23]);
    const firstOf = (take: Take): Take => firstEnglish().find((each) => each.topic === take.topic)!;
    expect(secondTakes().map((take) => Number(played(firstOf(take)).toFixed(2)))).toEqual([158.8, 162.67, 159, 163.77]);
    // Day 5 in English: 2:50.0, 2:57.7 and 2:51.5. In Telugu: 2:46.1, 2:58.9 and 2:46.6, the second over the owner's
    // 2:58, a tenth under the format's 179 s.
    const day5In = (language: 'en' | 'te'): Take[] => day5().filter((take) => take.language === language);
    expect(day5In('en').map((take) => Number(played(take).toFixed(2)))).toEqual([170.03, 177.73, 171.53]);
    expect(day5In('te').map((take) => Number(played(take).toFixed(2)))).toEqual([166.07, 178.93, 166.57]);
    expect(day5In('te').filter((take) => played(take) > OWNER_WINDOW.max).map((take) => take.topic)).toEqual(['mcp-errors-network']);
    expect(Math.max(...day5In('te').map(played))).toBeLessThan(179);
    expect(Math.min(...day5In('te').map(played))).toBeGreaterThanOrEqual(OWNER_WINDOW.min);
  });

  it('holds the four second takes too: one played shorter against its estimate than any before it, so its floor is 5 or 10 characters higher and its top where it was', () => {
    const takes = secondTakes();
    // They were written to the budget the twelve first takes gave, by a spread of 0.939 to 0.993: 2,675 to 2,710 for 21
    // scenes, 2,680 to 2,715 for 20.
    const before = spreadOver(firstEnglish());
    expect(before).toEqual({low: 0.939, high: 0.993});
    const budgetBefore = (scenes: number) => narrationCharsAt(1.05, 1, scenes, {...voiceOf('en'), takes: before});
    expect([budgetBefore(21), budgetBefore(20)]).toEqual([{min: 2675, max: 2710}, {min: 2680, max: 2715}]);
    for (const take of takes) {
      expect(take.spokenCharacters, take.topic).toBeGreaterThanOrEqual(budgetBefore(take.scenes).min);
      expect(take.spokenCharacters, take.topic).toBeLessThanOrEqual(budgetBefore(take.scenes).max);
    }
    // One of them, of Day 3's mcp-tools-network, then played 0.9378 of its estimate, shorter than that spread: inside the
    // owner's window all the same, at 2:47.4, but "by every take measured" was no longer true of the budget.
    expect(takes.filter((take) => ratio(take) < before.low).map((take) => [take.topic, Number(ratio(take).toFixed(4))])).toEqual([['mcp-tools-network', 0.9378]]);
    expect(takes.filter((take) => ratio(take) > before.high)).toEqual([]);
    // With the four in the measurement the spread is 0.937 to 0.993: for 21 scenes 2,680 to 2,710, for 20 2,685 to 2,715,
    // and the four narrations are inside that too (the test before this one). No take played longer against its estimate
    // than the longest before, so every top is where it was; every floor is 5 or 10 characters higher. Day 5's three
    // English takes, inside that spread, left it where it was.
    expect(spreadOf('en')).toEqual({low: 0.937, high: 0.993});
    expect(spreadOver(MEASURED.takes.filter((take) => take.language === 'en' && !dayOf(5).includes(take.topic)))).toEqual(spreadOf('en'));
    expect([narrationCharsAt(1.05, 1, 21), narrationCharsAt(1.05, 1, 20)]).toEqual([{min: 2680, max: 2710}, {min: 2685, max: 2715}]);
    for (let scenes = 8; scenes <= 28; scenes++) {
      const [was, now] = [budgetBefore(scenes), narrationCharsAt(1.05, 1, scenes)];
      expect(now.max, `${scenes} scenes`).toBe(was.max);
      expect([5, 10], `${scenes} scenes`).toContain(now.min - was.min);
    }
  });

  it("holds Day 5's Telugu takes too: one played longer against its estimate than any before it, so every Telugu top is 20 or 25 characters lower", () => {
    const takes = day5().filter((take) => take.language === 'te');
    // They were written to the budget the twelve first Telugu takes gave, by a spread of 0.954 to 1.035: 2,380 to 2,420
    // for 21 scenes.
    const before = spreadOver(MEASURED.takes.filter((take) => take.language === 'te' && !calibrated(take)));
    expect(before).toEqual({low: 0.954, high: 1.035});
    const budgetBefore = (scenes: number) => narrationCharsAt(0.94, 0.94, scenes, {...voiceOf('te'), takes: before});
    expect(budgetBefore(21)).toEqual({min: 2380, max: 2420});
    for (const take of takes) {
      expect(take.spokenCharacters, take.topic).toBeGreaterThanOrEqual(budgetBefore(take.scenes).min);
      expect(take.spokenCharacters, take.topic).toBeLessThanOrEqual(budgetBefore(take.scenes).max);
    }
    // One of them, of mcp-errors-network, then played 1.0440 of its estimate, longer than that spread: 178.93 s, over the
    // owner's 2:58, so "by every take measured" was no longer true of the budget's top. None played shorter.
    expect(takes.filter((take) => ratio(take) > before.high).map((take) => [take.topic, Number(ratio(take).toFixed(4))])).toEqual([['mcp-errors-network', 1.044]]);
    expect(takes.filter((take) => ratio(take) < before.low)).toEqual([]);
    // With the three in the measurement the spread is 0.954 to 1.045: every top 20 or 25 characters lower, 2,395 for 21
    // scenes, and every floor the budget's room under its top, as before. The three narrations, 2,413 to 2,418
    // characters, are over that top now: voiced, so validate says so as a warning.
    expect(spreadOf('te')).toEqual({low: 0.954, high: 1.045});
    for (let scenes = 8; scenes <= 28; scenes++) {
      const [was, now] = [budgetBefore(scenes), narrationCharsAt(0.94, 0.94, scenes, voiceOf('te'))];
      expect([20, 25], `${scenes} scenes`).toContain(was.max - now.max);
      expect(now.min, `${scenes} scenes`).toBe(now.max - SHORT3_RULES.budget.room);
    }
    for (const take of takes) expect(take.spokenCharacters, take.topic).toBeGreaterThan(narrationCharsAt(0.94, 0.94, take.scenes, voiceOf('te')).max);
  });

  it('keeps the Telugu top where the take that played longest stays under 2:58, and its floor 40 characters under it', () => {
    const telugu = narrationCharsAt(0.94, 0.94, 21, voiceOf('te'));
    expect(telugu).toEqual({min: 2355, max: 2395});
    expect(estimatedAt(telugu.max, 'te', 21) * spreadOf('te').high).toBeLessThanOrEqual(SHORT3_RULES.budget.seconds.max);
    // The Telugu takes spread wider than the window: at the floor, the take that played shortest would play under 2:45
    // (Day 1's what-is-mcp, 4.5% shorter than estimated); a take of the mean, 0.5% longer, would play it at about 2:47.
    expect(estimatedAt(telugu.min, 'te', 21) * spreadOf('te').low).toBeLessThan(165);
    expect(estimatedAt(telugu.min, 'te', 21) * mean(ratios('te'))).toBeGreaterThan(167);
    // Three Telugu takes of narrations over that top played 178.9 s, a tenth under the format's 179: Day 2's
    // mcp-message-hardware and mcp-transports, written before the budget, and Day 5's mcp-errors-network, written under
    // the top of 2,420 the twelve first takes gave.
    const longest = MEASURED.takes.filter((each) => each.language === 'te' && played(each) > 178).map((each) => [each.topic, each.spokenCharacters > telugu.max]);
    expect(longest).toEqual([['mcp-message-hardware', true], ['mcp-transports', true], ['mcp-errors-network', true]]);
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
    expect(lines[0]).toMatch(/^error: English narration is 28\d\d spoken characters; a 3-minute Short of 21 scenes takes 2680 to 2710 /);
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
