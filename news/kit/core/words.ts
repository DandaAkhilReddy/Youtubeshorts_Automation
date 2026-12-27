/** words.json of a language: from the text when there is no recorded voice, or a stretch of another film's words. */
import {estimateTake} from '../../../src/core/timing';
import {parseNarration, splitWords} from '../../../src/core/narration';
import type {FilmData, FilmScene, Lang, Word, WordsFile} from './types';

const frame = (s: number) => Math.round(s * 30);

/** Times from the project's own speaking rates (src/core/timing.ts). `pace` 1 = the language's rate. */
export function estimateWords(film: FilmData, lang: Lang, pace = 1): WordsFile {
  const board = {
    schemaVersion: 2,
    format: 'short3',
    topicId: film.film,
    scenes: film.scenes.map((s) => ({id: s.id, narration: s.narration})),
  };
  const {timing} = estimateTake(board as unknown as Parameters<typeof estimateTake>[0], lang, pace);
  const words: Word[] = [];
  const scenes = timing.scenes.map((s, k) => {
    const firstWord = words.length;
    s.words.forEach((w, i) =>
      words.push({
        i: words.length,
        scene: film.scenes[k]!.id,
        w: i,
        text: w.text,
        start: w.start,
        end: w.end,
        frame: frame(w.start),
      }),
    );
    return {id: film.scenes[k]!.id, firstWord, lastWord: words.length - 1};
  });
  const seconds = timing.scenes[timing.scenes.length - 1]!.end + 1.5;
  return {
    what: `Estimated from the text (${lang}): no recorded voice yet`,
    estimated: true,
    fps: 30,
    frames: frame(seconds),
    seconds: frame(seconds) / 30,
    voice: null,
    scenes,
    words,
  };
}

export type Take = {frames: number; timing: {scenes: {words: {text: string; start: number; end: number}[]}[]}};
/** Every word of a recorded take, in order, for audio/align.py. */
export const takeList = (take: Take) =>
  take.timing.scenes.flatMap((s, scene) => s.words.map(({text, start, end}) => ({text, start, end, scene})));
/** A recorded take: the project's timing of it, with the word starts audio/align.py found in the sound. `ids`: its scenes. */
export function takeWords(
  take: Take,
  ids: string[],
  heard: {words: {start: number; end: number; recorded: number; how: string}[]; report?: unknown},
): WordsFile {
  const from = take.timing.scenes;
  if (from.length !== ids.length)
    throw new Error(`the take has ${from.length} scenes, its text ${ids.length}: is it the take of this text?`);
  const words: Word[] = [];
  const scenes = from.map((s, k) => {
    const firstWord = words.length;
    s.words.forEach((w, i) => {
      const h = heard.words[words.length]!;
      words.push({
        i: words.length,
        scene: ids[k]!,
        w: i,
        text: w.text,
        start: h.start,
        end: h.end,
        frame: frame(h.start),
        recorded: h.recorded,
        how: h.how,
      });
    });
    return {id: ids[k]!, firstWord, lastWord: words.length - 1};
  });
  return {
    what: 'Times of the recorded take; every word start is measured in the sound',
    fps: 30,
    frames: take.frames,
    seconds: take.frames / 30,
    voice: 'voice.wav',
    scenes,
    words,
    heard: heard.report,
  };
}
/** film.json to begin with: the narrations of a story in the project's own format, no shots yet. */
export function filmOf(script: {
  topicId: string;
  title?: string | Record<string, string>;
  scenes: {id: string; narration: Partial<Record<Lang, string>>}[];
}): FilmData {
  const title = typeof script.title === 'object' ? script.title.en : script.title;
  return {
    film: script.topicId,
    ...(title ? {title} : {}),
    gold: '',
    captions: {},
    scenes: script.scenes.map((s) => ({
      id: s.id,
      narration: {...(s.narration.en ? {en: s.narration.en} : {}), ...(s.narration.te ? {te: s.narration.te} : {})},
      shots: [],
    })),
  };
}

/** Only the scenes of this film out of a longer film's words, moved together. `cuts` says where each came from, for the voice. */
export function pickWords(
  film: FilmData,
  from: WordsFile,
): WordsFile & {cuts: {scene: string; from: number; to: number}[]} {
  const words: Word[] = [];
  const cuts: {scene: string; from: number; to: number}[] = [];
  let at = 0;
  const scenes = film.scenes.map((s) => {
    const k = from.scenes.findIndex((x) => x.id === s.id);
    if (k < 0) throw new Error(`words.json has no scene "${s.id}"`);
    const [a, b] = [from.scenes[k]!, from.scenes[k + 1]];
    const f0 = k === 0 ? 0 : from.words[a.firstWord]!.frame - 2;
    const f1 = b ? from.words[b.firstWord]!.frame - 2 : from.frames;
    const move = (at - f0) / 30;
    const firstWord = words.length;
    for (const w of from.words.slice(a.firstWord, a.lastWord + 1))
      words.push({
        i: words.length,
        scene: s.id,
        w: w.w,
        text: w.text,
        start: w.start + move,
        end: w.end + move,
        frame: w.frame + at - f0,
      });
    cuts.push({scene: s.id, from: f0, to: f1});
    at += f1 - f0;
    return {id: s.id, firstWord, lastWord: words.length - 1};
  });
  return {
    what: 'Scenes of a longer film, moved together (cuts: where they were)',
    fps: 30,
    frames: at,
    seconds: at / 30,
    voice: from.voice,
    scenes,
    words,
    cuts,
  };
}

const plain = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
/** Cue -> frame, by the words the marker stands before. The voice's words have to be the narration's. */
export function cueFrames(
  scene: FilmScene,
  lang: Lang,
  file: WordsFile,
): {words: Word[]; cues: Record<string, number>; problems: string[]} {
  const entry = file.scenes.find((s) => s.id === scene.id);
  if (!entry)
    return {
      words: [],
      cues: {},
      problems: [
        `scene ${scene.id} (${lang}): words.json does not have it. Make the words again: kit.mjs words <film> ${lang}`,
      ],
    };
  const words = file.words.slice(entry.firstWord, entry.lastWord + 1);
  const parsed = parseNarration(scene.narration[lang] ?? '');
  const said = splitWords(parsed.text);
  const bad = said.findIndex((w, i) => plain(w.text) !== plain(words[i]?.text ?? ''));
  if (bad >= 0 || said.length !== words.length) {
    const i = bad < 0 ? Math.min(said.length, words.length) : bad;
    return {
      words,
      cues: {},
      problems: [
        `scene ${scene.id} (${lang}): the text says "${said[i]?.text ?? 'nothing more'}" where the voice says "${words[i]?.text ?? 'nothing more'}" (word ${i + 1}). ${file.estimated ? `Make the words again: kit.mjs words <film> ${lang}` : 'The recorded voice fixes the text: only markers may move'}`,
      ],
    };
  }
  const cues: Record<string, number> = {};
  for (const [id, offset] of Object.entries(parsed.cues)) {
    const w = said.findIndex((x) => offset < x.end);
    cues[id] = w < 0 ? Math.round(words[words.length - 1]!.end * 30) : words[w]!.frame;
  }
  return {words, cues, problems: []};
}
