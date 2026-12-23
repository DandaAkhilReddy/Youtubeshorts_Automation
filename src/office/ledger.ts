/**
 * The records Record day adds once a video is delivered: the row of content/manual-posts.json (the video handed over
 * to be uploaded by hand) and, for days 1 to 5, the take's row in the length measurement. Appending only: no row is
 * changed, and a row is not added twice for the same words and the same day.
 */
import fs from 'node:fs';
import path from 'node:path';
import {FORMATS} from '../core/format';
import type {StoryboardV2} from '../core/storyboard';
import {estimateSpeechSeconds, pacingAt, playedPace} from '../core/timing';
import {PATHS} from '../pipeline/paths';
import {manualPostSchema, type ManualPost} from '../pipeline/topics';
import type {OfficeLanguage} from './project';

/** tests/core/short3-takes.test.ts holds every handed-over take of days 1 to 5 to a row here. */
export const TAKES_FIXTURE = 'tests/fixtures/measured/short3-takes.json';
export const MEASURED_DAYS = 5;
/** tests/pipeline/handed-over.test.ts lists every row of this video, the first of day 1. */
export const LISTED_POSTS_TOPIC = 'what-is-mcp';

const postKey = (post: ManualPost): string => `${post.topicId}/${post.language}/${post.format ?? 'short59'}/${post.spokenSha256 ?? ''}`;

/**
 * Append the rows that are not there yet, keeping the file as it was otherwise. A row is there when one of the same
 * video and the same words is dated that day or later. The same words handed over again for a later day get a row of
 * that day: Record day dates its rows with the day of the series they are for, so a day it makes from a narration
 * recorded before (days 1 to 4 were handed over before the series restarted) shows in the ledger as made, which is all
 * the cloud routine sees of it. Returns the rows added.
 */
export function appendManualPosts(rows: readonly ManualPost[], file: string = PATHS.manualPosts): ManualPost[] {
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {about?: string; posts: ManualPost[]};
  const newest = new Map<string, string>();
  const note = (post: ManualPost): void => {
    if ((newest.get(postKey(post)) ?? '') < post.date) newest.set(postKey(post), post.date);
  };
  data.posts.forEach(note);
  const added: ManualPost[] = [];
  for (const row of rows.map((each) => manualPostSchema.parse(each))) {
    if ((newest.get(postKey(row)) ?? '') >= row.date) continue;
    note(row);
    added.push(row);
  }
  if (added.length > 0) {
    data.posts.push(...added);
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  }
  return added;
}

/**
 * Why the records Record day just added make a test of the repository fail until a code change takes them in, or null.
 * Two tests pin the videos of days 1 to 5: tests/core/short3-takes.test.ts works the length budget out from every take
 * of the measurement, and tests/pipeline/handed-over.test.ts lists every row of day 1's first video.
 */
export function pinnedTestsNote(day: number, addedPosts: readonly ManualPost[], addedTakes: number): string | null {
  if (day > MEASURED_DAYS) return null;
  if (addedTakes > 0) {
    return `new takes of day ${day} are in ${TAKES_FIXTURE}: tests/core/short3-takes.test.ts and tests/pipeline/handed-over.test.ts pin days 1 to 5, so CI fails until a code change updates them (office: put it on Ask me).`;
  }
  if (addedPosts.some((post) => post.topicId === LISTED_POSTS_TOPIC)) {
    return `${LISTED_POSTS_TOPIC} has a new row in content/manual-posts.json (the same words, handed over again for this day): tests/pipeline/handed-over.test.ts lists its rows, so CI fails until a code change adds this one (office: put it on Ask me).`;
  }
  return null;
}

export type TakeRow = {
  topic: string;
  language: OfficeLanguage;
  spokenSha256: string;
  spokenCharacters: number;
  scenes: number;
  estimatedSeconds: number;
  frames: number;
  budget: 'calibrated';
};

export type MeasuredVoice = {pace: number; tempo: number; endingTempo: number};

/** A take as the length measurement records it: its words, their estimate at the measured voice, and its frames. */
export function takeRow(
  storyboard: StoryboardV2,
  language: OfficeLanguage,
  words: {spokenSha256: string; spokenCharacters: number; scenes: number},
  frames: number,
  voice: MeasuredVoice,
): TakeRow {
  const speech = estimateSpeechSeconds(storyboard, language, pacingAt(playedPace(voice.pace, voice.tempo), voice.tempo, voice.endingTempo));
  const estimate = FORMATS.short3.leadInSeconds + speech + FORMATS.short3.tailSeconds;
  return {topic: storyboard.topicId, language, spokenSha256: words.spokenSha256, spokenCharacters: words.spokenCharacters, scenes: words.scenes, estimatedSeconds: Math.round(estimate * 100) / 100, frames, budget: 'calibrated'};
}

export function measuredVoices(file: string = path.join(PATHS.root, TAKES_FIXTURE)): Partial<Record<OfficeLanguage, MeasuredVoice>> {
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as {voices: Partial<Record<OfficeLanguage, MeasuredVoice>>}).voices : {};
}

/** The ledger files Record day appends to, from the repository's root. */
export const LEDGER_FILES = ['content/manual-posts.json', TAKES_FIXTURE] as const;

export type LedgerRows = {posts: ManualPost[]; takes: TakeRow[]};

/**
 * The rows this checkout's ledger files have beyond `base` (their text in an earlier commit), so that they can be added
 * again on top of a newer version: two sessions that each append a row conflict in git, and mean no conflict. Null when
 * a file was changed in any other way than by adding rows.
 */
export function rowsBeyond(base: Readonly<Record<string, string | null>>): LedgerRows | null {
  const beyond = <T>(file: string, key: 'posts' | 'takes'): T[] | null => {
    const full = path.join(PATHS.root, file);
    if (!fs.existsSync(full)) return base[file] == null ? [] : null;
    const rowsOf = (text: string): T[] => (JSON.parse(text) as Record<string, T[]>)[key] ?? [];
    const own = rowsOf(fs.readFileSync(full, 'utf8'));
    const before = base[file] == null ? [] : rowsOf(base[file]);
    if (before.some((row, index) => JSON.stringify(row) !== JSON.stringify(own[index]))) return null;
    return own.slice(before.length);
  };
  try {
    const posts = beyond<ManualPost>(LEDGER_FILES[0], 'posts');
    const takes = beyond<TakeRow>(LEDGER_FILES[1], 'takes');
    return posts === null || takes === null ? null : {posts, takes};
  } catch {
    return null; // Not JSON any more: nothing this can put right.
  }
}

/** Append the take rows not there yet. */
export function appendTakeRows(rows: readonly TakeRow[], file: string = path.join(PATHS.root, TAKES_FIXTURE)): TakeRow[] {
  if (rows.length === 0 || !fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {takes: Array<{topic: string; language: string; spokenSha256: string}>};
  const seen = new Set(data.takes.map((take) => `${take.topic} ${take.language} ${take.spokenSha256}`));
  const added = rows.filter((row) => !seen.has(`${row.topic} ${row.language} ${row.spokenSha256}`));
  if (added.length > 0) {
    data.takes.push(...added);
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  }
  return added;
}
