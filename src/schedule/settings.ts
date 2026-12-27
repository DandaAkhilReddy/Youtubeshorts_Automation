/**
 * The parts of config/channel.json that belong to the weekly schedule: when
 * videos go out, where they wait for the owner, and how much YouTube quota a
 * day holds. src/pipeline/config.ts puts them into the one config schema.
 *
 * Every section has defaults, so a config written before the schedule existed
 * still loads, and the defaults are the cautious ones: review before posting,
 * nothing approved without the owner, files kept on this computer.
 */
import {z} from 'zod';
import {LANGUAGES, type Language} from '../core/languages';
import {WEEKDAYS, isTime, isTimeZone, weekdayName, type LocalDate} from './time';

/**
 * The days a scheduled week may start on. The weekly run makes the coming week
 * on Friday, so both leave the weekend to review it; a week starting on Saturday
 * would start the morning after it was made, and the Saturday catch-up run would
 * make the week after instead of finishing that one.
 */
export const SCHEDULE_WEEK_STARTS = ['monday', 'sunday'] as const;

/**
 * Slots kept free for the owner's own videos, such as one recorded on camera
 * every Sunday: the weekly run plans and makes nothing there, and the publish
 * job never touches them.
 */
const reservationSchema = z.strictObject({
  weekday: z.enum(WEEKDAYS),
  /** The channels kept free that day. */
  languages: z.array(z.enum(LANGUAGES)).min(1),
  /** Which of the day's videos, 1 for the earliest; left out, every video of that day in these languages. */
  index: z.number().int().min(1).max(6).optional(),
  /** What the slot is for, shown in the week's README.txt and in week status. */
  note: z.string().trim().min(1).max(120).default("the owner's own video"),
});
export type Reservation = z.output<typeof reservationSchema>;

/**
 * "review": a week is made on Friday, the owner approves videos over the
 * weekend, and only approved videos are published, each at its time.
 * "auto": the older daily job makes and uploads one topic a day, unreviewed.
 */
export const MODES = ['review', 'auto'] as const;
export type Mode = (typeof MODES)[number];
export const modeSchema = z.enum(MODES).default('review');

const timeList = z
  .union([z.string(), z.array(z.string()).min(1)])
  .transform((value) => (typeof value === 'string' ? [value] : value))
  .pipe(z.array(z.string().refine(isTime, {message: 'use 24-hour HH:MM, for example "19:00"'})).min(1))
  .transform((times) => [...times].sort());

export const DEFAULT_PUBLISH_TIMES: Record<Language, string[]> = {en: ['20:30'], hi: ['19:00'], te: ['19:30']};

export const scheduleSchema = z
  .strictObject({
    /** IANA zone the publish times and the calendar week are read in. */
    timezone: z.string().refine(isTimeZone, {message: 'not a time zone; use an IANA name such as "Asia/Kolkata"'}).default('Asia/Kolkata'),
    weekStartsOn: z.enum(SCHEDULE_WEEK_STARTS, {message: 'use "monday" or "sunday": the week is made on Friday and reviewed over the weekend before it starts'}).default('monday'),
    /** Videos per channel per day. Each needs its own time in publishAt. */
    perChannelPerDay: z.number().int().min(1).max(6).default(1),
    /** Local publish time per language: one time, or a list when a channel posts more than once a day. */
    publishAt: z.strictObject({en: timeList, hi: timeList, te: timeList}).default(() => structuredClone(DEFAULT_PUBLISH_TIMES)),
    /** True posts everything the weekly job makes, without waiting for the owner. */
    autoApprove: z.boolean().default(false),
    /** How far ahead of its time an approved video is uploaded (private, scheduled). */
    uploadAheadHours: z.number().min(1).max(168).default(36),
    /** A video is not uploaded when its time is closer than this: YouTube needs a publish time in the future once the upload is done. */
    minLeadMinutes: z.number().int().min(5).max(720).default(20),
    /** Slots kept free for the owner's own videos: [{"weekday": "sunday", "languages": ["en"], "note": "on-camera video"}]. */
    reserved: z.array(reservationSchema).default([]),
  })
  .superRefine((schedule, context) => {
    schedule.reserved.forEach((reservation, position) => {
      if (reservation.index !== undefined && reservation.index > schedule.perChannelPerDay) {
        context.addIssue({
          code: 'custom',
          path: ['reserved', position, 'index'],
          message: `there ${schedule.perChannelPerDay === 1 ? 'is 1 video' : `are ${schedule.perChannelPerDay} videos`} a day per channel, so there is no video ${reservation.index} to keep free`,
        });
      }
    });
    for (const language of LANGUAGES) {
      const times = schedule.publishAt[language];
      if (new Set(times).size !== times.length) {
        context.addIssue({code: 'custom', path: ['publishAt', language], message: `the times for ${language} repeat; each video of the day needs its own time`});
      }
      if (times.length < schedule.perChannelPerDay) {
        context.addIssue({
          code: 'custom',
          path: ['publishAt', language],
          message: `perChannelPerDay is ${schedule.perChannelPerDay}, so ${language} needs ${schedule.perChannelPerDay} times, one per video of the day (it has ${times.length})`,
        });
      }
    }
  });
