/** film.json `music` -> plan.json `music`: the parts of the bed with their beats on the cuts. audio/music.py plays them. */
import {cueFrames} from './words';
import type {FilmData, Lang, WordsFile} from './types';

export type Mood = 'news' | 'thin' | 'soft';
/** "what.@start" (the first cut of a scene), "try.@end", "what.name" (a cue of a scene), or a cue alone when only one scene has it. */
type Cue = string | Partial<Record<Lang, string>>;
export type MusicPart = {
  from: Cue;
  to: Cue;
  mood: Mood;
  /** "cut" (usual): it is there on the cut. "soft": it grows over two bars. */ enter?: 'cut' | 'soft';
  /** "stop": dead, on a beat (usual; where the next part begins at the same cue only when it is written). "ring": the last chord dies away. */ leave?:
    | 'stop'
    | 'ring';
};
export type Music = {
  /** Beats a minute, 100. */ bpm?: number;
  /** dB beside the voice while it speaks, -18. */ level?: number;
  parts: MusicPart[];
};
/** `from` is a frame (a part that goes on from the one before it may begin between two); it ends `beats` later, never after its cue. */
export type PlannedMusic = {
  bpm: number;
  level: number;
  parts: {
    from: number;
    to: number;
    beats: number;
    mood: Mood;
    enter: 'cut' | 'soft';
    leave: 'stop' | 'ring' | 'on';
    goesOn?: true;
    /** dB more than its mood has: under a chapter's card nobody speaks. */ gain?: number;
  }[];
};

const MOODS = ['news', 'thin', 'soft'];
const LEAST = 4;
const round = (x: number) => Math.round(x * 1000) / 1000;
const keys = (where: string, o: object, known: string[]) =>
  Object.keys(o)
    .filter((k) => !known.includes(k))
    .map((k) => `${where}: unknown field "${k}" (known: ${known.join(', ')})`);

/** What can be said without a language's times. */
export function musicProblems(music: unknown): string[] {
  if (!music || typeof music !== 'object' || Array.isArray(music))
    return ['music: it is {"bpm": 100, "level": -18, "parts": [{"from": cue, "to": cue, "mood": "news"}]}'];
  const m = music as Music;
  const out = keys('music', m, ['bpm', 'level', 'parts']);
  if (m.bpm !== undefined && !(typeof m.bpm === 'number' && m.bpm >= 70 && m.bpm <= 130))
    out.push('music: "bpm" is 70 to 130 (100 usual: a beat is 18 frames)');
  if (m.level !== undefined && !(typeof m.level === 'number' && m.level >= -30 && m.level <= -16))
    out.push('music: "level" is -30 to -16: how many dB the bed is under the voice while it speaks');
  if (!Array.isArray(m.parts) || !m.parts.length) return [...out, 'music: "parts" is a list of {"from", "to", "mood"}'];
  m.parts.forEach((p, i) => {
    const P = `music, part ${i + 1}`;
    if (!p || typeof p !== 'object') return void out.push(`${P}: it is {"from", "to", "mood"}`);
    out.push(...keys(P, p, ['from', 'to', 'mood', 'enter', 'leave']));
    if (!MOODS.includes(p.mood)) out.push(`${P}: "mood" is ${MOODS.join(', ')}, not ${JSON.stringify(p.mood)}`);
    if (p.enter !== undefined && !['cut', 'soft'].includes(p.enter)) out.push(`${P}: "enter" is cut or soft`);
    if (p.leave !== undefined && !['stop', 'ring'].includes(p.leave)) out.push(`${P}: "leave" is stop or ring`);
  });
  return out;
}

