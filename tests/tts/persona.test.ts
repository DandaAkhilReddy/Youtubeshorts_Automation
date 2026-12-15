/**
 * Narrator personas in config/channel.json, the rotation that picks them, and
 * the narrator a storyboard resolves to. Nothing here reaches the voice service.
 *
 * Every test builds its own voice section on the committed one with personas
 * and rotation taken out, so whatever the owner turns on in config/channel.json,
 * and whichever day the tests run on, they test the same thing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {LANGUAGES} from '../../src/core/languages';
import {storyboardSchema, type Storyboard} from '../../src/core/storyboard';
import {configSchema, loadConfig, type Config} from '../../src/pipeline/config';
import {inspectStoryboard, publishedNarrations, storyboardStatus} from '../../src/pipeline/inspect';
import {PATHS} from '../../src/pipeline/paths';
import {
  DEFAULT_PERSONA,
  PersonaError,
  calendarDay,
  castPersona,
  castPersonas,
  cloneVoiceIds,
  describePersonas,
  narratorFor,
  narratorsOfTopic,
  personaProblems,
  rotationInWords,
  speaksInClone,
  storyboardNarrator,
  todayFor,
  topicNarrators,
  weekdayOf,
  withPersonaProblems,
  withPersonas,
  type CastInput,
} from '../../src/tts/persona';
import {TOPIC, scratchProject, testConfig, useTestChannel} from '../pipeline/project';

// What this file's code checks a storyboard with reads config/channel.json for the channel's pace and stage:
// the channel the tests are written for, not the owner's.
useTestChannel();

/** config/channel.json as committed, for the one test that checks it against the committed storyboards. */
const shipped = loadConfig();

/**
 * The channel the tests are written for, without personas and rotation: what every other test builds on. Not the
 * committed config, whose voices the owner may mark as a clone or give a pace.
 */
const base: Config = (() => {
  const channel = testConfig();
  const {personas: _personas, rotation: _rotation, ...voice} = channel.voice;
  return {...channel, voice};
})();

/** A roast persona with English and Hindi voices and no Telugu one. */
const ROAST = {
  id: 'roast',
  name: 'The Roaster',
  tone: 'roast',
  style: 'Deadpan and quick.',
  voices: {en: {id: 'voice-roast-en', name: 'Gravel', stability: 0.35}, hi: {id: 'voice-roast-hi', name: 'Tez', similarityBoost: 0.9}},
};
const TEACHER = {
  id: 'teacher',
  name: 'The Teacher',
  tone: 'teacher',
  voices: {en: {id: 'voice-calm-en', name: 'Calm'}, hi: {id: 'voice-calm-hi', name: 'Shaant'}, te: {id: 'voice-calm-te', name: 'Prashaanta'}},
};

/** The base config with its voice section changed. */
const withVoice = (voice: Record<string, unknown>): Record<string, unknown> => ({...base, voice: {...base.voice, ...voice}});
const parse = (voice: Record<string, unknown>) => configSchema.safeParse(withVoice(voice));
const configWith = (voice: Record<string, unknown>): Config => configSchema.parse(withVoice(voice));
const messages = (voice: Record<string, unknown>): string[] => {
  const result = parse(voice);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
};

/** A config written before personas existed: no personas, no rotation. */
const legacyConfig = (): Record<string, unknown> => structuredClone(base);

const input = (day: string, topicId = 'load-balancing', episode: number | null = 1): CastInput => ({topicId, day, episode});

