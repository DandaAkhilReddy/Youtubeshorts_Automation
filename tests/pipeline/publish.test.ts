/**
 * The last gate before YouTube: only the narrated video made from the
 * storyboard as it is now may be uploaded. Uses the real uploader against the
 * stand-in YouTube client; nothing leaves the machine.
 */
import fs from 'node:fs';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {publishShort, unpublishableReason, uploadFailureMessage, type PublishDeps} from '../../src/pipeline/daily';
import {outputPaths, storyboardPath} from '../../src/pipeline/paths';
import {produceShort, type ProduceReport} from '../../src/pipeline/produce';
import {loadLedger} from '../../src/pipeline/topics';
import {YoutubeError} from '../../src/youtube/errors';
import {CHANNEL, NEW_VIDEO_ID, fakeYoutube} from '../youtube/fake';
import {TOPIC, fakeStages, sampleStoryboard, scratchProject, testConfig, type ScratchProject} from './project';

/** The look of the channel the tests are written for, which the videos made in beforeEach are drawn in. */
const CHANNEL_TEMPLATE = testConfig().brand.template;

const ENV = {YT_CLIENT_ID: 'client-id', YT_CLIENT_SECRET: 'client-secret', YT_REFRESH_TOKEN_TE: 'refresh-token'};

let project: ScratchProject;
let youtube: ReturnType<typeof fakeYoutube>;
let deps: PublishDeps;

beforeEach(async () => {
  project = scratchProject();
  project.config.audio.music = 'none';
  project.writeStoryboard(sampleStoryboard());
  youtube = fakeYoutube();
  deps = {verifyShort: fakeStages().stages.verifyShort, env: ENV, youtube: youtube.deps};
  await produceShort({topicId: TOPIC, language: 'te', config: project.config, voice: 'cached'}, fakeStages().stages);
});
afterEach(() => project.remove());

const publish = () => publishShort({topicId: TOPIC, language: 'te', config: project.config, privacyStatus: 'private'}, deps);
const nothingWasSent = (): void => {
  expect(youtube.state.order).toEqual([]);
  expect(loadLedger().published).toEqual([]);
};

