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
import {WEEK_STARTS, isTime, isTimeZone} from './time';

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
    weekStartsOn: z.enum(WEEK_STARTS).default('monday'),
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
  })
  .superRefine((schedule, context) => {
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
      /** The sign-in authority: "common" accepts personal and work accounts. App-only needs your tenant id (or ONEDRIVE_TENANT_ID). */
      tenant: z.string().min(1).default('common'),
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
export const dayTimes = (schedule: Schedule, language: Language): string[] => schedule.publishAt[language].slice(0, schedule.perChannelPerDay);
