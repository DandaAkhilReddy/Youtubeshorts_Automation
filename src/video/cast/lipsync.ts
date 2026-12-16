/**
 * Lip sync: the doctor's mouth at a video frame, from the word timings of the take that voices the video.
 *
 * The words are the narration's `{text, start, end}` on the video's timeline, in seconds (`TimedWord`,
 * src/core/timing.ts), as src/tts/take.ts times them from the voice model's character alignment: a word starts with
 * its first character and ends with its last, punctuation included. `planMouth` turns them into a track once per
 * video, and `mouthAt` reads the track at a frame. Both are pure: no clock, no randomness, nothing kept between
 * calls, no Node API. The renderer builds the track in a `useMemo` from the props, as it builds `sceneRuns`.
 *
 * How the track is made, and why (cast-v2/lipsync.md has the measurements behind every number):
 *
 * 1. Each word's spoken span. The alignment stretches a comma, a colon or a full stop over the pause after it, so
 *    a punctuated word "ends" up to half a second after the voice stops. The pause the voice takes after each mark
 *    is steady (about 0.29 s after a comma, 0.44 s after a colon, 0.50 s after a full stop, measured on 18 English
 *    takes), and the alignment puts it either inside the mark or in the space after it. The gap to the next word
 *    says which, so the speech ends `pause - gap` before the word's end.
 * 2. Phrases. The mouth shuts at every mark of punctuation and in every gap of `pause` seconds or more. Shorter
 *    gaps between words are not silence: the take's audio is voiced through nine in ten of them, so the mouth
 *    narrows there instead of shutting, and the words of a phrase are said in one go.
 * 3. Visemes. Each word is split into syllables by simple English letter rules (Hindi and Telugu by aksharas;
 *    acronyms such as MCP and numbers letter by letter). A syllable has a vowel, wide open for a, rounded for o, oo
 *    and w, spread for ee and i, half open for the rest, and may start or end on a consonant the lips show: m, b and
 *    p close them, f and v put the lower lip to the teeth (drawn as a small half-open mouth: neither design draws
 *    teeth), w rounds them. The syllables share the word's spoken span equally, at most `maxRate` a second.
 * 4. Frames. Each frame shows the sound heard during the frame after it (`lead`), on the sound's clock: the
 *    alignment runs about 20 ms late against the audio (`late`). Short function words open less.
 * 5. Co-articulation. The shapes are chosen for all frames at once so that none is held for fewer than `minRun`
 *    frames, at the least cost against what each frame asks for (a dynamic programme over the frames). The opening
 *    then eases: it is 0 whenever the shape is closed, never less than `MIN_OPEN` when it is not, and moves at most
 *    `MAX_STEP` a frame, so the jaw rises and falls over two or three frames and never snaps.
 */
import type {TimedWord} from '../../core/timing';

/** The mouths the designs draw for speech. Both draw `closed` as a line, never teeth. */
export type LipShape = 'closed' | 'half' | 'open' | 'oo' | 'ee';
export const LIP_SHAPES: readonly LipShape[] = ['closed', 'half', 'open', 'oo', 'ee'];

/**
 * What the lips do for a sound. `rest` is silence; `MBP` the lips pressed for m, b and p; `FV` the lower lip at the
 * upper teeth for f and v; `AA` the wide-open vowel of a and ah; `EH` the half-open vowel of e and u; `EE` the spread
 * vowel of ee and i; `OO` the rounded vowel of o and oo, and the rounding of w.
 */
export type Viseme = 'rest' | 'MBP' | 'FV' | 'AA' | 'EH' | 'EE' | 'OO';

/** The shape each viseme is drawn with. A design that gains a lip-to-teeth mouth can draw `FV` itself. */
export const SHAPE_OF: Readonly<Record<Viseme, LipShape>> = {rest: 'closed', MBP: 'closed', FV: 'half', AA: 'open', EH: 'half', EE: 'ee', OO: 'oo'};

/** The mouth at one frame. */
export type Mouth = {
  /** The shape to draw. Held for at least `minRun` frames (3), except where the track begins and ends. */
  shape: LipShape;
  /** How far open, 0..1, eased: exactly 0 when `shape` is closed, at least `MIN_OPEN` when it is not. */
  open: number;
  /** The sound the shape stands for: `FV` is drawn as a small `half`, `rest` and `MBP` as `closed`. */
  viseme: Viseme;
  /** For a design that morphs between shapes: on the last frame of a shape, the next one, and on its first frame, the
   *  one before, each with a weight of 1/3. Null otherwise, and next to a closed mouth (the opening eases there). */
  toward: {shape: LipShape; weight: number} | null;
  /** The index in `track.words` of the word being said (on the mouth's clock, a frame ahead of the sound), or null. */
  word: number | null;
  /** The syllable of that word being said (0 for its first), or null. */
  syllable: number | null;
  /** Inside a phrase: from its first word to its last, through the narrowings between its words. */
  talking: boolean;
};

export type LipSyncOptions = {
  /** Frames per second of the video. */
  fps?: number;
  /** Frames the mouth moves ahead of the sound: lips read in sync when they are slightly early. */
  lead?: number;
  /** Seconds the word timings run late against the sound (the alignment's onsets, measured on 18 takes: 20 ms). */
  late?: number;
  /** The fewest frames any shape is held. */
  minRun?: number;
  /** The most syllables a second the mouth shows; a faster word is drawn with fewer. */
  maxRate?: number;
  /** Seconds of gap between two words without punctuation that shut the mouth between them. */
  pause?: number;
  /** Seconds of pause the voice takes after each mark, inside the mark and the gap after it together. */
  pauses?: Partial<Record<string, number>>;
  /** Inside a phrase, a word keeps talking across a long gap after it (the aligner's gaps there are voiced). */
  stretch?: boolean;
  /**
   * The loudness of the voice track, in dBFS, one value per frame of the video (index = frame): `levelsOf` the
   * track's samples, carried in the props as `decodeLevels(encodeLevels(...))`. Present when the take is at hand. The
   * words then say which shapes, and the sound says when: the mouth shuts where the voice is silent, keeps moving
   * where it sounds, and opens further on louder syllables. Without it (a silent preview), the words alone time it.
   */
  levels?: ArrayLike<number> | null;
};

/** A word as the track uses it: sorted, with where its speech really ends. */
export type SpokenWord = TimedWord & {
  /** Seconds: the end of its last sound, before the pause its punctuation stands for. */
  spokenEnd: number;
  /** It ends on a mark of punctuation the voice pauses at. */
  mark: string | null;
  /** A short function word ("the", "of", "and"): said small. */
  small: boolean;
  /** Seconds, on the words' clock: the onset of its stressed syllable, where a brow lift or a hand beat lands. English:
   *  the first wide-open syllable of a word that is not small, else its first; Hindi and Telugu: the first akshara.
   *  `mouthFrame(track, stressAt)` is the frame that shows it. */
  stressAt: number;
};

