/**
 * Narration text with inline cue markers and delivery tags.
 *
 *   "Every request first hits the {lb}load balancer, which {fan}spreads them out."
 *   "[thoughtful] Order forty two came back in two seconds. [pause] Where... did those seconds go?"
 *
 * The markers are never spoken. `parseNarration` strips them and records where each one sits in the spoken text, so
 * the voice module can turn "the character after {lb}" into a timestamp.
 *
 * A delivery tag is a word in square brackets that tells the voice how to say what follows (`DELIVERY_TAGS`): the
 * voice model the channel records with, eleven_v4, reads audio tags such as [curious] or [pause] as directions and
 * says nothing of them (ElevenLabs: Eleven v4, like v3, takes no SSML break; pauses come from audio tags and from
 * punctuation). So a narration has two texts. What is spoken (`text`) has no tag: captions, the spoken fingerprint of a
 * handed-over video, the character counts and every cue are of it, and nothing of a tag is ever drawn. What the voice is
 * sent (`request`) keeps every tag where it was written; `requestAt` says where each spoken character is in it, which
 * is how a take's alignment, which covers every character of the request, tags included, is read back. A tag never
 * moves a cue: a marker points at the spoken character after it, whatever tags are in between. Ellipses and every
 * other punctuation mark are spoken text, and stay as written in both.
 *
 * Offsets are Unicode code points (not UTF-16 units), which is what text-to-speech character alignments are indexed
 * by. No Node APIs: this is bundled into the browser.
 */

/** A cue marker or a word in square brackets, whichever comes first. A bracket's content may hold anything but another bracket. */
const TOKEN = /\{([a-z][a-z0-9_-]{0,23})\}|\[([^[\]]*)\]/g;

/**
 * The delivery tags a narration may use, each with what it does, and for a pause, the seconds the estimate gives it
 * (src/core/timing.ts). They are ElevenLabs' audio tags for eleven_v4 (its guide to v3 and v4 prompting): pauses come
 * from [pause] and [long pause] and from punctuation, and emotion and delivery tags such as [curious], [thoughtful],
 * [excited] and [warmly] steer how a line is read; too many tags in one request can make the voice unstable, which is
 * why `validate` warns of more than a few (src/core/validate.ts). The list is kept short on purpose: the tags of a
 * teacher's voice, no sound effects, no accents and no laughter.
 *
 * The seconds of a pause are what the owner's English clone took on 15 December 2026, in a take of video 1's hook and
 * ending recorded with these tags (tests/fixtures/tts/align_c.json, and a take of the ending alone): [pause] about 0.3
 * to 0.6 s more than the break a full stop already makes, and [long pause] about 1.1 s. The estimate gives them 0.5
 * and 1.1 s, in this one place.
 */
export const DELIVERY_TAGS = {
  pause: {does: 'a short pause, before a reveal or after a question', pauseSeconds: 0.5},
  'long pause': {does: 'a long pause, where a question is left hanging', pauseSeconds: 1.1},
  curious: {does: 'a curious, wondering read: a question the viewer should want answered'},
  thoughtful: {does: 'a slower, reflective read: a result looked back on'},
  excited: {does: 'a brighter, quicker read: the moment the fix works'},
  warmly: {does: 'a warm read: thanks, and the ask to subscribe'},
  calm: {does: 'an even, settled read: after a turn, back to the plain explanation'},
  serious: {does: 'a grave read: what breaks, or what is unsafe'},
} as const satisfies Record<string, {does: string; pauseSeconds?: number}>;

export type DeliveryTag = keyof typeof DELIVERY_TAGS;

/** Every delivery tag, as a writer types it: "[pause]", "[long pause]", ... */
export const DELIVERY_TAG_NAMES = Object.keys(DELIVERY_TAGS) as DeliveryTag[];

export const isDeliveryTag = (name: string): name is DeliveryTag => Object.hasOwn(DELIVERY_TAGS, name);

/** The seconds of silence a tag asks for: 0 for a tag that only says how to read. */
export const pauseSecondsOf = (name: string): number => (isDeliveryTag(name) ? ((DELIVERY_TAGS[name] as {pauseSeconds?: number}).pauseSeconds ?? 0) : 0);

/** A delivery tag where a narration has it. */
export type NarrationTag = {
  /** What is between the brackets, as written: "pause", "long pause". */
  name: string;
  /** Code point offset in the spoken text of the first spoken character after it: the spoken text's length for one at the end. */
  at: number;
  /** Code point offset of its opening bracket in the text sent to the voice (`request`). */
  request: number;
};

/** What is wrong with a narration's delivery tags. Each is an error of the narration (src/core/validate.ts). */
export type TagProblem =
  /** A word in brackets that is not a delivery tag, such as "[laughs]", "[Pause]" or "[the next topic]". */
  | {kind: 'unknown'; tag: string}
  /** A tag written inside a cue marker ("{lb[pause]}"), or a cue marker inside a tag ("[pa{x}use]"). */
  | {kind: 'in-marker'; tag: string}
  /** A tag with no space on either side, so that the words on both sides of it run together ("know[pause]ledge"). */
  | {kind: 'joins'; tag: string; said: string}
  /** A bracket that opens or closes no tag. */
  | {kind: 'unclosed'; fragment: string};

