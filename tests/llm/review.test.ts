import {describe, expect, it} from 'vitest';
import type {Storyboard} from '../../src/core/storyboard';
import {HOOK_MOTION_BY_S, MAX_QUIET_S} from '../../src/llm/guide';
import {formatFindings, reviewStoryboard} from '../../src/llm/review';
import {narration, storyboard} from './fixtures';

const all = ['en', 'hi', 'te'] as const;
const report = (board: unknown, languages: ReadonlyArray<'en' | 'hi' | 'te'> = all, recentTitles: string[] = []): string =>
  formatFindings(reviewStoryboard(board, {languages, recentTitles}).findings);

const edit = (change: (board: Storyboard) => void): Storyboard => {
  const board = storyboard(all);
  change(board);
  return board;
};

describe('reviewStoryboard', () => {
  it('has nothing to say about a storyboard that follows the guide', () => {
    const review = reviewStoryboard(storyboard(all), {languages: all});
    expect(review.findings).toEqual([]);
    expect(review.storyboard).not.toBeNull();
  });

  it('reports schema problems with their path and returns no storyboard', () => {
    const review = reviewStoryboard({...storyboard(), title: 'x'.repeat(40)}, {languages: ['en']});
    expect(review.storyboard).toBeNull();
    expect(formatFindings(review.findings)).toMatch(/^ERROR title: /);
  });

  it('turns validator warnings into items worth one more round', () => {
    const short = edit((board) => {
      for (const scene of board.scenes) scene.narration.en = narration('en', undefined, 0.5);
    });
    expect(report(short, ['en'])).toMatch(/IMPROVE narration\.en: English narration is estimated at only \d+s/);
  });

  it('wants a language that was asked for', () => {
    expect(report(storyboard(['en']), ['en', 'hi'])).toContain('ERROR narration.hi: the Hindi narration is missing from every scene');
  });

  it('flags digits in narration, in any script', () => {
    const board = edit((b) => {
      b.scenes[0]!.narration.en += ' It handles 99 of them.';
      b.scenes[1]!.narration.hi += ' ९९ बार।';
    });
    const text = report(board);
    expect(text).toContain('IMPROVE scenes[0].narration.en: write numbers as words, not digits (found "99")');
    expect(text).toContain('IMPROVE scenes[1].narration.hi: write numbers as words, not digits (found "९९")');
  });

  it('requires Hindi and Telugu sentences in their own script, and accepts code-mixed text', () => {
    const board = edit((b) => {
      b.scenes[0]!.narration.hi = '{one}Yeh request {two}agle server par {three}jaati hai aur {four}wahan rukti hai.';
      b.scenes[0]!.narration.te = '{one}Ee request {two}tarvati server ki {three}veltundi akkada {four}aagutundi.';
    });
    const text = report(board);
    expect(text).toContain('ERROR scenes[0].narration.hi: this must be Hindi written in Devanagari script');
    expect(text).toContain('ERROR scenes[0].narration.te: this must be Telugu written in Telugu script');
    expect(text).not.toMatch(/scenes\[1\]\.narration\.(hi|te): this must be/);
  });

  it('holds every language to the English cue markers and their order', () => {
    const board = edit((b) => {
      b.scenes[0]!.narration.hi = narration('hi', ['one', 'two', 'three', 'four', 'extra']);
      b.scenes[1]!.narration.te = narration('te', ['two', 'one', 'three', 'four']);
    });
    const text = report(board);
    expect(text).toContain('ERROR scenes[0].narration.hi: the cue markers must be exactly those of the English narration of this scene: {one} {two} {three} {four}. Not in the English: {extra}.');
    expect(text).toContain('ERROR scenes[1].narration.te: the cue markers must come in the same order');
    expect(text).toContain('found {two} {one} {three} {four}');
  });

  it(`wants something to move in the first ${HOOK_MOTION_BY_S} seconds`, () => {
    const late = edit((b) => {
      b.scenes[0]!.narration.en = `Nothing is happening here for quite a long while yet, please keep waiting. ${narration('en')}`;
    });
    expect(report(late, ['en'])).toMatch(/IMPROVE scenes\[0\]\.narration\.en: nothing moves until about \d+\.\d seconds in/);

    const still = edit((b) => {
      const visual = b.scenes[0]!.visual;
      if (visual.type === 'diagram') visual.steps = [];
      b.scenes[0]!.narration.en = narration('en', []) + ' The request moves on to the next server and waits.';
    });
    expect(report(still, ['en'])).toContain('the first scene has no steps, so the opening is a still picture');
  });

  it(`points at a stretch of more than ${MAX_QUIET_S} seconds with nothing new on screen, quoting what is said`, () => {
    const quiet = storyboard(['en']);
    const visual = quiet.scenes[2]!.visual;
    if (visual.type === 'diagram') visual.steps = visual.steps!.filter((step) => step.at === 'one');
    quiet.scenes[2]!.narration.en = quiet.scenes[2]!.narration.en.replace(/\{(two|three|four)\}/g, '');
    const text = report(quiet, ['en']);
    expect(text).toMatch(/IMPROVE scenes\[2\]\.visual: nothing new happens on screen for about \d+ seconds, from \d+s to \d+s, while the voice says "request moves on to the next/);
    // The other scenes still have a step every few seconds.
    expect(text.split('\n')).toHaveLength(1);
  });

  it('checks the YouTube text against what the upload accepts', () => {
    const board = edit((b) => {
      b.youtube.en.title = 'Load balancing <explained>';
      b.youtube.hi!.description = 'क'.repeat(1900);
      b.youtube.te!.hashtags = ['#systemdesign'];
      b.youtube.te!.title = `${'A very long title that keeps going and going '.repeat(2)}ok`;
    });
    const text = report(board, all, []);
    expect(text).toContain('ERROR youtube.en.title: remove "<" and ">"');
    expect(text).toContain('ERROR youtube.hi.description: the description is 5700 bytes; YouTube allows 5000');
    expect(text).toContain('IMPROVE youtube.te.hashtags: give exactly 3 hashtags (found 1)');
    expect(text).toMatch(/IMPROVE youtube\.te\.title: the title is \d+ characters; keep it under 70/);
  });

  it('notices a title that a recent video already used', () => {
    const board = storyboard(['en']);
    expect(report(board, ['en'], [board.youtube.en.title.toUpperCase()])).toContain('IMPROVE youtube.en.title: this title was already used by a recent video');
  });

  it('asks for fewer rows and fewer notes than the schema would allow', () => {
    const board = edit((b) => {
      const visual = b.scenes[0]!.visual;
      if (visual.type !== 'diagram') return;
      visual.nodes.push({id: 'a', kind: 'box', label: 'A'}, {id: 'b', kind: 'box', label: 'B'}, {id: 'c', kind: 'box', label: 'C'});
      visual.rows.push(['a'], ['b'], ['c']);
      visual.steps!.push({at: 'one', do: 'note', text: 'First'}, {at: 'two', do: 'note', text: 'Second'}, {at: 'three', do: 'note', text: 'Third'});
    });
    const text = report(board, ['en']);
    expect(text).toContain('IMPROVE scenes[0].visual.rows: 6 rows make the boxes too small on a phone; use at most 5');
    expect(text).toContain('IMPROVE scenes[0].visual.steps: 3 notes in one scene');
  });
});
