/**
 * The MCP tools as a client sees them, over an in-memory connection. Rendering,
 * producing and publishing are stand-ins: what is tested is what each tool
 * tells the agent, and what it refuses to start.
 */
import fs from 'node:fs';
import path from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {Storyboard} from '../../src/core/storyboard';
import {generateStoryboard} from '../../src/llm/generate';
import {createServer, type ServerDeps} from '../../src/mcp/server';
import {PATHS, outputPaths, storyboardPath} from '../../src/pipeline/paths';
import {produceShort, type ProduceOptions} from '../../src/pipeline/produce';
import {publishShort} from '../../src/pipeline/daily';
import {YoutubeError} from '../../src/youtube/errors';
import {fakeYoutube} from '../youtube/fake';
import {buildNarrationScript} from '../../src/tts/take';
import {TOPIC, fakeStages, onlyLanguages, sampleStoryboard, scratchProject, takeFolderName, type ScratchProject} from '../pipeline/project';
import {filesIn, makeWeek, weekConfig} from '../pipeline/weekFixture';

// The model is never asked anything here: write_storyboard gets the storyboard a test hands it, and any other call fails.
vi.mock('../../src/llm/generate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/llm/generate')>()),
  generateStoryboard: vi.fn(async () => {
    throw new Error('A test asked the model for a storyboard without handing it one.');
  }),
}));

type Reply = {isError: boolean; text: string; json: Record<string, unknown>; images: number};

let project: ScratchProject;
let client: Client;
/** Every produce run the server started. */
let producing: ProduceOptions[];
let deps: Partial<ServerDeps>;

async function connect(): Promise<void> {
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({name: 'server-test', version: '0.0.0'});
  await Promise.all([createServer(deps).connect(serverSide), client.connect(clientSide)]);
}

async function call(name: string, args: Record<string, unknown> = {}): Promise<Reply> {
  const result = await client.callTool({name, arguments: args});
  const content = result.content as Array<{type: string; text?: string}>;
  const text = content.find((part) => part.type === 'text')?.text ?? '';
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // An error or a plain sentence: `text` has it.
  }
  return {isError: result.isError === true, text, json, images: content.filter((part) => part.type === 'image').length};
}

beforeEach(async () => {
  project = scratchProject();
  project.config.audio.music = 'none';
  project.writeConfig(project.config);
  producing = [];
  deps = {
    produceShort: async (options) => {
      producing.push(options);
      return produceShort(options, fakeStages().stages);
    },
    renderStills: async (_props, frames, outputDir, prefix = 'frame') => {
      fs.mkdirSync(outputDir, {recursive: true});
      return frames.map((frame) => {
        const file = path.join(outputDir, `${prefix}-${frame}.png`);
        fs.writeFileSync(file, 'png');
        return file;
      });
    },
    verifyShort: fakeStages().stages.verifyShort,
  };
  await connect();
});
afterEach(async () => {
  await client.close();
  project.remove();
});

const englishOnly = (): Storyboard => onlyLanguages(sampleStoryboard(), ['en']);

