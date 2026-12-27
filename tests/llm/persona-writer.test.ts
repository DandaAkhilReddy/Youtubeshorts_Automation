/**
 * The script writer and narrator personas: every request that writes a
 * narration carries its narrator's tone and rules, the storyboard records who
 * each narration was written for, and the voice-over then uses exactly that
 * narrator. The model is a scripted fake.
 */
import {describe, expect, it} from 'vitest';
import {forbiddenWords} from '../../src/core/forbidden';
import {LANGUAGES} from '../../src/core/languages';
import {parseNarration} from '../../src/core/narration';
import type {Storyboard} from '../../src/core/storyboard';
import {configSchema, type Config} from '../../src/pipeline/config';
import {episodeNumber, loadCurriculum} from '../../src/pipeline/topics';
import {spokenLength} from '../../src/llm/budget';
import {addNarrationLanguages, generateStoryboard, shortenNarration} from '../../src/llm/generate';
import {GUIDE_EXAMPLE_SCENE, GUIDE_EXAMPLE_YOUTUBE, GUIDE_ROAST_NARRATION, storyboardGuide} from '../../src/llm/guide';
import {englishRequest, languageRequest, narratorBrief, shortenRequest} from '../../src/llm/prompts';
import {reviewStoryboard} from '../../src/llm/review';
import {EVERY_TONE, TONES, TONE_IDS} from '../../src/llm/tone';
import {PersonaError, narratorFor, storyboardNarrator} from '../../src/tts/persona';
import {DAY, config as baseConfig, fakeClient, languagePack, narration, narrationReply, storyboard, systemText, topic, userText} from './fixtures';
import {useTestChannel} from '../pipeline/project';

// What this file's code checks a storyboard with reads config/channel.json for the channel's pace and stage:
// the channel the tests are written for, not the owner's.
useTestChannel();

const ROAST = {
  id: 'roast',
  name: 'The Roaster',
  tone: 'roast',
  style: 'Deadpan and quick.',
  voices: {en: {id: 'voice-roast-en', name: 'Gravel'}, hi: {id: 'voice-roast-hi', name: 'Tez'}},
};
const TEACHER = {
  id: 'teacher',
  name: 'The Teacher',
  tone: 'teacher',
  voices: {en: {id: 'voice-calm-en', name: 'Calm'}, hi: {id: 'voice-calm-hi', name: 'Shaant'}, te: {id: 'voice-calm-te', name: 'Prashaanta'}},
};

/** The test config (no personas, no rotation, whatever config/channel.json says) with two personas and, optionally, a rotation. */
const withRotation = (rotation?: Record<string, unknown>): Config =>
  configSchema.parse({...baseConfig, voice: {...baseConfig.voice, personas: [ROAST, TEACHER], ...(rotation ? {rotation} : {})}});

const roastConfig = withRotation({by: 'fixed', persona: 'roast'});
const english = (): Storyboard => storyboard(['en']);

describe('narratorBrief', () => {
  it('names the narrator and carries every rule of its tone, the rules of every tone and its style note', () => {
    const brief = narratorBrief(narratorFor(roastConfig, 'roast', 'hi'), 'hi');
    expect(brief).toContain('The Hindi narration is spoken by The Roaster (persona "roast"), in the roast tone');
    expect(brief).toContain(`Who is talking: ${TONES.roast.speaker}`);
    for (const line of [...TONES.roast.does, ...TONES.roast.never, ...EVERY_TONE]) expect(brief).toContain(`- ${line}`);
    expect(brief).toContain("How this narrator talks, in the channel's own words (the rules below still apply): Deadpan and quick.");
    expect(brief).not.toContain(TONES.teacher.speaker);
  });

  it('gives the default narrator the teacher tone', () => {
    const brief = narratorBrief(narratorFor(roastConfig, 'default', 'te'), 'te');
    expect(brief).toContain("The Telugu narration is spoken by the channel's default narrator, in the teacher tone");
    for (const line of [...TONES.teacher.does, ...TONES.teacher.never]) expect(brief).toContain(`- ${line}`);
    expect(brief).not.toContain('style');
    expect(brief).not.toContain(TONES.roast.speaker);
  });
});