/** `bounds`: first and last frame of every scene; `lead`: a cut comes this many frames before its word. */
export function planMusic(
  music: Music,
  film: FilmData,
  lang: Lang,
  file: WordsFile,
  bounds: Map<string, [number, number]>,
  lead: number,
): {music: PlannedMusic; problems: string[]; notes: string[]} {
  const [problems, notes]: [string[], string[]] = [[], []];
  const bpm = music.bpm ?? 100;
  const beat = 1800 / bpm;
  const cues = new Map(film.scenes.map((s) => [s.id, cueFrames(s, lang, file).cues]));
  const none = (problem: string) => (problems.push(problem), null);
  const at = (where: string, given: Cue): number | null => {
    const cue = typeof given === 'object' && given ? given[lang] : given;
    if (typeof cue !== 'string') return none(`${where}: needs a cue: "scene.cue", "scene.@start" or "scene.@end"`);
    if (cue === '@start') return 0;
    if (cue === '@end') return file.frames;
    const own = film.scenes.find((s) => cue.startsWith(`${s.id}.`));
    if (own) {
      const id = cue.slice(own.id.length + 1);
      if (id === '@start') return bounds.get(own.id)![0];
      if (id === '@end') return bounds.get(own.id)![1];
      const f = cues.get(own.id)![id];
      if (f !== undefined) return Math.max(0, f - lead);
      return none(
        `${where}: {${id}} is not in the ${lang} narration of scene ${own.id} (there: ${Object.keys(cues.get(own.id)!).join(', ')})`,
      );
    }
    const all = film.scenes.filter((s) => cues.get(s.id)![cue] !== undefined);
    if (all.length === 1) return Math.max(0, cues.get(all[0]!.id)![cue]! - lead);
    problems.push(
      all.length
        ? `${where}: {${cue}} is in the scenes ${all.map((s) => s.id).join(', ')}; write "${all[0]!.id}.${cue}"`
        : `${where}: no scene and no cue "${cue}" (scenes: ${film.scenes.map((s) => s.id).join(', ')})`,
    );
    return null;
  };
  const parts: PlannedMusic['parts'] = [];
  const wants: number[] = [];
  music.parts.forEach((p, i) => {
    const P = `${lang}, music, part ${i + 1}`;
    const [a, b] = [at(`${P}, from`, p.from), at(`${P}, to`, p.to)];
    if (a === null || b === null) return;
    const prev = parts[parts.length - 1];
    const goesOn = !!prev && wants[wants.length - 1] === a && !music.parts[i - 1]!.leave;
    if (prev && !goesOn && a < wants[wants.length - 1]!)
      return void problems.push(`${P} begins (f${a}) before the part before it is over (f${wants[wants.length - 1]})`);
    let from = a;
    if (goesOn) {
      // the same cue, and nothing said about its end: no stop, the mood changes on the beat nearest to it
      prev.beats = Math.max(LEAST, Math.round((a - prev.from) / beat));
      prev.to = from = round(prev.from + prev.beats * beat);
      prev.leave = 'on';
    }
    const beats = Math.floor((b - from) / beat + 1e-6);
    if (beats < LEAST)
      return void problems.push(`${P}: f${round(from)} to f${b} is ${Math.max(0, beats)} beats; ${LEAST} at least`);
    parts.push({
      from,
      to: round(from + beats * beat),
      beats,
      mood: p.mood,
      enter: goesOn ? 'cut' : (p.enter ?? 'cut'),
      leave: p.leave ?? 'stop',
      ...(goesOn ? {goesOn: true as const} : {}),
    });
    wants.push(b);
    const spoken = file.words.find(
      (w) => w.start * 30 < from + beats * beat - 1 && w.end * 30 > from + beats * beat + 3,
    );
    if (spoken && (p.leave ?? 'stop') === 'stop')
      notes.push(
        `${P} stops at f${Math.round(from + beats * beat)}, in the middle of "${spoken.text}"; a stop is heard best in a pause`,
      );
  });
  // a stop that became a change of mood has no pause of its own
  return {
    music: {bpm, level: music.level ?? -18, parts},
    problems,
    notes: notes.filter((n) => !parts.some((p, i) => p.leave === 'on' && n.includes(`part ${i + 1} stops`))),
  };
}
