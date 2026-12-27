import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {sceneStartSeconds} from '../../src/core/resolve';
import {storyboardSchema, type Storyboard} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {storyboardLanguages} from '../../src/core/validate';
import {HOOK_MAX_WORDS, HOOK_MOTION_BY_S, MAX_QUIET_S} from '../../src/llm/guide';
import {formatFindings, reviewStoryboard} from '../../src/llm/review';
import {narration, narrationWithMovedCue, storyboard} from './fixtures';
import {useTestChannel} from '../pipeline/project';

// What this file's code checks a storyboard with reads config/channel.json for the channel's pace and stage:
// the channel the tests are written for, not the owner's.
useTestChannel();

const all = ['en', 'hi', 'te'] as const;
const report = (board: unknown, languages: ReadonlyArray<'en' | 'hi' | 'te'> = all, recentTitles: string[] = []): string =>
  formatFindings(reviewStoryboard(board, {languages, recentTitles}).findings);

type DiagramSteps = NonNullable<Extract<Storyboard['scenes'][number]['visual'], {type: 'diagram'}>['steps']>;

/**
 * What the review says about a committed storyboard and has not been dealt with, by the start of
 * each finding. These are older than the test that runs the review over every committed storyboard,
 * and dealing with them changes a storyboard that has been produced, which then has to be produced
 * again. Any other finding fails the test, and so does one of these once it is gone.
 */
