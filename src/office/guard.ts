/**
 * What recording a day would do, and whether it could pay for something twice (the checks of `record` and of
 * `npm run office -- guard`, which only reads).
 *
 *   reuse    the take is in .cache/tts: rendering it again is free (`produce --cached`, which never records)
 *   record   a new take: about `credits` ElevenLabs credits
 *   restore  recorded before, and this checkout has no take of it: Record day takes it from the takes folder, free
 *   blocked  the same words were handed over before and Record day did not find their take: restore it rather than pay again
 *
 * A day whose videos were handed over with other words since the series restarted (office.json), or a delivery folder
 * of it that already exists, takes the owner's typed day number before anything else happens. That is asked of more
 * days than `next` counts as done, on purpose: a day made ahead of its date, or day 5, whose videos of the run before
 * the restart are dated the day it restarted, is made again only after the owner typed its number.
 */
import fs from 'node:fs';
import path from 'node:path';
import type {Config} from '../pipeline/config';
import {PATHS} from '../pipeline/paths';
import type {ManualPost} from '../pipeline/topics';
import {deliveryFolderName} from './delivery';
import {LANGUAGE_NAMES, type OfficeLanguage, type OfficeSettings, type SeriesDay} from './project';
import {narrationOf, readShort3, short3Posts, type Narration} from './videos';

export type VideoPlan = {
  topic: string;
  language: OfficeLanguage;
  words: Narration | null;
  action: 'reuse' | 'record' | 'restore' | 'blocked';
  reason: string;
  credits: number;
};

export type RecordPlan = {
  day: SeriesDay;
  videos: VideoPlan[];
  /** Why the owner has to type the day number first; empty when nothing was made of the day yet. */
  confirmDay: string[];
  credits: number;
};

export const estimateCredits = (characters: number, settings: OfficeSettings): number => Math.ceil(characters * settings.creditsPerCharacter);

export function planRecording(options: {
  day: SeriesDay;
  languages: readonly OfficeLanguage[];
  settings: OfficeSettings;
  config: Config;
  posts: readonly ManualPost[];
  deliveryRoot: string | null;
  /** Whether the takes folder was looked through already, as Record day does before it plans. */
  takesRestored?: boolean;
  cacheDir?: string;
}): RecordPlan {
  const {day, settings, config, posts} = options;
  const cacheDir = options.cacheDir ?? PATHS.ttsCache;
  const confirmDay: string[] = [];
  const videos: VideoPlan[] = [];
  for (const language of options.languages) {
    for (const topic of day.topics) {
      const storyboard = readShort3(topic);
      const words = storyboard === null ? null : narrationOf(storyboard, language, config, cacheDir);
      if (words === null) {
        videos.push({topic, language, words, action: 'blocked', reason: storyboard === null ? 'no storyboard' : `no ${LANGUAGE_NAMES[language]} narration`, credits: 0});
        continue;
      }
      const handed = short3Posts(posts, topic, language);
      const sameWords = handed.filter((post) => post.spokenSha256 === words.spokenSha256).at(-1);
      for (const post of handed) {
        if (post.date >= settings.restart && post.spokenSha256 !== words.spokenSha256) confirmDay.push(`${topic} (${LANGUAGE_NAMES[language]}) was handed over on ${post.date} with other words.`);
      }
      if (words.takeCached) videos.push({topic, language, words, action: 'reuse', reason: 'the take is recorded: free', credits: 0});
      else if (sameWords !== undefined && options.takesRestored !== true) {
        videos.push({topic, language, words, action: 'restore', reason: `recorded before (handed over on ${sameWords.date}): Record day restores the take from the takes folder, free`, credits: 0});
      } else if (sameWords !== undefined) {
        videos.push({topic, language, words, action: 'blocked', reason: `these words were handed over on ${sameWords.date} but their take is not in .cache/tts or the takes folder: restore it rather than pay again`, credits: 0});
      } else {
        const credits = estimateCredits(words.characters, settings);
        videos.push({topic, language, words, action: 'record', reason: `new take, about ${credits.toLocaleString('en-US')} credits`, credits});
      }
    }
    if (options.deliveryRoot !== null) {
      const folder = path.join(options.deliveryRoot, deliveryFolderName(settings, day, language));
      if (fs.existsSync(folder)) confirmDay.push(`${folder} is there already.`);
    }
  }
  return {day, videos, confirmDay, credits: videos.reduce((sum, video) => sum + video.credits, 0)};
}

export function formatPlan(plan: RecordPlan): string {
  const {day} = plan;
  const lines = [`Day ${day.day}, ${day.date}, "${day.title}":`];
  for (const video of plan.videos) lines.push(`  ${video.topic.padEnd(28)} ${LANGUAGE_NAMES[video.language].padEnd(8)} ${video.action}: ${video.reason}`);
  const blocked = plan.videos.filter((video) => video.action === 'blocked').length;
  if (blocked > 0) lines.push(`${blocked} blocked: nothing is recorded until they are fixed.`);
  else lines.push(plan.credits === 0 ? 'Nothing to pay for.' : `New takes: about ${plan.credits.toLocaleString('en-US')} ElevenLabs credits.`);
  return lines.join('\n');
}

/** The credits left, from the line `yts credits` prints; null when it cannot be read. */
export function parseCredits(output: string): number | null {
  const found = /(\d+) of (\d+) credits left/.exec(output);
  return found ? Number(found[1]) : null;
}