describe('a storyboard without every configured language', () => {
  it('is saved, and the result says which languages are missing and that the daily job cannot make it', async () => {
    const reply = await call('save_storyboard', {storyboard: englishOnly()});
    expect(reply.isError).toBe(false);
    expect(fs.existsSync(storyboardPath(TOPIC))).toBe(true);
    expect(reply.json.missingLanguages).toEqual(['hi', 'te']);
    expect(reply.json.readyForDaily).toBe(false);
    expect(reply.json.note).toMatch(/Not ready for the daily job.*Hindi, Telugu/);
  });

  it('is reported the same way by validate_storyboard and get_storyboard', async () => {
    const validated = await call('validate_storyboard', {storyboard: englishOnly()});
    expect(validated.json).toMatchObject({valid: true, missingLanguages: ['hi', 'te'], readyForDaily: false});
    expect(validated.json.summary).toMatch(/Not ready for the daily job/);

    project.writeStoryboard(englishOnly());
    expect((await call('get_storyboard', {topicId: TOPIC})).json).toMatchObject({valid: true, missingLanguages: ['hi', 'te'], readyForDaily: false});
  });

  it('shows up in list_topics and next_topic', async () => {
    project.writeStoryboard(englishOnly());
    const listed = (await call('list_topics')).json.topics as Array<Record<string, unknown>>;
    expect(listed[0]).toMatchObject({id: TOPIC, hasStoryboard: true, storyboardValid: true, missingLanguages: ['hi', 'te'], readyForDaily: false});
    expect(listed[1]).toMatchObject({id: 'caching', hasStoryboard: false, readyForDaily: false});
    expect((await call('next_topic')).json).toMatchObject({id: TOPIC, hasStoryboard: true, missingLanguages: ['hi', 'te'], readyForDaily: false});
  });

  it('counts a topic handed over in every language to be uploaded by hand as published, in next_topic and list_topics', async () => {
    project.writeStoryboard(sampleStoryboard());
    const posts = (['en', 'hi', 'te'] as const).map((language) => ({date: '2026-11-30', topicId: TOPIC, language, episode: 1, title: 'Load Balancing explained in 59 seconds'}));
    fs.writeFileSync(PATHS.manualPosts, JSON.stringify({posts}));
    expect((await call('next_topic')).json).toMatchObject({id: 'caching', hasStoryboard: false});
    const listed = (await call('list_topics')).json.topics as Array<Record<string, unknown>>;
    expect(listed[0]).toMatchObject({id: TOPIC, published: [], handedOver: ['en', 'hi', 'te'], ownVideo: []});
    const open = (await call('list_topics', {onlyUnpublished: true})).json.topics as Array<Record<string, unknown>>;
    expect(open.map((row) => row.id)).toEqual(['caching']);
  });

  it('has nothing to report once every language is there', async () => {
    const reply = await call('save_storyboard', {storyboard: sampleStoryboard()});
    expect(reply.json).toMatchObject({missingLanguages: [], readyForDaily: true});
    expect(reply.json).not.toHaveProperty('note');
    expect((await call('list_topics')).json.topics).toContainEqual(expect.objectContaining({id: TOPIC, readyForDaily: true}));
  });

  it('can be previewed in the language it has, and not in one it lacks', async () => {
    project.writeStoryboard(englishOnly());
    expect((await call('preview_frames', {topicId: TOPIC, language: 'en', frames: [100]})).isError).toBe(false);
    const hindi = await call('preview_frames', {topicId: TOPIC, language: 'hi', frames: [100]});
    expect(hindi.isError).toBe(true);
    expect(hindi.text).toMatch(/no Hindi narration yet/);
  });
});

describe('save_storyboard', () => {
  it('saves nothing when the storyboard has errors', async () => {
    const broken = sampleStoryboard();
    broken.scenes[1]!.id = broken.scenes[0]!.id;
    const reply = await call('save_storyboard', {storyboard: broken});
    expect(reply.isError).toBe(true);
    expect(reply.text).toMatch(/^Not saved/);
    expect(fs.existsSync(storyboardPath(TOPIC))).toBe(false);
  });

  it('saves no change that a made video still to go out no longer matches, and get_storyboard and validate_storyboard say why', async () => {
    // The weekly schedule made a Hindi video from the storyboard as it is, approved and waiting for its time.
    makeWeek(weekConfig(project.config, 'UC_test'), [{topicId: TOPIC, date: '2099-01-05', language: 'hi', folder: 'Approved'}], '2099-W02');
    const saved = fs.readFileSync(storyboardPath(TOPIC), 'utf8');
    const waiting = /made video 2099-01-05-1-hi: the Hindi video of Mon 5 Jan 19:00 \(week 2099-W02, approved\) was made from another version of this storyboard and is still to go out/;
    // Another hook is what every language shows.
    const hooked = {...sampleStoryboard(), hook: 'One server is never enough.'};
    const validated = await call('validate_storyboard', {storyboard: hooked});
    expect(validated.json.valid).toBe(false);
    expect(validated.text).toMatch(waiting);
    const refused = await call('save_storyboard', {storyboard: hooked});
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^Not saved/);
    expect(refused.text).toMatch(waiting);
    expect(fs.readFileSync(storyboardPath(TOPIC), 'utf8')).toBe(saved);
    // The English narration is not what the Hindi video says, so it may change.
    const english = sampleStoryboard();
    english.scenes[0]!.narration.en = english.scenes[0]!.narration.en.replace(/\s+\S+$/u, '.');
    expect((await call('save_storyboard', {storyboard: english})).isError).toBe(false);
    expect((await call('get_storyboard', {topicId: TOPIC})).json.valid).toBe(true);
    // A file changed by hand is reported too.
    fs.writeFileSync(storyboardPath(TOPIC), `${JSON.stringify(hooked, null, 2)}\n`);
    const reported = await call('get_storyboard', {topicId: TOPIC});
    expect(reported.json.valid).toBe(false);
    expect(reported.json.issues).toEqual([expect.objectContaining({level: 'error', path: 'made video 2099-01-05-1-hi', message: expect.stringMatching(/^the Hindi video of Mon 5 Jan 19:00 \(week 2099-W02, approved\)/)})]);
  });
});

