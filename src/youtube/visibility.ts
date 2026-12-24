/**
 * Whether videos that were uploaded private with a publish time really went
 * public at that time. A read, one quota unit per 50 videos.
 *
 * The upload itself can only confirm "private, scheduled": that is what was
 * asked for. Until 2 November 2026 YouTube kept every upload from an
 * unverified API project private for good; the API documentation now says it
 * no longer does, but if a project is still held to the old rule, the first
 * sign is a scheduled video that is still private after its time. Looking is
 * the only way to know.
 */
import type {youtube_v3} from '@googleapis/youtube';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import type {YoutubeCredentials} from './credentials';
import {YoutubeError, classify, explain, readError} from './errors';
import {createYoutubeClient, type UploadDeps} from './upload';

export type Visibility = {
  videoId: string;
  /** False when YouTube has no such video (deleted, or rejected and removed). */
  found: boolean;
  privacyStatus: string | null;
  publishAt: string | null;
  uploadStatus: string | null;
};

const BATCH = 50;
const BACKOFF_MS = [1_000, 4_000];

export async function readVisibility(credentials: YoutubeCredentials, videoIds: readonly string[], language: Language, deps: UploadDeps = {}): Promise<Map<string, Visibility>> {
  const client = deps.client ?? createYoutubeClient(credentials);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const result = new Map<string, Visibility>();
  for (let start = 0; start < videoIds.length; start += BATCH) {
    const ids = videoIds.slice(start, start + BATCH);
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await client.videos.list({part: ['status'], id: [...ids]}, {retry: false, timeout: 60_000});
        const items = new Map((response.data.items ?? []).filter((item) => item.id).map((item) => [item.id!, item]));
        for (const id of ids) {
          const item = items.get(id);
          result.set(id, {
            videoId: id,
            found: item !== undefined,
            privacyStatus: item?.status?.privacyStatus ?? null,
            publishAt: item?.status?.publishAt ?? null,
            uploadStatus: item?.status?.uploadStatus ?? null,
          });
        }
        break;
      } catch (error) {
        const facts = readError(error);
        const wait = BACKOFF_MS[attempt];
        if (classify(facts) === 'rejected' || wait === undefined) throw explain(facts, 'check whether the scheduled videos went public', {language});
        await sleep(wait);
      }
    }
  }
  return result;
}

/** What to tell the owner about a scheduled video that is still private after its time. */
export function heldPrivateAdvice(url: string): string {
  return (
    `${url} is still PRIVATE after its publish time, so YouTube did not publish it. Nothing was uploaded again.\n` +
    '  Open it in YouTube Studio and set it to Public by hand. If Studio does not let you, your Google Cloud project is being held to YouTube\'s old rule ' +
    'that keeps uploads from unaudited API projects private: apply for the API compliance audit (https://support.google.com/youtube/contact/yt_api_form), ' +
    'and until it passes, upload the .mp4 from the Posted folder by hand in Studio. See "Switching to public" in docs/YOUTUBE_SETUP.md.'
  );
}

/** The two calls a change of schedule makes. The real client has them; tests pass a stand-in. */
export type ScheduleApi = {
  videos: {
    list(params: {part: string[]; id: string[]}, options?: {retry?: boolean; timeout?: number}): Promise<{data: youtube_v3.Schema$VideoListResponse}>;
    update(params: {part: string[]; requestBody: youtube_v3.Schema$Video}, options?: {retry?: boolean; timeout?: number}): Promise<{data: youtube_v3.Schema$Video}>;
  };
};

export type ScheduleDeps = {client?: ScheduleApi; sleep?: (ms: number) => Promise<void>};

/** Quota of one change: the read before it (1) and videos.update (50). */
export const SCHEDULE_CHANGE_UNITS = 51;

export type ScheduleResult = {
  /** What YouTube shows now. */
  privacyStatus: string | null;
  publishAt: string | null;
  /** False when YouTube already showed what was asked, or it is too late. */
  changed: boolean;
  /** The video is public already: no schedule can take that back. */
  tooLate: boolean;
};

const studio = (videoId: string): string => `https://studio.youtube.com/video/${videoId}/edit`;

