/**
 * The MCP tools check a storyboard, with the real layout checks, on the stage the channel draws on as
 * config/channel.json says. Seven messages after four make the actor cards shorter on the shorter stage only, and
 * there the picture is built again instead of carried on: a channel that burns captions in is told so, one that
 * does not is not.
 */
import fs from 'node:fs';
import path from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {Issue} from '../../src/core/validate';
import {createServer} from '../../src/mcp/server';
import {scratchProject, type ScratchProject} from '../pipeline/project';

const actors = [
  {id: 'user', kind: 'user', label: 'User'},
  {id: 'llm', kind: 'llm', label: 'LLM'},
  {id: 'host', kind: 'agent', label: 'Host'},
  {id: 'server', kind: 'mcp', label: 'Server'},
];
const hops = [['user', 'host'], ['host', 'llm'], ['llm', 'host'], ['host', 'server'], ['server', 'host'], ['host', 'llm'], ['llm', 'user']];
const messages = (count: number) => hops.slice(0, count).map(([from, to], index) => ({at: `@${10 + 10 * index}%`, from, to, label: `m${index + 1}`}));
/** Two scenes of one conversation between the same four actors, with four and then seven messages. */
const conversation = {
  schemaVersion: 1,
  topicId: 'stage-probe',
  title: 'Stage Probe',
  scenes: [
    {id: 'a', visual: {type: 'sequence', actors, messages: messages(4)}, narration: {en: 'One sentence for the first scene, long enough to give it some time on screen.'}},
    {id: 'b', visual: {type: 'sequence', actors, messages: messages(7)}, narration: {en: 'And a second sentence, just as long, that carries the same picture on.'}},
  ],
  youtube: {en: {title: 'Stage probe', description: 'Probe.', tags: [], hashtags: []}},
};
const REBUILT = /^scenes\[1\]\.visual: .*built again instead of carrying on: its actor cards are \d+\.\d px shorter than before, because it has 7 messages and the scene before 4\./;

let project: ScratchProject;
let client: Client;

beforeEach(async () => {
  project = scratchProject();
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({name: 'stage-test', version: '0.0.0'});
  const renderStills = async (_props: unknown, frames: number[], outputDir: string, prefix = 'frame'): Promise<string[]> => {
    fs.mkdirSync(outputDir, {recursive: true});
    return frames.map((frame) => {
      const file = path.join(outputDir, `${prefix}-${frame}.png`);
      fs.writeFileSync(file, 'png');
      return file;
    });
  };
  await Promise.all([createServer({renderStills}).connect(serverSide), client.connect(clientSide)]);
});
afterEach(async () => {
  await client.close();
  project.remove();
});

async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const result = await client.callTool({name, arguments: args});
  const text = (result.content as Array<{type: string; text?: string}>).find((part) => part.type === 'text')?.text ?? '';
  expect(result.isError, text).not.toBe(true);
  return JSON.parse(text) as Record<string, unknown>;
}

const said = (issues: unknown): string[] => (issues as Issue[]).map((issue) => `${issue.path}: ${issue.message}`);

describe('the MCP tools, on the stage of the channel', () => {
  for (const burnCaptions of [true, false]) {
    it(`${burnCaptions ? 'tell a channel that burns captions in' : 'do not tell a channel that does not'} that the picture is built again`, async () => {
      project.config.brand.burnCaptions = burnCaptions;
      project.writeConfig(project.config);
      const reports = {
        validate_storyboard: said((await call('validate_storyboard', {storyboard: conversation})).issues),
        save_storyboard: said((await call('save_storyboard', {storyboard: conversation})).warnings),
        get_storyboard: said((await call('get_storyboard', {topicId: 'stage-probe'})).issues),
        preview_frames: (await call('preview_frames', {topicId: 'stage-probe', frames: [10]})).warnings as string[],
      };
      for (const [tool, found] of Object.entries(reports)) expect(found.filter((line) => REBUILT.test(line)), tool).toHaveLength(burnCaptions ? 1 : 0);
    });
  }
});
