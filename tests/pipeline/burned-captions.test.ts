/**
 * Burned-in captions count as part of a video's look, like its template. A video made with them while the channel
 * has them off now, or without them while it burns them in now, goes up by no way at all: not by upload or the daily
 * job (publishShort, tests/pipeline/publish.test.ts), not by the MCP tools, not by the publish job of the weekly
 * schedule. The caption track is uploaded with every video, so burned-in captions the owner turned off would show
 * the narration twice. Each way up is asked in both directions here, through the real checks.
 */
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {createServer} from '../../src/mcp/server';
import {runPublish} from '../../src/pipeline/publisher';
import {produceShort} from '../../src/pipeline/produce';
import {CHANNEL, fakeYoutube} from '../youtube/fake';
import {TOPIC, fakeStages, sampleStoryboard, scratchProject, type ScratchProject} from './project';
import {makeWeek, weekConfig} from './weekFixture';

let project: ScratchProject;

beforeEach(() => {
  project = scratchProject();
  project.config.audio.music = 'none';
  project.writeStoryboard(sampleStoryboard());
});
afterEach(() => project.remove());

/** The channel's setting, written to its config/channel.json as the owner would write it. */
const channelBurnsCaptions = (on: boolean): void => {
  project.config.brand.burnCaptions = on;
  project.writeConfig(project.config);
};

describe('the MCP tools', () => {
  let client: Client;

  beforeEach(async () => {
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    client = new Client({name: 'burned-captions-test', version: '0.0.0'});
    // The stand-in check of the file passes, so what is refused is refused for its captions; upload_short has the real publishShort.
    await Promise.all([createServer({verifyShort: fakeStages().stages.verifyShort}).connect(serverSide), client.connect(clientSide)]);
  });
  afterEach(async () => client.close());

  const call = async (name: string): Promise<{isError: boolean; text: string}> => {
    const result = await client.callTool({name, arguments: {topicId: TOPIC, language: 'hi', ...(name === 'upload_short' ? {confirm: true} : {})}});
    return {isError: result.isError === true, text: (result.content as Array<{type: string; text?: string}>).find((part) => part.type === 'text')?.text ?? ''};
  };

  for (const made of [false, true]) {
    const why = made ? /has the narration burned in as captions, and the channel has them off now \(brand\.burnCaptions is false\)/ : /has no burned-in captions, and the channel burns them in now \(brand\.burnCaptions is true\)/;
    it(`refuse a video made ${made ? 'with' : 'without'} burned-in captions once the channel has them ${made ? 'off' : 'on'}`, async () => {
      channelBurnsCaptions(made);
      await produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice: 'cached'}, fakeStages().stages);
      // While the channel has them as the video was made, nothing stands in the way.
      expect(JSON.parse((await call('verify_short')).text)).toMatchObject({ok: true, uploadable: true});

      channelBurnsCaptions(!made);
      const verified = JSON.parse((await call('verify_short')).text) as {uploadable: boolean; notUploadableBecause?: string};
      expect(verified.uploadable).toBe(false);
      expect(verified.notUploadableBecause).toMatch(why);
      const upload = await call('upload_short');
      expect(upload.isError).toBe(true);
      expect(upload.text).toMatch(/^Refusing to upload "load-balancing" in Hindi: /);
      expect(upload.text).toMatch(why);
      expect(upload.text).toMatch(/--cached/);
    });
  }
});

describe('the publish job of the weekly schedule', () => {
  it('refuses a video made without burned-in captions once the channel burns them in, and uploads one made with them', async () => {
    const config = weekConfig(project.config, CHANNEL.id);
    config.brand.burnCaptions = true;
    makeWeek(config, [
      {topicId: TOPIC, date: '2026-11-30', language: 'hi', folder: 'Approved', patch: {burnCaptions: true}},
      {topicId: TOPIC, date: '2026-11-30', language: 'te', folder: 'Approved'},
    ]);
    const youtube = fakeYoutube();
    const summary = await runPublish({
      config,
      dryRun: false,
      log: () => undefined,
      now: () => new Date('2026-11-29T06:41:00Z'),
      deps: {
        env: {YT_CLIENT_ID: 'id', YT_CLIENT_SECRET: 'secret', YT_REFRESH_TOKEN_HI: 'hi', YT_REFRESH_TOKEN_TE: 'te'},
        youtube: {client: youtube.client, sleep: youtube.deps.sleep},
        verifyShort: fakeStages().stages.verifyShort,
      },
    });
    expect(summary.uploaded.map((entry) => entry.slotId)).toEqual(['2026-11-30-1-hi']);
    expect(summary.failures.map((failure) => failure.slotId)).toEqual(['2026-11-30-1-te']);
    expect(summary.failures[0]!.message).toMatch(/made without burned-in captions, and the channel has them on now \(brand\.burnCaptions\)\. Run the weekly job for 2026-W49 again/);
    // Only the video made with them went up.
    expect(youtube.client.videos.insert).toHaveBeenCalledTimes(1);
  });
});
