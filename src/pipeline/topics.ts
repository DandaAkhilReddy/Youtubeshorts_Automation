/**
 * The curriculum is the ordered backlog of topics; the ledger records what has
 * been uploaded, and two lists what is on a channel otherwise: the videos
 * handed to the owner to upload by hand, and the owner's own videos. "What do
 * we make today?" is the first curriculum entry that none of them lists for a
 * language.
 */
import fs from 'node:fs';
import {z} from 'zod';
import {FORMAT_IDS, type FormatId} from '../core/format';
import {LANGUAGES, type Language} from '../core/languages';
import {VISUAL_TYPES, youtubeMetaSchema} from '../core/storyboard';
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

const TOPIC_ID = /^[a-z0-9][a-z0-9-]{1,62}$/;

/**
 * A day of the 3-minute series: three topics, each a 3-minute Short, that together make the day's long lesson.
 * content/lessons.json lists the days in order. Since 14 December a day is one concept: video 1 explains it, video 2
 * its network layer, video 3 its hardware layer. A day may name a topic whose storyboard is not written yet: its place,
 * and so its episode number, is kept for it, the hook of the episode after it is held to no question left open
 * (`channelPreviousNext` in src/pipeline/inspect.ts), and `lesson` refuses that day until it is written. Every outro
 * names the next video, "Watch the next video: <the next topic>.", and that of a day's last video names the next day by
 * its `title` (`channelComesNext`).
 */
export const lessonSchema = z.strictObject({
  id: z.string().regex(TOPIC_ID),
  title: z.string().min(1).max(60),
  /** The day's three topics, in the order they are taught. Each is the file name of its storyboard in content/shorts3. */
  topics: z.array(z.string().regex(TOPIC_ID)).length(3),
  /** The plan of the day, for whoever writes its storyboards: the concept, in one line. Read by nothing else. */
  concept: z.string().min(1).max(300).optional(),
  /** Where daily users meet the concept, in one line: an everyday app the day's videos start from. Read by nothing else. */
  story: z.string().min(1).max(300).optional(),
  /** The working title of each of `topics`, in the same order, and what that video shows. Read by nothing else. */
  videos: z.array(z.strictObject({title: z.string().min(1).max(60), shows: z.string().min(1).max(300)})).length(3).optional(),
  /**
   * The YouTube text of the day's long video (`yts lesson`), per language, as a storyboard has its own. Without it, a
   * title, a description, tags and hashtags are made from the lesson's title and its chapters' Shorts. The chapter
   * list is never written here: it is made from where the chapters start.
   */
  youtube: z.strictObject({en: youtubeMetaSchema, hi: youtubeMetaSchema.optional(), te: youtubeMetaSchema.optional()}).optional(),
});
export type Lesson = z.infer<typeof lessonSchema>;

export const lessonsSchema = z.strictObject({
  /** What the plan of the days is, for whoever plans or writes them: read by nobody else. */
  about: z.string().optional(),
  lessons: z.array(lessonSchema).min(1),
});
export type Lessons = z.infer<typeof lessonsSchema>;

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
 * topic is published in its language and format all the same, and the series never makes it there again.
 *
 * A 3-minute Short is remade when its template changes, so its topic may be handed over again in the same language:
 * each such post records the words its take was recorded from (`spokenSha256`), and the one whose words a storyboard
 * says now is the one it was voiced as (`publishedNarrations` in src/pipeline/inspect.ts).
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
  /** The format it was made in. A record without one is a 59-second Short, as every record was before there were formats. */
  format: z.enum(FORMAT_IDS).optional(),
  /**
   * For a 3-minute Short: the fingerprint of the narration its take was recorded from, as spoken (`spokenFingerprint`
   * in src/pipeline/inspect.ts: the words of every scene, cue markers left out), as the report.json of the run that
   * made it records it. A storyboard whose narration says these words now is that video's, and counts as voiced.
   */
  spokenSha256: z.string().regex(/^[0-9a-f]{64}$/, 'the SHA-256 of the spoken narration, as 64 lowercase hex digits (spokenSha256 in the report.json of the run that made the video)').optional(),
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

/** The days of the 3-minute series (content/lessons.json). No lesson and no topic is listed twice. */
export function loadLessons(file: string = PATHS.lessons): Lessons {
  const parsed = lessonsSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!parsed.success) {
    const where = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'the file'}: ${issue.message}`).join('; ');
    throw new Error(`content/lessons.json must look like {"lessons": [{"id": "...", "title": "...", "topics": ["...", "...", "..."]}]}, each lesson with exactly three topic ids (${where}).`);
  }
  const lessons = new Set<string>();
  const topics = new Set<string>();
  for (const lesson of parsed.data.lessons) {
    if (lessons.has(lesson.id)) throw new Error(`content/lessons.json lists lesson "${lesson.id}" twice`);
    lessons.add(lesson.id);
    for (const topic of lesson.topics) {
      if (topics.has(topic)) throw new Error(`content/lessons.json lists topic "${topic}" twice: a topic has one place in the series, which is its episode number`);
      topics.add(topic);
    }
  }
  return parsed.data;
}

/**
 * The episode number of a 3-minute Short: the 1-based place of its topic in the lessons' topics laid end to end.
 * A topic no lesson lists has none, and its header draws no number.
 */
export function lessonEpisode(lessons: Lessons, topicId: string): number | null {
  const index = lessons.lessons.flatMap((lesson) => lesson.topics).indexOf(topicId);
  return index < 0 ? null : index + 1;
}

/**
 * The episode number a video of a topic shows in its header, in the series of its format: a 59-second Short is
 * numbered by the curriculum (content/curriculum.json), a 3-minute Short by the lessons (content/lessons.json).
 * Null when the project has no such list, or the list does not name the topic.
 */
export function episodeOf(topicId: string, format: FormatId = 'short59'): number | null {
  if (format === 'short3') return fs.existsSync(PATHS.lessons) ? lessonEpisode(loadLessons(), topicId) : null;
  return fs.existsSync(PATHS.curriculum) ? episodeNumber(loadCurriculum(), topicId) : null;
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

/**
 * The video of a topic handed over to be uploaded by hand in a language and a format (the 59-second Short unless
 * another is named), if there is one. A post of one format says nothing about a video of the other: a 3-minute Short
 * and a 59-second Short of the same topic are two videos.
 */
export const handedOver = (posts: readonly ManualPost[], topicId: string, language: Language, format: FormatId = 'short59'): ManualPost | undefined =>
  posts.find((post) => post.topicId === topicId && post.language === language && (post.format ?? 'short59') === format);

/**
 * The 3-minute Short of a topic handed over in a language whose take was recorded from these spoken words
 * (`spokenSha256`), if there is one: of the posts of a topic remade since, the one of the narration as it is now.
 */
export const handedOverSpoken = (posts: readonly ManualPost[], topicId: string, language: Language, spokenSha256: string): ManualPost | undefined =>
  posts.find((post) => post.topicId === topicId && post.language === language && post.format === 'short3' && post.spokenSha256 === spokenSha256);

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
