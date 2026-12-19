/**
 * Turns whatever the Google client throws into an error that says what happened
 * and what the channel owner should do next.
 *
 * Errors are read structurally (status, body, network code) instead of with
 * `instanceof`, so the same code handles the YouTube API, the OAuth token
 * endpoint and the fakes used in tests. The original error is deliberately not
 * chained as `cause`: it carries the full request, headers included, and Node
 * prints causes when an error reaches the top of a script.
 */
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {CLIENT_ID_ENV, CLIENT_SECRET_ENV, REFRESH_TOKEN_ENV, SETUP_DOC} from './credentials';

export class YoutubeError extends Error {
  /** YouTube's error reason (quotaExceeded, uploadLimitExceeded, ...), an OAuth error code, or one of our own. */
  readonly reason: string;
  readonly status: number | null;
  /** Set when a video exists on YouTube even though the upload is being reported as failed. */
  readonly videoId: string | null;
  /** True when a write may or may not have taken effect, so repeating it blindly could duplicate it. */
  readonly outcomeUnknown: boolean;

  constructor(
    message: string,
    details: {reason: string; status?: number | null; videoId?: string | null; outcomeUnknown?: boolean},
  ) {
    super(message);
    this.name = 'YoutubeError';
    this.reason = details.reason;
    this.status = details.status ?? null;
    this.videoId = details.videoId ?? null;
    this.outcomeUnknown = details.outcomeUnknown ?? false;
  }
}

export type ErrorFacts = {
  status: number | null;
  /** `error.errors[0].reason` of a YouTube API error body. */
  reason: string | null;
  /** `error` of an OAuth token endpoint body, e.g. invalid_grant. */
  oauth: string | null;
  /** Node or fetch network error code, e.g. ECONNRESET. */
  code: string | null;
  /** The API's own sentence, trimmed. */
  detail: string;
  /** The failure happened while refreshing the access token, before the API request existed. */
  atTokenEndpoint: boolean;
};

/**
 * What a failure says about the request:
 *  - rejected  the server understood it and said no; repeating it changes nothing
 *  - not-sent  it never reached YouTube, so nothing can have been created
 *  - busy      the server turned it away before doing any work (429)
 *  - unavailable  the server answered 503. Nothing should have happened, but a
 *               503 can also come from a backend that failed after the request
 *               was accepted, so a file upload checks before it sends again
 *  - unknown   the connection or the server failed part-way; it may have gone through
 */
export type Delivery = 'rejected' | 'not-sent' | 'busy' | 'unavailable' | 'unknown';

const TOKEN_HOST = 'oauth2.googleapis.com';

/** Failures of DNS or of opening the connection: the request body was never transmitted. */
const NEVER_CONNECTED = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;

const asText = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);

function parseBody(data: unknown): Record<string, unknown> | null {
  if (typeof data === 'string') {
    try {
      return asRecord(JSON.parse(data));
    } catch {
      return null;
    }
  }
  return asRecord(data);
}

function networkCode(error: unknown): string | null {
  // fetch wraps the socket error, and gaxios wraps fetch, so the code can sit a few causes deep.
  let current = asRecord(error);
  for (let depth = 0; current !== null && depth < 5; depth++) {
    const code = asText(current.code);
    if (code !== null) return code;
    current = asRecord(current.cause);
  }
  return null;
}

function hostOf(url: unknown): string | null {
  try {
    return new URL(String(url)).hostname;
  } catch {
    return null;
  }
}

/**
 * The shapes of Google access tokens, refresh tokens and client secrets. None
 * has been seen in an error text, but these messages end up in a public CI log,
 * so anything that looks like one is removed regardless of where it came from.
 */
const CREDENTIAL_LIKE = /ya29\.[\w.-]+|\b1\/\/[\w-]+|GOCSPX-[\w-]+|(?<=\bBearer )\S+/g;

const tidy = (text: string): string => {
  const flat = text.replace(/<[^>]*>/g, '').replace(CREDENTIAL_LIKE, '[removed]').replace(/\s+/g, ' ').trim();
  return flat.length > 300 ? `${flat.slice(0, 300)}…` : flat;
};

