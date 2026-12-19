/**
 * The week manifest: the plan of one week and what has happened to each video
 * in it. One file per week, content/weeks/<week>.json, committed by the
 * workflows next to the ledger, and a copy in the week's storage folder.
 *
 * What the manifest does not decide:
 *  - whether the owner approved a video: that is which folder its .mp4 is in
 *  - whether a video was posted: that is the ledger
 * Both are read again on every run, so a manifest that is behind (an approval
 * made on a phone, a run that could not push its commit) is corrected, never
 * believed over the folders or the ledger.
 */
import fs from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {LANGUAGES, type Language} from '../core/languages';
import {PATHS} from '../pipeline/paths';
import {WEEK_STARTS} from './time';

/** The folders of a week, in the order a video moves through them. */
export const FOLDERS = ['Review', 'Approved', 'Posted', 'Skipped'] as const;
export type Folder = (typeof FOLDERS)[number];

/**
 * planned       not made yet
 * failed        making it failed; the next weekly run tries again
 * review        in Review, waiting for the owner
 * approved      in Approved: will be uploaded ahead of its time
 * skipped       in Skipped, or gone from every folder: never posted
 * reserved      the slot is kept free for the owner's own video (schedule.reserved): never made or posted
 * scheduled     on YouTube, private, set to go public at its time
 * withdrawn     on YouTube, but taken off its schedule before its time because the owner moved it out of Approved; private
 * public        seen public after its time
 * held-private  still private after its time: YouTube did not publish it
 * removed       no longer on YouTube, or YouTube rejected it
 * missed        its time came and it had not been uploaded
 */
export const SLOT_STATUSES = ['planned', 'failed', 'review', 'approved', 'skipped', 'reserved', 'scheduled', 'withdrawn', 'public', 'held-private', 'removed', 'missed'] as const;
export type SlotStatus = (typeof SLOT_STATUSES)[number];

/** Statuses of a video that is on YouTube (or was): it must never be uploaded again. */
export const POSTED: readonly SlotStatus[] = ['scheduled', 'withdrawn', 'public', 'held-private', 'removed'];
export const isPosted = (status: SlotStatus): boolean => POSTED.includes(status);
/** Statuses of a video that exists in storage and has not been posted. */
export const IN_STORAGE: readonly SlotStatus[] = ['review', 'approved', 'skipped'];
/** Statuses of a video that is still to go out, or went out: the day of its slot is a day its topic is published in its language. */
const GOING_OUT: readonly SlotStatus[] = ['planned', 'failed', 'review', 'approved', 'scheduled', 'public', 'held-private'];

const metadataSchema = z.strictObject({title: z.string(), description: z.string(), tags: z.array(z.string())});

export const slotSchema = z.strictObject({
  /** "2026-12-01-1-en": date, the video's number that day on its channel, language. */
  id: z.string().regex(/^\d{4}-\d{2}-\d{2}-\d-(en|hi|te)$/),
  /** Local date of the slot. */
  date: z.string(),
  /** 1 for the first video of the day on this channel, 2 for the second... */
  index: z.number().int().min(1),
  /** Local publish time, "19:00". */
  time: z.string(),
  /** The same moment as an instant (UTC). */
  publishAt: z.string(),
  language: z.enum(LANGUAGES),
  topicId: z.string(),
  /** The topic's title when it was planned, for file names and listings. */
  title: z.string(),
  episode: z.number().int().nullable(),
  /** File name without extension, the same for the .mp4, .srt and .json. */
  baseName: z.string(),
  status: z.enum(SLOT_STATUSES),

  // Set when the video is made.
  metadata: metadataSchema.nullable(),
  videoSha256: z.string().nullable(),
  storyboardSha256: z.string().nullable(),
  /**
   * What this language's video is made from in its storyboard (src/pipeline/madeFrom.ts): the pictures every language
   * shares and this language's narration, narrator and YouTube text, so another language's script can change without
   * making this video stale. A record that does not say is matched by the whole storyboard file (storyboardSha256).
   */
  storyboardLanguageSha256: z.string().nullable().default(null),
  template: z.string().nullable(),
  /** Made with the narration burned in as captions (`brand.burnCaptions`). A record that does not say was made without them. */
  burnCaptions: z.boolean().default(false),
  /**
   * The design the channel's cast was drawn in (`castDrawnIn` in src/core/format.ts), or null for a video without it.
   * A record that does not say was made before there was a cast, so it has none.
   */
  cast: z.string().nullable().default(null),
  /** Made with a voice-over. A video without one is a preview and is never uploaded; a record that does not say counts as without. */
  narrated: z.boolean().default(false),
  /**
   * Narrated in a voice marked as a clone of a real person's voice ("clone": true in config/channel.json): uploaded
   * with YouTube's altered or synthetic content label whatever youtube.containsSyntheticMedia says. A record that
   * does not say was made before voices could be marked; the publisher then asks the config as it is now.
   */
  clonedVoice: z.boolean().optional(),
  hasCaptions: z.boolean(),
  producedAt: z.string().nullable(),
  /** How many times making it was attempted. */
  attempts: z.number().int().min(0),
  lastError: z.string().nullable(),

  // Set when it is approved and posted.
  approvedAt: z.string().nullable(),
  videoId: z.string().nullable(),
  url: z.string().nullable(),
  channelId: z.string().nullable(),
  uploadedAt: z.string().nullable(),
  /** When it was last checked on YouTube after its time. */
  checkedAt: z.string().nullable(),
});
export type Slot = z.infer<typeof slotSchema>;

