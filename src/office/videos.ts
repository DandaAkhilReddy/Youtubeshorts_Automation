/**
 * The videos of a day as the office sees them: each topic's storyboard, the words and the take of each language, and
 * whether the day has been handed over. Reads files only; the take cache is read through src/tts/cache.ts, which
 * cannot record anything.
 */
import fs from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {codePointLength, parseNarration} from '../core/narration';
import {storyboardV2Schema, type StoryboardV2} from '../core/storyboard';
import type {Config} from '../pipeline/config';
import {spokenFingerprint} from '../pipeline/inspect';
import {PATHS, storyboardPath} from '../pipeline/paths';
import type {ManualPost} from '../pipeline/topics';
import {findCachedTake, narrationRequest, takeCacheKey} from '../tts/cache';
import {storyboardNarrator} from '../tts/persona';
import {buildNarrationScript} from '../tts/take';
import {OFFICE_LANGUAGES, inboxDir, type OfficeLanguage} from './project';

/** A topic's 3-minute storyboard, checked against the schema; null when it is not written yet. */
export function readShort3(topic: string): StoryboardV2 | null {
  const file = storyboardPath(topic, 'short3');
  if (!fs.existsSync(file)) return null;
  return storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
}

/** Whether a storyboard has the narration and the YouTube text of a language. */
export function speaks(storyboard: StoryboardV2, language: OfficeLanguage): boolean {
  return storyboard.youtube[language] !== undefined && storyboard.scenes.every((scene) => scene.narration[language] !== undefined);
}

export type Narration = {
  /** The words as spoken, as content/manual-posts.json records them. */
  spokenSha256: string;
  /** Characters sent to the voice service: what a new take is charged by. */
  characters: number;
  /** Spoken characters, as the length calibration counts them. */
  spokenCharacters: number;
  scenes: number;
  takeKey: string;
  /** Whether this checkout already has its take, in .cache/tts. */
  takeCached: boolean;
};

/** The words and the take of one language of a storyboard, or null when it has no narration in it. */
export function narrationOf(storyboard: StoryboardV2, language: OfficeLanguage, config: Config, cacheDir: string = PATHS.ttsCache): Narration | null {
  if (!speaks(storyboard, language)) return null;
  const script = buildNarrationScript(storyboard, language);
  const request = narrationRequest(script.text, language, storyboardNarrator(config, storyboard, language), config);
  return {
    spokenSha256: spokenFingerprint(storyboard, language)!,
    characters: codePointLength(script.text),
    spokenCharacters: storyboard.scenes.reduce((sum, scene) => sum + codePointLength(parseNarration(scene.narration[language]!).text), 0),
    scenes: storyboard.scenes.length,
    takeKey: takeCacheKey(request),
    takeCached: findCachedTake(request, cacheDir) !== null,
  };
}

/** The 3-minute Shorts handed over of a topic in one language, in the order of content/manual-posts.json. */
export const short3Posts = (posts: readonly ManualPost[], topic: string, language: OfficeLanguage): ManualPost[] =>
  posts.filter((post) => post.format === 'short3' && post.topicId === topic && post.language === language);

/* ------------------------------------------------------- what Record day did */

export const RECORDED_FILE = 'recorded.json';

export const recordedSchema = z.strictObject({
  day: z.number().int().positive(),
  date: z.string(),
  recordedAt: z.string(),
  videos: z.array(z.strictObject({topic: z.string(), language: z.enum(OFFICE_LANGUAGES), spokenSha256: z.string(), folder: z.string()})),
  /** The long video of each language that was made; `title` is null when it was not, and Record day has to run again. */
  long: z.array(z.strictObject({language: z.enum(OFFICE_LANGUAGES), title: z.string().nullable()})).default([]),
});
export type Recorded = z.infer<typeof recordedSchema>;

/** inbox\day-NN\recorded.json, or null when there is none or it cannot be read. */
export function readRecorded(publicDir: string, dayNumber: number): Recorded | null {
  try {
    return recordedSchema.parse(JSON.parse(fs.readFileSync(path.join(inboxDir(publicDir, dayNumber), RECORDED_FILE), 'utf8')));
  } catch {
    return null;
  }
}

/**
 * Whether a video of a day is done: handed over (content/manual-posts.json) on or after `dayDate`, the day's own date
 * in the series, however it was made; or recorded by Record day on this computer (the inbox), which counts here until
 * its rows are pushed. A row dated before the day's own date is of an earlier run of the series and does not make the
 * day done, so that no day is skipped: the rows of day 5's videos dated 23 December 2026, the day the series restarted,
 * are of the run before it, and day 5 is 27 December. Record day dates its rows with the day they are for, also when it
 * makes a day ahead of the calendar or from words recorded before (src/office/ledger.ts).
 */
export function videoDone(posts: readonly ManualPost[], topic: string, language: OfficeLanguage, dayDate: string, recorded: Recorded | null): boolean {
  if (short3Posts(posts, topic, language).some((post) => post.date >= dayDate)) return true;
  return recorded?.videos.some((video) => video.topic === topic && video.language === language) ?? false;
}