describe('the requests', () => {
  const roastEn = narratorFor(roastConfig, 'roast', 'en');
  const roastHi = narratorFor(roastConfig, 'roast', 'hi');
  const teacherTe = narratorFor(roastConfig, 'default', 'te');

  it('each carry the brief of the narration they ask for', () => {
    const englishText = englishRequest({topic, recentTitles: [], narrator: roastEn});
    expect(englishText).toContain(narratorBrief(roastEn, 'en'));
    expect(englishText).toContain('Leave `persona` out: the pipeline records who narrates.');
    expect(englishText).toContain('it stays a plain stake line in every tone');

    const telugu = languageRequest({topic, storyboard: english(), language: 'te', narrator: teacherTe, englishNarrator: roastEn});
    expect(telugu).toContain(narratorBrief(teacherTe, 'te'));
    expect(telugu).toContain(
      `The English was written for The Roaster (persona "roast") in the roast tone. Yours is for the channel's default narrator in the teacher tone: keep every fact and every cue marker`,
    );
    const hindi = languageRequest({topic, storyboard: english(), language: 'hi', narrator: roastHi, englishNarrator: roastEn});
    expect(hindi).toContain(narratorBrief(roastHi, 'hi'));
    expect(hindi).not.toContain('The English was written for');

    const shorter = shortenRequest({storyboard: storyboard(['en', 'hi', 'te']), language: 'hi', actualSeconds: 62, targetSeconds: 56, allowedChars: 500, narrator: roastHi});
    expect(shorter).toContain(narratorBrief(roastHi, 'hi'));
    expect(shorter).toContain('Keep the narrator\'s tone. When something has to go, a joke goes before a fact.');
  });

  it("budget each narration at the pace of its narrator's voice, and say so when it is not the language's", () => {
    const slow = configSchema.parse({
      ...roastConfig,
      voice: {...roastConfig.voice, personas: [{...ROAST, voices: {en: {...ROAST.voices.en, pace: 0.8}, hi: {...ROAST.voices.hi, pace: 1.2}}}, TEACHER]},
    });
    const aim = (text: string): number => Number(/Aim for about (\d+) characters/.exec(text)![1]);
    const even = englishRequest({topic, recentTitles: [], narrator: roastEn});
    const slower = englishRequest({topic, recentTitles: [], narrator: narratorFor(slow, 'roast', 'en')});
    expect(aim(slower)).toBeLessThan(aim(even) * 0.81);
    expect(slower).toContain("This narrator's voice speaks at 0.8 times the usual English rate, and this budget is for that voice.");
    expect(even).not.toContain("This narrator's voice speaks at");
    const faster = languageRequest({topic, storyboard: english(), language: 'hi', narrator: narratorFor(slow, 'roast', 'hi'), englishNarrator: roastEn});
    expect(aim(faster)).toBeGreaterThan(aim(languageRequest({topic, storyboard: english(), language: 'hi', narrator: roastHi, englishNarrator: roastEn})) * 1.19);
    expect(faster).toContain("This narrator's voice speaks at 1.2 times the usual Hindi rate");
  });
});

