/**
 * Uploads one finished Short to the channel of its language.
 *
 * The order of operations is what keeps an unattended job safe:
 *  1. check the request locally (a rejected request still costs quota)
 *  2. ask YouTube which channel the token belongs to, and stop if it is the wrong
 *     one, or if the video would be visible and no channel is configured to compare with
 *  3. look for a video with the same title already on the channel, so a re-run
 *     after a crash or a lost ledger never publishes the same Short twice
 *  4. insert, always with an explicit privacy status
 *  5. read the video back and confirm it is on that channel with the privacy that was asked for
 *  6. captions and playlist, where a failure is a warning and not a failed upload
 */
import fs from 'node:fs';
import {youtube, type youtube_v3} from '@googleapis/youtube';
import {OAuth2Client} from 'google-auth-library';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {REFRESH_TOKEN_ENV, type YoutubeCredentials} from './credentials';
import {YoutubeError, classify, explain, readError, type ErrorFacts} from './errors';
import {checkVideoMetadata} from './metadata';

export type PrivacyStatus = 'private' | 'unlisted' | 'public';

export type UploadRequest = {
  file: string;
  language: Language;
  metadata: {title: string; description: string; tags: string[]};
  privacyStatus: PrivacyStatus;
  /** ISO time to go public. Only valid with privacyStatus "private". */
  publishAt?: string | null;
  categoryId: string;
  containsSyntheticMedia: boolean;
  /**
   * The video is narrated in a voice marked as a clone of a real person's voice ("clone": true in
   * config/channel.json). YouTube requires the altered or synthetic content label for it, so such a request must
   * say containsSyntheticMedia true; one that does not is refused before anything is sent.
   */
  clonedVoice: boolean;
  notifySubscribers: boolean;
  captionsFile?: string | null;
  playlistId?: string | null;
  expectedChannelId?: string | null;
};

export type UploadResult = {
  videoId: string;
  url: string;
  channelId: string;
  channelTitle: string;
  privacyStatus: string;
  uploadStatus: string;
  captionsUploaded: boolean;
  addedToPlaylist: boolean;
  warnings: string[];
};

type CallOptions = {retry?: boolean; timeout?: number};
type Reply<T> = Promise<{data: T}>;
type MediaBody = {mimeType: string; body: NodeJS.ReadableStream};

/** The part of the YouTube client this module calls. The real client satisfies it; tests pass a fake. */
export type YoutubeApi = {
  channels: {
    list(params: {part: string[]; mine: boolean}, options?: CallOptions): Reply<youtube_v3.Schema$ChannelListResponse>;
  };
  videos: {
    insert(
      params: {part: string[]; notifySubscribers: boolean; requestBody: youtube_v3.Schema$Video; media: MediaBody},
      options?: CallOptions,
    ): Reply<youtube_v3.Schema$Video>;
    list(params: {part: string[]; id: string[]}, options?: CallOptions): Reply<youtube_v3.Schema$VideoListResponse>;
  };
  captions: {
    insert(
      params: {part: string[]; requestBody: youtube_v3.Schema$Caption; media: MediaBody},
      options?: CallOptions,
    ): Reply<youtube_v3.Schema$Caption>;
    list(params: {part: string[]; videoId: string}, options?: CallOptions): Reply<youtube_v3.Schema$CaptionListResponse>;
  };
  playlistItems: {
    insert(
      params: {part: string[]; requestBody: youtube_v3.Schema$PlaylistItem},
      options?: CallOptions,
    ): Reply<youtube_v3.Schema$PlaylistItem>;
    list(
      params: {part: string[]; playlistId: string; videoId?: string; maxResults?: number},
      options?: CallOptions,
    ): Reply<youtube_v3.Schema$PlaylistItemListResponse>;
  };
};

export type UploadDeps = {
  client?: YoutubeApi;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
};

const PRIVACY_STATUSES: readonly string[] = ['private', 'unlisted', 'public'];

// The client library retries on its own by default. Every call here switches
// that off so that the rules below are the only retry policy: a video insert
// that is silently re-sent could publish the same Short twice.
const QUICK_CALL: CallOptions = {retry: false, timeout: 60_000};
const UPLOAD_CALL: CallOptions = {retry: false, timeout: 10 * 60_000};

