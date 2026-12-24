/**
 * The delivery folder of a day in one language, as the daily run names it, and what the owner needs to upload it by
 * hand: each video with its captions and post text, the long video with its thumbnail, and the day's social posts.
 */
import fs from 'node:fs';
import path from 'node:path';
import type {Storyboard, StoryboardV2} from '../core/storyboard';
import type {Config} from '../pipeline/config';
import {PATHS, outputPaths} from '../pipeline/paths';
import {speaksInClone} from '../tts/persona';
import {buildVideoMetadata} from '../youtube/metadata';
import {LANGUAGE_NAMES, dayFolderName, type OfficeLanguage, type OfficeSettings, type SeriesDay} from './project';

/** A name Windows and OneDrive accept: no reserved characters, no trailing dot or space. */
export const safeName = (text: string): string =>
  text
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');

export function deliveryFolderName(settings: OfficeSettings, day: SeriesDay, language: OfficeLanguage): string {
  return safeName(
    settings.deliveryFolder
      .replaceAll('{date}', day.date)
      .replaceAll('{day}', String(day.day))
      .replaceAll('{title}', day.title)
      .replaceAll('{language}', LANGUAGE_NAMES[language]),
  );
}

export type Delivered = {language: OfficeLanguage; kind: 'short' | 'long'; topic: string; title: string; file: string; publishAt: string; altered: boolean};

/** When a language's videos go out, as config/channel.json has it: "20:30 Asia/Kolkata". */
export const publishTime = (config: Config, language: OfficeLanguage): string => `${config.schedule.publishAt[language]} ${config.schedule.timezone}`;

/** The post text of a 3-minute Short, laid out like the long video's (`lessonPostText`). */
export function short3PostText(storyboard: StoryboardV2, language: OfficeLanguage, options: {episode: number | null; publishAt: string; clone: boolean}): {title: string; text: string} {
  // Reads only the YouTube text, title, topic and persona, which the two storyboard versions share.
  const meta = buildVideoMetadata(storyboard as unknown as Storyboard, language, {episode: options.episode});
  const upload = [
    `- Altered content: ${options.clone ? 'Yes (the voice is an AI clone of yours). Set it under "Altered content" in the Details step.' : 'No.'}`,
    `- Subtitles: upload the .srt file with the same name (${LANGUAGE_NAMES[language]}).`,
    '- Audience: not made for kids.',
    '- It is a Short: vertical, under 3 minutes.',
    `- Publish at ${options.publishAt}.`,
  ];
  return {title: meta.title, text: `TITLE\n${meta.title}\n\nDESCRIPTION\n${meta.description}\n\nTAGS\n${meta.tags.join(', ')}\n\nWHEN YOU UPLOAD\n${upload.join('\n')}\n`};
}

/** Where the long video's files of one language are kept: the Telugu lesson is written over the English one. */
export const lessonCopyDir = (day: SeriesDay, language: OfficeLanguage): string => path.join(PATHS.root, '.cache', 'office', dayFolderName(day.day), `lesson-${language}`);

export const lessonOutputDir = (lessonId: string): string => path.join(PATHS.out, 'lessons', lessonId);

/** Keep the long video of this language before the other language's run replaces it. */
export function copyLessonAside(day: SeriesDay, language: OfficeLanguage): string {
  const from = lessonOutputDir(day.id);
  const to = lessonCopyDir(day, language);
  fs.rmSync(to, {recursive: true, force: true});
  fs.mkdirSync(to, {recursive: true});
  for (const name of [`${day.id}.mp4`, `${day.id}.srt`, `${day.id}.txt`, 'thumbnail.png', 'report.json']) {
    if (fs.existsSync(path.join(from, name))) fs.copyFileSync(path.join(from, name), path.join(to, name));
    else if (name !== 'report.json') throw new Error(`The long video of day ${day.day} (${LANGUAGE_NAMES[language]}) has no ${name} in ${from}.`);
  }
  return to;
}

/** Copy a day's videos of one language into `folder`. The long video is left out when it was not made. */
export function deliverLanguage(options: {
  folder: string;
  day: SeriesDay;
  language: OfficeLanguage;
  storyboards: ReadonlyArray<{topic: string; storyboard: StoryboardV2; episode: number | null}>;
  lesson: {dir: string} | null;
  captions: Buffer | null;
  config: Config;
}): Delivered[] {
  const {folder, day, language, config} = options;
  fs.mkdirSync(folder, {recursive: true});
  const delivered: Delivered[] = [];
  const publishAt = publishTime(config, language);
  options.storyboards.forEach(({topic, storyboard, episode}, index) => {
    const out = outputPaths(topic, language, 'final', 'short3');
    const name = `short-${index + 1}-${topic}`;
    const file = path.join(folder, `${name}.mp4`);
    fs.copyFileSync(out.video, file);
    fs.copyFileSync(out.captions, path.join(folder, `${name}.srt`));
    const clone = speaksInClone(config, storyboard, language);
    const post = short3PostText(storyboard, language, {episode, publishAt, clone});
    fs.writeFileSync(path.join(folder, `${name}.txt`), post.text);
    delivered.push({language, kind: 'short', topic, title: post.title, file, publishAt, altered: clone});
  });
  if (options.lesson !== null) {
    const from = options.lesson.dir;
    const name = `long-${day.id}`;
    const file = path.join(folder, `${name}.mp4`);
    fs.copyFileSync(path.join(from, `${day.id}.mp4`), file);
    fs.copyFileSync(path.join(from, `${day.id}.srt`), path.join(folder, `${name}.srt`));
    fs.copyFileSync(path.join(from, `${day.id}.txt`), path.join(folder, `${name}.txt`));
    fs.copyFileSync(path.join(from, 'thumbnail.png'), path.join(folder, `${name}-thumbnail.png`));
    const title = fs.readFileSync(path.join(from, `${day.id}.txt`), 'utf8').split('\n')[1] ?? day.title;
    const clone = options.storyboards.some(({storyboard}) => speaksInClone(config, storyboard, language));
    delivered.push({language, kind: 'long', topic: day.id, title, file, publishAt, altered: clone});
  }
  if (options.captions !== null) fs.writeFileSync(path.join(folder, `captions-${LANGUAGE_NAMES[language]}.md`), options.captions);
  return delivered;
}

/** today.md of the publish desk: what to upload today, numbered for /check-upload. */
export function publishDeskNote(day: SeriesDay, videos: readonly Delivered[]): string {
  const lines = [`# To publish: day ${day.day} (${day.date}), ${day.title}`, '', 'With the upload open in YouTube Studio, ask: /check-upload <number>', ''];
  videos.forEach((video, index) => {
    lines.push(
      `${index + 1}. ${LANGUAGE_NAMES[video.language]} ${video.kind === 'short' ? 'Short' : 'long video'}: ${video.topic}`,
      `   Title: ${video.title}`,
      `   File: ${video.file}`,
      `   Post text: ${video.file.replace(/\.mp4$/, '.txt')}`,
      `   Publish at: ${video.publishAt}`,
      `   Altered content: ${video.altered ? 'Yes' : 'No'}. Audience: not made for kids.`,
      '',
    );
  });
  return lines.join('\n');
}