export type ParsedNarration = {
  /** Spoken text: markers and delivery tags removed, whitespace collapsed. */
  text: string;
  /** Cue id -> code point offset of the first spoken character after the marker. */
  cues: Record<string, number>;
  /** Cue ids in the order they appear. */
  order: string[];
  /** Cue ids that appear more than once (an authoring error). */
  duplicates: string[];
  /** Curly-brace fragments that are not valid cue markers (an authoring error). */
  malformed: string[];
  /**
   * What the voice is sent: the text with its delivery tags where they were written, markers removed, whitespace
   * collapsed. The spoken text itself when the narration has no tag.
   */
  request: string;
  /**
   * For each code point of the spoken text, its code point offset in `request`, and one more entry, the length of
   * `request`, for the end. Each offset is its own index when the narration has no tag.
   */
  requestAt: number[];
  /** The delivery tags, in the order they are written. */
  tags: NarrationTag[];
  /** What is wrong with them (an authoring error). */
  tagProblems: TagProblem[];
};

const isSpace = (ch: string): boolean => /\s/u.test(ch);

export function parseNarration(raw: string): ParsedNarration {
  const out: string[] = [];
  const request: string[] = [];
  const requestAt: number[] = [];
  const cues: Record<string, number> = {};
  const order: string[] = [];
  const duplicates: string[] = [];
  const tags: NarrationTag[] = [];
  const tagProblems: TagProblem[] = [];
  /** The tags written in or around a cue marker, which are said to be there and nothing more. */
  const inMarker = new Set<NarrationTag>();
  let pending: string[] = [];
  let pendingTags: NarrationTag[] = [];

  const push = (segment: string): void => {
    for (const ch of Array.from(segment)) {
      if (isSpace(ch)) {
        if (out.length > 0 && out[out.length - 1] !== ' ') {
          out.push(' ');
          requestAt.push(request.length);
        }
        if (request.length > 0 && request[request.length - 1] !== ' ') request.push(' ');
        continue;
      }
      for (const id of pending) cues[id] = out.length;
      for (const tag of pendingTags) tag.at = out.length;
      pending = [];
      pendingTags = [];
      out.push(ch);
      requestAt.push(request.length);
      request.push(ch);
    }
  };

  let last = 0;
  for (const match of raw.matchAll(TOKEN)) {
    push(raw.slice(last, match.index));
    last = match.index + match[0].length;
    const [whole, id, tag] = match;
    if (id !== undefined) {
      if (order.includes(id)) {
        if (!duplicates.includes(id)) duplicates.push(id);
        continue;
      }
      order.push(id);
      pending.push(id);
      continue;
    }
    // A delivery tag: sent to the voice as it is written, and never spoken.
    const name = tag!;
    // Inside a marker: a brace in the tag, or a brace opened just before it, with no space between, that nothing closed.
    const before = raw.slice(0, match.index);
    const open = before.lastIndexOf('{');
    const found: NarrationTag = {name, at: -1, request: request.length};
    if (/[{}]/u.test(name) || (open > before.lastIndexOf('}') && !/\s/u.test(before.slice(open)))) {
      tagProblems.push({kind: 'in-marker', tag: whole});
      inMarker.add(found);
    } else if (!isDeliveryTag(name)) tagProblems.push({kind: 'unknown', tag: whole});
    tags.push(found);
    pendingTags.push(found);
    request.push(...Array.from(whole));
  }
  push(raw.slice(last));

  while (out.length > 0 && out[out.length - 1] === ' ') {
    out.pop();
    requestAt.pop();
  }
  while (request.length > 0 && request[request.length - 1] === ' ') request.pop();
  // Markers and tags with nothing spoken after them point at the end of the text.
  for (const id of pending) cues[id] = out.length;
  for (const tag of pendingTags) tag.at = out.length;
  requestAt.push(request.length);

  // A run of tags written with no space on either side of it runs the words around it together.
  for (let first = 0; first < tags.length; ) {
    let end = first;
    const close = (index: number): number => tags[index]!.request + Array.from(`[${tags[index]!.name}]`).length;
    while (end + 1 < tags.length && tags[end + 1]!.request === close(end)) end++;
    const left = request[tags[first]!.request - 1];
    const right = request[close(end)];
    const said = tags.slice(first, end + 1).some((each) => inMarker.has(each));
    if (!said && left !== undefined && right !== undefined && left !== ' ' && right !== ' ') {
      const from = request.lastIndexOf(' ', tags[first]!.request) + 1;
      const to = request.indexOf(' ', close(end));
      tagProblems.push({kind: 'joins', tag: `[${tags[first]!.name}]`, said: request.slice(from, to < 0 ? request.length : to).join('')});
    }
    first = end + 1;
  }

  const text = out.join('');
  const malformed = text.match(/\{[^}]*\}?|\}/g) ?? [];
  for (const fragment of text.match(/\[[^\]]*\]?|\]/g) ?? []) tagProblems.push({kind: 'unclosed', fragment});
  return {text, cues, order, duplicates, malformed, request: request.join(''), requestAt, tags, tagProblems};
}

/** Seconds of silence the pause tags of a narration ask for: those before its first word, those after its last, and those in between. */
export function tagPauses(parsed: Pick<ParsedNarration, 'text' | 'tags'>): {before: number; within: number; after: number} {
  const length = codePointLength(parsed.text);
  const pauses = {before: 0, within: 0, after: 0};
  for (const tag of parsed.tags) {
    const seconds = pauseSecondsOf(tag.name);
    if (seconds === 0) continue;
    if (tag.at <= 0) pauses.before += seconds;
    else if (tag.at >= length) pauses.after += seconds;
    else pauses.within += seconds;
  }
  return pauses;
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
