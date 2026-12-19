/**
 * The Claude client the script writer talks to: Anthropic's own API or Claude on
 * Microsoft Foundry, chosen by `llm.provider` in config/channel.json.
 */
import AnthropicFoundry from '@anthropic-ai/foundry-sdk';
import Anthropic, {betaRefusalFallbackMiddleware, type BetaFallbackState} from '@anthropic-ai/sdk';
import type {BetaMessage, BetaMessageStreamParams} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type {Config} from '../pipeline/config';
import {LlmConfigError} from './errors';

/** What the writer reads from a finished response. */
export type LlmMessage = Pick<BetaMessage, 'content' | 'stop_reason' | 'stop_details'>;
export type LlmRequest = BetaMessageStreamParams;
export type LlmRequestOptions = {
  /**
   * Shared by the requests of one run. After a refusal fallback on Foundry it keeps
   * the following requests on the model that accepted, instead of asking the one that declined again.
   */
  fallbackState?: BetaFallbackState;
};

/**
 * The one SDK call the writer makes. Both SDK clients satisfy it, and a test can
 * pass a three-line fake.
 */
export interface LlmClient {
  beta: {
    messages: {
      stream(body: LlmRequest, options?: LlmRequestOptions): {finalMessage(): Promise<LlmMessage>};
    };
  };
}

const IN_SESSION_NOTE =
  'The key is only needed for the unattended daily job. In a Claude Code session (including a cloud environment) you can skip it: ' +
  'ask Claude Code to write content/storyboards/<topicId>.json itself, following docs/STORYBOARD_GUIDE.md, and check it with "npm run yts -- validate <topicId>".';

/** Overloads and rate limits are the usual failure of a once-a-day job; two more tries than the SDK default costs nothing. */
const MAX_RETRIES = 4;

const read = (env: NodeJS.ProcessEnv, name: string): string | undefined => {
  const value = env[name]?.trim();
  return value ? value : undefined;
};

export function createLlmClient(llm: Config['llm'], env: NodeJS.ProcessEnv = process.env): Anthropic | AnthropicFoundry {
  if (llm.provider === 'foundry') {
    const apiKey = read(env, 'ANTHROPIC_FOUNDRY_API_KEY');
    const resource = read(env, 'ANTHROPIC_FOUNDRY_RESOURCE');
    const baseURL = read(env, 'ANTHROPIC_FOUNDRY_BASE_URL');
    const missing = [
      ...(apiKey ? [] : ['ANTHROPIC_FOUNDRY_API_KEY (the key of the Foundry resource)']),
      ...(resource || baseURL ? [] : ['ANTHROPIC_FOUNDRY_RESOURCE (the bare resource name, the part before .services.ai.azure.com)']),
    ];
    if (missing.length > 0) {
      throw new LlmConfigError(
        `config/channel.json sets llm.provider to "foundry", but ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not set. ` +
          'Add them to .env locally, or as repository secrets passed to the workflow in GitHub Actions. ' +
          `llm.model ("${llm.model}") must be the name of a Claude deployment in that resource. ${IN_SESSION_NOTE}`,
      );
    }
    // Foundry has no server-side refusal fallback. Its client-side equivalent needs a
    // second deployment to fall back to, which only the owner can create, so it is opt-in.
    const fallbackModel = fallbackEnabled(env) ? read(env, 'YTS_FOUNDRY_FALLBACK_MODEL') : undefined;
    return new AnthropicFoundry({
      apiKey,
      // The SDK refuses to be given both; an explicit null stops it from picking the other one up from the environment.
      ...(baseURL ? {baseURL, resource: null} : {resource, baseURL: null}),
      maxRetries: MAX_RETRIES,
      ...(fallbackModel ? {middleware: [betaRefusalFallbackMiddleware([{model: fallbackModel}])]} : {}),
    });
  }

  const apiKey = read(env, 'ANTHROPIC_API_KEY');
  const authToken = read(env, 'ANTHROPIC_AUTH_TOKEN');
  if (!apiKey && !authToken) {
    throw new LlmConfigError(
      'No Claude API key: ANTHROPIC_API_KEY is not set (ANTHROPIC_AUTH_TOKEN works too). ' +
        'Create a key at platform.claude.com, then add ANTHROPIC_API_KEY to .env locally, or as a repository secret passed to the workflow in GitHub Actions. ' +
        'To use Claude on Microsoft Foundry instead, set llm.provider to "foundry" in config/channel.json and provide ANTHROPIC_FOUNDRY_API_KEY and ANTHROPIC_FOUNDRY_RESOURCE. ' +
        IN_SESSION_NOTE,
    );
  }
  return new Anthropic({
    // Explicit nulls keep the SDK from reading the process environment behind the caller's back.
    apiKey: apiKey ?? null,
    authToken: apiKey ? null : (authToken ?? null),
    baseURL: read(env, 'ANTHROPIC_BASE_URL') ?? null,
    maxRetries: MAX_RETRIES,
  });
}

const fallbackEnabled = (env: NodeJS.ProcessEnv): boolean => read(env, 'YTS_LLM_FALLBACK')?.toLowerCase() !== 'off';

/**
 * Room for the reply and for the model's thinking, which counts against the same
 * limit. A storyboard is a few thousand tokens; the rest is headroom so that a
 * long think never cuts the JSON short.
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 64_000;
const MIN_OUTPUT_TOKENS = 4_000;
const MAX_OUTPUT_TOKENS = 128_000;

/**
 * The `max_tokens` of every request. `YTS_LLM_MAX_TOKENS` overrides the default,
 * for providers whose per-minute output quota is smaller than it: a rate limiter
 * can count a request's whole `max_tokens` against that quota before a word is
 * written, and Foundry's starting quota is 8,000 a minute.
 */
export function maxOutputTokens(env: NodeJS.ProcessEnv = process.env): number {
  const raw = read(env, 'YTS_LLM_MAX_TOKENS');
  if (raw === undefined) return DEFAULT_MAX_OUTPUT_TOKENS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < MIN_OUTPUT_TOKENS || value > MAX_OUTPUT_TOKENS) {
    throw new LlmConfigError(
      `YTS_LLM_MAX_TOKENS is "${raw}". Set it to a whole number from ${MIN_OUTPUT_TOKENS} to ${MAX_OUTPUT_TOKENS}, or remove it to use the default of ${DEFAULT_MAX_OUTPUT_TOKENS}.`,
    );
  }
  return value;
}

/**
 * Request fields that let the API retry on another model when a safety filter
 * declines a harmless topic (it happens with security-flavoured subjects), instead
 * of failing the daily run. Only Anthropic's own API does this server-side.
 * `YTS_LLM_FALLBACK=off` turns it off.
 */
export function refusalFallbackParams(
  llm: Config['llm'],
  env: NodeJS.ProcessEnv = process.env,
): Pick<LlmRequest, 'betas' | 'fallbacks'> {
  if (llm.provider !== 'anthropic' || !fallbackEnabled(env)) return {};
  return {betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default'};
}