export function readError(error: unknown): ErrorFacts {
  const top = asRecord(error) ?? {};
  const response = asRecord(top.response);
  const config = asRecord(top.config) ?? asRecord(response?.config);
  const body = parseBody(response?.data);

  const statusValue = typeof top.status === 'number' ? top.status : response?.status;
  const status = typeof statusValue === 'number' ? statusValue : null;

  const apiError = asRecord(body?.error);
  const firstError = Array.isArray(apiError?.errors) ? asRecord(apiError.errors[0]) : null;
  const firstDetail = Array.isArray(apiError?.details)
    ? (apiError.details.map(asRecord).find((entry) => asText(entry?.reason) !== null) ?? null)
    : null;

  const oauth = asText(body?.error);
  const message = asText(top.message) ?? (typeof error === 'string' ? error : 'unknown error');

  return {
    status,
    reason: asText(firstError?.reason) ?? asText(firstDetail?.reason),
    oauth,
    code: networkCode(error),
    detail: tidy(asText(apiError?.message) ?? asText(body?.error_description) ?? message),
    atTokenEndpoint: oauth !== null || hostOf(config?.url) === TOKEN_HOST,
  };
}

export function classify(facts: ErrorFacts): Delivery {
  const {status} = facts;
  if (facts.atTokenEndpoint) {
    // The access token could not be refreshed, so the API call was never made.
    if (facts.oauth !== null) return 'rejected';
    return status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429 ? 'rejected' : 'not-sent';
  }
  if (status === null) return facts.code !== null && NEVER_CONNECTED.has(facts.code) ? 'not-sent' : 'unknown';
  if (status === 429) return 'busy';
  if (status === 503) return 'unavailable';
  if (status === 408 || status >= 500) return 'unknown';
  return 'rejected';
}

const DEAD_CLIENT = new Set(['invalid_client', 'deleted_client', 'unauthorized_client', 'disabled_client']);

