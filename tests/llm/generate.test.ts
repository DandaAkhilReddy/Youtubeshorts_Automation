import {APIError} from '@anthropic-ai/sdk';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {parseNarration} from '../../src/core/narration';
import type {Storyboard} from '../../src/core/storyboard';
import {validateStoryboard} from '../../src/core/validate';
import {spokenLength} from '../../src/llm/budget';
import {LlmRefusalError, LlmRequestError, StoryboardGenerationError} from '../../src/llm/errors';
import {MAX_REPAIR_ROUNDS, parseJsonReply, shortenNarration} from '../../src/llm/generate';
import {storyboardGuide} from '../../src/llm/guide';
import {HOOK, config, fakeClient, generateStoryboard, languagePack, narration, narrationReply, narrationWithMovedCue, sceneIds, storyboard, systemText, topic, userText} from './fixtures';
import {useTestChannel} from '../pipeline/project';

// What this file's code checks a storyboard with reads config/channel.json for the channel's pace and stage:
// the channel the tests are written for, not the owner's.
useTestChannel();

afterEach(() => {
  vi.unstubAllEnvs();
});

const withDigits = (): Storyboard => {
  const draft = storyboard(['en']);
  draft.scenes[0]!.narration.en = draft.scenes[0]!.narration.en.replace('next server', 'next 3 servers');
  return draft;
};

const english = (): Storyboard => storyboard(['en']);

/** An English draft whose second scene sends a message along an arrow that does not exist. */
function brokenDraft(): Storyboard {
  const draft = english();
  const visual = draft.scenes[1]!.visual;
  if (visual.type !== 'diagram') throw new Error('fixture changed');
  visual.steps![1] = {at: 'two', do: 'send', path: ['users', 's1']};
  return draft;
}

