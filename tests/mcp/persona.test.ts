/**
 * Narrator personas through the MCP tools, the way an agent that writes a
 * storyboard itself meets them: it asks who narrates, and the tools that check
 * and save a storyboard refuse a narrator the config cannot voice, before
 * anything is produced. Nothing here renders, records or calls a model.
 */
import fs from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {Storyboard} from '../../src/core/storyboard';
import {createServer} from '../../src/mcp/server';
import type {Config} from '../../src/pipeline/config';
import {storyboardPath} from '../../src/pipeline/paths';
import {saveLedger} from '../../src/pipeline/topics';
import {TOPIC, sampleStoryboard, scratchProject, type ScratchProject} from '../pipeline/project';

type Reply = {isError: boolean; text: string; json: Record<string, unknown>};

let project: ScratchProject;
let client: Client;

async function call(name: string, args: Record<string, unknown> = {}): Promise<Reply> {
  const result = await client.callTool({name, arguments: args});
  const text = (result.content as Array<{type: string; text?: string}>).find((part) => part.type === 'text')?.text ?? '';
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // A plain sentence: `text` has it.
  }
  return {isError: result.isError === true, text, json};
}

/** The project's config with a roast persona (no Telugu voice) and, optionally, a rotation. */
function useVoices(rotation?: NonNullable<Config['voice']['rotation']>): void {
  const {personas: _personas, rotation: _rotation, ...voice} = project.config.voice;
  project.config.voice = {
    ...voice,
    personas: [{id: 'roast', name: 'The Roaster', tone: 'roast', style: 'Deadpan.', voices: {en: {id: 'voice-roast-en', name: 'Gravel'}, hi: {id: 'voice-roast-hi', name: 'Tez'}}}],
    ...(rotation ? {rotation} : {}),
  };
  project.writeConfig(project.config);
}

const narratedBy = (persona: Storyboard['persona']): Storyboard => ({...sampleStoryboard(), persona});

beforeEach(async () => {
  project = scratchProject();
  useVoices();
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({name: 'persona-test', version: '0.0.0'});
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
});
afterEach(async () => {
  await client.close();
  project.remove();
});

describe('narrators', () => {
  it('says who narrates each language on the day the video is published, and the persona field to write', async () => {
    useVoices({by: 'weekday', weekdays: {sat: 'roast', sun: 'roast'}});
    const saturday = await call('narrators', {topicId: 'caching', day: '2026-12-05'});
    expect(saturday.isError).toBe(false);
    expect(saturday.json).toMatchObject({topicId: 'caching', day: '2026-12-05', weekday: 'sat', storyboardWritten: false, personaField: {en: 'roast', hi: 'roast'}});
    expect(saturday.json.narrators).toMatchObject({
      en: {persona: 'roast', name: 'The Roaster', tone: 'roast', style: 'Deadpan.', voice: 'Gravel'},
      hi: {persona: 'roast', tone: 'roast'},
      // The roast persona has no Telugu voice, so the default narrator speaks Telugu, in its own tone.
      te: {persona: 'default', tone: 'teacher'},
    });
    expect(saturday.json.rotation).toMatch(/^Rotation: by the weekday of the day a video is published/);

    const monday = await call('narrators', {topicId: 'caching', day: '2026-12-07'});
    expect(monday.json).toMatchObject({weekday: 'mon', personaField: null});
  });

  it('keeps the narrators a written storyboard records, whatever the rotation says now', async () => {
    useVoices({by: 'fixed', persona: 'roast'});
    project.writeStoryboard(sampleStoryboard());
    const reply = await call('narrators', {topicId: TOPIC, day: '2026-12-05'});
    expect(reply.json).toMatchObject({storyboardWritten: true, personaField: null, narrators: {en: {persona: 'default'}, hi: {persona: 'default'}, te: {persona: 'default'}}});
  });

  it('refuses a topic outside the curriculum and a day that is not on the calendar', async () => {
    expect((await call('narrators', {topicId: 'no-such-topic'})).text).toMatch(/is not in content\/curriculum\.json/);
    const bad = await call('narrators', {topicId: TOPIC, day: '2026-02-30'});
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/is not a day written as YYYY-MM-DD/);
  });
});

