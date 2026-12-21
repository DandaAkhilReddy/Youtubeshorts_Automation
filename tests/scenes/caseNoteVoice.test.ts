/**
 * The case notes (src/core/written.ts, src/video/chrome/caseNote.ts) as voice D reads the narration they are written
 * along (src/core/narration.ts, src/tts/played.ts): a narration with delivery tags in it, the teaching played at the
 * voice's tempo and the ending, the next scene and the outro, at a tempo of its own, joined where the take is silent.
 *
 * A written word goes up as the voice says the same word. It is matched to the spoken words alone, so that a tag is
 * never matched, written or counted, and it is timed by the words as they are played: the next case is written at the
 * pace the ending is heard at, not at the voice's tempo and not as the take was recorded, by a Short and by a lesson
 * alike. validate and the layout checks run the rules of both at the pace the voice is heard at, its ending at the
 * ending's, and the guide's model, which has the tags, validates and lays out with its notes. Takes are generated tones
 * with a made-up alignment, as in tests/tts/ending.test.ts; the voice service is never called.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {writeWav} from '../../src/audio/pcm';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {FPS, SAMPLE_RATE, framesFromSeconds} from '../../src/core/constants';
import {LANGUAGES} from '../../src/core/languages';
import {lessonProps, planLesson} from '../../src/core/lesson';
import {parseNarration, pauseSecondsOf, splitWords} from '../../src/core/narration';
import {caseNotesOf, resolveStoryboard, type CaseNote, type RenderProps} from '../../src/core/resolve';
import {storyboardV2Schema, type SceneRole, type StoryboardV2} from '../../src/core/storyboard';
import {endingFrom, estimateTake, estimateTiming, type Pacing, type VoiceTiming} from '../../src/core/timing';
import {comparable, matchable, questionSpan, writeAlong} from '../../src/core/written';
import {GUIDE3_CHANNEL, GUIDE3_PACE, GUIDE3_PACING, GUIDE3_VOICE} from '../../src/llm/guide3';
import {configSchema, loadConfig, type Config} from '../../src/pipeline/config';
import {channelTempo, inspectStoryboard} from '../../src/pipeline/inspect';
import type {Alignment, TtsTake} from '../../src/tts/cache';
import {narrate, type VoiceService} from '../../src/tts/narrate';
import {narrationPacing} from '../../src/tts/persona';
import {buildNarrationScript, type NarrationScript} from '../../src/tts/take';
import {CASE_FRAMES, casePlan} from '../../src/video/chrome/caseNote';
import {lintStoryboard} from '../../src/video/lint';
import {STAGE, STAGE_WITH_CAPTIONS} from '../../src/video/theme';
import {testConfig} from '../pipeline/project';

// Every estimate validate and the layout checks make goes through here: a spy that changes nothing, to see the pace
// each is made at.
vi.mock('../../src/core/timing', async (importOriginal) => {
  const timing = await importOriginal<typeof import('../../src/core/timing')>();
  return {...timing, estimateTiming: vi.fn(timing.estimateTiming)};
});

const hasRubberband = spawnSync('ffmpeg', ['-hide_banner', '-h', 'filter=rubberband']).stdout?.toString().includes('rubberband AVOptions') ?? false;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-casenote-voice-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

/** The guide's model, video 1 remade on the template, with the delivery tags of voice D. */
const template = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/the-template.json', 'utf8')));
/** The pace voice D is heard at: 0.98 as recorded (measured on 20 December 2026), played at 1.05 while it teaches, and as recorded in its ending. */
const VOICE_D = {pace: 1.029, ending: 0.98} as const;
const BRAND = {...DEFAULT_BRAND, template: 'sketch' as const, signature: 'Dr. Example'};
/** The stage the cast leaves the picture, 656 px tall, as tests/scenes/caseNote.test.ts has it. */
const CAST_STAGE = {...STAGE, height: 656};

