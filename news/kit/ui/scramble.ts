/** Text that is locked, and text that becomes another text letter by letter. Pure: the same t gives the same letters. */
import {clamp, frameOf, hash} from './time';

const SIGNS = 'x7#qK?9z@fR4%mW2&tB8jV5$gN3+hL6';
const sign = (a: number, b: number) => SIGNS[Math.floor(hash(a, b) * SIGNS.length)]!;
/** What a stranger sees of a text: as long as it, nothing of it. No spaces: they would show where the words end. */
export const locked = (text: string, seed = 7): string => Array.from(text, (_, i) => sign(i, seed)).join('');
/** From one text to another, left to right, between `at` and `at + dur`; the letters being worked on flicker. */
export const morph = (t: number, from: string, to: string, at: number, dur: number): string => {
  if (t < at) return from;
  if (t >= at + dur) return to;
  const [a, b] = [Array.from(from), Array.from(to)];
  const n = Math.max(a.length, b.length);
  const head = clamp((t - at) / dur) * (n + 3);
  return Array.from({length: n}, (_, i) =>
    i < head - 3 ? (b[i] ?? '') : i < head ? sign(i * 13 + 5, Math.floor(frameOf(t) / 2)) : (a[i] ?? ''),
  ).join('');
};
