/**
 * Turns a storyboard's YouTube block into a title, description and tag list
 * that the API will accept.
 *
 * The limits are the ones documented for the `videos` resource:
 *  - title: 100 characters, no "<" or ">"
 *  - description: 5000 BYTES of UTF-8, no "<" or ">". Devanagari and Telugu
 *    letters take three bytes each, so a Hindi or Telugu description runs out
 *    after roughly 1,660 letters.
 *  - tags: 500 characters for the whole list, where the commas between tags
 *    count and a tag containing a space costs two more (YouTube quotes it).
 */
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {chapterStamp} from '../core/lesson';
import type {Storyboard, YoutubeMeta} from '../core/storyboard';
import {DEFAULT_PERSONA} from '../tts/persona';

export const YOUTUBE_LIMITS = {
  titleChars: 100,
  descriptionBytes: 5000,
  tagChars: 500,
} as const;

export type VideoMetadata = {title: string; description: string; tags: string[]};

/** Used only if the storyboard's title, concept name and topic id are all unusable. */
const LAST_RESORT_TITLE = 'System design in 59 seconds';

const ELLIPSIS = '…';

/** Hashtags are a courtesy; they must never crowd the description itself out of its byte budget. */
const MAX_HASHTAG_BYTES = 400;

type Measure = (text: string) => number;

export const utf8Bytes: Measure = (text) => Buffer.byteLength(text, 'utf8');

/**
 * UTF-16 code units. The documentation says "characters" without defining them;
 * code units are the strictest reading, so a title that passes here passes
 * however YouTube counts.
 */
const codeUnits: Measure = (text) => text.length;

/** How many of the 500 tag characters a list uses, counted the way the API documents it. */
export function countTagCharacters(tags: readonly string[]): number {
  const separators = Math.max(0, tags.length - 1);
  return tags.reduce((sum, tag) => sum + tag.length + (/\s/u.test(tag) ? 2 : 0), separators);
}

// Without the u flag a surrogate pair would match as two halves; with it,
// \p{Cs} only ever matches a half that has lost its partner.
const LONE_SURROGATE = /\p{Cs}/gu;

/** The API rejects angle brackets outright; the single guillemets read the same and are allowed. */
const replaceAngleBrackets = (text: string): string => text.replace(/</g, '‹').replace(/>/g, '›');

const graphemes = new Intl.Segmenter(undefined, {granularity: 'grapheme'});

/**
 * The longest prefix that fits, cut between grapheme clusters. Cutting between
 * code units could split a surrogate pair, and cutting between code points could
 * strand a Telugu or Devanagari vowel sign without its consonant.
 */
function prefixThatFits(text: string, limit: number, measure: Measure): string {
  let kept = '';
  let used = 0;
  for (const {segment} of graphemes.segment(text)) {
    const size = measure(segment);
    if (used + size > limit) break;
    kept += segment;
    used += size;
  }
  if (kept.length > 0 || text.length === 0) return kept;
  // The very first cluster is larger than the whole limit (a letter buried
  // under a pile of combining marks). Keeping part of it beats keeping nothing.
  for (const point of text) {
    const size = measure(point);
    if (used + size > limit) break;
    kept += point;
    used += size;
  }
  return kept;
}

/** Shorten to the limit, ending on a word where one is close, and mark the cut. */
function shorten(text: string, limit: number, measure: Measure): string {
  if (measure(text) <= limit) return text;
  const room = limit - measure(ELLIPSIS);
  if (room <= 0) return prefixThatFits(text, limit, measure);
  const cut = prefixThatFits(text, room, measure);
  const lastGap = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'));
  // Only step back to a word boundary when it costs little; a title made of one
  // long word should keep as much of itself as fits.
  const base = lastGap >= cut.length * 0.6 ? cut.slice(0, lastGap) : cut;
  return `${base.replace(/[\s,;:|·\-–—]+$/u, '')}${ELLIPSIS}`;
}