describe('generateStoryboard', () => {
  it('writes the English storyboard first, then each language, and returns a valid storyboard', async () => {
    const {client, requests} = fakeClient([english(), languagePack('hi'), languagePack('te')]);
    const result = await generateStoryboard({topic, languages: ['te', 'hi', 'en'], config, client});

    expect(result.attempts).toBe(3);
    expect(result.warnings).toEqual([]);
    expect(validateStoryboard(result.storyboard).ok).toBe(true);
    expect(result.storyboard.scenes.map((scene) => Object.keys(scene.narration))).toEqual(sceneIds.map(() => ['en', 'hi', 'te']));
    expect(Object.keys(result.storyboard.youtube)).toEqual(['en', 'hi', 'te']);

    expect(userText(requests[0]!)).toContain('in English only');
    expect(userText(requests[1]!)).toContain('Add the Hindi version');
    expect(userText(requests[2]!)).toContain('Add the Telugu version');
  });

  it('puts the guide, the schema and the topic in the prompt', async () => {
    const {client, requests} = fakeClient([english()]);
    await generateStoryboard({topic, languages: ['en'], config, client, recentTitles: ['Why caches lie | Caching']});

    const system = systemText(requests[0]!);
    expect(system).toContain(storyboardGuide());
    expect(system).toContain('"schemaVersion"');
    const user = userText(requests[0]!);
    expect(user).toContain(`"id": "${topic.id}"`);
    expect(user).toContain(topic.summary);
    for (const point of topic.keyPoints) expect(user).toContain(point);
    expect(user).toContain(topic.visualHint);
    expect(user).toContain('Why caches lie | Caching');
  });

  it('takes the model and effort from the config, streams with room to think, and caches the guide', async () => {
    const {client, requests} = fakeClient([english(), languagePack('hi')]);
    await generateStoryboard({topic, languages: ['en', 'hi'], config: {...config, llm: {provider: 'anthropic', model: 'some-model', effort: 'medium'}}, client});

    for (const request of requests) {
      expect(request.model).toBe('some-model');
      expect(request.output_config?.effort).toBe('medium');
      expect(request.thinking).toEqual({type: 'adaptive'});
      expect(request.max_tokens).toBeGreaterThanOrEqual(32_000);
      expect(request.system).toEqual([{type: 'text', text: expect.any(String), cache_control: {type: 'ephemeral'}}]);
      expect(request.fallbacks).toBe('default');
      expect(request.betas).toEqual(['server-side-fallback-2026-07-01']);
    }
    // The full storyboard schema is beyond what constrained output accepts; the small language reply is not.
    expect(requests[0]!.output_config?.format).toBeUndefined();
    expect(requests[1]!.output_config?.format).toMatchObject({type: 'json_schema', schema: {required: ['narration', 'youtube'], additionalProperties: false}});
    // The system prompt must be byte-identical between requests or the cache never hits.
    expect(systemText(requests[1]!)).toBe(systemText(requests[0]!));
  });

  it('does not send the server-side fallback to Foundry', async () => {
    const {client, requests} = fakeClient([english()]);
    await generateStoryboard({topic, languages: ['en'], config: {...config, llm: {...config.llm, provider: 'foundry'}}, client});
    expect(requests[0]!.fallbacks).toBeUndefined();
    expect(requests[0]!.betas).toBeUndefined();
  });

  it('sets the fields the topic decides, whatever the model wrote', async () => {
    const draft = {...english(), topicId: 'something-else', title: 'Wrong Title', kicker: 'Wrong', schemaVersion: 7};
    const {client} = fakeClient([draft]);
    const result = await generateStoryboard({topic, languages: ['en'], config, client});
    expect(result.storyboard).toMatchObject({schemaVersion: 1, topicId: topic.id, title: topic.title, kicker: topic.kicker});
  });

  it('keeps the hook line the model wrote, and asks for one', async () => {
    const {client, requests} = fakeClient([english(), languagePack('hi')]);
    const result = await generateStoryboard({topic, languages: ['en', 'hi'], config, client});
    expect(result.storyboard.hook).toBe(HOOK);
    expect(Object.keys(result.storyboard)).toEqual(['schemaVersion', 'topicId', 'title', 'kicker', 'hook', 'scenes', 'youtube']);
    expect(userText(requests[0]!)).toContain('`hook` is yours to write: at most 6 words');
    expect(userText(requests[0]!)).toMatch(/Aim for about \d+ characters of spoken English in total \(about \d+ words\)/);
    expect(userText(requests[1]!)).toMatch(/Aim for about \d+ characters of spoken Hindi in total \(about \d+ words\)/);
  });

  it('sends a draft without a hook line back once, then accepts it with a note', async () => {
    const bare = english();
    delete bare.hook;
    const {client, requests} = fakeClient([bare, bare]);
    const result = await generateStoryboard({topic, languages: ['en'], config, client});
    expect(userText(requests[1]!)).toContain('IMPROVE hook: there is no hook');
    expect(result.storyboard.hook).toBeUndefined();
    expect(result.warnings).toEqual([expect.stringContaining('there is no hook')]);
  });

  it('drops fields the model invented instead of failing on them', async () => {
    const {client} = fakeClient([{...english(), mood: 'upbeat'}]);
    const result = await generateStoryboard({topic, languages: ['en'], config, client});
    expect(result.storyboard).not.toHaveProperty('mood');

    // A null hook means "none", which the schema spells by leaving the field out.
    const nulled = fakeClient([{...english(), hook: null}, english()]);
    expect((await generateStoryboard({topic, languages: ['en'], config, client: nulled.client})).storyboard.hook).toBe(HOOK);
    expect(userText(nulled.requests[1]!)).toContain('IMPROVE hook: there is no hook');
  });

  it('lets YTS_LLM_MAX_TOKENS lower the output limit, and rejects a bad value before any request', async () => {
    vi.stubEnv('YTS_LLM_MAX_TOKENS', '8000');
    const {client, requests} = fakeClient([english()]);
    await generateStoryboard({topic, languages: ['en'], config, client});
    expect(requests[0]!.max_tokens).toBe(8000);

    vi.stubEnv('YTS_LLM_MAX_TOKENS', 'plenty');
    const second = fakeClient([english()]);
    await expect(generateStoryboard({topic, languages: ['en'], config, client: second.client})).rejects.toThrow(/YTS_LLM_MAX_TOKENS is "plenty"/);
    expect(second.requests).toHaveLength(0);
  });

  it('accepts a reply wrapped in a code fence', async () => {
    const {client} = fakeClient([`Here is the storyboard:\n\`\`\`json\n${JSON.stringify(english())}\n\`\`\``]);
    const result = await generateStoryboard({topic, languages: ['en'], config, client});
    expect(result.attempts).toBe(1);
  });

  describe('repair loop', () => {
    it('sends the validator report and the failed attempt back, and accepts the corrected version', async () => {
      const {client, requests} = fakeClient([brokenDraft(), english()]);
      const result = await generateStoryboard({topic, languages: ['en'], config, client});

      expect(result.attempts).toBe(2);
      expect(validateStoryboard(result.storyboard).ok).toBe(true);
      const second = userText(requests[1]!);
      expect(second.startsWith(userText(requests[0]!))).toBe(true);
      expect(second).toContain('<validator_report>');
      expect(second).toContain('ERROR scenes[1].visual.steps[1]: send goes from "users" to "s1" but there is no edge between them');
      expect(second).toContain('<previous_attempt>');
      expect(second).toContain(JSON.stringify(brokenDraft()));
    });

    it('asks again when the reply is not JSON', async () => {
      const {client, requests} = fakeClient(['I would be happy to help with that.', english()]);
      const result = await generateStoryboard({topic, languages: ['en'], config, client});
      expect(result.attempts).toBe(2);
      expect(userText(requests[1]!)).toContain('ERROR (reply): the reply is not valid JSON');
    });

    it('reports a reply that is JSON but not a storyboard', async () => {
      const {client, requests} = fakeClient([{scenes: 'none yet'}, english()]);
      await generateStoryboard({topic, languages: ['en'], config, client});
      expect(userText(requests[1]!)).toMatch(/ERROR scenes: /);
      expect(userText(requests[1]!)).toMatch(/ERROR youtube: /);
    });

    it(`gives up after ${MAX_REPAIR_ROUNDS} repair rounds with the remaining issues in the error`, async () => {
      const {client, requests} = fakeClient(Array.from({length: MAX_REPAIR_ROUNDS + 1}, () => brokenDraft()));
      const failure = await generateStoryboard({topic, languages: ['en'], config, client}).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(StoryboardGenerationError);
      const error = failure as StoryboardGenerationError;
      expect(error.attempts).toBe(MAX_REPAIR_ROUNDS + 1);
      expect(error.message).toContain('there is no edge between them');
      expect(error.message).toContain('docs/STORYBOARD_GUIDE.md');
      expect(requests).toHaveLength(MAX_REPAIR_ROUNDS + 1);
    });

    it('gives a usable storyboard one polishing round and reports what is still open', async () => {
      const {client, requests} = fakeClient([withDigits(), withDigits()]);
      const result = await generateStoryboard({topic, languages: ['en'], config, client});

      expect(result.attempts).toBe(2);
      expect(userText(requests[1]!)).toContain('IMPROVE scenes[0].narration.en: write numbers as words');
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toContain('write numbers as words');
      expect(validateStoryboard(result.storyboard).ok).toBe(true);
    });

    it('keeps the earlier storyboard when the polishing round breaks it', async () => {
      const {client} = fakeClient([withDigits(), brokenDraft()]);
      const result = await generateStoryboard({topic, languages: ['en'], config, client});

      expect(result.attempts).toBe(2);
      expect(result.storyboard.scenes[0]!.narration.en).toContain('next 3 servers');
      expect(result.warnings).toHaveLength(1);
    });
  });

  describe('a polishing round that fails', () => {
    const overloaded = (): Error => APIError.generate(529, {type: 'error', error: {type: 'overloaded_error', message: 'busy'}}, 'busy', new Headers());

    it('keeps the usable storyboard when the API errors, and says so', async () => {
      const {client, requests} = fakeClient([withDigits(), overloaded()]);
      const result = await generateStoryboard({topic, languages: ['en'], config, client});

      expect(requests).toHaveLength(2);
      expect(result.attempts).toBe(2);
      expect(validateStoryboard(result.storyboard).ok).toBe(true);
      expect(result.storyboard.scenes[0]!.narration.en).toContain('next 3 servers');
      expect(result.warnings).toHaveLength(2);
      expect(result.warnings[0]).toContain('write numbers as words');
      expect(result.warnings[1]).toMatch(/^the request to improve the storyboard for "load-balancing" failed, so the earlier version was kept: /);
      expect(result.warnings[1]).toContain('busy');
    });

    it('keeps the usable storyboard when the polishing request is declined', async () => {
      const {client} = fakeClient([withDigits(), {stop: 'refusal'}]);
      const result = await generateStoryboard({topic, languages: ['en'], config, client});
      expect(result.storyboard.scenes[0]!.narration.en).toContain('next 3 servers');
      expect(result.warnings[1]).toContain('The model declined');
    });

    it('goes on to the other languages afterwards', async () => {
      const {client, requests} = fakeClient([withDigits(), overloaded(), languagePack('hi')]);
      const result = await generateStoryboard({topic, languages: ['en', 'hi'], config, client});
      expect(requests).toHaveLength(3);
      expect(result.storyboard.scenes.every((scene) => scene.narration.hi !== undefined)).toBe(true);
    });

    it('still fails when there is nothing usable to fall back on', async () => {
      const {client} = fakeClient([brokenDraft(), overloaded()]);
      await expect(generateStoryboard({topic, languages: ['en'], config, client})).rejects.toBeInstanceOf(LlmRequestError);
    });

    it('does not hide a bug: an error that is not from the API still surfaces', async () => {
      const {client} = fakeClient([withDigits(), new TypeError('boom')]);
      await expect(generateStoryboard({topic, languages: ['en'], config, client})).rejects.toThrow('boom');
    });
  });

  describe('other languages', () => {
    it('cannot change the visuals, the cue ids or the English narration', async () => {
      const base = english();
      // A reply that tries to smuggle in a different picture and different English.
      const pack = {...(languagePack('hi') as object), scenes: [{id: 'problem', visual: {type: 'ring'}}], title: 'Hacked', en: 'changed'};
      const {client} = fakeClient([base, pack]);
      const result = await generateStoryboard({topic, languages: ['en', 'hi'], config, client});

      expect(result.storyboard.scenes.map((scene) => scene.visual)).toEqual(base.scenes.map((scene) => scene.visual));
      expect(result.storyboard.scenes.map((scene) => scene.narration.en)).toEqual(base.scenes.map((scene) => scene.narration.en));
      expect(result.storyboard.title).toBe(topic.title);
      expect(result.storyboard.youtube.en).toEqual(base.youtube.en);
      for (const scene of result.storyboard.scenes) {
        expect(parseNarration(scene.narration.hi!).order).toEqual(parseNarration(scene.narration.en).order);
      }
    });

    it('tells the language writer which cue markers each scene needs, in order', async () => {
      const {client, requests} = fakeClient([english(), languagePack('hi')]);
      await generateStoryboard({topic, languages: ['en', 'hi'], config, client});
      const request = userText(requests[1]!);
      for (const id of sceneIds) expect(request).toContain(`  - ${id}: {one} {two} {three} {four}`);
      expect(request).toContain('Devanagari');
    });

    it('sends a narration back when a cue marker is missing or renamed', async () => {
      const renamed = languagePack('hi', (sceneId) => (sceneId === 'spread' ? narration('hi', ['one', 'two', 'three', 'vier']) : narration('hi')));
      const {client, requests} = fakeClient([english(), renamed, languagePack('hi')]);
      const result = await generateStoryboard({topic, languages: ['en', 'hi'], config, client});

      expect(result.attempts).toBe(3);
      const repair = userText(requests[2]!);
      expect(repair).toContain('ERROR scenes[1].narration.hi: the cue markers must be exactly those of the English narration of this scene: {one} {two} {three} {four}. Missing: {four}. Not in the English: {vier}.');
      expect(repair).toContain('a step fires at cue "four" but the narration has no {four} marker');
    });

    it('sends a narration back when the cue markers are in a different order', async () => {
      const swapped = languagePack('te', (sceneId) => (sceneId === 'failure' ? narration('te', ['one', 'three', 'two', 'four']) : narration('te')));
      const {client, requests} = fakeClient([english(), swapped, languagePack('te')]);
      const result = await generateStoryboard({topic, languages: ['en', 'te'], config, client});

      expect(result.attempts).toBe(3);
      expect(userText(requests[2]!)).toContain('ERROR scenes[2].narration.te: the cue markers must come in the same order as in the English narration ({one} {two} {three} {four})');
      for (const scene of result.storyboard.scenes) {
        expect(parseNarration(scene.narration.te!).order).toEqual(['one', 'two', 'three', 'four']);
      }
    });

    it('sends a narration back when it is written in Latin letters', async () => {
      const roman = languagePack('hi', () => narration('en'));
      const {client, requests} = fakeClient([english(), roman, languagePack('hi')]);
      await generateStoryboard({topic, languages: ['en', 'hi'], config, client});
      expect(userText(requests[2]!)).toContain('must be Hindi written in Devanagari script');
    });

    it('gives a narration one round to move a marker that leaves the screen still for too long in that language', async () => {
      // Valid, but its {three} is on the last word of its sentence: the English moves every few seconds, this does not.
      const late = languagePack('hi', (sceneId) => (sceneId === 'failure' ? narrationWithMovedCue('hi', 'three', 'later') : narration('hi')));
      const {client, requests} = fakeClient([english(), late, languagePack('hi')]);
      const result = await generateStoryboard({topic, languages: ['en', 'hi'], config, client});

      expect(result.attempts).toBe(3);
      expect(result.warnings).toEqual([]);
      expect(userText(requests[2]!)).toMatch(/IMPROVE scenes\[2\]\.narration\.hi: in Hindi, nothing new happens on screen for about \d+ seconds.* Put \{three\} on an earlier word/);
    });

    it('gives a narration one round to say more briefly a scene whose stretch between two shares of it only that language leaves still', async () => {
      // In "failure" two steps fire at a share of the scene, not on a word, and this Hindi says the scene in more words
      // than the English: between those two moments the screen is still for longer in Hindi only.
      const shares = (): Storyboard => {
        const draft = english();
        const visual = draft.scenes[2]!.visual;
        if (visual.type === 'diagram') visual.steps = visual.steps!.map((step) => (step.at === 'two' ? {...step, at: '@25%'} : step.at === 'three' ? {...step, at: '@60%'} : step));
        draft.scenes[2]!.narration.en = draft.scenes[2]!.narration.en.replace(/\{(two|three)\}/g, '');
        return draft;
      };
      const hindi = (scale: number) =>
        languagePack('hi', (sceneId) => (sceneId === 'failure' ? narration('hi', ['one', 'two', 'three', 'four'], scale).replace(/\{(two|three)\}/g, '') : narration('hi')));
      const {client, requests} = fakeClient([shares(), hindi(1.3), hindi(1)]);
      const result = await generateStoryboard({topic, languages: ['en', 'hi'], config, client});

      expect(result.attempts).toBe(3);
      expect(result.warnings).toEqual([]);
      expect(userText(requests[2]!)).toMatch(/IMPROVE scenes\[2\]\.narration\.hi: in Hindi, nothing new happens on screen for about \d+ seconds.* Say all of "failure" more briefly/);
    });

    it('does not send a narration back for a stretch that the picture leaves still in every language', async () => {
      // The third scene keeps only its first step. The English writer, who drew the picture, is told in one polishing
      // round; the Hindi writer could only move markers, which would not help, so the Hindi is accepted as it comes.
      const still = (): Storyboard => {
        const draft = english();
        const visual = draft.scenes[2]!.visual;
        if (visual.type === 'diagram') visual.steps = visual.steps!.filter((step) => step.at === 'one');
        draft.scenes[2]!.narration.en = draft.scenes[2]!.narration.en.replace(/\{(two|three|four)\}/g, '');
        return draft;
      };
      const hindi = languagePack('hi', (sceneId) => (sceneId === 'failure' ? narration('hi').replace(/\{(two|three|four)\}/g, '') : narration('hi')));
      const {client, requests} = fakeClient([still(), still(), hindi]);
      const result = await generateStoryboard({topic, languages: ['en', 'hi'], config, client});

      expect(requests).toHaveLength(3);
      expect(result.attempts).toBe(3);
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toMatch(/^IMPROVE scenes\[2\]\.visual: nothing new happens on screen for about \d+ seconds/);
    });

    it('sends a reply back when a scene is missing from it', async () => {
      const partial = {...(languagePack('hi') as {narration: unknown[]; youtube: unknown})};
      partial.narration = partial.narration.slice(1);
      const {client, requests} = fakeClient([english(), partial, languagePack('hi')]);
      await generateStoryboard({topic, languages: ['en', 'hi'], config, client});
      expect(userText(requests[2]!)).toContain('ERROR narration: there is no entry for scene "problem"');
    });

    it('does not reopen an earlier language when a later one needs a repair', async () => {
      const bad = languagePack('te', () => narration('te', ['one', 'two', 'three']));
      const {client, requests} = fakeClient([english(), languagePack('hi'), bad, languagePack('te')]);
      const result = await generateStoryboard({topic, languages: ['en', 'hi', 'te'], config, client});
      expect(result.attempts).toBe(4);
      expect(userText(requests[3]!)).not.toMatch(/narration\.hi/);
      expect(userText(requests[3]!)).toMatch(/narration\.te/);
    });
  });

  describe('refusals, truncation and API errors', () => {
    it('stops at a refusal and says what to do', async () => {
      const {client, requests} = fakeClient([{stop: 'refusal', details: {type: 'refusal', category: 'cyber', explanation: 'flagged', fallback_credit_token: null, fallback_has_prefill_claim: false, recommended_model: null}}]);
      const failure = await generateStoryboard({topic, languages: ['en', 'hi'], config, client}).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(LlmRefusalError);
      const error = failure as LlmRefusalError;
      expect(error.category).toBe('cyber');
      expect(error.retryLater).toBe(false);
      expect(error.message).toContain('The same request would be declined again');
      expect(error.message).toContain('content/curriculum.json');
      expect(requests).toHaveLength(1);
    });

    it('says to run again later when the fallback model was too busy to be tried', async () => {
      const details = {type: 'refusal' as const, category: 'cyber' as const, explanation: null, fallback_credit_token: null, fallback_has_prefill_claim: false, recommended_model: 'claude-opus-4-8'};
      const {client} = fakeClient([{stop: 'refusal', details}]);
      const failure = await generateStoryboard({topic, languages: ['en'], config, client}).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(LlmRefusalError);
      expect((failure as LlmRefusalError).retryLater).toBe(true);
      expect((failure as Error).message).toContain('would have retried on claude-opus-4-8');
      expect((failure as Error).message).toContain('run the command again in a few minutes');
      expect((failure as Error).message).not.toContain('The same request would be declined again');
    });

    it('handles a refusal that carries no details and partial text', async () => {
      const {client} = fakeClient([english(), {stop: 'refusal', text: '{"narration": ['}]);
      const failure = await generateStoryboard({topic, languages: ['en', 'hi'], config, client}).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(LlmRefusalError);
      expect((failure as LlmRefusalError).category).toBeNull();
      expect((failure as Error).message).toContain('Hindi narration');
    });

    it('asks again when the reply was cut off, without echoing the fragment', async () => {
      const cut = JSON.stringify(english()).slice(0, 400);
      const {client, requests} = fakeClient([{stop: 'max_tokens', text: cut}, english()]);
      const result = await generateStoryboard({topic, languages: ['en'], config, client});

      expect(result.attempts).toBe(2);
      const second = userText(requests[1]!);
      expect(second).toContain('ERROR (reply): the reply was cut off at the output limit');
      expect(second).not.toContain('<previous_attempt>');
    });

    it('fails with the truncation named when every reply is cut off', async () => {
      const {client} = fakeClient(Array.from({length: MAX_REPAIR_ROUNDS + 1}, () => ({stop: 'max_tokens' as const, text: '{"schemaVersion": 1'})));
      const failure = await generateStoryboard({topic, languages: ['en'], config, client}).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(StoryboardGenerationError);
      expect((failure as Error).message).toContain('cut off at the output limit');
      // The owner is told which knobs move the limit; the model was not.
      expect((failure as Error).message).toContain('hit the limit of 64000 output tokens');
      expect((failure as Error).message).toContain('Lower llm.effort in config/channel.json');
    });

    it('does not mention the output limit when the last reply was complete but wrong', async () => {
      const {client} = fakeClient(Array.from({length: MAX_REPAIR_ROUNDS + 1}, () => brokenDraft()));
      const failure = await generateStoryboard({topic, languages: ['en'], config, client}).catch((error: unknown) => error);
      expect((failure as Error).message).not.toContain('output tokens');
    });

    it('turns an API error into advice and does not retry it itself', async () => {
      const rateLimited = APIError.generate(429, {type: 'error', error: {type: 'rate_limit_error', message: 'slow down'}}, 'slow down', new Headers());
      const {client, requests} = fakeClient([rateLimited]);
      const failure = await generateStoryboard({topic, languages: ['en'], config, client}).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(LlmRequestError);
      expect((failure as LlmRequestError).status).toBe(429);
      expect((failure as Error).message).toContain('Wait a few minutes');
      expect((failure as Error).cause).toBe(rateLimited);
      expect(requests).toHaveLength(1);
    });
  });
});