/** A sentence: words up to a full stop, a question mark or an exclamation mark (or the danda). */
export type Sentence = {
  /** Frames, as for a phrase. */
  from: number;
  to: number;
  first: number;
  last: number;
  end: '.' | '?' | '!' | null;
};

export type Phrase = {
  /** Frames: the first and the last frame whose sound (a frame ahead) is the phrase's. */
  from: number;
  to: number;
  /** Indices in `words`, inclusive. */
  first: number;
  last: number;
  /** It ends on a question mark. */
  question: boolean;
};

/** Everything `mouthAt` reads. Built once per video by `planMouth`. */
export type MouthTrack = {
  fps: number;
  minRun: number;
  /** The clock: frame f shows the words' moment (f + 0.5 + lead) / fps + late. */
  lead: number;
  late: number;
  words: readonly SpokenWord[];
  phrases: readonly Phrase[];
  sentences: readonly Sentence[];
  /** The first frame the table holds; every frame before it, and after it ends, is closed. */
  from: number;
  /** One entry per frame from `from`: the opening, the shape (index in LIP_SHAPES), the viseme (index in VISEMES),
   *  the word (-1 for none) and whether a phrase is being said (1) or not (0). */
  open: Float32Array;
  shape: Uint8Array;
  viseme: Uint8Array;
  word: Int32Array;
  syllable: Int16Array;
  talking: Uint8Array;
};

export const VISEMES: readonly Viseme[] = ['rest', 'MBP', 'FV', 'AA', 'EH', 'EE', 'OO'];

/**
 * How far the jaw drops for an opening the syllables ask for: lifted toward wide, so that a mouth reads on a phone at
 * the size the cast is drawn (cast-v2/verdicts: three in four open frames showed 6 px or less). 0 stays 0, 1 stays 1,
 * and a wider opening is always drawn wider.
 */
export const jaw = (open: number): number => (open <= 0 ? 0 : Math.min(1, 1 - Math.pow(1 - Math.min(1, open), 1.6)));

/** Below this an open mouth draws as closed in both designs (they test `open < 0.08`), so an open shape never goes lower. */
export const MIN_OPEN = 0.12;
/** The most the opening changes from one frame to the next. */
export const MAX_STEP = 0.3;

const DEFAULTS = {fps: 30, lead: 1, late: 0.02, minRun: 3, maxRate: 6, pause: 0.45, stretch: true};

/**
 * Seconds of pause after each mark, measured on the owner's English takes (median of the pause inside the mark and
 * the gap after it): a comma 0.29, a colon 0.44, a full stop 0.50, a question mark 0.55. The rest are taken as the
 * nearest of those. The Hindi danda is a full stop.
 */
