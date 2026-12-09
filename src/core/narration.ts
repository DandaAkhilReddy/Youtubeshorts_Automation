/**
 * Narration text with inline cue markers.
 *
 *   "Every request first hits the {lb}load balancer, which {fan}spreads them out."
 *
 * The markers are never spoken. `parseNarration` strips them and records where
 * each one sits in the spoken text, so the voice module can turn "the character
 * after {lb}" into a timestamp.
 *
 * Offsets are Unicode code points (not UTF-16 units), which is what text-to-speech
 * character alignments are indexed by.
 */

const CUE_MARKER = /\{([a-z][a-z0-9_-]{0,23})\}/g;

export type ParsedNarration = {
  /** Spoken text: markers removed, whitespace collapsed. */
  text: string;
  /** Cue id -> code point offset of the first spoken character after the marker. */
  cues: Record<string, number>;
  /** Cue ids in the order they appear. */
  order: string[];
  /** Cue ids that appear more than once (an authoring error). */
  duplicates: string[];
  /** Curly-brace fragments that are not valid cue markers (an authoring error). */
  malformed: string[];
};

const isSpace = (ch: string): boolean => /\s/u.test(ch);

export function parseNarration(raw: string): ParsedNarration {
  const out: string[] = [];
  const cues: Record<string, number> = {};
  const order: string[] = [];
  const duplicates: string[] = [];
  let pending: string[] = [];

  const push = (segment: string): void => {
    for (const ch of Array.from(segment)) {
      if (isSpace(ch)) {
        if (out.length > 0 && out[out.length - 1] !== ' ') out.push(' ');
        continue;
      }
      for (const id of pending) cues[id] = out.length;
      pending = [];
      out.push(ch);
    }
  };

  let last = 0;
  for (const match of raw.matchAll(CUE_MARKER)) {
    const id = match[1]!;
    push(raw.slice(last, match.index));
    last = match.index + match[0].length;
    if (order.includes(id)) {
      if (!duplicates.includes(id)) duplicates.push(id);
      continue;
    }
    order.push(id);
    pending.push(id);
  }
  push(raw.slice(last));

  while (out.length > 0 && out[out.length - 1] === ' ') out.pop();
  // Markers with nothing after them point at the end of the text.
  for (const id of pending) cues[id] = out.length;

  const text = out.join('');
  const malformed = text.match(/\{[^}]*\}?|\}/g) ?? [];
  return {text, cues, order, duplicates, malformed};
}

/** Number of Unicode code points. */
export const codePointLength = (text: string): number => Array.from(text).length;

export type TextWord = {text: string; start: number; end: number};

/** Whitespace-delimited words with code point offsets (`end` is exclusive). */
export function splitWords(text: string): TextWord[] {
  const words: TextWord[] = [];
  const chars = Array.from(text);
  let start = -1;
  for (let i = 0; i <= chars.length; i++) {
    const ch = chars[i];
    const boundary = ch === undefined || isSpace(ch);
    if (!boundary && start < 0) start = i;
    if (boundary && start >= 0) {
      words.push({text: chars.slice(start, i).join(''), start, end: i});
      start = -1;
    }
  }
  return words;
}
