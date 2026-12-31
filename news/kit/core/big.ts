/** The layouts "split" and "alone" as data: what film.json may say, and the big line with the frame of every word. */
import {scriptOf} from '../../../src/video/kit/scripts';
import {SERIF_CHARS, SERIF_WIDTHS} from '../ui/serif-widths.gen';
import {wordWidth} from './captions';
import type {BigWord, FilmMoment, Lang, PerLang, Photos, Plan, PlannedBig, PlannedMoment, Word} from './types';
import {presenterShare, SHARE} from './share';
import {BIG} from './zones';

const LARGEST = 132;
const SMALLEST = 76;
const plain = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const own = <T>(v: PerLang<T> | undefined, lang: Lang): T | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<Record<Lang, T>>)[lang] : (v as T | undefined);
const at = new Map(Array.from(SERIF_CHARS, (c, i) => [c, SERIF_WIDTHS[i]!] as const));
const serifWidth = (text: string, size: number) =>
  (Array.from(text).reduce((s, c) => s + (at.get(c) ?? 600), 0) * size) / 1000;
/** A row's width at size 1; Telugu words are in the caption's Telugu face. */
const rowWidth = (row: string) =>
  row
    .split(/\s+/)
    .reduce(
      (s, w, i) => s + (i ? serifWidth(' ', 1) : 0) + (scriptOf(w) ? wordWidth(w, 100) / 100 : serifWidth(w, 1)),
      0,
    );

export function layoutProblems(m: FilmMoment, langs: Lang[], photos: Photos): string[] {
  const M = `moment ${m.id}`;
  const out: string[] = [];
  if (m.style !== undefined && !['split', 'alone'].includes(m.style))
    return [
      `${M}: "style" is "split" (the picture above, the presenter below), "alone" (the presenter fills the screen) or left away (the presenter as a layer), not ${JSON.stringify(m.style)}`,
    ];
  for (const k of ['room', 'big', 'near'] as const)
    if (m[k] !== undefined && (!m.style || (k !== 'room' && m.style !== 'alone')))
      out.push(`${M}: "${k}" belongs to a moment with "style": ${k === 'room' ? '"split" or "alone"' : '"alone"'}`);
  if (m.room !== undefined && !photos.plates[m.room]) out.push(`${M}: no photograph "${m.room}" for the room`);
  if (m.style && m.room === undefined && !Object.values(photos.plates).some((p) => p.behind))
    out.push(`${M}: name the photograph of its "room"`);
  if (m.stay !== undefined && (m.style || m.stay !== true))
    out.push(
      `${M}: "stay": true belongs to a moment without "style" (the layer): the presenter does not slide down again`,
    );
  if (m.near !== undefined && !(typeof m.near === 'number' && m.near >= 1 && m.near <= 1.3))
    out.push(`${M}: "near" is 1 to 1.3 (how much nearer the presenter is)`);
  if (m.style !== 'alone' || out.length) return out;
  if (!m.big || typeof m.big !== 'object')
    return [
      ...out,
      `${M}: an "alone" moment needs its big line: "big": {"en": ["How can it", "do that?"], "yellow": "do"}`,
    ];
  for (const k of Object.keys(m.big))
    if (!['en', 'te', 'yellow', 'then'].includes(k))
      out.push(`${M}, big: unknown field "${k}" (known: en, te, yellow, then)`);
  for (const lang of langs) {
    const rows = m.big[lang];
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      rows.length > 2 ||
      rows.some((r) => typeof r !== 'string' || !r.trim())
    ) {
      out.push(`${M}, big: "${lang}" is a list of one or two rows of text`);
      continue;
    }
    for (const text of [...rows, own(m.big.then, lang) ?? ''])
      for (const ch of text) if (!at.has(ch) && !scriptOf(ch)) out.push(`${M}, big: the font has no "${ch}"`);
    const size = (BIG[2] - BIG[0]) / Math.max(...rows.map(rowWidth));
    if (size < SMALLEST)
      out.push(
        `${M}, big: "${rows.reduce((a, b) => (rowWidth(b) > rowWidth(a) ? b : a))}" is too long for one row (${size.toFixed(0)} px, ${SMALLEST} at least). Cut the rows elsewhere or shorten the line`,
      );
    const yellow = own(m.big.yellow, lang);
    if (
      yellow !== undefined &&
      rows
        .join(' ')
        .split(/\s+/)
        .filter((w) => plain(w) === plain(yellow)).length !== 1
    )
      out.push(`${M}, big: "yellow" is one word that stands once in the ${lang} line, not ${JSON.stringify(yellow)}`);
  }
  return out;
}