const PAUSE_AFTER: Record<string, number> = {',': 0.29, ';': 0.42, ':': 0.44, '.': 0.5, '!': 0.5, '?': 0.55, '…': 0.5, '।': 0.5, '॥': 0.5, '—': 0.29, '–': 0.29};
const MARK = /([,;:.!?…।॥—–])["'”’)\]]*$/u;
/** The least of a punctuated word's span that is taken as pause, and the most (as shares of the span the alignment gives it). */
const LEAST_PAUSE = 0.04;
const MOST_PAUSE_SHARE = 0.65;

// ------------------------------------------------------------------------------------------------ syllables

/** One syllable: its vowel, and the consonant the lips show before and after it, if any. */
export type Syllable = {onset: Viseme | null; vowel: Viseme; coda: Viseme | null};

const syl = (vowel: Viseme, onset: Viseme | null = null, coda: Viseme | null = null): Syllable => ({onset, vowel, coda});

/** Letters said by name (MCP, API) and digits, as syllables: "em" ends closed, "pee" starts closed. */
const SPELLED: Record<string, Syllable[]> = {
  a: [syl('AA')], b: [syl('EE', 'MBP')], c: [syl('EE')], d: [syl('EE')], e: [syl('EE')], f: [syl('EH', null, 'FV')], g: [syl('EE')],
  h: [syl('AA')], i: [syl('AA')], j: [syl('EH')], k: [syl('EH')], l: [syl('EH')], m: [syl('EH', null, 'MBP')], n: [syl('EH')],
  o: [syl('OO')], p: [syl('EE', 'MBP')], q: [syl('OO')], r: [syl('AA')], s: [syl('EH')], t: [syl('EE')], u: [syl('OO')],
  v: [syl('EE', 'FV')], w: [syl('EH', null, 'MBP'), syl('EH'), syl('OO')], x: [syl('EH')], y: [syl('AA', 'OO')], z: [syl('EE')],
  0: [syl('EE'), syl('OO')], 1: [syl('EH', 'OO')], 2: [syl('OO')], 3: [syl('EE')], 4: [syl('OO', 'FV')], 5: [syl('AA', 'FV', 'FV')],
  6: [syl('EE')], 7: [syl('EH'), syl('EH', 'FV')], 8: [syl('EH')], 9: [syl('AA')],
};

/** Words the letter rules get wrong, and the function words, by their sound. */
const LEXICON: Record<string, Syllable[]> = {
  a: [syl('EH')], the: [syl('EH')], i: [syl('AA')], to: [syl('OO')], do: [syl('OO')], who: [syl('OO')], you: [syl('OO')],
  two: [syl('OO')], one: [syl('EH', 'OO')], once: [syl('EH', 'OO')], what: [syl('EH', 'OO')], was: [syl('EH', 'OO')],
  of: [syl('EH', null, 'FV')], are: [syl('AA')], said: [syl('EH')], says: [syl('EH')], does: [syl('EH')], done: [syl('EH')],
  some: [syl('EH', null, 'MBP')], come: [syl('EH', null, 'MBP')], comes: [syl('EH', null, 'MBP')], have: [syl('AA', null, 'FV')],
  give: [syl('EE', null, 'FV')], gives: [syl('EE', null, 'FV')], live: [syl('EE', null, 'FV')], any: [syl('EH'), syl('EE')],
  many: [syl('EH', 'MBP'), syl('EE')], eight: [syl('EH')], four: [syl('OO', 'FV')], your: [syl('OO')], our: [syl('OO')],
  json: [syl('EH'), syl('EH')], post: [syl('OO', 'MBP')], posts: [syl('OO', 'MBP')], they: [syl('EH')], their: [syl('EH')],
  there: [syl('EH')], where: [syl('EH', 'OO')], were: [syl('EH', 'OO')], we: [syl('EE', 'OO')], be: [syl('EE', 'MBP')],
  he: [syl('EE')], she: [syl('EE')], me: [syl('EE', 'MBP')],
};

/** Short words that carry no stress in a sentence: their mouth opens about half as far. */
const SMALL = new Set(
  ('a an the of to in on at by for from with as and or but if so than that is are was were be been am it its this ' +
    'there their they them then we our you your i my me he she his her him us do does can will would could should has ' +
    'have had into').split(' '),
);

const VOWEL_GROUP = /[aeiouy]+/g;

/** The visible consonant of a cluster: m, b, p close the lips; f, v, ph touch the teeth; w, wh, qu round them. */
function consonantOf(cluster: string): Viseme | null {
  if (!cluster) return null;
  const c = cluster.replace(/ph/g, 'f');
  if (/[mbp]/.test(c)) return 'MBP';
  if (/[fv]/.test(c)) return 'FV';
  if (/w|qu/.test(c)) return 'OO';
  return null;
}

/** The vowel class of an English vowel group. `long` when a silent final e lengthens it (make, time, home, tube). */
function vowelOf(v: string, next: string, atEnd: boolean, single: boolean, long: boolean): Viseme {
  if (/oo|ou|oa|oe|oi|oy|ue|ui/.test(v)) return 'OO';
  if (/ee|ea|ey|ie|ei/.test(v)) return v === 'ie' && atEnd ? 'AA' : 'EE';
  if (v.includes('a')) return 'AA';
  if (v.includes('o')) return 'OO';
  if (v === 'u') return long || atEnd ? 'OO' : 'EH';
  if (v === 'i') return long || (atEnd && single) || next.startsWith('gh') || /^(nd|ld)/.test(next) ? 'AA' : 'EE';
  if (v === 'y') return atEnd && single ? 'AA' : 'EE';
  if (v === 'e') return long || (atEnd && single) ? 'EE' : 'EH';
  return 'EH';
}

/** Syllables of an English word (or the English term of a code-mixed narration), by its letters. */
function latinSyllables(raw: string): Syllable[] {
  const letters = raw.replace(/[^A-Za-z0-9]/g, '');
  if (!letters) return [];
  if (/^[0-9]+$/.test(letters)) return [...letters].flatMap((d) => SPELLED[d] ?? []);
  const lower = letters.toLowerCase();
  const known = LEXICON[lower];
  if (known) return known;
  if (/^[A-Z]{2,5}s?$/.test(letters)) return [...letters.replace(/s$/, '').toLowerCase()].flatMap((ch) => SPELLED[ch] ?? []);
  let w = lower;
  if (w.startsWith('wr')) w = w.slice(1);
  if (/mb$/.test(w)) w = w.slice(0, -1);
  const groups: Array<{v: string; at: number}> = [];
  for (const m of w.matchAll(VOWEL_GROUP)) {
    let v = m[0];
    let at = m.index;
    if (at === 0 && v[0] === 'y') {
      if (v.length === 1) continue;
      v = v.slice(1);
      at = 1;
    }
    groups.push({v, at});
  }
  let long = false;
  if (groups.length > 1) {
    const tail = w.slice(groups[groups.length - 1]!.at);
    const silentE = tail === 'e' && !/[^aeiouy]le$/.test(w);
    const silentEd = tail === 'ed' && !/[td]ed$/.test(w);
    const silentEs = tail === 'es' && !/(s|x|z|ch|sh|ce|ge|se|ze)es$/.test(w);
    if (silentE || silentEd || silentEs) groups.pop();
    long = silentE;
  }
  if (!groups.length) return [syl('EH', consonantOf(w.slice(0, 1)), consonantOf(w.slice(1)))];
  const out: Syllable[] = [];
  for (let k = 0; k < groups.length; k++) {
    const g = groups[k]!;
    const end = g.at + g.v.length;
    const prevEnd = k === 0 ? 0 : groups[k - 1]!.at + groups[k - 1]!.v.length;
    const nextAt = k + 1 < groups.length ? groups[k + 1]!.at : w.length;
    // consonants between two vowels: one goes to the next syllable, two or more split after the first (sim-ple)
    const before = w.slice(prevEnd, g.at);
    const onsetCluster = k === 0 ? before : before.length >= 2 ? before.slice(1) : before;
    const after = w.slice(end, nextAt);
    const codaCluster = k + 1 === groups.length ? after : after.length >= 2 ? after.slice(0, 1) : '';
    const last = k + 1 === groups.length;
    const vowel = vowelOf(g.v, after, last && (after === '' || (long && after.length <= 2)), groups.length === 1, long && last);
    out.push(syl(vowel, consonantOf(onsetCluster), consonantOf(codaCluster)));
  }
  return out;
}

// Devanagari (Hindi) and Telugu share the ISCII layout: consonants at +0x15..+0x39, the bilabials pa..ma at
// +0x2A..+0x2E, va at +0x35, independent vowels at +0x05..+0x14, vowel signs at +0x3E..+0x4C, the virama at +0x4D.
const INDIC = {
  deva: {base: 0x0900, extra: [0x58, 0x5f] as const, schwaDrop: true},
  telu: {base: 0x0c00, extra: [0x58, 0x5a] as const, schwaDrop: false},
};
const INDIC_SIGN: Record<number, Viseme> = {0x3e: 'AA', 0x3f: 'EE', 0x40: 'EE', 0x41: 'OO', 0x42: 'OO', 0x43: 'EE', 0x44: 'EE', 0x45: 'AA', 0x46: 'EE',
  0x47: 'EE', 0x48: 'AA', 0x49: 'AA', 0x4a: 'OO', 0x4b: 'OO', 0x4c: 'OO'};
const INDIC_VOWEL: Record<number, Viseme> = {0x04: 'EH', 0x05: 'EH', 0x06: 'AA', 0x07: 'EE', 0x08: 'EE', 0x09: 'OO', 0x0a: 'OO', 0x0b: 'EE', 0x0c: 'EE',
  0x0d: 'AA', 0x0e: 'EE', 0x0f: 'EE', 0x10: 'AA', 0x11: 'AA', 0x12: 'OO', 0x13: 'OO', 0x14: 'OO'};

/** Syllables of a run of Hindi or Telugu letters, one per akshara; Hindi drops a word's final inherent vowel. */
function indicSyllables(cps: number[], k: (typeof INDIC)[keyof typeof INDIC]): Syllable[] {
  const out: Array<Syllable & {inherent: boolean}> = [];
  let onset: Viseme | null = null;
  for (let i = 0; i < cps.length; i++) {
    const off = cps[i]! - k.base;
    const independent = INDIC_VOWEL[off];
    if (independent !== undefined) {
      out.push({...syl(independent, onset), inherent: false});
      onset = null;
      continue;
    }
    const consonant = (off >= 0x15 && off <= 0x39) || (off >= k.extra[0] && off <= k.extra[1]);
    if (!consonant) continue;
    if (off >= 0x2a && off <= 0x2e) onset = 'MBP';
    else if (off === 0x35 && onset === null) onset = 'FV';
    let j = i + 1;
    if ((cps[j] ?? 0) - k.base === 0x3c) j++;
    const next = (cps[j] ?? 0) - k.base;
    if (next === 0x4d) {
      i = j;
      continue;
    }
    const sign = INDIC_SIGN[next];
    if (sign !== undefined) i = j;
    out.push({...syl(sign ?? 'EH', onset), inherent: sign === undefined});
    onset = null;
  }
  if (k.schwaDrop && out.length > 1 && out[out.length - 1]!.inherent) {
    const dropped = out.pop()!;
    if (dropped.onset === 'MBP' || dropped.onset === 'FV') out[out.length - 1]!.coda = dropped.onset;
  }
  return out.map(({onset: o, vowel, coda}) => syl(vowel, o, coda));
}

/**
 * The syllables of a word as the mouth shows them, with the consonants the lips make. English by letter rules
 * (vowel groups, a silent final e, -ed and -es; acronyms such as MCP and numbers said letter by letter), Hindi and
 * Telugu by aksharas, and a code-mixed word split by script. A word without letters has none.
 */
export function syllablesOf(text: string): Syllable[] {
  const out: Syllable[] = [];
  for (const part of text.split(/[-‐–—/]/)) {
    const cps = Array.from(part).map((c) => c.codePointAt(0)!);
    const latin = (cp: number): boolean => (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) || (cp >= 0x30 && cp <= 0x39) || cp === 0x27 || cp === 0x2019;
    const script = (cp: number): keyof typeof INDIC | null => (cp >= 0x0900 && cp <= 0x097f ? 'deva' : cp >= 0x0c00 && cp <= 0x0c7f ? 'telu' : null);
    let i = 0;
    while (i < cps.length) {
      const sc = script(cps[i]!);
      let j = i + 1;
      if (sc) {
        while (j < cps.length && script(cps[j]!) === sc) j++;
        out.push(...indicSyllables(cps.slice(i, j), INDIC[sc]));
      } else if (latin(cps[i]!)) {
        while (j < cps.length && latin(cps[j]!)) j++;
        out.push(...latinSyllables(String.fromCodePoint(...cps.slice(i, j))));
      }
      i = j;
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ words

const lettersOf = (text: string): string => text.replace(/[^\p{L}\p{N}\p{M}]/gu, '');

/**
 * The words in the order they are said, each with where its speech ends. A token without letters (a lone dash) is
 * dropped, and its mark goes to the word before it. Timings that overlap by a frame, as aligners' can, are kept in
 * order.
 */
export function spokenWords(words: readonly TimedWord[], pauses: Partial<Record<string, number>> = {}): SpokenWord[] {
  const sorted = words.map((w, i) => ({w, i})).sort((a, b) => a.w.start - b.w.start || a.i - b.i);
  const kept: Array<{text: string; start: number; end: number; mark: string | null}> = [];
  for (const {w} of sorted) {
    const mark = MARK.exec(w.text)?.[1] ?? null;
    if (!lettersOf(w.text)) {
      const prev = kept[kept.length - 1];
      if (prev && mark && !prev.mark) prev.mark = mark;
      continue;
    }
    const start = Number.isFinite(w.start) ? w.start : 0;
    const end = Number.isFinite(w.end) ? Math.max(w.end, start) : start;
    kept.push({text: w.text, start, end, mark});
  }
  const pauseOf = (mark: string): number => pauses[mark] ?? PAUSE_AFTER[mark] ?? 0.3;
  return kept.map((w, i) => {
    const next = kept[i + 1];
    const end = next ? Math.max(w.start, Math.min(w.end, next.start)) : w.end;
    const span = end - w.start;
    let spokenEnd = end;
    if (w.mark) {
      const gap = next ? Math.max(0, next.start - w.end) : Infinity;
      const pause = Math.min(Math.max(pauseOf(w.mark) - gap, LEAST_PAUSE), MOST_PAUSE_SHARE * span);
      spokenEnd = end - Math.max(0, pause);
    }
    spokenEnd = Math.max(spokenEnd, w.start + Math.min(span, 0.04));
    const bare = lettersOf(w.text).toLowerCase();
    return {text: w.text, start: w.start, end, spokenEnd, mark: w.mark, small: SMALL.has(bare), stressAt: w.start};
  });
}

// ------------------------------------------------------------------------------------------------ segments

/** What one stretch of the take asks of the mouth. Later kinds win where two overlap. */
type Kind = 'rest' | 'link' | 'vowel' | 'round' | 'fv' | 'closure';
const PRIORITY: Record<Kind, number> = {rest: 0, link: 1, vowel: 2, round: 3, fv: 4, closure: 5};

type Segment = {from: number; to: number; kind: Kind; viseme: Viseme; word: number; amp: number; syl?: number};
type Key = {t: number; v: number};

/** How open each vowel is at full stress. */
const AMPLITUDE: Record<Viseme, number> = {rest: 0, MBP: 0, FV: 0.18, AA: 1, EH: 0.62, EE: 0.6, OO: 0.62};
/** How long the lips hold a consonant they show, at most (seconds). The syllable keeps at least 55 % for its vowel. */
const CONSONANT_SECONDS: Partial<Record<Viseme, number>> = {MBP: 0.1, FV: 0.08, OO: 0.08};
const SMALL_WORD = 0.7;
/** How open the lips are while they round for a w. */
const ROUND_OPEN = 0.28;
/** With the take's loudness: at or below QUIET_DB - 10 the voice is silent, at or above VOICED_DB + 10 it plainly sounds. */
const QUIET_DB = -48;
const VOICED_DB = -38;
/** Faint but sounding: the fading end of a word, an unvoiced consonant. */
const SOUNDING_DB = -45;
/**
 * Silent for certain: at or below this for SHUT_FRAMES frames running, the mouth is shut whatever the words' timing
 * says, inside a phrase too. The aligner's word edges are a frame or two off at times; the voice is not.
 */
const SHUT_DB = -50;
const SHUT_FRAMES = 2;
/** How far, in frames, a closure may move to land where the voice dips; how deep the dip must be, in dB under the
 *  loudest frame around it; and how many dB a frame of distance costs when choosing between dips. */
const CLOSURE_REACH = 3;
const CLOSURE_DIP_DB = 4;
const CLOSURE_DB_PER_FRAME = 1.5;
/** Seconds after a phrase's estimated end in which a still-sounding voice keeps the mouth open. */
const TAIL = 0.35;
/** Seconds between two words said in one go, where the mouth narrows (the alignment's usual space is 0.08 s). */
const LINK = 0.08;
/** Seconds: the least a word inside a phrase is given, borrowed from the link after it. */
const SHORTEST_WORD = 0.1;

/** Keeps `n` syllables of a word said too fast to show them all, spread evenly, keeping its first and last lips. */
function thin(units: Syllable[], n: number): Syllable[] {
  if (units.length <= n) return units;
  const out: Syllable[] = [];
  for (let k = 0; k < n; k++) {
    const u = units[Math.floor((k * units.length) / n)]!;
    out.push({...u, coda: k === n - 1 ? units[units.length - 1]!.coda : null});
  }
  return out;
}

type Plan = {
  segments: Segment[];
  keys: Key[];
  phrases: Array<{first: number; last: number; from: number; to: number}>;
  stress: Map<number, number>;
  /** Every m, b and p the lips close for, in seconds of the take: each word's own, at its place among the word's
   *  syllables (also those a word said too fast drops from its shapes). */
  closures: Array<{t: number; word: number}>;
};

/** Lays the words out as stretches the mouth holds, and the openings it passes through, in seconds of the take. */
function layOut(words: readonly SpokenWord[], o: Required<Omit<LipSyncOptions, 'pauses'>>): Plan {
  const segments: Segment[] = [];
  const keys: Key[] = [];
  const phrases: Plan['phrases'] = [];
  const stressOnset = new Map<number, number>();
  const closures: Plan['closures'] = [];
  const joined = (i: number): boolean => {
    const w = words[i]!;
    const next = words[i + 1];
    return !!next && !w.mark && next.start - w.end < o.pause;
  };
  let first = 0;
  for (let i = 0; i < words.length; i++) {
    if (joined(i)) continue;
    phrases.push({first, last: i, from: words[first]!.start, to: words[i]!.spokenEnd});
    first = i + 1;
  }
  for (const ph of phrases) {
    // the words' syllables, with their spans and loudness
    const laid: Array<{w: number; s: number; e: number; units: Syllable[]; amps: number[]}> = [];
    for (let i = ph.first; i <= ph.last; i++) {
      const w = words[i]!;
      const s = w.start;
      // inside a phrase the aligner often gives a word too little time and the space after it too much: the voice
      // runs on through nine in ten of those gaps, so the word keeps its mouth moving until a link before the next
      const next = i < ph.last ? words[i + 1]! : null;
      let e = Math.max(next && o.stretch ? Math.max(w.spokenEnd, next.start - LINK) : w.spokenEnd, s + 1e-3);
      // a word the aligner squeezed into a frame or two ("the" in 0.04 s) is heard for longer: it borrows the link
      if (next && o.stretch && e - s < SHORTEST_WORD) e = Math.max(e, Math.min(next.start - 0.02, s + SHORTEST_WORD));
      let units = syllablesOf(w.text);
      if (!units.length) units = [syl('EH')];
      // where the lips close in the word, before any syllable is dropped: an onset at its syllable's start, a coda at
      // its end (one closure where a coda meets the next onset), over the word's own span as the take times it (not
      // the span it is stretched to), the last coda at the phrase's end at the latest
      const own = Math.max(w.spokenEnd, s + 1e-3);
      for (let k = 0; k < units.length; k++) {
        const u = units[k]!;
        const at = (share: number): number => Math.min(ph.to, s + share * (own - s));
        if (u.onset === 'MBP' && !(k > 0 && units[k - 1]!.coda === 'MBP')) closures.push({t: Math.max(ph.from, at(k / units.length)), word: i});
        if (u.coda === 'MBP') closures.push({t: at((k + 1) / units.length), word: i});
      }
      units = thin(units, Math.max(1, Math.floor((e - s) * o.maxRate + 0.2)));
      const d = (e - s) / units.length;
      const stress = Math.min(1, Math.max(0.7, d / 0.2));
      const amps = units.map((u) => AMPLITUDE[u.vowel] * stress * (w.small ? SMALL_WORD : 1));
      laid.push({w: i, s, e, units, amps});
      const open = w.small ? -1 : units.findIndex((u) => u.vowel === 'AA');
      stressOnset.set(i, s + Math.max(0, open) * ((e - s) / units.length));
    }
    for (let n = 0; n < laid.length; n++) {
      const {w, s, e, units, amps} = laid[n]!;
      const d = (e - s) / units.length;
      for (let k = 0; k < units.length; k++) {
        const u = units[k]!;
        const a = s + k * d;
        const b = a + d;
        // a consonant the lips show straddles the edge of its syllable; inside a word it shares that edge with the
        // neighbouring syllable's consonant (sim-ple: one closure)
        const onset = u.onset && !(k > 0 && units[k - 1]!.coda === u.onset) ? u.onset : null;
        const co = onset ? Math.min(0.45 * d, CONSONANT_SECONDS[onset] ?? 0) : 0;
        const cc = u.coda ? Math.min(0.45 * d, CONSONANT_SECONDS[u.coda] ?? 0) : 0;
        // the lips never shape a consonant before the phrase's first sound or after its last
        const on0 = Math.max(a - co / 2, ph.from);
        const cd1 = Math.min(b + cc / 2, ph.to);
        if (onset) {
          const kind: Kind = onset === 'MBP' ? 'closure' : onset === 'FV' ? 'fv' : 'round';
          segments.push({from: on0, to: a + co / 2, kind, viseme: onset, word: w, amp: onset === 'OO' ? ROUND_OPEN : AMPLITUDE[onset]});
        }
        if (u.coda) {
          const kind: Kind = u.coda === 'MBP' ? 'closure' : u.coda === 'FV' ? 'fv' : 'round';
          segments.push({from: b - cc / 2, to: cd1, kind, viseme: u.coda, word: w, amp: u.coda === 'OO' ? ROUND_OPEN : AMPLITUDE[u.coda]});
        }
        const v0 = a + co / 2;
        const v1 = Math.max(v0, b - cc / 2);
        segments.push({from: a, to: b, kind: 'vowel', viseme: u.vowel, word: w, amp: amps[k]!, syl: k});
        keys.push({t: v0 + 0.45 * (v1 - v0), v: amps[k]!});
        for (const [c, t0, t1] of [[onset, on0, a + co / 2], [u.coda, b - cc / 2, cd1]] as const) {
          if (!c || t1 <= t0) continue;
          const v = c === 'MBP' ? 0 : c === 'FV' ? AMPLITUDE.FV : ROUND_OPEN;
          keys.push({t: t0, v}, {t: t1, v});
        }
        // two vowels with nothing the lips show between them: the mouth narrows at the syllable edge
        const nu = units[k + 1];
        if (nu && !u.coda && !nu.onset) keys.push({t: b, v: 0.45 * Math.min(amps[k]!, amps[k + 1]!)});
      }
      const next = laid[n + 1];
      if (next) {
        // between two words said in one go: the gap is the link; the mouth narrows across it unless a consonant the
        // lips show already spans it
        segments.push({from: e, to: next.s, kind: 'link', viseme: 'EH', word: w, amp: 0});
        const lastU = units[units.length - 1]!;
        const firstU = next.units[0]!;
        if (!lastU.coda && !firstU.onset) keys.push({t: (e + next.s) / 2, v: 0.3 * Math.min(amps[amps.length - 1]!, next.amps[0]!)});
      }
    }
    keys.push({t: ph.from, v: 0}, {t: ph.to, v: 0});
    const lastLaid = laid[laid.length - 1]!;
    if (lastLaid.units[lastLaid.units.length - 1]!.coda === 'MBP') {
      segments.push({from: ph.to, to: ph.to + TAIL, kind: 'closure', viseme: 'MBP', word: lastLaid.w, amp: 0});
    }
  }
  // a final closure's tail stops where the next phrase starts
  for (const seg of segments) {
    if (seg.kind !== 'closure') continue;
    const next = phrases.find((ph) => ph.from > seg.from + 1e-9);
    if (next && seg.to > next.from) seg.to = Math.max(seg.from, next.from);
  }
  // every pause between phrases is rest
  for (let p = 0; p + 1 < phrases.length; p++) {
    segments.push({from: phrases[p]!.to, to: phrases[p + 1]!.from, kind: 'rest', viseme: 'rest', word: -1, amp: 0});
  }
  keys.sort((x, y) => x.t - y.t || x.v - y.v);
  closures.sort((x, y) => x.t - y.t);
  return {segments, keys, phrases, stress: stressOnset, closures};
}

// ------------------------------------------------------------------------------------------------ frames

const inOutSine = (u: number): number => 0.5 - 0.5 * Math.cos(Math.PI * u);
const SHAPE_INDEX: Record<LipShape, number> = {closed: 0, half: 1, open: 2, oo: 3, ee: 4};
const VISEME_INDEX: Record<Viseme, number> = {rest: 0, MBP: 1, FV: 2, AA: 3, EH: 4, EE: 5, OO: 6};

/** How wrong one open shape looks for another (closed is costed separately). Symmetric. */
const UNLIKE = [
  // closed, half, open, oo, ee
  [0, 0, 0, 0, 0],
  [0, 0, 0.5, 0.6, 0.5],
  [0, 0.5, 0, 0.9, 0.8],
  [0, 0.6, 0.9, 0, 1.2],
  [0, 0.5, 0.8, 1.2, 0],
];

/**
 * The shapes of every frame, chosen together: each frame's cost of showing each shape, and no shape held for fewer
 * than `minRun` frames (a Viterbi pass over states of shape and run length). Ties go to the earlier shape in
 * LIP_SHAPES, so the result is the same on every machine.
 */
function chooseShapes(cost: Float64Array, frames: number, minRun: number): Uint8Array {
  const S = LIP_SHAPES.length;
  const R = minRun; // run length so far, 1..R (R meaning R or more)
  const states = S * R;
  let prev = new Float64Array(states).fill(Infinity);
  let curr = new Float64Array(states);
  const back = new Int16Array(frames * states);
  // the table starts closed and settled
  prev[0 * R + (R - 1)] = 0;
  for (let f = 0; f < frames; f++) {
    curr.fill(Infinity);
    for (let s = 0; s < S; s++) {
      const c = cost[f * S + s]!;
      // stay in s: from run r to r + 1 (capped)
      for (let r = 0; r < R; r++) {
        const from = s * R + r;
        const p = prev[from]!;
        if (p === Infinity) continue;
        const to = s * R + Math.min(r + 1, R - 1);
        const total = p + c;
        if (total < curr[to]!) {
          curr[to] = total;
          back[f * states + to] = from;
        }
      }
      // switch into s from another shape whose run is long enough
      for (let q = 0; q < S; q++) {
        if (q === s) continue;
        const from = q * R + (R - 1);
        const p = prev[from]!;
        if (p === Infinity) continue;
        const to = s * R;
        const total = p + c;
        if (total < curr[to]!) {
          curr[to] = total;
          back[f * states + to] = from;
        }
      }
    }
    [prev, curr] = [curr, prev];
  }
  // it must end closed and settled too
  let state = 0 * R + (R - 1);
  if (prev[state] === Infinity) {
    let best = Infinity;
    for (let s = 0; s < states; s++) if (prev[s]! < best) [best, state] = [prev[s]!, s];
  }
  const out = new Uint8Array(frames);
  for (let f = frames - 1; f >= 0; f--) {
    out[f] = Math.floor(state / R);
    state = back[f * states + state]!;
  }
  return out;
}

/**
 * Builds the mouth track of a video from its word timings (seconds on the video's timeline). Pure; call it once per
 * video and read it with `mouthAt`.
 */
export function planMouth(words: readonly TimedWord[], options: LipSyncOptions = {}): MouthTrack {
  const o = {...DEFAULTS, ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined))} as Required<LipSyncOptions>;
  const {fps, lead, late, minRun} = o;
  const spoken = spokenWords(words, o.pauses ?? {});
  if (!spoken.length) {
    return {fps, minRun, lead, late, words: spoken, phrases: [], sentences: [], from: 0, open: new Float32Array(0), shape: new Uint8Array(0),
      viseme: new Uint8Array(0), word: new Int32Array(0), syllable: new Int16Array(0), talking: new Uint8Array(0)};
  }
  const plan = layOut(spoken, o);
  // frame f shows the sound heard during frame f + lead, on the alignment's clock (which runs `late` behind it)
  const timeOf = (f: number): number => (f + 0.5 + lead) / fps + late;
  const frameAt = (t: number): number => (t - late) * fps - 0.5 - lead;
  const margin = minRun + 3;
  const from = Math.floor(frameAt(plan.phrases[0]!.from)) - margin;
  const to = Math.ceil(frameAt(plan.phrases[plan.phrases.length - 1]!.to)) + margin;
  const frames = to - from + 1;

  // what each frame asks for: the strongest stretch over its moment
  const kind = new Int8Array(frames).fill(-1);
  const vis = new Uint8Array(frames);
  const word = new Int32Array(frames).fill(-1);
  const syllable = new Int16Array(frames).fill(-1);
  const talking = new Uint8Array(frames);
  const byPriority = plan.segments.map((s, i) => ({s, i})).sort((a, b) => PRIORITY[a.s.kind] - PRIORITY[b.s.kind] || a.i - b.i);
  for (const {s} of byPriority) {
    const f0 = Math.max(0, Math.ceil(frameAt(s.from)) - from);
    const f1 = Math.min(frames - 1, Math.ceil(frameAt(s.to)) - 1 - from);
    for (let f = f0; f <= f1; f++) {
      kind[f] = PRIORITY[s.kind];
      vis[f] = VISEME_INDEX[s.viseme];
      if (s.kind !== 'rest') word[f] = s.word;
      if (s.syl !== undefined) syllable[f] = s.syl;
      else if (s.kind === 'rest' || s.kind === 'link') syllable[f] = -1;
    }
  }
  for (const ph of plan.phrases) {
    const f0 = Math.max(0, Math.ceil(frameAt(ph.from)) - from);
    const f1 = Math.min(frames - 1, Math.ceil(frameAt(ph.to)) - 1 - from);
    for (let f = f0; f <= f1; f++) talking[f] = 1;
  }

  // the opening the keys ask for, eased between them
  const keys = plan.keys;
  const want = new Float64Array(frames);
  let k = 0;
  for (let f = 0; f < frames; f++) {
    const t = timeOf(f + from);
    while (k + 1 < keys.length && keys[k + 1]!.t <= t) k++;
    const a = keys[k]!;
    const b = keys[k + 1];
    if (t <= keys[0]!.t || !b) want[f] = t <= keys[0]!.t ? 0 : t >= a.t && !b ? 0 : a.v;
    else want[f] = a.v + (b.v - a.v) * inOutSine(b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1);
  }

  // with the take's loudness: how silent, and how plainly voiced, the sound each frame stands for is
  const levels = o.levels ?? null;
  const quiet = new Float64Array(frames);
  const voiced = new Float64Array(frames);
  const sounding = new Float64Array(frames);
  const tail = new Uint8Array(frames);
  const shut = new Uint8Array(frames);
  if (levels) {
    // a phrase's last word may sound on past its estimated end: the frames just after it follow the voice
    for (const ph of plan.phrases) {
      const f0 = Math.max(0, Math.ceil(frameAt(ph.to)) - from);
      const f1 = Math.min(frames - 1, Math.ceil(frameAt(ph.to + TAIL)) - from);
      for (let f = f0; f <= f1; f++) if (!talking[f]) tail[f] = 1;
    }
    const ahead = Math.round(lead);
    const at = (i: number): number => (i >= 0 && i < levels.length && Number.isFinite(levels[i]!) ? levels[i]! : -120);
    for (let f = 0; f < frames; f++) {
      const db = at(f + from + ahead);
      quiet[f] = Math.min(1, Math.max(0, (QUIET_DB - db) / 10));
      voiced[f] = Math.min(1, Math.max(0, (db - VOICED_DB) / 10));
      sounding[f] = Math.min(1, Math.max(0, (db - SOUNDING_DB) / 10));
      // louder syllables open further; a fading tail closes with the voice
      const loud = Math.min(1, Math.max(0, (db + 50) / 25));
      if (talking[f]) want[f] = want[f]! * (0.55 + 0.45 * loud);
      else want[f] = Math.max(want[f]!, (tail[f] ? 0.3 * sounding[f]! : 0.35 * voiced[f]!));
    }
    // a run of SHUT_FRAMES or more frames at or below SHUT_DB is silence: the mouth is shut through it
    for (let f = 0; f < frames; ) {
      if (at(f + from + ahead) > SHUT_DB) {
        f++;
        continue;
      }
      let g = f;
      while (g < frames && at(g + from + ahead) <= SHUT_DB) g++;
      if (g - f >= SHUT_FRAMES) for (let h = f; h < g; h++) shut[h] = 1;
      f = g;
    }
  }

  // Every m, b and p closes the lips, if only for the fewest frames a shape is held: the frame of its closure is
  // closed. With the take's loudness the closure lands where the voice dips (a stop's silence, an m's quieter hum)
  // within CLOSURE_REACH frames of where the word's timing puts it, the nearer dip preferred; without a dip there,
  // or without the loudness, it stays where the timing puts it.
  const closed = new Uint8Array(frames);
  let lastClosed = -Infinity;
  for (const c of plan.closures) {
    const fc = frameAt(c.t) - from;
    let g = Math.round(fc);
    if (levels) {
      const ahead = Math.round(lead);
      const at = (i: number): number => (i >= 0 && i < levels.length && Number.isFinite(levels[i]!) ? levels[i]! : -120);
      const lo = Math.max(0, Math.floor(fc) - CLOSURE_REACH);
      const hi = Math.min(frames - 1, Math.ceil(fc) + CLOSURE_REACH);
      let top = -Infinity;
      for (let h = lo; h <= hi; h++) top = Math.max(top, at(h + from + ahead));
      let best = Infinity;
      for (let h = lo; h <= hi; h++) {
        const db = at(h + from + ahead);
        const dip = db <= at(h - 1 + from + ahead) && db <= at(h + 1 + from + ahead) && top - db >= CLOSURE_DIP_DB;
        if (!dip) continue;
        const score = db + CLOSURE_DB_PER_FRAME * Math.abs(h - fc);
        if (score < best) [best, g] = [score, h];
      }
    }
    // two on the same frame are one; two a few frames apart close the lips through both
    if (g < 0 || g >= frames || g === lastClosed) continue;
    closed[g] = 1;
    lastClosed = g;
    kind[g] = PRIORITY.closure;
    vis[g] = VISEME_INDEX.MBP;
    if (word[g]! < 0) word[g] = c.word;
  }

  // the jaw: an opening is lifted toward wide (0.3 shows as about 0.44, 0.45 as about 0.6), so that every syllable
  // reads on a phone; nothing that was shut opens, and the order of openings is kept
  for (let f = 0; f < frames; f++) want[f] = jaw(want[f]!);

  // each frame's cost for each shape
  const S = LIP_SHAPES.length;
  const cost = new Float64Array(frames * S);
  for (let f = 0; f < frames; f++) {
    const kd = kind[f]!;
    const v = VISEMES[vis[f]!]!;
    const rest = kd < 0 || kd === PRIORITY.rest;
    const target = rest ? SHAPE_INDEX.half : SHAPE_INDEX[SHAPE_OF[v]];
    const w = Math.min(1, Math.max(0, want[f]!));
    const q = quiet[f]!;
    const vo = voiced[f]!;
    const so = tail[f] ? sounding[f]! : vo;
    for (let s = 0; s < S; s++) {
      let c: number;
      if (rest) c = s === 0 ? 1.5 * so : 4 - 3.5 * so + 0.5 * so * UNLIKE[target]![s]!;
      else if (kd === PRIORITY.closure) c = s === 0 ? 0 : 2.5;
      else if (kd === PRIORITY.fv) c = s === 0 ? 0.6 : s === target ? 0 : 1;
      else if (kd === PRIORITY.link) c = s === 0 ? 0.3 + 2 * w + 2 * sounding[f]! : 0.5 * UNLIKE[target]![s]!;
      else c = s === 0 ? 0.4 + 3 * w + 2 * sounding[f]! : UNLIKE[target]![s]!;
      if (s !== 0) c += 3 * q + (shut[f] ? 100 : 0) + (closed[f] ? 40 : 0);
      cost[f * S + s] = c;
    }
  }
  const shape = chooseShapes(cost, frames, minRun);

  // the opening: shut when closed, never below MIN_OPEN when open, and at most MAX_STEP a frame either way
  const open = new Float32Array(frames);
  const raw = new Float64Array(frames);
  for (let f = 0; f < frames; f++) raw[f] = shape[f] === 0 ? 0 : Math.max(MIN_OPEN, Math.min(1, want[f]!));
  for (let f = 1; f < frames; f++) raw[f] = Math.min(raw[f]!, raw[f - 1]! + MAX_STEP);
  for (let f = frames - 2; f >= 0; f--) raw[f] = Math.min(raw[f]!, raw[f + 1]! + MAX_STEP);
  for (let f = 0; f < frames; f++) open[f] = shape[f] === 0 ? 0 : Math.max(MIN_OPEN, raw[f]!);

  // the sound a frame stands for: an open shape over a closure (or a closed one over a vowel) says what it shows,
  // and a run of closed frames held for an m, b or p is that closure from its first frame to its last
  const viseme = new Uint8Array(frames);
  for (let f = 0; f < frames; f++) {
    const v = VISEMES[vis[f]!]!;
    const shown = LIP_SHAPES[shape[f]!]!;
    if (shown === 'closed') viseme[f] = VISEME_INDEX[v === 'MBP' ? 'MBP' : 'rest'];
    else viseme[f] = SHAPE_OF[v] === shown ? vis[f]! : VISEME_INDEX[shown === 'open' ? 'AA' : shown === 'oo' ? 'OO' : shown === 'ee' ? 'EE' : v === 'FV' ? 'FV' : 'EH'];
  }
  for (let f = 0; f < frames; ) {
    if (shape[f] !== 0) {
      f++;
      continue;
    }
    let g = f;
    let closure = false;
    while (g < frames && shape[g] === 0) {
      if (viseme[g] === VISEME_INDEX.MBP) closure = true;
      g++;
    }
    // only the frames of the run inside speech: a pause after it stays rest
    if (closure) for (let h = f; h < g; h++) if (talking[h] || kind[h] === PRIORITY.closure || (h > f && viseme[h - 1] === VISEME_INDEX.MBP && kind[h]! !== PRIORITY.rest)) viseme[h] = VISEME_INDEX.MBP;
    f = g;
  }

  // a mouth that is open is talking, also where the voice runs on past a phrase's estimated end
  for (let f = 0; f < frames; f++) if (shape[f] !== 0) talking[f] = 1;

  const phrases: Phrase[] = plan.phrases.map((ph) => ({
    from: Math.ceil(frameAt(ph.from)),
    to: Math.ceil(frameAt(ph.to)) - 1,
    first: ph.first,
    last: ph.last,
    question: spoken[ph.last]!.mark === '?',
  }));
  const stressed = spoken.map((w, i) => ({...w, stressAt: plan.stress.get(i) ?? w.start}));
  const sentences: Sentence[] = [];
  for (let i = 0, first = 0; i < stressed.length; i++) {
    const mark = stressed[i]!.mark;
    const end = mark === '?' ? '?' : mark === '!' ? '!' : mark && '.…।॥'.includes(mark) ? '.' : null;
    if (!end && i + 1 < stressed.length) continue;
    sentences.push({from: Math.ceil(frameAt(stressed[first]!.start)), to: Math.ceil(frameAt(stressed[i]!.spokenEnd)) - 1, first, last: i, end});
    first = i + 1;
  }
  return {fps, minRun, lead, late, words: stressed, phrases, sentences, from, open, shape, viseme, word, syllable, talking};
}

/** The mouth at a video frame. Frames outside the track are closed. Fractional frames read the frame they fall in. */
export function mouthAt(track: MouthTrack, frame: number): Mouth {
  const i = Math.floor(frame) - track.from;
  if (!(i >= 0 && i < track.shape.length)) return {shape: 'closed', open: 0, viseme: 'rest', toward: null, word: null, syllable: null, talking: false};
  const shape = LIP_SHAPES[track.shape[i]!]!;
  let toward: Mouth['toward'] = null;
  if (shape !== 'closed') {
    const next = i + 1 < track.shape.length ? track.shape[i + 1]! : 0;
    const prev = i > 0 ? track.shape[i - 1]! : 0;
    if (next !== 0 && next !== track.shape[i]) toward = {shape: LIP_SHAPES[next]!, weight: 1 / 3};
    else if (prev !== 0 && prev !== track.shape[i]) toward = {shape: LIP_SHAPES[prev]!, weight: 1 / 3};
  }
  const word = track.word[i]!;
  const syllable = track.syllable[i]!;
  return {shape, open: track.open[i]!, viseme: VISEMES[track.viseme[i]!]!, toward, word: word >= 0 ? word : null, syllable: word >= 0 && syllable >= 0 ? syllable : null,
    talking: track.talking[i] === 1};
}

/** The frame whose mouth shows the words' moment `seconds` (a stressed onset, a word's start): a frame ahead of the sound. */
export function mouthFrame(track: Pick<MouthTrack, 'fps' | 'lead' | 'late'>, seconds: number): number {
  return Math.ceil((seconds - track.late) * track.fps - 0.5 - track.lead);
}

// ------------------------------------------------------------------------------------------------ loudness

/** The quietest level kept, in dBFS; anything quieter is taken as this (digital silence included). */
export const FLOOR_DB = -90;
const LEVEL_STEP = 1.5;
const LEVEL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * The loudness of a voice track in dBFS for each video frame: the root mean square of the samples heard during the
 * frame (frame i covers i / fps to (i + 1) / fps). Pure arithmetic, for the pipeline to run on the voice track it
 * has just laid out (src/tts/take.ts already decodes the take for its cuts).
 */
export function levelsOf(samples: ArrayLike<number>, sampleRate: number, fps = DEFAULTS.fps): Float32Array {
  const hop = sampleRate / fps;
  const frames = Math.ceil(samples.length / hop);
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const a = Math.round(f * hop);
    const b = Math.min(samples.length, Math.round((f + 1) * hop));
    let sum = 0;
    for (let i = a; i < b; i++) sum += samples[i]! * samples[i]!;
    const rms = b > a ? Math.sqrt(sum / (b - a)) : 0;
    out[f] = Math.max(FLOOR_DB, rms > 0 ? 20 * Math.log10(rms) : FLOOR_DB);
  }
  return out;
}

/** Levels as text for the props: one character a frame, in steps of 1.5 dB from FLOOR_DB to 0 (about 5 KB for a
 *  three-minute Short). */
export function encodeLevels(levels: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < levels.length; i++) {
    const db = Number.isFinite(levels[i]!) ? levels[i]! : FLOOR_DB;
    const k = Math.round((Math.min(0, Math.max(FLOOR_DB, db)) - FLOOR_DB) / LEVEL_STEP);
    out += LEVEL_CHARS[Math.min(LEVEL_CHARS.length - 1, k)];
  }
  return out;
}

/** The levels `encodeLevels` wrote, within 0.75 dB. A character it never writes reads as FLOOR_DB. */
export function decodeLevels(text: string): Float32Array {
  const out = new Float32Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const k = LEVEL_CHARS.indexOf(text[i]!);
    out[i] = k < 0 ? FLOOR_DB : FLOOR_DB + k * LEVEL_STEP;
  }
  return out;
}
