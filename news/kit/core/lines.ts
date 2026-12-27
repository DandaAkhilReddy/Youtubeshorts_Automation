/** Finished sentences: a voice and its clip that are used again in many films, laid into a film's narration at their place. */
import type {FilmData, Lang, WordsFile, Word} from './types';

export type Line = {
  name: string;
  frames: number;
  words: {text: string; start: number; end: number}[];
  /** Older sentences it may stand in for, when a recording still says them. */ replaces?: string[];
};
/** A stretch of the voice in frames, or a finished sentence. audio/voice.py puts them together. */
export type Cut = {from: number; to: number} | {line: string; frames: number};
export type LaidLine = {
  name: string;
  moment: string;
  /** Film frame of its first sample and picture. */ at: number;
  frames: number;
};

const plain = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
/** "en/tap-subscribe" of a moment's `line` in this language, or null. */
export const lineName = (line: string | Partial<Record<Lang, string>> | undefined, lang: Lang): string | null => {
  const name = typeof line === 'string' ? line : line?.[lang];
  return name ? (name.includes('/') ? name : `${lang}/${name}`) : null;
};
export const linesOf = (film: FilmData, lang: Lang): {scene: string; moment: string; name: string}[] =>
  film.scenes.flatMap((s) =>
    (s.moments ?? []).flatMap((m) => {
      const name = lineName(m.line, lang);
      return name ? [{scene: s.id, moment: m.id, name}] : [];
    }),
  );

/**
 * The words of every finished sentence are looked for in their scene; there the narration's own reading is taken out, from
 * two frames before its first word to two before the next one, and the sentence comes in whole. Everything after it moves
 * by whole frames; `moved` says from which frame of the raw voice on, and by how many.
 */
export function layLines(
  file: WordsFile,
  wanted: {scene: string; moment: string; name: string}[],
  lines: Record<string, Line>,
): {file: WordsFile; cuts: Cut[]; problems: string[]} {
  const problems: string[] = [];
  const found = wanted
    .flatMap((w) => {
      const line = lines[w.name];
      const scene = file.scenes.find((s) => s.id === w.scene);
      if (!line || !scene) return [];
      const own = line.words.map((x) => plain(x.text)).filter(Boolean);
      const words = file.words.slice(scene.firstWord, scene.lastWord + 1);
      const at = (said: string[]) =>
        said.length ? words.findIndex((_, i) => said.every((s, j) => plain(words[i + j]?.text ?? '') === s)) : -1;
      // the sentence itself, or an older one of the recording it stands in for
      const said =
        [own, ...(line.replaces ?? []).map((x) => x.split(/\s+/).map(plain).filter(Boolean))].find((x) => at(x) >= 0) ??
        own;
      const k = at(said);
      if (k < 0) {
        problems.push(
          `moment ${w.moment}: scene ${w.scene} does not say "${line.words.map((x) => x.text).join(' ')}", so ${w.name} cannot be laid in. Write the sentence word for word, or leave "line" away`,
        );
        return [];
      }
      return [{...w, line, stands: said !== own, first: scene.firstWord + k, after: scene.firstWord + k + said.length}];
    })
    .sort((a, b) => a.first - b.first);

  const words: Word[] = [];
  const cuts: Cut[] = [];
  const moved: {at: number; by: number}[] = [];
  const laid: LaidLine[] = [];
  let [by, raw, next] = [0, 0, 0]; // frames moved so far, raw frame reached, next word
  const copy = (to: number) => {
    for (; next < to; next++) {
      const w = file.words[next]!;
      words.push({...w, start: w.start + by / 30, end: w.end + by / 30, frame: w.frame + by});
    }
  };
  for (const f of found) {
    copy(f.first);
    const from = Math.max(raw, file.words[f.first]!.frame - 2);
    const to = file.words[f.after] ? file.words[f.after]!.frame - 2 : file.frames;
    if (from > raw) cuts.push({from: raw, to: from});
    cuts.push({line: f.name, frames: f.line.frames});
    const at = from + by;
    laid.push({name: f.name, moment: f.moment, at, frames: f.line.frames});
    f.line.words
      .filter((w) => plain(w.text))
      .forEach((l, i) => {
        const w = {...file.words[Math.min(f.first + i, f.after - 1)]!, ...(f.stands ? {text: l.text} : {})};
        words.push({
          ...w,
          start: at / 30 + l.start,
          end: at / 30 + l.end,
          frame: at + Math.round(l.start * 30),
          how: 'finished sentence',
        });
      });
    const move = f.line.frames - (to - from);
    by += move;
    if (file.words[f.after]) moved.push({at: to, by: move});
    [raw, next] = [to, f.after];
  }
  copy(file.words.length);
  if (raw < file.frames) cuts.push({from: raw, to: file.frames});
  const frames = file.frames + by;
  // a sentence that stands in for an older one may have more or fewer words: the scenes count on
  const more = (n: number) =>
    found.reduce(
      (sum, f) => sum + (f.after <= n ? f.line.words.filter((w) => plain(w.text)).length - (f.after - f.first) : 0),
      0,
    );
  const scenes = file.scenes.map((s) => ({
    ...s,
    firstWord: s.firstWord + more(s.firstWord),
    lastWord: s.lastWord + more(s.lastWord + 1),
  }));
  const count = (list: Word[], of: typeof scenes) =>
    found.some((f) => f.stands)
      ? list.map((w, i) => ({...w, i, w: i - (of.find((s) => i >= s.firstWord && i <= s.lastWord)?.firstWord ?? 0)}))
      : list;
  return {
    file: {
      ...file,
      scenes,
      frames,
      seconds: frames / 30,
      words: count(words, scenes),
      ...(laid.length ? {lines: laid} : {}),
      ...(moved.length && !file.estimated ? {moved} : {}),
    },
    cuts,
    problems,
  };
}
