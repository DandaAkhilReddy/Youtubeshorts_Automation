/**
 * Which version of its storyboard a video was made from, per language.
 *
 * One storyboard drives the video of every language: the same pictures, with
 * each language's own narration, narrator and YouTube text. So the video of one
 * language is made from the parts every language shares (the scenes and their
 * pictures, steps and cues, the title, the kicker, the hook) and from that
 * language's own parts, and its fingerprint covers exactly those. Tightening or
 * adding another language's script leaves it as it is; any change to what it
 * shows or says makes it a video of another storyboard, which is made again
 * before it is uploaded.
 *
 * A video made before videos recorded their fingerprint is matched by the hash
 * of the whole storyboard file, as it always was.
 *
 * So a storyboard must not change in what a made video shows or says while that
 * video is still to go out: it would be refused, and missed. One topic can have
 * such a video while it is worked on for another channel, as when the channel
 * that keeps a day free for the owner shows a topic a week after the others:
 * their videos of it, made the week before, wait for their time. The checks an
 * author runs say so (`withWaitingVideos`).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {storyboardSchema, type AnyStoryboard, type Storyboard} from '../core/storyboard';
import type {Issue} from '../core/validate';
import {loadAllManifests, type Manifest, type Slot} from '../schedule/manifest';
import {reservationFor, type Schedule} from '../schedule/settings';
import {shortDay} from '../schedule/time';
import type {Inspection} from './inspect';
import {storyboardPath} from './paths';

const sha256 = (data: string | Buffer): string => crypto.createHash('sha256').update(data).digest('hex');

/** Plain data as JSON with every object's keys in order, so the same content always reads the same, however the file is laid out. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * The fingerprint of what the video of one language is made from in a storyboard: the shared parts, and that
 * language's narration, narrator and YouTube text. Of either version: what a version 2 storyboard has besides (its
 * format, its parts, the role and the part of each scene) is shared by every language and counted as such, and a
 * version 1 storyboard, which has none of it, keeps the fingerprint it always had.
 */
export function languageFingerprint(storyboard: AnyStoryboard, language: Language): string {
  const {scenes, persona, youtube, ...shared} = storyboard;
  return sha256(
    canonical({
      language,
      shared,
      scenes: scenes.map(({narration, ...scene}) => ({...scene, narration: narration[language] ?? null})),
      persona: persona?.[language] ?? null,
      youtube: youtube[language] ?? null,
    }),
  );
}

/** A storyboard file as it is: the hash of the whole file, and the fingerprint of each language (null when the file is not a storyboard). */
export type StoryboardVersion = {sha256: string; fingerprint: (language: Language) => string | null};

export function storyboardVersion(bytes: Buffer): StoryboardVersion {
  let storyboard: Storyboard | null = null;
  try {
    const parsed = storyboardSchema.safeParse(JSON.parse(bytes.toString('utf8')));
    storyboard = parsed.success ? parsed.data : null;
  } catch {
    storyboard = null;
  }
  return {sha256: sha256(bytes), fingerprint: (language) => (storyboard === null ? null : languageFingerprint(storyboard, language))};
}

/** The storyboard of a topic as it is on disk now, or null when there is none. */
export function currentStoryboard(topicId: string): StoryboardVersion | null {
  const file = storyboardPath(topicId);
  return fs.existsSync(file) ? storyboardVersion(fs.readFileSync(file)) : null;
}

/** What a made video records about its storyboard: a produce report, or a slot of a week. */
export type MadeFrom = {storyboardSha256?: string | null; storyboardLanguageSha256?: string | null};

/**
 * Whether a video in `language` still matches its storyboard as it is now: by
 * the fingerprint of its language when it records one, otherwise by the whole
 * file. No storyboard matches nothing.
 */
export function matchesStoryboard(made: MadeFrom, storyboard: StoryboardVersion | null, language: Language): boolean {
  if (storyboard === null) return false;
  if (typeof made.storyboardLanguageSha256 === 'string') return made.storyboardLanguageSha256 === storyboard.fingerprint(language);
  return typeof made.storyboardSha256 === 'string' && made.storyboardSha256 === storyboard.sha256;
}