describe('write_storyboard', () => {
  beforeEach(() => {
    vi.mocked(generateStoryboard).mockClear();
  });

  it('saves nothing save_storyboard would refuse: a draft that a made video still to go out no longer matches', async () => {
    // The weekly schedule made a Hindi video from the storyboard as it is, approved and waiting for its time.
    makeWeek(weekConfig(project.config, 'UC_test'), [{topicId: TOPIC, date: '2099-01-05', language: 'hi', folder: 'Approved'}], '2099-W02');
    const saved = fs.readFileSync(storyboardPath(TOPIC), 'utf8');
    // The model's draft has another hook, which every language shows.
    vi.mocked(generateStoryboard).mockResolvedValueOnce({storyboard: {...sampleStoryboard(), hook: 'One server is never enough.'}, attempts: 1, warnings: []});
    const refused = await call('write_storyboard', {topicId: TOPIC, overwrite: true, day: '2099-01-05'});
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^Not saved/);
    expect(refused.text).toMatch(/made video 2099-01-05-1-hi: the Hindi video of Mon 5 Jan 19:00 \(week 2099-W02, approved\) was made from another version of this storyboard and is still to go out/);
    expect(fs.readFileSync(storyboardPath(TOPIC), 'utf8')).toBe(saved);
    // A draft that changes only another language's narration leaves what that video shows and says as it was: it is saved.
    const english = sampleStoryboard();
    english.scenes[0]!.narration.en = english.scenes[0]!.narration.en.replace(/\s+\S+$/u, '.');
    vi.mocked(generateStoryboard).mockResolvedValueOnce({storyboard: english, attempts: 1, warnings: []});
    const written = await call('write_storyboard', {topicId: TOPIC, overwrite: true, day: '2099-01-05'});
    expect(written.isError).toBe(false);
    expect(written.json.saved).toBe(path.join('content', 'storyboards', `${TOPIC}.json`));
    expect(fs.readFileSync(storyboardPath(TOPIC), 'utf8')).toBe(`${JSON.stringify(english, null, 2)}\n`);
    expect(vi.mocked(generateStoryboard).mock.calls.map(([input]) => `${input.topic.id} ${input.day}`)).toEqual([`${TOPIC} 2099-01-05`, `${TOPIC} 2099-01-05`]);
  });
});