describe('config: voice.personas and voice.rotation', () => {
  it('loads the committed config, which can voice every narrator the committed storyboards name', () => {
    // Whatever personas and rotation the owner has chosen: the config parses (it did, above) and validate would pass.
    for (const file of fs.readdirSync('content/storyboards').filter((name) => name.endsWith('.json'))) {
      const inspection = withPersonaProblems(inspectStoryboard(JSON.parse(fs.readFileSync(path.join('content/storyboards', file), 'utf8')), shipped.languages), shipped, () => false);
      expect(inspection.issues.filter((issue) => issue.path.startsWith('persona')), file).toEqual([]);
    }
    for (const language of LANGUAGES) expect(narratorFor(shipped, DEFAULT_PERSONA, language).voice.id).toBe(shipped.voice.voices[language].id);
  });

  it('still loads a config written before personas existed, and narrates it with the voices under voice.voices', () => {
    const parsed = configSchema.safeParse(legacyConfig());
    expect(parsed.success).toBe(true);
    const legacy = parsed.data!;
    expect(legacy.voice.personas).toBeUndefined();
    expect(legacy.voice.rotation).toBeUndefined();
    for (const language of LANGUAGES) {
      expect(castPersona(legacy, input('2026-12-05'), language)).toBe(DEFAULT_PERSONA);
      expect(narratorFor(legacy, DEFAULT_PERSONA, language)).toEqual({
        persona: DEFAULT_PERSONA,
        name: 'Default narrator',
        tone: 'teacher',
        style: '',
        voice: {id: base.voice.voices[language].id, name: base.voice.voices[language].name, clone: base.voice.voices[language].clone === true},
        pace: base.voice.voices[language].pace ?? 1,
        // Played as recorded: a config written before there were tempos has none, nor an ending tempo.
        recordedPace: base.voice.voices[language].pace ?? 1,
        tempo: 1,
        endingTempo: 1,
        settings: {stability: base.voice.stability, similarityBoost: base.voice.similarityBoost},
      });
    }
  });

  it('accepts personas with settings per voice and every kind of rotation', () => {
    const personas = [ROAST, TEACHER];
    for (const rotation of [
      {by: 'fixed', persona: 'roast'},
      {by: 'fixed', persona: 'default', languages: {hi: 'roast'}},
      {by: 'weekday', weekdays: {sat: 'roast', sun: 'roast', mon: 'teacher'}},
      {by: 'weekday', weekdays: {}, timeZone: 'America/Los_Angeles'},
      {by: 'cycle', cycle: ['default', 'default', 'roast']},
    ]) {
      expect(messages({personas, rotation}), JSON.stringify(rotation)).toEqual([]);
    }
  });

  it('rejects, when the config is loaded, what would otherwise go wrong in the middle of a run', () => {
    expect(messages({personas: [ROAST, {...ROAST, name: 'Again'}]})).toEqual(['voice.personas.1.id: another persona already has the id "roast"']);
    expect(messages({personas: [{...ROAST, id: 'default'}]})).toEqual([expect.stringMatching(/^voice\.personas\.0\.id: "default" stands for the voices under voice\.voices/)]);
    expect(messages({personas: [{...ROAST, id: 'Roast Guy'}]})[0]).toMatch(/^voice\.personas\.0\.id: must be a lowercase id/);
    expect(messages({personas: [{...ROAST, tone: 'sarcastic'}]})[0]).toMatch(/^voice\.personas\.0\.tone:/);
    expect(messages({personas: [{...ROAST, voices: {}}]})).toEqual([expect.stringMatching(/^voice\.personas\.0\.voices: give the persona a voice for at least one language/)]);
    expect(messages({personas: [ROAST], rotation: {by: 'fixed', persona: 'teacher'}})).toEqual(['voice.rotation.persona: "teacher" is not a persona. Use "default" or one of voice.personas: "roast"']);
    expect(messages({personas: undefined, rotation: {by: 'cycle', cycle: ['default', 'roast']}})).toEqual(['voice.rotation.cycle.1: "roast" is not a persona. Use "default" or one of voice.personas: there are none yet']);
    expect(messages({personas: [ROAST], rotation: {by: 'weekday', weekdays: {fri: 'ghost'}}})).toEqual([expect.stringMatching(/^voice\.rotation\.weekdays\.fri: "ghost" is not a persona/)]);
    expect(messages({personas: [ROAST], rotation: {by: 'weekday', weekdays: {friday: 'roast'}}})[0]).toMatch(/^voice\.rotation\.weekdays/);
    expect(messages({personas: [ROAST], rotation: {by: 'weekday', weekdays: {}, timeZone: 'Mars/Olympus'}})).toEqual(['voice.rotation.timeZone: must be an IANA time zone, such as "Asia/Kolkata"']);
    expect(messages({personas: [ROAST], rotation: {by: 'fixed', persona: 'default', languages: {te: 'roast'}}})).toEqual([
      'voice.rotation.languages.te: Telugu is pinned to "roast", which has no Telugu voice. Give it one under voice.personas, or pin another persona',
    ]);
    expect(messages({personas: [ROAST], rotation: {by: 'sometimes'}})[0]).toMatch(/^voice\.rotation\.by:/);
  });

  it('refuses style and speed with eleven_v4, which does not use them, and takes them with a model that does', () => {
    const tuned = {...ROAST, voices: {en: {...ROAST.voices.en, style: 0.4, speed: 1.05}}};
    expect(messages({model: 'eleven_v4', personas: [tuned]})).toEqual([
      expect.stringMatching(/^voice\.personas\.0\.voices\.en\.style: eleven_v4 does not use style \(ElevenLabs: "Style and Speed sliders are not available in Eleven v4"\)\. Leave it out/),
      expect.stringMatching(/^voice\.personas\.0\.voices\.en\.speed: eleven_v4 does not use speed/),
    ]);
    expect(messages({model: 'eleven_v4_turbo', personas: [tuned]})).toHaveLength(2);
    expect(messages({model: 'eleven_v3', personas: [tuned]})).toEqual([expect.stringMatching(/^voice\.personas\.0\.voices\.en\.speed: eleven_v3 does not use speed/)]);
    expect(messages({model: 'eleven_multilingual_v2', personas: [tuned]})).toEqual([]);
    // Speed stays where the timeline can absorb it: the scripts are written to rates measured at 1.0.
    expect(messages({model: 'eleven_multilingual_v2', personas: [{...ROAST, voices: {en: {...ROAST.voices.en, speed: 1.2}}}]})[0]).toMatch(/speed/);
  });

  it('names the setting that is wrong when config/channel.json is read', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-persona-config-'));
    try {
      const file = path.join(dir, 'channel.json');
      fs.writeFileSync(file, JSON.stringify(withVoice({personas: [ROAST], rotation: {by: 'fixed', persona: 'roastt'}})));
      expect(() => loadConfig(file)).toThrow(/voice\.rotation\.persona: "roastt" is not a persona/);
    } finally {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  });
});