describe('a storyboard that names a narrator the config cannot voice', () => {
  it('is reported as an error by validate_storyboard and get_storyboard', async () => {
    const validated = await call('validate_storyboard', {storyboard: narratedBy({en: 'ghost', te: 'roast'})});
    expect(validated.json.valid).toBe(false);
    expect(validated.json.summary).toMatch(/ERROR persona\.en: .*"ghost" is not a narrator persona/);
    expect(validated.json.summary).toMatch(/ERROR persona\.te: .*has no Telugu voice/);

    fs.writeFileSync(storyboardPath(TOPIC), JSON.stringify(narratedBy({en: 'ghost'})));
    expect((await call('get_storyboard', {topicId: TOPIC})).json).toMatchObject({valid: false, readyForDaily: false});
  });

  it('is not saved, and one whose narrators the config has is', async () => {
    const refused = await call('save_storyboard', {storyboard: narratedBy({en: 'ghost'})});
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^Not saved/);
    expect(refused.text).toMatch(/persona\.en/);
    expect(fs.existsSync(storyboardPath(TOPIC))).toBe(false);

    const saved = await call('save_storyboard', {storyboard: narratedBy({en: 'roast', hi: 'roast'})});
    expect(saved.isError).toBe(false);
    expect(JSON.parse(fs.readFileSync(storyboardPath(TOPIC), 'utf8')).persona).toEqual({en: 'roast', hi: 'roast'});
  });

  it('only gets a warning for a language already published, so a persona can be retired once its videos are out', async () => {
    saveLedger({published: [{topicId: TOPIC, language: 'en', videoId: 'v1', url: 'https://youtu.be/v1', channelId: null, privacyStatus: 'private', publishedAt: '2026-11-01T12:00:00Z'}]});
    const validated = await call('validate_storyboard', {storyboard: narratedBy({en: 'ghost'})});
    expect(validated.json.valid).toBe(true);
    expect(validated.json.summary).toMatch(/WARNING persona\.en: .*already published/);
  });

  it('is invalid and not ready in the topic listings too, as get_storyboard and validate say', async () => {
    project.writeStoryboard(narratedBy({en: 'ghost'}));
    expect((await call('get_storyboard', {topicId: TOPIC})).json).toMatchObject({valid: false, readyForDaily: false});
    // An agent told "ready for the daily job" would hand the daily run a topic whose English stops at the voice stage every day.
    expect((await call('next_topic')).json).toMatchObject({id: TOPIC, hasStoryboard: true, storyboardValid: false, readyForDaily: false});
    const listed = (await call('list_topics')).json.topics as Array<Record<string, unknown>>;
    expect(listed.find((row) => row.id === TOPIC)).toMatchObject({hasStoryboard: true, storyboardValid: false, readyForDaily: false});

    // Once the English video is out, the retired persona is only a warning there as well.
    saveLedger({published: [{topicId: TOPIC, language: 'en', videoId: 'v1', url: 'https://youtu.be/v1', channelId: null, privacyStatus: 'private', publishedAt: '2026-11-01T12:00:00Z'}]});
    expect((await call('next_topic')).json).toMatchObject({id: TOPIC, storyboardValid: true, readyForDaily: true});
    expect(((await call('list_topics')).json.topics as Array<Record<string, unknown>>).find((row) => row.id === TOPIC)).toMatchObject({storyboardValid: true, readyForDaily: true});
  });
});

describe('words no tone allows', () => {
  it('make validate_storyboard report the storyboard invalid and save_storyboard refuse it, however it was written', async () => {
    const rude = narratedBy({en: 'roast'});
    rude.scenes[0]!.narration.en = `You absolute clown. ${rude.scenes[0]!.narration.en}`;
    const validated = await call('validate_storyboard', {storyboard: rude});
    expect(validated.json.valid).toBe(false);
    expect(validated.json.summary).toMatch(/ERROR scenes\[0\]\.narration\.en: remove "You absolute clown": no tone allows profanity/);
    const saved = await call('save_storyboard', {storyboard: rude});
    expect(saved.isError).toBe(true);
    expect(fs.existsSync(storyboardPath(TOPIC))).toBe(false);
  });
});

describe('write_storyboard', () => {
  it('refuses a day that is not on the calendar before the model is asked anything', async () => {
    const reply = await call('write_storyboard', {topicId: TOPIC, day: '2026-02-30'});
    expect(reply.isError).toBe(true);
    expect(reply.text).toMatch(/"2026-02-30" is not a day written as YYYY-MM-DD/);
    expect(fs.existsSync(storyboardPath(TOPIC))).toBe(false);
  });
});
