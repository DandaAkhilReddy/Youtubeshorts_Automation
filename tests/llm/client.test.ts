import AnthropicFoundry from '@anthropic-ai/foundry-sdk';
import Anthropic, {APIError} from '@anthropic-ai/sdk';
import {describe, expect, it} from 'vitest';
import {DEFAULT_MAX_OUTPUT_TOKENS, createLlmClient, maxOutputTokens, refusalFallbackParams} from '../../src/llm/client';
import {LlmConfigError, LlmRequestError, describeApiError} from '../../src/llm/errors';
import {config} from './fixtures';

const anthropic = config.llm;
const foundry = {...config.llm, provider: 'foundry' as const};

const messageOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(LlmConfigError);
    return (error as Error).message;
  }
  throw new Error('expected a LlmConfigError');
};

describe('createLlmClient', () => {
  it('returns the first-party client when there is a key', () => {
    const client = createLlmClient(anthropic, {ANTHROPIC_API_KEY: 'test-key'});
    expect(client).toBeInstanceOf(Anthropic);
    expect(client).not.toBeInstanceOf(AnthropicFoundry);
    expect(client.apiKey).toBe('test-key');
    expect(client.baseURL).toBe('https://api.anthropic.com');
  });

  it('accepts an auth token in place of a key', () => {
    const client = createLlmClient(anthropic, {ANTHROPIC_AUTH_TOKEN: 'test-token'});
    expect(client.apiKey).toBeNull();
    expect(client.authToken).toBe('test-token');
  });

  it('names the variable and the in-session alternative when the key is missing', () => {
    const message = messageOf(() => createLlmClient(anthropic, {}));
    expect(message).toContain('ANTHROPIC_API_KEY');
    expect(message).toContain('Claude Code');
    expect(message).toContain('docs/STORYBOARD_GUIDE.md');
    expect(message).toContain('ANTHROPIC_FOUNDRY_API_KEY');
  });

  it('treats a blank key as missing', () => {
    expect(() => createLlmClient(anthropic, {ANTHROPIC_API_KEY: '  '})).toThrow(LlmConfigError);
  });

  it('returns the Foundry client, pointed at the resource', () => {
    const client = createLlmClient(foundry, {ANTHROPIC_FOUNDRY_API_KEY: 'test-key', ANTHROPIC_FOUNDRY_RESOURCE: 'my-resource'});
    expect(client).toBeInstanceOf(AnthropicFoundry);
    expect(client.baseURL).toBe('https://my-resource.services.ai.azure.com/anthropic/');
  });

  it('accepts a Foundry base URL instead of a resource name', () => {
    const client = createLlmClient(foundry, {
      ANTHROPIC_FOUNDRY_API_KEY: 'test-key',
      ANTHROPIC_FOUNDRY_BASE_URL: 'https://other.services.ai.azure.com/anthropic/',
      ANTHROPIC_FOUNDRY_RESOURCE: 'ignored-when-a-url-is-given',
    });
    expect(client.baseURL).toBe('https://other.services.ai.azure.com/anthropic/');
  });

  it('names every missing Foundry variable', () => {
    const none = messageOf(() => createLlmClient(foundry, {ANTHROPIC_API_KEY: 'a first-party key does not help here'}));
    expect(none).toContain('ANTHROPIC_FOUNDRY_API_KEY');
    expect(none).toContain('ANTHROPIC_FOUNDRY_RESOURCE');
    expect(none).toContain('Claude Code');
    const noResource = messageOf(() => createLlmClient(foundry, {ANTHROPIC_FOUNDRY_API_KEY: 'test-key'}));
    expect(noResource).not.toContain('ANTHROPIC_FOUNDRY_API_KEY (');
    expect(noResource).toContain('ANTHROPIC_FOUNDRY_RESOURCE');
  });

  it('never puts the key in an error message', () => {
    const message = messageOf(() => createLlmClient(foundry, {ANTHROPIC_FOUNDRY_API_KEY: 'super-secret-value'}));
    expect(message).not.toContain('super-secret-value');
  });
});

describe('refusalFallbackParams', () => {
  it('asks the first-party API to retry a declined request on another model', () => {
    expect(refusalFallbackParams(anthropic, {})).toEqual({betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default'});
  });

  it('sends nothing on Foundry, which has no server-side fallback', () => {
    expect(refusalFallbackParams(foundry, {})).toEqual({});
  });

  it('can be switched off', () => {
    expect(refusalFallbackParams(anthropic, {YTS_LLM_FALLBACK: 'off'})).toEqual({});
  });
});

describe('maxOutputTokens', () => {
  it('leaves room for a long think by default', () => {
    expect(maxOutputTokens({})).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(maxOutputTokens({YTS_LLM_MAX_TOKENS: '  '})).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(DEFAULT_MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(32_000);
  });

  it('can be lowered to fit a small per-minute quota', () => {
    expect(maxOutputTokens({YTS_LLM_MAX_TOKENS: '8000'})).toBe(8000);
  });

  it.each(['lots', '8000.5', '100', '500000', '-1'])('rejects "%s" and says what to set', (value) => {
    const message = messageOf(() => maxOutputTokens({YTS_LLM_MAX_TOKENS: value}));
    expect(message).toContain(`YTS_LLM_MAX_TOKENS is "${value}"`);
    expect(message).toContain('whole number from 4000 to 128000');
  });
});

describe('describeApiError', () => {
  const apiError = (status: number, message: string): Error => APIError.generate(status, {type: 'error', error: {type: 'x', message}}, message, new Headers());

  it.each([
    [401, 'ANTHROPIC_API_KEY'],
    [403, 'model access'],
    [404, 'llm.model'],
    [429, 'rate limiting'],
    [400, 'rejected the request'],
    [529, 'run again later'],
  ])('turns a %i into advice', (status, advice) => {
    const error = describeApiError(apiError(status, 'upstream said no'), anthropic);
    expect(error).toBeInstanceOf(LlmRequestError);
    expect((error as LlmRequestError).status).toBe(status);
    expect(error.message).toContain(advice);
    expect(error.message).toContain('upstream said no');
  });

  it('points at the Foundry settings on Foundry', () => {
    expect(describeApiError(apiError(401, 'no'), foundry).message).toContain('ANTHROPIC_FOUNDRY_API_KEY');
    expect(describeApiError(apiError(404, 'no'), foundry).message).toContain('deployment name');
    // Foundry's starting quota is smaller than one request's output limit, which looks like a rate limit that never clears.
    const limited = describeApiError(apiError(429, 'no'), foundry).message;
    expect(limited).toContain('Azure portal');
    expect(limited).toContain('YTS_LLM_MAX_TOKENS=8000');
    expect(describeApiError(apiError(429, 'no'), anthropic).message).not.toContain('YTS_LLM_MAX_TOKENS');
  });

  it('leaves errors that did not come from the API alone', () => {
    const error = new Error('something else');
    expect(describeApiError(error, anthropic)).toBe(error);
  });
});