export type Schedule = z.output<typeof scheduleSchema>;

/** Names that OneDrive, SharePoint and Windows all accept for a folder. */
const SAFE_SEGMENT = /^[^\\:*?"<>|#%\u0000-\u001f]+$/u;
const rootFolder = z
  .string()
  .min(1)
  .max(120)
  .refine((value) => value.split('/').every((segment) => segment.trim() === segment && segment.length > 0 && !segment.endsWith('.') && SAFE_SEGMENT.test(segment)), {
    message: 'a folder name, or folders separated by "/", without \\ : * ? " < > | # % and without spaces or dots at either end',
  });

export const STORAGE_BACKENDS = ['onedrive', 'local'] as const;
export type StorageBackend = (typeof STORAGE_BACKENDS)[number];

export const storageSchema = z.strictObject({
  /** "onedrive" through Microsoft Graph, or "local" for a folder on this computer (tests, and anyone without OneDrive). */
  backend: z.enum(STORAGE_BACKENDS).default('local'),
  /** The folder that holds one folder per week. */
  root: rootFolder.default('YouTube Shorts'),
  /** Where "local" keeps the root folder, relative to the project. A folder that OneDrive syncs works too. */
  localDir: z.string().min(1).default('out/storage'),
  onedrive: z
    .strictObject({
      /** "delegated": you sign in once and store a refresh token. "app": the app signs in as itself, in a tenant you control. */
      auth: z.enum(['delegated', 'app']).default('delegated'),
      /**
       * The sign-in authority. "consumers" accepts personal Microsoft accounts only: the channel's OneDrive is the owner's
       * personal one, and a work or school account cannot be used by mistake. "common" accepts both; app-only needs a tenant id.
       */
      tenant: z.string().min(1).default('consumers'),
      /**
       * Whose drive: "me" with a delegated sign-in. App-only names it:
       * "users/<user id or sign-in name>", "drives/<drive id>" or "sites/<site id>". ONEDRIVE_DRIVE overrides it.
       */
      drive: z
        .string()
        .regex(/^(me|(users|drives|sites)\/[^/\s]+)$/, {message: 'use "me", "users/<user>", "drives/<drive id>" or "sites/<site id>"'})
        .default('me'),
    })
    .prefault({}),
});
export type StorageSettings = z.output<typeof storageSchema>;

/**
 * The YouTube Data API quota of the Google Cloud project, as costs, so a change
 * on Google's side is a config edit. Checked against Google's quota table on
 * 2026-11-29: uploads (videos.insert) have their own bucket of 100 calls a day;
 * every other call shares 10,000 units a day; captions.insert costs 400,
 * playlistItems.insert 50, reads 1. Both reset at midnight Pacific Time.
 */
export const quotaSchema = z.strictObject({
  unitsPerDay: z.number().int().min(1).default(10_000),
  uploadsPerDay: z.number().int().min(1).default(100),
  /** Units one published video takes from the shared bucket: captions 400, playlist 50, and a few 1-unit lookups. */
  unitsPerVideo: z.number().int().min(0).default(460),
  /** Units of one read that checks whether scheduled videos went public. */
  unitsPerCheck: z.number().int().min(0).default(1),
});
export type Quota = z.output<typeof quotaSchema>;

/** The times of the day's videos of one channel, earliest first, as many as perChannelPerDay. */
export const dayTimes = (schedule: Pick<Schedule, 'publishAt' | 'perChannelPerDay'>, language: Language): string[] => schedule.publishAt[language].slice(0, schedule.perChannelPerDay);

/** The reservation that keeps a slot (a day, the video's number that day, a channel) free for the owner, or null. */
export function reservationFor(schedule: Pick<Schedule, 'reserved'>, date: LocalDate, index: number, language: Language): Reservation | null {
  const weekday = weekdayName(date);
  return schedule.reserved.find((reservation) => reservation.weekday === weekday && reservation.languages.includes(language) && (reservation.index === undefined || reservation.index === index)) ?? null;
}

/** A slot kept free for the owner, on a date of a week. */
export type ReservedCell = {id: string; date: LocalDate; index: number; time: string; language: Language; note: string};

/** The slots of these dates that are kept free for the owner, in the order of the day. */
export function reservedCells(schedule: Pick<Schedule, 'reserved' | 'publishAt' | 'perChannelPerDay'>, dates: readonly LocalDate[]): ReservedCell[] {
  const cells: ReservedCell[] = [];
  for (const date of dates) {
    for (let index = 1; index <= schedule.perChannelPerDay; index++) {
      for (const language of LANGUAGES) {
        const reservation = reservationFor(schedule, date, index, language);
        const time = dayTimes(schedule, language)[index - 1];
        if (reservation && time !== undefined) cells.push({id: `${date}-${index}-${language}`, date, index, time, language, note: reservation.note});
      }
    }
  }
  return cells.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || LANGUAGES.indexOf(a.language) - LANGUAGES.indexOf(b.language));
}