/** Every word of the big line at the frame at which the voice says it. */
export function planBig(
  m: FilmMoment,
  lang: Lang,
  words: Word[],
  to: number,
  problems: string[],
  notes: string[],
  /** The daily films: a block goes on after its big line, and the next sentence has its captions. */ goesOn = false,
): PlannedBig | undefined {
  const rows = m.big?.[lang];
  if (!rows) return undefined;
  const M = `${lang}, moment ${m.id}`;
  const yellow = own(m.big!.yellow, lang);
  let k = 0;
  const left: string[] = [];
  const out = rows.map((row) =>
    row
      .trim()
      .split(/\s+/)
      .map((text): BigWord => {
        const next = words.findIndex((w, i) => i >= k && plain(w.text) === plain(text));
        if (next < 0) {
          problems.push(
            `${M}: the big line says "${text}", but the voice says "${words.map((w) => w.text).join(' ')}". It is the spoken words, in their order; what is not said goes into "then"`,
          );
          return {text, frame: to};
        }
        left.push(...words.slice(k, next).map((w) => w.text));
        k = next + 1;
        return {
          text,
          frame: words[next]!.frame,
          ...(yellow !== undefined && plain(yellow) === plain(text) ? {yellow: true} : {}),
        };
      }),
  );
  const over =
    goesOn && !m.big!.then
      ? words.findIndex((w, i) => i >= k - 1 && /[.?!\u2026\u0964]["'\u201d\u2019]?$/u.test(w.text))
      : -1;
  left.push(...words.slice(k, over < 0 ? undefined : over + 1).map((w) => w.text));
  // "So", "But" at the beginning may go; anything else the viewer hears and cannot read
  const lost = left.filter((w) => !['so', 'and', 'but', 'now'].includes(plain(w)));
  if (lost.length)
    notes.push(`${M}: the big line does not have the spoken "${lost.join(' ')}", and an "alone" moment has no caption`);
  const all = out.flat();
  const size = Math.min(LARGEST, Math.floor((BIG[2] - BIG[0]) / Math.max(...rows.map(rowWidth))));
  const then = own(m.big!.then, lang);
  const after = then === undefined ? 0 : Math.round(Math.max(...words.map((w) => w.end)) * 30) + 3;
  if (then !== undefined && to - after < 14)
    notes.push(`${M}: "${then}" comes only ${to - after} frames before the moment ends; 14 at least to read it`);
  return {
    rows: out,
    size,
    hit: (all.find((w) => w.yellow) ?? all[all.length - 1]!).frame,
    ...(then !== undefined ? {then: {text: then, frame: Math.min(after, to - 1)}} : {}),
  };
}

/** Shots and moments fit together: the shot type "presenter" is the picture of an "alone" moment, and only there. */
export function layoutChecks(plan: Plan): void {
  for (const m of plan.moments)
    for (const id of m.shots) {
      const x = plan.shots.find((s) => s.id === id)!;
      if (m.style === 'alone' && x.use !== 'presenter')
        plan.problems.push(
          `${plan.lang}, shot ${id}: moment ${m.id} is "alone", nobody would see this picture. Write {"use": "presenter", "plate": the room's photograph}`,
        );
    }
  for (const x of plan.shots)
    if (x.use === 'presenter' && plan.moments.find((m) => m.id === x.moment)?.style !== 'alone')
      plan.problems.push(
        `${plan.lang}, shot ${x.id}: "presenter" is the picture of a moment with "style": "alone", and it is in none`,
      );
}
/** A news film is short and fast. Lengths are rules, the rest are notes: a director may know better. */
export function newsChecks(plan: Plan): void {
  const seconds = plan.frames / 30;
  if (seconds < 40 || seconds > 180)
    plan.problems.push(`${plan.lang}: ${seconds.toFixed(1)} s; a news film is 40 to 180 seconds long`);
  const pace = plan.shots.length / (seconds / 60);
  if (plan.form === 'split') return; // its pictures and moments have rules of their own (split.ts)
  if (plan.share) {
    // the daily films: the blocks are chosen and paid, how many there are is the business of news/tools/whole.py
    const [least, most] = plan.upper ? SHARE.slow : SHARE.pace;
    if (pace < least || pace > most)
      plan.notes.push(
        `${plan.lang}: ${pace.toFixed(0)} shots a minute; a new picture every ${60 / most} to ${60 / least} seconds is ${least} to ${most}`,
      );
    return presenterShare(plan);
  }
  if (pace < 24 || pace > 34)
    plan.notes.push(`${plan.lang}: ${pace.toFixed(0)} shots a minute; a news film has about 24 to 34`);
  if (plan.moments.length !== 5)
    plan.notes.push(`${plan.lang}: ${plan.moments.length} moments of the presenter; a news film has five`);
}
/** Which photograph is behind the presenter. */
export const roomFor = (m: FilmMoment, shots: Plan['shots'], photos: Photos): string =>
  m.room ??
  (m.style === 'alone' ? shots[0]?.plate : undefined) ??
  Object.keys(photos.plates).find((k) => photos.plates[k]!.behind)!;
export type {PlannedMoment};