/** The same storyboard with every delivery tag taken out of its narration: the same words, cue markers and pictures. */
function untagged(board: StoryboardV2): StoryboardV2 {
  const copy = structuredClone(board);
  for (const scene of copy.scenes) {
    for (const language of LANGUAGES) {
      const raw = scene.narration[language];
      if (raw !== undefined) scene.narration[language] = raw.replace(/\[[^[\]]*\]/gu, ' ').replace(/\s+/gu, ' ').trim();
    }
  }
  return copy;
}

/** The frame of the video the word `word` of the scene of `role` starts on, as `timing` has it said. */
function saidAt(board: StoryboardV2, timing: VoiceTiming, role: SceneRole, word: string): number {
  const index = board.scenes.findIndex((scene) => scene.role === role);
  const found = timing.scenes[index]!.words.find((each) => comparable(each.text) === comparable(word));
  if (!found) throw new Error(`"${word}" is not said in the ${role} scene`);
  return framesFromSeconds(found.start);
}

const framesOf = (note: CaseNote): number[] => note.words.map((word) => word.frame);
const notesOf = (props: Pick<RenderProps, 'caseNotes'>): CaseNote[] => props.caseNotes ?? [];

it("is written for voice D as the guide and config/channel.json have it", () => {
  expect(GUIDE3_PACING).toEqual(VOICE_D);
  expect(narrationPacing(loadConfig(), template(), 'en')).toEqual(VOICE_D);
});