describe('shortenNarration', () => {
  const full = (): Storyboard => storyboard(['en', 'hi', 'te']);
  const total = (board: Storyboard, language: 'en' | 'hi' | 'te'): number =>
    board.scenes.reduce((sum, scene) => sum + spokenLength(scene.narration[language]!), 0);

  it('rewrites only that language, proportionally shorter, with every cue marker kept', async () => {
    const before = full();
    const {client, requests} = fakeClient([narrationReply(() => narration('hi', undefined, 0.88))]);
    const after = await shortenNarration({storyboard: before, language: 'hi', actualSeconds: 62, targetSeconds: 56, config, client});

    expect(validateStoryboard(after).ok).toBe(true);
    expect(total(after, 'hi')).toBeLessThanOrEqual(Math.floor(total(before, 'hi') * (56 / 62)));
    for (const [index, scene] of after.scenes.entries()) {
      expect(parseNarration(scene.narration.hi!).order).toEqual(['one', 'two', 'three', 'four']);
      expect(scene.narration.en).toBe(before.scenes[index]!.narration.en);
      expect(scene.narration.te).toBe(before.scenes[index]!.narration.te);
      expect(scene.visual).toEqual(before.scenes[index]!.visual);
    }
    expect(after.youtube).toEqual(before.youtube);

    const request = userText(requests[0]!);
    expect(request).toContain('runs 62.0 seconds');
    expect(request).toContain('fit in 56.0');
    expect(request).toContain('about 10 percent shorter');
    expect(request).toContain(`total: ${total(before, 'hi')} now, at most ${Math.floor(total(before, 'hi') * (56 / 62))}`);
    expect(request).not.toContain(before.scenes[0]!.narration.te!);
    expect(requests[0]!.output_config?.format).toMatchObject({type: 'json_schema', schema: {required: ['narration']}});
  });

  it('sends a rewrite back when it is still too long', async () => {
    const before = full();
    const {client, requests} = fakeClient([narrationReply(() => narration('te')), narrationReply(() => narration('te', undefined, 0.88))]);
    const after = await shortenNarration({storyboard: before, language: 'te', actualSeconds: 62, targetSeconds: 56, config, client});

    expect(requests).toHaveLength(2);
    expect(userText(requests[1]!)).toMatch(/ERROR narration\.te: the Telugu narration is \d+ spoken characters in total; it may be at most \d+/);
    expect(total(after, 'te')).toBeLessThan(total(before, 'te'));
  });

  it('sends a rewrite back when it dropped a cue marker', async () => {
    const dropped = narrationReply((sceneId) => narration('hi', sceneId === 'takeaway' ? ['one', 'two', 'three'] : undefined, 0.88));
    const {client, requests} = fakeClient([dropped, narrationReply(() => narration('hi', undefined, 0.88))]);
    await shortenNarration({storyboard: full(), language: 'hi', actualSeconds: 62, targetSeconds: 56, config, client});
    expect(userText(requests[1]!)).toContain('ERROR scenes[3].narration.hi: the cue markers must be exactly those of the English narration');
  });

  it('asks for detail back, once, when the rewrite cut far too much', async () => {
    const {client, requests} = fakeClient([narrationReply(() => narration('hi', undefined, 0.5)), narrationReply(() => narration('hi', undefined, 0.88))]);
    const after = await shortenNarration({storyboard: full(), language: 'hi', actualSeconds: 62, targetSeconds: 56, config, client});
    expect(userText(requests[1]!)).toContain('IMPROVE narration.hi');
    expect(total(after, 'hi')).toBeGreaterThan(total(full(), 'hi') * 0.7);
  });

  it('shortens English too, where the markers are checked against the steps', async () => {
    const {client} = fakeClient([narrationReply(() => narration('en', undefined, 0.88))]);
    const after = await shortenNarration({storyboard: full(), language: 'en', actualSeconds: 60, targetSeconds: 55, config, client});
    expect(total(after, 'en')).toBeLessThan(total(full(), 'en'));
  });

  it('is not sent advice about the picture, which it may not change', async () => {
    // No hook line and a first cue that comes late: both are for whoever writes the picture.
    const board = full();
    delete board.hook;
    board.scenes[0]!.narration.hi = `यह request अगले server पर जाने से पहले काफ़ी देर तक रुकी रहती है। ${board.scenes[0]!.narration.hi!}`;
    const {client, requests} = fakeClient([narrationReply((sceneId) => (sceneId === 'problem' ? `यह request काफ़ी देर रुकती है। ${narration('hi', undefined, 0.8)}` : narration('hi', undefined, 0.88)))]);
    await shortenNarration({storyboard: board, language: 'hi', actualSeconds: 62, targetSeconds: 56, config, client});
    expect(requests).toHaveLength(1);
  });

  it('refuses a target that is not shorter, before calling the model', async () => {
    const {client, requests} = fakeClient([]);
    await expect(shortenNarration({storyboard: full(), language: 'hi', actualSeconds: 50, targetSeconds: 55, config, client})).rejects.toThrow(RangeError);
    await expect(shortenNarration({storyboard: full(), language: 'hi', actualSeconds: 50, targetSeconds: 0, config, client})).rejects.toThrow(RangeError);
    expect(requests).toHaveLength(0);
  });

  it('says so when the storyboard has no narration in that language', async () => {
    const {client} = fakeClient([]);
    await expect(shortenNarration({storyboard: storyboard(['en']), language: 'te', actualSeconds: 62, targetSeconds: 56, config, client})).rejects.toThrow(/no Telugu narration/);
  });

  it('passes a refusal on', async () => {
    const {client} = fakeClient([{stop: 'refusal'}]);
    await expect(shortenNarration({storyboard: full(), language: 'hi', actualSeconds: 62, targetSeconds: 56, config, client})).rejects.toBeInstanceOf(LlmRefusalError);
  });
});

describe('parseJsonReply', () => {
  it('reads bare JSON, fenced JSON and JSON with a sentence around it', () => {
    expect(parseJsonReply('{"a": 1}')).toEqual({ok: true, value: {a: 1}});
    expect(parseJsonReply('```json\n{"a": 1}\n```')).toEqual({ok: true, value: {a: 1}});
    expect(parseJsonReply('Sure:\n{"a": {"b": [1, 2]}}\nDone.')).toEqual({ok: true, value: {a: {b: [1, 2]}}});
  });

  it('explains what is wrong otherwise', () => {
    expect(parseJsonReply('   ')).toEqual({ok: false, reason: 'the reply was empty'});
    expect(parseJsonReply('{"a": ')).toMatchObject({ok: false, reason: expect.stringContaining('not valid JSON')});
  });
});