/** Waits before the 2nd, 3rd and 4th attempt of a read. */
const READ_BACKOFF_MS = [1_000, 4_000, 15_000];
/**
 * Waits before the 2nd and 3rd attempt of a write. Kept to three attempts in
 * total because every attempt at a video insert spends one of the project's
 * 100 upload calls for the day, whether or not it succeeds.
 */
const WRITE_BACKOFF_MS = [5_000, 30_000];

/** A new video can take a moment to become readable by id. */
const APPEAR_POLLS = 4;
const APPEAR_WAIT_MS = 3_000;
/** How long to watch processing for a rejection (duplicate, too long, ...) before reporting the upload. */
const PROCESSING_POLLS = 6;
const PROCESSING_WAIT_MS = 10_000;
/** Pause before looking for a video whose insert ended without an answer. */
const RECONCILE_WAIT_MS = 20_000;
/** One page of the uploads playlist: about seven weeks of daily Shorts. */
const RECENT_UPLOADS = 50;

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const shortUrl = (videoId: string): string => `https://www.youtube.com/shorts/${videoId}`;
const studioUrl = (videoId: string): string => `https://studio.youtube.com/video/${videoId}/edit`;

/**
 * The real client. Every request it makes, token refreshes included, goes
 * through the auth client's transport, so tests can pass a `fetchImplementation`
 * and exercise the real library without touching the network.
 */
export function createYoutubeClient(
  credentials: YoutubeCredentials,
  transport: {fetchImplementation?: typeof fetch} = {},
): YoutubeApi {
  const auth = new OAuth2Client({
    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,
    transporterOptions: transport,
  });
  auth.setCredentials({refresh_token: credentials.refreshToken});
  return youtube({version: 'v3', auth});
}

type Context = {
  client: YoutubeApi;
  sleep: (ms: number) => Promise<void>;
  language: Language | null;
};

/**
 * Run one API call with the retry rules.
 *
 * Reads are safe to repeat, so anything that looks temporary is retried.
 * Writes are repeated only when the failure says nothing was created: the
 * request never left (DNS, connection refused, token refresh failed) or the
 * server answered that it would not process it (429, 503). A dropped
 * connection, a timeout or a 500 leaves the outcome unknown and is handed back
 * to the caller with `outcomeUnknown` set.
 *
 * The video insert does not go through here: see `insertVideo`.
 */
async function call<T>(context: Context, mode: 'read' | 'write', action: string, run: () => Promise<T>): Promise<T> {
  const waits = mode === 'read' ? READ_BACKOFF_MS : WRITE_BACKOFF_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (error instanceof YoutubeError) throw error;
      const facts = readError(error);
      const delivery = classify(facts);
      const retryable = delivery === 'not-sent' || delivery === 'busy' || delivery === 'unavailable' || (mode === 'read' && delivery === 'unknown');
      const wait = waits[attempt];
      if (!retryable || wait === undefined) {
        throw explain(facts, action, {language: context.language, outcomeUnknown: mode === 'write' && delivery === 'unknown'});
      }
      await context.sleep(wait);
    }
  }
}

type Channel = {channelId: string; channelTitle: string; uploadsPlaylistId: string | null};

async function identifyChannel(context: Context): Promise<Channel> {
  const response = await call(context, 'read', 'find out which YouTube channel this token belongs to', () =>
    context.client.channels.list({part: ['snippet', 'contentDetails'], mine: true}, QUICK_CALL),
  );
  const channel = response.data.items?.[0];
  if (!channel?.id) {
    throw new YoutubeError(
      'The Google account behind this token has no YouTube channel.\n' +
        `  Create the channel at youtube.com, then run the auth script again: npx tsx scripts/youtube-auth.ts --language ${context.language ?? '<en|hi|te>'}`,
      {reason: 'no-channel'},
    );
  }
  return {
    channelId: channel.id,
    channelTitle: channel.snippet?.title ?? '',
    uploadsPlaylistId: channel.contentDetails?.relatedPlaylists?.uploads ?? null,
  };
}

