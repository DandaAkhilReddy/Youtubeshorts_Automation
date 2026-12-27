/**
 * A take recorded with delivery tags, read back. tests/fixtures/tts holds the text sent to the voice for the owner's
 * test take of 15 December 2026 (text_c.txt: video 1's hook, two teaching scenes and its ending, with [curious],
 * [pause], [thoughtful], [long pause] and [warmly] in it) and the character alignment ElevenLabs returned for it
 * (align_c.json), which covers every character of that text, the tags' included. The channel's name in its last line is
 * the one it has now: its letters share the time the name said in the take took, so those few times are not measured and
 * all the others are. No audio: the alignment is the data.
 * Whisper, run on the take, heard no tag spoken.
 *
 * A storyboard whose narration is that text, with cue markers on some of its words, is sent as exactly that text; and
 * every spoken word, cue and scene is timed where the alignment has its spoken characters, never where it has a tag's.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {FORMATS} from '../../src/core/format';
import {DELIVERY_TAGS, parseNarration} from '../../src/core/narration';
import type {Alignment} from '../../src/tts/cache';
import {takeSpeech} from '../../src/tts/pace';
import {SCENE_SEPARATOR, buildNarrationScript, timingFromAlignment} from '../../src/tts/take';

/** The text the take was recorded from, as it was sent: the file has a line break after it that was not. */
const SENT = fs.readFileSync('tests/fixtures/tts/text_c.txt', 'utf8').replace(/\n$/u, '');
const RAW = JSON.parse(fs.readFileSync('tests/fixtures/tts/align_c.json', 'utf8')) as {characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[]};
const ALIGNMENT: Alignment = {characters: RAW.characters, starts: RAW.character_start_times_seconds, ends: RAW.character_end_times_seconds};

/** The five scenes of the take, as a storyboard writes them: its tags where they were sent, and cue markers on some words. */
const NARRATIONS = [
  "[curious] {can}Can an AI that only writes words find a real order in a real {db}database? [pause] {want}Want to know how? {here}Here's how.",
  '{say}Say you run an online shop. A customer asks: {where}where is order number forty two?',
  '{you}You ask your AI chat app. Its model, the AI that answers you, only writes words. Your orders sit in a database, out of its {reach}reach.',
  '[thoughtful] {order}Order forty two came back in two seconds. [pause] {where2}Where... did those seconds go? [long pause]',
  "[curious] {ask}Want to know? [pause] {next}Next video: where the seconds go. [warmly] {sub}Subscribe to Akhil Reddy Danda so you don't miss it.",
];
const board = {topicId: 'tagged-take', scenes: NARRATIONS.map((en, index) => ({id: `s${index}`, narration: {en}}))};

/** Where a character of the text sent starts and ends in the take. */
const startOf = (index: number): number => ALIGNMENT.starts[index]!;
const endOf = (index: number): number => ALIGNMENT.ends[index]!;

/**
 * Each spoken word of the text sent, scene by scene, found without the parser: every run of characters without a space
 * that is not a tag in square brackets, with where its first and last characters are in the text sent.
 */
const sentWords = (): Array<Array<{text: string; first: number; last: number}>> => {
  const chars = Array.from(SENT);
  const scenes: Array<Array<{text: string; first: number; last: number}>> = [[]];
  for (let at = 0; at < chars.length; ) {
    if (chars[at] === '\n' && chars[at + 1] === '\n') {
      scenes.push([]);
      at += 2;
    } else if (/\s/u.test(chars[at]!)) at += 1;
    else if (chars[at] === '[') at = chars.indexOf(']', at) + 1;
    else {
      let end = at;
      while (end + 1 < chars.length && !/\s/u.test(chars[end + 1]!)) end += 1;
      scenes.at(-1)!.push({text: chars.slice(at, end + 1).join(''), first: at, last: end});
      at = end + 1;
    }
  }
  return scenes;
};

