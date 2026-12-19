/**
 * The writer driven through the real SDK clients, with `fetch` replaced by a
 * canned server-sent-event stream. Nothing leaves the process. This is the
 * closest thing to a live call that can run without credentials: it pins down
 * the URL, the headers and the request body the SDK builds from our parameters,
 * and how the SDK's stream helper hands back refusals and truncated replies.
 */
import {describe, expect, it} from 'vitest';
import {createLlmClient} from '../../src/llm/client';
import {LlmRefusalError} from '../../src/llm/errors';
import {shortenNarration} from '../../src/llm/generate';
import {config, generateStoryboard, languagePack, narration, narrationReply, storyboard, topic} from './fixtures';
import {useTestChannel} from '../pipeline/project';

// What this file's code checks a storyboard with reads config/channel.json for the channel's pace and stage:
// the channel the tests are written for, not the owner's.
useTestChannel();

type Captured = {url: string; headers: Headers; body: Record<string, unknown>};
type Canned = {text: string; stop?: string; details?: unknown};

function cannedStream(reply: Canned): Response {
  const half = Math.ceil(reply.text.length / 2);
  const events: Array<Record<string, unknown>> = [
    {
      type: 'message_start',
      message: {id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: {input_tokens: 10, output_tokens: 0}},
    },
    // Thinking is always on for the default model, so a real reply starts with a thinking block.
    {type: 'content_block_start', index: 0, content_block: {type: 'thinking', thinking: '', signature: ''}},
    {type: 'content_block_delta', index: 0, delta: {type: 'signature_delta', signature: 'sig'}},
    {type: 'content_block_stop', index: 0},
    {type: 'content_block_start', index: 1, content_block: {type: 'text', text: ''}},
    {type: 'content_block_delta', index: 1, delta: {type: 'text_delta', text: reply.text.slice(0, half)}},
    {type: 'content_block_delta', index: 1, delta: {type: 'text_delta', text: reply.text.slice(half)}},
    {type: 'content_block_stop', index: 1},
    {type: 'message_delta', delta: {stop_reason: reply.stop ?? 'end_turn', stop_sequence: null, stop_details: reply.details ?? null}, usage: {output_tokens: 20}},
    {type: 'message_stop'},
  ];
  const body = events.map((event) => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`).join('');
  return new Response(body, {status: 200, headers: {'content-type': 'text/event-stream'}});
}

function offline(replies: Canned[]): {fetch: typeof fetch; calls: Captured[]} {
  const calls: Captured[] = [];
  const queue = [...replies];
  const fake = async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> => {
    calls.push({
      url: input instanceof Request ? input.url : String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    const next = queue.shift();
    if (next === undefined) throw new Error('offline fetch: unexpected extra request');
    return cannedStream(next);
  };
  return {fetch: fake as typeof fetch, calls};
}

describe('through the real SDK, offline', () => {
  it('sends the first-party request the API documents', async () => {
    const {fetch, calls} = offline([{text: JSON.stringify(storyboard(['en']))}, {text: JSON.stringify(languagePack('hi'))}]);
    const client = createLlmClient(config.llm, {ANTHROPIC_API_KEY: 'test-key'}).withOptions({fetch, maxRetries: 0});
    const result = await generateStoryboard({topic, languages: ['en', 'hi'], config, client});
    expect(result.attempts).toBe(2);

    const [first, second] = calls as [Captured, Captured];
    expect(first.url).toBe('https://api.anthropic.com/v1/messages');
    // SDK 1.x sends an API key as a bearer token.
    expect(first.headers.get('authorization')).toBe('Bearer test-key');
    expect(first.headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(first.body).toMatchObject({
      model: 'claude-opus-5-5',
      stream: true,
      thinking: {type: 'adaptive'},
      output_config: {effort: 'high'},
      fallbacks: 'default',
      system: [{type: 'text', cache_control: {type: 'ephemeral'}}],
      messages: [{role: 'user'}],
    });
    // `betas` travels as a header; in the body it would be an unknown field.
    expect(first.body).not.toHaveProperty('betas');
    expect((first.body.output_config as Record<string, unknown>).format).toBeUndefined();
    expect(second.body.output_config).toMatchObject({effort: 'high', format: {type: 'json_schema', schema: {type: 'object', additionalProperties: false}}});
  });

  it('sends the Foundry request to the resource, with its own key and no server-side fallback', async () => {
    const foundry = {...config, llm: {...config.llm, provider: 'foundry' as const, model: 'my-opus-deployment'}};
    const {fetch, calls} = offline([{text: JSON.stringify(storyboard(['en']))}]);
    const client = createLlmClient(foundry.llm, {ANTHROPIC_FOUNDRY_API_KEY: 'foundry-key', ANTHROPIC_FOUNDRY_RESOURCE: 'my-resource'}).withOptions({fetch, maxRetries: 0});
    await generateStoryboard({topic, languages: ['en'], config: foundry, client});

    const call = calls[0]!;
    expect(call.url).toBe('https://my-resource.services.ai.azure.com/anthropic/v1/messages');
    expect(call.headers.get('x-api-key')).toBe('foundry-key');
    expect(call.headers.get('anthropic-beta') ?? '').not.toContain('server-side-fallback');
    expect(call.body.model).toBe('my-opus-deployment');
    expect(call.body).not.toHaveProperty('fallbacks');
    expect(call.body).toMatchObject({stream: true, thinking: {type: 'adaptive'}, output_config: {effort: 'high'}});
  });

  it('on Foundry, retries a declined request on the fallback deployment when one is configured', async () => {
    const foundry = {...config, llm: {...config.llm, provider: 'foundry' as const, model: 'my-opus-deployment'}};
    const {fetch, calls} = offline([
      {text: '', stop: 'refusal', details: {type: 'refusal', category: 'cyber', explanation: 'declined', fallback_credit_token: 'credit-token', fallback_has_prefill_claim: false}},
      {text: JSON.stringify(storyboard(['en']))},
    ]);
    const env = {ANTHROPIC_FOUNDRY_API_KEY: 'foundry-key', ANTHROPIC_FOUNDRY_RESOURCE: 'my-resource', YTS_FOUNDRY_FALLBACK_MODEL: 'my-fallback-deployment'};
    const client = createLlmClient(foundry.llm, env).withOptions({fetch, maxRetries: 0});
    const result = await generateStoryboard({topic, languages: ['en'], config: foundry, client});

    expect(result.attempts).toBe(1);
    expect(calls.map((call) => call.body.model)).toEqual(['my-opus-deployment', 'my-fallback-deployment']);
    expect(calls[0]!.headers.get('anthropic-beta')).toContain('fallback-credit-2026-07-01');
    expect(calls[1]!.body.fallback_credit_token).toMatchObject({token: 'credit-token'});
  });

  it('gets a refusal back from the stream helper as a stop reason, also when a JSON format was requested', async () => {
    const {fetch} = offline([{text: '', stop: 'refusal', details: {type: 'refusal', category: 'cyber', explanation: 'declined'}}]);
    const client = createLlmClient(config.llm, {ANTHROPIC_API_KEY: 'test-key'}).withOptions({fetch, maxRetries: 0});
    const failure = await shortenNarration({storyboard: storyboard(['en', 'hi']), language: 'hi', actualSeconds: 62, targetSeconds: 56, config, client}).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(LlmRefusalError);
    expect((failure as LlmRefusalError).category).toBe('cyber');
    expect((failure as Error).message).toContain('declined');
  });

  it('gets a truncated structured reply back without the SDK throwing, and repairs it', async () => {
    const good = JSON.stringify(narrationReply(() => narration('hi', undefined, 0.88)));
    const {fetch, calls} = offline([{text: good.slice(0, 80), stop: 'max_tokens'}, {text: good}]);
    const client = createLlmClient(config.llm, {ANTHROPIC_API_KEY: 'test-key'}).withOptions({fetch, maxRetries: 0});
    const result = await shortenNarration({storyboard: storyboard(['en', 'hi']), language: 'hi', actualSeconds: 62, targetSeconds: 56, config, client});

    expect(result.scenes).toHaveLength(4);
    expect(calls).toHaveLength(2);
    const retry = (calls[1]!.body.messages as Array<{content: string}>)[0]!.content;
    expect(retry).toContain('the reply was cut off at the output limit');
  });
});