describe('the case notes of a narration with delivery tags', () => {
  it('match the written words to the spoken words alone: a tag is never matched, written or counted', () => {
    const tagged = template();
    const plain = untagged(tagged);
    // The model has the tags of voice D in nine of its scenes; without them it says the same words, with the same cues.
    expect(tagged.scenes.flatMap((scene) => parseNarration(scene.narration.en).tags.map((tag) => tag.name))).toHaveLength(14);
    tagged.scenes.forEach((scene, index) => {
      const [said, plainly] = [parseNarration(scene.narration.en), parseNarration(plain.scenes[index]!.narration.en)];
      expect(plainly.tags).toEqual([]);
      expect(said.text).toBe(plainly.text);
      expect(said.cues).toEqual(plainly.cues);
    });
    const timing = estimateTiming(tagged, 'en', VOICE_D);
    // Every word timed is a word said: a tag is no word.
    timing.scenes.forEach((scene, index) => {
      expect(scene.words.map((word) => word.text)).toEqual(splitWords(parseNarration(tagged.scenes[index]!.narration.en).text).map((word) => word.text));
    });
    expect(timing.scenes.flatMap((scene) => scene.words).filter((word) => /[[\]]/u.test(word.text))).toEqual([]);
    const props = resolveStoryboard(tagged, timing, {brand: BRAND});
    const notes = notesOf(props);
    // What is written is the hook line and the notes as they are written, never a tag.
    expect(notes.map((note) => `${note.kind} ${note.size}`)).toEqual(['question headline', 'question asked', 'next headline']);
    expect(notes.map((note) => note.words.map((word) => word.text).join(' '))).toEqual([tagged.hook, tagged.hook, 'Where did the time go?']);
    expect(notes[1]!.rx!.lines.map((line) => line.text)).toEqual(['MCP: one shared plug']);
    // Nothing of a tag is counted. With the same timing, the narration without its tags writes every word on the same
    // frame: in English, where the take's words time them...
    expect(caseNotesOf(plain, timing, props.scenes)).toEqual(notes);
    // ...and in a language that says none of the written words, where the cues of the English narration, and how far
    // its words are said between them in characters, time them (`CueGuide` in src/core/written.ts). The tags of the
    // English narration are characters of the text sent, before every cue of its hook, and count for nothing there.
    const other: VoiceTiming = {...timing, language: 'te', scenes: timing.scenes.map((scene) => ({...scene, words: scene.words.map((word, k) => ({...word, text: `w${k}`}))}))};
    const byCues = caseNotesOf(tagged, other, props.scenes);
    expect(caseNotesOf(plain, other, props.scenes)).toEqual(byCues);
    // The cues did write it there: the hook line is not spread evenly over its stretch, as it is without them.
    const words = other.scenes[0]!.words;
    expect(framesOf(byCues[0]!)).not.toEqual(writeAlong(tagged.hook!, words, questionSpan(words)).map((word) => framesFromSeconds(word.at)));
  });

  it('writes each word as the voice says it, the pauses its tags ask for included: the hook, the question asked back, and the next case after its [pause]', () => {
    const board = template();
    const timing = estimateTiming(board, 'en', VOICE_D);
    const [hook, asked, next] = notesOf(resolveStoryboard(board, timing, {brand: BRAND})) as [CaseNote, CaseNote, CaseNote];
    // "Only writes words" is said in the hook, after [curious], and again in the why scene, after [curious].
    expect(framesOf(hook).slice(0, 3)).toEqual(['only', 'writes', 'words'].map((word) => saidAt(board, timing, 'hook', word)));
    expect(framesOf(asked).slice(0, 3)).toEqual(['only', 'writes', 'words'].map((word) => saidAt(board, timing, 'why', word)));
    // "Finds orders?" is written as the voice says "find" and "order": a plain English ending is no other word.
    expect(framesOf(hook).slice(3)).toEqual(['find', 'order'].map((word) => saidAt(board, timing, 'hook', word)));
    expect(framesOf(asked).slice(3)).toEqual(['find', 'order'].map((word) => saidAt(board, timing, 'why', word)));
    expect(['Finds', 'orders?', 'ordered', 'class', 'is', 'goes'].map(matchable)).toEqual(['find', 'order', 'order', 'class', 'is', 'goe']);
    // The next case is cued on the question's first word, "But", after a [pause]: "Where", "did" and "go?" are written as
    // they are said, and "the time", which is not said, between "did" and "go?".
    const where = saidAt(board, timing, 'next', 'where');
    expect([0, 1, 4].map((k) => next.words[k]!.frame)).toEqual([where, saidAt(board, timing, 'next', 'did'), saidAt(board, timing, 'next', 'go')]);
    expect(next.words[2]!.frame).toBeGreaterThan(next.words[1]!.frame);
    expect(next.words[3]!.frame).toBeLessThan(next.words[4]!.frame);
    // Every pause a tag asks for before it is time the voice takes before it says "where", and so before it is written:
    // four [pause] of half a second, in the hook, at the name, at the answer and before the open question.
    const pauses = board.scenes
      .slice(0, endingFrom(board)! + 1)
      .flatMap((scene) => parseNarration(scene.narration.en).tags.filter((tag) => scene.role !== 'next' || tag.name !== 'long pause'))
      .reduce((sum, tag) => sum + pauseSecondsOf(tag.name), 0);
    expect(pauses).toBe(2);
    const plain = untagged(board);
    expect(Math.abs(where - saidAt(plain, estimateTiming(plain, 'en', VOICE_D), 'next', 'where') - framesFromSeconds(pauses))).toBeLessThanOrEqual(1);
  });
});

