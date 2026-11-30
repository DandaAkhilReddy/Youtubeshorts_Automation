/**
 * A real caption track (SubRip) built from the voice timing. It is uploaded to
 * YouTube as the video's subtitles, so viewers can switch captions on without
 * anything being drawn over the diagram.
 */
import {DURATION_SECONDS} from './constants';
import type {Language} from './languages';
import {captionWords} from './resolve';
import type {TimedWord, VoiceTiming} from './timing';

const MAX_CUE_CHARS = 42;
const MAX_CUE_SECONDS = 4.5;
const MIN_CUE_SECONDS = 0.7;

const stamp = (seconds: number): string => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
};

export type SrtCue = {start: number; end: number; text: string};

const wordSet = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/u).filter((word) => word !== ''));

/**
 * Words a phrase starts with: articles and other determiners, prepositions, conjunctions, subject pronouns and
 * auxiliaries ("the host", "on the same machine", "and add more servers", "they come back", "is called"). A cut before
 * one falls where a reader would pause; a cue that ends on one breaks the phrase it starts. "It" and "you" are not
 * among them: as often as not they end a phrase ("use it", "shows you").
 */
const OPENS_PHRASE: Partial<Record<Language, ReadonlySet<string>>> = {
  en: wordSet(`
    a an the this that these those my your his her its our their every each some any no another both either neither such
    to of in on at for with from by into onto over under through between without within about against across after before
    behind like per via around among upon than as plus minus versus inside outside during including unlike beyond along near
    toward towards
    and but or nor so yet because which who whom whose where when while if unless until since although though whether
    how why what
    i we he she they there
    is are was were be been being am do does did has have had can cannot could will would shall should may might must`),
  hi: wordSet('और या कि जो तो लेकिन क्योंकि अगर जब'),
  te: wordSet('కానీ లేదా అంటే ఎందుకంటే'),
};

/**
 * Words that belong with the word after them without starting a phrase, so that a cue does not end on one either:
 * quantities and the adverbs and negations that come before what they qualify ("two more / entries", "can never /
 * overwrite", "the first / request"), and the Hindi genitive ("का / एक client").
 */
const LEANS_ON_NEXT: Partial<Record<Language, ReadonlySet<string>>> = {
  en: wordSet(`
    all most many much few several more less first
    not never always often still just only also even already simply really very almost nearly exactly far
    don't doesn't didn't isn't aren't wasn't weren't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't`),
  hi: wordSet('का की के'),
};

/**
 * Words that belong with the word before them, so that a cue does not start with one: Hindi postpositions and
 * auxiliaries ("app / से", "बनाता / है"), and the Telugu case endings written apart after an English word
 * ("app / కి"). A cut after one falls where a phrase ends.
 */
const LEANS_ON_PREVIOUS: Partial<Record<Language, ReadonlySet<string>>> = {
  hi: wordSet('का की के को में से पर ने तक लिए है हैं था थे थी हो भी ही'),
  te: wordSet('కి కు లో ని ను తో తోనే మీద మీదే నుంచి కోసం గా లాగా ద్వారా కూడా'),
};

/** A word that ends a clause: with a comma, a semicolon or a colon, or a dash typed after it. */
const CLAUSE_END = /[,;:–—-]$/u;
const SENTENCE_END = /[.?!।]$/u;

/** A word as the lists above hold it: in lower case, without the punctuation around it. The signs of its letters stay. */
const bare = (text: string): string => text.toLowerCase().replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
const listed = (lists: Partial<Record<Language, ReadonlySet<string>>>, word: TimedWord, language: Language): boolean => lists[language]?.has(bare(word.text)) ?? false;

/**
 * What a sentence cut into cues costs: the lower, the more naturally it reads. A cut at the end of a clause is best,
 * then one where a phrase begins or ends, then one between two other words; a cue that ends on a word leaning on the
 * next one, or starts with one leaning on the one before, breaks a phrase in two. A lone word reads badly, and so does
 * a scrap of a clause on its own: in English a cue of one or two words that starts or ends inside a clause ("spread /
 * their data.", "Every write / to a replicated database"; in Hindi and Telugu the verb comes last, and a cue of a verb
 * and its auxiliary, "भेजता है।", is a phrase of its own), or a clause cut so that one or two of its words stand apart
 * from the rest ("nothing; it replies / with a tool call"). Each cue costs a little, so that a sentence is cut into
 * one more cue than it needs only to avoid a bad cut, and so do cues of very different lengths.
 */
const COST = {cue: 2, clause: 0, phrase: 2, other: 5, broken: 12, lone: 6, fragment: 4, stranded: 4, uneven: 1 / 300} as const;

/** What it costs to end a cue after `before` and start the next one with `after`. */
function cutCost(before: TimedWord, after: TimedWord, language: Language): number {
  if (CLAUSE_END.test(before.text)) return COST.clause;
  if (listed(OPENS_PHRASE, before, language) || listed(LEANS_ON_NEXT, before, language) || listed(LEANS_ON_PREVIOUS, after, language)) return COST.broken;
  return listed(OPENS_PHRASE, after, language) || listed(LEANS_ON_PREVIOUS, before, language) ? COST.phrase : COST.other;
}