describe('publishShort', () => {
  it('uploads the narrated video of the current storyboard and records it', async () => {
    const {publication} = await publish();
    expect(publication).toMatchObject({topicId: TOPIC, language: 'te', videoId: NEW_VIDEO_ID, channelId: CHANNEL.id, privacyStatus: 'private'});
    expect(youtube.state.videoBodies[0]).toEqual(fs.readFileSync(outputPaths(TOPIC, 'te').video));
    expect(loadLedger().published).toEqual([publication]);
  });

  it("hands back the uploader's warnings, including the one that names the channel the video went to", async () => {
    // The committed config names no channel, so the uploader can only say where the token led.
    expect(project.config.youtube.channels.te.channelId).toBeNull();
    const {warnings} = await publish();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(`"${CHANNEL.title}" (${CHANNEL.id})`);
  });

  it('refuses a video made before the storyboard was changed', async () => {
    const storyboard = sampleStoryboard();
    storyboard.title = 'Load Balancers';
    project.writeStoryboard(storyboard);

    await expect(publish()).rejects.toThrow(/storyboard changed after the video was made[\s\S]*produce load-balancing -l te/);
    nothingWasSent();
  });

  it('takes a video whose storyboard changed only in another language, and refuses it once its own narration changed', async () => {
    const storyboard = sampleStoryboard();
    // English is tightened and the Hindi title rewritten: the Telugu video shows and says what it did.
    storyboard.scenes[0]!.narration.en = storyboard.scenes[0]!.narration.en.replace(/\s+\S+$/u, '.');
    storyboard.youtube.hi = {...storyboard.youtube.hi!, title: 'Another Hindi title'};
    project.writeStoryboard(storyboard);
    expect(unpublishableReason(TOPIC, 'te')).toBeNull();
    // A report from before videos recorded what they are made from is held to the whole file, as it always was.
    const out = outputPaths(TOPIC, 'te');
    const {storyboardLanguageSha256: _language, ...older} = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    fs.writeFileSync(out.report, JSON.stringify(older));
    expect(unpublishableReason(TOPIC, 'te')).toMatch(/storyboard changed after the video was made/);
    await produceShort({topicId: TOPIC, language: 'te', config: project.config, voice: 'cached'}, fakeStages().stages);
    expect(unpublishableReason(TOPIC, 'te')).toBeNull();

    storyboard.scenes[1]!.narration.te = `${storyboard.scenes[1]!.narration.te!} `;
    project.writeStoryboard(storyboard);
    await expect(publish()).rejects.toThrow(/storyboard changed after the video was made[\s\S]*produce load-balancing -l te/);
    nothingWasSent();
  });

  it('refuses a video with no report next to it', async () => {
    fs.rmSync(outputPaths(TOPIC, 'te').report);
    await expect(publish()).rejects.toThrow(/Refusing to upload[\s\S]*report\.json[\s\S]*produce load-balancing -l te/);
    nothingWasSent();
  });

  it('refuses a video whose report is for a run without a voice', async () => {
    const out = outputPaths(TOPIC, 'te');
    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    fs.writeFileSync(out.report, JSON.stringify({...report, narration: null}));
    await expect(publish()).rejects.toThrow(/made without a voice-over/);
    nothingWasSent();
  });

  it('refuses a video whose report does not say which storyboard and file it describes', async () => {
    const out = outputPaths(TOPIC, 'te');
    const {storyboardSha256: _storyboard, videoSha256: _video, ...older} = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    fs.writeFileSync(out.report, JSON.stringify(older));
    await expect(publish()).rejects.toThrow(/does not record which storyboard and which file it describes/);
    nothingWasSent();
  });

  it('refuses a file that is not the one the run wrote', async () => {
    fs.writeFileSync(outputPaths(TOPIC, 'te').video, 'another render, copied over the finished one');
    await expect(publish()).rejects.toThrow(/not the file the last produce run wrote/);
    nothingWasSent();
  });

  it('refuses when the report says verification failed', async () => {
    const out = outputPaths(TOPIC, 'te');
    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    fs.writeFileSync(out.report, JSON.stringify({...report, verify: {...report.verify, ok: false}}));
    await expect(publish()).rejects.toThrow(/did not pass verification/);
    nothingWasSent();
  });

  it('refuses a video drawn in another template than the one the channel uses now, until it is produced again', async () => {
    project.config.brand.template = 'paper';
    await expect(publish()).rejects.toThrow(new RegExp(`drawn in the "${CHANNEL_TEMPLATE}" template and the channel now uses "paper"[\\s\\S]*produce load-balancing -l te`));
    nothingWasSent();

    await produceShort({topicId: TOPIC, language: 'te', config: project.config, voice: 'cached'}, fakeStages().stages);
    const {publication} = await publish();
    expect(publication.videoId).toBe(NEW_VIDEO_ID);
  });

  it('refuses a video made with other burned-in captions than the channel has now, either way, until it is produced again', async () => {
    // The video made above has none; the owner turns them on, and the caption track would no longer be all there is.
    project.config.brand.burnCaptions = true;
    await expect(publish()).rejects.toThrow(/has no burned-in captions, and the channel burns them in now \(brand\.burnCaptions is true\)[\s\S]*produce load-balancing -l te/);
    nothingWasSent();
    await produceShort({topicId: TOPIC, language: 'te', config: project.config, voice: 'cached'}, fakeStages().stages);
    // Made with them, and the owner turns them off again: the narration would show twice, burned in and as the track.
    project.config.brand.burnCaptions = false;
    await expect(publish()).rejects.toThrow(/has the narration burned in as captions, and the channel has them off now \(brand\.burnCaptions is false\)/);
    nothingWasSent();
    project.config.brand.burnCaptions = true;
    const {publication} = await publish();
    expect(publication.videoId).toBe(NEW_VIDEO_ID);
  });

  it('takes a video whose report is from before there were templates to be in the first one', async () => {
    // A channel that has kept the first look, as every channel did then.
    project.config.brand.template = 'midnight';
    const out = outputPaths(TOPIC, 'te');
    const {template: _template, ...older} = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    fs.writeFileSync(out.report, JSON.stringify(older));
    expect(unpublishableReason(TOPIC, 'te', 'midnight')).toBeNull();
    expect(unpublishableReason(TOPIC, 'te', 'sunset')).toMatch(/drawn in the "midnight" template and the channel now uses "sunset"/);
    // Asked without a template, only the storyboard and the file are compared.
    expect(unpublishableReason(TOPIC, 'te')).toBeNull();
    const {publication} = await publish();
    expect(publication.videoId).toBe(NEW_VIDEO_ID);
  });

  it('refuses when there is no video at all', async () => {
    fs.rmSync(outputPaths(TOPIC, 'te').video);
    await expect(publish()).rejects.toThrow(/no finished video/);
    nothingWasSent();
  });

  it('still verifies the file itself before sending it', async () => {
    deps.verifyShort = async (file) => ({ok: false, file, checks: [{name: 'container duration', ok: false, expected: '59.000 s', actual: '58.900000 s'}], durationSeconds: 58.9, frames: 1767, integratedLufs: null, truePeakDb: null});
    await expect(publish()).rejects.toThrow(/fails verification[\s\S]*container duration/);
    nothingWasSent();
  });

  it('accepts the video again once it is produced from the changed storyboard', async () => {
    const storyboard = sampleStoryboard();
    storyboard.title = 'Load Balancers';
    project.writeStoryboard(storyboard);
    expect(unpublishableReason(TOPIC, 'te')).not.toBeNull();
    await produceShort({topicId: TOPIC, language: 'te', config: project.config, voice: 'cached'}, fakeStages().stages);
    expect(unpublishableReason(TOPIC, 'te')).toBeNull();
    expect(fs.existsSync(storyboardPath(TOPIC))).toBe(true);
  });
});

