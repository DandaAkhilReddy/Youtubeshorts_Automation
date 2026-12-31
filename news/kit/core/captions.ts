/** The spoken words cut into one-line cards, in both languages: sized, timed and coloured here, so the browser only draws them. */
import {canDraw} from '../../../src/video/kit/text';
import {indicWidth, scriptOf, WIDTH_SLACK} from '../../../src/video/kit/scripts';
import {PAD} from './captions-pad';
import {anekWidth} from '../ui/text';
import {FORM, TYPE} from './zones';
import type {Card, CaptionRules, CardToken, Lang, Word} from './types';

/** The pill of an English line, em over and under the baseline. */
const LATIN = {up: 0.9, down: 0.22};
/** A line may shrink to this share of the usual size before it is cut in two. */
const SMALLEST = 68 / 78;

/**
 * Telugu has signs over and under its letters. How far the ink of Anek Telugu 800 goes from the baseline, in em, by what is
 * joined below: most second consonants, and the few that hang lower. Measured with kit.mjs captions, which also checks it.
 */
const JOINED = /\u0C4D[\u0C15-\u0C39]|\u0C48/u; // and the vowel sign ai: its hook goes 0.37 em under the line
const LOW = /\u0C4D[ఖఘఛఝఠఢథధఫభ]|ప్త|\u0C4D[\u0C15-\u0C39]\u0C4D[\u0C15-\u0C39]|\u0C43|\u0C4D[\u0C15-\u0C39]\u0C43/u;
export const pillOf = (texts: string[]): {up: number; down: number} => {
  const text = texts.filter((t) => scriptOf(t)).join(' ');
  return text
    ? {up: /\u0C40/u.test(text) ? 1.13 : 1.04, down: LOW.test(text) ? 0.62 : JOINED.test(text) ? 0.46 : 0.24}
    : LATIN;
};

export const wordWidth = (text: string, size: number): number => {
  const script = scriptOf(text);
  return script ? indicWidth(text, size, script, ['heavy']) * (1 + WIDTH_SLACK) : anekWidth(text, size, 800);
};
const WEAK = new Set([
  'a',
  'the',
  'of',
  'to',
  'and',
  'for',
  'your',
  'in',
  'one',
  'an',
  'is',
  'with',
  'మీ',
  'నా',
  'ఈ',
  'ఆ',
  'ఏ',
  'ఒక',
  'ప్రతి',
  'ఇంకో',
  'చిన్న',
  'మరి',
]);
/** Telugu endings written apart after an English word ("database కి"): never the first word of a card. */
const ENDING = new Set([
  'కి',
  'కీ',
  'కు',
  'ని',
  'ను',
  'నీ',
  'లో',
  'తో',
  'లా',
  'కే',
  'నే',
  'లోకి',
  'లోనే',
  'నుంచి',
  'మీద',
  'అయినా',
  'అంటే',
  'కాదు',
  'కదా',
  'అనే',
  'ల',
  'లకి',
  'లని',
  'లు',
]);
/** Also "app ఆ," and "server ఏ!": the asking or stressing sound at the end of a word. */
const leans = (t: {text: string}) => ENDING.has(plain(t.text)) || /^[ఆఏ][.?!,…]+$/u.test(t.text);
/**
 * The captions on the seam of a "split" film: large, so few words at a time: two to five, one alone only when it is said alone
 * (a sentence of one word, a word between two pauses). The best cut of a whole sentence, not of one half after the other.
 */