/** Which channel a set of credentials uploads to. Costs 1 quota unit. */
export async function whoAmI(
  credentials: YoutubeCredentials,
  deps: UploadDeps = {},
): Promise<{channelId: string; channelTitle: string}> {
  const context: Context = {
    client: deps.client ?? createYoutubeClient(credentials),
    sleep: deps.sleep ?? defaultSleep,
    language: null,
  };
  const {channelId, channelTitle} = await identifyChannel(context);
  return {channelId, channelTitle};
}

function checkRequest(request: UploadRequest, now: Date): void {
  const problems: string[] = [];
  const language = LANGUAGE_INFO[request.language];
  if (language === undefined) {
    throw new YoutubeError(`Refusing to upload: unknown language "${String(request.language)}". Use en, hi or te.`, {
      reason: 'invalid-request',
    });
  }

  if (!PRIVACY_STATUSES.includes(request.privacyStatus)) {
    // Since November 2026 YouTube publishes an upload as PUBLIC when no privacy
    // status is sent, so a missing or misspelt value must stop here.
    problems.push(
      `privacyStatus is ${request.privacyStatus === undefined ? 'missing' : `"${String(request.privacyStatus)}"`}. ` +
        'YouTube would publish the video as public. Set youtube.privacyStatus in config/channel.json to "private", "unlisted" or "public"',
    );
  }
  if (typeof request.containsSyntheticMedia !== 'boolean') {
    problems.push('containsSyntheticMedia must be true or false (youtube.containsSyntheticMedia in config/channel.json)');
  }
  if (typeof request.clonedVoice !== 'boolean') {
    problems.push('clonedVoice must be true or false: whether the narration is in a voice marked as a clone ("clone": true in config/channel.json)');
  } else if (request.clonedVoice && request.containsSyntheticMedia !== true) {
    problems.push(
      'the video is narrated in a clone of a real person\'s voice ("clone": true in config/channel.json), and YouTube requires the altered or synthetic content label for it: ' +
        'the request must say containsSyntheticMedia true, whatever youtube.containsSyntheticMedia says',
    );
  }
  if (typeof request.notifySubscribers !== 'boolean') {
    problems.push('notifySubscribers must be true or false (youtube.notifySubscribers in config/channel.json)');
  }
  if (typeof request.categoryId !== 'string' || !/^\d+$/.test(request.categoryId)) {
    problems.push('categoryId must be a number in quotes, for example "27" for Education (youtube.categoryId in config/channel.json)');
  }

  if (request.publishAt !== undefined && request.publishAt !== null) {
    const at = Date.parse(request.publishAt);
    if (Number.isNaN(at)) {
      problems.push(`publishAt "${request.publishAt}" is not a date. Use ISO format, for example 2026-12-01T13:30:00Z`);
    } else if (request.privacyStatus !== 'private') {
      problems.push('publishAt only works together with privacyStatus "private"; YouTube makes the video public at that time');
    } else if (at <= now.getTime()) {
      // YouTube treats a past publishAt as "publish now", which would turn a private upload public.
      problems.push(`publishAt ${request.publishAt} is in the past, and YouTube would publish the video immediately. Choose a future time`);
    }
  }

  if (request.metadata === undefined || request.metadata === null) {
    problems.push('metadata (title, description, tags) is missing');
  } else {
    problems.push(...checkVideoMetadata(request.metadata));
  }

  let size: number | null = null;
  try {
    const stat = fs.statSync(request.file);
    size = stat.isFile() ? stat.size : null;
  } catch {
    size = null;
  }
  if (size === null) problems.push(`the video file ${request.file} does not exist. Render the video before uploading`);
  else if (size === 0) problems.push(`the video file ${request.file} is empty. Render it again`);

  if (problems.length > 0) {
    throw new YoutubeError(
      `Refusing to upload the ${language.name} video. Nothing was sent to YouTube.\n${problems.map((problem) => `  - ${problem}`).join('\n')}`,
      {reason: 'invalid-request'},
    );
  }
}