describe('preview_frames', () => {
  beforeEach(async () => {
    project.writeStoryboard(sampleStoryboard());
    // The topic has been voiced: a narrated run saved the timing of its take.
    await produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'cached'}, fakeStages().stages);
  });

  it('uses the timing of the recorded take while the narration is the recorded one', async () => {
    const reply = await call('preview_frames', {topicId: TOPIC, language: 'en', frames: [100, 900]});
    expect(reply.isError).toBe(false);
    expect(reply.images).toBe(2);
    expect(reply.json.timing).toBe('tts');
    expect(reply.json.timingNote).toMatch(/Measured from the recorded voice take/);
  });

  it('previews an edited storyboard with a fresh estimate, and says why, instead of failing on the old timing', async () => {
    const edited = sampleStoryboard();
    const scene = edited.scenes[0]!;
    // A new cue in every language and a step that fires on it: the saved take knows nothing about it.
    scene.narration.en = scene.narration.en.replace('Then it goes viral.', 'Then it goes {newcue}viral.');
    scene.narration.hi = scene.narration.hi!.replace('{flood}', '{newcue}{flood}');
    scene.narration.te = scene.narration.te!.replace('{flood}', '{newcue}{flood}');
    if (scene.visual.type !== 'diagram') throw new Error('the sample opens with a diagram');
    scene.visual.steps = [...(scene.visual.steps ?? []), {at: 'newcue', do: 'pulse', ids: ['users']}];
    expect(scene.narration.en).toContain('{newcue}');
    expect((await call('save_storyboard', {storyboard: edited})).isError).toBe(false);

    const reply = await call('preview_frames', {topicId: TOPIC, language: 'en', frames: [100]});
    expect(reply.isError).toBe(false);
    expect(reply.json.timing).toBe('estimate');
    expect(reply.json.timingNote).toMatch(/narration changed after the voice take was recorded/);
  });

  it('estimates again once the narration would be voiced as another take: here the channel changed its English voice', async () => {
    project.config.voice.voices.en = {...project.config.voice.voices.en, id: 'AnotherVoiceId0000000'};
    project.writeConfig(project.config);
    const reply = await call('preview_frames', {topicId: TOPIC, language: 'en', frames: [100]});
    expect(reply.isError).toBe(false);
    expect(reply.json.timing).toBe('estimate');
    expect(reply.json.timingNote).toMatch(/the narrator, its voice, the model or the voice settings changed after the voice take was recorded/);
  });

  it('previews a narration recorded before a slower pace was written, with the timing of its take', async () => {
    const {voice} = project.config;
    const text = buildNarrationScript(sampleStoryboard(), 'en').text;
    const folder = path.join(PATHS.ttsCache, takeFolderName({text, voiceId: voice.voices.en.id, modelId: voice.model, language: 'en', stability: voice.stability, similarityBoost: voice.similarityBoost, seed: voice.seed}));
    fs.mkdirSync(folder, {recursive: true});
    fs.writeFileSync(path.join(folder, 'take.mp3'), 'audio');
    fs.writeFileSync(path.join(folder, 'alignment.json'), JSON.stringify({characters: [], starts: [], ends: []}));
    project.config.voice.voices.en = {...project.config.voice.voices.en, pace: 0.8};
    project.writeConfig(project.config);
    const reply = await call('preview_frames', {topicId: TOPIC, language: 'en', frames: [100]});
    expect(reply.isError).toBe(false);
    expect(reply.json.timing).toBe('tts');
    expect(reply.json.warnings).toContainEqual(expect.stringMatching(/^narration\.en: English narration is estimated at \d+s .*It is voiced already/));
    // Without the take, it would be voiced anew: then it has to fit the estimate first.
    fs.rmSync(folder, {recursive: true});
    const unrecorded = await call('preview_frames', {topicId: TOPIC, language: 'en', frames: [100]});
    expect(unrecorded.isError).toBe(true);
    expect(unrecorded.text).toMatch(/English narration is estimated at \d+s at the pace of its voice \(0\.8 times the English rate\); at most \d+s fits\. Cut about/);
  });

  it('does not reuse the timing of a run without a voice', async () => {
    fs.rmSync(outputPaths(TOPIC, 'en').dir, {recursive: true});
    await produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'silent'}, fakeStages().stages);
    const reply = await call('preview_frames', {topicId: TOPIC, language: 'en', frames: [100]});
    expect(reply.json.timing).toBe('estimate');
    expect(reply.json.timingNote).toMatch(/has not been voiced yet/);
  });
});