describe('generateStoryboard with personas', () => {
  it('has each language written for the narrator the rotation picks, and records it in the storyboard', async () => {
    const {client, requests} = fakeClient([english(), languagePack('hi'), languagePack('te')]);
    const result = await generateStoryboard({topic, languages: ['en', 'hi', 'te'], config: roastConfig, day: DAY, client});

    expect(userText(requests[0]!)).toContain(narratorBrief(narratorFor(roastConfig, 'roast', 'en'), 'en'));
    expect(userText(requests[1]!)).toContain(narratorBrief(narratorFor(roastConfig, 'roast', 'hi'), 'hi'));
    // The roast persona has no Telugu voice, so Telugu is the default narrator's, written in its tone.
    expect(userText(requests[2]!)).toContain(narratorBrief(narratorFor(roastConfig, 'default', 'te'), 'te'));
    expect(userText(requests[2]!)).toContain('The English was written for The Roaster (persona "roast") in the roast tone.');

    expect(result.storyboard.persona).toEqual({en: 'roast', hi: 'roast'});
    expect(Object.keys(result.storyboard)).toEqual(['schemaVersion', 'topicId', 'title', 'kicker', 'hook', 'persona', 'scenes', 'youtube']);
    // And the voice-over is recorded by the narrator each narration was written for.
    expect(storyboardNarrator(roastConfig, result.storyboard, 'en').voice.id).toBe('voice-roast-en');
    expect(storyboardNarrator(roastConfig, result.storyboard, 'hi').voice.id).toBe('voice-roast-hi');
    expect(storyboardNarrator(roastConfig, result.storyboard, 'te').voice.id).toBe(roastConfig.voice.voices.te.id);
  });

  it('does not let the model choose the narrator: a persona in its reply is replaced by the one it was asked to write for', async () => {
    const forged = {...english(), persona: {en: 'teacher', hi: 'teacher'}};
    const roasted = await generateStoryboard({topic, languages: ['en'], config: roastConfig, day: DAY, client: fakeClient([forged]).client});
    expect(roasted.storyboard.persona).toEqual({en: 'roast'});
    const plain = await generateStoryboard({topic, languages: ['en'], config: withRotation(), day: DAY, client: fakeClient([forged]).client});
    expect(plain.storyboard).not.toHaveProperty('persona');
  });

  it('keeps the system prompt the same whoever narrates, so the cached guide is reused', async () => {
    const roast = fakeClient([english()]);
    await generateStoryboard({topic, languages: ['en'], config: roastConfig, day: DAY, client: roast.client});
    const teacher = fakeClient([english()]);
    await generateStoryboard({topic, languages: ['en'], config: withRotation(), day: DAY, client: teacher.client});
    expect(systemText(roast.requests[0]!)).toBe(systemText(teacher.requests[0]!));
    expect(userText(roast.requests[0]!)).not.toBe(userText(teacher.requests[0]!));
  });

  it('goes by the day it is told, so the same topic and day always get the same narrator', async () => {
    const config = withRotation({by: 'weekday', weekdays: {sat: 'roast'}});
    const saturday = await generateStoryboard({topic, languages: ['en'], config, day: '2026-12-05', client: fakeClient([english()]).client});
    expect(saturday.storyboard.persona).toEqual({en: 'roast'});
    const monday = await generateStoryboard({topic, languages: ['en'], config, day: '2026-12-07', client: fakeClient([english()]).client});
    expect(monday.storyboard).not.toHaveProperty('persona');
  });

  it('goes by the day the video is published, not the day it is written: a Friday batch for the weekend is cast for the weekend', async () => {
    const config = withRotation({by: 'weekday', weekdays: {sat: 'roast', sun: 'roast'}});
    for (const [day, expected] of [
      ['2026-12-04', undefined],
      ['2026-12-05', {en: 'roast', hi: 'roast'}],
      ['2026-12-06', {en: 'roast', hi: 'roast'}],
    ] as const) {
      const {storyboard: written} = await generateStoryboard({topic, languages: ['en', 'hi'], config, day, client: fakeClient([english(), languagePack('hi')]).client});
      expect(written.persona, day).toEqual(expected);
    }
  });

  it('casts each language for the day of its own video when the languages go out on different days', async () => {
    const config = withRotation({by: 'weekday', weekdays: {sat: 'roast'}});
    const {client, requests} = fakeClient([english(), languagePack('hi')]);
    // The weekly schedule plans each channel on its own: here Hindi shows the topic on Saturday and English on Monday.
    const {storyboard: written} = await generateStoryboard({topic, languages: ['en', 'hi'], config, day: {en: '2026-12-07', hi: '2026-12-05', te: '2026-12-05'}, client});
    expect(written.persona).toEqual({hi: 'roast'});
    expect(userText(requests[0]!)).toContain("spoken by the channel's default narrator, in the teacher tone");
    expect(userText(requests[1]!)).toContain('spoken by The Roaster (persona "roast"), in the roast tone');
    const added = await addNarrationLanguages({topic, storyboard: english(), languages: ['hi'], config, day: {en: '2026-12-05', hi: '2026-12-07', te: '2026-12-05'}, client: fakeClient([languagePack('hi')]).client});
    expect(added.storyboard).not.toHaveProperty('persona');
    // A day per language is checked like one day for all, before anything is asked.
    const failing = fakeClient([english(), languagePack('hi')]);
    const failure = await generateStoryboard({topic, languages: ['en', 'hi'], config, day: {en: '2026-12-07', hi: '2026-02-30', te: '2026-12-05'}, client: failing.client}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RangeError);
    expect(failing.requests).toHaveLength(0);
  });

  it('will not write without the day the video is published, or with a day that is not on the calendar, and asks nothing first', async () => {
    const config = withRotation({by: 'weekday', weekdays: {sat: 'roast'}});
    for (const day of [undefined, '2026-02-30', 'Saturday']) {
      const {client, requests} = fakeClient([english()]);
      // @ts-expect-error the day is required; a caller in plain JavaScript can still leave it out
      const failure = await generateStoryboard({topic, languages: ['en'], config, day, client}).catch((error: unknown) => error);
      expect(failure, String(day)).toBeInstanceOf(RangeError);
      expect((failure as Error).message).toMatch(/is not a day written as YYYY-MM-DD/);
      expect(requests).toHaveLength(0);
    }
    const {client, requests} = fakeClient([languagePack('hi')]);
    // @ts-expect-error the same for a language added to a storyboard that exists
    await expect(addNarrationLanguages({topic, storyboard: english(), languages: ['hi'], config, client})).rejects.toBeInstanceOf(RangeError);
    expect(requests).toHaveLength(0);
  });

  it('takes turns by the topic\'s episode, read from the curriculum unless it is given', async () => {
    const config = withRotation({by: 'cycle', cycle: ['default', 'roast']});
    const episode = episodeNumber(loadCurriculum(), topic.id)!;
    const fromCurriculum = await generateStoryboard({topic, languages: ['en'], config, day: DAY, client: fakeClient([english()]).client});
    expect(fromCurriculum.storyboard.persona?.en ?? 'default').toBe(episode % 2 === 1 ? 'default' : 'roast');
    const second = await generateStoryboard({topic, languages: ['en'], config, day: DAY, episode: 2, client: fakeClient([english()]).client});
    expect(second.storyboard.persona).toEqual({en: 'roast'});
  });

  it('lets the caller name the narrator of a language, over the rotation', async () => {
    const {client, requests} = fakeClient([english(), languagePack('hi')]);
    const result = await generateStoryboard({topic, languages: ['en', 'hi'], config: roastConfig, personas: {en: 'teacher', hi: 'default'}, day: DAY, client});
    expect(userText(requests[0]!)).toContain('spoken by The Teacher (persona "teacher"), in the teacher tone');
    expect(userText(requests[1]!)).toContain("spoken by the channel's default narrator, in the teacher tone");
    expect(result.storyboard.persona).toEqual({en: 'teacher'});
  });

  it('stops before the first request when a narrator cannot be voiced', async () => {
    for (const personas of [{en: 'ghost'}, {te: 'roast'}]) {
      const {client, requests} = fakeClient([english(), languagePack('hi'), languagePack('te')]);
      const failure = await generateStoryboard({topic, languages: ['en', 'hi', 'te'], config: roastConfig, personas, day: DAY, client}).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(PersonaError);
      expect((failure as Error).message).toMatch(/Nothing was requested\.$/);
      expect(requests).toHaveLength(0);
    }
  });
});

