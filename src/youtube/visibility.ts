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
import type {Language} from '../core/languages';
import type {YoutubeCredentials} from './credentials';
import {classify, explain, readError} from './errors';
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