describe('the rotation', () => {
  it('without a rotation, the default narrator speaks every language of every topic', () => {
    const config = configWith({personas: [ROAST, TEACHER]});
    expect(castPersonas(config, input('2026-12-05'), LANGUAGES)).toEqual({en: 'default', hi: 'default', te: 'default'});
  });

  it('fixed: the persona narrates the languages it has a voice for, and the default narrator the others', () => {
    const config = configWith({personas: [ROAST], rotation: {by: 'fixed', persona: 'roast'}});
    expect(castPersonas(config, input('2026-12-05'), LANGUAGES)).toEqual({en: 'roast', hi: 'roast', te: 'default'});
  });

  it('weekday: goes by the day the video is published, and the same topic on the same day always gets the same narrator', () => {
    const config = configWith({personas: [ROAST, TEACHER], rotation: {by: 'weekday', weekdays: {sat: 'roast', sun: 'roast', mon: 'teacher'}}});
    expect(weekdayOf('2026-12-05')).toBe('sat');
    expect(castPersonas(config, input('2026-12-05'), ['en', 'hi'])).toEqual({en: 'roast', hi: 'roast'});
    expect(castPersonas(config, input('2026-12-07'), LANGUAGES)).toEqual({en: 'teacher', hi: 'teacher', te: 'teacher'});
    // A weekday the rule leaves out goes to the default narrator.
    expect(castPersonas(config, input('2026-12-08'), LANGUAGES)).toEqual({en: 'default', hi: 'default', te: 'default'});
    const first = [0, 1, 2].map(() => castPersonas(config, input('2026-12-06', 'caching', 9), LANGUAGES));
    expect(new Set(first.map((cast) => JSON.stringify(cast))).size).toBe(1);
  });

  it('cycle: takes turns by episode, so every third video is the roast', () => {
    const config = configWith({personas: [ROAST], rotation: {by: 'cycle', cycle: ['default', 'default', 'roast']}});
    const english = [1, 2, 3, 4, 5, 6, 7].map((episode) => castPersona(config, input('2026-12-05', `topic-${episode}`, episode), 'en'));
    expect(english).toEqual(['default', 'default', 'roast', 'default', 'default', 'roast', 'default']);
    // The day plays no part in a cycle.
    expect(castPersona(config, input('2027-01-01', 'topic-3', 3), 'en')).toBe('roast');
  });

  it('cycle without an episode: the topic id alone decides, the same on every run and spread over the turns', () => {
    const config = configWith({personas: [ROAST, TEACHER], rotation: {by: 'cycle', cycle: ['default', 'teacher', 'roast']}});
    const ids = Array.from({length: 60}, (_, index) => `topic-${index}`);
    const once = ids.map((id) => castPersona(config, input('2026-12-05', id, null), 'en'));
    const again = ids.map((id) => castPersona(config, input('2026-12-09', id, null), 'en'));
    expect(again).toEqual(once);
    for (const persona of ['default', 'teacher', 'roast']) expect(once.filter((picked) => picked === persona).length).toBeGreaterThan(5);
  });

  it('a pinned language keeps its narrator whatever the rule says', () => {
    const config = configWith({personas: [ROAST, TEACHER], rotation: {by: 'weekday', weekdays: {sat: 'roast'}, languages: {te: 'teacher', hi: 'default'}}});
    expect(castPersonas(config, input('2026-12-05'), LANGUAGES)).toEqual({en: 'roast', hi: 'default', te: 'teacher'});
    expect(castPersonas(config, input('2026-12-07'), LANGUAGES)).toEqual({en: 'default', hi: 'default', te: 'teacher'});
  });

  it('refuses a day that is not written YYYY-MM-DD rather than guess', () => {
    const config = configWith({personas: [ROAST], rotation: {by: 'fixed', persona: 'roast'}});
    for (const day of ['2026-12-5', '05-12-2026', '2026-02-30', 'Saturday', '']) {
      expect(() => castPersona(config, input(day), 'en'), day).toThrow(/is not a day written as YYYY-MM-DD/);
    }
    expect(weekdayOf('2024-02-29')).toBe('thu');
  });

  it('counts "today" in the rotation time zone, India unless the rotation names another', () => {
    const late = new Date('2026-11-29T20:00:00Z');
    expect(calendarDay(late, 'Asia/Kolkata')).toBe('2026-11-30');
    expect(calendarDay(late, 'UTC')).toBe('2026-11-29');
    expect(todayFor(configWith({personas: [ROAST]}), late)).toBe('2026-11-30');
    const pacific = configWith({personas: [ROAST], rotation: {by: 'weekday', weekdays: {sun: 'roast'}, timeZone: 'America/Los_Angeles'}});
    expect(todayFor(pacific, late)).toBe('2026-11-29');
    expect(castPersona(pacific, input(todayFor(pacific, late)), 'en')).toBe('roast');
  });

  it('leaves a written narration with the narrator it records, and casts only the languages still to be written', () => {
    const config = configWith({personas: [ROAST, TEACHER], rotation: {by: 'fixed', persona: 'roast'}});
    const written = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));
    expect(narratorsOfTopic(config, written, input('2026-12-05'), LANGUAGES)).toEqual({en: 'default', hi: 'default', te: 'default'});
    const englishOnly = {...written, persona: {te: 'teacher'}, scenes: written.scenes.map((scene) => ({...scene, narration: {en: scene.narration.en}}))};
    expect(narratorsOfTopic(config, englishOnly, input('2026-12-05'), LANGUAGES)).toEqual({en: 'default', hi: 'roast', te: 'teacher'});
    expect(narratorsOfTopic(config, null, input('2026-12-05'), LANGUAGES)).toEqual({en: 'roast', hi: 'roast', te: 'default'});
  });

  it('says what it does in words', () => {
    expect(rotationInWords(configWith({personas: [ROAST]}))).toBe('Rotation: none. The default narrator speaks every video. "roast" is defined but never picked.');
    const weekday = configWith({personas: [ROAST, TEACHER], rotation: {by: 'weekday', weekdays: {sat: 'roast'}, languages: {te: 'teacher'}}});
    expect(rotationInWords(weekday)).toBe(
      'Rotation: by the weekday of the day a video is published, counted in Asia/Kolkata: mon default, tue default, wed default, thu default, fri default, sat roast, sun default; te always teacher. A persona without a voice for a language leaves that language to the default narrator.',
    );
    const lines = describePersonas(weekday);
    expect(lines).toContain('"roast": The Roaster, roast tone. Deadpan and quick.');
    expect(lines).toContain('  en  Gravel (voice-roast-en)  stability 0.35');
    expect(lines).toContain('  te  no voice: the default narrator speaks this language instead');
  });
});

