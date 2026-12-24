/**
 * The Akhilreddydanda office (office/): the daily channel run by a team of Claude Code agents in Munder Difflin on the
 * owner's Windows computer, and the one paid step, Record day, that the owner runs. This module holds what the office
 * code shares: office/office.json, the series calendar, the recorder switch and the folders the two Windows accounts
 * pass files through. Node only: nothing here reaches the browser bundle, and nothing here talks to a paid service.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {z} from 'zod';
import {PATHS} from '../pipeline/paths';
import {loadLessons, type Lessons} from '../pipeline/topics';

/** The languages the channel makes each day. */
export const OFFICE_LANGUAGES = ['en', 'te'] as const;
export type OfficeLanguage = (typeof OFFICE_LANGUAGES)[number];
export const LANGUAGE_NAMES: Readonly<Record<OfficeLanguage, string>> = {en: 'English', te: 'Telugu'};

/** A git branch name that cannot be read as an option. */
const branchName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const missionSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  label: z.string().min(1),
  /** Minutes after midnight, the computer's own time. */
  minute: z.number().int().min(0).max(1439),
  /** The message the boss gets. */
  body: z.string().min(1),
});

/**
 * The office's boss: Munder Difflin's orchestrator, whose id is always `god`. It is named after the channel,
 * and is an agent, not the owner: the owner gives the orders and it runs the office. Its name and face are kept here and nowhere else in the seeds;
 * `seed` writes them into the office's hive/registry.json, where the app reads them at every start (src/office/seed.ts).
 */
const bossSchema = z.strictObject({
  about: z.string().optional(),
  /** Its name on the app's screens. The app also types it into its terminal after `/remote-control`: plain characters only. */
  name: z.string().regex(/^[A-Za-z][A-Za-z0-9. -]{0,30}[A-Za-z0-9.]$/),
  /**
   * Its face: a member of the app's cast by name. The app draws its boss with its own boss face, `michael`, whatever this
   * says, and takes no preset and no custom avatar for it.
   */
  character: z.string().regex(/^[a-z][a-z0-9]*$/),
});

export const officeSettingsSchema = z.strictObject({
  about: z.string().optional(),
  /** The date of day 1 of the series, content/lessons.json; day N is N - 1 days later. */
  restart: day,
  timezone: z.string().min(1),
  /** The branch the channel is worked on. */
  branch: branchName,
  /** The office account's local branch: handed-off days are committed there and never pushed. */
  officeBranch: branchName,
  languages: z.array(z.enum(OFFICE_LANGUAGES)).min(1),
  /** The name of the folder a day's videos in one language are delivered to: {date}, {day}, {title}, {language}. */
  deliveryFolder: z.string().min(1),
  /** The folder beside the delivery folders where the voice takes are kept, so no narration is paid for twice. */
  takesFolder: z.string().min(1),
  /** Credits per character of narration, to estimate a day before recording it. Measured from report.json. */
  creditsPerCharacter: z.number().positive(),
  boss: bossSchema,
  missions: z.array(missionSchema),
});
export type OfficeSettings = z.infer<typeof officeSettingsSchema>;

export const officeDir = (): string => path.join(PATHS.root, 'office');

export function loadOfficeSettings(file: string = path.join(officeDir(), 'office.json')): OfficeSettings {
  const parsed = officeSettingsSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!parsed.success) {
    throw new Error(`${file} is invalid:\n${parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`).join('\n')}`);
  }
  return parsed.data;
}

/* ------------------------------------------------------------------ calendar */

const DAY_MS = 86_400_000;
const utc = (date: string): number => Date.parse(`${date}T00:00:00Z`);

/** The date of a day of the series. */
export const dayDate = (dayNumber: number, restart: string): string => new Date(utc(restart) + (dayNumber - 1) * DAY_MS).toISOString().slice(0, 10);

/** Which day of the series a date is: 1 on the restart date, 0 or less before it. */
export const dayOn = (date: string, restart: string): number => Math.round((utc(date) - utc(restart)) / DAY_MS) + 1;

/** Today's date, YYYY-MM-DD, in a time zone. */
export const todayIn = (timeZone: string, now: Date): string => new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);

export type SeriesDay = {
  day: number;
  date: string;
  /** The lesson's id in content/lessons.json, as `yts lesson <id>` takes it. */
  id: string;
  title: string;
  topics: string[];
};

/** A day of the series: its lesson in content/lessons.json and its date. */
export function seriesDay(dayNumber: number, settings: OfficeSettings, lessons: Lessons = loadLessons()): SeriesDay {
  const lesson = lessons.lessons[dayNumber - 1];
  if (!Number.isInteger(dayNumber) || lesson === undefined) {
    throw new Error(`content/lessons.json has days 1 to ${lessons.lessons.length}; there is no day ${dayNumber}.`);
  }
  return {day: dayNumber, date: dayDate(dayNumber, settings.restart), id: lesson.id, title: lesson.title, topics: [...lesson.topics]};
}

/* ------------------------------------------------------------------ recorder */

/**
 * Who records the voice, so that a day is never paid for twice: the cloud routine, or Record day on the owner's
 * computer. content/recorder.json on the branch, committed and pushed (Set-Recorder.ps1).
 */
export const recorderSchema = z.strictObject({recorder: z.enum(['cloud', 'computer'])});
export type Recorder = z.infer<typeof recorderSchema>['recorder'];
export const RECORDER_FILE = 'content/recorder.json';

export const parseRecorder = (text: string): Recorder => recorderSchema.parse(JSON.parse(text)).recorder;

/** The switch as this checkout has it; `cloud` when there is none. */
export function loadRecorder(file: string = path.join(PATHS.root, RECORDER_FILE)): Recorder {
  return fs.existsSync(file) ? parseRecorder(fs.readFileSync(file, 'utf8')) : 'cloud';
}

/** There while Record day works in this copy: one at a time, and the switch is not turned back to the cloud meanwhile. */
export const recordLockFile = (): string => path.join(PATHS.root, '.cache', 'office', 'record.lock');

/** How the owner clears a lock that a closed window left behind, in Command Prompt. */
export const clearLockHint = (): string => `If no window is recording (one was closed halfway), type this in Command Prompt and start again:  del "${recordLockFile()}"`;

/* ------------------------------------------------------------- shared folders */

/**
 * The folder both Windows accounts use: %PUBLIC%\Akhilreddydanda. The office writes outbox\day-NN, the owner's Record day writes
 * inbox\day-NN. Data only: Record day never runs anything from it.
 */
export function defaultPublicDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.PUBLIC) return path.join(env.PUBLIC, 'Akhilreddydanda');
  return platform === 'win32' ? 'C:\\Users\\Public\\Akhilreddydanda' : path.join(os.homedir(), 'Akhilreddydanda', 'public');
}

export const dayFolderName = (dayNumber: number): string => `day-${String(dayNumber).padStart(2, '0')}`;
export const outboxDir = (publicDir: string, dayNumber: number): string => path.join(publicDir, 'outbox', dayFolderName(dayNumber));
export const inboxDir = (publicDir: string, dayNumber: number): string => path.join(publicDir, 'inbox', dayFolderName(dayNumber));