/**
 * Take a private, scheduled video off its schedule (publishAt null), or put a
 * private video that was taken off back on one. It stays private either way.
 *
 * videos.update replaces every field of the status part it is sent, except the
 * made-for-kids and synthetic-media declarations, so the others are read first
 * and sent back as they were; publishAt is left out to take the schedule away.
 * The answer is checked: a change YouTube did not make is an error, with the
 * Studio link to make it by hand.
 */
export async function setPublishTime(
  credentials: YoutubeCredentials,
  videoId: string,
  publishAt: string | null,
  language: Language,
  deps: ScheduleDeps = {},
): Promise<ScheduleResult> {
  const client = deps.client ?? (createYoutubeClient(credentials) as unknown as ScheduleApi);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const action = publishAt === null ? 'take the video off its schedule' : 'schedule the video again';

  let status: youtube_v3.Schema$VideoStatus | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await client.videos.list({part: ['status'], id: [videoId]}, {retry: false, timeout: 60_000});
      const item = (response.data.items ?? []).find((entry) => entry.id === videoId);
      if (!item) throw new YoutubeError(`The ${LANGUAGE_INFO[language].name} video ${videoId} is not on YouTube any more, so its schedule cannot be changed.`, {reason: 'not-found', videoId});
      status = item.status ?? {};
      break;
    } catch (error) {
      if (error instanceof YoutubeError) throw error;
      const facts = readError(error);
      const wait = BACKOFF_MS[attempt];
      if (classify(facts) === 'rejected' || wait === undefined) throw explain(facts, `read the video before trying to ${action}`, {language});
      await sleep(wait);
    }
  }

  const now = {privacyStatus: status.privacyStatus ?? null, publishAt: status.publishAt ?? null};
  if (now.privacyStatus === 'public') return {...now, changed: false, tooLate: true};
  // Unlisted, or anything but private: the owner changed it in Studio, and it is left as they set it.
  if (now.privacyStatus !== 'private') return {...now, changed: false, tooLate: false};
  if (publishAt === null && now.publishAt === null) return {...now, changed: false, tooLate: false};
  if (publishAt !== null && now.publishAt !== null && Math.abs(Date.parse(now.publishAt) - Date.parse(publishAt)) < 60_000) return {...now, changed: false, tooLate: false};

  const next: youtube_v3.Schema$VideoStatus = {privacyStatus: 'private'};
  if (status.embeddable !== undefined && status.embeddable !== null) next.embeddable = status.embeddable;
  if (status.license) next.license = status.license;
  if (status.publicStatsViewable !== undefined && status.publicStatsViewable !== null) next.publicStatsViewable = status.publicStatsViewable;
  if (publishAt !== null) next.publishAt = new Date(publishAt).toISOString();

  let updated: youtube_v3.Schema$Video;
  for (let attempt = 0; ; attempt++) {
    try {
      updated = (await client.videos.update({part: ['status'], requestBody: {id: videoId, status: next}}, {retry: false, timeout: 60_000})).data;
      break;
    } catch (error) {
      const facts = readError(error);
      const delivery = classify(facts);
      const wait = BACKOFF_MS[attempt];
      // A write is sent again only when it cannot have been carried out.
      if ((delivery !== 'not-sent' && delivery !== 'busy') || wait === undefined) {
        const reason = explain(facts, action, {language, outcomeUnknown: delivery === 'unknown'});
        throw new YoutubeError(`${reason.message.split('\n')[0]}\n  Do it by hand in YouTube Studio: ${studio(videoId)}`, {reason: reason.reason, status: reason.status, videoId, outcomeUnknown: delivery === 'unknown'});
      }
      await sleep(wait);
    }
  }

  const after = {privacyStatus: updated.status?.privacyStatus ?? null, publishAt: updated.status?.publishAt ?? null};
  const done = after.privacyStatus === 'private' && (publishAt === null ? after.publishAt === null : after.publishAt !== null && Math.abs(Date.parse(after.publishAt) - Date.parse(publishAt)) < 60_000);
  if (!done) {
    throw new YoutubeError(
      `YouTube did not ${action}: it now shows ${after.privacyStatus ?? 'no privacy status'}${after.publishAt ? `, publishing at ${after.publishAt}` : ', with no publish time'}.\n  Do it by hand in YouTube Studio: ${studio(videoId)}`,
      {reason: 'schedule-unconfirmed', videoId},
    );
  }
  return {...after, changed: true, tooLate: false};
}