/**
 * One sentence as cues: the whole sentence when it fits in one, and otherwise cut where a reader would pause (`COST`),
 * into as few cues as it fits in or one more, whichever reads better. A cue holds at most `MAX_CUE_CHARS` characters
 * and is said within `MAX_CUE_SECONDS`, unless it is a single word longer than that.
 */
function cutSentence(units: readonly TimedWord[], language: Language): TimedWord[][] {
  const n = units.length;
  // Characters of units [from, to) with the spaces between them: before[to] - before[from] - 1.
  const before = [0];
  for (const unit of units) before.push(before[before.length - 1]! + Array.from(unit.text).length + 1);
  const length = (from: number, to: number): number => before[to]! - before[from]! - 1;
  const fits = (from: number, to: number): boolean => to - from === 1 || (length(from, to) <= MAX_CUE_CHARS && units[to - 1]!.end - units[from]!.start <= MAX_CUE_SECONDS);
  if (fits(0, n)) return [[...units]];

  const endsClause = (at: number): boolean => CLAUSE_END.test(units[at]!.text);
  /** What the cue of units [from, to) costs in a sentence cut into `count` cues, apart from the cut before it. */
  const cueCost = (from: number, to: number, count: number): number => {
    let cost = COST.cue + COST.uneven * (length(from, to) - (length(0, n) - (count - 1)) / count) ** 2;
    if (to - from === 1) cost += COST.lone;
    const midClause = to < n && !endsClause(to - 1);
    if (language === 'en' && to - from <= 2 && (midClause || (from > 0 && !endsClause(from - 1)))) cost += COST.fragment;
    // A clause cut so that one or two of its words stand at the end of this cue ("nothing; it replies / with a tool
    // call") or at the start of the next ("on the same / machine, the CPU", "copies that survive / a crash, and").
    if (midClause && [to - 2, to - 3].some((at) => at >= from && endsClause(at))) cost += COST.stranded;
    if (midClause && [to, to + 1].some((at) => at < n - 1 && endsClause(at))) cost += COST.stranded;
    return cost;
  };

  // The fewest cues the sentence fits in: as many words in each as fit, in turn.
  let fewest = 0;
  for (let from = 0; from < n; fewest++) {
    let to = from + 1;
    while (to < n && fits(from, to + 1)) to++;
    from = to;
  }
  let best: {cost: number; starts: number[]} | null = null;
  for (let count = fewest; count <= Math.min(n, fewest + 1); count++) {
    // cost[m][to]: the least the first `to` units cost as m cues; start[m][to]: where the last of those cues starts.
    const cost = Array.from({length: count + 1}, () => new Array<number>(n + 1).fill(Infinity));
    const start = Array.from({length: count + 1}, () => new Array<number>(n + 1).fill(0));
    cost[0]![0] = 0;
    for (let m = 1; m <= count; m++) {
      for (let to = m; to <= n; to++) {
        for (let from = m - 1; from < to; from++) {
          if (cost[m - 1]![from] === Infinity || !fits(from, to)) continue;
          const total = cost[m - 1]![from]! + cueCost(from, to, count) + (from > 0 ? cutCost(units[from - 1]!, units[from]!, language) : 0);
          if (total < cost[m]![to]!) {
            cost[m]![to] = total;
            start[m]![to] = from;
          }
        }
      }
    }
    // On a tie, fewer cues.
    if (cost[count]![n] === Infinity || (best && cost[count]![n]! >= best.cost)) continue;
    const starts: number[] = [];
    for (let m = count, to = n; m > 0; to = start[m]![to]!, m--) starts.unshift(start[m]![to]!);
    best = {cost: cost[count]![n]!, starts};
  }
  const starts = best!.starts;
  return starts.map((from, index) => units.slice(from, starts[index + 1] ?? n));
}

/**
 * Group words into subtitle cues: a sentence at a time, cut where a reader would pause when it is too long for one
 * cue (`cutSentence`). A cue reads exactly as the narration was typed. Punctuation typed as a word of its own stays
 * in the cue of its word, as on the burned-in pages (captionWords), so no cue is a lone "।" or "...", but keeps its
 * space: "It works — until", "Reads & writes". A cue comes up when its first word is said.
 */
export function buildCues(timing: VoiceTiming): SrtCue[] {
  const cues: SrtCue[] = [];
  for (const scene of timing.scenes) {
    let sentence: TimedWord[] = [];
    const flush = (): void => {
      if (sentence.length === 0) return;
      for (const units of cutSentence(sentence, timing.language)) {
        cues.push({start: units[0]!.start, end: units[units.length - 1]!.end, text: units.map((unit) => unit.text).join(' ')});
      }
      sentence = [];
    };
    for (const unit of captionWords(scene.words, ' ')) {
      sentence.push(unit);
      if (SENTENCE_END.test(unit.text)) flush();
    }
    flush();
  }
  // Keep cues readable and never overlapping.
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    const limit = i + 1 < cues.length ? cues[i + 1]!.start : DURATION_SECONDS;
    cue.end = Math.min(Math.max(cue.end, cue.start + MIN_CUE_SECONDS), Math.max(limit, cue.start + 0.05));
  }
  return cues;
}

export function buildSrt(timing: VoiceTiming): string {
  return buildCues(timing)
    .map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`)
    .join('\n');
}