function insertParams(request: UploadRequest): Parameters<YoutubeApi['videos']['insert']>[0] {
  const languageCode = LANGUAGE_INFO[request.language].youtube;
  const status: youtube_v3.Schema$VideoStatus = {
    privacyStatus: request.privacyStatus,
    // The series explains system design to developers; it is not directed at
    // children. Left unset, the audience falls back to a channel default.
    selfDeclaredMadeForKids: false,
    containsSyntheticMedia: request.containsSyntheticMedia,
  };
  if (request.publishAt) status.publishAt = new Date(request.publishAt).toISOString();

  return {
    // A part that is not listed is ignored even when the body carries it, so
    // paidProductPlacementDetails has to be named for the declaration to count.
    part: ['snippet', 'status', 'paidProductPlacementDetails'],
    notifySubscribers: request.notifySubscribers,
    requestBody: {
      snippet: {
        title: request.metadata.title,
        description: request.metadata.description,
        tags: request.metadata.tags,
        categoryId: request.categoryId,
        defaultLanguage: languageCode,
        defaultAudioLanguage: languageCode,
      },
      status,
      // Since 2026-11-16 an omitted value no longer means "no paid placement".
      paidProductPlacementDetails: {hasPaidProductPlacement: false},
    },
    // A fresh stream per attempt: a stream that has been read cannot be sent again.
    media: {mimeType: 'video/mp4', body: fs.createReadStream(request.file)},
  };
}

/**
 * The id of a video on the channel's uploads list that has exactly this title
 * and is not marked as another language, if any.
 */
async function findUploadByTitle(context: Context, channel: Channel, title: string, languageCode: string): Promise<string | null> {
  const playlistId = channel.uploadsPlaylistId;
  if (playlistId === null) return null;
  let response;
  try {
    response = await call(context, 'read', 'list the recent uploads of the channel', () =>
      context.client.playlistItems.list({part: ['snippet'], playlistId, maxResults: RECENT_UPLOADS}, QUICK_CALL),
    );
  } catch (error) {
    // A channel that has never uploaded has no uploads playlist yet.
    if (error instanceof YoutubeError && error.status === 404) return null;
    throw error;
  }
  // Compared in one Unicode normal form: the same Telugu or Devanagari title
  // can be spelt with different code point sequences and still be the same text.
  const canonical = (text: string): string => text.normalize('NFC').trim();
  const wanted = canonical(title);
  const ids = (response.data.items ?? [])
    .filter((item) => canonical(item.snippet?.title ?? '') === wanted)
    .map((item) => item.snippet?.resourceId?.videoId)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  if (ids.length === 0) return null;

  // When two languages share one channel, a mostly-English title can be the
  // same in both. A video that declares another language is a different Short,
  // and taking it for this one would leave this language unpublished for good.
  let declared: Map<string, string>;
  try {
    const details = await call(context, 'read', 'read the earlier upload with the same title', () =>
      context.client.videos.list({part: ['snippet'], id: ids}, QUICK_CALL),
    );
    declared = new Map(
      (details.data.items ?? []).flatMap((video) => (video.id && video.snippet?.defaultLanguage ? [[video.id, video.snippet.defaultLanguage.toLowerCase()] as const] : [])),
    );
  } catch {
    // The title matched and the language could not be checked: assume it is
    // the same video, because the other mistake uploads it twice.
    return ids[0] ?? null;
  }
  return ids.find((id) => (declared.get(id) ?? languageCode).split('-')[0] === languageCode) ?? null;
}

/**
 * Send the file and return the id of the video on the channel.
 *
 * Stricter than `call`, because a second insert that should not have happened
 * is a second public video:
 *  - never sent, or turned away with 429: send again after a pause
 *  - 503: look on the channel first and send again only if the video is not there
 *  - dropped connection, timeout, 500, 502, 504: look on the channel, and if the
 *    video is not there stop; the next run looks again before it uploads
 * Three attempts at most, since each one spends one of the day's 100 upload calls.
 */
