/**
 * The series: every 3-minute Short of a channel with a spoken name or a subscribe line (brand.spokenName,
 * brand.subscribeLine) opens and ends the same way (`checkSeries` in src/core/validate.ts). It is tried on video 1,
 * content/shorts3/what-is-mcp.json, which opens and ends that way, and on copies of it with one thing changed. A
 * changed scene keeps every cue marker it had, all before its first word, so nothing else is found at its narration.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {SpokenBrand} from '../../src/core/brand';
import type {Language} from '../../src/core/languages';
import {codePointLength, parseNarration} from '../../src/core/narration';
import {storyboardV2Schema, type SceneRole, type StoryboardV2} from '../../src/core/storyboard';
import {SHORT3_RULES, checkStoryboard, isSeries, openingOf, validateStoryboard, type CheckOptions, type Issue} from '../../src/core/validate';

const VIDEO_1 = 'content/shorts3/what-is-mcp.json';
const SERIES: SpokenBrand = {spokenName: 'Doctor Agent Chains', subscribeLine: 'If this is helping, tap subscribe.'};
/** The pace of the owner's English voice, as config/channel.json has it. */
const PACE = 0.9;

const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
const video1 = (): StoryboardV2 => storyboardV2Schema.parse(read(VIDEO_1));
const indexOf = (board: StoryboardV2, role: SceneRole): number => board.scenes.findIndex((scene) => scene.role === role);
/** Where the narration of the scene of a role is, in video 1. */
const path = (role: SceneRole, language: Language = 'en'): string => `scenes[${indexOf(video1(), role)}].narration.${language}`;

/** The board with the scene of `role` saying `text` in `language`, after the cue markers it had. */
function saying(role: SceneRole, text: string, language: Language = 'en', board: StoryboardV2 = video1()): StoryboardV2 {
  const scene = board.scenes[indexOf(board, role)]!;
  const markers = parseNarration(scene.narration.en).order.map((id) => `{${id}}`).join('');
  scene.narration[language] = `${markers}${text}`;
  return board;
}

/** Video 1 with its English narration copied into `language` as it is, and its YouTube text, to change scene by scene. */
function alsoIn(language: Language, board: StoryboardV2 = video1()): StoryboardV2 {
  for (const scene of board.scenes) scene.narration[language] = scene.narration.en;
  board.youtube[language] = board.youtube.en;
  return board;
}

const check = (board: StoryboardV2, options: CheckOptions = {}): Issue[] => checkStoryboard(board, {pace: () => PACE, series: SERIES, ...options});
const at = (issues: readonly Issue[], where: string): string[] => issues.filter((issue) => issue.path === where).map((issue) => `${issue.level}: ${issue.message}`);
const errorsAt = (issues: readonly Issue[], where: string): string[] => at(issues, where).filter((line) => line.startsWith('error'));