describe('produce_short', () => {
  beforeEach(() => project.writeStoryboard(sampleStoryboard()));

  /** Put a recording of the Hindi narration in the take cache, as an earlier paid run would have left it. */
  function recordHindiTake(): void {
    const {voice} = project.config;
    const text = buildNarrationScript(sampleStoryboard(), 'hi').text;
    const folder = path.join(PATHS.ttsCache, takeFolderName({text, voiceId: voice.voices.hi.id, modelId: voice.model, language: 'hi', stability: voice.stability, similarityBoost: voice.similarityBoost, seed: voice.seed}));
    fs.mkdirSync(folder, {recursive: true});
    fs.writeFileSync(path.join(folder, 'take.mp3'), 'audio');
    fs.writeFileSync(path.join(folder, 'alignment.json'), JSON.stringify({characters: [], starts: [], ends: []}));
  }

  it('does not start a paid voice-over without confirmSpend: it answers with the cost and the free alternatives', async () => {
    const reply = await call('produce_short', {topicId: TOPIC, language: 'hi', voice: 'tts'});
    expect(reply.isError).toBe(true);
    expect(producing).toEqual([]);
    const characters = Array.from(buildNarrationScript(sampleStoryboard(), 'hi').text).length;
    expect(reply.text).toContain(`about ${characters} ElevenLabs credits`);
    expect(reply.text).toContain('confirmSpend: true');
    expect(reply.text).toMatch(/preview_frames/);
    expect(reply.text).toMatch(/voice "silent"/);
    expect(reply.text).toMatch(/voice "cached"/);
  });

  it('treats confirmSpend: false like no confirmation', async () => {
    expect((await call('produce_short', {topicId: TOPIC, language: 'hi', voice: 'tts', confirmSpend: false})).isError).toBe(true);
    expect(producing).toEqual([]);
  });

  it('starts the voice-over once the spend is confirmed', async () => {
    const reply = await call('produce_short', {topicId: TOPIC, language: 'hi', voice: 'tts', confirmSpend: true});
    expect(reply.isError).toBe(false);
    expect(producing.map((options) => options.voice)).toEqual(['tts']);
    expect(reply.json.uploadable).toBe(true);
  });

  it('does not ask when the narration is already recorded, because then it is free', async () => {
    recordHindiTake();
    const reply = await call('produce_short', {topicId: TOPIC, language: 'hi', voice: 'tts'});
    expect(reply.isError).toBe(false);
    expect(producing).toHaveLength(1);
    // Telugu has no recording, so it still needs the owner's word.
    expect((await call('produce_short', {topicId: TOPIC, language: 'te', voice: 'tts'})).isError).toBe(true);
    expect(producing).toHaveLength(1);
  });

  it('reuses a narration recorded before a slower pace was written, for free, as produce does', async () => {
    recordHindiTake();
    // The Hindi voice measured slower after its narration was recorded: the estimate of it now runs long.
    project.config.voice.voices.hi = {...project.config.voice.voices.hi, pace: 0.8};
    project.writeConfig(project.config);
    const reply = await call('produce_short', {topicId: TOPIC, language: 'hi', voice: 'tts'});
    expect(reply.isError).toBe(false);
    expect(producing.map((options) => options.voice)).toEqual(['tts']);
    expect(reply.json.warnings).toContainEqual(expect.stringMatching(/^narration\.hi: Hindi narration is estimated at \d+s at the pace of its voice \(0\.8 times the Hindi rate\).*It is voiced already/));
  });

  it('holds a narration not recorded yet to the estimate at the pace of its voice, before it asks for the spend', async () => {
    project.config.voice.voices.hi = {...project.config.voice.voices.hi, pace: 0.8};
    project.writeConfig(project.config);
    const reply = await call('produce_short', {topicId: TOPIC, language: 'hi', voice: 'tts'});
    expect(reply.isError).toBe(true);
    expect(reply.text).toMatch(/Hindi narration is estimated at \d+s at the pace of its voice \(0\.8 times the Hindi rate\); at most \d+s fits\. Cut about/);
    expect(producing).toEqual([]);
  });

  it('never asks for the free modes, and says that a preview is not for upload', async () => {
    const silent = await call('produce_short', {topicId: TOPIC, language: 'hi', voice: 'silent'});
    expect(silent.isError).toBe(false);
    expect(silent.json.uploadable).toBe(false);
    expect(silent.json.video).toBe(path.join('out', TOPIC, 'hi', 'preview', `${TOPIC}-hi.preview.mp4`));
    expect((await call('produce_short', {topicId: TOPIC, language: 'hi', voice: 'cached'})).isError).toBe(false);
    expect(producing.map((options) => options.voice)).toEqual(['silent', 'cached']);
  });

  it('describes where a preview goes and what the paid mode needs', async () => {
    const tool = (await client.listTools()).tools.find((entry) => entry.name === 'produce_short')!;
    expect(tool.description).toContain('out/<topic>/<lang>/preview/');
    expect(tool.description).toContain('confirmSpend');
  });
});