describe('addNarrationLanguages and shortenNarration with personas', () => {
  it('writes a language for the persona the storyboard already names for it', async () => {
    const base = {...english(), persona: {hi: 'roast'}};
    const {client, requests} = fakeClient([languagePack('hi'), languagePack('te')]);
    const result = await addNarrationLanguages({topic, storyboard: base, languages: ['hi', 'te'], config: withRotation({by: 'fixed', persona: 'teacher'}), day: DAY, client});
    expect(userText(requests[0]!)).toContain('spoken by The Roaster (persona "roast"), in the roast tone');
    // Telugu names nobody, so the rotation decides.
    expect(userText(requests[1]!)).toContain('spoken by The Teacher (persona "teacher"), in the teacher tone');
    expect(result.storyboard.persona).toEqual({hi: 'roast', te: 'teacher'});
  });

  it('shortens a narration for the narrator it was written for, and keeps the persona recorded', async () => {
    const before = {...storyboard(['en', 'hi', 'te']), persona: {en: 'roast', hi: 'roast'}};
    const {client, requests} = fakeClient([narrationReply(() => narration('hi', undefined, 0.88))]);
    const after = await shortenNarration({storyboard: before, language: 'hi', actualSeconds: 62, targetSeconds: 56, config: roastConfig, client});
    expect(userText(requests[0]!)).toContain(narratorBrief(narratorFor(roastConfig, 'roast', 'hi'), 'hi'));
    expect(after.persona).toEqual({en: 'roast', hi: 'roast'});
  });

  it('will not shorten a narration whose persona the config no longer has', async () => {
    const before = {...storyboard(['en', 'hi', 'te']), persona: {hi: 'ghost'}};
    const {client, requests} = fakeClient([narrationReply(() => narration('hi', undefined, 0.88))]);
    await expect(shortenNarration({storyboard: before, language: 'hi', actualSeconds: 62, targetSeconds: 56, config: roastConfig, client})).rejects.toBeInstanceOf(PersonaError);
    expect(requests).toHaveLength(0);
  });
});