/** A made video of a week, and the week it is in. */
export type WeekVideo = {week: string; slot: Slot};

/**
 * The videos of a topic that were made and are still to go out (in Review or Approved, before their time) and that
 * this version of its storyboard no longer matches. The publish job refuses each one, as a video of another storyboard,
 * so it goes out only if it is made again and approved again before its time. A video on YouTube already is not among
 * them (what it was made from no longer matters), nor one skipped or missed, nor one in a slot kept free for the owner:
 * nothing more of those goes out.
 */
export function strandedVideos(topicId: string, storyboard: StoryboardVersion, weeks: readonly Manifest[], now: Date, schedule: Pick<Schedule, 'reserved'>): WeekVideo[] {
  return weeks.flatMap((manifest) =>
    manifest.slots
      .filter((slot) => slot.topicId === topicId && (slot.status === 'review' || slot.status === 'approved') && slot.videoSha256 !== null)
      .filter((slot) => Date.parse(slot.publishAt) > now.getTime() && reservationFor(schedule, slot.date, slot.index, slot.language) === null)
      .filter((slot) => !matchesStoryboard(slot, storyboard, slot.language))
      .map((slot) => ({week: manifest.week, slot})),
  );
}

/** The week records, the time and the slots kept free that the check of waiting videos goes by. */
export type WaitingContext = {weeks: readonly Manifest[]; now: Date; schedule: Pick<Schedule, 'reserved'>};

/** The week records in content/weeks and the time as they are now, with the slots the config keeps free. */
export const waitingContext = (schedule: Pick<Schedule, 'reserved'>): WaitingContext => ({weeks: loadAllManifests(), now: new Date(), schedule});

/**
 * An inspection with an error for every made video still to go out that the storyboard no longer matches
 * (`strandedVideos`), for the places an author checks or saves a storyboard: validate, and the MCP tools that read,
 * check and save one. Not for the runs that make videos: they make such a video again. `file` is the storyboard file as
 * it is on disk; left out, the file as save_storyboard would write the inspected storyboard.
 */
export function withWaitingVideos(inspection: Inspection, context: WaitingContext, file?: Buffer): Inspection {
  if (!inspection.ok) return inspection;
  const bytes = file ?? Buffer.from(`${JSON.stringify(inspection.storyboard, null, 2)}\n`);
  const stranded = strandedVideos(inspection.storyboard.topicId, storyboardVersion(bytes), context.weeks, context.now, context.schedule);
  if (stranded.length === 0) return inspection;
  const problems: Issue[] = stranded.map(({week, slot}) => {
    const name = LANGUAGE_INFO[slot.language].name;
    // A video whose record has no fingerprint is matched by the whole file: then any change at all is another storyboard.
    const keep =
      typeof slot.storyboardLanguageSha256 === 'string'
        ? `change nothing every language shares (the scenes, their pictures, labels, steps and cues, the title, the kicker, the hook), nor the ${name} narration, narrator or YouTube text; another language's narration may change`
        : 'leave the file as it was: that video was made before videos recorded which parts of their storyboard they are made from, so any change to the file makes it the video of another storyboard';
    return {
      level: 'error',
      path: `made video ${slot.id}`,
      message:
        `the ${name} video of ${shortDay(slot.date)} ${slot.time} (week ${week}, ${slot.status === 'approved' ? 'approved' : 'in Review'}) was made from another version of this storyboard and is still to go out: the publish job would refuse it, and it would be missed. ` +
        `Until it is out, ${keep}. To change it all the same, make that video again before its time (Weekly Shorts for ${week}) and approve it again.`,
    };
  });
  return {ok: false, storyboard: null, issues: [...inspection.issues, ...problems], missingLanguages: inspection.missingLanguages, readyForDaily: false};
}
