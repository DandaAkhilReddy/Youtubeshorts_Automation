/**
 * `npm run office -- next`: where the series stands, for the office's boss and for the owner. The next day is the first
 * whose videos are not all done (`videoDone`), so a day the cloud routine or an earlier run never made is not skipped.
 * It also lists what Record day made, newest first, with each language's delivery folder, titles and publish time: the
 * office's boss posts the Upload card from that list.
 */
import fs from 'node:fs';
import path from 'node:path';
import {loadConfig, type Config} from '../pipeline/config';
import {loadLessons, loadManualPosts, type Lessons, type ManualPost} from '../pipeline/topics';
import {publishTime} from './delivery';
import {LANGUAGE_NAMES, OFFICE_LANGUAGES, dayOn, loadOfficeSettings, loadRecorder, outboxDir, seriesDay, todayIn, type OfficeLanguage, type OfficeSettings, type Recorder, type SeriesDay} from './project';
import {narrationOf, readRecorded, readShort3, short3Posts, speaks, videoDone, type Recorded} from './videos';

export type VideoStatus = {
  topic: string;
  language: OfficeLanguage;
  storyboard: 'missing' | 'invalid' | 'no narration' | 'ready';
  /** The newest date it was handed over, or null. */
  handedOver: string | null;
  done: boolean;
  /** Whether this checkout has its take; the office's clone never records, so it has none. */
  takeCached: boolean;
};

/** A day Record day made, as inbox\day-NN\recorded.json has it, with what the Upload card needs. */
export type RecordedDay = {
  day: number;
  date: string;
  title: string;
  recordedAt: string;
  languages: Array<{
    language: OfficeLanguage;
    /** The delivery folder, in the owner's account: the office cannot open it. */
    folder: string;
    /** When the language's videos go out, as config/channel.json has it. */
    publishAt: string;
    /** `title` is the YouTube title in this checkout's storyboard, or null when it cannot be read. */
    videos: Array<{topic: string; title: string | null}>;
    /** The long video's title, or null when it was not made. */
    long: string | null;
  }>;
};

export type OfficeStatus = {
  today: string;
  /** Which day of the series today is: 0 or less before it starts. */
  todayDay: number;
  recorder: Recorder;
  /** The next day to make, or the day asked for; null when the plan is done. */
  day: (SeriesDay & {videos: VideoStatus[]; done: boolean}) | null;
  /** Whether `day` was asked for by its number, rather than found as the next one to make. */
  asked: boolean;
  /** When the office last handed the day off, or null. */
  handedOff: string | null;
  recorded: Recorded | null;
  /** Every day Record day made on this computer, newest first. */
  recordedDays: RecordedDay[];
  publicDir: string;
};

const dayDone = (day: SeriesDay, posts: readonly ManualPost[], settings: OfficeSettings, recorded: Recorded | null): boolean =>
  day.topics.every((topic) => settings.languages.every((language) => videoDone(posts, topic, language, day.date, recorded)));

/** The first day of the plan that is not done, or null. */
export function nextDay(settings: OfficeSettings, lessons: Lessons, posts: readonly ManualPost[], publicDir: string): number | null {
  for (let number = 1; number <= lessons.lessons.length; number++) {
    if (!dayDone(seriesDay(number, settings, lessons), posts, settings, readRecorded(publicDir, number))) return number;
  }
  return null;
}

const videoStatus = (topic: string, language: OfficeLanguage, posts: readonly ManualPost[], dayDate: string, recorded: Recorded | null, config: Config): VideoStatus => {
  let storyboard: VideoStatus['storyboard'] = 'missing';
  let takeCached = false;
  try {
    const read = readShort3(topic);
    if (read !== null) {
      storyboard = speaks(read, language) ? 'ready' : 'no narration';
      takeCached = storyboard === 'ready' && narrationOf(read, language, config)?.takeCached === true;
    }
  } catch {
    storyboard = 'invalid';
  }
  const handedOver = short3Posts(posts, topic, language).reduce<string | null>((newest, post) => (newest === null || post.date > newest ? post.date : newest), null);
  return {topic, language, storyboard, handedOver, done: videoDone(posts, topic, language, dayDate, recorded), takeCached};
};

/** The YouTube title a video has in this checkout's storyboard, or null when it cannot be read. */
const titleOf = (topic: string, language: OfficeLanguage): string | null => {
  try {
    return readShort3(topic)?.youtube[language]?.title ?? null;
  } catch {
    return null;
  }
};

function recordedDay(series: SeriesDay, recorded: Recorded, config: Config): RecordedDay {
  const languages = OFFICE_LANGUAGES.flatMap((language) => {
    const videos = recorded.videos.filter((video) => video.language === language);
    if (videos.length === 0) return [];
    return [{language, folder: videos[0]!.folder, publishAt: publishTime(config, language), videos: videos.map((video) => ({topic: video.topic, title: titleOf(video.topic, language)})), long: recorded.long.find((video) => video.language === language)?.title ?? null}];
  });
  return {day: series.day, date: series.date, title: series.title, recordedAt: recorded.recordedAt, languages};
}