async function insertVideo(context: Context, request: UploadRequest, channel: Channel, warnings: string[]): Promise<string> {
  const language = LANGUAGE_INFO[request.language];
  const action = `upload the ${language.name} video`;
  const title = request.metadata.title;

  for (let attempt = 1; ; attempt++) {
    let facts: ErrorFacts;
    try {
      const inserted = await context.client.videos.insert(insertParams(request), UPLOAD_CALL);
      const videoId = inserted.data.id;
      if (!videoId) {
        throw new YoutubeError(
          `YouTube accepted the ${language.name} upload but did not return a video id.\n` +
            `  Check https://studio.youtube.com (channel "${channel.channelTitle}") before running again; the next run will pick the video up by its title if it is there.`,
          {reason: 'no-video-id', outcomeUnknown: true},
        );
      }
      if (attempt > 1) {
        warnings.push(`The upload needed ${attempt} attempts. Each attempt spends one of the project's 100 upload calls for the day.`);
      }
      return videoId;
    } catch (error) {
      if (error instanceof YoutubeError) throw error;
      facts = readError(error);
    }

    const delivery = classify(facts);
    if (delivery === 'rejected') throw explain(facts, action, {language: context.language});

    if (delivery === 'unknown' || delivery === 'unavailable') {
      const outcomeUnknown = (): YoutubeError =>
        new YoutubeError(
          `${explain(facts, action, {language: context.language}).message.split('\n')[0]}\n` +
            `  The upload was cut off, and it is not certain whether YouTube kept the video. It was not sent again, to avoid publishing it twice.\n` +
            `  Run the job again in a few minutes: it looks for a video with this title on the channel first and continues from there. ` +
            `You can also check https://studio.youtube.com (channel "${channel.channelTitle}").`,
          {reason: 'upload-outcome-unknown', status: facts.status, outcomeUnknown: true},
        );
      await context.sleep(RECONCILE_WAIT_MS);
      let found: string | null;
      try {
        found = await findUploadByTitle(context, channel, title, language.youtube);
      } catch {
        // Not being able to look is not the same as the video not being there.
        throw outcomeUnknown();
      }
      if (found !== null) {
        warnings.push(`The upload ended without an answer, but YouTube had received the video (${shortUrl(found)}). It was not uploaded a second time.`);
        return found;
      }
      if (delivery === 'unknown') throw outcomeUnknown();
      if (attempt > WRITE_BACKOFF_MS.length) throw explain(facts, action, {language: context.language});
      // The look on the channel was the pause; a 503 that left no video is sent again now.
      continue;
    }

    const wait = WRITE_BACKOFF_MS[attempt - 1];
    if (wait === undefined) throw explain(facts, action, {language: context.language});
    await context.sleep(wait);
  }
}

async function readVideo(context: Context, videoId: string): Promise<youtube_v3.Schema$Video | null> {
  const response = await call(context, 'read', 'read the video back from YouTube', () =>
    context.client.videos.list({part: ['snippet', 'status', 'processingDetails'], id: [videoId]}, QUICK_CALL),
  );
  return response.data.items?.[0] ?? null;
}

const REJECTION_ADVICE: Record<string, string> = {
  duplicate:
    'YouTube says the same video is already on the channel. Find the earlier upload in Studio; delete this one. If the earlier upload is the one you want, record it in content/ledger.json.',
  length: 'YouTube says the video is too long for this channel.',
  claim: 'A copyright claim blocks the video. Check the background music: use the built-in pad, no music, or a track you own.',
  copyright: 'YouTube rejected the video for copyright. Check the background music: use the built-in pad, no music, or a track you own.',
  inappropriate: 'YouTube rejected the video as inappropriate. Review it in Studio and appeal there if that is wrong.',
  termsOfUse: 'YouTube rejected the video under its Terms of Service. Review the reason in Studio before uploading anything else.',
  uploaderAccountSuspended: 'The channel is suspended. Sign in to YouTube Studio to see why.',
  uploaderAccountClosed: 'The channel account is closed.',
};

function failIfDead(video: youtube_v3.Schema$Video, videoId: string, languageName: string): void {
  const status = video.status ?? {};
  const where = `Open ${studioUrl(videoId)} to see it.`;
  if (status.uploadStatus === 'rejected') {
    const reason = status.rejectionReason ?? 'no reason given';
    throw new YoutubeError(
      `YouTube rejected the ${languageName} video ${videoId} (${reason}).\n  ${REJECTION_ADVICE[reason] ?? 'Review the reason in Studio.'}\n  ${where}`,
      {reason: `rejected-${reason}`, videoId},
    );
  }
  if (status.uploadStatus === 'failed') {
    const reason = status.failureReason ?? 'no reason given';
    throw new YoutubeError(
      `YouTube could not process the ${languageName} video ${videoId} (${reason}).\n` +
        `  The file is probably damaged or in a format YouTube cannot read. Delete the failed upload in Studio, render the video again and re-run.\n  ${where}`,
      {reason: `failed-${reason}`, videoId},
    );
  }
  if (status.uploadStatus === 'deleted') {
    throw new YoutubeError(`The ${languageName} video ${videoId} has been deleted on YouTube. Run the upload again if that was not intended.`, {
      reason: 'deleted',
      videoId,
    });
  }
}

