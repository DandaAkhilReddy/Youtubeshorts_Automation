/**
 * The series: every 3-minute Short of a channel with a spoken name, a hook line or a subscribe line (brand.spokenName,
 * brand.hookLine, brand.subscribeLine) follows one template (`checkSeries` and `checkSeriesShape` in
 * src/core/validate.ts), the owner's of 14 December 2026. It is tried on tests/fixtures/shorts3/the-template.json,
 * video 1 remade on that template, which passes with no finding at all, and on copies of it with one thing changed; and
 * on the three videos handed over on 13 December, before the template, which keep validating once their narration
 * counts as voiced. A changed scene keeps every cue marker it had, all before its first word, so nothing else is found
 * at its narration.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {SpokenBrand} from '../../src/core/brand';
import type {Language} from '../../src/core/languages';
import {codePointLength, parseNarration} from '../../src/core/narration';
import {storyboardV2Schema, type RecapVisual, type SceneRole, type StoryboardV2} from '../../src/core/storyboard';
import {playedPace} from '../../src/core/timing';
import {SHORT3_RULES, asSaid, checkStoryboard, contentWords, isSeries, openingOf, sentencesOf, soundsLike, validateStoryboard, wordsOf, type CheckOptions, type Issue} from '../../src/core/validate';
import {lintStoryboard} from '../../src/video/lint';
import {STAGE, STAGE_WITH_CAPTIONS} from '../../src/video/theme';

/** Video 1, remade on the template. */
const TEMPLATE = 'tests/fixtures/shorts3/the-template.json';
/** The three videos handed over on 13 December, in the order of the series, before the template. */
/**
 * The three Shorts handed over on 13 December, as they were recorded. Video 1 was remade on 14 December, so its handed-over
 * storyboard is kept as a fixture; videos 2 and 3 are still the repository's own.
 */
const HANDED_OVER = ['what-is-mcp', 'mcp-host-client-server', 'mcp-tool-call-flow'].map((topic) =>
  topic === 'what-is-mcp' ? 'tests/fixtures/shorts3/handed-over/what-is-mcp.json' : `content/shorts3/${topic}.json`,
);
const HOOK_LINE = "Want to know how? Here's how.";
const SERIES: SpokenBrand = {spokenName: 'Doctor Punch', hookLine: HOOK_LINE, subscribeLine: 'If this is helping, tap subscribe.', outroAsk: 'Want to know?'};
/** The pace of the owner's English voice as recorded, as config/channel.json has it, which is how its ending is heard. */
const PACE = 0.94;
const VOICED = ' It is voiced already, as it was handed over: this matters only if the narration is written again.';
const FORMULA = '"Can <something the viewer already uses> <do something that sounds impossible for it>?"';
const PLAN = 'Never say the plan or count the parts: move to the next idea with a question in the viewer\'s words ("So how does it get your order?"), and let the header\'s chapter line show where we are.';
const QUESTION = 'Can an AI that only writes words find a real order in a real database?';

const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
const video = (): StoryboardV2 => storyboardV2Schema.parse(read(TEMPLATE));
const indexOf = (board: StoryboardV2, role: SceneRole): number => board.scenes.findIndex((scene) => scene.role === role);
/** Where the narration of the scene of a role is, in the remade video 1. */
const path = (role: SceneRole, language: Language = 'en'): string => `scenes[${indexOf(video(), role)}].narration.${language}`;
const pathOf = (id: string, language: Language = 'en'): string => `scenes[${video().scenes.findIndex((scene) => scene.id === id)}].narration.${language}`;

/** The board with the scene `index` saying `text` in `language`, after the cue markers it had. */
function sayingAt(index: number, text: string, language: Language = 'en', board: StoryboardV2 = video()): StoryboardV2 {
  const scene = board.scenes[index]!;
  const markers = parseNarration(scene.narration.en).order.map((id) => `{${id}}`).join('');
  scene.narration[language] = `${markers}${text}`;
  return board;
}
/** The board with the scene of `role`, or of the id `id`, saying `text`. */
const saying = (role: SceneRole, text: string, language: Language = 'en', board: StoryboardV2 = video()): StoryboardV2 => sayingAt(indexOf(board, role), text, language, board);
const sayingIn = (id: string, text: string, language: Language = 'en', board: StoryboardV2 = video()): StoryboardV2 => sayingAt(board.scenes.findIndex((scene) => scene.id === id), text, language, board);

/** The remade video 1 with its English narration copied into `language` as it is, and its YouTube text, to change scene by scene. */
function alsoIn(language: Language, board: StoryboardV2 = video()): StoryboardV2 {
  for (const scene of board.scenes) scene.narration[language] = scene.narration.en;
  board.youtube[language] = board.youtube.en;
  return board;
}

/**
 * The board with a hook of this question and this line after it, its cue markers as the template has them: the steps of
 * the question's words before its first word, and steps on "Want" and on "Here's".
 */
function hooked(question: string, language: Language = 'en', line = HOOK_LINE): StoryboardV2 {
  const board = language === 'en' ? video() : alsoIn(language);
  const after = line.includes("Here's") ? `{want}${line.replace("Here's", "{here}Here's")}` : `{want}{here}${line}`;
  board.scenes[0]!.narration[language] = `{can}{writes}{find}{db}${question} ${after}`;
  return board;
}
/** A Hindi hook line, in the narrator's own words. */
const HINDI_LINE = 'जानना है कैसे? ये रहा।';
/** A Telugu one. */
const TELUGU_LINE = 'ఎలాగో చూద్దాం.';

const check = (board: StoryboardV2, options: CheckOptions = {}): Issue[] => checkStoryboard(board, {pace: () => PACE, series: SERIES, ...options});
const at = (issues: readonly Issue[], where: string): string[] => issues.filter((issue) => issue.path === where).map((issue) => `${issue.level}: ${issue.message}`);
const errorsAt = (issues: readonly Issue[], where: string): string[] => at(issues, where).filter((line) => line.startsWith('error'));
/** What the hook is found to open with: a greeting, the episode before, an episode's number or the channel's name. */
const openedWith = (issues: readonly Issue[], where: string): string[] => at(issues, where).filter((line) => /^error: the hook opens with (?!"Why")/.test(line));
const matching = (issues: readonly Issue[], where: string, pattern: RegExp): string[] => at(issues, where).filter((line) => pattern.test(line));
/** What is found at a place but how long the ending is heard for, which a changed next scene or outro may make short. */
const besidesEnding = (lines: readonly string[]): string[] => lines.filter((line) => !/the ending, the next scene and the outro, is heard for/.test(line));

describe('the series of a channel', () => {
  it('is a channel with a spoken name, a hook line, a subscribe line or an outro ask', () => {
    expect(isSeries(undefined)).toBe(false);
    expect(isSeries({})).toBe(false);
    expect(isSeries({spokenName: undefined, subscribeLine: undefined})).toBe(false);
    expect(isSeries({spokenName: 'Doctor Punch'})).toBe(true);
    expect(isSeries({subscribeLine: 'If this is helping, tap subscribe.'})).toBe(true);
    expect(isSeries({hookLine: "Want to know how? Here's how."})).toBe(true);
    expect(isSeries({outroAsk: 'Want to know?'})).toBe(true);
    expect(isSeries({spokenName: undefined, hookLine: undefined, subscribeLine: undefined, outroAsk: undefined})).toBe(false);
    expect(isSeries(SERIES)).toBe(true);
  });

  it('passes video 1 remade on the template with no finding at all, and lays it out with nothing to say', () => {
    for (const pace of [1, PACE]) {
      const result = validateStoryboard(read(TEMPLATE), {format: 'short3', pace: () => pace, series: SERIES});
      expect(result.issues, `pace ${pace}`).toEqual([]);
      expect(result.ok).toBe(true);
      // As the first episode, and as one asking back the question an episode before it left open.
      expect(validateStoryboard(read(TEMPLATE), {format: 'short3', pace: () => pace, series: SERIES, previousNext: () => 'Can a model find your order?'}).issues).toEqual([]);
      expect(lintStoryboard(result.storyboard!, {stage: STAGE, pace: () => pace})).toEqual([]);
      expect(lintStoryboard(result.storyboard!, {stage: STAGE_WITH_CAPTIONS, pace: () => pace}).filter((issue) => issue.level === 'error')).toEqual([]);
    }
    // It is the template as written for video 1: its hook, its why scene, and no agenda.
    const board = video();
    const said = (role: SceneRole): string => parseNarration(board.scenes[indexOf(board, role)]!.narration.en).text;
    expect(said('hook')).toBe(`${QUESTION} ${HOOK_LINE}`);
    expect(said('why')).toBe('So how did an AI that only writes words find a real order?');
    expect(board.scenes.map((scene) => scene.role).filter((role) => role !== 'teach')).toEqual(['hook', 'subscribe', 'why', 'recap', 'next', 'outro']);
  });

  it('holds a storyboard to none of it for a channel that is not one, so the fixtures pass as they did', () => {
    for (const file of ['tests/fixtures/shorts3/load-balancing.json', 'tests/fixtures/shorts3/every-picture.json', TEMPLATE]) {
      for (const series of [undefined, {}, {spokenName: undefined, hookLine: undefined, subscribeLine: undefined}]) {
        expect(validateStoryboard(read(file), {format: 'short3', ...(series === undefined ? {} : {series})}).issues, file).toEqual([]);
      }
    }
    // The fixture is older than the template, which a channel that is a series holds it to.
    const held = validateStoryboard(read('tests/fixtures/shorts3/load-balancing.json'), {format: 'short3', series: SERIES});
    expect(held.ok).toBe(false);
    expect(held.issues.map((issue) => `${issue.level} ${issue.path}`)).toEqual([
      'error scenes[4].narration.en',
      'error scenes[11].narration.en',
      'error scenes[11].narration.en',
      'error scenes[12].narration.en',
      'error scenes[0].narration.en',
      'error scenes[0].narration.en',
      'error scenes[0].narration.en',
      'warning scenes[0].narration.en',
      'error scenes[12].narration.en',
      'error scenes[12].narration.en',
      'error scenes[1].narration.en',
      'error scenes[1].narration.en',
      'error scenes[2].narration.en',
      'warning scenes[3].narration.en',
      'error scenes[5].narration.en',
      'warning scenes[5].narration.en',
      'warning scenes[6].narration.en',
      'warning scenes[7].narration.en',
      'error scenes[8].narration.en',
      'error scenes[10].narration.en',
      'warning scenes[11].narration.en',
      'warning scenes[12].narration.en',
      'error scenes[1].role',
      'error scenes',
    ]);
  });

  it('leaves the 59-second storyboards what they were', () => {
    for (const topic of ['load-balancing', 'what-is-mcp', 'mcp-tool-call-flow']) {
      const board = read(`content/storyboards/${topic}.json`);
      expect(validateStoryboard(board, {series: SERIES}).issues, topic).toEqual(validateStoryboard(board).issues);
    }
  });
});