describe('verify_short', () => {
  it('says whether the video could be uploaded, not only whether the file is well formed', async () => {
    project.writeStoryboard(sampleStoryboard());
    await produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'cached'}, fakeStages().stages);
    expect((await call('verify_short', {topicId: TOPIC, language: 'en'})).json).toMatchObject({ok: true, uploadable: true});

    // Another language's script changed: the English video shows and says what it did.
    const edited = sampleStoryboard();
    edited.scenes[0]!.narration.hi = `${edited.scenes[0]!.narration.hi!} `;
    project.writeStoryboard(edited);
    expect((await call('verify_short', {topicId: TOPIC, language: 'en'})).json).toMatchObject({ok: true, uploadable: true});

    edited.title = 'Load Balancers';
    project.writeStoryboard(edited);
    const reply = await call('verify_short', {topicId: TOPIC, language: 'en'});
    expect(reply.json).toMatchObject({ok: true, uploadable: false});
    expect(reply.json.notUploadableBecause).toMatch(/storyboard changed/);
  });

  it('says a video made with other burned-in captions than the channel has now cannot be uploaded', async () => {
    project.writeStoryboard(sampleStoryboard());
    await produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'cached'}, fakeStages().stages);
    project.config.brand.burnCaptions = true;
    project.writeConfig(project.config);
    const reply = await call('verify_short', {topicId: TOPIC, language: 'en'});
    expect(reply.json).toMatchObject({ok: true, uploadable: false});
    expect(reply.json.notUploadableBecause).toMatch(/has no burned-in captions, and the channel burns them in now/);
  });

  it('does not take a preview for the video', async () => {
    project.writeStoryboard(sampleStoryboard());
    await produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'silent'}, fakeStages().stages);
    const reply = await call('verify_short', {topicId: TOPIC, language: 'en'});
    expect(reply.isError).toBe(true);
    expect(reply.text).toMatch(/No narrated video/);
  });
});

describe('upload_short', () => {
  const publication = {topicId: TOPIC, language: 'hi' as const, videoId: 'vid123', url: 'https://www.youtube.com/shorts/vid123', channelId: 'UC_somewhere', privacyStatus: 'private', publishedAt: '2026-11-28T08:00:00.000Z'};

  it("returns the uploader's warnings with the publication", async () => {
    deps.publishShort = async () => ({publication, warnings: ['youtube.channels.hi.channelId is not set in config/channel.json, so the upload went to whichever channel the token belongs to: "Some Channel" (UC_somewhere).']});
    const reply = await call('upload_short', {topicId: TOPIC, language: 'hi', confirm: true});
    expect(reply.isError).toBe(false);
    expect(reply.json).toMatchObject({videoId: 'vid123', channelId: 'UC_somewhere'});
    expect(reply.json.warnings).toEqual([expect.stringContaining('"Some Channel" (UC_somewhere)')]);
  });

  it('shows the id of a video that exists on YouTube when the upload is reported as failed', async () => {
    deps.publishShort = async () => {
      throw new YoutubeError('The Hindi video is on YouTube, but it could not be read back to confirm its privacy.', {reason: 'unverified', videoId: 'vid123'});
    };
    const reply = await call('upload_short', {topicId: TOPIC, language: 'hi', confirm: true});
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('https://www.youtube.com/shorts/vid123');
  });

  it("uploads a video narrated in a voice marked as a clone with YouTube's synthetic content label, through the real uploader", async () => {
    const youtube = fakeYoutube();
    deps.publishShort = (options) => publishShort(options, {verifyShort: fakeStages().stages.verifyShort, env: {YT_CLIENT_ID: 'id', YT_CLIENT_SECRET: 'secret', YT_REFRESH_TOKEN_HI: 'hi'}, youtube: youtube.deps});
    project.config.voice.voices.hi = {...project.config.voice.voices.hi, clone: true};
    project.config.audio.music = 'none';
    project.writeConfig(project.config);
    project.writeStoryboard(sampleStoryboard());
    await produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice: 'cached'}, fakeStages().stages);
    expect(project.config.youtube.containsSyntheticMedia).toBe(false);
    const reply = await call('upload_short', {topicId: TOPIC, language: 'hi', confirm: true});
    expect(reply.isError).toBe(false);
    expect(youtube.state.inserted?.requestBody.status?.containsSyntheticMedia).toBe(true);
    expect(reply.json.warnings).toContainEqual(expect.stringContaining('voice marked as a clone'));
  });

  it('refuses a video that no narrated run made, through the real gate', async () => {
    delete deps.publishShort;
    project.writeStoryboard(sampleStoryboard());
    await produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice: 'silent'}, fakeStages().stages);
    const reply = await call('upload_short', {topicId: TOPIC, language: 'hi', confirm: true});
    expect(reply.isError).toBe(true);
    expect(reply.text).toMatch(/Refusing to upload "load-balancing" in Hindi: there is no finished video/);
  });
});

