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
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import type {Language} from '../core/languages';
import {storyboardSchema, type Storyboard} from '../core/storyboard';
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

/** The fingerprint of what the video of one language is made from in a storyboard: the shared parts, and that language's narration, narrator and YouTube text. */
export function languageFingerprint(storyboard: Storyboard, language: Language): string {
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