describe('publishShort and a 3-minute Short', () => {
  const long = () => outputPaths(TOPIC, 'te', 'final', 'short3');
  /** A finished 3-minute Short of the topic, as produce leaves it: in its own folder, its report naming the format. */
  const makeLong = (): void => {
    const short = outputPaths(TOPIC, 'te');
    fs.mkdirSync(long().dir, {recursive: true});
    fs.copyFileSync(short.video, long().video);
    const report = JSON.parse(fs.readFileSync(short.report, 'utf8')) as ProduceReport;
    fs.writeFileSync(long().report, JSON.stringify({...report, format: 'short3', frames: 5039}));
  };

  it('refuses a topic whose only finished video is a 3-minute Short, and does not say to produce it again', async () => {
    makeLong();
    fs.rmSync(outputPaths(TOPIC, 'te').video);
    fs.rmSync(outputPaths(TOPIC, 'te').report);
    const refusal = await publish().then(
      () => null,
      (error: Error) => error.message,
    );
    expect(refusal).toMatch(/^Refusing to upload "load-balancing" in Telugu: the finished video of this topic is a 3-minute Short \(out\/load-balancing\/te\/short3\/load-balancing-te-short3\.mp4\)\. Upload does not know that format yet/);
    expect(refusal).toMatch(/the owner uploads these by hand for now\. Nothing was sent\.$/);
    expect(refusal).not.toMatch(/Produce it again|npm run yts -- produce/);
    expect(unpublishableReason(TOPIC, 'te')).toMatch(/is a 3-minute Short/);
    nothingWasSent();
  });

  it('refuses a video whose report says it is a 3-minute Short, wherever it lies, before it is verified as a 59-second one', async () => {
    const out = outputPaths(TOPIC, 'te');
    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    fs.writeFileSync(out.report, JSON.stringify({...report, format: 'short3'}));
    let verified = 0;
    deps.verifyShort = async (file) => {
      verified++;
      return fakeStages().stages.verifyShort(file);
    };
    await expect(publish()).rejects.toThrow(/report\.json says the video next to it is a 3-minute Short, not a 59-second Short\. Upload does not know that format yet[\s\S]*Nothing was sent\./);
    expect(verified).toBe(0);
    nothingWasSent();
  });

  it('still uploads the 59-second video of a topic that has a 3-minute Short too, and never the 3-minute file', async () => {
    makeLong();
    fs.writeFileSync(long().video, 'the 3-minute file');
    const {publication} = await publish();
    expect(publication.videoId).toBe(NEW_VIDEO_ID);
    expect(youtube.state.videoBodies[0]).toEqual(fs.readFileSync(outputPaths(TOPIC, 'te').video));
  });

  it('takes a report that names the 59-second format, or none, as it always did', async () => {
    const out = outputPaths(TOPIC, 'te');
    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    expect(report.format).toBe('short59');
    expect(unpublishableReason(TOPIC, 'te', CHANNEL_TEMPLATE)).toBeNull();
    // A report written before there were formats names none: that video is a 59-second Short.
    const {format: _format, ...older} = report;
    fs.writeFileSync(out.report, JSON.stringify(older));
    expect(unpublishableReason(TOPIC, 'te', CHANNEL_TEMPLATE)).toBeNull();
  });
});