describe('narrators', () => {
  const config = configWith({personas: [ROAST, TEACHER], rotation: {by: 'fixed', persona: 'roast'}});
  const sample = (): Storyboard => storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

  it('a persona brings its own voice, tone and style, and the shared settings it does not replace', () => {
    expect(narratorFor(config, 'roast', 'en')).toEqual({
      persona: 'roast',
      name: 'The Roaster',
      tone: 'roast',
      style: 'Deadpan and quick.',
      voice: {id: 'voice-roast-en', name: 'Gravel', clone: false},
      pace: 1,
      recordedPace: 1,
      tempo: 1,
      endingTempo: 1,
      settings: {stability: 0.35, similarityBoost: base.voice.similarityBoost},
    });
    expect(narratorFor(config, 'roast', 'hi').settings).toEqual({stability: base.voice.stability, similarityBoost: 0.9});
    expect(narratorFor(config, 'teacher', 'te')).toMatchObject({tone: 'teacher', style: '', voice: {id: 'voice-calm-te'}});
  });

  it('a storyboard that names no persona is narrated by the default narrator, as before', () => {
    const board = sample();
    expect(board.persona).toBeUndefined();
    for (const language of LANGUAGES) expect(storyboardNarrator(config, board, language).voice.id).toBe(base.voice.voices[language].id);
  });

  it('never hands a narration to a voice it was not written for: a persona the config cannot voice is an error, not a fallback', () => {
    const board = {...sample(), persona: {en: 'ghost', te: 'roast'}};
    expect(() => storyboardNarrator(config, board, 'en')).toThrow(PersonaError);
    expect(() => storyboardNarrator(config, board, 'en')).toThrow(/The English narration of "load-balancing" was written for the persona "ghost": "ghost" is not a narrator persona in config\/channel\.json \(voice\.personas has "roast", "teacher"\)/);
    expect(() => storyboardNarrator(config, board, 'te')).toThrow(/The persona "roast" \(The Roaster\) has no Telugu voice/);
    expect(() => storyboardNarrator(config, board, 'te')).toThrow(/Nothing was recorded/);
    // Hindi names nobody, so the default narrator speaks it.
    expect(storyboardNarrator(config, board, 'hi').persona).toBe(DEFAULT_PERSONA);
  });

  it('reports every persona a storyboard names that the config cannot voice, for validate', () => {
    expect(personaProblems(config, {persona: {en: 'roast', hi: 'teacher'}})).toEqual([]);
    expect(personaProblems(config, {persona: {en: 'ghost', te: 'roast'}})).toEqual([
      {level: 'error', path: 'persona.en', message: expect.stringContaining('"ghost" is not a narrator persona')},
      {level: 'error', path: 'persona.te', message: expect.stringContaining('has no Telugu voice')},
    ]);
    expect(personaProblems(base, {})).toEqual([]);
  });

  it('only warns about a persona the config no longer has in a language whose video is already published', () => {
    const problems = personaProblems(config, {persona: {en: 'ghost', hi: 'ghost'}}, ['en']);
    expect(problems).toEqual([
      {level: 'warning', path: 'persona.en', message: expect.stringMatching(/"ghost" is not a narrator persona.*The English video is already published, so this only matters if it is produced again\.$/)},
      {level: 'error', path: 'persona.hi', message: expect.stringContaining('The Hindi voice-over cannot be recorded until the config has it.')},
    ]);
  });

  it('adds those problems to an inspection: an error makes the storyboard not ok, a warning leaves it ok', () => {
    const board = {...sample(), persona: {en: 'ghost'}};
    const inspection = inspectStoryboard(board, LANGUAGES);
    expect(inspection.ok).toBe(true);
    const refused = withPersonaProblems(inspection, config, () => false);
    expect(refused).toMatchObject({ok: false, storyboard: null, readyForDaily: false});
    expect(refused.issues).toContainEqual(expect.objectContaining({level: 'error', path: 'persona.en'}));
    // Once the English video is out, retiring the persona only leaves a warning.
    const published = withPersonaProblems(inspection, config, (storyboard, language) => storyboard.topicId === board.topicId && language === 'en');
    expect(published.ok).toBe(true);
    expect(published.issues).toContainEqual(expect.objectContaining({level: 'warning', path: 'persona.en'}));
    // A storyboard every narrator of which the config has comes back as it was.
    expect(withPersonaProblems(inspectStoryboard({...sample(), persona: {en: 'roast'}}, LANGUAGES), config, () => false).ok).toBe(true);
  });

  it('counts a video handed over to be uploaded by hand as out, as one in the ledger, in validate and the listings', () => {
    const project = scratchProject();
    try {
      const board = {...sample(), persona: {en: 'ghost'}};
      project.writeStoryboard(board);
      expect(storyboardStatus(TOPIC, LANGUAGES).valid).toBe(false);
      fs.writeFileSync(PATHS.manualPosts, JSON.stringify({posts: [{date: '2026-11-30', topicId: TOPIC, language: 'en', episode: 1, title: 'Load Balancing explained in 59 seconds'}]}));
      expect(storyboardStatus(TOPIC, LANGUAGES).valid).toBe(true);
      const inspection = withPersonaProblems(inspectStoryboard(board, LANGUAGES), project.config, publishedNarrations());
      expect(inspection.ok).toBe(true);
      expect(inspection.issues).toContainEqual(expect.objectContaining({level: 'warning', path: 'persona.en', message: expect.stringContaining('The English video is already published')}));
    } finally {
      project.remove();
    }
  });

  it('tells someone writing a storyboard by hand who narrates, in which tone, and the persona field to write', () => {
    const fresh = topicNarrators(config, null, {topicId: 'caching', day: '2026-12-05', episode: 9}, LANGUAGES);
    expect(fresh.narrators.en).toEqual({persona: 'roast', name: 'The Roaster', tone: 'roast', style: 'Deadpan and quick.', voice: 'Gravel', pace: 1, tempo: 1});
    expect(fresh.narrators.te).toMatchObject({persona: 'default', name: 'Default narrator', tone: 'teacher'});
    expect(fresh.personaField).toEqual({en: 'roast', hi: 'roast'});
    // A written storyboard keeps the narrators it records; one the config cannot voice is reported rather than thrown.
    const written = topicNarrators(config, {...sample(), persona: {hi: 'ghost'}}, {topicId: 'load-balancing', day: '2026-12-05', episode: 1}, LANGUAGES);
    expect(written.personaField).toEqual({hi: 'ghost'});
    expect(written.narrators.hi).toEqual({persona: 'ghost', problem: expect.stringContaining('"ghost" is not a narrator persona')});
    expect(written.narrators.en).toMatchObject({persona: 'default'});
    // Nobody but the default narrator: no persona field at all.
    expect(topicNarrators(base, null, {topicId: 'caching', day: '2026-12-05', episode: 9}, LANGUAGES).personaField).toBeNull();
  });

  it('records narrators after the hook, writes down no default, and drops the field when nobody is left', () => {
    const board = sample();
    const roasted = withPersonas(board, {en: 'roast', hi: 'roast', te: 'default'});
    expect(roasted.persona).toEqual({en: 'roast', hi: 'roast'});
    expect(Object.keys(roasted)).toEqual(['schemaVersion', 'topicId', 'title', 'kicker', 'hook', 'persona', 'scenes', 'youtube']);
    expect(storyboardSchema.safeParse(roasted).success).toBe(true);
    expect(withPersonas(roasted, {te: 'teacher'}).persona).toEqual({en: 'roast', hi: 'roast', te: 'teacher'});
    const back = withPersonas(roasted, {en: 'default', hi: 'default'});
    expect(back).not.toHaveProperty('persona');
    expect(back).toEqual(board);
  });
});