const warningFrom = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/\n\s*/g, ' ');

async function addCaptions(context: Context, request: UploadRequest, videoId: string, checkFirst: boolean): Promise<boolean> {
  const file = request.captionsFile;
  if (!file) return false;
  const languageCode = LANGUAGE_INFO[request.language].youtube;
  if (checkFirst) {
    const existing = await call(context, 'read', 'list the caption tracks of the video', () =>
      context.client.captions.list({part: ['snippet'], videoId}, QUICK_CALL),
    );
    const uploaded = (existing.data.items ?? []).some(
      // YouTube's own speech-recognition track must not count as ours.
      (track) => track.snippet?.language === languageCode && (track.snippet?.trackKind ?? '').toLowerCase() !== 'asr',
    );
    if (uploaded) return true;
  }
  await call(context, 'write', 'add the captions', () =>
    context.client.captions.insert(
      {
        part: ['snippet'],
        // An empty name makes the player show just the language. The file
        // carries its own timings; YouTube no longer syncs untimed text.
        requestBody: {snippet: {videoId, language: languageCode, name: '', isDraft: false}},
        media: {mimeType: 'application/octet-stream', body: fs.createReadStream(file)},
      },
      QUICK_CALL,
    ),
  );
  return true;
}

async function addToPlaylist(context: Context, playlistId: string, videoId: string, checkFirst: boolean): Promise<boolean> {
  if (checkFirst) {
    const existing = await call(context, 'read', 'check the playlist', () =>
      context.client.playlistItems.list({part: ['id'], playlistId, videoId, maxResults: 1}, QUICK_CALL),
    );
    if ((existing.data.items ?? []).length > 0) return true;
  }
  await call(context, 'write', 'add the video to the playlist', () =>
    context.client.playlistItems.insert(
      {part: ['snippet'], requestBody: {snippet: {playlistId, resourceId: {kind: 'youtube#video', videoId}}}},
      QUICK_CALL,
    ),
  );
  return true;
}