describe('the series of a channel', () => {
  it('is a channel with a spoken name, a hook line or a subscribe line', () => {
    expect(isSeries(undefined)).toBe(false);
    expect(isSeries({})).toBe(false);
    expect(isSeries({spokenName: undefined, subscribeLine: undefined})).toBe(false);
    expect(isSeries({spokenName: 'Doctor Agent Chains'})).toBe(true);
    expect(isSeries({subscribeLine: 'If this is helping, tap subscribe.'})).toBe(true);
    expect(isSeries({hookLine: "Want to know how? Here's how."})).toBe(true);
    expect(isSeries({spokenName: undefined, hookLine: undefined, subscribeLine: undefined})).toBe(false);
    expect(isSeries(SERIES)).toBe(true);
  });

  it('passes video 1, which opens and ends as the series does: it finds nothing there that the template alone does not', () => {
    for (const pace of [1, PACE]) {
      const alone = validateStoryboard(read(VIDEO_1), {format: 'short3', pace: () => pace});
      const asSeries = validateStoryboard(read(VIDEO_1), {format: 'short3', pace: () => pace, series: SERIES});
      expect(asSeries.ok, `pace ${pace}`).toBe(true);
      expect(asSeries.issues, `pace ${pace}`).toEqual(alone.issues);
    }
  });

  it('holds a storyboard to none of it for a channel that is not one, so the fixtures pass as they did', () => {
    for (const file of ['tests/fixtures/shorts3/load-balancing.json', 'tests/fixtures/shorts3/every-picture.json']) {
      for (const series of [undefined, {}, {spokenName: undefined, subscribeLine: undefined}]) {
        expect(validateStoryboard(read(file), {format: 'short3', ...(series === undefined ? {} : {series})}).issues, file).toEqual([]);
      }
    }
    // They are older than the series, which a channel that is one would hold them to.
    const held = validateStoryboard(read('tests/fixtures/shorts3/load-balancing.json'), {format: 'short3', series: SERIES});
    expect(held.ok).toBe(false);
    expect(held.issues.map((issue) => `${issue.level} ${issue.path}`)).toEqual([
      'warning scenes[4].narration.en',
      'error scenes[11].narration.en',
      'error scenes[11].narration.en',
      'error scenes[12].narration.en',
      'error scenes[12].narration.en',
    ]);
  });

  it('leaves the 59-second storyboards what they were', () => {
    for (const topic of ['load-balancing', 'what-is-mcp', 'mcp-tool-call-flow']) {
      const board = read(`content/storyboards/${topic}.json`);
      expect(validateStoryboard(board, {series: SERIES}).issues, topic).toEqual(validateStoryboard(board).issues);
    }
  });
});