describe('a persona voice without an id of its own', () => {
  /** The roast as the committed config ships it: the default narrator's voices, in the roast's tone. */
  const FOLLOWING = {id: 'roast', name: 'The Roaster', tone: 'roast', voices: {en: {}, hi: {stability: 0.35}, te: {}}};
  const withDefaultEnglish = (en: {id: string; name: string}): Config =>
    configWith({voices: {...base.voice.voices, en}, personas: [FOLLOWING], rotation: {by: 'fixed', persona: 'roast'}});

  it('speaks with the default narrator\'s voice of that language, and follows it when it changes', () => {
    const before = withDefaultEnglish({id: 'voice-before-en', name: 'Before'});
    expect(narratorFor(before, 'roast', 'en')).toMatchObject({persona: 'roast', tone: 'roast', voice: {id: 'voice-before-en', name: 'Before'}});
    // The owner makes another voice (their clone, say) the default English voice: the roast speaks with it too, as README says.
    const after = withDefaultEnglish({id: 'voice-after-en', name: 'After'});
    expect(narratorFor(after, 'roast', 'en').voice).toEqual(expect.objectContaining({id: 'voice-after-en', name: 'After'}));
    expect(narratorFor(after, DEFAULT_PERSONA, 'en').voice.id).toBe('voice-after-en');
  });

  it('keeps settings of its own on the default voice, and still narrates that language', () => {
    const config = withDefaultEnglish({id: 'voice-before-en', name: 'Before'});
    expect(narratorFor(config, 'roast', 'hi')).toMatchObject({voice: {id: base.voice.voices.hi.id}, settings: {stability: 0.35, similarityBoost: base.voice.similarityBoost}});
    expect(castPersonas(config, input('2026-12-05'), LANGUAGES)).toEqual({en: 'roast', hi: 'roast', te: 'roast'});
    expect(describePersonas(config)).toContain(`  hi  the default narrator's voice, ${base.voice.voices.hi.name} (${base.voice.voices.hi.id})  stability 0.35`);
  });

  it('may not name the voice: a name goes with an id of its own, and an id with a name', () => {
    expect(messages({personas: [{...FOLLOWING, voices: {en: {name: 'Gravel'}}}]})).toEqual([
      expect.stringMatching(/^voice\.personas\.0\.voices\.en\.name: leave out the name too, or give the voice an id/),
    ]);
    expect(messages({personas: [{...FOLLOWING, voices: {en: {id: 'voice-roast-en'}}}]})).toEqual([expect.stringMatching(/^voice\.personas\.0\.voices\.en\.name: give the voice a name/)]);
  });
});