export const manifestSchema = z.strictObject({
  version: z.literal(1),
  week: z.string().regex(/^\d{4}-W\d{2}$/),
  timezone: z.string(),
  weekStartsOn: z.enum(WEEK_STARTS),
  firstDay: z.string(),
  lastDay: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  slots: z.array(slotSchema),
  /**
   * Skipped slots whose day the owner gave to another topic (one they listed for the week). Kept so the skipped
   * topic stays out of later weeks, as a skip does; nothing else looks at them.
   */
  replaced: z.array(slotSchema).default([]),
});
export type Manifest = z.infer<typeof manifestSchema>;

/** The storage copy of the manifest, in the week's folder. */
export const MANIFEST_FILE = 'week.json';
/** What the owner reads first in the week's folder. */
export const README_FILE = 'README.txt';

export const EXTENSIONS = ['mp4', 'srt', 'json'] as const;
export type Extension = (typeof EXTENSIONS)[number];
export const slotFile = (slot: Pick<Slot, 'baseName'>, extension: Extension): string => `${slot.baseName}.${extension}`;

/** Where the week manifests live: next to the ledger, so a test that moves the project moves them too. */
export const weeksDir = (): string => path.join(path.dirname(PATHS.ledger), 'weeks');
export const manifestPath = (week: string): string => path.join(weeksDir(), `${week}.json`);
/** The owner's own list of topics to make first, per week. */
export const overridesPath = (): string => path.join(weeksDir(), 'overrides.json');