const KNOWN_FINDINGS: Record<string, string[]> = {
  'load-balancing.json': [
    'IMPROVE youtube.hi.title: the title is 80 characters',
    'IMPROVE youtube.te.title: the title is 79 characters',
    'IMPROVE scenes[0].narration.hi: in Hindi, nothing moves until about 4.0 seconds in',
    // 5.2 s on the estimated timing, but 4.8 s on the Hindi take that is recorded and produced (out/load-balancing/hi/timing.json):
    // the video keeps to the limit, and moving {scale} would change the storyboard of three finished videos for an estimate.
    'IMPROVE scenes[3].narration.hi: in Hindi, nothing new happens on screen for about 5 seconds, from 43s to 48s',
  ],
};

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

  it('flags symbols a voice cannot read, and leaves ordinary punctuation alone', () => {
    const board = edit((b) => {
      b.scenes[0]!.narration.en += ' That is 50% of TCP/IP traffic → gone (really).';
      b.scenes[1]!.narration.en += ' It\'s fine: a well-known, "simple" rule; is it not? Yes!';
    });
    const text = report(board, ['en']);
    expect(text).toContain('IMPROVE scenes[0].narration.en: take the symbols out of the narration (found "%", "/", "→", "(", ")")');
    expect(text).not.toMatch(/scenes\[1\]\.narration\.en: take the symbols/);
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

  it('wants a hook line, and a short one', () => {
    const none = edit((b) => {
      delete b.hook;
    });
    expect(report(none, ['en'])).toMatch(/^IMPROVE hook: there is no hook\. Add a "hook"/);

    const long = edit((b) => {
      b.hook = 'One server for all of us';
    });
    expect(report(long, ['en'])).toBe('');
    long.hook = 'One tiny server for all of us';
    expect(report(long, ['en'])).toBe(`IMPROVE hook: the hook is 7 words; it is on screen for 2.5 seconds, so keep it to ${HOOK_MAX_WORDS} or fewer`);
  });

  it('keeps a note out of the strip while the hook line or the end card is in it', () => {
    const addNote = (scene: number, at: string, near?: string) =>
      edit((b) => {
        const visual = b.scenes[scene]!.visual;
        if (visual.type === 'diagram') visual.steps!.push({at, do: 'note', text: 'Round robin', ...(near ? {near} : {})});
      });
    const last = storyboard(all).scenes.length - 1;

    expect(report(addNote(0, 'one'), ['en'])).toMatch(/^IMPROVE scenes\[0\]\.visual\.steps\[4\]: this note appears about 0\.\d seconds in, on top of the hook line.*give it a "near"/);
    expect(report(addNote(last, '@90%'), ['en'])).toMatch(new RegExp(`^IMPROVE scenes\\[${last}\\]\\.visual\\.steps\\[4\\]: this note is still up when the narration ends and the end card takes the same strip`));

    // Above a node it is in nobody's way, and so is any note in the middle of the video.
    expect(report(addNote(0, 'one', 'lb'), ['en'])).toBe('');
    expect(report(addNote(last, '@90%', 'lb'), ['en'])).toBe('');
    expect(report(addNote(0, 'four'), ['en'])).toBe('');
    expect(report(addNote(1, 'one'), ['en'])).toBe('');
    expect(report(addNote(last, 'one'), ['en'])).toBe('');

    // Without a hook line the strip is free at the start.
    const noHook = addNote(0, 'one');
    delete noHook.hook;
    expect(report(noHook, ['en'])).not.toContain('on top of the hook line');
  });

  it('leaves the picture alone when asked to check only the words', () => {
    const board = edit((b) => {
      delete b.hook;
      b.scenes[0]!.narration.en = `Nothing is happening here for quite a long while yet, please keep waiting. ${narration('en')} It is 99 percent done.`;
    });
    const words = formatFindings(reviewStoryboard(board, {languages: ['en'], picture: false}).findings);
    expect(words).toContain('write numbers as words');
    expect(words).not.toContain('hook');
    expect(words).not.toContain('nothing moves');
    expect(words).not.toContain('nothing new happens');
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

  it(`asks another language to put the marker of the first step on one of its first words, when only that language moves late`, () => {
    // The Hindi of the opening says {one} on the last word of its first sentence: the English moves at once, the Hindi
    // seconds later. Its writer may only change words: the marker that fires the first step is the one to move.
    const late = edit((b) => {
      b.scenes[0]!.narration.hi = narrationWithMovedCue('hi', 'one', 'later');
    });
    expect(report(late, ['en', 'te'])).toBe('');
    expect(report(late)).toMatch(
      new RegExp(
        `^IMPROVE scenes\\[0\\]\\.narration\\.hi: in Hindi, nothing moves until about \\d+\\.\\d seconds in\\. Something must move within the first ${HOOK_MOTION_BY_S} seconds: ` +
          `put \\{one\\} on one of its first four or five words, keeping the markers in the order of the English$`,
      ),
    );
    // Followed, the advice ends it.
    expect(report(edit((b) => {
      b.scenes[0]!.narration.hi = narration('hi');
    }))).toBe('');

    // When the first step fires at a share of the opening, no word decides when anything moves, in any language: the
    // finding stays on the picture, naming the language, and the Hindi writer is not asked to mend it.
    const shared = edit((b) => {
      const visual = b.scenes[0]!.visual;
      if (visual.type === 'diagram') visual.steps = visual.steps!.map((step) => (step.at === 'one' ? {...step, at: '@40%'} : step));
      for (const language of all) b.scenes[0]!.narration[language] = b.scenes[0]!.narration[language]!.replace('{one}', '');
    });
    const lines = report(shared).split('\n').filter((line) => /nothing moves/.test(line));
    expect(lines).toEqual([
      expect.stringMatching(/^IMPROVE scenes\[0\]\.narration\.en: nothing moves until about \d+\.\d seconds in\. Something must move .*: put a cue marker on one of the first four or five words and fire a step from it$/),
      expect.stringMatching(/^IMPROVE scenes\[0\]\.visual: in Hindi, nothing moves until about \d+\.\d seconds in\. Something must move .*: put a cue marker on one of the first four or five words and fire a step from it$/),
      expect.stringMatching(/^IMPROVE scenes\[0\]\.visual: in Telugu, nothing moves until about \d+\.\d seconds in\. /),
    ]);

    // When the first step fires at a share of the opening that comes in time in English, and only this Hindi, whose
    // opening is longer, moves late, the first marker is not the one to move: on an early word, {two} would fire its
    // step before the one at 12%, out of the order they play in in English. That step comes sooner only as the whole
    // opening is said more briefly, which is the Hindi writer's to do.
    const atShare = (hindi: string): Storyboard =>
      edit((b) => {
        const visual = b.scenes[0]!.visual;
        if (visual.type === 'diagram') visual.steps = visual.steps!.map((step) => (step.at === 'one' ? {...step, at: '@12%'} : step));
        for (const language of all) b.scenes[0]!.narration[language] = b.scenes[0]!.narration[language]!.replace('{one}', '');
        b.scenes[0]!.narration.hi = hindi;
      });
    const longer = narration('hi', undefined, 1.2).replace('{one}', '');
    expect(report(atShare(longer), ['en', 'te'])).toBe('');
    const told = report(atShare(longer));
    expect(told).toMatch(
      new RegExp(
        `^IMPROVE scenes\\[0\\]\\.narration\\.hi: in Hindi, nothing moves until about \\d+\\.\\d seconds in\\. Something must move within the first ${HOOK_MOTION_BY_S} seconds: ` +
          `say all of "problem" more briefly, in \\d+\\.\\d seconds or less \\(it takes \\d+\\.\\d, the English \\d+\\.\\d\\): ` +
          `its first step fires at 12% of the scene, which no word decides, so it comes sooner only as the whole scene does, not only the words before it$`,
      ),
    );
    // In what order the step at 12% and the step of {two} play, in a language.
    const order = (board: Storyboard, language: 'en' | 'hi'): string[] => {
      const says = estimateTiming(board, language).scenes[0]!;
      const share = says.start + 0.12 * (says.end - says.start);
      return says.cueTimes.two! < share ? ['two', '@12%'] : ['@12%', 'two'];
    };
    expect(order(atShare(longer), 'en')).toEqual(['@12%', 'two']);
    // Followed to the letter, the last words of the opening left out until it is said in the seconds named: it moves in
    // time, and the two steps play in the order of the English.
    const most = Number(/in (\d+\.\d) seconds or less/.exec(told)![1]);
    let opening = longer;
    for (let says = estimateTiming(atShare(opening), 'hi').scenes[0]!; says.end - says.start > most; says = estimateTiming(atShare(opening), 'hi').scenes[0]!) {
      opening = `${opening.replace(/\.$/, '').split(' ').slice(0, -1).join(' ').replace(/[,.]$/, '')}.`;
    }
    expect(report(atShare(opening))).toBe('');
    expect(order(atShare(opening), 'hi')).toEqual(['@12%', 'two']);
    // The marker put on an early word instead, as the finding used to ask: the opening moves in time, but {two} plays first.
    const sentences = longer.split('. ');
    const early = [sentences[0]!.replace(/^(\S+ \S+) /, '$1 {two}'), sentences[1]!.replace('{two}', ''), ...sentences.slice(2)].join('. ');
    expect(report(atShare(early))).not.toMatch(/nothing moves/);
    expect(order(atShare(early), 'hi')).toEqual(['two', '@12%']);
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

  it('measures the stretches with nothing new on screen in every language, and sends one only a language has to its narration', () => {
    // The Hindi of the third scene puts {three} on the last word of its sentence, as a verb at the end would: the same
    // words, but the highlight comes seconds later than in the English.
    const late = edit((b) => {
      b.scenes[2]!.narration.hi = narrationWithMovedCue('hi', 'three', 'later');
    });
    expect(report(late, ['en', 'te'])).toBe('');
    expect(report(late)).toMatch(
      new RegExp(
        `^IMPROVE scenes\\[2\\]\\.narration\\.hi: in Hindi, nothing new happens on screen for about \\d+ seconds, from \\d+s to \\d+s, while the voice says "[^"]+"\\. ` +
          `Put \\{three\\} on an earlier word, keeping the markers in the order of the English \\(at most ${MAX_QUIET_S} seconds without a step\\)$`,
      ),
    );

    // A stretch that ends where no word decides, the end of the voice here, is mended by putting the marker that starts it on a later word.
    const early = edit((b) => {
      b.scenes[3]!.narration.te = narrationWithMovedCue('te', 'four', 'earlier');
    });
    expect(report(early, ['en', 'hi'])).toBe('');
    expect(report(early)).toMatch(/^IMPROVE scenes\[3\]\.narration\.te: in Telugu, nothing new happens on screen for about \d+ seconds, from \d+s to \d+s, while the voice says "[^"]+"\. Put \{four\} on a later word/);
  });

  it('leaves a stretch that the picture leaves still in every language on the picture, naming the language', () => {
    // The third scene keeps only its first step, so every language says the rest of it over a still picture. No marker
    // can mend that, and the writer of the Hindi or the Telugu, who may only change words, is not asked to.
    const quiet = edit((b) => {
      const visual = b.scenes[2]!.visual;
      if (visual.type === 'diagram') visual.steps = visual.steps!.filter((step) => step.at === 'one');
      for (const language of all) b.scenes[2]!.narration[language] = b.scenes[2]!.narration[language]!.replace(/\{(two|three|four)\}/g, '');
    });
    const lines = report(quiet).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^IMPROVE scenes\[2\]\.visual: nothing new happens on screen for about \d+ seconds, from \d+s to \d+s, while the voice says "request moves on to the next/);
    for (const [line, name] of [
      [lines[1], 'Hindi'],
      [lines[2], 'Telugu'],
    ] as const) {
      expect(line).toMatch(
        new RegExp(
          `^IMPROVE scenes\\[2\\]\\.visual: in ${name}, nothing new happens on screen for about \\d+ seconds, from \\d+s to \\d+s, while the voice says "[^"]+"\\. ` +
            `Add a cue marker and a step in that stretch so every sentence shows something \\(at most ${MAX_QUIET_S} seconds without a step\\)$`,
        ),
      );
    }
  });

  it('compares a stretch with the same stretch of the story in English, counting all that happens in it there', () => {
    // The highlight of "spread" fires at 45% of the scene instead of on {three}. In English that falls between {two} and
    // {four}, which are six seconds apart. This Hindi says {two} only in its third sentence and {four} on its last word, so
    // there it falls before {two}: {one} to the highlight and {two} to {four} are still in Hindi only, and its markers mend that.
    const board = edit((b) => {
      const visual = b.scenes[1]!.visual;
      if (visual.type === 'diagram') visual.steps = visual.steps!.map((step) => (step.at === 'three' ? {...step, at: '@45%'} : step));
      for (const language of all) b.scenes[1]!.narration[language] = b.scenes[1]!.narration[language]!.replace('{three}', '');
      const sentences = b.scenes[1]!.narration.hi!.replace(/\{\w+\}/g, '').split('. ');
      const last = sentences[3]!.split(' ');
      last[last.length - 1] = `{four}${last[last.length - 1]}`;
      b.scenes[1]!.narration.hi = [`{one}${sentences[0]}`, sentences[1], `{two}${sentences[2]}`, last.join(' ')].join('. ');
    });
    expect(report(board, ['en', 'te'])).toBe('');
    const lines = report(board).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^IMPROVE scenes\[1\]\.narration\.hi: in Hindi, nothing new happens on screen for about \d+ seconds, .* Put \{one\} on a later word/);
    expect(lines[1]).toMatch(/^IMPROVE scenes\[1\]\.narration\.hi: in Hindi, nothing new happens on screen for about \d+ seconds, .* Put \{four\} on an earlier word/);
  });

  /**
   * The fixture with its third scene opening as its second ended: Server 2 is highlighted at the end of "spread", and
   * "failure" sets that again at "@start". Nothing new happens on screen between the last step of "spread" and the
   * first of "failure", and in English that is a few seconds.
   */
  const carriedIntoFailure = (): Storyboard =>
    edit((b) => {
      const visual = b.scenes[2]!.visual;
      if (visual.type === 'diagram') visual.steps = [{at: '@start', do: 'highlight', ids: ['s2'], color: 'green'}, ...visual.steps!];
    });

  it('asks for the marker that starts a stretch to come later when the one that ends it is the first of a later scene', () => {
    // The Hindi of "spread" puts {four} on the second word of the sentence before its own: from there to {one}, the first
    // word of "failure", nothing new happens for seconds longer than in English. {one} cannot come any earlier.
    const board = carriedIntoFailure();
    board.scenes[1]!.narration.hi = narrationWithMovedCue('hi', 'four', 'earlier');
    expect(report(board, ['en', 'te'])).toBe('');
    expect(report(board)).toMatch(
      new RegExp(
        `^IMPROVE scenes\\[1\\]\\.narration\\.hi: in Hindi, nothing new happens on screen for about \\d+ seconds, from \\d+s to \\d+s, while the voice says "[^"]+"\\. ` +
          `Put \\{four\\} on a later word, keeping the markers in the order of the English \\(at most ${MAX_QUIET_S} seconds without a step\\)$`,
      ),
    );
  });

  it('names the marker of a shared word that can move without passing another, so the markers keep the order of the English', () => {
    const still = (path: string, advice: string): RegExp =>
      new RegExp(
        `^IMPROVE ${path.replace(/[[\].]/g, '\\$&')}: in Hindi, nothing new happens on screen for about \\d+ seconds, from \\d+s to \\d+s, while the voice says "[^"]+"\\. ` +
          `${advice.replace(/[{}]/g, '\\$&')}, keeping the markers in the order of the English \\(at most ${MAX_QUIET_S} seconds without a step\\)$`,
      );
    // The Hindi of "takeaway" says {three} and {four} on one word, and nothing new happens from there to the end of the
    // voice. {three} cannot go later without passing {four}: it is {four} that can.
    const shared = (text: string): Storyboard =>
      edit((b) => {
        b.scenes[3]!.narration.hi = text;
      });
    const sentences = narration('hi').split('. ');
    const together = [sentences[0], sentences[1], sentences[2]!.replace('{three}', '{three}{four}'), sentences[3]!.replace('{four}', '')].join('. ');
    expect(report(shared(together), ['en', 'te'])).toBe('');
    expect(report(shared(together))).toMatch(still('scenes[3].narration.hi', 'Put {four} on a later word'));
    // Followed, the advice brings the markers back in order and the stretch to an end; the other would break the order.
    expect(report(shared(together.replace('{three}{four}', '{three}').replace(/\. ([^.]+)\.$/, '. {four}$1.')))).toBe('');
    expect(report(shared(together.replace(/\{three\}\{four\}(\S+) /, '{four}$1 {three}')))).toMatch(/^ERROR scenes\[3\]\.narration\.hi: the cue markers must come in the same order as in the English narration/);

    // The same at the end of a stretch, where the first of the markers is the one that can come sooner, whatever the
    // order the steps are listed in: here "spread" lists the step of {four} before that of {three}.
    const sooner = edit((b) => {
      const visual = b.scenes[1]!.visual;
      if (visual.type === 'diagram') visual.steps = [visual.steps![0]!, visual.steps![1]!, visual.steps![3]!, visual.steps![2]!];
      b.scenes[1]!.narration.hi = [sentences[0], sentences[1], sentences[2]!.replace('{three}', ''), sentences[3]!.replace('{four}', '{three}{four}')].join('. ');
    });
    expect(report(sooner, ['en', 'te'])).toBe('');
    expect(report(sooner)).toMatch(still('scenes[1].narration.hi', 'Put {three} on an earlier word'));
  });

  it('names the marker that the English fires inside a stretch no marker bounds, which this language fires outside it', () => {
    // In "failure" the first and the third step fire at a share of the scene. The English says {two} between them; this
    // Hindi says it on the last word of the third sentence, after the third step: from the first step to the third
    // nothing new happens in Hindi for seconds longer than five. {two} coming back into that stretch is what mends it.
    const sentences = narration('hi').replace(/\{(one|three)\}/g, '').split('. ');
    const third = sentences[2]!.split(' ');
    third[third.length - 1] = `{two}${third[third.length - 1]}`;
    const later = [sentences[0], sentences[1]!.replace('{two}', ''), third.join(' '), sentences[3]].join('. ');
    const shares = (hindi: string): Storyboard =>
      edit((b) => {
        const visual = b.scenes[2]!.visual;
        if (visual.type === 'diagram') visual.steps = visual.steps!.map((step) => (step.at === 'one' ? {...step, at: '@5%'} : step.at === 'three' ? {...step, at: '@55%'} : step));
        for (const language of all) b.scenes[2]!.narration[language] = b.scenes[2]!.narration[language]!.replace(/\{(one|three)\}/g, '');
        b.scenes[2]!.narration.hi = hindi;
      });
    expect(report(shares(later), ['en', 'te'])).toBe('');
    expect(report(shares(later))).toMatch(
      new RegExp(
        `^IMPROVE scenes\\[2\\]\\.narration\\.hi: in Hindi, nothing new happens on screen for about \\d+ seconds, from \\d+s to \\d+s, while the voice says "[^"]+"\\. ` +
          `Put \\{two\\} on an earlier word, so that it comes in this stretch as it does in the English, keeping the markers in the order of the English \\(at most ${MAX_QUIET_S} seconds without a step\\)$`,
      ),
    );
    // Followed, the advice ends it.
    expect(report(shares(narration('hi').replace(/\{(one|three)\}/g, '')))).toBe('');
  });

  it('asks the narration of a language to say a whole scene more briefly when a stretch between two shares of it is still in that language only', () => {
    // In "failure" the highlight and the second message fire at a share of the scene instead of on a word, and this
    // Hindi says the scene in more words than the English: the stretch between them is longer in Hindi only, and no
    // marker can move to end it. It is 35% of the scene, however long the scene is said: saying only its own words
    // more briefly shortens it by a third of that. The scene is what has to be shorter, which is the Hindi writer's to do.
    const shares = (scale: number): Storyboard =>
      edit((b) => {
        const visual = b.scenes[2]!.visual;
        if (visual.type === 'diagram') visual.steps = visual.steps!.map((step) => (step.at === 'two' ? {...step, at: '@25%'} : step.at === 'three' ? {...step, at: '@60%'} : step));
        for (const language of all) b.scenes[2]!.narration[language] = b.scenes[2]!.narration[language]!.replace(/\{(two|three)\}/g, '');
        b.scenes[2]!.narration.hi = narration('hi', ['one', 'two', 'three', 'four'], scale).replace(/\{(two|three)\}/g, '');
      });
    expect(report(shares(1.3), ['en', 'te'])).toBe('');
    const said = report(shares(1.3));
    expect(said).toMatch(
      new RegExp(
        `^IMPROVE scenes\\[2\\]\\.narration\\.hi: in Hindi, nothing new happens on screen for about \\d+ seconds, from \\d+s to \\d+s, while the voice says "[^"]+"\\. ` +
          `Say all of "failure" more briefly, in \\d+\\.\\d seconds or less \\(it takes \\d+\\.\\d, the English \\d+\\.\\d\\): ` +
          `no cue marker starts or ends this stretch, which is 35% of the scene and shortens only as the whole scene does \\(at most ${MAX_QUIET_S} seconds without a step\\)$`,
      ),
    );
    // Followed to the letter, the scene said in the seconds it names, the stretch ends.
    const [most, takes] = /in (\d+\.\d) seconds or less \(it takes (\d+\.\d)/.exec(said)!.slice(1).map(Number) as [number, number];
    expect(most).toBeLessThan(takes);
    const scale = (1.3 * most) / takes;
    expect(report(shares(scale))).toBe('');
    // Only the words of the stretch cut to the English's length, as the advice used to ask: the scene loses a third of
    // what they lose, and so does the stretch, which stays still for too long.
    expect(report(shares(1.3 - 0.3 * 0.35))).toMatch(/Say all of "failure" more briefly/);
  });

  it('asks for the length of the scene a still stretch runs from when it runs from a share of that scene to the next picture', () => {
    // "calls" sends at 15% and at 50% of the scene, and "store" opens on a picture of its own. This Hindi says "calls" in
    // twice the English's time: from the second send to the next picture nothing new happens for seconds longer than
    // five, in Hindi only, and no marker starts or ends that stretch. It is half of "calls", however long that is said,
    // and the pause before the next picture.
    const hindi =
      'App API को एक request भेजता है, और API उसका जवाब तुरंत देता है। फिर app एक और request भेजता है, और API फिर से जवाब देता है, बिना रुके, बिना थके, पूरे दिन, बार बार, लगातार, हर user के लिए।';
    const crossShare = (calls: string): Storyboard =>
      storyboardSchema.parse({
        schemaVersion: 1,
        topicId: 'cross-share',
        title: 'Cross Share',
        kicker: 'Probe',
        youtube: {
          en: {title: 'Cross share probe', description: 'Probe.', tags: ['probe'], hashtags: ['#probe']},
          hi: {title: 'Cross share probe', description: 'Probe.', tags: ['probe'], hashtags: ['#probe']},
        },
        scenes: [
          {
            id: 'calls',
            visual: {
              type: 'diagram',
              rows: [['p', 'q']],
              nodes: [
                {id: 'p', kind: 'client', label: 'App'},
                {id: 'q', kind: 'server', label: 'API'},
              ],
              edges: [{from: 'p', to: 'q'}],
              steps: [
                {at: '@15%', do: 'send', path: ['p', 'q']},
                {at: '@50%', do: 'send', path: ['p', 'q']},
              ],
            },
            narration: {en: 'The app sends a request to the API, and the API answers it right away. Then it sends one more request.', hi: calls},
          },
          {
            id: 'store',
            visual: {
              type: 'diagram',
              rows: [['x'], ['y']],
              nodes: [
                {id: 'x', kind: 'database', label: 'DB'},
                {id: 'y', kind: 'cache', label: 'Cache'},
              ],
              edges: [{from: 'x', to: 'y'}],
              steps: [
                {at: 'go', do: 'send', path: ['x', 'y']},
                {at: 'back', do: 'send', path: ['x', 'y']},
              ],
            },
            narration: {
              en: 'Behind the API sits a database. It {go}copies hot rows into a cache, and the cache {back}answers the next read in a fraction of the time the database would take.',
              hi: 'API के पीछे एक database है। वो hot rows को {go}cache में copy करता है, और अगली read का जवाब cache {back}तुरंत दे देता है, database से कहीं ज़्यादा तेज़।',
            },
          },
        ],
      });
    const still = (board: Storyboard): string[] =>
      formatFindings(reviewStoryboard(board, {languages: ['en', 'hi']}).findings)
        .split('\n')
        .filter((line) => line.includes('nothing new happens'));
    const said = still(crossShare(hindi));
    expect(said).toEqual([
      expect.stringMatching(
        new RegExp(
          `^IMPROVE scenes\\[0\\]\\.narration\\.hi: in Hindi, nothing new happens on screen for about \\d+ seconds, from \\d+s to \\d+s, while the voice says "[^"]+"\\. ` +
            `Say all of "calls" more briefly, in \\d+\\.\\d seconds or less \\(it takes \\d+\\.\\d, the English \\d+\\.\\d\\): ` +
            `no cue marker starts or ends this stretch, which runs from 50% of "calls" to the start of "store" and shortens only as the whole of "calls" does \\(at most ${MAX_QUIET_S} seconds without a step\\)$`,
        ),
      ),
    ]);
    // Followed to the letter, "calls" said in the seconds it names, whichever words are left out, the stretch ends.
    const most = Number(/in (\d+\.\d) seconds or less/.exec(said[0]!)![1]);
    const hindiSays = (board: Storyboard): {start: number; end: number; words: Array<{start: number}>} => estimateTiming(board, 'hi').scenes[0]!;
    for (const leaveOut of [(words: string[]) => words.slice(0, -1), (words: string[]) => words.slice(1)]) {
      let calls = hindi;
      while (hindiSays(crossShare(calls)).end - hindiSays(crossShare(calls)).start > most) calls = `${leaveOut(calls.replace(/।$/, '').split(' ')).join(' ').replace(/[,।]$/, '')}।`;
      expect(still(crossShare(calls))).toEqual([]);
    }
    // The advice it used to get, followed to the letter: every word before the stretch kept, and the words in it cut
    // until they take the seconds the English takes over the stretch. The scene loses only what they lose, and the
    // stretch, half of it, half of that: it stays still for too long.
    const english = estimateTiming(crossShare(hindi), 'en');
    const englishTakes = Math.max(1, Math.round(sceneStartSeconds(english, 1) - (english.scenes[0]!.start + english.scenes[0]!.end) / 2));
    const half = hindiSays(crossShare(hindi));
    const first = half.words.findIndex((word) => word.start >= (half.start + half.end) / 2 - 0.01);
    let calls = hindi;
    for (let says = hindiSays(crossShare(calls)); says.end - says.words[first]!.start > englishTakes; says = hindiSays(crossShare(calls))) {
      calls = `${calls.replace(/।$/, '').split(' ').slice(0, -1).join(' ').replace(/[,।]$/, '')}।`;
    }
    expect(still(crossShare(calls))).toEqual([expect.stringMatching(/Say all of "calls" more briefly/)]);
  });

  it('asks the scenes a still stretch runs through across a cut to come nearer the English, with the pause between them at its longest', () => {
    // From 75% of "spread" to 5% of "failure", which carries the picture on: still for seconds longer than five in this
    // Hindi only, whose "spread" is long enough that the pauses between scenes are short. Saying the scenes more briefly
    // leaves more time to share out, and the pause between them grows with it.
    const across = (spread: string, failure: string): Storyboard =>
      edit((b) => {
        const before = b.scenes[1]!.visual;
        if (before.type === 'diagram') before.steps = before.steps!.map((step) => (step.at === 'four' ? {...step, at: '@75%'} : step));
        const after = b.scenes[2]!.visual;
        if (after.type === 'diagram') after.steps = [{at: '@start', do: 'highlight', ids: ['s2'], color: 'green'}, ...after.steps!.map((step) => (step.at === 'one' ? {...step, at: '@5%'} : step))];
        for (const language of all) {
          b.scenes[1]!.narration[language] = b.scenes[1]!.narration[language]!.replace('{four}', '');
          b.scenes[2]!.narration[language] = b.scenes[2]!.narration[language]!.replace('{one}', '');
        }
        b.scenes[1]!.narration.hi = spread;
        b.scenes[2]!.narration.hi = failure;
      });
    const spread = narration('hi', undefined, 1.4).replace('{four}', '');
    const failure = narration('hi').replace('{one}', '');
    expect(report(across(spread, failure), ['en', 'te'])).toBe('');
    const said = report(across(spread, failure));
    expect(said).toMatch(
      new RegExp(
        `^IMPROVE scenes\\[1\\]\\.narration\\.hi: in Hindi, nothing new happens on screen for about \\d+ seconds, from \\d+s to \\d+s, while the voice says "[^"]+"\\. ` +
          `Say all of "spread" more briefly, in \\d+\\.\\d seconds or less \\(it takes \\d+\\.\\d, the English \\d+\\.\\d\\), and all of "failure" in \\d+\\.\\d or less \\(it takes \\d+\\.\\d, the English \\d+\\.\\d\\): ` +
          `no cue marker starts or ends this stretch, which runs from 75% of "spread" to 5% of "failure" and shortens only as the scenes it runs through do \\(at most ${MAX_QUIET_S} seconds without a step\\)$`,
      ),
    );
    // Each comes nearer the English, and neither is asked to be shorter than the English is.
    const asked = [...said.matchAll(/in (\d+\.\d) (?:seconds )?or less \(it takes (\d+\.\d), the English (\d+\.\d)\)/g)].map((match) => match.slice(1).map(Number) as [number, number, number]);
    expect(asked).toHaveLength(2);
    for (const [most, takes, englishTakes] of asked) {
      expect(most).toBeLessThan(takes);
      expect(most).toBeGreaterThanOrEqual(englishTakes - 0.1);
    }
    // Followed to the letter, the last words of each left out until it is said in the seconds it names, the stretch ends.
    const saysFor = (board: Storyboard, scene: number): number => {
      const says = estimateTiming(board, 'hi').scenes[scene]!;
      return says.end - says.start;
    };
    const shorter = (text: string): string => `${text.replace(/\.$/, '').split(' ').slice(0, -1).join(' ').replace(/[,.]$/, '')}.`;
    let [nowSpread, nowFailure] = [spread, failure];
    while (saysFor(across(nowSpread, nowFailure), 1) > asked[0]![0]) nowSpread = shorter(nowSpread);
    while (saysFor(across(nowSpread, nowFailure), 2) > asked[1]![0]) nowFailure = shorter(nowFailure);
    expect(report(across(nowSpread, nowFailure))).toBe('');
    // The pause between the two grew as the scenes came down: counted as it was, the stretch would not have ended.
    const pause = (board: Storyboard): number => {
      const says = estimateTiming(board, 'hi').scenes;
      return says[2]!.start - says[1]!.end;
    };
    expect(pause(across(nowSpread, nowFailure))).toBeGreaterThan(pause(across(spread, failure)) + 0.25);
  });

  it('asks a narration long enough that its pauses are short for lengths that still end its still stretches once the pauses grow', () => {
    // This Hindi is so long that the timeline lays out short pauses between its scenes. Two of its stretches with nothing
    // new on screen are bounded by no marker that can move: from the last send of "calls", at 50% of it, to the picture
    // of "fill", which is half of "calls" and the hold before that picture; and from the picture of "tail" to its first
    // send, at 40% of it, which is the pause before its first word and 40% of the scene. Saying a scene more briefly
    // leaves more spare time to share out between scenes, and both pauses grow, up to the longest the timeline lays out
    // (0.35 s and 0.6 s): counted as they are now, the lengths asked for would leave each stretch still for too long.
    const POOL = {
      en: 'the request moves on to the next server and waits there while the others keep working on theirs'.split(' '),
      hi: 'request अगले server पर जाती है और वहाँ थोड़ी देर रुकती है जबकि बाक़ी अपना काम करते रहते हैं'.split(' '),
    };
    const END = {en: '.', hi: '।'} as const;
    /** At least `chars` characters of narration, the pool's words over and over, with markers on the words given. */
    const words = (language: 'en' | 'hi', chars: number, markers: Record<number, string> = {}): string => {
      const said: string[] = [];
      for (let size = 0; size < chars || said.length === 0; size += Array.from(said[said.length - 1]!).length + 1) said.push(POOL[language][said.length % POOL[language].length]!);
      for (const [at, cue] of Object.entries(markers)) said[Number(at)] = `{${cue}}${said[Number(at)]}`;
      return `${said.join(' ')}${END[language]}`;
    };
    /** Narration that only adds length: its markers, `count` of them, spread over it, each with a send. */
    const busy = (language: 'en' | 'hi', prefix: string, count: number): {text: string; cues: string[]} => {
      const length = words(language, 125).split(' ').length;
      const markers = Object.fromEntries(Array.from({length: count}, (_, k) => [Math.floor((k * length) / count), `${prefix}${k + 1}`]));
      return {text: words(language, 125, markers), cues: Object.values(markers)};
    };
    const two = {type: 'diagram', rows: [['p', 'q']], nodes: [{id: 'p', kind: 'client', label: 'App'}, {id: 'q', kind: 'server', label: 'API'}], edges: [{from: 'p', to: 'q'}]};
    const stacked = {type: 'diagram', rows: [['x'], ['y']], nodes: [{id: 'x', kind: 'database', label: 'DB'}, {id: 'y', kind: 'cache', label: 'Cache'}], edges: [{from: 'x', to: 'y'}]};
    const three = {
      type: 'diagram',
      rows: [['u', 'v', 'w']],
      nodes: [{id: 'u', kind: 'user', label: 'User'}, {id: 'v', kind: 'loadbalancer', label: 'LB'}, {id: 'w', kind: 'server', label: 'Server'}],
      edges: [{from: 'u', to: 'v'}, {from: 'v', to: 'w'}],
    };
    const sends = (at: readonly string[], path: string[]) => at.map((cue) => ({at: cue, do: 'send', path}));
    const [fill, fill2] = [busy('en', 'f', 4), busy('en', 'g', 4)];
    const hindi = {
      calls:
        'App API को एक request भेजता है, और API उसका जवाब तुरंत देता है। फिर app एक और request भेजता है, और API फिर से जवाब देता है, बिना रुके, बिना थके, पूरे दिन, बार बार, लगातार, हर user के लिए।',
      fill: busy('hi', 'f', 4).text,
      fill2: busy('hi', 'g', 4).text,
      tail: words('hi', 240, {26: 't1', 32: 't2'}),
      store: words('hi', 120, {0: 's1', 8: 's2'}),
    };
    type Said = typeof hindi;
    const long = (hi: Said): Storyboard =>
      storyboardSchema.parse({
        schemaVersion: 1,
        topicId: 'long-pause',
        title: 'Long Pause',
        kicker: 'Probe',
        hook: 'One probe. Short pauses.',
        youtube: {
          en: {title: 'Long pause probe', description: 'Probe.', tags: ['probe'], hashtags: ['#probe']},
          hi: {title: 'Long pause probe', description: 'Probe.', tags: ['probe'], hashtags: ['#probe']},
        },
        scenes: [
          {
            id: 'calls',
            visual: {...two, steps: sends(['@5%', '@15%', '@30%', '@50%'], ['p', 'q'])},
            narration: {en: 'The app sends a request to the API, and the API answers it right away. Then it sends one more request.', hi: hi.calls},
          },
          {id: 'fill', visual: {...stacked, steps: sends(fill.cues, ['x', 'y'])}, narration: {en: fill.text, hi: hi.fill}},
          {id: 'fill2', visual: {...two, steps: sends(fill2.cues, ['p', 'q'])}, narration: {en: fill2.text, hi: hi.fill2}},
          {id: 'tail', visual: {...three, steps: sends(['@40%', 't1', 't2'], ['u', 'v', 'w'])}, narration: {en: words('en', 150, {13: 't1', 19: 't2'}), hi: hi.tail}},
          {id: 'store', visual: {...stacked, steps: sends(['s1', 's2'], ['x', 'y'])}, narration: {en: words('en', 120, {0: 's1', 8: 's2'}), hi: hi.store}},
        ],
      });
    /** What the review asks of the Hindi of a scene to end a still stretch: say all of it in at most this many seconds. */
    const asked = (hi: Said): Record<string, number> =>
      Object.fromEntries(
        formatFindings(reviewStoryboard(long(hi), {languages: ['en', 'hi']}).findings)
          .split('\n')
          .filter((line) => line.includes('in Hindi, nothing new happens'))
          .flatMap((line) => [...line.matchAll(/Say all of "(\w+)" more briefly, in (\d+\.\d) seconds or less/g)].map((match) => [match[1]!, Number(match[2])])),
      );
    const timing = (hi: Said) => estimateTiming(long(hi), 'hi');
    const saidIn = (hi: Said, scene: keyof Said): number => {
      const says = timing(hi).scenes[Object.keys(hindi).indexOf(scene)]!;
      return says.end - says.start;
    };
    const before = asked(hindi);
    expect(Object.keys(before).sort()).toEqual(['calls', 'tail']);
    // As said now: the hold before the picture of "fill" and the pause from the picture of "tail" to its first word are short.
    const hold = (hi: Said): number => sceneStartSeconds(timing(hi), 1) - timing(hi).scenes[0]!.end;
    const preRoll = (hi: Said): number => timing(hi).scenes[3]!.start - sceneStartSeconds(timing(hi), 3);
    expect(hold(hindi)).toBeLessThan(0.3);
    expect(preRoll(hindi)).toBeLessThan(0.3);

    for (const scene of ['calls', 'tail'] as const) {
      const most = before[scene]!;
      expect(most).toBeLessThan(saidIn(hindi, scene));
      // Followed to the letter: the last words of the scene left out (never one with a marker) until it is said in the
      // seconds named, then the shortest of words put back while it still is, so that it is said in as nearly those
      // seconds as words allow. The stretch ends, every pause grown as long as the timeline lays it out.
      const sentence = (said: readonly string[]): string => `${said.join(' ').replace(/[,।]+$/, '')}।`;
      const kept = hindi[scene].split(' ');
      const say = (said: readonly string[]): number => saidIn({...hindi, [scene]: sentence(said)}, scene);
      while (say(kept) > most) kept.splice(kept.findLastIndex((word) => !word.includes('{')), 1);
      while (say([...kept, 'न']) <= most) kept.push('न');
      const followed = {...hindi, [scene]: sentence(kept)};
      expect(saidIn(followed, scene), scene).toBeGreaterThan(most - 0.2);
      expect(asked(followed)[scene], scene).toBeUndefined();
      expect(scene === 'calls' ? hold(followed) : preRoll(followed), scene).toBeGreaterThan(scene === 'calls' ? 0.34 : 0.59);
    }
  });

  it('names both markers of a stretch that runs into a later scene when both can move, with the scene of the other one', () => {
    // As above, and the Hindi of "failure" also puts its {one} on the last word of its sentence.
    const board = carriedIntoFailure();
    board.scenes[1]!.narration.hi = narrationWithMovedCue('hi', 'four', 'earlier');
    board.scenes[2]!.narration.hi = narrationWithMovedCue('hi', 'one', 'later');
    expect(report(board, ['en', 'te'])).toBe('');
    expect(report(board)).toMatch(
      new RegExp(
        `^IMPROVE scenes\\[1\\]\\.narration\\.hi: in Hindi, nothing new happens on screen for about \\d+ seconds, from \\d+s to \\d+s, while the voice says "[^"]+"\\. ` +
          `Put \\{four\\} on a later word, or the \\{one\\} of "failure" on an earlier word, keeping the markers in the order of the English \\(at most ${MAX_QUIET_S} seconds without a step\\)$`,
      ),
    );
  });

  it('keeps a note out of the hook line and the end card on the timing of every language', () => {
    // A note fired from {two}, which the Hindi of the first scene puts on its second word: under the hook line in Hindi only.
    const early = edit((b) => {
      const visual = b.scenes[0]!.visual;
      if (visual.type === 'diagram') visual.steps!.push({at: 'two', do: 'note', text: 'Round robin'});
      b.scenes[0]!.narration.hi = narrationWithMovedCue('hi', 'two', 'earlier');
    });
    expect(report(early, ['en', 'te'])).toBe('');
    expect(report(early)).toMatch(
      /^IMPROVE scenes\[0\]\.narration\.hi: in Hindi, the note "Round robin" appears about 0\.\d seconds in, on top of the hook line, which is in the same strip under the diagram for the first 2\.5 seconds\. Put \{two\} on a later word, keeping the markers in the order of the English$/m,
    );

    // A note fired from {four}, which the Telugu of the last scene puts on its last word: still up under the end card in Telugu only.
    const late = edit((b) => {
      const visual = b.scenes[3]!.visual;
      if (visual.type === 'diagram') visual.steps!.push({at: 'four', do: 'note', text: 'Round robin'});
      b.scenes[3]!.narration.te = narrationWithMovedCue('te', 'four', 'later');
    });
    expect(report(late, ['en', 'hi'])).toBe('');
    expect(report(late)).toMatch(
      /^IMPROVE scenes\[3\]\.narration\.te: in Telugu, the note "Round robin" is still up when the narration ends and the end card takes the same strip under the diagram\. Put \{four\} on an earlier word, keeping the markers in the order of the English, at least 3 seconds before the last word$/m,
    );
  });

  /**
   * The fixture with a quiet stretch across the start of its third scene. Every scene of the fixture
   * draws the same picture, so each one continues the one before it. The second scene ends with
   * Server 2 highlighted, which the third sets again at "@start": it opens as the second ended.
   */
  const quietAcrossStart = (): Storyboard => {
    const board = storyboard(['en']);
    const visual = board.scenes[2]!.visual;
    if (visual.type === 'diagram') visual.steps = [{at: '@start', do: 'highlight', ids: ['s2'], color: 'green'}, ...visual.steps!.filter((step) => step.at !== 'one')];
    board.scenes[2]!.narration.en = board.scenes[2]!.narration.en.replace('{one}', '');
    return board;
  };

  it('measures a quiet stretch across the start of a scene that keeps its picture', () => {
    const board = quietAcrossStart();
    const text = report(board, ['en']);
    // From the last step of the second scene to the first of the third nothing moves for 7 seconds,
    // though each scene on its own is still for less than the limit.
    expect(text).toMatch(/IMPROVE scenes\[1\]\.visual: nothing new happens on screen for about 7 seconds, from 22s to 29s/);
    expect(text.split('\n')).toHaveLength(1);

    // The same gap is fine when the third scene draws another picture: that picture building itself is something new.
    const other = structuredClone(board);
    const next = other.scenes[2]!.visual;
    if (next.type === 'diagram') {
      next.rows = [['users'], ['lb'], ['s2', 's1']];
    }
    expect(report(other, ['en'])).toBe('');
  });

  it('counts the start of a scene that keeps its picture when the picture changes there', () => {
    const opensWith = (change: (steps: DiagramSteps) => DiagramSteps): string => {
      const board = quietAcrossStart();
      const visual = board.scenes[2]!.visual;
      if (visual.type === 'diagram') visual.steps = change(visual.steps!);
      return report(board, ['en']);
    };
    // The highlight the second scene ended with goes out as the third begins: that is something new on screen.
    expect(opensWith((steps) => steps.filter((step) => step.at !== '@start'))).toBe('');
    // So is a badge the second scene did not have.
    expect(opensWith((steps) => [...steps, {at: '@start', do: 'badge', id: 's1', text: 'busy'}])).toBe('');
    // A note at the start plays, wherever it is listed.
    expect(opensWith((steps) => [...steps, {at: '@start', do: 'note', text: 'Round robin'}])).toBe('');
    // State set again at the start is in place wherever it is listed: the scene still opens as the second ended.
    expect(opensWith((steps) => [...steps.filter((step) => step.at !== '@start'), {at: '@start', do: 'highlight', ids: ['s2'], color: 'green'}])).toMatch(
      /nothing new happens on screen for about 7 seconds, from 22s to 29s/,
    );
  });

  it('has nothing to say about the committed storyboards, in any of their languages', () => {
    const folder = new URL('../../content/storyboards/', import.meta.url);
    const files = fs.readdirSync(folder).filter((name) => name.endsWith('.json'));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const raw: unknown = JSON.parse(fs.readFileSync(new URL(name, folder), 'utf8'));
      // Every storyboard is reviewed in every language it has. English is the channel's language and comes first; Hindi
      // and Telugu are written once their channels start, so a storyboard may have English alone.
      const languages = storyboardLanguages(storyboardSchema.parse(raw));
      expect(languages[0], name).toBe('en');
      expect(['en', 'hi', 'te'].filter((language) => languages.includes(language as 'en')), name).toEqual(languages);
      const said = formatFindings(reviewStoryboard(raw, {languages}).findings)
        .split('\n')
        .filter((line) => line !== '');
      const known = KNOWN_FINDINGS[name] ?? [];
      expect(
        said.filter((line) => !known.some((start) => line.startsWith(start))),
        name,
      ).toEqual([]);
      // A finding that has been dealt with comes off the list.
      expect(
        known.filter((start) => !said.some((line) => line.startsWith(start))),
        name,
      ).toEqual([]);
    }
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

  it('asks for fewer notes than the schema would allow', () => {
    const board = edit((b) => {
      const visual = b.scenes[0]!.visual;
      if (visual.type !== 'diagram') return;
      visual.steps!.push({at: 'one', do: 'note', text: 'First'}, {at: 'two', do: 'note', text: 'Second'}, {at: 'three', do: 'note', text: 'Third'});
    });
    expect(report(board, ['en'])).toContain('IMPROVE scenes[0].visual.steps: 3 notes in one scene');
  });

  it('leaves the number of rows to the schema, which stops at what a phone screen holds', () => {
    const board = edit((b) => {
      const visual = b.scenes[0]!.visual;
      if (visual.type !== 'diagram') return;
      visual.nodes.push({id: 'a', kind: 'box', label: 'A'}, {id: 'b', kind: 'box', label: 'B'}, {id: 'c', kind: 'box', label: 'C'});
      visual.rows.push(['a'], ['b'], ['c']);
    });
    expect(report(board, ['en'])).toMatch(/ERROR scenes\[0\]\.visual\.rows: /);
  });
});