/**
 * True when the text shows something. A title made only of zero-width
 * characters passes a length check and still appears blank on the channel.
 */
export const hasVisibleText = (text: string): boolean => /[\p{L}\p{N}\p{S}\p{P}]/u.test(text);

const cleanTitle = (raw: string): string => {
  const title = replaceAngleBrackets(raw.replace(LONE_SURROGATE, ''))
    .replace(/[\s\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .trim();
  return hasVisibleText(title) ? title : '';
};

const cleanDescription = (raw: string): string =>
  replaceAngleBrackets(raw.replace(LONE_SURROGATE, ''))
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[^\P{Cc}\n]/gu, '')
    .replace(/[ ]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const foldCase = (text: string): string => text.toLowerCase();

function cleanHashtags(raw: readonly string[], alreadyInText: string): string[] {
  const seen = new Set((alreadyInText.match(/#[^\s#]+/gu) ?? []).map(foldCase));
  const kept: string[] = [];
  let bytes = 0;
  for (const entry of raw) {
    const word = entry.replace(LONE_SURROGATE, '').replace(/[\s#<>\p{Cc}]+/gu, '');
    if (word.length === 0) continue;
    const tag = `#${word}`;
    if (seen.has(foldCase(tag))) continue;
    const size = utf8Bytes(tag) + 1;
    if (bytes + size > MAX_HASHTAG_BYTES) continue;
    seen.add(foldCase(tag));
    kept.push(tag);
    bytes += size;
  }
  return kept;
}

function cleanTags(raw: readonly string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const entry of raw) {
    // A comma would split the tag in two on YouTube's side, and a quote would
    // collide with the quoting YouTube applies to tags that contain a space.
    const tag = entry
      .replace(LONE_SURROGATE, '')
      .replace(/[<>"]/g, '')
      .replace(/[,\s\p{Cc}]+/gu, ' ')
      .trim();
    if (tag.length === 0 || seen.has(foldCase(tag))) continue;
    // Skip a tag that does not fit rather than stopping, so one long tag does
    // not cost every shorter tag after it.
    if (countTagCharacters([...kept, tag]) > YOUTUBE_LIMITS.tagChars) continue;
    seen.add(foldCase(tag));
    kept.push(tag);
  }
  return kept;
}

export function buildVideoMetadata(
  storyboard: Storyboard,
  language: Language,
  options: {episode: number | null},
): VideoMetadata {
  const meta = storyboard.youtube[language];
  if (meta === undefined) {
    throw new Error(
      `Storyboard "${storyboard.topicId}" has no YouTube title and description for ${LANGUAGE_INFO[language].name}. ` +
        `Add a "youtube.${language}" block to content/storyboards/${storyboard.topicId}.json, or regenerate the storyboard with ${LANGUAGE_INFO[language].name} included.`,
    );
  }

  const title = shorten(
    cleanTitle(meta.title) || cleanTitle(storyboard.title) || cleanTitle(storyboard.topicId) || LAST_RESORT_TITLE,
    YOUTUBE_LIMITS.titleChars,
    codeUnits,
  );

  const body = cleanDescription(meta.description);
  const footerLines: string[] = [];
  const {episode} = options;
  if (episode !== null && Number.isInteger(episode) && episode > 0) footerLines.push(`Episode ${episode}`);
  const hashtags = cleanHashtags(meta.hashtags, body);
  if (hashtags.length > 0) footerLines.push(hashtags.join(' '));
  const footer = footerLines.join('\n');

  // The footer is kept whole and the body gives way: the hashtags are what
  // link the Short to its topic, and they are tiny next to the budget.
  const separator = '\n\n';
  const bodyBudget = YOUTUBE_LIMITS.descriptionBytes - (footer ? utf8Bytes(footer) + utf8Bytes(separator) : 0);
  const description = [shorten(body, bodyBudget, utf8Bytes), footer].filter((part) => part.length > 0).join(separator);

  return {title, description, tags: withPersonaTag(cleanTags(meta.tags), personaTag(storyboard, language))};
}

/**
 * The tag that records which narrator persona spoke a video, for analytics:
 * the Data API returns a video's tags, so the persona of every upload can be
 * read back from the channel itself and set against its views. Viewers do not
 * see tags, and the title is left alone. Null for the default narrator.
 */
export function personaTag(storyboard: Pick<Storyboard, 'persona'>, language: Language): string | null {
  const persona = storyboard.persona?.[language];
  return persona === undefined || persona === DEFAULT_PERSONA ? null : `persona-${persona}`;
}

/** The tags with the persona tag added last. It is the one tag analytics depend on, so storyboard tags make room for it. */
function withPersonaTag(tags: string[], tag: string | null): string[] {
  if (tag === null || tags.some((existing) => foldCase(existing) === foldCase(tag))) return tags;
  const kept = [...tags];
  while (kept.length > 0 && countTagCharacters([...kept, tag]) > YOUTUBE_LIMITS.tagChars) kept.pop();
  return [...kept, tag];
}

/**
 * Problems that would make YouTube reject the metadata. Empty when it is fine.
 * The uploader runs this before spending an upload call, because a rejected
 * request still counts against the daily quota.
 */
export function checkVideoMetadata(metadata: VideoMetadata): string[] {
  const problems: string[] = [];
  const {title, description, tags} = metadata;

  if (typeof title !== 'string' || !hasVisibleText(title)) {
    problems.push('the title is empty');
  } else {
    if (title.length > YOUTUBE_LIMITS.titleChars) {
      problems.push(`the title is ${title.length} characters; YouTube allows ${YOUTUBE_LIMITS.titleChars}`);
    }
    if (/[<>]/.test(title)) problems.push('the title contains "<" or ">", which YouTube does not allow');
  }

  if (typeof description !== 'string') {
    problems.push('the description is missing');
  } else {
    const bytes = utf8Bytes(description);
    if (bytes > YOUTUBE_LIMITS.descriptionBytes) {
      problems.push(
        `the description is ${bytes} bytes; YouTube allows ${YOUTUBE_LIMITS.descriptionBytes} (Hindi and Telugu letters take 3 bytes each)`,
      );
    }
    if (/[<>]/.test(description)) problems.push('the description contains "<" or ">", which YouTube does not allow');
  }

  if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string')) {
    problems.push('tags must be a list of strings');
  } else {
    const used = countTagCharacters(tags);
    if (used > YOUTUBE_LIMITS.tagChars) {
      problems.push(
        `the tags add up to ${used} characters; YouTube allows ${YOUTUBE_LIMITS.tagChars} (commas count, and a tag with a space costs 2 extra)`,
      );
    }
    if (tags.some((tag) => /[<>,]/.test(tag) || tag.trim().length === 0)) {
      problems.push('a tag is empty or contains "<", ">" or a comma');
    }
  }

  return problems;
}

/** A chapter of a lesson as its post text lists it: where it starts, in whole seconds of the video, and its title. */
export type LessonChapterMark = {seconds: number; title: string};

/** What the post text of a lesson is made from. */
export type LessonMetadataInput = {
  /** The lesson's title, and its own YouTube text when content/lessons.json gives one for the language. */
  title: string;
  youtube?: YoutubeMeta;
  /** Its chapters, in order, each with its Short's storyboard. The first starts at 0. */
  chapters: ReadonlyArray<LessonChapterMark & {storyboard: Pick<Storyboard, 'youtube' | 'persona'>}>;
  /** The episode number of each chapter's Short, where it has one. */
  episodes?: ReadonlyArray<number | null>;
};

/** The fewest chapters YouTube makes a chapter list of, and the least each may last. */
export const YOUTUBE_CHAPTERS = {least: 3, seconds: 10} as const;

/**
 * Why YouTube would make no chapter list of these times in a video of `videoSeconds`, or null when it would: every
 * chapter, the last as much as the others, has to last `YOUTUBE_CHAPTERS.seconds` at least.
 */
export function chapterListProblem(chapters: readonly LessonChapterMark[], videoSeconds: number): string | null {
  if (chapters.length < YOUTUBE_CHAPTERS.least) return `YouTube makes a chapter list of ${YOUTUBE_CHAPTERS.least} chapters or more; this has ${chapters.length}`;
  if (chapters[0]!.seconds !== 0) return 'the first chapter does not start at 0:00';
  const ends = [...chapters.slice(1).map((chapter) => chapter.seconds), videoSeconds];
  for (let i = 0; i < chapters.length; i++) {
    if (ends[i]! - chapters[i]!.seconds < YOUTUBE_CHAPTERS.seconds) return `chapter ${i + 1} lasts less than ${YOUTUBE_CHAPTERS.seconds} s`;
  }
  return null;
}

/** "1, 2 and 3". */
const listed = (items: readonly string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/**
 * The title, description and tags of a lesson's long video, within the limits YouTube documents, as
 * `buildVideoMetadata` makes them for a Short. The description carries the chapter list, one line per chapter at its
 * start ("0:00 What Is MCP?"), from which YouTube makes the video's chapters; the lesson's own text, or one made from
 * its title, goes before it, and the episodes it joins and the hashtags after it. Without a text of its own, its tags
 * and hashtags are those of its chapters' Shorts, in order.
 */
export function buildLessonMetadata(input: LessonMetadataInput, language: Language): VideoMetadata & {chapterLines: string[]} {
  const own = input.youtube;
  const title = shorten(cleanTitle(own?.title ?? '') || cleanTitle(`${input.title}: ${input.chapters.length} topics in one lesson`) || LAST_RESORT_TITLE, YOUTUBE_LIMITS.titleChars, codeUnits);
  const chapterLines = input.chapters.map((chapter) => `${chapterStamp(chapter.seconds)} ${cleanTitle(chapter.title)}`);
  const episodes = [...new Set((input.episodes ?? []).filter((episode): episode is number => episode !== null && Number.isInteger(episode) && episode > 0))];
  // A lesson is a long video, not a Short: what its chapters' Shorts say of being one is left out.
  const notShort = (word: string): boolean => !/^#?shorts?$/i.test(word.trim());
  const hashtags = cleanHashtags((own?.hashtags ?? input.chapters.flatMap((chapter) => chapter.storyboard.youtube[language]?.hashtags ?? [])).filter(notShort), '').slice(0, 5);
  const footer = [
    ['Chapters', ...chapterLines].join('\n'),
    ...(episodes.length > 1 ? [`Episodes ${listed(episodes.map(String))} of the series, as one lesson.`] : []),
    ...(hashtags.length > 0 ? [hashtags.join(' ')] : []),
  ].join('\n\n');
  // What a search reads first: the lesson's own words, then what it covers, chapter by chapter, in plain words.
  const covers = `In this video, in ${input.chapters.length} chapters: ${input.chapters.map((chapter) => cleanTitle(chapter.title)).join('; ')}.`;
  const body = cleanDescription(`${own?.description ?? `${input.title}: ${input.chapters.length} topics in one lesson, one after another, each explained with an animated diagram.`}\n\n${covers}`);
  const separator = '\n\n';
  const description = [shorten(body, YOUTUBE_LIMITS.descriptionBytes - utf8Bytes(footer) - utf8Bytes(separator), utf8Bytes), footer].filter((part) => part.length > 0).join(separator);
  // Its own tags first, then its chapters' Shorts', as far as YouTube's limit lets them: what each chapter is searched by.
  const tags = cleanTags([...(own?.tags ?? []), ...input.chapters.flatMap((chapter) => chapter.storyboard.youtube[language]?.tags ?? [])].filter(notShort));
  return {title, description, tags, chapterLines};
}