export async function uploadShort(
  request: UploadRequest,
  credentials: YoutubeCredentials,
  deps: UploadDeps = {},
): Promise<UploadResult> {
  const now = deps.now ?? (() => new Date());
  checkRequest(request, now());

  const language = LANGUAGE_INFO[request.language];
  const context: Context = {
    client: deps.client ?? createYoutubeClient(credentials),
    sleep: deps.sleep ?? defaultSleep,
    language: request.language,
  };
  const warnings: string[] = [];
  const title = request.metadata.title;

  const channel = await identifyChannel(context);
  const expected = request.expectedChannelId?.trim();
  if (expected && expected !== channel.channelId) {
    throw new YoutubeError(
      `Refusing to upload the ${language.name} video: the ${REFRESH_TOKEN_ENV[request.language]} token belongs to the channel ` +
        `"${channel.channelTitle}" (${channel.channelId}), but config/channel.json expects ${expected} for ${language.name}. Nothing was uploaded.\n` +
        `  The token was probably stored under the wrong secret name, or the wrong channel was picked on the consent screen. ` +
        `Run: npx tsx scripts/youtube-auth.ts --language ${request.language}  pick the ${language.name} channel, and store the token it prints as ${REFRESH_TOKEN_ENV[request.language]}.`,
      {reason: 'channel-mismatch'},
    );
  }
  if (!expected) {
    // With nothing to compare against, a token stored under the wrong secret
    // name would go unnoticed. That is tolerable for a video nobody can see and
    // not for one that viewers of another language's channel would be shown.
    if (request.privacyStatus !== 'private' || request.publishAt) {
      const visibility = request.privacyStatus === 'private' ? 'a scheduled' : `${request.privacyStatus === 'unlisted' ? 'an' : 'a'} ${request.privacyStatus}`;
      throw new YoutubeError(
        `Refusing to upload the ${language.name} video as ${visibility} video: youtube.channels.${request.language}.channelId is not set in config/channel.json, ` +
          `so nothing confirms that the ${REFRESH_TOKEN_ENV[request.language]} token belongs to the ${language.name} channel. Nothing was uploaded.\n` +
          `  The token belongs to "${channel.channelTitle}" (${channel.channelId}). If that is the ${language.name} channel, ` +
          `set youtube.channels.${request.language}.channelId to "${channel.channelId}" and run again. Private uploads without a schedule work without it.`,
        {reason: 'channel-unconfirmed'},
      );
    }
    warnings.push(
      `youtube.channels.${request.language}.channelId is not set in config/channel.json, so the upload went to whichever channel the token belongs to: ` +
        `"${channel.channelTitle}" (${channel.channelId}). Set it to ${channel.channelId}: a swapped token is then refused, and public or scheduled uploads are refused without it.`,
    );
  }

  // Step 3: is it already there?
  let videoId: string | null = null;
  let foundBeforeUpload = false;
  try {
    videoId = await findUploadByTitle(context, channel, title, language.youtube);
    foundBeforeUpload = videoId !== null;
  } catch (error) {
    warnings.push(`Could not check the channel for an earlier upload of this video, so it was uploaded without that check. ${warningFrom(error)}`);
  }
  if (videoId !== null) {
    warnings.push(
      `A video titled "${title}" is already on the channel (${shortUrl(videoId)}), so nothing was uploaded and that video is reported instead. ` +
        'To replace it, delete it in YouTube Studio and run the upload again.',
    );
  }

  // Step 4: insert.
  if (videoId === null) videoId = await insertVideo(context, request, channel, warnings);

  // Step 5: read back.
  const confirmed = videoId;
  let video: youtube_v3.Schema$Video | null = null;
  try {
    video = await readVideo(context, confirmed);
    for (let poll = 1; video === null && poll < APPEAR_POLLS; poll++) {
      await context.sleep(APPEAR_WAIT_MS);
      video = await readVideo(context, confirmed);
    }
  } catch (error) {
    throw new YoutubeError(
      `The ${language.name} video is on YouTube as ${confirmed}, but it could not be read back to confirm its privacy. ${warningFrom(error)}\n` +
        `  Check its visibility now: ${studioUrl(confirmed)}`,
      {reason: 'unverified', videoId: confirmed, status: error instanceof YoutubeError ? error.status : null},
    );
  }
  if (video === null) {
    throw new YoutubeError(
      `YouTube returned the id ${confirmed} for the ${language.name} upload, but no such video can be read back.\n` +
        `  It may have been removed straight away. Check https://studio.youtube.com (channel "${channel.channelTitle}") before running again.`,
      {reason: 'unverified', videoId: confirmed},
    );
  }

  // The id came from this channel's token or its uploads list, so this should
  // never differ. It is the last chance to notice before captions and a ledger
  // entry make a misplaced video look like a finished one.
  const landedOn = video.snippet?.channelId;
  if (landedOn && landedOn !== channel.channelId) {
    throw new YoutubeError(
      `The ${language.name} video ${confirmed} is on channel ${landedOn}, not on "${channel.channelTitle}" (${channel.channelId}) where it was sent.\n` +
        `  Open ${studioUrl(confirmed)}, delete the video if it is on the wrong channel, and run: npx tsx scripts/youtube-auth.ts --language ${request.language}`,
      {reason: 'channel-mismatch', videoId: confirmed},
    );
  }

  failIfDead(video, confirmed, language.name);

  const actualPrivacy = video.status?.privacyStatus ?? 'unknown';
  const scheduledAt = request.publishAt ? Date.parse(request.publishAt) : null;
  // A slow upload can outlast a short schedule. YouTube then publishes at once,
  // which is what the schedule asked for, only later than planned.
  const publishedOnSchedule = scheduledAt !== null && actualPrivacy === 'public' && scheduledAt <= now().getTime();
  if (publishedOnSchedule && !foundBeforeUpload) {
    warnings.push(`The scheduled publish time ${request.publishAt} passed while the video was uploading, so it is already public.`);
  } else if (actualPrivacy !== request.privacyStatus) {
    if (foundBeforeUpload) {
      warnings.push(`The existing video is ${actualPrivacy}, not ${request.privacyStatus} as configured. It was left as it is.`);
    } else {
      throw new YoutubeError(
        `The ${language.name} video ${confirmed} was uploaded, but YouTube stored it as ${actualPrivacy.toUpperCase()} instead of ${request.privacyStatus}.\n` +
          (actualPrivacy === 'private'
            ? '  It is not visible to anyone. YouTube may be holding uploads from this Google Cloud project as private; try changing the visibility in Studio, and see "Switching to public" in docs/YOUTUBE_SETUP.md if Studio does not allow it.\n'
            : '  It may be visible to viewers right now. Change the visibility in Studio immediately.\n') +
          `  ${studioUrl(confirmed)}`,
        {reason: 'privacy-mismatch', videoId: confirmed},
      );
    }
  }

  if (!foundBeforeUpload) {
    if (scheduledAt !== null && !publishedOnSchedule) {
      const stored = video.status?.publishAt ? Date.parse(video.status.publishAt) : Number.NaN;
      if (Number.isNaN(stored)) {
        warnings.push(`The video is private, but YouTube did not confirm the scheduled publish time ${request.publishAt}. Check the schedule in Studio: ${studioUrl(confirmed)}`);
      } else if (Math.abs(stored - scheduledAt) > 60_000) {
        warnings.push(`YouTube scheduled the video for ${video.status?.publishAt}, not for ${request.publishAt} as requested. Check the schedule in Studio: ${studioUrl(confirmed)}`);
      }
    }
    if (!(video.snippet?.defaultAudioLanguage ?? '').toLowerCase().startsWith(language.youtube)) {
      warnings.push(
        `YouTube did not record ${language.name} as the spoken language of the video. Set "Video language" to ${language.name} in Studio > Settings > Upload defaults > Advanced settings for this channel, ` +
          'so that captions and automatic dubbing treat it correctly.',
      );
    }
  }
  if (video.status?.madeForKids === true) {
    warnings.push('YouTube marks this video as made for kids, which switches off comments and notifications. Change the audience under Studio > Settings > Channel > Advanced settings.');
  }

  // A duplicate or a damaged file is only discovered while YouTube processes
  // the upload, so give it a minute before calling the upload good.
  for (let poll = 0; video.status?.uploadStatus === 'uploaded' && poll < PROCESSING_POLLS; poll++) {
    await context.sleep(PROCESSING_WAIT_MS);
    const latest = await readVideo(context, confirmed).catch(() => null);
    if (latest === null) break;
    video = latest;
  }
  failIfDead(video, confirmed, language.name);

  // Step 6: extras.
  let captionsUploaded = false;
  const captionsFile = request.captionsFile;
  if (captionsFile && (!fs.existsSync(captionsFile) || fs.statSync(captionsFile).size === 0)) {
    warnings.push(`No captions were added because the captions file ${captionsFile} is missing or empty. The video itself is fine.`);
  } else if (captionsFile) {
    try {
      captionsUploaded = await addCaptions(context, request, confirmed, foundBeforeUpload);
    } catch (error) {
      const unsure = error instanceof YoutubeError && error.outcomeUnknown;
      warnings.push(
        `${unsure ? 'The captions may not have been added' : 'The captions were not added'}; the video itself is fine. ${warningFrom(error)} ` +
          `You can add ${request.captionsFile} by hand in Studio > Subtitles.`,
      );
    }
  }

  let addedToPlaylist = false;
  const playlistId = request.playlistId?.trim();
  if (playlistId) {
    try {
      addedToPlaylist = await addToPlaylist(context, playlistId, confirmed, foundBeforeUpload);
    } catch (error) {
      const unsure = error instanceof YoutubeError && error.outcomeUnknown;
      warnings.push(
        `${unsure ? 'The video may not have been added to the playlist' : 'The video was not added to the playlist'} ${playlistId}; the video itself is fine. ${warningFrom(error)}`,
      );
    }
  }

  return {
    videoId: confirmed,
    url: shortUrl(confirmed),
    channelId: channel.channelId,
    channelTitle: channel.channelTitle,
    privacyStatus: actualPrivacy,
    uploadStatus: video.status?.uploadStatus ?? 'unknown',
    captionsUploaded,
    addedToPlaylist,
    warnings,
  };
}