const SEAM_WORDS = 5;
/** A line may shrink to this share of the size on the seam: two long Telugu words rather stand together than one by one. */
const SEAM_SMALLEST = 0.8;
const wordsIn = (ts: {text: string}[]) => ts.reduce((n, t) => n + t.text.split(/\s+/).length, 0);
function seamLines(toks: Tok[], breaks: Set<string>, turns: number[], keep: string[][]): Tok[][] {
  // captions "keep": after a word in here no card ends, unless its sentence does
  const lock = new Set<Tok>();
  for (const k of keep)
    toks.forEach((_, i) => {
      if (k.every((x, j) => plain(toks[i + j]?.text ?? '') === x))
        toks.slice(i, i + k.length - 1).forEach((t) => lock.add(t));
    });
  const out: Tok[][] = [];
  const gap = (a: Tok, b: Tok) => b.frame - Math.round(a.end * 30);
  const comma = (t: Tok) => /[,:;]$/u.test(t.text);
  const cut = (p: Tok[]) => {
    const best: [number, number][] = Array.from({length: p.length + 1}, () => [Infinity, p.length]);
    best[p.length] = [0, p.length];
    for (let a = p.length - 1; a >= 0; a--)
      for (let b = a + 1; b <= p.length; b++) {
        const card = p.slice(a, b);
        const w = line(card) / TYPE.max;
        if (b > a + 1 && (w > 1 / SEAM_SMALLEST || wordsIn(card) > SEAM_WORDS) && !lock.has(card[card.length - 2]!))
          break;
        if (b < p.length && lock.has(card[card.length - 1]!)) continue;
        const next = p[b];
        const last = card[card.length - 1]!;
        const cost =
          1 +
          (wordsIn(card) < 2 ? 6 : 0) +
          2 * (1 - Math.min(1, w)) ** 2 +
          9 * Math.max(0, w - 1) +
          card
            .slice(0, -1)
            .reduce(
              (n, t, i) => n + (/:$/u.test(t.text) ? 5 : comma(t) ? 1.5 : 0) + (gap(t, card[i + 1]!) > 8 ? 2 : 0),
              0,
            ) + // a comma or a breath in its middle
          (next && WEAK.has(plain(last.text)) ? 0.9 : 0) +
          (next && leans(next) ? 40 : 0);
        if (cost + best[b]![0] < best[a]![0]) best[a] = [cost + best[b]![0], b];
      }
    for (let a = 0; a < p.length; a = best[a]![1]) out.push(p.slice(a, best[a]![1]));
  };
  let cur: Tok[] = [];
  toks.forEach((t, n) => {
    cur.push(t);
    const nx = toks[n + 1];
    if (
      nx &&
      nx.scene === t.scene &&
      !/[.?!\u2026\u0964]["'\u201d\u2019]?$/u.test(t.text) &&
      (gap(t, nx) <= 15 || leans(nx)) &&
      !breaks.has(plain(nx.text)) &&
      !turns.some((f) => t.frame < f && nx.frame >= f)
    )
      return;
    cut(cur);
    cur = [];
  });
  return out;
}
type Tok = {text: string; frame: number; end: number; scene: string; start?: boolean};
const line = (ts: Tok[], size = TYPE.size) => ts.reduce((s, t) => s + wordWidth(t.text, size) + 2 * PAD * size, 0);
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const tail = (s: string) => s.match(/[^\p{L}\p{M}\p{N}]*$/u)![0];

export function captionCards(
  words: Word[],
  rules: CaptionRules = {},
  frames: number,
  _lang: Lang,
  /** Wide film: frames in which the presenter stands beside the words, and the widest line there. */ beside?: {
    spans: {from: number; to: number}[];
    max: number;
  },
  /** A "reel" film: the frames at which the layout changes. No card runs over one. */ turns: number[] = [],
): {cards: Card[]; problems: string[]; notes: string[]} {
  const problems: string[] = [];
  /** The widest line these words may make. */
  const room = (ts: Tok[]): number =>
    beside?.spans.some((m) => ts[0]!.frame < m.to && ts[ts.length - 1]!.end * 30 > m.from) ? beside.max : TYPE.max;
  const write = Object.entries(rules.write ?? {})
    .map(([k, v]) => ({said: k.split(/\s+/).map(plain), v}))
    .sort((a, b) => b.said.length - a.said.length);
  const breaks = new Set((rules.breakBefore ?? []).map(plain));
  const keep = (rules.keep ?? []).map((k) => k.split(/\s+/).map(plain));
  const toks: Tok[] = [];
  for (let k = 0; k < words.length; ) {
    const hit = write.find((r) =>
      r.said.every((s, i) => plain(words[k + i]?.text ?? '') === s && words[k + i]!.scene === words[k]!.scene),
    );
    const n = hit?.said.length ?? 1;
    const last = words[k + n - 1]!;
    toks.push({
      text: hit ? hit.v + tail(last.text) : words[k]!.text,
      frame: words[k]!.frame,
      end: last.end,
      scene: words[k]!.scene,
    });
    k += n;
  }
  // rules that never meet a word: mistyped, or the text has changed
  const said = new Set(words.map((w) => plain(w.text)));
  const written = new Set(toks.map((t) => plain(t.text)));
  const notes = [
    ...write
      .filter((r) => !words.some((_, k) => r.said.every((s, i) => plain(words[k + i]?.text ?? '') === s)))
      .map((r) => `captions "write": "${r.said.join(' ')}" is never said`),
    ...Object.keys(rules.tone ?? {})
      .filter((k) => !written.has(plain(k)))
      .map((k) => `captions "tone": no caption has the word "${k}" (it is one written word)`),
    ...[...breaks]
      .filter((b) => !written.has(b) && !said.has(b))
      .map((b) => `captions "breakBefore": "${b}" is never written`),
    ...keep
      .filter((k) => !toks.some((_, i) => k.every((x, j) => plain(toks[i + j]?.text ?? '') === x)))
      .map((k) => `captions "keep": "${k.join(' ')}" is never written, word after word`),
    ...(keep.length && !FORM ? ['captions "keep" does nothing here: it is for "form": "reel" and "split"'] : []),
  ];
  const phrases: Tok[][] = [];
  let cur: Tok[] = [];
  toks.forEach((t, n) => {
    cur.push(t);
    const nx = toks[n + 1];
    if (
      !nx ||
      /[.?!:,…।]$/u.test(t.text) ||
      nx.scene !== t.scene ||
      (nx.frame - Math.round(t.end * 30) > 8 && !leans(nx)) ||
      breaks.has(plain(nx.text))
    ) {
      phrases.push(cur);
      cur = [];
    }
  });
  const cut: Tok[][] = [];
  for (const p of phrases) {
    const max = room(p);
    if (line(p) <= max / SMALLEST) {
      cut.push(p);
      continue;
    }
    const best: [number, number | null][] = Array.from({length: p.length + 1}, () => [Infinity, null]);
    best[p.length] = [0, null];
    for (let a = p.length - 1; a >= 0; a--)
      for (let b = a + 1; b <= p.length; b++) {
        const w = line(p.slice(a, b));
        if (w > (max < TYPE.max ? 1.05 * max : max) && b > a + 1) break; // beside the presenter a line rather shrinks a little than breaks off its words
        const weak = b < p.length && WEAK.has(p[b - 1]!.text.toLowerCase()) ? 30000 : 0;
        const torn = b < p.length && leans(p[b]!) ? 1500000 : 0;
        const cost = best[b]![0] + 1e6 + (w / 100) ** 2 * 100 + weak + torn;
        if (cost < best[a]![0]) best[a] = [cost, b];
      }
    for (let a = 0; a < p.length; a = best[a]![1]!) cut.push(p.slice(a, best[a]![1]!));
  }
  // a very short card joins its neighbour when both fit
  const joined: Tok[][] = FORM ? seamLines(toks, breaks, turns, keep) : [];
  for (const c of FORM ? [] : cut) {
    const m = joined[joined.length - 1];
    const f = (t: Tok) => Math.round(t.end * 30);
    if (
      m &&
      m[0]!.scene === c[0]!.scene &&
      !breaks.has(plain(c[0]!.text)) &&
      line([...m, ...c]) <= Math.min(TYPE.join, room([...m, ...c])) &&
      c[0]!.frame - f(m[m.length - 1]!) <= 10 &&
      (c[0]!.frame - m[0]!.frame < 20 || f(c[c.length - 1]!) - c[0]!.frame < 14) &&
      !/[.?!…]$/u.test(m[m.length - 1]!.text)
    )
      m.push(...c);
    else joined.push([...c]);
  }
  const cards = joined.map((c, n): Card => {
    const from = n === 0 ? 0 : c[0]!.frame - 2;
    const next = joined[n + 1] ? joined[n + 1]![0]!.frame - 2 : frames;
    const text = c.map((t) => t.text).join(' ');
    // a sentence of one word is said large
    const alone =
      c.length === 1 &&
      /[.?!…]$/u.test(c[0]!.text) &&
      (n === 0 || /[.?!:…]$/u.test(joined[n - 1]![joined[n - 1]!.length - 1]!.text));
    const pill = pillOf(c.map((t) => t.text));
    const size = Math.min(
      alone ? TYPE.alone : TYPE.size,
      pill === LATIN ? 120 : Math.floor(TYPE.high / (pill.up + pill.down)),
      Math.floor((TYPE.size * room(c)) / line(c)),
    );
    if (size < 50)
      problems.push(
        `caption "${text}" is too wide for one line; put a comma into the text or a shorter word into captions.write`,
      );
    for (const t of c)
      for (const ch of t.text)
        if (!scriptOf(ch) && !canDraw(ch, 'heavy')) problems.push(`caption "${text}": the fonts have no "${ch}"`);
    const tokens = c.map(
      (t): CardToken => ({
        text: t.text,
        frame: t.frame,
        width: Math.round(wordWidth(t.text, size)),
        ...((rules.tone?.[t.text] ?? rules.tone?.[plain(t.text)])
          ? {tone: rules.tone?.[t.text] ?? rules.tone?.[plain(t.text)]}
          : {}),
      }),
    );
    // at a change of the layout the caption changes its height: the old one goes, the new one comes with the cut
    const turn = [c[0]!.frame, c[c.length - 1]!.frame];
    const [come, go] = [turns.filter((f) => f > from && f <= turn[0]!), turns.filter((f) => f > turn[1]!)];
    return {
      from: Math.max(from, ...come),
      to: Math.min(next, Math.round(c[c.length - 1]!.end * 30) + 9, ...go),
      text,
      size,
      ...(pill === LATIN ? {} : {pill}),
      tokens,
    };
  });
  return {cards, problems, notes};
}
