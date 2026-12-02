/**
 * The curriculum is the ordered backlog of topics; the ledger records what has
 * been uploaded, and two lists what is on a channel otherwise: the videos
 * handed to the owner to upload by hand, and the owner's own videos. "What do
 * we make today?" is the first curriculum entry that none of them lists for a
 * language.
 */
import fs from 'node:fs';
import {z} from 'zod';
import {LANGUAGES, type Language} from '../core/languages';
import {VISUAL_TYPES} from '../core/storyboard';
import {PATHS} from './paths';

export const topicSchema = z.strictObject({
  /** Kebab-case id; also the storyboard file name. */
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/),
  /** Concept name shown in the video header. */
  title: z.string().min(1).max(28),
  /** Area of system design, shown above the title. */
  kicker: z.string().min(1).max(24),
  /** One sentence: what the viewer will understand after 59 seconds. */
  summary: z.string().min(1).max(240),
  /** The three to five facts the script must get across, in order. */
  keyPoints: z.array(z.string().min(1).max(200)).min(3).max(5),
  /** What to draw: which boxes exist and what moves between them. */
  visualHint: z.string().min(1).max(400),
  /** Scene types that suit the topic best. */
  visuals: z.array(z.enum(VISUAL_TYPES)).min(1).max(3),
});
export type Topic = z.infer<typeof topicSchema>;

export const curriculumSchema = z.strictObject({
  series: z.string().min(1),
  topics: z.array(topicSchema).min(1),
});
export type Curriculum = z.infer<typeof curriculumSchema>;

const publicationSchema = z.strictObject({
  topicId: z.string(),
  language: z.enum(LANGUAGES),
  videoId: z.string(),
  url: z.string(),
  channelId: z.string().nullable(),
  privacyStatus: z.string(),
  publishedAt: z.string(),
});
export type Publication = z.infer<typeof publicationSchema>;

export const ledgerSchema = z.strictObject({published: z.array(publicationSchema)});
export type Ledger = z.infer<typeof ledgerSchema>;

/**
 * A video the owner posted on a topic themselves, in one language: their on-camera Sunday video on that Sunday's
 * topic, for example. Recorded in content/own-videos.json, apart from the ledger: nothing of the
 * series was uploaded, so the publish job has nothing to check or change, and the workflows never write this file.
 */
export const ownVideoSchema = z.strictObject({
  topicId: z.string(),
  language: z.enum(LANGUAGES),
  /** The day it went out, YYYY-MM-DD. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Where it is, when the owner said. */
  url: z.string().nullable(),
});
export type OwnVideo = z.infer<typeof ownVideoSchema>;
const ownVideosSchema = z.strictObject({videos: z.array(ownVideoSchema)});

/**
 * A video of the series handed to the owner, who uploads it to YouTube by hand: how a channel runs while the
 * pipeline does not upload to it. Recorded in content/manual-posts.json, apart from the ledger: nothing was uploaded
 * through the API, so the publish job has nothing to check or change, and the workflows never write this file. Its
 * topic is published in its language all the same, and the series never makes it there again.
 */
export const manualPostSchema = z.strictObject({
  /** The day it was handed over, YYYY-MM-DD. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  topicId: z.string(),
  language: z.enum(LANGUAGES),
  /** Its episode number, as its header shows it. */
  episode: z.number().int().positive(),
  /** The YouTube title it was handed over with. */
  title: z.string().min(1),
});
export type ManualPost = z.infer<typeof manualPostSchema>;
const manualPostsSchema = z.strictObject({about: z.string().optional(), posts: z.array(manualPostSchema)});

export function loadCurriculum(file: string = PATHS.curriculum): Curriculum {
  const curriculum = curriculumSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  const seen = new Set<string>();
  for (const topic of curriculum.topics) {
    if (seen.has(topic.id)) throw new Error(`Curriculum lists topic "${topic.id}" twice`);
    seen.add(topic.id);
  }
  return curriculum;
}

export function loadLedger(file: string = PATHS.ledger): Ledger {
  if (!fs.existsSync(file)) return {published: []};
  return ledgerSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
}

export function saveLedger(ledger: Ledger, file: string = PATHS.ledger): void {
  fs.writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
}

/** The owner's own videos (content/own-videos.json); none when the file does not exist. */
export function loadOwnVideos(file: string = PATHS.ownVideos): OwnVideo[] {
  if (!fs.existsSync(file)) return [];
  const parsed = ownVideosSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!parsed.success) {
    throw new Error('content/own-videos.json must look like {"videos": [{"topicId": "...", "language": "en", "date": "YYYY-MM-DD", "url": null}]}. Record a video with: npm run yts -- own <topic> -l <language>');
  }
  return parsed.data.videos;
}

export function saveOwnVideos(videos: readonly OwnVideo[], file: string = PATHS.ownVideos): void {
  fs.writeFileSync(file, `${JSON.stringify({videos}, null, 2)}\n`);
}

/** The videos handed to the owner to upload by hand (content/manual-posts.json); none when the file does not exist. */
export function loadManualPosts(file: string = PATHS.manualPosts): ManualPost[] {
  if (!fs.existsSync(file)) return [];
  const parsed = manualPostsSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!parsed.success) {
    const where = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'the file'}: ${issue.message}`).join('; ');
    throw new Error(
      `content/manual-posts.json must look like {"about": "...", "posts": [{"date": "YYYY-MM-DD", "topicId": "...", "language": "en", "episode": 1, "title": "..."}]} (${where}). ` +
        'Each listed video counts as published in its language, so a broken list would let the series make a handed-over topic again.',
    );
  }
  return parsed.data.posts;
}

/** The video of a topic handed over to be uploaded by hand in a language, if there is one. */
export const handedOver = (posts: readonly ManualPost[], topicId: string, language: Language): ManualPost | undefined =>
  posts.find((post) => post.topicId === topicId && post.language === language);

/**
 * Whether a topic needs no video of the series in a language: the series published one there (through the API, or
 * handed over to be uploaded by hand: `handed`, content/manual-posts.json), or the owner posted their own.
 */
export const isCovered = (ledger: Ledger, own: readonly OwnVideo[], topicId: string, language: Language, handed: readonly ManualPost[] = []): boolean =>
  isPublished(ledger, topicId, language) || own.some((video) => video.topicId === topicId && video.language === language) || handedOver(handed, topicId, language) !== undefined;

/** Whether the ledger records an upload of the topic in the language (one handed over to be uploaded by hand is not in it: see isCovered). */
export const isPublished = (ledger: Ledger, topicId: string, language: Language): boolean =>
  ledger.published.some((entry) => entry.topicId === topicId && entry.language === language);

/** 1-based position of a topic in the series, used as the episode number. */
export function episodeNumber(curriculum: Curriculum, topicId: string): number | null {
  const index = curriculum.topics.findIndex((topic) => topic.id === topicId);
  return index < 0 ? null : index + 1;
}

/**
 * The first topic that is not yet published (through the API, or handed over to be uploaded by hand), or covered by
 * the owner's own video, in every one of `languages`.
 */
export function nextTopic(curriculum: Curriculum, ledger: Ledger, languages: readonly Language[], own: readonly OwnVideo[] = [], handed: readonly ManualPost[] = []): Topic | null {
  return curriculum.topics.find((topic) => languages.some((language) => !isCovered(ledger, own, topic.id, language, handed))) ?? null;
}