describe('a take recorded with delivery tags', () => {
  const script = buildNarrationScript(board, 'en');

  it('is the text the take was recorded from, character for character: each scene with its tags, without its cue markers', () => {
    expect(script.text).toBe(SENT);
    expect(Array.from(script.text)).toHaveLength(ALIGNMENT.characters.length);
    expect(ALIGNMENT.characters.join('')).toBe(SENT);
    expect(script.text.split(SCENE_SEPARATOR)).toEqual(NARRATIONS.map((narration) => parseNarration(narration).request));
    // What is spoken has no tag, and keeps its ellipsis and every other mark as written.
    expect(script.scenes[3]!.parsed.text).toBe('Order forty two came back in two seconds. Where... did those seconds go?');
    expect(script.scenes.map((scene) => scene.parsed.text).join(' ')).not.toMatch(/[[\]]/u);
  });

  it('times every spoken word where the alignment has its characters, past the tags before it', () => {
    const {timing, approximate} = timingFromAlignment(script, ALIGNMENT, endOf(ALIGNMENT.characters.length - 1), undefined, FORMATS.short3);
    expect(approximate).toBe(false);
    // Laid out as it was spoken, after the lead-in, from the first spoken character: "Can", not the [curious] before it.
    const first = SENT.indexOf('Can');
    expect(startOf(first)).toBe(0.08);
    const onTimeline = (take: number): number => take - startOf(first) + FORMATS.short3.leadInSeconds;
    const words = sentWords();
    timing.scenes.forEach((scene, index) => {
      const expected = words[index]!;
      expect(scene.words.map((word) => word.text), `scene ${index}`).toEqual(expected.map((word) => word.text));
      // A scene ends with its last spoken letter: the end of a word that closes on a mark is held to it.
      const lastLetter = expected.at(-1)!.first + Array.from(expected.at(-1)!.text).findLastIndex((char) => /[\p{L}\p{N}]/u.test(char));
      scene.words.forEach((word, at) => {
        expect(word.start, `${word.text} starts`).toBeCloseTo(onTimeline(startOf(expected[at]!.first)), 9);
        expect(word.end, `${word.text} ends`).toBeCloseTo(onTimeline(Math.min(endOf(expected[at]!.last), endOf(lastLetter))), 9);
      });
      expect(scene.start, `scene ${index} starts`).toBeCloseTo(onTimeline(startOf(expected[0]!.first)), 9);
      expect(scene.end, `scene ${index} ends`).toBeCloseTo(onTimeline(endOf(lastLetter)), 9);
    });
    // In the take's own seconds: the word after a [pause], the scene after a [thoughtful], the question before a [long pause].
    const said = (sceneIndex: number, text: string): {start: number; end: number} => timing.scenes[sceneIndex]!.words.find((word) => word.text === text)!;
    expect(said(0, 'Want').start).toBeCloseTo(onTimeline(5.44), 9);
    expect(timing.scenes[3]!.start).toBeCloseTo(onTimeline(22.587), 9);
    expect(said(3, 'Where...').start).toBeCloseTo(onTimeline(25.84), 9);
    expect(timing.scenes[3]!.end).toBeCloseTo(onTimeline(27.68), 9);
    expect(timing.scenes[4]!.start).toBeCloseTo(onTimeline(29.008), 9);
    expect(said(4, 'Subscribe').start).toBeCloseTo(onTimeline(32.96), 9);
    // The tags themselves are never timed as speech: [long pause] runs from 27.8 to 28.67 s, between two scenes.
    expect(timing.scenes[3]!.end).toBeLessThan(onTimeline(27.8));
    expect(timing.scenes[4]!.start).toBeGreaterThan(onTimeline(28.672));
  });

  it('fires every cue on the spoken word after its marker, whatever tags are written before it', () => {
    const {timing} = timingFromAlignment(script, ALIGNMENT, endOf(ALIGNMENT.characters.length - 1), undefined, FORMATS.short3);
    const onTimeline = (take: number): number => take - 0.08 + FORMATS.short3.leadInSeconds;
    const cues: Array<[number, string, string]> = [
      [0, 'can', 'Can'],
      [0, 'db', 'database?'],
      [0, 'want', 'Want'],
      [0, 'here', "Here's"],
      [1, 'where', 'where'],
      [2, 'reach', 'reach.'],
      [3, 'order', 'Order'],
      [3, 'where2', 'Where...'],
      [4, 'ask', 'Want'],
      [4, 'next', 'Next'],
      [4, 'sub', 'Subscribe'],
    ];
    const words = sentWords();
    for (const [scene, cue, word] of cues) {
      const sent = words[scene]!.find((each) => each.text === word)!;
      expect(timing.scenes[scene]!.cueTimes[cue], `{${cue}}`).toBeCloseTo(onTimeline(startOf(sent.first)), 9);
    }
    // Written before or after the tag, a marker on the word after a [pause] fires on that word.
    const swapped = buildNarrationScript({...board, scenes: board.scenes.map((scene, index) => (index === 0 ? {...scene, narration: {en: NARRATIONS[0]!.replace('[pause] {want}', '{want}[pause] ')}} : scene))}, 'en');
    expect(swapped.text).toBe(SENT);
    expect(timingFromAlignment(swapped, ALIGNMENT, 35.12, undefined, FORMATS.short3).timing.scenes[0]!.cueTimes.want).toBeCloseTo(onTimeline(5.44), 9);
  });

  it('took about the pauses the estimate gives its tags, and is measured without them', () => {
    // From the mark before a [pause] to the word after it: 0.4 to 0.7 s. From the question before the [long pause] to
    // the next scene's first word, its break included: about 1.25 s. The estimate gives them 0.5 and 1.1.
    const gap = (before: string, after: string): number => startOf(SENT.indexOf(after)) - endOf(SENT.indexOf(before) + before.length - 1);
    for (const [before, after] of [
      ['database?', 'Want to know how'],
      ['seconds.', 'Where...'],
      ['know?', 'Next video'],
    ] as const) {
      expect(gap(before, after), `${before} [pause] ${after}`).toBeGreaterThan(0.3);
      expect(gap(before, after), `${before} [pause] ${after}`).toBeLessThan(0.8);
    }
    expect(gap('go?', 'Want to know?')).toBeCloseTo(1.25, 2);
    expect(DELIVERY_TAGS.pause.pauseSeconds).toBe(0.5);
    expect(DELIVERY_TAGS['long pause'].pauseSeconds).toBe(1.1);
    // What `yts pace` measures of it: its spoken characters alone, from "Can" to the last letter, less what its pause tags are given.
    const speech = takeSpeech(SENT, ALIGNMENT)!;
    expect(speech.characters).toBe(script.scenes.reduce((sum, scene) => sum + Array.from(scene.parsed.text).length, 0));
    expect(speech.scenes).toBe(5);
    expect(speech.seconds).toBeCloseTo(34.88 - 0.08, 9);
    expect(speech.pauseSeconds).toBeCloseTo(3 * 0.5 + 1.1, 9);
  });
});