/** One or two sentences of advice for a known reason, or null when we only have YouTube's own words. */
function advice(facts: ErrorFacts, language: Language | null): string | null {
  const channel = language ? `the ${LANGUAGE_INFO[language].name} channel` : 'this channel';
  const authCommand = `npx tsx scripts/youtube-auth.ts --language ${language ?? '<en|hi|te>'}`;
  const tokenSecret = language ? REFRESH_TOKEN_ENV[language] : 'YT_REFRESH_TOKEN_<EN|HI|TE>';

  if (facts.oauth === 'invalid_grant') {
    return (
      `The refresh token for ${channel} no longer works. It was revoked, went unused for six months, was pushed out by newer consents, ` +
      `or the OAuth app is still in "Testing" (tokens die after 7 days there). ` +
      `On your own computer run: ${authCommand}  then store the new token as the ${tokenSecret} secret. See "When a token dies" in ${SETUP_DOC}.`
    );
  }
  if (facts.oauth !== null && DEAD_CLIENT.has(facts.oauth)) {
    return (
      `Google does not accept the OAuth client. Either ${CLIENT_ID_ENV} or ${CLIENT_SECRET_ENV} is wrong, or the client was deleted ` +
      `(Google deletes clients that go unused for six months and emails a warning 30 days before). ` +
      `Check Google Cloud console > Google Auth Platform > Clients. A deleted client can be restored for about 30 days; ` +
      `after that create a new Desktop client and run the auth script again for all three channels. See ${SETUP_DOC}.`
    );
  }

  switch (facts.reason) {
    case 'quotaExceeded':
      return (
        'The Google Cloud project has used up its YouTube API quota for today (100 upload calls, plus 10,000 units shared by every other call). ' +
        'It resets at midnight Pacific Time; run the job again after that. Three uploads a day use about 3 upload calls and 1,500 units, ' +
        'so if this repeats, look for failed runs retrying in a loop: Google Cloud console > APIs & Services > YouTube Data API v3 > Quotas.'
      );
    case 'uploadLimitExceeded':
      return (
        `${channel[0]!.toUpperCase()}${channel.slice(1)} has reached YouTube's own daily upload limit. This is separate from API quota and also counts uploads made in the app or in Studio. ` +
        'Wait 24 hours and run the job again. A channel with phone verification and some history gets a higher limit.'
      );
    case 'uploadRateLimitExceeded':
      return 'YouTube is rate limiting uploads for this channel. Wait an hour before trying again.';
    case 'rateLimitExceeded':
    case 'userRateLimitExceeded':
      return 'Too many API requests in a short time. Wait a few minutes and run the job again; if it repeats, check that only one job is running.';
    case 'invalidTitle':
      return 'YouTube rejected the title. It must be 1 to 100 characters with no "<" or ">". Fix the title in the storyboard\'s youtube block.';
    case 'invalidDescription':
      return 'YouTube rejected the description. It must be at most 5000 bytes with no "<" or ">". Shorten it in the storyboard\'s youtube block.';
    case 'invalidTags':
      return 'YouTube rejected the tags. Together they may use 500 characters (commas count, a tag with a space costs 2 extra). Remove some tags from the storyboard.';
    case 'invalidPublishAt':
      return 'YouTube rejected the scheduled publish time. It must be a future time, and scheduling only works while the video is private and has never been published.';
    case 'invalidCategoryId':
      return (
        'YouTube does not accept youtube.categoryId from config/channel.json for this channel. ' +
        '27 (Education) and 28 (Science & Technology) are the usual ids; the list for your country is at ' +
        'https://developers.google.com/youtube/v3/docs/videoCategories/list (try it with your regionCode).'
      );
    case 'defaultLanguageNotSet':
      return 'YouTube wants a default language on the video before it accepts localized titles. This is a bug in the uploader, not in your setup: report it.';
    case 'forbiddenPrivacySetting':
      return `YouTube does not allow ${channel} to use this privacy setting. Open YouTube Studio for the channel and check for restrictions, or set youtube.privacyStatus to "private" in config/channel.json.`;
    case 'youtubeSignupRequired':
      return (
        'This Google account has no YouTube channel (service accounts get the same error; YouTube does not support them). ' +
        `Create the channel at youtube.com first, then run: ${authCommand}`
      );
    case 'accessNotConfigured':
    case 'SERVICE_DISABLED':
      return `The YouTube Data API v3 is not enabled in the Google Cloud project that owns the OAuth client. Enable it (step 2 of ${SETUP_DOC}) and wait a few minutes.`;
    case 'insufficientPermissions':
    case 'ACCESS_TOKEN_SCOPE_INSUFFICIENT':
      return (
        `The refresh token for ${channel} was granted without the YouTube permission this needs. ` +
        `Run: ${authCommand}  and leave the YouTube permission ticked on the consent screen, then replace the ${tokenSecret} secret.`
      );
    case 'authenticatedUserAccountSuspended':
    case 'authenticatedUserAccountClosed':
      return `YouTube reports that the account behind ${channel} is suspended or closed. Sign in to YouTube Studio to see why; nothing in this pipeline can fix it.`;
    case 'videoNotFound':
      return 'YouTube cannot find the video. It may have been deleted in Studio after the upload.';
    case 'playlistNotFound':
      return `YouTube cannot find the playlist. Check youtube.channels.${language ?? '<language>'}.playlistId in config/channel.json: it must be a playlist owned by ${channel} (the id starts with "PL").`;
    default:
      break;
  }

  if (facts.status === 401) {
    return `YouTube did not accept the credentials for ${channel}. If this repeats, run: ${authCommand}  and replace the ${tokenSecret} secret.`;
  }
  return null;
}

/** Build the error to throw for a failed call. `action` completes the sentence "Could not ...". */
export function explain(
  facts: ErrorFacts,
  action: string,
  options: {language: Language | null; outcomeUnknown?: boolean; videoId?: string | null},
): YoutubeError {
  const label = [facts.status, facts.reason ?? facts.oauth ?? facts.code].filter((part) => part !== null).join(' ');
  const headline = `Could not ${action}${label ? ` (${label})` : ''}: ${facts.detail}`;
  const hint =
    advice(facts, options.language) ??
    (classify(facts) === 'rejected'
      ? null
      : 'This looks temporary (network or YouTube trouble). Run the job again later.');
  return new YoutubeError(hint ? `${headline}\n  ${hint}` : headline, {
    reason: facts.oauth ?? facts.reason ?? facts.code ?? (facts.status !== null ? `http-${facts.status}` : 'unknown'),
    status: facts.status,
    videoId: options.videoId ?? null,
    outcomeUnknown: options.outcomeUnknown ?? false,
  });
}
