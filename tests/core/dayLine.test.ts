/**
 * The day line (the owner, 19 December 2026): every 3-minute Short of a day keeps its hook's question as it is, and
 * right after it says which day of the series it is, "Day <N> of learning AI, from zero to hero.", N the place of its
 * lesson in content/lessons.json (`checkDayLine` in src/core/validate.ts). Tried on video 1 remade
 * (tests/fixtures/shorts3/the-template.json), handed over before the day line, with the day given as an option.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {SpokenBrand} from '../../src/core/brand';
import type {Language} from '../../src/core/languages';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {checkStoryboard, dayInWords, dayLine, dayOfLine, isDayLine, type CheckOptions, type Issue} from '../../src/core/validate';

const TEMPLATE = 'tests/fixtures/shorts3/the-template.json';
const SERIES: SpokenBrand = {spokenName: 'Akhil Reddy Danda', hookLine: "Want to know how? Here's how.", subscribeLine: 'If this is helping, tap subscribe.', outroAsk: 'Want to know?'};
const QUESTION = '[curious] {can}Can an AI that only {writes}writes words {find}find a real order in a {db}real database?';
const AFTER = "{want}Want to know how? {here}Here's how.";
const TELUGU_AFTER = '{want}ఎలాగో తెలుసుకోవాలా? {here}ఇదిగో ఇలా.';

const video = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(TEMPLATE, 'utf8')));
/** Video 1 with its Telugu narration copied from the English, so that each language can be changed on its own. */
function withTelugu(board: StoryboardV2 = video()): StoryboardV2 {
  for (const scene of board.scenes) scene.narration.te = scene.narration.en;
  board.youtube.te = board.youtube.en;
  return board;
}
/** The board whose hook says, in `language`, its question, then `middle` (nothing if empty), then the hook line. */
function hookSaying(middle: string, language: Language = 'en', board: StoryboardV2 = language === 'en' ? video() : withTelugu()): StoryboardV2 {
  const after = language === 'en' ? AFTER : TELUGU_AFTER;
  board.scenes[0]!.narration[language] = [QUESTION, middle, after].filter((part) => part.length > 0).join(' ');
  return board;
}
const check = (board: StoryboardV2, options: CheckOptions = {}): Issue[] => checkStoryboard(board, {pace: () => 0.94, series: SERIES, day: () => 1, ...options});
/** What is said of the day line at the hook of a language, at its level. */
const dayFindings = (issues: readonly Issue[], language: Language = 'en'): string[] =>
  issues.filter((issue) => issue.path === `scenes[0].narration.${language}` && /day line|which day/.test(issue.message)).map((issue) => `${issue.level}: ${issue.message}`);
/** What is said of the shape of the hook: a sentence more than the question and the hook line. */
const shapeFindings = (issues: readonly Issue[], language: Language = 'en'): string[] =>
  issues.filter((issue) => issue.path === `scenes[0].narration.${language}` && /says more|sentences/.test(issue.message)).map((issue) => issue.message);
const VOICED = ' It is voiced already, as it was handed over: this matters only if the narration is written again.';