describe("a voice marked as a clone of a real person's voice", () => {
  const CLONE = {id: 'voice-clone', name: 'Owner clone'};

  it('is a clone wherever its id is used once one entry marks it, and a persona voice without an id follows the default voice', () => {
    const config = configWith({
      voices: {...base.voice.voices, en: {...CLONE, clone: true}},
      personas: [
        // The mark left off these entries does not take the label off their videos: the voice is the same.
        {id: 'own', name: 'Own voice', tone: 'teacher', voices: {en: CLONE, hi: CLONE}},
        {id: 'roast', name: 'The Roaster', tone: 'roast', voices: {en: {}, te: {}}},
      ],
    });
    expect([...cloneVoiceIds(config)]).toEqual(['voice-clone']);
    expect(narratorFor(config, DEFAULT_PERSONA, 'en').voice.clone).toBe(true);
    expect(narratorFor(config, 'own', 'hi').voice.clone).toBe(true);
    expect(narratorFor(config, 'roast', 'en').voice.clone).toBe(true);
    expect(narratorFor(config, 'roast', 'te').voice.clone).toBe(false);
    expect(narratorFor(config, DEFAULT_PERSONA, 'hi').voice.clone).toBe(false);
    expect(speaksInClone(config, {persona: {hi: 'own'}}, 'hi')).toBe(true);
    expect(speaksInClone(config, {}, 'hi')).toBe(false);
    // A narrator the config cannot voice speaks in no voice at all; that is reported on its own.
    expect(speaksInClone(config, {persona: {hi: 'ghost'}}, 'hi')).toBe(false);
    expect(describePersonas(config)).toContain('  en  Owner clone (voice-clone)  clone true');
    expect(cloneVoiceIds(base).size).toBe(0);
  });

  it('is said on a voice of its own: one without an id is the default voice, marked there', () => {
    expect(messages({personas: [{id: 'roast', name: 'The Roaster', tone: 'roast', voices: {en: {clone: true}}}]})).toEqual([
      expect.stringMatching(/^voice\.personas\.0\.voices\.en\.clone: leave out the clone too, or give the voice an id/),
    ]);
    expect(messages({voices: {...base.voice.voices, en: {...CLONE, clone: 'yes'}}})[0]).toMatch(/^voice\.voices\.en\.clone:/);
  });
});