describe("the case notes at the pace the voice is heard at, its ending at the ending's", () => {
  it("write the teaching at the voice's tempo and the next case at the pace of the ending, and nothing else moves", () => {
    const board = template();
    expect(board.scenes[endingFrom(board)!]!.role).toBe('next');
    const [atTempo, heard] = [estimateTiming(board, 'en', VOICE_D.pace), estimateTiming(board, 'en', VOICE_D)];
    const [one, voiceD] = [atTempo, heard].map((timing) => notesOf(resolveStoryboard(board, timing, {brand: BRAND}))) as [CaseNote[], CaseNote[]];
    // Up to the ending the voice is heard at its tempo either way: the hook, the question asked back and its
    // prescription are written on the same frames.
    expect(voiceD.slice(0, 2)).toEqual(one.slice(0, 2));
    // In the ending it is heard as recorded, slower: the next case is put on as the next scene starts, as before, and each
    // word is written later, as it is said, the stretch between two words longer by the ratio of the two paces.
    const [nextOne, nextD] = [one[2]!, voiceD[2]!];
    expect(nextD.from).toBe(nextOne.from);
    expect([0, 1, 4].map((k) => nextD.words[k]!.frame)).toEqual(['where', 'did', 'go'].map((word) => saidAt(board, heard, 'next', word)));
    nextD.words.forEach((word, k) => expect(word.frame, word.text).toBeGreaterThan(nextOne.words[k]!.frame));
    const stretch = (note: CaseNote): number => note.words.at(-1)!.frame - note.words[0]!.frame;
    expect(Math.abs(stretch(nextD) - (stretch(nextOne) * VOICE_D.pace) / VOICE_D.ending)).toBeLessThanOrEqual(1.5);
    // The plan of the notes writes each word from the frame the resolver gave it, once the note has landed.
    const planned = casePlan(resolveStoryboard(board, heard, {brand: BRAND}), STAGE).notes[2]!;
    const ready = planned.enter + CASE_FRAMES.enter - 2;
    expect(planned.words.map((word) => word.start)).toEqual(framesOf(nextD).map((frame) => Math.max(ready, frame)));
  });
});

/**
 * The owner's voice as recorded: 0.98 of English's 15.8 characters a second (0.94 until 20 December 2026), its takes of
 * 3-minute Shorts 3% shorter on average than the estimate at that pace (SHORT3_RULES.takes, 21 December 2026), which
 * video 1, lengthened to the budget those takes give, needs to fit the format.
 */
const CHARACTER_S = 0.97 / (15.8 * 0.98);
/** What the owner's clone took over each character of a tag (src/tts/take.ts): about a hundredth of a second, in silence. */
const TAG_CHARACTER_S = 0.01;

/**
 * A take of a narration as the owner's voice says it: each spoken character and space a 14.85th of a second, each
 * character of a tag a hundredth and silent, the pause a [pause] or [long pause] asks for on the space or the break
 * after it, half a second between scenes, and a tone over every word, as the voice is heard. Its alignment covers every
 * character sent, tags included, as ElevenLabs' does.
 */