export function parseManifest(text: string, origin: string): Manifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`${origin} is not valid JSON: ${(error as Error).message}`);
  }
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.slice(0, 8).map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`${origin} is not a week manifest:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

export const serializeManifest = (manifest: Manifest): string => `${JSON.stringify(manifest, null, 2)}\n`;

/** The repository's manifest of a week, or null when there is none. */
export function loadManifest(week: string): Manifest | null {
  const file = manifestPath(week);
  if (!fs.existsSync(file)) return null;
  return parseManifest(fs.readFileSync(file, 'utf8'), path.relative(PATHS.root, file));
}

export function saveManifest(manifest: Manifest): void {
  fs.mkdirSync(weeksDir(), {recursive: true});
  fs.writeFileSync(manifestPath(manifest.week), serializeManifest(manifest));
}

/** Every week the repository has a manifest for, oldest first. */
export function listWeeks(): string[] {
  if (!fs.existsSync(weeksDir())) return [];
  return fs
    .readdirSync(weeksDir())
    .filter((name) => /^\d{4}-W\d{2}\.json$/.test(name))
    .map((name) => name.replace(/\.json$/, ''))
    .sort();
}

export function loadAllManifests(): Manifest[] {
  return listWeeks().map((week) => loadManifest(week)!);
}

/**
 * The day each language's video of a topic is published, as the week records
 * have it: the date of the earliest slot of the topic in that language that is
 * still to go out, or went out. A language with no such slot is left out: its
 * day is not known until a week gives it one.
 */
export function publishDays(topicId: string, manifests: readonly Manifest[]): Partial<Record<Language, string>> {
  const days: Partial<Record<Language, string>> = {};
  for (const slot of manifests.flatMap((manifest) => manifest.slots)) {
    if (slot.topicId !== topicId || !GOING_OUT.includes(slot.status)) continue;
    const known = days[slot.language];
    if (known === undefined || slot.date < known) days[slot.language] = slot.date;
  }
  return days;
}

const overridesSchema = z.record(z.string().regex(/^\d{4}-W\d{2}$/), z.array(z.string()));

/** The topics the owner wants first in a week, from content/weeks/overrides.json. */
export function loadOverrides(week: string): string[] {
  const file = overridesPath();
  if (!fs.existsSync(file)) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`content/weeks/overrides.json is not valid JSON: ${(error as Error).message}`);
  }
  const parsed = overridesSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error('content/weeks/overrides.json must look like {"2026-W50": ["topic-id", "another-topic"]}: a week, then the topics to make first, in order.');
  }
  return parsed.data[week] ?? [];
}

// ---------------------------------------------------------------------------
// Two copies of one week
// ---------------------------------------------------------------------------

/** How far a slot has got: a copy that knows more about a slot wins for that slot. */
function progress(slot: Slot): number {
  if (slot.videoId !== null) return 3;
  if (slot.videoSha256 !== null) return 2;
  if (slot.status === 'failed' || slot.attempts > 0) return 1;
  return 0;
}

/**
 * One manifest from the repository's copy and the storage copy of a week.
 *
 * They differ when a run could not push its commit (the storage copy is
 * ahead) or when storage could not be written (the repository is ahead). Per
 * slot, the copy that got further is kept: above all, a slot that records an
 * upload keeps it, so a video is never taken for unposted because one copy
 * missed the news.
 */
export function mergeManifests(primary: Manifest, other: Manifest | null): Manifest {
  if (other === null || other.week !== primary.week) return primary;
  // A slot that either copy records as replaced by the owner's topic is gone from the week in both.
  const key = (slot: Slot): string => `${slot.id}/${slot.topicId}`;
  const replaced = new Map([...primary.replaced, ...other.replaced].map((slot) => [key(slot), slot]));
  const live = (slot: Slot): boolean => !replaced.has(key(slot));
  const theirs = new Map(other.slots.filter(live).map((slot) => [slot.id, slot]));
  const otherIsNewer = other.updatedAt > primary.updatedAt;
  const slots: Slot[] = [];
  for (const slot of primary.slots) {
    const twin = theirs.get(slot.id);
    theirs.delete(slot.id);
    if (!live(slot)) {
      if (twin) slots.push(twin);
      continue;
    }
    if (!twin || twin.topicId !== slot.topicId) {
      slots.push(slot);
      continue;
    }
    if (progress(twin) !== progress(slot)) slots.push(progress(twin) > progress(slot) ? twin : slot);
    // As far along in both: the copy written last holds the latest decision. A skip of a video not made yet
    // has no file to show it, and is recorded only in the copy that the decision wrote.
    else slots.push(otherIsNewer ? twin : slot);
  }
  // A slot only the other copy has was planned by a run whose commit was lost.
  for (const slot of theirs.values()) {
    if (!slots.some((mine) => mine.date === slot.date && mine.index === slot.index && mine.language === slot.language)) slots.push(slot);
  }
  return {...primary, slots: sortSlots(slots), replaced: sortSlots([...replaced.values()]), updatedAt: primary.updatedAt > other.updatedAt ? primary.updatedAt : other.updatedAt};
}

/** A manifest as text without its updatedAt, to tell whether anything but the time of writing changed. */
export const manifestContent = (manifest: Manifest): string => serializeManifest({...manifest, updatedAt: ''});

const LANGUAGE_ORDER = new Map(LANGUAGES.map((language, index) => [language, index]));

/** By publish time, then language: the order the week happens in. */
export const sortSlots = (slots: Slot[]): Slot[] =>
  [...slots].sort((a, b) => a.publishAt.localeCompare(b.publishAt) || a.date.localeCompare(b.date) || a.index - b.index || (LANGUAGE_ORDER.get(a.language)! - LANGUAGE_ORDER.get(b.language)!));