describe('publishShort and a cloned voice', () => {
  const sentLabel = (): boolean | null | undefined => youtube.state.inserted?.requestBody.status?.containsSyntheticMedia;
  const recordClone = (clonedVoice: boolean): void => {
    const out = outputPaths(TOPIC, 'te');
    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    fs.writeFileSync(out.report, JSON.stringify({...report, narration: {...report.narration!, clonedVoice}}));
  };

  it("uploads a video its run recorded as narrated in a cloned voice with YouTube's synthetic content label, whatever the config says", async () => {
    expect(project.config.youtube.containsSyntheticMedia).toBe(false);
    recordClone(true);
    const {warnings} = await publish();
    expect(sentLabel()).toBe(true);
    expect(warnings[0]).toBe(
      'The narration is in a voice marked as a clone ("clone": true in config/channel.json), so the video went up with YouTube\'s altered or synthetic content label, although youtube.containsSyntheticMedia is false.',
    );
  });

  it('labels it as well when the voice was marked as a clone after the video was made', async () => {
    recordClone(false);
    // The storyboard names no persona, so the default Telugu voice narrates it; the owner marks that voice now.
    project.config.voice.voices.te = {...project.config.voice.voices.te, clone: true};
    await publish();
    expect(sentLabel()).toBe(true);
  });

  it("sends the config's own setting for a voice that is not a clone, and a report from before voices could be marked counts as not one", async () => {
    await publish();
    expect(sentLabel()).toBe(false);
  });
});

describe('uploadFailureMessage', () => {
  it('adds the id and address of a video that reached YouTube although the upload failed', () => {
    const error = new YoutubeError('The Telugu video was uploaded, but YouTube stored it as PUBLIC instead of private.', {reason: 'privacy-mismatch', videoId: 'abc123XYZ_-'});
    const text = uploadFailureMessage(error);
    expect(text).toContain('stored it as PUBLIC');
    expect(text).toContain('id abc123XYZ_-');
    expect(text).toContain('https://www.youtube.com/shorts/abc123XYZ_-');
  });

  it('leaves other errors as they are', () => {
    expect(uploadFailureMessage(new YoutubeError('quota used up', {reason: 'quotaExceeded'}))).toBe('quota used up');
    expect(uploadFailureMessage('plain text')).toBe('plain text');
  });
});
