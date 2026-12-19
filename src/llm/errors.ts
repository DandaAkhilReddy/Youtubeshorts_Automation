/**
 * Everything the script writer can fail with. Each message says what to do
 * next, because most of the time it is read in a GitHub Actions log.
 */
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
} from '@anthropic-ai/sdk';
import type {Config} from '../pipeline/config';

/** Credentials or provider settings are missing. Nothing was sent. */
export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmConfigError';
  }
}

/** The API call itself failed (after the SDK's own retries). */
export class LlmRequestError extends Error {
  constructor(
    message: string,
    /** HTTP status, when the API answered at all. */
    readonly status: number | undefined,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'LlmRequestError';
  }
}

/** The model declined to write. Retrying the same request is declined again, unless `retryLater` says otherwise. */
export class LlmRefusalError extends Error {
  /** True when the fallback model was never tried because it was busy, so the same run may succeed later. */
  readonly retryLater: boolean;

  constructor(
    readonly what: string,
    /** Policy category reported by the API, when it names one. */
    readonly category: string | null,
    explanation: string | null,
    /** The model the API says to retry on, set only when its own fallback attempt could not be made. */
    recommendedModel: string | null = null,
  ) {
    super(
      `The model declined to write ${what}` +
        (category ? ` (category: ${category})` : '') +
        (explanation ? `: ${explanation}` : '.') +
        ' This is almost always a safety filter reacting to the wording, not a fault in the pipeline. ' +
        (recommendedModel
          ? `The API would have retried on ${recommendedModel}, but that model was rate limited or overloaded at the time: run the command again in a few minutes. If it is declined again, reword `
          : 'The same request would be declined again. Reword ') +
        'the topic\'s summary, keyPoints or visualHint in content/curriculum.json so that it reads as plainly educational ' +
        '(security topics are the usual trigger), or write this storyboard by hand with docs/STORYBOARD_GUIDE.md.',
    );
    this.name = 'LlmRefusalError';
    this.retryLater = recommendedModel !== null;
  }
}

/** The model answered every round, and the last answer still cannot be used. */
export class StoryboardGenerationError extends Error {
  constructor(
    readonly what: string,
    readonly attempts: number,
    /** The problems left in the last attempt, one per line. */
    readonly issues: string,
  ) {
    super(
      `Could not get a usable ${what} after ${attempts} attempts. Problems left in the last attempt:\n${issues}\n` +
        'Run the command again (each run starts fresh). If the same problems return, the topic is asking for something the format ' +
        'cannot show: simplify its visualHint in content/curriculum.json, or write the storyboard by hand with docs/STORYBOARD_GUIDE.md.',
    );
    this.name = 'StoryboardGenerationError';
  }
}

const hostHint = (llm: Config['llm']): string =>
  llm.provider === 'foundry' ? '<resource>.services.ai.azure.com' : 'api.anthropic.com';

const keyHint = (llm: Config['llm']): string => (llm.provider === 'foundry' ? 'ANTHROPIC_FOUNDRY_API_KEY' : 'ANTHROPIC_API_KEY');

/** Turn whatever the SDK threw into an error that says what to do about it. */
export function describeApiError(error: unknown, llm: Config['llm']): Error {
  const where = llm.provider === 'foundry' ? 'Microsoft Foundry' : 'the Claude API';
  const detail = error instanceof Error ? error.message : String(error);
  const wrap = (message: string, status?: number): LlmRequestError => new LlmRequestError(message, status, {cause: error});

  if (error instanceof AuthenticationError) {
    return wrap(`${where} rejected the credentials (${detail}). Check that ${keyHint(llm)} holds a current key; in GitHub Actions, update the repository secret.`, 401);
  }
  if (error instanceof PermissionDeniedError) {
    return wrap(
      `${where} refused access to "${llm.model}" (${detail}). The key is valid but may not use this model: check the workspace's model access` +
        (llm.provider === 'foundry' ? ', and that the Azure subscription has quota for this deployment.' : ', or set llm.model in config/channel.json to a model it can use.'),
      403,
    );
  }
  if (error instanceof NotFoundError) {
    return wrap(
      `${where} does not know "${llm.model}" (${detail}). ` +
        (llm.provider === 'foundry'
          ? 'On Foundry, llm.model in config/channel.json must be the deployment name, and ANTHROPIC_FOUNDRY_RESOURCE the bare resource name.'
          : 'Check llm.model in config/channel.json; model ids have no date suffix, for example "claude-opus-5-5".'),
      404,
    );
  }
  if (error instanceof RateLimitError) {
    return wrap(
      `${where} is rate limiting this key (${detail}), and the automatic retries ran out. Wait a few minutes and run again. ` +
        (llm.provider === 'foundry'
          ? 'If it happens every time, the deployment\'s quota is too small for one request: a pay-as-you-go subscription starts at 8,000 output tokens a minute, ' +
            'and each request reserves room for up to 64,000. Ask for more quota for this deployment in the Azure portal, or set YTS_LLM_MAX_TOKENS=8000 so a request fits the quota.'
          : 'If it happens daily, the limit for this model is too low for one storyboard: ask for a higher limit or use a model with more headroom.'),
      429,
    );
  }
  if (error instanceof BadRequestError) {
    return wrap(
      `${where} rejected the request (${detail}). If the message names a parameter, the model in llm.model may not support it: ` +
        'the writer sends adaptive thinking and an effort level, which need Claude Opus 4.6 or later. ' +
        'If it names "fallbacks", set YTS_LLM_FALLBACK=off. If it mentions billing or credit, top up the account.',
      400,
    );
  }
  if (error instanceof InternalServerError) {
    return wrap(`${where} is having trouble (${detail}), and the automatic retries ran out. Nothing is wrong on this side: run again later.`, error.status);
  }
  if (error instanceof APIConnectionTimeoutError) {
    return wrap(`The request to ${where} timed out. Run again; if it keeps happening, lower llm.effort in config/channel.json so the model answers sooner.`);
  }
  if (error instanceof APIConnectionError) {
    return wrap(
      `Could not reach ${where} (${detail}). Check the network. Behind a proxy or in a Claude Code cloud environment, ${hostHint(llm)} ` +
        'must be on the allowed hosts and Node must be started with NODE_USE_ENV_PROXY=1 (the yts command does that itself).',
    );
  }
  if (error instanceof APIError) {
    return wrap(`${where} returned an error (${detail}). Run again; if it repeats, the message above is what to search for.`, error.status);
  }
  return error instanceof Error ? error : new Error(detail);
}