export function officeStatus(options: {now: Date; publicDir: string; day?: number}): OfficeStatus {
  const settings = loadOfficeSettings();
  const config = loadConfig();
  const lessons = loadLessons();
  const posts = loadManualPosts();
  const today = todayIn(settings.timezone, options.now);
  const number = options.day ?? nextDay(settings, lessons, posts, options.publicDir);
  const recorded = number === null ? null : readRecorded(options.publicDir, number);
  let day: OfficeStatus['day'] = null;
  if (number !== null) {
    const series = seriesDay(number, settings, lessons);
    day = {
      ...series,
      videos: series.topics.flatMap((topic) => settings.languages.map((language) => videoStatus(topic, language, posts, series.date, recorded, config))),
      done: dayDone(series, posts, settings, recorded),
    };
  }
  let handedOff: string | null = null;
  if (number !== null) {
    try {
      handedOff = String((JSON.parse(fs.readFileSync(path.join(outboxDir(options.publicDir, number), 'manifest.json'), 'utf8')) as {createdAt?: unknown}).createdAt ?? 'yes');
    } catch {
      handedOff = null;
    }
  }
  const recordedDays: RecordedDay[] = [];
  for (let each = 1; each <= lessons.lessons.length; each++) {
    const made = readRecorded(options.publicDir, each);
    if (made !== null) recordedDays.push(recordedDay(seriesDay(each, settings, lessons), made, config));
  }
  recordedDays.sort((one, other) => other.recordedAt.localeCompare(one.recordedAt) || other.day - one.day);
  return {today, todayDay: dayOn(today, settings.restart), recorder: loadRecorder(), day, asked: options.day !== undefined, handedOff, recorded, recordedDays, publicDir: options.publicDir};
}

const MODES: Record<Recorder, string> = {
  cloud: 'Support mode: the cloud routine writes and records the days. Do not write storyboards it makes; review what it pushed, check captions, research ahead, help publish.',
  computer: 'Full production: the office writes and checks the day, hands it off, and the owner records it with Record day.',
};

/** How many of the days Record day made `next` lists; `next --day N` shows any one of them. */
const RECORDED_SHOWN = 5;

const recordedLines = (made: RecordedDay): string[] => [
  `  Day ${made.day}, ${made.date}, "${made.title}": recorded ${made.recordedAt}`,
  ...made.languages.flatMap((part) => [
    `    ${LANGUAGE_NAMES[part.language]}, publish at ${part.publishAt}: ${part.folder}`,
    ...part.videos.map((video) => `      ${video.topic}${video.title === null ? '' : `: ${video.title}`}`),
    `      long video: ${part.long ?? 'NOT MADE. Making it is free: the owner runs Record day for this day again'}`,
  ]),
];

export function formatStatus(status: OfficeStatus): string {
  const lines = [`Today is ${status.today} (day ${status.todayDay} of the series).`, `Recorder (content/recorder.json): ${status.recorder}. ${MODES[status.recorder]}`];
  const day = status.day;
  if (day === null) lines.push('Every day of content/lessons.json is done.');
  else {
    const what = `${day.day}, ${day.date}, "${day.title}" (lesson ${day.id})`;
    lines.push(day.done ? `Day ${what}: done` : status.asked ? `Day ${what}: not made yet` : `Next day to make: day ${what}`);
    for (const video of day.videos) {
      // Done by the ledger when a row is dated on or after the day's own date; else only Record day's note says so.
      const byLedger = video.handedOver !== null && video.handedOver >= day.date;
      const handed = video.done
        ? byLedger
          ? `done (handed over ${video.handedOver})`
          : 'done (made by Record day here; the ledger does not show it yet)'
        : video.handedOver !== null
          ? `last handed over ${video.handedOver}, before this day's date: not counted`
          : 'not handed over';
      lines.push(`  ${video.topic.padEnd(28)} ${LANGUAGE_NAMES[video.language].padEnd(8)} storyboard ${video.storyboard}; ${handed}${video.takeCached ? '; take recorded' : ''}`);
    }
    lines.push(status.handedOff ? `Handed off: ${status.handedOff}, in ${outboxDir(status.publicDir, day.day)}.` : 'Not handed off yet (npm run office -- handoff --day ' + day.day + ').');
    const own = status.recordedDays.find((made) => made.day === day.day);
    if (own === undefined) lines.push('Not recorded yet.');
    else lines.push('Recorded by Record day:', ...recordedLines(own));
  }
  const others = status.recordedDays.filter((made) => made.day !== day?.day);
  if (others.length > 0) {
    lines.push("Made by Record day, newest first (the folders are in the owner's account; the Upload card names them):");
    for (const made of others.slice(0, RECORDED_SHOWN)) lines.push(...recordedLines(made));
    if (others.length > RECORDED_SHOWN) lines.push(`  and ${others.length - RECORDED_SHOWN} before them: npm run office -- next --day N shows any one.`);
  }
  return lines.join('\n');
}