describe('the videos handed over before the template', () => {
  /** The next scene of the episode before each, as the series has it. */
  const previous = (index: number): string | undefined => {
    if (index === 0) return undefined;
    const before = storyboardV2Schema.parse(read(HANDED_OVER[index - 1]!));
    return parseNarration(before.scenes[indexOf(before, 'next')]!.narration.en).text;
  };
  const validated = (index: number, voiced: boolean) =>
    validateStoryboard(read(HANDED_OVER[index]!), {format: 'short3', pace: () => PACE, series: SERIES, voiced: () => voiced, previousNext: () => previous(index)});

  it('pass with warnings only once their narration is voiced, told of each rule of the template once', () => {
    HANDED_OVER.forEach((file, index) => {
      const result = validated(index, true);
      expect(result.ok, file).toBe(true);
      expect(result.issues.filter((issue) => issue.level === 'error'), file).toEqual([]);
      const said = result.issues.map((issue) => issue.message);
      // Each rule once, where it is found first, with how many more places do the same.
      expect(said.filter((message) => /counts the parts of the video|names a part of the video/.test(message)), file).toEqual([
        expect.stringMatching(/^"Three parts:" counts the parts of the video\. .* 3 more places of this narration do the same\. It is voiced already/),
      ]);
      expect(said.filter((message) => message.startsWith('the recap counts')), file).toHaveLength(1);
      for (const found of ['the hook opens with "Why"', 'an agenda reads the plan aloud', 'there is no why scene', 'the recap shows the parts on numbered cards']) {
        expect(said.filter((message) => message.startsWith(found)), `${file}: ${found}`).toHaveLength(1);
      }
      expect(said.filter((message) => message.startsWith('the hook ends')), file).toEqual([
        expect.stringMatching(/Every video of the series asks its question and then says the channel's hook line, word for word \(brand\.hookLine\): "Want to know how\? Here's how\."/),
      ]);
      // The ending they were voiced with, before the ask and under the name the channel had then: each rule of the
      // outro once, as a warning, and "Next episode:" where they say it.
      const outro = result.issues.filter((issue) => issue.path === `scenes[${indexOf(storyboardV2Schema.parse(read(file)), 'outro')}].narration.en`);
      expect(outro.map((issue) => issue.level), file).not.toContain('error');
      for (const found of [/^the outro opens with "Next (episode|lesson): /, /^the outro does not say "Subscribe to Doctor Punch"\. /]) {
        expect(outro.filter((issue) => found.test(issue.message)), `${file}: ${found}`).toHaveLength(1);
      }
      const episode = /Next episode:/.test(JSON.stringify(read(file)));
      expect(outro.filter((issue) => issue.message.startsWith('the outro says "Next episode:')), file).toHaveLength(episode ? 1 : 0);
    });
  });

  it('keep their scenes when a narration in another language is added: the new words are held to every rule, the shared scenes are not', () => {
    const board = alsoIn('hi', storyboardV2Schema.parse(read(HANDED_OVER[0]!)));
    const result = validateStoryboard(board, {format: 'short3', pace: () => PACE, series: SERIES, voiced: (_, language) => language === 'en'});
    const found = (pattern: RegExp): string[] => result.issues.filter((issue) => pattern.test(issue.message)).map((issue) => `${issue.level} ${issue.path}`);
    // Hindi is not voiced: its "Part one" and the rest are errors, while the English take's are warnings.
    expect(found(/names a part of the video|counts the parts of the video/)).toEqual(['warning scenes[1].narration.en', 'error scenes[1].narration.hi', 'error scenes[2].narration.hi', 'error scenes[5].narration.hi', 'error scenes[11].narration.hi']);
    // The scenes are the English take's too: changing them would mean recording it again.
    expect(found(/^an agenda reads the plan aloud|^there is no why scene/)).toEqual(['warning scenes[1].role', 'warning scenes']);
  });

  it('are held to every rule of the template, as errors, as soon as they are not voiced as they stand', () => {
    HANDED_OVER.forEach((file, index) => {
      const result = validated(index, false);
      expect(result.ok, file).toBe(false);
      const errors = result.issues.filter((issue) => issue.level === 'error').map((issue) => issue.message);
      for (const found of [
        /^the hook ends /,
        /^the hook says more than its question and the hook line/,
        /^the hook opens with "Why"/,
        /^"Three parts:" counts the parts/,
        /^"Part one" names a part/,
        /^the recap counts/,
        /^an agenda reads the plan aloud/,
        /^there is no why scene/,
        /^the outro opens with "Next (episode|lesson): /,
        /^the outro does not say "Subscribe to Doctor Punch"/,
      ]) {
        expect(errors.filter((message) => found.test(message)), `${file}: ${found}`).toHaveLength(1);
      }
    });
  });
});

describe('the hook', () => {
  it('is a question of at most 16 words, never more than 18, in English: a warning over 16, an error over 18 (a warning once voiced)', () => {
    expect(SHORT3_RULES.series.hookQuestionWords).toEqual({warning: 16, error: 18});
    // Video 1 asks in 15.
    expect(at(check(video()), path('hook'))).toEqual([]);
    const question = (words: number): string => {
      const asked = 'Can an AI that only writes words find a real order in a real database for you and me today and'.split(' ').slice(0, words).join(' ');
      expect(wordsOf(asked)).toHaveLength(words);
      return `${asked}?`;
    };
    expect(at(check(hooked(question(16))), path('hook'))).toEqual([]);
    expect(at(check(hooked(question(17))), path('hook'))).toEqual([`warning: the hook's question is 17 words; the series asks it in 16 or fewer, for a viewer from the feed to take in at once: ${FORMULA}`]);
    expect(at(check(hooked(question(18))), path('hook'))).toEqual([`warning: the hook's question is 18 words; the series asks it in 16 or fewer, for a viewer from the feed to take in at once: ${FORMULA}`]);
    expect(at(check(hooked(question(19))), path('hook'))).toEqual([`error: the hook's question is 19 words; the series asks it in 16 or fewer, and never in more than 18, for a viewer from the feed to take in at once: ${FORMULA}`]);
    expect(at(check(hooked(question(19)), {voiced: () => true}), path('hook'))).toEqual([
      `warning: the hook's question is 19 words; the series asks it in 16 or fewer, and never in more than 18, for a viewer from the feed to take in at once: ${FORMULA}${VOICED}`,
    ]);
    // Words joined by a hyphen are two to the ear; one with an apostrophe in it is one.
    expect(wordsOf("A built-in USB-C port is your AI's")).toEqual(['A', 'built', 'in', 'USB', 'C', 'port', 'is', 'your', "AI's"]);
    // A Hindi sentence has more words than its English, and a Telugu one fewer: the count is not held to there.
    const hindi = hooked('क्या एक AI जो सिर्फ़ शब्द लिखता है, आपके असली database में आपका असली order सच में ढूंढ सकता है?', 'hi', HINDI_LINE);
    expect(at(check(hindi, {pace: () => 1}), path('hook', 'hi'))).toEqual([]);
  });

  it('asks its question in its first sentence, in every language: an error, voiced or not, in place of the stake the template takes', () => {
    const NOT = (first: string): string =>
      `error: the hook opens with "${first}", which is not a question. Every video of the series opens on its question, the one the next scene of the episode before left open, asked as if for the first time: ${FORMULA}`;
    // A failure is a stake the template of a 3-minute Short takes, but the series asks a question.
    const failure = 'Your AI chat app cannot find order forty two in your database.';
    for (const voiced of [false, true]) expect(at(check(hooked(failure), {voiced: () => voiced}), path('hook')), `voiced: ${voiced}`).toEqual([NOT(failure)]);
    // Neither a question nor a failure: what the series finds is said, and not the template's finding too.
    const flat = 'Your AI chat app writes poems all day.';
    expect(at(check(hooked(flat)), path('hook'))).toEqual([NOT(flat)]);
    expect(at(checkStoryboard(hooked(flat), {pace: () => PACE}), path('hook'))).toEqual([expect.stringMatching(/^error: the video opens with "Your AI chat app writes poems all day\.", which neither asks a question nor names a failure\./)]);
    // In Hindi and Telugu, by its question mark.
    for (const [language, first] of [
      ['hi', 'आपका AI chat app आपके database में order forty two नहीं ढूंढ सकता।'],
      ['te', 'మీ AI chat app మీ database లో order forty two కనిపెట్టలేదు.'],
    ] as const) {
      expect(errorsAt(check(hooked(first, language, TELUGU_LINE), {pace: () => 1}), path('hook', language)), language).toEqual([NOT(first)]);
    }
    // A question ends on its question mark, with an exclamation mark or a closing quote after it.
    for (const first of ['Can an AI that only writes words find a real order?!', '"Can an AI that only writes words find a real order?"']) {
      expect(at(check(hooked(first)), path('hook')), first).toEqual([]);
    }
  });

  it("opens on its question: never on a greeting, the episode before, the channel's name or an episode number (an error, voiced or not)", () => {
    const OPEN = `a viewer who comes from the feed must never feel behind. Open on the question itself: ${FORMULA}`;
    const cases: Array<[string, string]> = [
      ['Welcome back, can your AI chat app find order forty two?', 'a greeting ("Welcome")'],
      ['Hey everyone, can your AI chat app find order forty two?', 'a greeting ("Hey")'],
      ['Oh hi, can your AI chat app find order forty two?', 'a greeting ("hi")'],
      ['Good morning, can your AI chat app find order forty two?', 'a greeting ("Good morning")'],
      ['“Hi”, can your AI chat app find order forty two?', 'a greeting ("Hi")'],
      ['Last time we asked: can your chat app find order forty two?', 'the episode before ("Last time")'],
      ['Okay, so last time we asked: can your chat app find order forty two?', 'the episode before ("last time")'],
      ['Remember last time we asked: can your chat app find order forty two?', 'the episode before ("Remember last time")'],
      ['So, previously on this channel: can your chat app find order forty two?', 'the episode before ("previously")'],
      ['In the last episode, could your chat app find order forty two?', 'the episode before ("In the last episode")'],
      ['In the last video, could your chat app find order forty two?', 'the episode before ("In the last video")'],
      ['Last video, we asked: can the app never see your whole chat?', 'the episode before ("Last video")'],
      ['Our last video ended on a question: can the app never see your whole chat?', 'the episode before ("Our last video")'],
      ['Yesterday we asked: can the app never see your whole chat?', 'the episode before ("Yesterday we")'],
      ["In yesterday's video, we asked: can the app never see your whole chat?", 'the episode before ("In yesterday\'s video")'],
      ['We asked last time: can the app never see your whole chat?', 'the episode before ("We asked last time")'],
      ['Episode two: can your AI chat app find order forty two?', 'an episode number ("Episode two")'],
      ['In our 3rd episode, can your chat app find order forty two?', 'an episode number ("In our 3rd episode")'],
      ['Part two of our series: can the app never see your whole chat?', 'an episode number ("Part two")'],
      ['In part two, can the app never see your whole chat?', 'an episode number ("In part two")'],
      // Whom it speaks to comes before what it opens with.
      ['Guys, last time we asked: can the app never see your whole chat?', 'the episode before ("last time")'],
      ['Friends, welcome back, so can your chat app find order forty two?', 'a greeting ("welcome")'],
      ['Okay everyone, last time we asked if the app never sees your whole chat?', 'the episode before ("last time")'],
      ['Everyone, in the last episode the app found order forty two, so could it find the chat?', 'the episode before ("in the last episode")'],
    ];
    for (const [first, found] of cases) {
      for (const voiced of [false, true]) expect(openedWith(check(hooked(first), {voiced: () => voiced}), path('hook')), `${first} (voiced: ${voiced})`).toEqual([`error: the hook opens with ${found}; ${OPEN}`]);
    }
    // An episode's number the hook opens with is said once, as that, and not again as a part of the video.
    expect(matching(check(hooked('Part two of our series: can the app never see your whole chat?')), path('hook'), /names a part of the video/)).toEqual([]);
    // The channel's name, however it is written, anywhere in the first sentence.
    for (const [first, name] of [
      ['Can Doctor Punch find order forty two in your database?', 'Doctor Punch'],
      ['Can Dr. Punch find order forty two in your database?', 'Dr. Punch'],
      ['Can Dr.Punch find order forty two in your database?', 'Dr.Punch'],
      ['Can your app, says DoctorPunch, find order forty two in your database?', 'DoctorPunch'],
    ]) {
      expect(openedWith(check(hooked(first!)), path('hook')), first).toEqual([`error: the hook opens with the channel's name ("${name}"); ${OPEN} The outro names the channel.`]);
    }
    // All it opens with, in one finding.
    const welcome = check(hooked('Welcome back to Doctor Punch, episode two: can your app find order forty two?'));
    expect(openedWith(welcome, path('hook'))).toEqual([`error: the hook opens with a greeting ("Welcome") and the channel's name ("Doctor Punch"); ${OPEN} The outro names the channel.`]);
    // Without a spoken name, the channel's name is not known.
    expect(openedWith(check(hooked('Can Doctor Punch find order forty two in your database?'), {series: {hookLine: HOOK_LINE, subscribeLine: SERIES.subscribeLine}}), path('hook'))).toEqual([]);
  });

  it('may say the same words where they are not a greeting, the episode before or the channel', () => {
    for (const first of [
      // "The last time" something happened is not the episode before.
      'Remember the last time your AI chat app could not find order forty two?',
      'We cache the last time a user logged in, so can your chat app see it?',
      // Past the start of its opening, "last time" and "previously" are its own.
      'Can your chat app find order forty two today, as it did last time?',
      'Can a previously working chat app still find order forty two?',
      // A question that opens on a running example made of episodes: the series' own question.
      'Can episode one stream instantly, but never episode two?',
      'Can the last episode of your show load at once, but the next one stall?',
      'Can the first episode load at once, but never the second?',
      "Can last time's cache answer at once, but never today's?",
      'The last video you watched loaded at once, so can the next one stall?',
      // The words of the name, without the title, are no name: "punch" is a word the narration may use.
      'Can one punch of text find order forty two, when your chat app cannot?',
      // A word that only holds a greeting is none, nor is a greeting's word past the first, before a word it does not
      // greet, or joined to one; nor is "Previously" before what it qualifies.
      'Can this chat app write a poem, and find order forty two?',
      'Can your welcome email find order forty two, but not your chat app?',
      'Hello world apps find order forty two, so can your chat app?',
      'Welcome emails arrive in a second, so can your password reset take minutes?',
      'Hi-fi audio streams fine, so can your chat app find order forty two?',
      'Hey Siri can set a timer, so can your chat app find order forty two?',
      'Previously cached pages load at once, so can your chat app find order forty two?',
      // Whom it would speak to, as the subject of its question.
      'Friends share photos at once, so can your chat app find order forty two?',
      // A video that is no episode.
      'Can the previous video segment of order forty two ever load?',
    ]) {
      expect(openedWith(check(hooked(first)), path('hook')), first).toEqual([]);
    }
  });

  it('is held to the same in Hindi and Telugu, in the English words they use and a few plain words of their own', () => {
    const cases: Array<[Language, string, string]> = [
      ['hi', 'Hello दोस्तों, आपका chat app order forty two क्यों नहीं ढूंढ सकता?', 'a greeting ("Hello")'],
      ['hi', 'आपका स्वागत है, आपका chat app order forty two क्यों नहीं ढूंढ सकता?', 'a greeting ("आपका स्वागत")'],
      ['hi', 'हेलो दोस्तों, server पूरी chat क्यों नहीं देख पाता?', 'a greeting ("हेलो")'],
      ['hi', 'वेलकम बैक, server पूरी chat क्यों नहीं देख पाता?', 'a greeting ("वेलकम")'],
      ['hi', 'पिछली बार हमने पूछा: आपका chat app order forty two क्यों नहीं ढूंढ सकता?', 'the episode before ("पिछली बार")'],
      ['hi', 'दोस्तों, पिछली बार हमने पूछा: server पूरी chat क्यों नहीं देख पाता?', 'the episode before ("पिछली बार")'],
      ['hi', 'लास्ट टाइम हमने पूछा: server पूरी chat क्यों नहीं देख पाता?', 'the episode before ("लास्ट टाइम")'],
      ['hi', 'हमने पिछली बार पूछा था: server पूरी chat क्यों नहीं देख पाता?', 'the episode before ("हमने पिछली बार")'],
      ['hi', 'Episode 2 में: आपका chat app order forty two क्यों नहीं ढूंढ सकता?', 'an episode number ("Episode 2")'],
      ['hi', 'एपिसोड 2: आपका chat app order forty two क्यों नहीं ढूंढ सकता?', 'an episode number ("एपिसोड 2")'],
      ['hi', 'Episode दो में: server पूरी chat क्यों नहीं देख पाता?', 'an episode number ("Episode दो")'],
      ['hi', 'Doctor Punch पर आज: आपका chat app order forty two क्यों नहीं ढूंढ सकता?', 'the channel\'s name ("Doctor Punch")'],
      ['te', 'స్వాగతం, మీ chat app order forty two ఎందుకు కనిపెట్టలేదు?', 'a greeting ("స్వాగతం")'],
      ['te', 'హలో ఫ్రెండ్స్, server chat ఎందుకు చూడలేదు?', 'a greeting ("హలో")'],
      ['te', 'వెల్కమ్ బ్యాక్, server chat ఎందుకు చూడలేదు?', 'a greeting ("వెల్కమ్")'],
      ['te', 'గత సారి మనం అడిగాం: మీ chat app order forty two ఎందుకు కనిపెట్టలేదు?', 'the episode before ("గత సారి")'],
      ['te', 'ఫ్రెండ్స్, గత సారి మనం అడిగాం: server chat ఎందుకు చూడలేదు?', 'the episode before ("గత సారి")'],
      ['te', 'లాస్ట్ టైమ్ మనం అడిగాం: server chat ఎందుకు చూడలేదు?', 'the episode before ("లాస్ట్ టైమ్")'],
      ['te', 'Last time మనం అడిగాం: మీ chat app order forty two ఎందుకు కనిపెట్టలేదు?', 'the episode before ("Last time")'],
      ['te', 'రెండో episodeలో: server chat ఎందుకు చూడలేదు?', 'an episode number ("రెండో episode")'],
    ];
    for (const [language, first, found] of cases) {
      const findings = openedWith(check(hooked(first, language, TELUGU_LINE), {pace: () => 1}), path('hook', language));
      expect(findings, first).toEqual([expect.stringMatching(new RegExp(`^error: the hook opens with ${found.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}; `))]);
    }
    // Their own question passes, with "last time" in it where the running example says it.
    for (const [language, first] of [
      ['hi', 'आपका AI chat app poem लिख सकता है, लेकिन order forty two क्यों नहीं ढूंढ सकता?'],
      ['hi', 'आपका app पिछली बार order ढूंढ पाया, तो इस बार क्यों नहीं?'],
      ['te', 'మీ AI chat app poem రాయగలదు, కానీ order forty two ఎందుకు కనిపెట్టలేదు?'],
      ['te', 'మీ app గత సారి order కనిపెట్టింది, ఈ సారి ఎందుకు కనిపెట్టలేదు?'],
    ] as const) {
      expect(at(check(hooked(first, language, TELUGU_LINE), {pace: () => 1}), path('hook', language)), first).toEqual([]);
    }
  });

  it('has an opening of its first words, after an opening quote and the words it starts on before it says anything, eight at most', () => {
    expect(openingOf('Why can your AI chat app write a poem, but not find order forty two in your database?')).toBe('Why can your AI chat app write a');
    expect(openingOf('So, previously on this channel: why?')).toBe('previously on this channel: why?');
    expect(openingOf('Okay, so last time we asked why?')).toBe('last time we asked why?');
    expect(openingOf('Guys, last time we asked: why?')).toBe('last time we asked: why?');
    expect(openingOf('Okay everyone, last time we asked why?')).toBe('last time we asked why?');
    expect(openingOf('"So, welcome back!" Why?')).toBe('welcome back!" Why?');
    expect(openingOf('Hey everyone, why?')).toBe('Hey everyone, why?');
    expect(openingOf('Sonic waves, why?')).toBe('Sonic waves, why?');
    expect(openingOf('So-called experts, why?')).toBe('So-called experts, why?');
    expect(openingOf('दोस्तों, पिछली बार हमने पूछा')).toBe('पिछली बार हमने पूछा');
    expect(openingOf('नमस्ते दोस्तों! आज')).toBe('नमस्ते दोस्तों! आज');
  });

  it("says the channel's hook line right after its question, word for word, and nothing else: an error, a warning once voiced", () => {
    const LINE = `Every video of the series asks its question and then says the channel's hook line, word for word (brand.hookLine): "${HOOK_LINE}"`;
    const MORE = (more: string): string => `the hook says more than its question and the hook line ("${more}"). A sentence between them answers the question before the picture does: move it into the first teach scene.`;
    const hookedAs = (text: string): StoryboardV2 => sayingAt(0, text);
    // The old hook: the cause and the answer after the question, and no line.
    expect(at(check(hookedAs(`${QUESTION} Nothing connects the two. MCP does.`)), path('hook'))).toEqual([`error: the hook ends "Nothing connects the two. MCP does.". ${LINE}`, `error: ${MORE('Nothing connects the two. MCP does.')}`]);
    // A sentence between the question and the line.
    expect(at(check(hooked(`${QUESTION} Nothing connects the two.`)), path('hook'))).toEqual([`error: ${MORE('Nothing connects the two.')}`]);
    // The question alone.
    expect(matching(check(hookedAs(QUESTION)), path('hook'), /hook line/)).toEqual([`error: the hook ends "${QUESTION}". ${LINE}`]);
    // The line, not word for word.
    expect(matching(check(hooked(QUESTION, 'en', 'Want to know how? Here is how.')), path('hook'), /^error: the hook ends/)).toEqual([`error: the hook ends "Want to know how? Here is how.". ${LINE}`]);
    // Voiced: each a warning, once.
    expect(at(check(hookedAs(`${QUESTION} Nothing connects the two. MCP does.`), {voiced: () => true}), path('hook'))).toEqual([
      `warning: the hook ends "Nothing connects the two. MCP does.". ${LINE}${VOICED}`,
      `warning: ${MORE('Nothing connects the two. MCP does.')}${VOICED}`,
    ]);
    // Hindi and Telugu say the line in the narrator's own words: there the hook is held to three sentences at most.
    expect(at(check(hooked('क्या एक AI जो सिर्फ़ शब्द लिखता है, असली order ढूंढ सकता है?', 'hi', HINDI_LINE), {pace: () => 1}), path('hook', 'hi'))).toEqual([]);
    expect(at(check(hooked('क्या एक AI जो सिर्फ़ शब्द लिखता है, असली order ढूंढ सकता है? हां।', 'hi', HINDI_LINE), {pace: () => 1}), path('hook', 'hi'))).toEqual([
      'error: the hook says 4 sentences: it is its question and the hook line, three at most. A sentence more answers the question before the picture does: move it into the first teach scene.',
    ]);
    // A channel without a hook line holds an English hook to three sentences at most, as Hindi and Telugu.
    expect(at(check(hookedAs(`${QUESTION} Nothing connects the two. MCP does.`), {series: {spokenName: SERIES.spokenName}}), path('hook'))).toEqual([]);
    expect(at(check(hookedAs(`${QUESTION} Nothing connects the two. MCP does. Here is how.`), {series: {spokenName: SERIES.spokenName}}), path('hook'))).toEqual([expect.stringMatching(/^error: the hook says 4 sentences: /)]);
  });

  it('hears the hook line as the voice says it: told once when said another way, and what comes after it quoted alone', () => {
    const LINE = `Every video of the series asks its question and then says the channel's hook line, word for word (brand.hookLine): "${HOOK_LINE}"`;
    const MORE = (more: string): string => `the hook says more than its question and the hook line ("${more}"). A sentence between them answers the question before the picture does: move it into the first teach scene.`;
    const AFTER = (more: string): string => `the hook says more after the hook line ("${more}"). It ends on "Here's how.", where the picture turns to the answer: move the rest into the first teach scene.`;
    const TURN = 'warning: no step lands on "Here\'s how": the picture turns there, as the voice promises the answer. Cue a step on "Here\'s" (dim the rest, highlight where the answer starts).';
    /** The hook asking video 1's question, then `rest` with its markers: the steps of the question before its first word. */
    const hookOf = (rest: string): StoryboardV2 => {
      const board = video();
      board.scenes[0]!.narration.en = `{can}{writes}{find}{db}${QUESTION} ${rest}`;
      return board;
    };
    const said = (rest: string, options: CheckOptions = {}): string[] => at(check(hookOf(rest), options), path('hook'));
    // A typographic apostrophe is the one the voice says, in the hook line and in the subscribe line.
    expect(said('{want}Want to know how? {here}Here’s how.')).toEqual([]);
    expect(said('{want}Want to know how? {here}Here’s how.', {series: {...SERIES, hookLine: 'Want to know how? Here’s how.'}})).toEqual([]);
    // The line said another way is what the hook ends on, and that is all that is said of it.
    for (const other of ['Want to know how? {here}Here is how.', "want to know how? {here}here's how.", "Want to know how? {here}Here's how!", 'Want to know? {here}Here’s how.']) {
      const ending = parseNarration(other).text;
      expect(said(`{want}${other}`), other).toEqual([`error: the hook ends "${ending}". ${LINE}`]);
      expect(said(`{want}${other}`, {voiced: () => true}), other).toEqual([`warning: the hook ends "${ending}". ${LINE}${VOICED}`]);
    }
    // A sentence of its own as well is said apart, as a sentence more.
    expect(said('MCP does. {want}Want to know how? {here}Here is how.')).toEqual([`error: the hook ends "Want to know how? Here is how.". ${LINE}`, `error: ${MORE('MCP does.')}`]);
    expect(said("{want}Want to know how? {here}Let's go.")).toEqual([`error: the hook ends "Want to know how? Let's go.". ${LINE}`, `error: ${MORE("Let's go.")}`]);
    // Words after the line, quoted alone; the step that turns the picture lands on the line where it is said.
    expect(said("{want}Want to know how? {here}Here's how. Let's go.")).toEqual([`error: ${AFTER("Let's go.")}`]);
    expect(said("{want}Want to know how? Here's how. {here}Let's go. It is easy.")).toEqual([`error: ${AFTER("Let's go. It is easy.")}`, TURN]);
    expect(said("It can. {want}Want to know how? {here}Here's how. Let's go.", {voiced: () => true})).toEqual([
      `warning: ${MORE('It can.')} 1 more place of this narration does the same.${VOICED}`,
    ]);
  });

  it('asks whether something can be done, never "Why": an error, a warning once voiced; "How" is a warning', () => {
    const WHY = `the hook opens with "Why": a why question starts a lecture, and "Want to know how?" cannot follow it. Ask whether something that sounds impossible can be done: ${FORMULA}`;
    expect(at(check(hooked('Why can an AI that only writes words find a real order?')), path('hook'))).toEqual([`error: ${WHY}`]);
    expect(at(check(hooked('So why can an AI that only writes words find a real order?')), path('hook'))).toEqual([`error: ${WHY}`]);
    expect(at(check(hooked('Why can an AI that only writes words find a real order?'), {voiced: () => true}), path('hook'))).toEqual([`warning: ${WHY}${VOICED}`]);
    expect(at(check(hooked('How can an AI that only writes words find a real order?')), path('hook'))).toEqual(['warning: the hook opens with "How", and the hook line says "how" again straight after: open with "Can".']);
    for (const first of [
      'Can an AI that only writes words find a real order?',
      'Could an AI that only writes words find a real order?',
      'What if an AI that only writes words could find a real order?',
      'However hard it sounds, can an AI find a real order?',
      'Whyte Street has a shop: can an AI find its order?',
    ]) {
      expect(at(check(hooked(first)), path('hook')), first).toEqual([]);
    }
    // An English word in Hindi or Telugu is not held to it.
    expect(at(check(hooked('Why एक AI असली order ढूंढ सकता है?', 'hi', HINDI_LINE), {pace: () => 1}), path('hook', 'hi'))).toEqual([]);
  });

  it('names no acronym but AI and the few everyone has, and none of the words the video teaches: warnings', () => {
    expect(at(check(hooked('Can an AI that only writes words call the API of your shop?')), path('hook'))).toEqual([
      'warning: the hook\'s question says "API", which a viewer from the feed may not know yet. Ask in words they already have, and let the video name it when the picture has earned it.',
    ]);
    expect(at(check(hooked('Can an AI that only writes words call your shop over JSON-RPC and gRPC APIs?')), path('hook'))).toEqual([
      'warning: the hook\'s question says "JSON-RPC" and "API", which a viewer from the feed may not know yet. Ask in words they already have, and let the video name them when the picture has earned them.',
    ]);
    for (const first of ['Can your TV, your PC and your AI share one USB-C plug, OK?', "Can an AI's words find a real order, the way a USB plug finds a port?", 'Can I find a real order with an AI that only writes words?']) {
      expect(at(check(hooked(first)), path('hook')), first).toEqual([]);
    }
    // The words the video teaches (terms), in the singular or the plural, in any case.
    expect(at(check(hooked('Can an AI that only writes words get help from a server?')), path('hook'))).toEqual(['warning: the hook\'s question says "server", a word this video teaches (terms). Ask in words the viewer already has.']);
    expect(at(check(hooked('Can an AI that only writes words use tools on servers?')), path('hook'))).toEqual([
      'warning: the hook\'s question says "server" and "tool", words this video teaches (terms). Ask in words the viewer already has.',
    ]);
    // An acronym that is a term is said as both. A storyboard without terms is held to none.
    expect(matching(check(hooked('Can an AI that only writes words speak MCP?')), path('hook'), /"MCP"/)).toHaveLength(2);
    const noTerms = hooked('Can an AI that only writes words get help from a server?');
    delete noTerms.terms;
    expect(at(check(noTerms), path('hook'))).toEqual([]);
  });

  it('is estimated at 9.2 s or less, at the pace of its voice, in every language: a warning over it', () => {
    expect(SHORT3_RULES.series.hookSeconds).toBe(9.2);
    /** As the series estimates a hook: its characters at the voice's rate, to a tenth of a second. */
    const estimate = (text: string, rate: number, pace: number): number => Math.round((codePointLength(text) / (rate * pace)) * 10) / 10;
    const lengthAt = (board: StoryboardV2, language: Language, pace: number): string[] => matching(check(board, {pace: () => pace}), path('hook', language), /estimated at/);
    const long = 'Can an AI that only ever writes words really find one real order inside one huge real database for you today?';
    const spoken = `${long} ${HOOK_LINE}`;
    expect(estimate(spoken, 15.8, PACE)).toBeGreaterThan(9.2);
    expect(lengthAt(hooked(long), 'en', PACE)).toEqual([`warning: the hook is estimated at ${estimate(spoken, 15.8, PACE).toFixed(1)} s (${codePointLength(spoken)} characters), over the 9.2 s the series gives it: the first teaching sentence should start by 10 s.`]);
    // At the rate of the language, the same hook is quick enough; video 1's is at the owner's pace too (7.0 s).
    expect(estimate(spoken, 15.8, 1)).toBeLessThanOrEqual(9.2);
    expect(lengthAt(hooked(long), 'en', 1)).toEqual([]);
    expect(lengthAt(video(), 'en', PACE)).toEqual([]);
    // In Hindi too, at its own rate.
    const hindi = `क्या एक AI जो सिर्फ़ शब्द लिखता है, आपकी असली दुकान के असली database में आपका असली order सच में बहुत जल्दी ढूंढ सकता है? ${HINDI_LINE}`;
    expect(estimate(hindi, 14.5, 1)).toBeGreaterThan(9.2);
    const board = alsoIn('hi');
    board.scenes[0]!.narration.hi = `{can}{writes}{find}{db}{want}{here}${hindi}`;
    expect(lengthAt(board, 'hi', 1)).toEqual([`warning: the hook is estimated at ${estimate(hindi, 14.5, 1).toFixed(1)} s (${codePointLength(hindi)} characters), over the 9.2 s the series gives it: the first teaching sentence should start by 10 s.`]);
  });

  it('lands a step on "Here\'s how", where the picture turns: a warning when none does', () => {
    const TURN = 'warning: no step lands on "Here\'s how": the picture turns there, as the voice promises the answer. Cue a step on "Here\'s" (dim the rest, highlight where the answer starts).';
    expect(at(check(sayingAt(0, `${QUESTION} ${HOOK_LINE}`)), path('hook'))).toEqual([TURN]);
    const narrated = (narration: string): StoryboardV2 => {
      const board = video();
      board.scenes[0]!.narration.en = narration;
      return board;
    };
    // On "how." too; the marker on "Want" alone does not.
    expect(at(check(narrated(`{can}{writes}{find}{db}${QUESTION} {want}Want to know how? Here's {here}how.`)), path('hook'))).toEqual([]);
    expect(at(check(narrated(`{can}{writes}{find}{db}{here}${QUESTION} {want}${HOOK_LINE}`)), path('hook'))).toEqual([TURN]);
    // A marker no step uses is no step.
    expect(at(check(narrated(`{can}{writes}{find}{db}{here}${QUESTION} {want}Want to know how? {spare}Here's how.`)), path('hook'))).toContain(TURN);
  });

  it('asks back the question the episode before left open: a warning when it shares no word with it', () => {
    expect(contentWords('The server found order forty two, but never saw your whole chat. How?')).toEqual(new Set(['server', 'found', 'order', 'forty', 'two', 'saw', 'whole', 'chat']));
    expect(contentWords(QUESTION)).toEqual(new Set(['writ', 'word', 'find', 'real', 'order', 'database']));
    const before = (text: string | undefined) => (): string | undefined => text;
    expect(at(check(video(), {previousNext: before('The server found order forty two, but never saw your whole chat. How?')}), path('hook'))).toEqual([]);
    expect(at(check(video(), {previousNext: before('Order forty two was one call. Send two at once: which result is which?')}), path('hook'))).toEqual([]);
    expect(at(check(video(), {previousNext: before('Send two calls at once: which result is which?')}), path('hook'))).toEqual([
      'warning: the hook\'s question shares no word with the question the episode before left open ("Send two calls at once: which result is which?"): ask that question back, as if for the first time.',
    ]);
    // The first episode has none to ask back.
    expect(at(check(video(), {previousNext: before(undefined)}), path('hook'))).toEqual([]);
  });

  it('writes the same question on the board, in six words or fewer: a warning when it does not', () => {
    expect(SHORT3_RULES.series.writtenHookWords).toBe(6);
    const written = (hook: string): string[] => {
      const board = video();
      board.hook = hook;
      return at(check(board), 'hook');
    };
    expect(written('Only writes words. Finds orders?')).toEqual([]);
    expect(written('Words in, a real order out?')).toEqual([]);
    expect(written('Poems, yes. Chats, no. Why?')).toEqual([
      'warning: the written hook line "Poems, yes. Chats, no. Why?" says something the voice does not: write the question\'s paradox in its own words, in 6 words or fewer. A second riddle in writing splits the viewer\'s attention.',
    ]);
    expect(written('An AI that writes finds real orders')).toEqual(['warning: the written hook line "An AI that writes finds real orders" is 7 words: write the question\'s paradox in 6 words or fewer, for a viewer to read in the moment it is up.']);
    // A storyboard without one has nothing written to hold.
    const none = video();
    delete none.hook;
    expect(at(check(none), 'hook')).toEqual([]);
  });
});

describe('the scenes', () => {
  const MODEL = 'Inside every AI chat app is a model, the AI that writes the replies.';

  it('read no plan aloud and number no part, in any language: an error, a warning once voiced', () => {
    const cases: Array<[string, string, string]> = [
      [`Part two. ${MODEL}`, 'Part two', 'names a part of the video'],
      [`Now, in part 3, a model writes. ${MODEL}`, 'part 3', 'names a part of the video'],
      [`Chapter one: ${MODEL}`, 'Chapter one', 'names a part of the video'],
      [`Three parts: the problem, the fix and the flow. ${MODEL}`, 'Three parts:', 'counts the parts of the video'],
      [`Three parts. ${MODEL}`, 'Three parts', 'counts the parts of the video'],
      [`In this video, you meet a model. ${MODEL}`, 'In this video', 'talks about the video instead of its subject'],
      [`This video covers the model. ${MODEL}`, 'This video covers', 'talks about the video instead of its subject'],
      [`Today we'll meet a model. ${MODEL}`, "Today we'll", 'talks about the video instead of its subject'],
      [`Three things to remember. ${MODEL}`, 'Three things to remember', 'counts what is left to say'],
    ];
    for (const [text, said, what] of cases) {
      expect(errorsAt(check(sayingIn('model', text)), pathOf('model')), text).toEqual([`error: "${said}" ${what}. ${PLAN}`]);
    }
    // In Hindi and Telugu, a part and a number in their own script, or in the English words they use.
    for (const [language, text, said] of [
      ['hi', 'पार्ट 2: हर AI chat app में एक model है।', 'पार्ट 2'],
      ['hi', 'भाग एक: हर AI chat app में एक model है।', 'भाग एक'],
      ['hi', 'Part two में: हर AI chat app में एक model है।', 'Part two'],
      ['te', 'పార్ట్ 2: ప్రతి AI chat app లో ఒక model ఉంది.', 'పార్ట్ 2'],
      ['te', 'భాగం రెండు: ప్రతి AI chat app లో ఒక model ఉంది.', 'భాగం రెండు'],
    ] as const) {
      expect(errorsAt(check(sayingIn('model', text, language, alsoIn(language)), {pace: () => 1}), pathOf('model', language)), text).toEqual([`error: "${said}" names a part of the video. ${PLAN}`]);
    }
    // What has a part without numbering one, and counts content rather than the video: one part is no count, a product's
    // part number is no part of the video, and a video game is not this video.
    for (const text of [
      `Part of the request is the order number. ${MODEL}`,
      `The first step: the app asks. ${MODEL}`,
      `Two apps, three systems: six connectors. ${MODEL}`,
      `Every section of the reply is short. ${MODEL}`,
      `This video player streams fine. ${MODEL}`,
      `One part of each request is its name. ${MODEL}`,
      `That is one part of it. ${MODEL}`,
      `Only 1 part of the order is late. ${MODEL}`,
      `Keep one parts list for the shop. ${MODEL}`,
      `Take two part numbers from the list. ${MODEL}`,
      `Say it is part number 42 in your shop. ${MODEL}`,
      `It works like in this video game. ${MODEL}`,
      `In today's video call, the app asks. ${MODEL}`,
    ]) {
      expect(at(check(sayingIn('model', text)), pathOf('model')), text).toEqual([]);
    }
    // A count before a colon counts the parts before saying them, whatever has them: said as that, with what to do.
    expect(errorsAt(check(sayingIn('model', `Each tool has two parts: a name and an input. ${MODEL}`)), pathOf('model'))).toEqual([
      'error: "two parts:" counts parts before it says what they are, as a plan read aloud does. Never count the parts of the video. Of a thing that has parts, say them without the count: "Each tool has a name and an input."',
    ]);
    // A count of parts that opens a sentence and goes on to say what they do is content: a warning (the next test).
    expect(errorsAt(check(sayingIn('model', `Two parts make up each request. ${MODEL}`)), pathOf('model'))).toEqual([]);
    expect(errorsAt(check(sayingIn('model', `Three parts, one order. ${MODEL}`)), pathOf('model'))).toEqual([]);
    // A number in words of Hindi or Telugu numbers a part where it closes the phrase, before a colon or a postposition or
    // with a case ending joined to it, or where the phrase opens its sentence and ends a clause.
    for (const [language, text, said] of [
      ['hi', 'भाग एक में हर AI chat app में एक model है।', 'भाग एक'],
      ['hi', 'अब भाग दो, हर AI chat app में एक model है।', 'भाग दो'],
      ['hi', 'भाग दो। हर AI chat app में एक model है।', 'भाग दो'],
      ['hi', 'भाग तीन। हर AI chat app में एक model है।', 'भाग तीन'],
      ['te', 'పార్ట్ రెండులో ప్రతి AI chat app లో ఒక model ఉంది.', 'పార్ట్ రెండు'],
      ['te', 'భాగం ఒకటి. ప్రతి AI chat app లో ఒక model ఉంది.', 'భాగం ఒకటి'],
    ] as const) {
      expect(errorsAt(check(sayingIn('model', text, language, alsoIn(language)), {pace: () => 1}), pathOf('model', language)), text).toEqual([`error: "${said}" names a part of the video. ${PLAN}`]);
    }
    // Where it goes on to say what the part is or does, it is a number or an article of what follows, not a part's.
    for (const [language, text] of [
      ['hi', 'Request का पहला भाग एक method है।'],
      ['hi', 'इसका पहला part एक JSON object है।'],
      ['hi', 'हर पार्ट एक server से बात करता है।'],
      ['hi', 'इसका भाग तीन lines का है।'],
      ['hi', 'मुझे इसका एक भाग दो।'],
      ['hi', 'भाग दोनों जरूरी हैं।'],
      ['hi', 'दो parts मिलकर एक request बनाते हैं।'],
      ['te', 'ఈ భాగం రెండు పనులు చేస్తుంది.'],
      ['te', 'ఇందులో ముఖ్యమైన భాగం ఒకటి ఉంది.'],
      ['te', 'ఇది కూడా ముఖ్యమైన భాగం ఒకటి.'],
      ['te', 'ఈ భాగం పదిలంగా ఉంది.'],
    ] as const) {
      expect(errorsAt(check(sayingIn('model', text, language, alsoIn(language)), {pace: () => 1}), pathOf('model', language)), text).toEqual([]);
    }
    // Voiced: a warning, once, with how many more places do the same.
    const many = sayingIn('connector', 'Part two. So someone writes a connector.', 'en', sayingIn('model', `Part one. ${MODEL}`));
    const told = check(sayingIn('shop', 'Part three. Say you run an online shop.', 'en', many), {voiced: () => true});
    expect(at(told, pathOf('model'))).toEqual([`warning: "Part one" names a part of the video. ${PLAN} 2 more places of this narration do the same.${VOICED}`]);
    expect(at(told, pathOf('shop'))).toEqual([]);
    expect(at(told, pathOf('connector'))).toEqual([]);
  });

  it('warn of words that sound like a plan or an ending, in English', () => {
    const PART = (said: string): string => `warning: "${said}" sounds like a part of the video. Say what happens instead, and let the header's chapter line show where we are. (Content that has parts can say "the start of the address".)`;
    const END = (said: string): string => `warning: "${said}" tells the viewer the video is ending, and they take it as their cue to leave: ask the hook back instead.`;
    const cases: Array<[string, string]> = [
      [`An address has three parts. ${MODEL}`, PART('three parts')],
      [`Two parts make up each request. ${MODEL}`, PART('Two parts')],
      [`The first part of the address is the scheme. ${MODEL}`, PART('first part')],
      [`Let's start with the model. ${MODEL}`, `warning: "Let's start" announces the story instead of telling it: start with its first step.`],
      [`So, to recap, the model writes. ${MODEL}`, END('to recap')],
      [`In summary, the model writes. ${MODEL}`, END('In summary')],
      [`That's it. ${MODEL}`, END("That's it")],
      [`That's all it takes. ${MODEL}`, END("That's all")],
    ];
    for (const [text, finding] of cases) expect(at(check(sayingIn('model', text)), pathOf('model')), text).toEqual([finding]);
    for (const text of [`That's its name. ${MODEL}`, `Let's say you run a shop. ${MODEL}`, `The next step is a server. ${MODEL}`]) {
      expect(at(check(sayingIn('model', text)), pathOf('model')), text).toEqual([]);
    }
    // In Hindi and Telugu, a warning that hangs on English words is not held to.
    expect(at(check(sayingIn('model', "Let's start: हर AI chat app में एक model है।", 'hi', alsoIn('hi')), {pace: () => 1}), pathOf('model', 'hi'))).toEqual([]);
  });

  it('count no list read aloud: a sentence that opens on "One:", or sentences that open on "One," then "Two,": an error, a warning once voiced', () => {
    const recap = (text: string): string[] => at(check(saying('recap', text)), path('recap')).filter((line) => line.includes('counts'));
    expect(recap('One: it wrote one short request. Two: your app carried it to a server, and the server found the order. Three: that shared plug is MCP, built once.')).toEqual([
      'error: the recap counts ("One: it wrote one short request."): a list read aloud, which tells the viewer how much is left. Ask the hook\'s question back in the why scene, then answer it in plain sentences while the picture replays the story.',
    ]);
    const teach = (text: string): string[] => errorsAt(check(sayingIn('list', text)), pathOf('list'));
    expect(teach('One, your app asks the server. Two, back comes a short description.')).toEqual([
      'error: the teach scene counts ("One, your app asks the server."): a list read aloud, which tells the viewer how much is left. Join the steps with "so" and "but" instead, and let the picture show each one.',
    ]);
    expect(teach('First, your app asks the server. Second, back comes a short description.')).toHaveLength(1);
    expect(teach('3: your app asks the server which tools it has. Back comes a description.')).toHaveLength(1);
    for (const text of [
      'First, your app asks the server which tools it has. Then back comes a short description.',
      'Two apps, three systems: six connectors. One shared plug fixes it.',
      '3:00 is when the order ships. Back comes the result.',
      'One, two, three servers answer. Back comes the result.',
    ]) {
      expect(teach(text), text).toEqual([]);
    }
    // In Hindi and Telugu, by a number and a colon.
    expect(errorsAt(check(sayingIn('list', '1: आपका app server से पूछता है। 2: जवाब आता है।', 'hi', alsoIn('hi')), {pace: () => 1}), pathOf('list', 'hi'))).toEqual([expect.stringMatching(/^error: the teach scene counts \("1: /)]);
    // Voiced: a warning.
    expect(at(check(sayingIn('list', 'One, your app asks the server. Two, back comes a short description.'), {voiced: () => true}), pathOf('list'))).toEqual([expect.stringMatching(/^warning: the teach scene counts .* It is voiced already/)]);
  });

  it('look back at no numbered episode past the hook: a warning', () => {
    const LOOK = (said: string): string => `warning: "${said}" looks back at an episode a viewer from the feed has not seen: say what they need again, in a few words.`;
    expect(at(check(sayingIn('model', `Back in episode one, we met it. ${MODEL}`)), pathOf('model'))).toEqual([LOOK('episode one')]);
    expect(at(check(sayingIn('model', `As video 2 shows, the host keeps the chat. ${MODEL}`)), pathOf('model'))).toEqual([LOOK('video 2')]);
    // What comes next is no look back.
    expect(at(check(video()), path('outro'))).toEqual([]);
  });

  it('say no sentence of more than 16 words, in English: a warning', () => {
    expect(SHORT3_RULES.series.sentenceWords).toBe(16);
    const sixteen = 'Inside every AI chat app there is a model, the AI that writes all the replies.';
    expect(wordsOf(sixteen)).toHaveLength(16);
    expect(at(check(sayingIn('model', sixteen)), pathOf('model'))).toEqual([]);
    const seventeen = 'Inside every AI chat app there is a built-in model, the AI that writes the replies.';
    expect(wordsOf(seventeen)).toHaveLength(17);
    expect(at(check(sayingIn('model', seventeen)), pathOf('model'))).toEqual(['warning: "Inside every AI chat app there is a..." is 17 words, and a viewer hears it once: split it, one idea each, 16 words at most.']);
    // Not in Hindi or Telugu, whose sentences have other numbers of words.
    expect(at(check(sayingIn('model', 'हर एक AI chat app के अंदर एक model होता है, वो AI जो आपके हर सवाल का पूरा जवाब लिखता है।', 'hi', alsoIn('hi')), {pace: () => 1}), pathOf('model', 'hi'))).toEqual([]);
  });

  it('are split into sentences as the first is found, and compared by the words that say what they are about', () => {
    expect(sentencesOf("Can it? Want to know how? Here's how.")).toEqual(['Can it?', 'Want to know how?', "Here's how."]);
    expect(sentencesOf('It costs 3.5 cents, e.g. for one call. Then more.')).toEqual(['It costs 3.5 cents, e.g. for one call.', 'Then more.']);
    expect(sentencesOf('यह server क्यों गिरता है? फिर देखो।')).toEqual(['यह server क्यों गिरता है?', 'फिर देखो।']);
    expect(sentencesOf('')).toEqual([]);
    expect([...contentWords("It's the AI's words: orders, finding, writes, found.")]).toEqual(['word', 'order', 'find', 'writ', 'found']);
    // A line of the channel is compared as it is said, and a sentence that is mostly its words is it said another way.
    expect(asSaid(' Here’s  “how”. ')).toBe('Here\'s "how".');
    for (const sentence of ['Here is how.', "here's how!", 'Want to know?', 'How?']) expect(soundsLike(sentence, HOOK_LINE), sentence).toBe(true);
    for (const sentence of ['MCP does.', "Let's go.", 'It can.', 'Here is how it all works out.', '']) expect(soundsLike(sentence, HOOK_LINE), sentence).toBe(false);
  });
});

describe('the why scene', () => {
  it('asks the hook back right before the recap: without one, an error, a warning once voiced', () => {
    const without = video();
    without.scenes.splice(indexOf(without, 'why'), 1);
    const NONE = 'there is no why scene: the scene before the recap asks the hook\'s question back ("So how did ...?"), so that the recap can answer it.';
    expect(at(check(without), 'scenes')).toEqual([`error: ${NONE}`]);
    expect(at(check(without, {voiced: () => true}), 'scenes')).toEqual([`warning: ${NONE}${VOICED}`]);
    // The template alone takes a storyboard without one: the storyboards voiced before it have none.
    expect(at(checkStoryboard(without, {pace: () => PACE}), 'scenes')).toEqual([]);
  });

  it('is one question, in every language: an error when it does not end on a question mark, or says more', () => {
    expect(at(check(saying('why', 'So that is how an AI that only writes words found a real order.')), path('why'))).toEqual(['error: the why scene does not end on a question mark: it asks the hook back.']);
    expect(at(check(saying('why', 'Think back. So how did an AI that only writes words find a real order?')), path('why'))).toEqual([
      'error: the why scene says 2 sentences: it is one question, the hook asked back, which the recap answers.',
    ]);
    expect(errorsAt(check(saying('why', 'तो एक AI जो सिर्फ़ शब्द लिखता है, उसने असली order ढूंढ लिया।', 'hi', alsoIn('hi')), {pace: () => 1}), path('why', 'hi'))).toEqual(['error: the why scene does not end on a question mark: it asks the hook back.']);
    expect(at(check(saying('why', 'तो एक AI जो सिर्फ़ शब्द लिखता है, उसने असली order कैसे ढूंढा?', 'hi', alsoIn('hi')), {pace: () => 1}), path('why', 'hi'))).toEqual([]);
  });

  it("is 40 to 80 characters and shares at least two words with the hook's question, in English: warnings", () => {
    expect(SHORT3_RULES.series.whyChars).toEqual({min: 40, max: 80});
    expect(at(check(saying('why', 'So how did the words find a real order?')), path('why'))).toEqual(['warning: the why scene is 39 characters: it is one short question, 40 to 80.']);
    const long = 'So, after everything you have just seen, how did an AI that only writes words find a real order?';
    expect(matching(check(saying('why', long)), path('why'), /why scene/)).toEqual([`warning: the why scene is ${codePointLength(long)} characters: it is one short question, 40 to 80.`]);
    expect(at(check(saying('why', 'So how did all of this come together in the end?')), path('why'))).toEqual([`warning: the why scene does not ask the hook back: it shares fewer than two words with "${QUESTION}".`]);
  });
});

describe('the recap', () => {
  const RECAP = 'It wrote one short request. Your app carried it to a server, and the server found the order. One server per system, built once, for every app. That shared plug is MCP.';

  it('answers in plain sentences: a warning when it opens on a question, or is not 140 to 260 characters', () => {
    expect(SHORT3_RULES.series.recapChars).toEqual({min: 140, max: 260});
    expect(at(check(saying('recap', `So how did it find the order? ${RECAP}`)), path('recap'))).toEqual(['warning: the recap opens on a question ("So how did it find the order?"): the why scene asked it, and the recap answers.']);
    expect(at(check(saying('recap', 'It wrote one short request. That shared plug is MCP.')), path('recap'))).toEqual(['warning: the recap is 52 characters: it answers in three or four plain sentences, 140 to 260.']);
    expect(at(check(saying('recap', `${RECAP} ${RECAP}`)), path('recap'))).toEqual(['warning: the recap is 335 characters: it answers in three or four plain sentences, 140 to 260.']);
  });

  it("replays the story's picture: a warning for numbered cards, and for the cards of an agenda anywhere", () => {
    const carded = video();
    const recap = indexOf(carded, 'recap');
    const cards: RecapVisual = {
      type: 'recap',
      cards: [
        {part: 'reach', at: 'wrote', takeaway: 'Words only'},
        {part: 'plug', at: 'carried', takeaway: 'One plug'},
        {part: 'follow', at: 'found', takeaway: 'Order found'},
      ],
    };
    carded.scenes[recap]!.visual = cards;
    // Its cards are ticked on three cues, so the picture also stands still for long: that is said too, apart.
    expect(matching(check(carded), `scenes[${recap}].visual`, /numbered cards/)).toEqual([
      "warning: the recap shows the parts on numbered cards. Replay the story's picture: the running example travels the whole path once while the voice answers.",
    ]);
    const agenda = video();
    agenda.scenes[1]!.visual = {type: 'agenda', cards: [{part: 'reach', at: 'inside'}, {part: 'plug', at: 'model'}, {part: 'follow', at: 'reads'}]};
    expect(at(check(agenda), 'scenes[1].visual')).toEqual(["warning: the agenda cards list the parts: a plan, drawn. Show the story's picture instead."]);
  });
});

describe('the agenda', () => {
  it('is no scene of the template: an error, a warning once voiced', () => {
    const board = video();
    board.scenes.splice(1, 0, {...structuredClone(board.scenes[1]!), id: 'agenda', role: 'agenda'});
    delete board.scenes[1]!.part;
    const AGENDA = 'an agenda reads the plan aloud before anything is shown. Go from the hook\'s "Here\'s how." straight into the first step of the answer.';
    expect(at(check(board), 'scenes[1].role')).toEqual([`error: ${AGENDA}`]);
    expect(at(check(board, {voiced: () => true}), 'scenes[1].role')).toEqual([`warning: ${AGENDA}${VOICED}`]);
    // The template alone takes it as the second scene, as the storyboards voiced before have it.
    expect(at(checkStoryboard(board, {pace: () => PACE}), 'scenes[1].role')).toEqual([]);
  });
});

describe('the subscribe scene', () => {
  it("says the channel's line word for word, in English: an error, a warning once voiced", () => {
    expect(at(check(video()), path('subscribe'))).toEqual([]);
    for (const line of ['If this helps, hit the subscribe.', 'If this is helping, tap subscribe. It is free.', 'if this is helping, tap subscribe.']) {
      const LINE = `the subscribe scene says "${line}"; every video of the series says the channel's line (brand.subscribeLine), word for word: "If this is helping, tap subscribe."`;
      expect(at(check(saying('subscribe', line)), path('subscribe')), line).toEqual([`error: ${LINE}`]);
      expect(at(check(saying('subscribe', line), {voiced: () => true}), path('subscribe')), line).toEqual([`warning: ${LINE}${VOICED}`]);
    }
    // Hindi and Telugu say it in the narrator's words, which no setting holds.
    expect(at(check(saying('subscribe', 'अगर ये helpful लग रहा है, तो subscribe कर दो।', 'hi', alsoIn('hi')), {pace: () => 1}), path('subscribe', 'hi'))).toEqual([]);
    // A channel without a subscribe line holds it to none.
    expect(at(check(saying('subscribe', 'If this helps, hit the subscribe.'), {series: {spokenName: SERIES.spokenName}}), path('subscribe'))).toEqual([]);
    // As the voice says it: a typographic apostrophe is a plain one, on either side; a capital is not.
    for (const [line, spoken] of [
      ["If it's helping, tap subscribe.", 'If it’s helping, tap subscribe.'],
      ['If it’s helping, tap subscribe.', "If it's helping, tap subscribe."],
    ]) {
      expect(at(check(saying('subscribe', spoken!), {series: {...SERIES, subscribeLine: line}}), path('subscribe')), spoken).toEqual([]);
    }
    expect(at(check(saying('subscribe', "if it's helping, tap subscribe."), {series: {...SERIES, subscribeLine: "If it's helping, tap subscribe."}}), path('subscribe'))).toEqual([
      'error: the subscribe scene says "if it\'s helping, tap subscribe."; every video of the series says the channel\'s line (brand.subscribeLine), word for word: "If it\'s helping, tap subscribe."',
    ]);
  });
});

describe('the stretch after the subscribe line', () => {
  it('calls back the hook with a question in a teach scene: a warning when no teach scene after it asks one', () => {
    const flat = sayingIn(
      'request',
      'Now you ask for order forty two. The model reads the tool list and writes one short request: find order, forty two. It runs nothing.',
      'en',
      sayingIn('rehook', 'But the model only writes words. It gets your order another way. The server offers tools: actions the model can ask for.'),
    );
    const first = `scenes[${indexOf(video(), 'subscribe') + 1}].narration.en`;
    expect(at(check(flat), first)).toEqual(['warning: no teach scene after the subscribe scene asks a question. Call back the hook before the last stretch: "But <the limit>. So how does it <the hook\'s verb>?"']);
    expect(at(check(video()), first)).toEqual([]);
  });
});

describe('the terms', () => {
  it('are each said where they are taught: a warning for one no teach scene says', () => {
    const board = video();
    board.terms = [...board.terms!, 'host', 'Tools'];
    expect(at(check(board), 'terms[6]')).toEqual(['warning: "host" is in terms, but no teach scene says it.']);
    // In any case, and in the plural.
    expect(at(check(board), 'terms[7]')).toEqual([]);
  });
});

describe('the next scene', () => {
  const START = 'The server found order forty two';
  const END = ', but never saw your whole chat. How?';
  /** A next scene of `count` spoken characters, as video 1's, with its first words stretched or cut. */
  const nextOf = (count: number): string =>
    count >= START.length + END.length ? `${START}${' and so on'.repeat(10).slice(0, count - START.length - END.length)}${END}` : `${START.slice(0, count - END.length)}${END}`;

  it('ends on a question mark, in every language: an error, voiced or not', () => {
    expect(at(check(video()), path('next'))).toEqual([]);
    const statement = 'The server found order forty two, but never saw your whole chat.';
    const NOT = 'error: the next scene does not end on a question mark: it is the open loop the next video\'s hook asks back. End it on that question, in one to eight words: "<what the running example just did, and the twist>. <the open question>?"';
    for (const voiced of [false, true]) expect(besidesEnding(at(check(saying('next', statement), {voiced: () => voiced}), path('next')))).toEqual([NOT]);
    for (const language of ['hi', 'te'] as const) {
      expect(errorsAt(check(saying('next', 'Server को order forty two मिला, पर पूरी chat नहीं दिखी।', language, alsoIn(language)), {pace: () => 1}), path('next', language)), language).toEqual([NOT]);
    }
    // A closing quote after it is still a question, and so is an exclamation mark, which the voice reads as one.
    expect(besidesEnding(at(check(saying('next', 'The server found order forty two, but never saw your chat. "How?"')), path('next')))).toEqual([]);
    expect(besidesEnding(at(check(saying('next', 'The server found order forty two, but never saw your chat. How?!')), path('next')))).toEqual([]);
    expect(besidesEnding(at(check(saying('next', 'The server found order forty two, but never saw your chat. How!')), path('next')))).toEqual([NOT]);
  });

  it('is 55 to 70 spoken characters: a warning outside, an error under 45 or over 80 (a warning once voiced)', () => {
    expect(SHORT3_RULES.series.nextChars).toEqual({warning: {min: 55, max: 70}, error: {min: 45, max: 80}});
    const found = (count: number, options: CheckOptions = {}): string[] => {
      const board = saying('next', nextOf(count));
      expect(codePointLength(parseNarration(board.scenes[indexOf(board, 'next')]!.narration.en).text)).toBe(count);
      return besidesEnding(at(check(board, options), path('next')));
    };
    for (const count of [55, 69, 70]) expect(found(count), `${count}`).toEqual([]);
    expect(found(54)).toEqual(['warning: the next scene is 54 spoken characters; the series says it in 55 to 70. Add about 1.']);
    expect(found(45)).toEqual(['warning: the next scene is 45 spoken characters; the series says it in 55 to 70. Add about 10.']);
    expect(found(71)).toEqual(['warning: the next scene is 71 spoken characters; the series says it in 55 to 70. Cut about 1.']);
    expect(found(80)).toEqual(['warning: the next scene is 80 spoken characters; the series says it in 55 to 70. Cut about 10.']);
    expect(found(44)).toEqual(['error: the next scene is 44 spoken characters; the series says it in 55 to 70, and never in fewer than 45. Add about 11.']);
    expect(found(81)).toEqual(['error: the next scene is 81 spoken characters; the series says it in 55 to 70, and never in more than 80. Cut about 11.']);
    expect(found(81, {voiced: () => true})).toEqual([
      'warning: the next scene is 81 spoken characters; the series says it in 55 to 70, and never in more than 80. Cut about 11. It is voiced already, and its take, not this estimate, says how it is: this matters only if it is voiced again.',
    ]);
    // In every language, by the same count.
    expect(errorsAt(check(saying('next', nextOf(81), 'hi', alsoIn('hi')), {pace: () => 1}), path('next', 'hi'))).toEqual([expect.stringMatching(/^error: the next scene is 81 spoken characters; /)]);
  });
});

describe('the ending', () => {
  /** What is found of how long the ending is heard for, at the next scene. */
  const ending = (board: StoryboardV2, options: CheckOptions = {}): string[] => matching(check(board, options), path('next'), /the ending, the next scene and the outro/);
  const WRITE = 'Write it as the standard ending: a [pause] before the open question, a [long pause] after it and a [pause] after the ask, or a few more words in the next scene.';
  const ESTIMATE = ' It is voiced already, and its take, not this estimate, says how it is: this matters only if it is voiced again.';
  /** Video 1 remade, its next scene and its outro saying their words without their tags. */
  const untagged = (): StoryboardV2 => {
    const board = video();
    for (const role of ['next', 'outro'] as const) {
      const scene = board.scenes[indexOf(board, role)]!;
      scene.narration.en = scene.narration.en.replace(/\[[^\]]*\] ?/gu, '').trim();
    }
    return board;
  };

  it('is heard for 13 s or more, from the next scene\'s first word to the outro\'s last, its pauses included: a warning under 13 s, an error under 10 (a warning once voiced)', () => {
    expect(SHORT3_RULES.series.endingSeconds).toEqual({warning: 13, error: 10});
    // Video 1 remade, as the standard ending has it, at the owner's pace and at the English rate.
    expect(ending(video())).toEqual([]);
    expect(ending(video(), {pace: () => 1})).toEqual([]);
    // Its words without their pauses fall short.
    expect(ending(untagged())).toEqual([`warning: the ending, the next scene and the outro, is heard for 12.1s (estimated at its voice's pace of 0.94); the series gives it 13s or more, so that it lands slow and curious. ${WRITE}`]);
    // Much shorter is an error for a new narration, and a warning for one voiced already.
    const short = saying('outro', "Want to know? Watch the next video: AI. Subscribe to Doctor Punch so you don't miss it.", 'en', saying('next', 'It came back in two seconds. Where did they go?'));
    const SHORT = `the ending, the next scene and the outro, is heard for 9.4s (estimated at its voice's pace of 0.94); the series gives it 13s or more, and never under 10s, so that it lands slow and curious. ${WRITE}`;
    expect(ending(short)).toEqual([`error: ${SHORT}`]);
    expect(ending(short, {voiced: () => true})).toEqual([`warning: ${SHORT}${ESTIMATE}`]);
    // A channel that is no series is not held to it.
    expect(ending(untagged(), {series: {}})).toEqual([]);
  });

  it('is estimated at the pace it is heard at: the owner\'s voice teaches at a tempo of 1.05 and ends as recorded', () => {
    const owner: CheckOptions = {pace: () => playedPace(PACE, 1.05), voiceTempo: () => 1.05, endingTempo: () => 1};
    const throughout: CheckOptions = {pace: () => playedPace(PACE, 1.05), voiceTempo: () => 1.05};
    expect(ending(video(), owner)).toEqual([]);
    // Without its pauses: as recorded, 12.1 s, as at the pace of the voice as recorded; played at the voice's tempo throughout, shorter.
    expect(ending(untagged(), owner)).toEqual([`warning: the ending, the next scene and the outro, is heard for 12.1s (estimated at its voice's pace of 0.987, 0.94 in its ending); the series gives it 13s or more, so that it lands slow and curious. ${WRITE}`]);
    expect(ending(untagged(), throughout)).toEqual([`warning: the ending, the next scene and the outro, is heard for 11.5s (estimated at its voice's pace of 0.987); the series gives it 13s or more, so that it lands slow and curious. ${WRITE}`]);
  });

  it('is held to every rule of the series by its words, whatever tags it is read with', () => {
    // Video 1 remade with the tags of its next scene and outro taken out is found the same, but for how long the ending is heard.
    expect(besidesEnding(at(check(untagged()), path('next')))).toEqual([]);
    expect(at(check(untagged()), path('outro'))).toEqual([]);
    // And with tags of its own in other places, as the guide's standard ending puts them.
    const retagged = saying('outro', "[warmly] Want to know? [pause] Watch the next video: where the seconds go. [curious] Subscribe to Doctor Punch so you don't miss it.");
    expect(at(check(retagged), path('outro'))).toEqual([]);
  });
});

describe('the outro', () => {
  /** What video 1 remade says: the channel's ask, the next video (the MCP day's network layer), and the close. */
  const OUTRO = "Want to know? Watch the next video: where the seconds go. Subscribe to Doctor Punch so you don't miss it.";
  const LINE = '"Want to know? Watch the next video: <the next topic>. Subscribe to Doctor Punch so you don\'t miss it."';
  const LESSON = "(after the last video of a day, the topic is the next lesson's title).";
  const CLOSE = "Subscribe to Doctor Punch so you don't miss it.";
  /** The outro of the remade video 1 saying `text` instead, as `check` finds it, at the owner's pace unless told otherwise. */
  const outroOf = (text: string, options: CheckOptions = {}): string[] => at(check(saying('outro', text), options), path('outro'));
  /** What is found of an outro's words but how long they are spoken for, which a line made up for a test may miss. */
  const worded = (lines: readonly string[]): string[] => lines.filter((line) => !/^warning: the outro is spoken in/.test(line));
  /** The outro saying `text` in Hindi or Telugu, its errors only, at the language's rate. */
  const inOwnWords = (language: 'hi' | 'te', text: string, options: CheckOptions = {}): string[] =>
    errorsAt(check(saying('outro', text, language, alsoIn(language)), {pace: () => 1, ...options}), path('outro', language));

  it("is the channel's ask, the next video and the close, word for word, as video 1 remade says it", () => {
    expect(SERIES.outroAsk).toBe('Want to know?');
    expect(parseNarration(video().scenes[indexOf(video(), 'outro')]!.narration.en).text).toBe(OUTRO);
    expect(at(check(video()), path('outro'))).toEqual([]);
    for (const outro of [
      OUTRO,
      // After the last video of a day, the next lesson's title.
      "Want to know? Watch the next video: MCP on the wire. Subscribe to Doctor Punch so you don't miss it.",
      // The name in quotes, which the voice does not say, and the apostrophe a writer's keyboard types.
      "Want to know? Watch the next video: host, client, server. Subscribe to “Doctor Punch” so you don't miss it.",
      'Want to know? Watch the next video: host, client, server. Subscribe to "Doctor Punch" so you don’t miss it.',
      "Want to know? Watch the next video: where the seconds go. Subscribe to 'Doctor Punch' so you don't miss it.",
      // Its delivery tags, which say how to read the words and change none of them.
      "[curious] Want to know? [pause] Watch the next video: where the seconds go. [warmly] Subscribe to Doctor Punch so you don't miss it.",
    ]) {
      expect(outroOf(outro), outro).toEqual([]);
    }
  });

  it("opens with the channel's ask, word for word (brand.outroAsk): an error, a warning once voiced", () => {
    const ASK = (first: string): string => `the outro opens with "${first}"; every video of the series opens it with the channel's ask, word for word (brand.outroAsk): ${LINE}`;
    expect(outroOf("So, want to know? Watch the next video: hosts. Subscribe to Doctor Punch so you don't miss it.")).toEqual([`error: ${ASK('So, want to know?')}`]);
    expect(outroOf("Want to know more? Watch the next video: hosts. Subscribe to Doctor Punch so you don't miss it.")).toEqual([`error: ${ASK('Want to know more?')}`]);
    // The outros voiced before the ask, as they were handed over.
    expect(outroOf("Watch the next video: how a tool call flows. Subscribe to Doctor Punch so you don't miss it.", {voiced: () => true})).toEqual([`warning: ${ASK('Watch the next video: how a tool call flows.')}${VOICED}`]);
  });

  it('says what comes next: one that does not is an error, voiced or not, as it was before the ask', () => {
    const NOTHING = `error: the outro does not say what comes next. After its ask, every video of the series names the next video: ${LINE} ${LESSON}`;
    for (const voiced of [false, true]) {
      expect(worded(outroOf("Want to know? It comes down to one program. Subscribe to Doctor Punch so you don't miss it.", {voiced: () => voiced})), `voiced: ${voiced}`).toEqual([NOTHING]);
    }
    // An outro of before the series, which names nothing next and asks for no one: every rule of it.
    expect(outroOf('That was MCP, the protocol, in three minutes. Subscribe, and I will see you in the next one.')).toEqual([
      NOTHING,
      `error: the outro opens with "That was MCP, the protocol, in three minutes."; every video of the series opens it with the channel's ask, word for word (brand.outroAsk): ${LINE}`,
      `error: the outro does not say "Subscribe to Doctor Punch". Every video of the series ends on it, with the channel's name as the voice says it (brand.spokenName): "${CLOSE}"`,
    ]);
  });

  it('names the next video, "Watch the next video:", never "Next video:", "Next lesson:" or "Next episode:" as the outros voiced before did: an error, a warning once voiced', () => {
    const SAYS = (said: string): string => `the outro says "${said}"; the series says "Watch the next video: <the next topic>."`;
    for (const said of ['Next episode: host, client, server.', 'Next video: where the seconds go.', 'Next lesson: MCP on the wire.']) {
      const outro = `Want to know? ${said} Subscribe to Doctor Punch so you don't miss it.`;
      expect(worded(outroOf(outro)), said).toEqual([`error: ${SAYS(said)}`]);
      expect(worded(outroOf(outro, {voiced: () => true})), said).toEqual([`warning: ${SAYS(said)}${VOICED}`]);
    }
    // The voice reads them the same in any case.
    expect(outroOf("Want to know? watch the next video: host, client, server. Subscribe to Doctor Punch so you don't miss it.")).toEqual([]);
  });

  it('names what the plan of the series has next: after the last video of a day, the next lesson by its title (an error, a warning once voiced)', () => {
    const video: CheckOptions = {comesNext: () => ({kind: 'video'})};
    const day: CheckOptions = {comesNext: () => ({kind: 'lesson', title: 'MCP, on the wire'})};
    const naming = (next: string): string => `Want to know? ${next} Subscribe to Doctor Punch so you don't miss it.`;
    // As the plan has it: the next video of the day by its topic, and after the last, the next lesson by its title as
    // the voice says it, in any case, with or without its commas or quotes.
    expect(outroOf(naming('Watch the next video: where the seconds go.'), video)).toEqual([]);
    for (const title of ['MCP, on the wire', 'MCP on the wire', 'mcp on the wire', '“MCP on the wire”']) expect(outroOf(naming(`Watch the next video: ${title}.`), day), title).toEqual([]);
    // Another topic than the next lesson's title, after the last video of a day.
    const LAST = (topic: string): string =>
      `the outro names "${topic}", but this is the last video of its day in content/lessons.json, and the next video starts the next lesson: the series names it by that lesson's title, "Watch the next video: MCP, on the wire."`;
    expect(outroOf(naming('Watch the next video: how models use tools.'), day)).toEqual([`error: ${LAST('how models use tools')}`]);
    expect(outroOf(naming('Watch the next video: how models use tools.'), {...day, voiced: () => true})).toEqual([`warning: ${LAST('how models use tools')}${VOICED}`]);
    expect(outroOf(naming('Watch the next video: MCP over the wire.'), day)).toEqual([`error: ${LAST('MCP over the wire')}`]);
    // A line voiced before is told once, with what the plan has next.
    const BEFORE = (said: string): string => `error: the outro says "${said}"; this is the last video of its day in content/lessons.json, and the series names the next lesson by its title: "Watch the next video: MCP, on the wire."`;
    expect(worded(outroOf(naming('Next lesson: MCP on the wire.'), day))).toEqual([BEFORE('Next lesson: MCP on the wire.')]);
    expect(worded(outroOf(naming('Next episode: MCP on the wire.'), day))).toEqual([BEFORE('Next episode: MCP on the wire.')]);
    expect(worded(outroOf(naming('Next episode: hosts.'), video))).toEqual(['error: the outro says "Next episode: hosts."; the series says "Watch the next video: <the next topic>."']);
    // With nothing planned next, as for a topic no day lists, the line alone.
    expect(outroOf(naming('Watch the next video: anything at all.'), {comesNext: () => undefined})).toEqual([]);
    // Hindi and Telugu say "Watch the next video" in their own words, which are not held to the plan.
    expect(inOwnWords('hi', 'जानना है? अगला video देखिए: host, client, server. Doctor Punch को subscribe करें, ताकि कुछ miss न हो।', day)).toEqual([]);
  });

  it('is held to none of the line when it says nothing: that it has no words is the finding', () => {
    expect(outroOf('').filter((line) => !/outro is spoken in/.test(line))).toEqual(['error: narration has no spoken text']);
  });

  it('names a topic of at most 24 characters: an error, a warning once voiced', () => {
    expect(SHORT3_RULES.series.outroTopicChars).toBe(24);
    const naming = (topic: string): string => `Want to know? Watch the next video: ${topic}. Subscribe to Doctor Punch so you don't miss it.`;
    // As many as the line keeps inside the outro's time, 109 spoken characters: 7.3 s at the owner's pace.
    expect(Array.from('where did the seconds go')).toHaveLength(24);
    expect(outroOf(naming('where did the seconds go'))).toEqual([]);
    // One more is said in more than the outro's time as well.
    const TIME = /^warning: the outro is spoken in 7\.4s/;
    const TOPIC = 'the outro names the next video in 25 characters ("where all of seconds went"); the series names it in 24 or fewer, in a few plain words. Cut about 1.';
    expect(outroOf(naming('where all of seconds went'))).toEqual([`error: ${TOPIC}`, expect.stringMatching(TIME)]);
    expect(matching(check(saying('outro', naming('where all of seconds went')), {voiced: () => true}), path('outro'), /names the next/)).toEqual([`warning: ${TOPIC}${VOICED}`]);
    expect(outroOf(naming('the whole MCP specification'))).toEqual([
      'error: the outro names the next video in 27 characters ("the whole MCP specification"); the series names it in 24 or fewer, in a few plain words. Cut about 3.',
      expect.stringMatching(/^warning: the outro is spoken in 7\.5s/),
    ]);
    // A colon and nothing after it names nothing.
    expect(matching(check(saying('outro', "Want to know? Watch the next video:. Subscribe to Doctor Punch so you don't miss it.")), path('outro'), /names nothing/)).toEqual([
      'error: the outro says "Watch the next video:." and names nothing: name the next video in a few plain words, 24 characters at most.',
    ]);
  });

  it('asks to subscribe to the channel by the name the voice says: an error, a warning once voiced', () => {
    const NAME = `Every video of the series ends on it, with the channel's name as the voice says it (brand.spokenName): "${CLOSE}"`;
    const closing = (close: string): string => `Want to know? Watch the next video: host, client, server. ${close}`;
    expect(outroOf(closing("Subscribe to this channel so you don't miss it."))).toEqual([`error: the outro does not say "Subscribe to Doctor Punch". ${NAME}`]);
    expect(outroOf(closing("Follow Doctor Punch so you don't miss a thing."))).toEqual([`error: the outro does not say "Subscribe to Doctor Punch". ${NAME}`]);
    // Written short or joined, the name is what the voice may misread, and that is said, in quotes or not.
    for (const written of ['Dr. Punch', 'Dr.Punch', 'DrPunch', '“Dr. Punch”']) {
      const bare = written.replace(/[“”]/gu, '');
      expect(outroOf(closing(`Subscribe to ${written} so you don't miss it.`)), written).toEqual([
        `error: the outro does not say "Subscribe to Doctor Punch": it writes the channel's name "${bare}", which the voice may misread. ${NAME}`,
      ]);
    }
    // Voiced already under the name the channel had then: a warning.
    expect(outroOf(closing("Subscribe to this channel so you don't miss it."), {voiced: () => true})).toEqual([`warning: the outro does not say "Subscribe to Doctor Punch". ${NAME}${VOICED}`]);
    // The words of the name without the title are no name: "punch" is a word the narration may use.
    expect(outroOf("Want to know? Watch the next video: hosts. One punch. Subscribe to Doctor Punch so you don't miss it.")).toEqual([
      expect.stringMatching(/^error: the outro says more than its ask, what comes next and its close \("One punch\."\)/),
    ]);
    // Without a spoken name, the outro is held to its ask, its next video and its length.
    const unnamed = {hookLine: HOOK_LINE, subscribeLine: SERIES.subscribeLine, outroAsk: SERIES.outroAsk};
    expect(outroOf(closing("Subscribe to this channel so you don't miss it."), {series: unnamed})).toEqual([]);
  });

  it('ends on the close, word for word, and says nothing else: an error, a warning once voiced', () => {
    const ENDS = (last: string): string => `the outro ends "${last}"; every video of the series ends on the same words, with the channel's name as the voice says it (brand.spokenName): "${CLOSE}"`;
    for (const last of ['Subscribe to Doctor Punch to follow the series.', "So subscribe to Doctor Punch so you don't miss it.", "Subscribe to doctor punch so you don't miss it.", 'Subscribe to Doctor Punch so you never miss it.']) {
      expect(outroOf(`Want to know? Watch the next video: host, client, server. ${last}`), last).toEqual([`error: ${ENDS(last)}`]);
    }
    expect(outroOf('Want to know? Watch the next video: host, client, server. Subscribe to Doctor Punch to follow the series.', {voiced: () => true})).toEqual([
      `warning: ${ENDS('Subscribe to Doctor Punch to follow the series.')}${VOICED}`,
    ]);
    // A sentence more, between the ask, the next video and the close.
    const MORE = (said: string): string => `the outro says more than its ask, what comes next and its close ("${said}"): every video of the series says exactly ${LINE}`;
    expect(outroOf("Want to know? Watch the next video: hosts. It is a big one. Subscribe to Doctor Punch so you don't miss it.")).toEqual([`error: ${MORE('It is a big one.')}`]);
    expect(outroOf("Want to know? Stay with me. Watch the next video: hosts. Subscribe to Doctor Punch so you don't miss it.")).toEqual([`error: ${MORE('Stay with me.')}`]);
    expect(outroOf("Want to know? Stay with me. Watch the next video: hosts. Subscribe to Doctor Punch so you don't miss it.", {voiced: () => true})).toEqual([`warning: ${MORE('Stay with me.')}${VOICED}`]);
  });

  it('opens on what comes next on a channel with no ask: an error, voiced or not, as before the ask', () => {
    const asking = {spokenName: SERIES.spokenName, hookLine: HOOK_LINE, subscribeLine: SERIES.subscribeLine};
    const NO_ASK = '"Watch the next video: <the next topic>. Subscribe to Doctor Punch so you don\'t miss it."';
    const said = (text: string, voiced = false): string[] => errorsAt(check(saying('outro', text), {series: asking, voiced: () => voiced}), path('outro'));
    expect(said("Watch the next video: where the seconds go. Subscribe to Doctor Punch so you don't miss it.")).toEqual([]);
    expect(said("Watch the next video: MCP on the wire. Subscribe to Doctor Punch so you don't miss it.")).toEqual([]);
    for (const voiced of [false, true]) {
      expect(said("That was MCP, the protocol. Subscribe to Doctor Punch so you don't miss it.", voiced), `voiced: ${voiced}`).toEqual([
        `error: the outro opens with "That was MCP, the protocol."; every video of the series opens it on what comes next: ${NO_ASK} ${LESSON}`,
      ]);
    }
  });

  it('names the channel as the voice says it in Hindi and Telugu, in Latin letters, with or without an ending joined to it: an error, a warning once voiced', () => {
    const NOT = 'error: the outro does not name the channel as the voice says it, "Doctor Punch" (brand.spokenName): every video of the series ends asking to subscribe to it. Write the name as it is, in Latin letters.';
    expect(inOwnWords('hi', 'जानना है? अगला video: host, client, server. Doctor Punch को subscribe करें, ताकि कुछ miss न हो।')).toEqual([]);
    expect(inOwnWords('hi', 'जानना है? अगला video: host, client, server. इस channel को subscribe करें, ताकि कुछ miss न हो।')).toEqual([NOT]);
    expect(inOwnWords('te', 'తెలుసుకోవాలా? తదుపరి video: host, client, server. Doctor Punchని subscribe చేయండి.')).toEqual([]);
    expect(inOwnWords('te', 'తెలుసుకోవాలా? తదుపరి video: host, client, server. Dr. Punchని subscribe చేయండి.')).toEqual([NOT]);
    // The English words of the line are the narrator's own there: neither the ask nor "Next video" is looked for.
    expect(inOwnWords('hi', 'अगला episode: host, client, server. Doctor Punch को subscribe करें, ताकि कुछ miss न हो।')).toEqual([]);
    // Voiced: a warning.
    const voiced = at(check(saying('outro', 'तदुपरि: host, client, server. इस channel को subscribe करें।', 'hi', alsoIn('hi')), {pace: () => 1, voiced: () => true}), path('outro', 'hi'));
    expect(voiced.filter((line) => /does not name the channel/.test(line))).toEqual([`${NOT.replace(/^error/, 'warning')}${VOICED}`]);
  });

  it('is spoken for 6.2 to 7.3 s, its words as estimated at the pace its voice records at: a warning outside', () => {
    expect(SHORT3_RULES.series.outroSeconds).toEqual({min: 6.2, max: 7.3});
    // Video 1's, at the English rate (6.6 s) and at the owner's pace (7.1 s).
    for (const pace of [1, PACE]) expect(at(check(video(), {pace: () => pace}), path('outro')), `pace ${pace}`).toEqual([]);
    // The line with a topic of 7 to 24 characters, at the owner's pace.
    expect(outroOf("Want to know? Watch the next video: tracing. Subscribe to Doctor Punch so you don't miss it.")).toEqual([]);
    expect(outroOf("Want to know? Watch the next video: where did the seconds go. Subscribe to Doctor Punch so you don't miss it.")).toEqual([]);
    expect(outroOf("Want to know? Watch the next video: MCP. Subscribe to Doctor Punch so you don't miss it.")).toEqual([
      `warning: the outro is spoken in 5.9s (estimated at its voice's pace of 0.94); the series' outro takes 6.2 to 7.3s, over the full subscribe card: ${LINE} Add about 5 characters.`,
    ]);
    // Only a topic longer than the series names one in says it in more than the card's time.
    expect(outroOf("Want to know? Watch the next video: the whole MCP specification. Subscribe to Doctor Punch so you don't miss it.")).toEqual([
      expect.stringMatching(/^error: the outro names the next video in 27 characters/),
      `warning: the outro is spoken in 7.5s (estimated at its voice's pace of 0.94); the series' outro takes 6.2 to 7.3s, over the full subscribe card: ${LINE} Cut about 4 characters.`,
    ]);
    // Its words are held, not its pauses: a [pause] lengthens the outro as heard, and takes no line the window refuses.
    expect(outroOf("[curious] Want to know? [pause] Watch the next video: tracing. [warmly] Subscribe to Doctor Punch so you don't miss it.")).toEqual([]);
    expect(outroOf("[curious] Want to know? [pause] Watch the next video: MCP. [warmly] Subscribe to Doctor Punch so you don't miss it.")).toEqual([
      `warning: the outro is spoken in 6.4s (estimated at its voice's pace of 0.94), its words in 5.9s at the pace its voice records at (0.94, without the pauses of its tags); the series' outro takes 6.2 to 7.3s at that pace, over the full subscribe card: ${LINE} Add about 5 characters.`,
    ]);
    // Under the 4.5 s the closing animation needs, that error is all that is said of its length.
    expect(matching(check(saying('outro', 'Want to know? Watch the next video: AI. Subscribe to Doctor Punch.')), path('outro'), /spoken in/)).toEqual([
      expect.stringMatching(/^error: the outro is spoken in 4\.4s \(estimated at its voice's pace of 0\.94\); the closing subscribe animation plays over it and needs at least 4\.5s\./),
    ]);
    // A channel that is no series is not held to it.
    expect(outroOf("Want to know? Watch the next video: MCP. Subscribe to Doctor Punch so you don't miss it.", {series: {}})).toEqual([]);
  });

  it('takes exactly the same lines from a voice played faster, its ending too or not: the window is held at the pace the voice records at', () => {
    // The owner's voice played a tenth faster, its ending too: recorded at 0.94, heard at 1.034.
    const faster: CheckOptions = {pace: () => playedPace(PACE, 1.1), voiceTempo: () => 1.1};
    // As config/channel.json plays it: a twentieth faster while it teaches, its ending as recorded.
    const owner: CheckOptions = {pace: () => playedPace(PACE, 1.05), voiceTempo: () => 1.05, endingTempo: () => 1};
    /** The topics the line can name after "Watch the next video:", by their length, with nothing said of how long the outro is spoken. */
    const taken = (options: CheckOptions): number[] =>
      Array.from({length: 40}, (_, index) => index + 1).filter(
        (count) => outroOf(`Want to know? Watch the next video: ${'t'.repeat(count)}. Subscribe to Doctor Punch so you don't miss it.`, options).every((line) => !/the outro is spoken in/.test(line)),
      );
    const asRecorded = taken({});
    expect(asRecorded).toEqual(Array.from({length: 18}, (_, index) => index + 7));
    expect(taken(faster)).toEqual(asRecorded);
    expect(taken(owner)).toEqual(asRecorded);
    // And at other tempos, of this voice and of one that speaks at the language's rate.
    for (const tempo of [0.9, 1.05, 1.25]) expect(taken({pace: () => playedPace(PACE, tempo), voiceTempo: () => tempo}), `tempo ${tempo}`).toEqual(asRecorded);
    for (const tempo of [1.1, 1.2]) expect(taken({pace: () => playedPace(1, tempo), voiceTempo: () => tempo}), `pace 1, tempo ${tempo}`).toEqual(taken({pace: () => 1}));
    // Held at the pace as heard instead, the window would take other lines.
    expect(taken({pace: () => playedPace(PACE, 1.1)})).not.toEqual(asRecorded);
    // What is said gives both: as heard, and at the pace its voice records at, where the window is.
    expect(outroOf("Want to know? Watch the next video: MCP. Subscribe to Doctor Punch so you don't miss it.", faster)).toEqual([
      `warning: the outro is spoken in 5.4s (estimated at its voice's pace of 1.034), its words in 5.9s at the pace its voice records at (0.94, before its tempo of 1.1); the series' outro takes 6.2 to 7.3s at that pace, over the full subscribe card: ${LINE} Add about 5 characters.`,
    ]);
    // The owner's ending is heard as recorded: the outro as heard is its words at that pace.
    expect(outroOf("Want to know? Watch the next video: MCP. Subscribe to Doctor Punch so you don't miss it.", owner)).toEqual([
      `warning: the outro is spoken in 5.9s (estimated at its voice's pace of 0.987, 0.94 in its ending); the series' outro takes 6.2 to 7.3s, over the full subscribe card: ${LINE} Add about 5 characters.`,
    ]);
    // The 4.5 s the closing animation needs is a time of the video: it goes by the voice as heard.
    expect(matching(check(saying('outro', 'Want to know? Watch the next video: AI. Subscribe to Doctor Punch.'), faster), path('outro'), /spoken in/)).toEqual([
      expect.stringMatching(/^error: the outro is spoken in 4\.0s \(estimated at its voice's pace of 1\.034\); the closing subscribe animation plays over it and needs at least 4\.5s\./),
    ]);
  });

  it('speaks to a Hindi or Telugu narrator of their own line, and says that a voiced take decides', () => {
    const CARD = 'the series\' outro takes 6.2 to 7.3s, over the full subscribe card:';
    const ESTIMATE = ' It is voiced already, and its take, not this estimate, says how it is: this matters only if it is voiced again.';
    const hindi = 'जानना है? अगला video: host, client और server, तीनों एक साथ, step by step. Doctor Punch को subscribe करें, ताकि कुछ भी miss न हो।';
    for (const voiced of [false, true]) {
      expect(at(check(saying('outro', hindi, 'hi', alsoIn('hi')), {pace: () => 1, voiced: () => voiced}), path('outro', 'hi')), `voiced: ${voiced}`).toEqual([
        `warning: the outro is spoken in 8.8s (estimated, in Hindi); ${CARD} the narrator's own words for ${LINE} Cut about 23 characters.${voiced ? ESTIMATE : ''}`,
      ]);
    }
    const telugu = 'తెలుసుకోవాలా? తదుపరి video: host, client, server అన్నీ కలిపి, step by step. Doctor Punchని subscribe చేయండి, ఏదీ miss అవ్వకుండా.';
    expect(at(check(saying('outro', telugu, 'te', alsoIn('te')), {pace: () => 1}), path('outro', 'te'))).toEqual([
      `warning: the outro is spoken in 8.8s (estimated, in Telugu); ${CARD} the narrator's own words for ${LINE} Cut about 23 characters.`,
    ]);
    // In English, voiced, the line itself and the note.
    expect(matching(check(saying('outro', "Want to know? Watch the next video: the whole MCP specification. Subscribe to Doctor Punch so you don't miss it."), {voiced: () => true}), path('outro'), /spoken in/)).toEqual([
      `warning: the outro is spoken in 7.5s (estimated at its voice's pace of 0.94); ${CARD} ${LINE} Cut about 4 characters.${ESTIMATE}`,
    ]);
  });
});
