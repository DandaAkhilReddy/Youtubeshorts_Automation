/** The actions of a shot on its own clock, and texts that are typed or streamed over time. */
import type {Acts, PlannedAct, TypedKind} from './types';

export const PAST = -1000;
export const actsOf = (list: PlannedAct[]): Acts => {
  const get = (act: string, n = 0) => list.filter((a) => a.act === act)[n];
  return {
    list,
    get,
    has: (act) => list.some((a) => a.act === act),
    at: (act, n) => get(act, n)?.at ?? Infinity,
    when: (act, n) => get(act, n)?.at ?? PAST,
  };
};
/** Letters a second. Hands at a keyboard, thumbs on a phone, a model that streams. */
export const RATE: Record<TypedKind, number> = {key: 13, phone: 11, token: 42};
/** `from`: that many letters are there already when it begins; `upto`: it stops after that many. */
type TypeTimes = Pick<PlannedAct, 'at' | 'until'> & {from?: unknown; upto?: unknown};
/** When each letter appears: evenly from `at`, to `until` when it is given. */
export const letters = (text: string, kind: TypedKind, act: TypeTimes): number[] => {
  const n = Math.min(Array.from(text).length, Number(act.upto ?? Infinity));
  const from = Math.min(Number(act.from ?? 0), n - 1);
  const step = act.until !== undefined && n - from > 1 ? (act.until - act.at) / (n - from - 1) : 1 / RATE[kind];
  return Array.from({length: n}, (_, i) => act.at + Math.max(0, i - from) * step);
};
/** What is on the screen of a text at time t. */
export const typed = (t: number, text: string, kind: TypedKind, act: TypeTimes): string => {
  if (t < act.at - 1e-6) return '';
  if (act.at <= PAST) return text;
  const n = letters(text, kind, act).filter((x) => x <= t + 1e-6).length;
  return Array.from(text).slice(0, n).join('');
};
export const typedEnd = (text: string, kind: TypedKind, act: TypeTimes): number => {
  const l = letters(text, kind, act);
  return l[l.length - 1] ?? act.at;
};