function takeOf(script: NarrationScript, file: string): TtsTake {
  const characters = Array.from(script.text);
  const inTag = characters.map(() => false);
  const pauseAfter = new Map<number, number>();
  for (const scene of script.scenes) {
    for (const tag of scene.parsed.tags) {
      const from = scene.start + tag.request;
      const length = Array.from(`[${tag.name}]`).length;
      for (let i = from; i < from + length; i++) inTag[i] = true;
      if (pauseSecondsOf(tag.name) > 0) pauseAfter.set(from + length, pauseSecondsOf(tag.name));
    }
  }
  const starts: number[] = [];
  const ends: number[] = [];
  let clock = 0.15;
  characters.forEach((char, index) => {
    const base = inTag[index] ? TAG_CHARACTER_S : char === '\n' ? (characters[index - 1] === '\n' ? 0 : 0.5) : CHARACTER_S;
    starts.push(clock);
    clock += base + (pauseAfter.get(index) ?? 0);
    ends.push(clock);
  });
  // Sounding: a character of a word, and a space between two of them with no pause on it.
  const word = (index: number): boolean => index >= 0 && index < characters.length && !inTag[index] && !/\s/u.test(characters[index]!);
  const sounds = characters.map((char, index) => word(index) || (char === ' ' && !pauseAfter.has(index) && word(index - 1) && word(index + 1)));
  const track = new Float32Array(Math.round((clock + 0.4) * SAMPLE_RATE));
  sounds.forEach((on, index) => {
    if (!on) return;
    for (let i = Math.round(starts[index]! * SAMPLE_RATE); i < Math.round(ends[index]! * SAMPLE_RATE); i++) track[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
  });
  writeWav(file, [track]);
  const alignment: Alignment = {characters, starts, ends};
  return {audioFile: file, alignment, creditsCharged: null, requestId: null, cached: true};
}

/** The channel the tests are written for, its English voice voice D's: 0.94, played at 1.05, its ending at `endingTempo`. */
function voiceD(endingTempo?: number): Config {
  const config = testConfig();
  config.voice.voices.en = {...config.voice.voices.en, pace: GUIDE3_VOICE.pace, tempo: GUIDE3_VOICE.tempo, ...(endingTempo !== undefined ? {endingTempo} : {})};
  return configSchema.parse(config);
}

describe.skipIf(!hasRubberband)('the case notes of a take played as voice D plays it', () => {
  const board = template();
  const script = buildNarrationScript(board, 'en');
  const take = takeOf(script, path.join(tmp, 'take', 'take.wav'));
  const service: VoiceService = {
    findCachedTake: () => take,
    synthesize: async () => {
      throw new Error('a test must never record a take');
    },
    creditStatus: async () => {
      throw new Error('a test must never ask for the credit balance');
    },
  };
  const narrated = (config: Config, name: string) =>
    narrate({storyboard: board, language: 'en', config, outputFile: path.join(tmp, name, 'voice.wav'), cacheDir: path.join(tmp, 'never-recorded'), tempoCacheDir: path.join(tmp, 'tempo-cache'), cachedOnly: true, service});

  it("are written at the words of the take as played: the teaching at 1.05, the next case at the ending's tempo of 1, never at a tag", async () => {
    expect(script.text).toContain('[pause] But where did those seconds go? [long pause]');
    const played = await narrated(voiceD(GUIDE3_VOICE.endingTempo), 'voice-d');
    const oneTempo = await narrated(voiceD(), 'one-tempo');
    expect(played.stats).toMatchObject({voiceTempo: 1.05, endingTempo: 1, tempo: 1});
    expect(played.warnings).toEqual([]);
    expect(oneTempo.stats).not.toHaveProperty('endingTempo');
    const [notes, notesOne] = [played, oneTempo].map((result) => notesOf(resolveStoryboard(board, result.timing, {brand: BRAND}))) as [CaseNote[], CaseNote[]];
    expect(notes.map((note) => note.words.map((word) => word.text).join(' '))).toEqual([board.hook, board.hook, 'Where did the time go?']);
    // Every word said is timed where the take has its spoken characters, past the tags before it, and written there.
    const [hook, asked, next] = notes as [CaseNote, CaseNote, CaseNote];
    expect(framesOf(hook).slice(0, 3)).toEqual(['only', 'writes', 'words'].map((word) => saidAt(board, played.timing, 'hook', word)));
    expect(framesOf(asked).slice(0, 3)).toEqual(['only', 'writes', 'words'].map((word) => saidAt(board, played.timing, 'why', word)));
    expect([0, 1, 4].map((k) => next.words[k]!.frame)).toEqual(['where', 'did', 'go'].map((word) => saidAt(board, played.timing, 'next', word)));
    // The teaching is played at 1.05 either way, so up to the ending the notes are what they are at one tempo.
    expect(notes.slice(0, 2)).toEqual(notesOne.slice(0, 2));
    // The ending is played as recorded: its words keep the times between them the take has, where at one tempo they are
    // a twentieth closer, and the next case is written along them, later than at one tempo.
    const scene = script.scenes[endingFrom(board)!]!;
    const sent = Array.from(script.text).slice(scene.start, scene.end);
    const recorded = (word: string): number => take.alignment.starts[scene.start + Array.from(sent.join('').slice(0, sent.join('').indexOf(word))).length]!;
    const gap = recorded('go?') - recorded('where');
    const between = (note: CaseNote): number => note.words[4]!.frame - note.words[0]!.frame;
    expect(Math.abs(between(next) - gap * FPS)).toBeLessThanOrEqual(1);
    expect(Math.abs(between(notesOne[2]!) - (gap / 1.05) * FPS)).toBeLessThanOrEqual(1);
    for (const k of [0, 1, 4]) expect(next.words[k]!.frame, next.words[k]!.text).toBeGreaterThan(notesOne[2]!.words[k]!.frame);
  }, 240_000);
});

describe("validate and the layout checks of a 3-minute Short, at the pace the voice is heard at and its ending's", () => {
  it("run the rules of the voice and of the case notes in one check, each estimate at the pace the voice is heard at, its ending at the ending's", () => {
    const board = template();
    // A rule of each: a fourth tag in the next scene, five notes in the recap, and the stage the cast leaves, on which a
    // prescription of four lines steps the picture back too far.
    const next = board.scenes.find((scene) => scene.role === 'next')!;
    next.narration.en = next.narration.en.replace('{back}came back', '[calm] {back}came back');
    const recap = board.scenes.find((scene) => scene.role === 'recap')!;
    if (recap.visual.type !== 'diagram') throw new Error('the recap of the model is a diagram');
    const more = [
      ['wrote', 'It writes one request'],
      ['carried', 'Your app carries it'],
      ['found', 'The server finds it'],
      ['once', 'Built once for all'],
    ] as const;
    recap.visual.steps = [...(recap.visual.steps ?? []), ...more.map(([at, text]) => ({at, do: 'note' as const, text}))];
    const estimates = vi.mocked(estimateTiming);
    const inspect = (endingTempo: number | undefined) => {
      estimates.mockClear();
      const inspection = inspectStoryboard(board, ['en'], {
        format: 'short3',
        stage: CAST_STAGE,
        pace: () => VOICE_D.pace,
        voiceTempo: () => GUIDE3_VOICE.tempo,
        ...(endingTempo !== undefined ? {endingTempo: () => endingTempo} : {}),
        voiced: () => true,
        series: GUIDE3_CHANNEL,
        previousNext: () => undefined,
        comesNext: () => undefined,
        day: () => undefined,
      });
      return {inspection, paces: estimates.mock.calls.filter(([storyboard]) => storyboard.topicId === board.topicId).map(([, , pacing]): Pacing | undefined => pacing)};
    };
    const {inspection, paces} = inspect(GUIDE3_VOICE.endingTempo);
    const said = inspection.issues.map((issue) => `${issue.level} ${issue.path}: ${issue.message}`);
    const nextAt = board.scenes.indexOf(next);
    const recapAt = board.scenes.indexOf(recap);
    // validate: the voice's rule of tags, and the case note's rule of the prescription...
    expect(said).toContainEqual(expect.stringMatching(new RegExp(`^warning scenes\\[${nextAt}\\]\\.narration\\.en: the scene has 4 delivery tags`)));
    expect(said).toContainEqual(expect.stringMatching(new RegExp(`^warning scenes\\[${recapAt}\\]\\.visual\\.steps: the recap writes 5 notes`)));
    // ...and the layout checks of the case note, on the stage it is drawn on, where the picture is dimmed under the
    // prescription instead of stepped back for it: nothing to say of how far it steps back.
    expect(said.filter((message) => /the picture steps back to/.test(message))).toEqual([]);
    // Each estimate made for them, validate's and the layout checks' alike, is at the pace the voice is heard at: 0.987
    // while it teaches, and 0.94 in its ending, played as recorded.
    expect(paces.length).toBeGreaterThanOrEqual(2);
    for (const pacing of paces) expect(pacing).toEqual(VOICE_D);
    // A voice played at one tempo throughout is heard at one pace throughout.
    const once = inspect(undefined).paces;
    expect(once.length).toBeGreaterThanOrEqual(2);
    for (const pacing of once) expect(pacing).toBe(VOICE_D.pace);
  }, 120_000);
});

describe("the guide's model, with its tags and its case notes", () => {
  it('validates as the guide says, and lays out with nothing to say at the pace voice D is heard at, its next case cued on the question\'s first word', () => {
    const board = template();
    // As the guide says of it: no error and no warning for the channel's voice as it is heard (voice D, its budget held
    // by how its takes played, 21 December 2026), and a layout with nothing to say. Checked on its own, of no day: it
    // was handed over before the day line (tests/core/dayLine.test.ts).
    {
      const pace = GUIDE3_PACE;
      const result = inspectStoryboard(board, ['en'], {format: 'short3', stage: STAGE, pace: () => pace, voiceTempo: () => GUIDE3_VOICE.tempo, endingTempo: () => GUIDE3_VOICE.endingTempo, voiced: () => false, series: GUIDE3_CHANNEL, previousNext: () => undefined, comesNext: () => undefined, day: () => undefined});
      expect(result.issues, `pace ${pace}`).toEqual([]);
    }
    // Its notes laid out at the pace voice D is heard at, as the channel draws it.
    for (const tempo of [undefined, channelTempo(board)]) {
      const at = tempo ? "the channel's tempo" : 'the steady tempo';
      expect(lintStoryboard(board, {stage: STAGE, pace: () => VOICE_D, ...(tempo ? {tempo} : {})}), at).toEqual([]);
      expect(lintStoryboard(board, {stage: STAGE_WITH_CAPTIONS, pace: () => VOICE_D, ...(tempo ? {tempo} : {})}).filter((issue) => issue.level === 'error'), at).toEqual([]);
    }
    // The next case is cued on the question's first word (section 8.8), so that every word of it the voice says is
    // written as it is said.
    const nextScene = board.scenes[endingFrom(board)!]!;
    const parsed = parseNarration(nextScene.narration.en);
    const note = nextScene.visual.type === 'diagram' ? (nextScene.visual.steps ?? []).find((step) => step.do === 'note') : undefined;
    expect(note).toMatchObject({at: 'but', text: 'Where did the time go?'});
    expect(parsed.text.slice(parsed.cues['but'])).toBe('But where did those seconds go?');
  }, 120_000);
});

describe('the case notes of a lesson', () => {
  it("are written as its chapter says its words: the last chapter's next case at the pace of the ending", () => {
    const board = template();
    /** A lesson of one chapter, the model whole, its take estimated at `pacing`: the chapter's timing and its Short as drawn. */
    const chapterAt = (pacing: Pacing) => {
      const source = {storyboard: board, ...estimateTake(board, 'en', pacing)};
      const plan = planLesson([source]);
      return {timing: plan.chapters[0]!.timing, video: lessonProps(plan, [source], {lessonId: 'one', title: 'One chapter', brand: BRAND}).chapters[0]!.video};
    };
    const [heard, atTempo] = [chapterAt(VOICE_D), chapterAt(VOICE_D.pace)];
    // Its notes are its Short's, timed as the chapter says its words.
    expect(notesOf(heard.video)).toEqual(caseNotesOf(board, heard.timing, heard.video.scenes));
    const next = notesOf(heard.video).find((note) => note.kind === 'next')!;
    expect([0, 1, 4].map((k) => next.words[k]!.frame)).toEqual(['where', 'did', 'go'].map((word) => saidAt(board, heard.timing, 'next', word)));
    // Its ending heard as recorded, the next case is written later than at the voice's tempo throughout; nothing before it moves.
    const nextAtTempo = notesOf(atTempo.video).find((note) => note.kind === 'next')!;
    next.words.forEach((word, k) => expect(word.frame, word.text).toBeGreaterThan(nextAtTempo.words[k]!.frame));
    expect(notesOf(heard.video).slice(0, 2)).toEqual(notesOf(atTempo.video).slice(0, 2));
  });
});

describe('the next case cued on the word it starts with', () => {
  it('writes that word as it is said, though the take says it a little before the frame its cue is drawn on', () => {
    // Video 1 cues its next case on "Where", the question's first word. A take as played says a word at any time, and the
    // cue is drawn on the frame nearest to it: here "Where" is said a millisecond before that frame.
    const board = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
    const timing = estimateTiming(board, 'en', VOICE_D);
    const next = endingFrom(board)!;
    const scene = timing.scenes[next]!;
    const where = scene.words.find((word) => comparable(word.text) === comparable('Where'))!;
    expect(scene.cueTimes['go']).toBe(where.start);
    const shift = (Math.ceil(where.start * FPS) + 1) / FPS - 0.001 - where.start;
    const moved = (seconds: number): number => seconds + shift;
    const played: VoiceTiming = {
      ...timing,
      scenes: timing.scenes.map((each, index) =>
        index !== next ? each : {...each, start: moved(each.start), end: moved(each.end), cueTimes: Object.fromEntries(Object.entries(each.cueTimes).map(([id, at]) => [id, moved(at)])), words: each.words.map((word) => ({...word, start: moved(word.start), end: moved(word.end)}))},
      ),
    };
    const said = moved(where.start);
    expect(framesFromSeconds(said) / FPS).toBeGreaterThan(said);
    const note = notesOf(resolveStoryboard(board, played, {brand: BRAND})).find((each) => each.kind === 'next')!;
    expect(note.words.map((word) => word.text)).toEqual(['Where', 'did', 'those', 'seconds', 'go?']);
    expect([0, 1, 4].map((k) => note.words[k]!.frame)).toEqual(['where', 'did', 'go'].map((word) => saidAt(board, played, 'next', word)));
  });
});

describe('the next case in a language that says none of its words', () => {
  it("is written by the next scene's cues from its note's cue on, as the hook and the question asked back are, not spread evenly", () => {
    const board = template();
    const english = estimateTiming(board, 'en', VOICE_D);
    const next = endingFrom(board)!;
    // A Telugu narration: none of the written words said, and its {go} cue said earlier in the scene than the English
    // narration says it, as another language's word order may have it.
    const scene = english.scenes[next]!;
    const [but, end] = [scene.cueTimes['but']!, scene.words.at(-1)!.end];
    const go = but + 0.3 * (end - but);
    const telugu: VoiceTiming = {
      ...english,
      language: 'te',
      scenes: english.scenes.map((each, index) => ({...each, words: each.words.map((word, k) => ({...word, text: `w${k}`})), ...(index === next ? {cueTimes: {...each.cueTimes, go}} : {})})),
    };
    const props = resolveStoryboard(board, telugu, {brand: BRAND});
    const note = notesOf(props).find((each) => each.kind === 'next')!;
    expect(note.words.map((word) => word.text)).toEqual(['Where', 'did', 'the', 'time', 'go?']);
    // The stretch starts at the note's cue, {but}, and ends with the scene's last word.
    const resolved = props.scenes[next]!;
    const cue = resolved.visual.type === 'diagram' ? resolved.visual.steps.find((step) => step.do === 'note')! : undefined;
    const from = (resolved.from + cue!.frame - 0.5) / FPS;
    // In the English narration from {but} on, "Where" and "did" are said between {but} and {go}, and "go?" between {go}
    // and the end: each is written as far between those two cues in time as it is in characters between them.
    const parsed = parseNarration(board.scenes[next]!.narration.en);
    const words = splitWords(parsed.text);
    const place = (word: string): number => words.find((each) => each.start >= parsed.cues['but']! && comparable(each.text) === word)!.start;
    const [atBut, atGo, atEnd] = [parsed.cues['but']!, parsed.cues['go']!, words.at(-1)!.end];
    const between = (p: number, a: {place: number; time: number}, b: {place: number; time: number}): number => framesFromSeconds(a.time + ((b.time - a.time) * (p - a.place)) / (b.place - a.place));
    const expected = [
      between(place('where'), {place: atBut, time: from}, {place: atGo, time: go}),
      between(place('did'), {place: atBut, time: from}, {place: atGo, time: go}),
      between(place('go'), {place: atGo, time: go}, {place: atEnd, time: end}),
    ];
    expect([0, 1, 4].map((k) => note.words[k]!.frame)).toEqual(expected);
    expect(note.words[4]!.frame).toBeGreaterThanOrEqual(framesFromSeconds(go));
    // Spread evenly from the cue, as it was, the words would not follow the cues.
    const even = writeAlong('Where did the time go?', telugu.scenes[next]!.words, {from, to: end}).map((word) => framesFromSeconds(word.at));
    expect(framesOf(note)).not.toEqual(even);
  });
});