describe('the week tools', () => {
  beforeEach(() => {
    // Saturday 28 November, 12:00 in Kolkata: the owner is reviewing week 49. Only the clock is faked.
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-11-28T06:30:00Z'));
    project.writeConfig(weekConfig(project.config, 'UC_channel'));
    makeWeek(project.config, [
      {topicId: TOPIC, date: '2026-11-30', language: 'en', folder: 'Review'},
      {topicId: TOPIC, date: '2026-11-30', language: 'hi', folder: 'Review'},
      {topicId: 'caching', date: '2026-12-01', language: 'en', folder: 'Review'},
    ]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('week_status lists every video of the week being reviewed, with its state', async () => {
    const reply = await call('week_status');
    expect(reply.isError).toBe(false);
    expect(reply.json.week).toBe('2026-W49');
    expect(reply.json.videos).toEqual([
      expect.objectContaining({id: '2026-11-30-1-hi', time: '19:00', language: 'hi', status: 'review'}),
      expect.objectContaining({id: '2026-11-30-1-en', time: '20:30', status: 'review'}),
      expect.objectContaining({id: '2026-12-01-1-en', topicId: 'caching', status: 'review'}),
    ]);
    expect(reply.json.summary).toMatch(/3 videos wait for a decision/);
  });

  it('week_status names the slots kept free for the owner\'s own videos', async () => {
    project.config.schedule.reserved = [{weekday: 'sunday', languages: ['en'], note: "owner's on-camera video"}];
    project.writeConfig(project.config);
    const reply = await call('week_status');
    expect(reply.json.ownersSlots).toEqual([{id: '2026-12-06-1-en', date: '2026-12-06', time: '20:30', language: 'en', note: "owner's on-camera video", status: null, holds: null}]);
    expect(reply.json.summary).toMatch(/kept free for owner's on-camera video; nothing is made or posted/);
    // A slot kept free after its video was made is named too, with what became of that video, in both lists.
    project.config.schedule.reserved = [{weekday: 'monday', languages: ['en'], note: 'live video'}];
    project.writeConfig(project.config);
    const later = await call('week_status');
    expect(later.json.ownersSlots).toEqual([
      {id: '2026-11-30-1-en', date: '2026-11-30', time: '20:30', language: 'en', note: 'live video', status: 'reserved', holds: 'a video of the series was made here before the slot was kept free; it is not posted'},
    ]);
    expect(later.json.videos).toContainEqual(expect.objectContaining({id: '2026-11-30-1-en', status: 'reserved', keptFreeFor: 'live video'}));
  });

  it('approve_slots does nothing without the owner\'s confirmation', async () => {
    const reply = await call('approve_slots', {slots: ['mon']});
    expect(reply.isError).toBe(true);
    expect(filesIn('Approved')).toEqual([]);
    const tool = (await client.listTools()).tools.find((entry) => entry.name === 'approve_slots')!;
    expect(tool.description).toMatch(/only when the owner has asked, in this conversation/);
  });

  it('approve_slots moves the chosen videos to Approved and says what it left', async () => {
    const reply = await call('approve_slots', {slots: ['mon', 'tue/hi'], confirm: true});
    expect(reply.isError).toBe(true);
    expect(reply.text).toMatch(/"tue\/hi" names no video of week 2026-W49/);
    const approved = await call('approve_slots', {slots: ['mon'], confirm: true});
    expect(approved.isError).toBe(false);
    expect((approved.json.approved as unknown[]).length).toBe(2);
    expect(filesIn('Approved')).toHaveLength(6);
    const again = await call('approve_slots', {slots: ['2026-11-30-1-en'], confirm: true});
    expect(again.json.leftAsTheyWere).toEqual([expect.objectContaining({slotId: '2026-11-30-1-en', why: 'already approved'})]);
  });

  it('skip_slots moves the chosen videos to Skipped', async () => {
    const reply = await call('skip_slots', {slots: ['caching']});
    expect(reply.isError).toBe(false);
    expect(filesIn('Skipped')).toHaveLength(3);
    expect((await call('week_status')).json.videos).toContainEqual(expect.objectContaining({id: '2026-12-01-1-en', status: 'skipped'}));
  });
});