describe('words no tone allows', () => {
  // What the guard catches is tested in tests/core/forbidden.test.ts; here, that the writer is told.
  it('sends a narration or a title that has them back to the writer', async () => {
    const rude = english();
    rude.scenes[1]!.narration.en = `You absolute clown. ${rude.scenes[1]!.narration.en}`;
    rude.youtube.en = {...rude.youtube.en, title: 'WTF is a load balancer | Load Balancing'};
    const {client, requests} = fakeClient([rude, english()]);
    const result = await generateStoryboard({topic, languages: ['en'], config: roastConfig, day: DAY, client});
    const repair = userText(requests[1]!);
    expect(repair).toContain('ERROR scenes[1].narration.en: remove "You absolute clown": no tone allows profanity or calling anyone a name. A roast aims at the decision, never at the person');
    expect(repair).toContain('ERROR youtube.en.title: remove "WTF"');
    expect(result.storyboard.scenes[1]!.narration.en).not.toContain('clown');
  });
});

describe('the guide', () => {
  it('states every tone with its rules, the rules of every tone, and the persona field', () => {
    const guide = storyboardGuide();
    expect(guide).toContain('### Tone: who is talking');
    for (const id of TONE_IDS) {
      expect(guide).toContain(TONES[id].speaker);
      for (const line of [...TONES[id].does, ...TONES[id].never]) expect(guide).toContain(`- ${line}`);
    }
    for (const line of EVERY_TONE) expect(guide).toContain(`- ${line}`);
    expect(guide).toContain('| `persona` | Optional: who narrates each language');
    expect(guide).toContain("- [ ] Each narration is in its narrator's tone");
    // Someone writing a storyboard by hand is told to ask who narrates, for the day the video is published.
    expect(guide).toContain('`npm run yts -- personas --topic <topicId> --day <YYYY-MM-DD>`');
    expect(guide).toContain('the MCP tool `narrators`');
  });

  it('shows the worked scene in the roast tone, which passes every check a narration has to pass', () => {
    for (const language of LANGUAGES) {
      const roast = GUIDE_ROAST_NARRATION[language]!;
      const teacher = GUIDE_EXAMPLE_SCENE.narration[language]!;
      expect(parseNarration(roast).order, language).toEqual(parseNarration(teacher).order);
      // A tone changes the words, not the length budget.
      expect(Math.abs(spokenLength(roast) / spokenLength(teacher) - 1), language).toBeLessThan(0.1);
      expect(forbiddenWords(roast), language).toEqual([]);
    }
    const base = storyboard(['en', 'hi', 'te']);
    const candidate = {...base, scenes: [base.scenes[0], {...GUIDE_EXAMPLE_SCENE, narration: GUIDE_ROAST_NARRATION}], youtube: GUIDE_EXAMPLE_YOUTUBE};
    const review = reviewStoryboard(candidate, {languages: ['en', 'hi', 'te']});
    expect(review.findings.filter((finding) => finding.severity === 'error')).toEqual([]);
    // Two scenes are too short for a whole video, which is all there is left to say.
    expect(review.findings.every((finding) => /^narration\.(en|hi|te)$/.test(finding.path))).toBe(true);
  });
});