describe('the hook', () => {
  const HOOK_REST = ' Nothing connects the two. MCP does.';
  const hooked = (first: string, language: Language = 'en'): StoryboardV2 => saying('hook', `${first}${HOOK_REST}`, language, language === 'en' ? video1() : alsoIn(language));

  it('asks its question in at most 18 words, in English: a warning over it', () => {
    expect(SHORT3_RULES.series.hookQuestionWords).toBe(18);
    // Video 1 asks in 18.
    expect(at(check(video1()), path('hook'))).toEqual([]);
    const longer = hooked('Why can your AI chat app write a poem or a song, but not find order forty two in your database?');
    expect(at(check(longer), path('hook'))).toEqual([
      'warning: the hook\'s first sentence is 21 words; the series asks its question in 18 or fewer, for a viewer from the feed to take in at once: "Why can [the running example] [what already works], but not [what today\'s video closes]?" Leave the cause and the answer to the two short sentences after it.',
    ]);
    // A Hindi sentence has more words than its English, and a Telugu one fewer: the count is not held to there.
    const hindi = hooked('आपका AI chat app एक poem तो लिख सकता है, लेकिन आपके database में order forty two क्यों नहीं ढूंढ सकता?', 'hi');
    expect(at(check(hindi, {pace: () => 1}), path('hook', 'hi'))).toEqual([]);
  });

  it('asks its question in its first sentence, in every language: an error, voiced or not, in place of the stake the template takes', () => {
    const QUESTION = (first: string): string =>
      `error: the hook opens with "${first}", which is not a question. Every video of the series opens on its question, the one the next scene of the episode before left open, asked as if for the first time: "Why can [the running example] [what already works], but not [what today's video closes]?"`;
    // A failure is a stake the template of a 3-minute Short takes, but the series asks back a question.
    const failure = 'Your AI chat app cannot find order forty two in your database.';
    for (const voiced of [false, true]) expect(at(check(hooked(failure), {voiced: () => voiced}), path('hook')), `voiced: ${voiced}`).toEqual([QUESTION(failure)]);
    // Neither a question nor a failure: what the series finds is said, and not the template's finding too.
    const flat = 'Your AI chat app writes poems all day.';
    expect(at(check(hooked(flat)), path('hook'))).toEqual([QUESTION(flat)]);
    expect(at(checkStoryboard(hooked(flat), {pace: () => PACE}), path('hook'))).toEqual([expect.stringMatching(/^error: the video opens with "Your AI chat app writes poems all day\.", which neither asks a question nor names a failure\./)]);
    // In Hindi and Telugu, by its question mark.
    for (const [language, first] of [
      ['hi', 'आपका AI chat app आपके database में order forty two नहीं ढूंढ सकता।'],
      ['te', 'మీ AI chat app మీ database లో order forty two కనిపెట్టలేదు.'],
    ] as const) {
      expect(errorsAt(check(hooked(first, language), {pace: () => 1}), path('hook', language)), language).toEqual([QUESTION(first)]);
    }
    // A question ends on its question mark, with an exclamation mark or a closing quote after it.
    for (const first of ['Why can your AI chat app write a poem, but never find order forty two?!', '"Why can your AI chat app write a poem, but not find order forty two?"']) {
      expect(at(check(hooked(first)), path('hook')), first).toEqual([]);
    }
  });

  it('opens on its question: never on a greeting, the episode before, the channel\'s name or an episode number (an error, voiced or not)', () => {
    const OPEN = 'a viewer who comes from the feed must never feel behind. Open on the question itself: "Why can [the running example] [what already works], but not [what today\'s video closes]?"';
    const cases: Array<[string, string]> = [
      ['Welcome back, why can your AI chat app write a poem, but not find order forty two?', 'a greeting ("Welcome")'],
      ['Hey everyone, why can your AI chat app write a poem, but not find order forty two?', 'a greeting ("Hey")'],
      ['Oh hi, why can your AI chat app write a poem, but not find order forty two?', 'a greeting ("hi")'],
      ['Good morning, why can your AI chat app write a poem, but not find order forty two?', 'a greeting ("Good morning")'],
      ['“Hi”, why can your AI chat app write a poem, but not find order forty two?', 'a greeting ("Hi")'],
      ['Last time we asked: why can your chat app not find order forty two?', 'the episode before ("Last time")'],
      ['Okay, so last time we asked: why can your chat app not find order forty two?', 'the episode before ("last time")'],
      ['Remember last time we asked: why can your chat app not find order forty two?', 'the episode before ("Remember last time")'],
      ['So, previously on this channel: why can your chat app not find order forty two?', 'the episode before ("previously")'],
      ['In the last episode, why could your chat app not find order forty two?', 'the episode before ("In the last episode")'],
      ['In the last video, why could your chat app not find order forty two?', 'the episode before ("In the last video")'],
      ['Last video, we asked: why can the server never see your whole chat?', 'the episode before ("Last video")'],
      ['Our last video ended on a question: why can the server never see your whole chat?', 'the episode before ("Our last video")'],
      ['Yesterday we asked: why can the server never see your whole chat?', 'the episode before ("Yesterday we")'],
      ["In yesterday's video, we asked: why can the server never see your whole chat?", 'the episode before ("In yesterday\'s video")'],
      ['We asked last time: why can the server never see your whole chat?', 'the episode before ("We asked last time")'],
      ['Episode two: why can your AI chat app write a poem, but not find order forty two?', 'an episode number ("Episode two")'],
      ['In our 3rd episode, why can your chat app not find order forty two?', 'an episode number ("In our 3rd episode")'],
      ['Part two of our MCP series: why can the server never see your whole chat?', 'an episode number ("Part two")'],
      ['In part two, why can the server never see your whole chat?', 'an episode number ("In part two")'],
      // Whom it speaks to comes before what it opens with.
      ['Guys, last time we asked: why can the server never see your whole chat?', 'the episode before ("last time")'],
      ['Friends, welcome back, so why can your chat app not find order forty two?', 'a greeting ("welcome")'],
      ['Okay everyone, last time we asked why the server never sees your whole chat?', 'the episode before ("last time")'],
      ['Everyone, in the last episode the server found order forty two, so why not the chat?', 'the episode before ("in the last episode")'],
    ];
    for (const [first, found] of cases) {
      for (const voiced of [false, true]) expect(at(check(hooked(first), {voiced: () => voiced}), path('hook')), `${first} (voiced: ${voiced})`).toEqual([`error: the hook opens with ${found}; ${OPEN}`]);
    }
    // The channel's name, however it is written, anywhere in the first sentence.
    for (const [first, name] of [
      ['Why can Doctor Agent Chains write a poem, but not find order forty two in your database?', 'Doctor Agent Chains'],
      ['Why can Dr. AgentChains write a poem, but not find order forty two in your database?', 'Dr. AgentChains'],
      ['Why can your app, says DoctorAgentChains, not find order forty two in your database?', 'DoctorAgentChains'],
    ]) {
      expect(at(check(hooked(first!)), path('hook')), first).toEqual([`error: the hook opens with the channel's name ("${name}"); ${OPEN} The outro names the channel.`]);
    }
    // All it opens with, in one finding.
    const welcome = check(hooked('Welcome back to Doctor Agent Chains, episode two: why can your app not find order forty two?'));
    expect(at(welcome, path('hook'))).toEqual([`error: the hook opens with a greeting ("Welcome") and the channel's name ("Doctor Agent Chains"); ${OPEN} The outro names the channel.`]);
    // Without a spoken name, the channel's name is not known.
    expect(at(check(hooked('Why can Doctor Agent Chains write a poem, but not find order forty two in your database?'), {series: {subscribeLine: SERIES.subscribeLine}}), path('hook'))).toEqual([]);
  });

  it('may say the same words where they are not a greeting, the episode before or the channel', () => {
    for (const first of [
      // "The last time" something happened is not the episode before.
      'Remember the last time your AI chat app could not find order forty two?',
      'We cache the last time a user logged in, so why can your chat app not see it?',
      // Past the start of its opening, "last time" and "previously" are its own.
      'Why did your chat app find order forty two last time, but not today?',
      'Why does a previously working chat app not find order forty two?',
      // A question that opens on a running example made of episodes: the series' own question.
      'Why can episode one stream instantly, but never episode two?',
      'Why can the last episode of your show load at once, but the next one stall?',
      'Why can the first episode load at once, but never the second?',
      "Why can last time's cache answer at once, but never today's?",
      'The last video you watched loaded at once, so why can the next one stall?',
      // The words of the name, without the title, are no name.
      'Why can agent chains find order forty two, but your chat app cannot?',
      // A word that only holds a greeting is none, nor is a greeting's word past the first, before a word it does not
      // greet, or joined to one; nor is "Previously" before what it qualifies.
      'Why can this chat app write a poem, but not find order forty two?',
      'Why does your welcome email find order forty two, but not your chat app?',
      'Hello world apps find order forty two, so why can your chat app not?',
      'Welcome emails arrive in a second, so why can your password reset take minutes?',
      'Hi-fi audio streams fine, so why can your chat app not find order forty two?',
      'Hey Siri can set a timer, so why can your chat app not find order forty two?',
      'Previously cached pages load at once, so why can your chat app not find order forty two?',
      // Whom it would speak to, as the subject of its question.
      'Friends share photos at once, so why can your chat app not find order forty two?',
      // A video that is no episode.
      'Why does the previous video segment of order forty two never load?',
    ]) {
      expect(at(check(hooked(first)), path('hook')), first).toEqual([]);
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
      ['hi', 'Doctor Agent Chains पर आज: आपका chat app order forty two क्यों नहीं ढूंढ सकता?', 'the channel\'s name ("Doctor Agent Chains")'],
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
      const findings = errorsAt(check(hooked(first, language), {pace: () => 1}), path('hook', language));
      expect(findings, first).toEqual([expect.stringMatching(new RegExp(`^error: the hook opens with ${found.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}; `))]);
    }
    // Their own question passes, with "last time" in it where the running example says it.
    for (const [language, first] of [
      ['hi', 'आपका AI chat app poem लिख सकता है, लेकिन order forty two क्यों नहीं ढूंढ सकता?'],
      ['hi', 'आपका app पिछली बार order ढूंढ पाया, तो इस बार क्यों नहीं?'],
      ['te', 'మీ AI chat app poem రాయగలదు, కానీ order forty two ఎందుకు కనిపెట్టలేదు?'],
      ['te', 'మీ app గత సారి order కనిపెట్టింది, ఈ సారి ఎందుకు కనిపెట్టలేదు?'],
    ] as const) {
      expect(at(check(hooked(first, language), {pace: () => 1}), path('hook', language)), first).toEqual([]);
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
});

describe('the subscribe scene', () => {
  it("says the channel's line word for word, in English: a warning when it does not", () => {
    expect(at(check(video1()), path('subscribe'))).toEqual([]);
    for (const line of ['If this helps, hit subscribe.', 'If this is helping, tap subscribe. It is free.', 'if this is helping, tap subscribe.']) {
      expect(at(check(saying('subscribe', line)), path('subscribe')), line).toEqual([
        `warning: the subscribe scene says "${line}"; every video of the series says the channel's line (brand.subscribeLine), word for word: "If this is helping, tap subscribe."`,
      ]);
    }
    // Hindi and Telugu say it in the narrator's words, which no setting holds.
    expect(at(check(saying('subscribe', 'अगर ये helpful लग रहा है, तो subscribe कर दो।', 'hi', alsoIn('hi')), {pace: () => 1}), path('subscribe', 'hi'))).toEqual([]);
    // A channel without a subscribe line holds it to none.
    expect(at(check(saying('subscribe', 'If this helps, hit subscribe.'), {series: {spokenName: SERIES.spokenName}}), path('subscribe'))).toEqual([]);
  });
});

describe('the next scene', () => {
  const START = 'The server found order forty two';
  const END = ', but never saw your whole chat. How?';
  /** A next scene of `count` spoken characters, as video 1's, with its first words stretched or cut. */
  const nextOf = (count: number): string =>
    count >= START.length + END.length ? `${START}${' and so on'.repeat(10).slice(0, count - START.length - END.length)}${END}` : `${START.slice(0, count - END.length)}${END}`;

  it('ends on a question mark, in every language: an error, voiced or not', () => {
    expect(at(check(video1()), path('next'))).toEqual([]);
    const statement = 'The server found order forty two, but never saw your whole chat.';
    const QUESTION = 'error: the next scene does not end on a question mark: it is the open loop the next video\'s hook asks back. End it on that question, in one to eight words: "[what the running example just did, and the twist]. [the open question]?"';
    for (const voiced of [false, true]) expect(at(check(saying('next', statement), {voiced: () => voiced}), path('next'))).toEqual([QUESTION]);
    for (const language of ['hi', 'te'] as const) {
      expect(errorsAt(check(saying('next', 'Server को order forty two मिला, पर पूरी chat नहीं दिखी।', language, alsoIn(language)), {pace: () => 1}), path('next', language)), language).toEqual([QUESTION]);
    }
    // A closing quote after it is still a question, and so is an exclamation mark, which the voice reads as one.
    expect(at(check(saying('next', 'The server found order forty two, but never saw your chat. "How?"')), path('next'))).toEqual([]);
    expect(at(check(saying('next', 'The server found order forty two, but never saw your chat. How?!')), path('next'))).toEqual([]);
    expect(at(check(saying('next', 'The server found order forty two, but never saw your chat. How!')), path('next'))).toEqual([QUESTION]);
  });

  it('is 55 to 70 spoken characters: a warning outside, an error under 45 or over 80 (a warning once voiced)', () => {
    expect(SHORT3_RULES.series.nextChars).toEqual({warning: {min: 55, max: 70}, error: {min: 45, max: 80}});
    const found = (count: number, options: CheckOptions = {}): string[] => {
      const board = saying('next', nextOf(count));
      expect(codePointLength(parseNarration(board.scenes[indexOf(board, 'next')]!.narration.en).text)).toBe(count);
      return at(check(board, options), path('next'));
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

describe('the outro', () => {
  it('opens on what comes next, "Next episode:" or "Next lesson:", in English: an error, voiced or not', () => {
    expect(at(check(video1()), path('outro'))).toEqual([]);
    // The endings of the next two videos of the day.
    for (const outro of ['Next episode: how a tool call flows. Subscribe to Doctor Agent Chains to follow the series.', 'Next lesson: MCP on the wire. Subscribe to Doctor Agent Chains to follow the series.']) {
      expect(at(check(saying('outro', outro)), path('outro')), outro).toEqual([]);
    }
    for (const voiced of [false, true]) {
      expect(at(check(saying('outro', 'That was MCP, the protocol. Subscribe to Doctor Agent Chains to follow the series.'), {voiced: () => voiced}), path('outro'))).toEqual([
        'error: the outro opens with "That was MCP, the protocol."; every video of the series opens it on what comes next: "Next episode: [the next topic]." or, after the last video of a lesson, "Next lesson: [the next lesson\'s title]."',
      ]);
    }
    // Hindi and Telugu say "next episode" in their own words.
    expect(errorsAt(check(saying('outro', 'अगला episode: host, client, server. Doctor Agent Chains को subscribe करें।', 'hi', alsoIn('hi')), {pace: () => 1}), path('outro', 'hi'))).toEqual([]);
  });

  it('asks to subscribe to the channel by the name the voice says: an error when it does not', () => {
    const NAME = 'Every video of the series ends on it, with the channel\'s name as the voice says it (brand.spokenName): "Subscribe to Doctor Agent Chains to follow the series."';
    expect(at(check(saying('outro', 'Next episode: host, client, server. Subscribe to this channel to follow the whole series.')), path('outro'))).toEqual([`error: the outro does not say "Subscribe to Doctor Agent Chains". ${NAME}`]);
    expect(at(check(saying('outro', 'Next episode: host, client, server. Follow Doctor Agent Chains to see the whole series.')), path('outro'))).toEqual([`error: the outro does not say "Subscribe to Doctor Agent Chains". ${NAME}`]);
    // Written short or joined, the name is what the voice may misread, and that is said.
    expect(at(check(saying('outro', 'Next episode: host, client, server. Subscribe to Dr. AgentChains to follow the whole series.')), path('outro'))).toEqual([
      `error: the outro does not say "Subscribe to Doctor Agent Chains": it writes the channel's name "Dr. AgentChains", which the voice may misread. ${NAME}`,
    ]);
    // In quotes too, which the voice does not say; written short, the name in quotes is still what it may misread.
    for (const quoted of ['“Doctor Agent Chains”', '"Doctor Agent Chains"', "'Doctor Agent Chains'"]) {
      const outro = `Next episode: host, client, server. Subscribe to ${quoted} to follow the series.`;
      expect(at(check(saying('outro', outro)), path('outro')), outro).toEqual([]);
    }
    expect(at(check(saying('outro', 'Next episode: host, client, server. Subscribe to “Dr. AgentChains” to follow the series.')), path('outro'))).toEqual([
      `error: the outro does not say "Subscribe to Doctor Agent Chains": it writes the channel's name "Dr. AgentChains", which the voice may misread. ${NAME}`,
    ]);
    // In any case, anywhere in the outro.
    expect(at(check(saying('outro', 'Next episode: host, client, server. So subscribe to Doctor Agent Chains for the series.')), path('outro'))).toEqual([]);
    // Without a spoken name, the outro is held to its opening and length only.
    expect(at(check(saying('outro', 'Next episode: host, client, server. Subscribe to this channel to follow the whole series.'), {series: {subscribeLine: SERIES.subscribeLine}}), path('outro'))).toEqual([]);
  });

  it('names the channel as the voice says it in Hindi and Telugu, in Latin letters, with or without an ending joined to it', () => {
    const hindi = (outro: string): string[] => errorsAt(check(saying('outro', outro, 'hi', alsoIn('hi')), {pace: () => 1}), path('outro', 'hi'));
    expect(hindi('अगला episode: host, client, server. Doctor Agent Chains को subscribe करें।')).toEqual([]);
    expect(hindi('अगला episode: host, client, server. इस channel को subscribe करें, series के लिए।')).toEqual([
      'error: the outro does not name the channel as the voice says it, "Doctor Agent Chains" (brand.spokenName): every video of the series ends asking to subscribe to it. Write the name as it is, in Latin letters.',
    ]);
    const telugu = (outro: string): string[] => errorsAt(check(saying('outro', outro, 'te', alsoIn('te')), {pace: () => 1}), path('outro', 'te'));
    expect(telugu('తదుపరి episode: host, client, server. Doctor Agent Chainsని subscribe చేయండి.')).toEqual([]);
    expect(telugu('తదుపరి episode: host, client, server. Dr. AgentChainsని subscribe చేయండి.')).toEqual([expect.stringMatching(/^error: the outro does not name the channel as the voice says it, "Doctor Agent Chains"/)]);
  });

  it('is spoken for 5.5 to 6.5 s, as estimated at the pace of its voice: a warning outside', () => {
    expect(SHORT3_RULES.series.outroSeconds).toEqual({min: 5.5, max: 6.5});
    // Video 1's, at the English rate (5.7 s) and at the owner's pace (6.3 s).
    for (const pace of [1, PACE]) expect(at(check(video1(), {pace: () => pace}), path('outro')), `pace ${pace}`).toEqual([]);
    expect(at(check(saying('outro', 'Next episode: the host, the client and the server. Subscribe to Doctor Agent Chains to follow the series.')), path('outro'))).toEqual([
      'warning: the outro is spoken in 7.4s (estimated at its voice\'s pace of 0.9); the series\' outro takes 5.5 to 6.5s, over the full subscribe card: "Next episode: [the next topic]. Subscribe to Doctor Agent Chains to follow the series." Cut about 13 characters.',
    ]);
    expect(at(check(saying('outro', 'Next episode: hosts. Subscribe to Doctor Agent Chains for the series.')), path('outro'))).toEqual([
      'warning: the outro is spoken in 4.9s (estimated at its voice\'s pace of 0.9); the series\' outro takes 5.5 to 6.5s, over the full subscribe card: "Next episode: [the next topic]. Subscribe to Doctor Agent Chains to follow the series." Add about 10 characters.',
    ]);
    // Under the 4.5 s the closing animation needs, that error is all that is said.
    expect(at(check(saying('outro', 'Next episode: hosts. Subscribe to Doctor Agent Chains.')), path('outro'))).toEqual([expect.stringMatching(/^error: the outro is spoken in 3\.\ds \(estimated at its voice's pace of 0\.9\); the closing subscribe animation plays over it and needs at least 4\.5s\./)]);
    // A channel that is no series is not held to it.
    expect(at(check(saying('outro', 'Next episode: hosts. Subscribe to Doctor Agent Chains for the series.'), {series: {}}), path('outro'))).toEqual([]);
  });

  it("speaks to a Hindi or Telugu narrator of their own line, and says that a voiced take decides", () => {
    const CARD = 'the series\' outro takes 5.5 to 6.5s, over the full subscribe card:';
    const LINE = '"Next episode: [the next topic]. Subscribe to Doctor Agent Chains to follow the series."';
    const VOICED = ' It is voiced already, and its take, not this estimate, says how it is: this matters only if it is voiced again.';
    const hindi = 'अगला episode: host, client और server, तीनों एक साथ, step by step. Doctor Agent Chains को subscribe करें, series follow करने के लिए।';
    for (const voiced of [false, true]) {
      expect(at(check(saying('outro', hindi, 'hi', alsoIn('hi')), {pace: () => 1, voiced: () => voiced}), path('outro', 'hi')), `voiced: ${voiced}`).toEqual([
        `warning: the outro is spoken in 9.0s (estimated, in Hindi); ${CARD} the narrator's own words for ${LINE} Cut about 37 characters.${voiced ? VOICED : ''}`,
      ]);
    }
    const telugu = 'తదుపరి episode: host, client, server అన్నీ కలిపి, step by step. Doctor Agent Chainsని subscribe చేయండి, series follow అవ్వడానికి.';
    expect(at(check(saying('outro', telugu, 'te', alsoIn('te')), {pace: () => 1}), path('outro', 'te'))).toEqual([
      `warning: the outro is spoken in 8.9s (estimated, in Telugu); ${CARD} the narrator's own words for ${LINE} Cut about 35 characters.`,
    ]);
    // In English, voiced, the line itself and the note.
    expect(at(check(saying('outro', 'Next episode: the host, the client and the server. Subscribe to Doctor Agent Chains to follow the series.'), {voiced: () => true}), path('outro'))).toEqual([
      `warning: the outro is spoken in 7.4s (estimated at its voice's pace of 0.9); ${CARD} ${LINE} Cut about 13 characters.${VOICED}`,
    ]);
  });
});