describe('the day line', () => {
  it('writes the day in words, as the voice reads it, and recognises it in words or digits', () => {
    expect([1, 2, 12, 20, 21, 30, 99].map(dayInWords)).toEqual(['one', 'two', 'twelve', 'twenty', 'twenty-one', 'thirty', 'ninety-nine']);
    expect(() => dayInWords(0)).toThrow();
    expect(() => dayInWords(100)).toThrow();
    expect(dayLine(1, 'en')).toBe('Day one of learning AI, from zero to hero.');
    expect(dayLine(21, 'te')).toBe('Day twenty-one, AI ని zero to hero నేర్చుకుందాం.');
    expect(dayOfLine('Day one of learning AI, from zero to hero.')).toBe(1);
    expect(dayOfLine('day 12 of learning AI, from zero to hero!')).toBe(12);
    expect(dayOfLine('Day twenty one, AI ని zero to hero నేర్చుకుందాం.')).toBe(21);
    expect(dayOfLine('Day seventeen of learning AI, from zero to hero.')).toBe(17);
    // "Day" and a number alone, or "zero to hero" alone, is not the day line.
    expect(isDayLine('Day one, the shop opened.')).toBe(false);
    expect(isDayLine('From zero to hero in a week.')).toBe(false);
    expect(isDayLine('Monday one more order came in, zero to hero.')).toBe(false);
  });

  it('passes a hook that says it right after its question, in English word for word and in Telugu in its own words', () => {
    const board = hookSaying('{day}Day one of learning AI, from zero to hero.');
    hookSaying('{day}Day one, AI ని zero to hero నేర్చుకుందాం.', 'te', withTelugu(board));
    const issues = check(board);
    expect(dayFindings(issues)).toEqual([]);
    expect(dayFindings(issues, 'te')).toEqual([]);
    // It is no sentence more between the question and the hook line, in either language.
    expect(shapeFindings(issues)).toEqual([]);
    expect(shapeFindings(issues, 'te')).toEqual([]);
    // Digits say the same day.
    expect(dayFindings(check(hookSaying('{day}Day 1 of learning AI, from zero to hero.')))).toEqual([]);
  });

  it('is an error when the hook does not say it, in every language', () => {
    const issues = check(hookSaying('', 'te'));
    const missing = (line: string): string =>
      `error: the hook does not say which day of the series this is: this video is in day 1 of content/lessons.json. Right after the hook's question, say the day line: "${line}"`;
    expect(dayFindings(issues)).toEqual([missing('Day one of learning AI, from zero to hero.')]);
    expect(dayFindings(issues, 'te')).toEqual([missing('Day one, AI ని zero to hero నేర్చుకుందాం.')]);
  });

  it('is an error when it says another day than its lesson has', () => {
    const issues = check(hookSaying('{day}Day two of learning AI, from zero to hero.'), {day: () => 3});
    expect(dayFindings(issues)).toEqual([
      'error: the day line says "Day two of learning AI, from zero to hero.", but this video is in day 3 of content/lessons.json, as the other videos of its day are: "Day three of learning AI, from zero to hero."',
    ]);
    const telugu = check(hookSaying('{day}Day two, AI ని zero to hero నేర్చుకుందాం.', 'te'));
    expect(dayFindings(telugu, 'te')).toEqual([
      'error: the day line says "Day two, AI ని zero to hero నేర్చుకుందాం.", but this video is in day 1 of content/lessons.json, as the other videos of its day are: "Day one, AI ని zero to hero నేర్చుకుందాం."',
    ]);
  });

  it('is said word for word in English, and right after the question', () => {
    expect(dayFindings(check(hookSaying('{day}Day one of AI, zero to hero.')))).toEqual([
      'error: the day line is said "Day one of AI, zero to hero."; every video of the series says it word for word: "Day one of learning AI, from zero to hero."',
    ]);
    const board = video();
    board.scenes[0]!.narration.en = `${QUESTION} ${AFTER} {day}Day one of learning AI, from zero to hero.`;
    expect(dayFindings(check(board))).toEqual([
      'error: the day line "Day one of learning AI, from zero to hero." comes right after the hook\'s question, before the hook line: the question first, then the day, then "Want to know how? Here\'s how."',
    ]);
  });

  it('is a warning for a narration voiced already, which was handed over without it', () => {
    const issues = check(hookSaying(''), {voiced: () => true});
    expect(dayFindings(issues)).toEqual([
      `warning: the hook does not say which day of the series this is: this video is in day 1 of content/lessons.json. Right after the hook's question, say the day line: "Day one of learning AI, from zero to hero."${VOICED}`,
    ]);
  });

  it('is asked of no storyboard in no day, nor of a channel that is no series', () => {
    // A topic no lesson lists, or a check without the plan.
    expect(dayFindings(check(hookSaying(''), {day: () => undefined}))).toEqual([]);
    expect(dayFindings(checkStoryboard(hookSaying(''), {pace: () => 0.94, series: SERIES}))).toEqual([]);
    // A channel with none of the series' lines: its Shorts are no series, and have no days.
    expect(dayFindings(checkStoryboard(hookSaying(''), {pace: () => 0.94, day: () => 1}))).toEqual([]);
    expect(dayFindings(checkStoryboard(hookSaying(''), {pace: () => 0.94, series: {}, day: () => 1}))).toEqual([]);
  });

  it('leaves a sentence more than the day line a sentence more', () => {
    const issues = check(hookSaying('{day}Day one of learning AI, from zero to hero. Nothing connects the two.'));
    expect(shapeFindings(issues)).toEqual([
      'the hook says more than its question and the hook line ("Nothing connects the two."). A sentence between them answers the question before the picture does: move it into the first teach scene.',
    ]);
  });

  it('counts a day line as a sentence more in a video of no day, and a second one in any video', () => {
    const middle = '{day}Day one of learning AI, from zero to hero.';
    const more = (said: string): string =>
      `the hook says more than its question and the hook line ("${said}"). A sentence between them answers the question before the picture does: move it into the first teach scene.`;
    expect(shapeFindings(check(hookSaying(middle), {day: () => undefined}))).toEqual([more('Day one of learning AI, from zero to hero.')]);
    expect(shapeFindings(check(hookSaying(`${middle} Day one of learning AI, from zero to hero.`)))).toEqual([more('Day one of learning AI, from zero to hero.')]);
  });
});
