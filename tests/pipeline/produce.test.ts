/**
 * What a produce run leaves on disk, and what that allows to be uploaded.
 * The heavy stages are stand-ins, so these run in milliseconds.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {writeWav} from '../../src/audio/pcm';
import {SAMPLE_RATE, TOTAL_SAMPLES} from '../../src/core/constants';
import {storyboardSchema} from '../../src/core/storyboard';
import {estimateTiming, type VoiceTiming} from '../../src/core/timing';
import {narrationFingerprint, previewTiming, type SavedTiming} from '../../src/pipeline/inspect';
import {lintIssues} from '../../src/video/lint';
import {castMismatch, unpublishableReason} from '../../src/pipeline/daily';
import {castDrawnIn} from '../../src/core/format';
import {languageFingerprint} from '../../src/pipeline/madeFrom';
import {outputPaths} from '../../src/pipeline/paths';
import {loadStoryboard, produceShort, sha256File, type ProduceReport} from '../../src/pipeline/produce';
import {narrationTakeKey} from '../../src/tts/narrate';
import {NARRATION_STATS, TOPIC, fakeStages, onlyLanguages, sampleStoryboard, scratchProject, snapshot, type ScratchProject} from './project';

let project: ScratchProject;

beforeEach(() => {
  project = scratchProject();
  // The generated music bed takes seconds to synthesise and is beside the point here; tests/integration covers it.
  project.config.audio.music = 'none';
  project.writeStoryboard(sampleStoryboard());
});
afterEach(() => project.remove());

const produce = (voice: 'tts' | 'cached' | 'silent', stages = fakeStages().stages) => produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice}, stages);

describe('a narrated run', () => {
  it('records which storyboard and which file it made, and that is what makes the video uploadable', async () => {
    const result = await produce('cached');
    const out = outputPaths(TOPIC, 'hi');
    expect(result.video).toBe(out.video);
    expect(result.captions).toBe(out.captions);

    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    expect(report.verify.ok).toBe(true);
    expect(report.narration).not.toBeNull();
    expect(report.storyboardSha256).toBe(loadStoryboard(TOPIC, project.config.languages).sha256);
    // And what the Hindi video is made from in it: the shared pictures and the Hindi narration, narrator and YouTube text.
    expect(report.storyboardLanguageSha256).toBe(languageFingerprint(sampleStoryboard(), 'hi'));
    expect(report.storyboardLanguageSha256).not.toBe(languageFingerprint(sampleStoryboard(), 'en'));
    expect(report.videoSha256).toBe(sha256File(out.video));
    expect(unpublishableReason(TOPIC, 'hi')).toBeNull();
  });

  it('brings a line of the caption track up as its voice comes back, by the voice track it laid out', async () => {
    // A take whose alignment puts the first word of every scene 0.2 s after its voice is heard.
    const {stages} = fakeStages();
    let timing: VoiceTiming | null = null;
    stages.narrate = async (options) => {
      timing = {...estimateTiming(options.storyboard, options.language), source: 'tts'};
      const track = new Float32Array(TOTAL_SAMPLES);
      for (const scene of timing.scenes) {
        for (let i = Math.round((scene.start - 0.2) * SAMPLE_RATE); i < Math.round(scene.end * SAMPLE_RATE); i++) track[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
      }
      writeWav(options.outputFile, [track]);
      return {voiceFile: options.outputFile, timing, stats: NARRATION_STATS, warnings: []};
    };
    await produce('cached', stages);

    const seconds = (stamp: string): number => {
      const [h, m, s, ms] = stamp.split(/[:,]/).map(Number) as [number, number, number, number];
      return h * 3600 + m * 60 + s + ms / 1000;
    };
    const starts = [...fs.readFileSync(outputPaths(TOPIC, 'hi').captions, 'utf8').matchAll(/^(\S+) --> /gm)].map((match) => seconds(match[1]!));
    for (const scene of timing!.scenes) {
      expect(starts.some((start) => Math.abs(start - (scene.start - 0.2)) < 0.025)).toBe(true);
      expect(starts).not.toContain(Math.round(scene.start * 1000) / 1000);
    }
  });

  it('saves the timing together with the narration it was measured from', async () => {
    await produce('cached');
    const saved = JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'hi').timing, 'utf8')) as {timing: {source: string}; narrationSha256: string};
    expect(saved.timing.source).toBe('tts');
    expect(saved.narrationSha256).toBe(narrationFingerprint(sampleStoryboard(), 'hi'));
  });

  it('leaves nothing uploadable when it fails at the voice, even though an earlier run had succeeded', async () => {
    await produce('cached');
    const out = outputPaths(TOPIC, 'hi');
    const failing = fakeStages().stages;
    failing.narrate = async () => {
      throw new Error('No recorded take matches this Hindi narration');
    };

    await expect(produce('cached', failing)).rejects.toThrow(/No recorded take/);

    expect(fs.existsSync(out.video)).toBe(false);
    expect(fs.existsSync(out.captions)).toBe(false);
    expect(fs.existsSync(out.report)).toBe(false);
    expect(unpublishableReason(TOPIC, 'hi')).toMatch(/no finished video/);
  });

  it('finds out that the music cannot be used before the voice is paid for', async () => {
    const bed = path.join(project.root, 'bed.mp3');
    fs.writeFileSync(bed, 'not audio');
    project.config.audio.music = bed;
    const {stages, calls} = fakeStages();
    stages.checkMusic = async (file) => {
      calls.push(`music ${path.basename(file)}`);
      throw new Error(`The music file "${file}" has no audio stream.`);
    };

    await expect(produce('tts', stages)).rejects.toThrow(/no audio stream/);

    expect(calls).toEqual(['music bed.mp3']);
  });

  it('checks a usable music file once, before the voice', async () => {
    const bed = path.join(project.root, 'bed.mp3');
    fs.writeFileSync(bed, 'stands in for audio');
    project.config.audio.music = bed;
    const {stages, calls} = fakeStages();

    await produce('tts', stages);

    expect(calls.slice(0, 2)).toEqual(['music', 'narrate hi']);
  });

  it('leaves nothing uploadable when the render fails', async () => {
    await produce('cached');
    const failing = fakeStages().stages;
    failing.renderShort = async () => {
      throw new Error('the browser crashed');
    };
    await expect(produce('cached', failing)).rejects.toThrow(/browser crashed/);
    expect(unpublishableReason(TOPIC, 'hi')).not.toBeNull();
    expect(fs.existsSync(outputPaths(TOPIC, 'hi').report)).toBe(false);
  });

  it('removes the old video before the storyboard is even read, so an invalid storyboard cannot keep one alive', async () => {
    await produce('cached');
    fs.writeFileSync(path.join(project.root, 'content', 'storyboards', `${TOPIC}.json`), '{"schemaVersion": 1}');
    await expect(produce('cached')).rejects.toThrow(/invalid/);
    expect(fs.existsSync(outputPaths(TOPIC, 'hi').video)).toBe(false);
  });

  it('keeps a video that fails verification from being uploaded', async () => {
    const failing = fakeStages().stages;
    failing.verifyShort = async (file) => ({ok: false, file, checks: [{name: 'video frames', ok: false, expected: '1770', actual: '1769'}], durationSeconds: 58.967, frames: 1769, integratedLufs: null, truePeakDb: null});
    await expect(produce('cached', failing)).rejects.toThrow(/failed verification/);
    expect(unpublishableReason(TOPIC, 'hi')).toMatch(/did not pass verification/);
  });
});

describe('a run without a voice', () => {
  it('writes a preview in a folder of its own and reports that file', async () => {
    const {stages, calls} = fakeStages();
    const result = await produce('silent', stages);
    const preview = outputPaths(TOPIC, 'hi', 'preview');
    expect(result.video).toBe(preview.video);
    expect(path.dirname(result.video)).toBe(path.join(project.root, 'out', TOPIC, 'hi', 'preview'));
    expect(result.captions).toBeNull();
    expect(result.narration).toBeNull();
    expect(calls).not.toContain('narrate hi');
    expect(fs.existsSync(preview.report)).toBe(true);
  });

  it('cannot be uploaded: the upload only ever looks at the narrated video', async () => {
    await produce('silent');
    expect(fs.existsSync(outputPaths(TOPIC, 'hi').video)).toBe(false);
    expect(unpublishableReason(TOPIC, 'hi')).toMatch(/no finished video/);
  });

  it('does not touch the narrated video, its captions, its timing or its report', async () => {
    await produce('cached');
    const dir = outputPaths(TOPIC, 'hi').dir;
    const insidePreview = (relative: string): boolean => relative.split(path.sep)[0] === 'preview';
    const before = snapshot(dir, insidePreview);
    expect(Object.keys(before).sort()).toEqual([`${TOPIC}-hi.mp4`, `${TOPIC}-hi.srt`, 'mix.wav', 'props.json', 'report.json', 'timing.json', 'video-silent.mp4', 'voice.wav']);

    await produce('silent');

    expect(snapshot(dir, insidePreview)).toEqual(before);
    expect(unpublishableReason(TOPIC, 'hi')).toBeNull();
  });
});

describe('a template sample', () => {
  const sample = (voice: 'tts' | 'cached' | 'silent', stages = fakeStages().stages) =>
    produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice, sample: 'paper'}, stages);

  it('is drawn in the template asked for, in a folder of its own', async () => {
    const result = await sample('cached');
    const out = outputPaths(TOPIC, 'hi', {sample: 'paper'});
    expect(result.video).toBe(out.video);
    expect(path.relative(project.root, result.video)).toBe(path.join('out', TOPIC, 'hi', 'templates', 'paper', `${TOPIC}-hi.paper.mp4`));
    const props = JSON.parse(fs.readFileSync(out.props, 'utf8')) as {brand: {template: string}};
    expect(props.brand.template).toBe('paper');
    expect((JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport).template).toBe('paper');
    // The channel's own template is whatever the configuration says, and is not this one.
    expect(project.config.brand.template).not.toBe('paper');
  });

  it('never pays for a voice', async () => {
    const {stages, calls} = fakeStages();
    await expect(sample('tts', stages)).rejects.toThrow(/never pays for a voice-over/);
    expect(calls).toEqual([]);
  });

  it('cannot be uploaded, and leaves the narrated video exactly as it was', async () => {
    await sample('cached');
    expect(unpublishableReason(TOPIC, 'hi')).toMatch(/no finished video/);

    await produce('cached');
    const dir = outputPaths(TOPIC, 'hi').dir;
    const insideSamples = (relative: string): boolean => relative.split(path.sep)[0] === 'templates';
    const before = snapshot(dir, insideSamples);
    await sample('cached');
    await produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice: 'silent', sample: 'terminal'}, fakeStages().stages);
    expect(snapshot(dir, insideSamples)).toEqual(before);
    expect(unpublishableReason(TOPIC, 'hi')).toBeNull();
    expect(fs.existsSync(outputPaths(TOPIC, 'hi', {sample: 'terminal'}).video)).toBe(true);
  });

  it('can have captions burned in, whatever the channel says, and is then kept in a folder of its own', async () => {
    for (const channel of [false, true]) {
      // The channel's own setting, written as the owner would write it.
      project.config.brand.burnCaptions = channel;
      project.writeConfig(project.config);
      const result = await produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice: 'cached', sample: 'sketch', captions: true}, fakeStages().stages);
      const out = outputPaths(TOPIC, 'hi', {sample: 'sketch', captions: true});
      expect(result.video, `channel ${channel}`).toBe(out.video);
      expect(path.relative(project.root, result.video)).toBe(path.join('out', TOPIC, 'hi', 'templates', 'sketch-captions', `${TOPIC}-hi.sketch-captions.mp4`));
      const props = JSON.parse(fs.readFileSync(out.props, 'utf8')) as {brand: {template: string; burnCaptions: boolean}; captions: unknown[]};
      expect(props.brand, `channel ${channel}`).toMatchObject({template: 'sketch', burnCaptions: true});
      expect(props.captions.length).toBeGreaterThan(10);
      expect((JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport).burnCaptions).toBe(true);
    }
    // The same template without captions is another sample, in its own folder.
    expect(outputPaths(TOPIC, 'hi', {sample: 'sketch'}).dir).not.toBe(outputPaths(TOPIC, 'hi', {sample: 'sketch', captions: true}).dir);
  });

  it('is the only video captions can be switched on for from the command line', async () => {
    const {stages, calls} = fakeStages();
    await expect(produceShort({topicId: TOPIC, language: 'hi', config: project.config, voice: 'cached', captions: true}, stages)).rejects.toThrow(/set "burnCaptions" under "brand"/);
    expect(calls).toEqual([]);
  });

  it('draws the narrated video in the template of the configuration', async () => {
    project.config.brand.template = 'sunset';
    await produce('cached');
    const props = JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'hi').props, 'utf8')) as {brand: {template: string}};
    expect(props.brand.template).toBe('sunset');
    // The report says so too: it is what upload goes by.
    expect((JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'hi').report, 'utf8')) as ProduceReport).template).toBe('sunset');
    expect(unpublishableReason(TOPIC, 'hi', 'sunset')).toBeNull();
    expect(unpublishableReason(TOPIC, 'hi', 'midnight')).toMatch(/drawn in the "sunset" template and the channel now uses "midnight"/);
  });
});

describe('the timing a narrated run saves', () => {
  it("says which take it is, so a preview drops it once the narrator's voice changes", async () => {
    await produce('cached');
    const timingFile = outputPaths(TOPIC, 'hi').timing;
    const saved = JSON.parse(fs.readFileSync(timingFile, 'utf8')) as SavedTiming;
    const {storyboard} = loadStoryboard(TOPIC, project.config.languages);
    expect(saved.takeKey).toBe(narrationTakeKey(storyboard, 'hi', project.config));
    expect(previewTiming(storyboard, 'hi', timingFile, {takeKey: narrationTakeKey(storyboard, 'hi', project.config), pace: 1}).timing.source).toBe('tts');
    // The owner gives the Hindi narrator another voice: the next voice-over is another take, at its own pace.
    const voices = {...project.config.voice.voices, hi: {id: 'another-hindi-voice', name: 'Another'}};
    const otherVoice = {...project.config, voice: {...project.config.voice, voices}};
    expect(narrationTakeKey(storyboard, 'hi', otherVoice)).not.toBe(saved.takeKey);
    expect(previewTiming(storyboard, 'hi', timingFile, {takeKey: narrationTakeKey(storyboard, 'hi', otherVoice), pace: 1}).timing.source).toBe('estimate');
    // A persona the config does not have has no take at all.
    expect(narrationTakeKey({...storyboard, persona: {hi: 'ghost'}}, 'hi', project.config)).toBeNull();
  });
});

describe('burned-in captions', () => {
  it('are recorded in the report, and upload refuses a video made the other way than the channel has them now', async () => {
    project.config.brand.burnCaptions = true;
    project.writeConfig(project.config);
    await produce('cached');
    expect((JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'hi').report, 'utf8')) as ProduceReport).burnCaptions).toBe(true);
    const {template} = project.config.brand;
    expect(unpublishableReason(TOPIC, 'hi', template, true)).toBeNull();
    // The owner turns them off again: this video would put the narration on the picture and under it as the caption track.
    expect(unpublishableReason(TOPIC, 'hi', template, false)).toMatch(/has the narration burned in as captions, and the channel has them off now/);

    project.config.brand.burnCaptions = false;
    project.writeConfig(project.config);
    await produce('cached');
    expect(unpublishableReason(TOPIC, 'hi', template, false)).toBeNull();
    expect(unpublishableReason(TOPIC, 'hi', template, true)).toMatch(/has no burned-in captions, and the channel burns them in now/);
    // "cast" burns them in only where the cast is drawn: a 59-second Short has none, with or without a cast.
    expect(unpublishableReason(TOPIC, 'hi', template, 'cast')).toBeNull();
    expect(unpublishableReason(TOPIC, 'hi', template, 'cast', {design: 'photo'})).toBeNull();
  });
});

describe('the cast', () => {
  it('is recorded in the report, and upload refuses a video whose cast is not the one its format draws for the channel now', async () => {
    project.config.brand.cast = {design: 'storybook'};
    project.writeConfig(project.config);
    await produce('cached');
    const {report: reportFile} = outputPaths(TOPIC, 'hi');
    // A 59-second Short never draws the cast, whatever the channel has.
    expect((JSON.parse(fs.readFileSync(reportFile, 'utf8')) as ProduceReport).cast).toBeNull();
    const {template, burnCaptions} = project.config.brand;
    expect(unpublishableReason(TOPIC, 'hi', template, burnCaptions, {design: 'storybook'})).toBeNull();
    expect(unpublishableReason(TOPIC, 'hi', template, burnCaptions, null)).toBeNull();

    // A record that says it drew the cast is not this 59-second video, whichever cast the channel has.
    const report = JSON.parse(fs.readFileSync(reportFile, 'utf8')) as ProduceReport;
    fs.writeFileSync(reportFile, JSON.stringify({...report, cast: 'storybook'}));
    expect(unpublishableReason(TOPIC, 'hi', template, burnCaptions, null)).toMatch(/drawn with the cast in the "storybook" design, and the channel draws no cast in it now \(brand\.cast\)/);
    expect(unpublishableReason(TOPIC, 'hi', template, burnCaptions, {design: 'storybook'})).toMatch(/drawn with the cast in the "storybook" design, and the channel draws no cast in it now/);
    // Not asked about the cast, it is not checked, as before there was one.
    expect(unpublishableReason(TOPIC, 'hi', template, burnCaptions)).toBeNull();
  });

  it('is held to the design the format draws for the channel, both ways', () => {
    // A format that draws it: the 3-minute Short. Upload does not take one yet, so the words are asked directly.
    expect(castDrawnIn({cast: {design: 'storybook'}}, 'short3')).toBe('storybook');
    expect(castDrawnIn({}, 'short3')).toBeNull();
    expect(castDrawnIn({cast: {design: 'storybook'}}, 'short59')).toBeNull();
    expect(castDrawnIn({cast: {design: 'storybook'}}, undefined)).toBeNull();
    expect(castMismatch(null, 'storybook')).toMatch(/drawn without the cast, and the channel draws it in the "storybook" design now \(brand\.cast\)/);
    expect(castMismatch('storybook', null)).toMatch(/drawn with the cast in the "storybook" design, and the channel draws no cast in it now/);
    expect(castMismatch('placeholder', 'storybook')).toMatch(/draws the cast in the "placeholder" design and the channel now uses "storybook"/);
  });
});

describe('loadStoryboard', () => {
  it('loads a storyboard that lacks configured languages and says which', () => {
    project.writeStoryboard(onlyLanguages(sampleStoryboard(), ['en']));
    const loaded = loadStoryboard(TOPIC, ['en', 'hi', 'te']);
    expect(loaded.missingLanguages).toEqual(['hi', 'te']);
    expect(loaded.warnings.join('\n')).toMatch(/Not ready for the daily job.*Hindi, Telugu/);
  });

  it('has nothing to say about a complete storyboard', () => {
    expect(loadStoryboard(TOPIC, ['en', 'hi', 'te']).missingLanguages).toEqual([]);
  });

  it('names the missing language when asked to produce it', async () => {
    project.writeStoryboard(onlyLanguages(sampleStoryboard(), ['en']));
    await expect(produce('silent')).rejects.toThrow(/no Hindi narration/);
  });
});

describe('the layout checks with the recorded voice', () => {
  // A badge that pops up a while after the message it is about has landed, in the text's own timing.
  const board = storyboardSchema.parse({
    schemaVersion: 1,
    topicId: TOPIC,
    title: 'Load Balancing',
    scenes: [
      {
        id: 'cue',
        visual: {
          type: 'diagram',
          rows: [['client'], ['server']],
          nodes: [
            {id: 'client', kind: 'client', label: 'Client'},
            {id: 'server', kind: 'server', label: 'Server'},
          ],
          edges: [{from: 'client', to: 'server'}],
          steps: [
            {at: 'send', do: 'send', path: ['client', 'server'], label: 'GET /cart'},
            {at: 'busy', do: 'badge', id: 'server', text: 'busy', color: 'amber'},
          ],
        },
        narration: {
          en: 'The client {send}sends a request to the server, and only after a long while does the server get {busy}busy with other work.',
          hi: 'Client server को एक {send}request भेजता है, और काफ़ी देर बाद server दूसरे काम में {busy}busy हो जाता है।',
        },
      },
      {
        id: 'end',
        visual: {type: 'diagram', rows: [['server']], nodes: [{id: 'server', kind: 'server', label: 'Server'}]},
        narration: {en: 'And one closing sentence about the server.', hi: 'और server के बारे में एक आख़िरी वाक्य।'},
      },
    ],
    youtube: {en: {title: 'Probe', description: 'Probe.', tags: [], hashtags: []}, hi: {title: 'Probe', description: 'Probe.', tags: [], hashtags: []}},
  });

  it('adds what only the timing of the take draws over something else to the warnings of the run', async () => {
    project.writeStoryboard(board);
    const {stages} = fakeStages();
    // In the take, "busy" follows right after the request has set off.
    stages.narrate = async (options) => {
      fs.writeFileSync(options.outputFile, 'voice');
      const estimate = estimateTiming(options.storyboard, options.language);
      const [first, ...rest] = estimate.scenes;
      const take = {...estimate, source: 'tts' as const, scenes: [{...first!, cueTimes: {...first!.cueTimes, busy: first!.cueTimes.send! + 0.2}}, ...rest]};
      return {voiceFile: options.outputFile, timing: take, stats: NARRATION_STATS, warnings: []};
    };
    const fact = 'the message label "GET /cart" is drawn over the badge "busy" on "server" on its way from "client" to "server"';
    // Checked with the timing estimated from its text, the storyboard has nothing to say about it.
    expect(loadStoryboard(TOPIC, project.config.languages).warnings.join('\n')).not.toContain(fact);

    const result = await produce('cached', stages);
    expect(result.warnings).toContain(`scenes[0].visual.steps[0]: only with the recorded Hindi voice, ${fact}. Set the badge from a later cue, once the message has arrived, or send the message without a label.`);
    // A run without the voice has only the estimate to go by.
    expect((await produce('silent')).warnings.join('\n')).not.toContain(fact);
  });

  it('says of a finding the estimate made too only what the take changes about it: the advice', async () => {
    // The review's case: a badge over the head of the arrow into its box, which a message comes into from the side.
    // In the text's own timing it pops up long after the message has landed; in the take, while the message lands
    // and the box is drawn larger, which takes the badge further over the arrow.
    const badged = storyboardSchema.parse({
      ...board,
      scenes: [
        {
          id: 'cue',
          visual: {
            type: 'diagram',
            rows: [['a1', 'b1'], ['c1', 'd1'], ['e1'], ['f1']],
            nodes: ['a1', 'b1', 'c1', 'd1', 'e1', 'f1'].map((id) => ({id, kind: 'server', label: id.toUpperCase()})),
            edges: [
              {from: 'b1', to: 'c1'},
              {from: 'c1', to: 'e1'},
              {from: 'd1', to: 'e1'},
              {from: 'e1', to: 'f1'},
            ],
            steps: [
              {at: 'go', do: 'send', path: ['b1', 'c1']},
              {at: 'mark', do: 'badge', id: 'c1', text: 'wrong tool'},
            ],
          },
          narration: {
            en: 'B1 {go}sends its log to C1, and a good while later, after some more words here, we {mark}mark C1 as the wrong one.',
            hi: 'B1 अपना log C1 को {go}भेजता है, और काफ़ी देर बाद, कुछ और बातों के बाद, हम C1 को {mark}wrong बताते हैं।',
          },
        },
        board.scenes[1]!,
      ],
    });
    project.writeStoryboard(badged);
    const fact = 'the badge "wrong tool" on "c1" covers the head of the arrow between it and "b1"';
    const estimated = loadStoryboard(TOPIC, project.config.languages).warnings.filter((warning) => warning.includes(fact));
    expect(estimated).toEqual([`scenes[0].visual.steps[1]: ${fact}. Keep it to 6 characters, or say it with the box's second line.`]);

    const {stages} = fakeStages();
    stages.narrate = async (options) => {
      fs.writeFileSync(options.outputFile, 'voice');
      const estimate = estimateTiming(options.storyboard, options.language);
      const [first, ...rest] = estimate.scenes;
      const take = {...estimate, source: 'tts' as const, scenes: [{...first!, cueTimes: {...first!.cueTimes, mark: first!.cueTimes.go! + 0.2}}, ...rest]};
      return {voiceFile: options.outputFile, timing: take, stats: NARRATION_STATS, warnings: []};
    };
    const result = await produce('cached', stages);
    expect(result.warnings.filter((warning) => warning.includes(fact))).toEqual([
      ...estimated,
      `scenes[0].visual.steps[1]: ${fact}, as the estimate found too. With the recorded Hindi voice, keep it to 4 characters, or say it with the box's second line.`,
    ]);
  });

  it('has nothing to add about a crowding the estimate found when the take changes only what draws the box larger', async () => {
    // The review's case: a badge that reaches the arrow into its box only while the box swells, as it does when the
    // message lands and when the box is pinged. Whether the badge is up when the message lands depends on the timing.
    const crowding = (hi: string) =>
      storyboardSchema.parse({
        ...board,
        scenes: [
          {
            id: 'cue',
            visual: {
              type: 'diagram',
              rows: [['a1', 'b1'], ['c1', 'd1'], ['e1'], ['f1']],
              nodes: ['a1', 'b1', 'c1', 'd1', 'e1', 'f1'].map((id) => ({id, kind: 'server', label: id.toUpperCase()})),
              edges: [
                {from: 'b1', to: 'c1'},
                {from: 'c1', to: 'e1'},
                {from: 'd1', to: 'e1'},
                {from: 'e1', to: 'f1'},
              ],
              steps: [
                {at: 'go', do: 'send', path: ['b1', 'c1']},
                {at: 'mark', do: 'badge', id: 'c1', text: 'leader'},
                {at: 'ping', do: 'pulse', ids: ['c1']},
              ],
            },
            narration: {en: 'B1 {go}sends its log to C1, {mark}the leader, and after a few more words of this sentence it is {ping}pinged.', hi},
          },
          board.scenes[1]!,
        ],
      });
    const fact = 'the badge "leader" on "c1" crowds the arrow between it and "b1"';
    const cases = [
      // In the text's own timing the badge is up as the message lands; in the take it comes long after.
      {hi: 'B1 अपना log C1 को {go}भेजता {mark}है, और C1 leader बन जाता है, फिर बहुत देर बाद, कई और शब्दों के बाद, उसे {ping}ping किया जाता है।', mark: 2.5, causes: ['when a message reaches it and when a pulse step pings it', 'when a pulse step pings it']},
      // And the other way round.
      {hi: 'B1 अपना log C1 को {go}भेजता है, और काफ़ी देर बाद, कई और शब्दों के बाद, C1 {mark}leader बनता है, और फिर थोड़ी देर में उसे {ping}ping किया जाता है।', mark: 0.1, causes: ['when a pulse step pings it', 'when a message reaches it and when a pulse step pings it']},
    ];
    for (const {hi, mark, causes} of cases) {
      const crowded = crowding(hi);
      project.writeStoryboard(crowded);
      const {stages} = fakeStages();
      stages.narrate = async (options) => {
        fs.writeFileSync(options.outputFile, 'voice');
        const estimate = estimateTiming(options.storyboard, options.language);
        const [first, ...rest] = estimate.scenes;
        const take = {...estimate, source: 'tts' as const, scenes: [{...first!, cueTimes: {...first!.cueTimes, mark: first!.cueTimes.go! + mark}}, ...rest]};
        return {voiceFile: options.outputFile, timing: take, stats: NARRATION_STATS, warnings: []};
      };
      // The estimate and the take tell the crowding differently: what draws the box larger is not the same.
      const said = (timing: VoiceTiming): string[] => lintIssues(crowded, {timing}).filter((issue) => issue.fact === fact).map((issue) => /as it is for a moment (when .*)$/.exec(issue.explanation)?.[1] ?? '');
      const estimate = estimateTiming(crowded, 'hi');
      const [first, ...rest] = estimate.scenes;
      expect(said(estimate)).toEqual([causes[0]]);
      expect(said({...estimate, source: 'tts', scenes: [{...first!, cueTimes: {...first!.cueTimes, mark: first!.cueTimes.go! + mark}}, ...rest]})).toEqual([causes[1]]);

      const result = await produce('cached', stages);
      // The run says it once, as the estimate did, and nothing about the take: the author has nothing new to do.
      expect(result.warnings.filter((warning) => warning.includes(fact))).toHaveLength(1);
      expect(result.warnings.join('\n')).not.toMatch(/only with the recorded|as the estimate found too/);
    }
  });

  it('has nothing to add about a label crowding the estimate found when the take moves it to another leg of the way', async () => {
    // The review's case: a message from a through the tall box b to c, and b is changed at {flip}. In the text's own
    // timing b swells as the label comes down to it; in the take, a moment later, as the label leaves it for c.
    const db = (id: string, label: string) => ({id, kind: 'database', label, sub: 'primary node'});
    const crowding = (ping: boolean) =>
      storyboardSchema.parse({
        ...board,
        scenes: [
          {
            id: 'cue',
            visual: {
              type: 'diagram',
              rows: [['a', 'c'], ['b']],
              nodes: [db('a', 'Writer'), db('b', 'Relay'), db('c', 'Reader')],
              edges: [
                {from: 'a', to: 'b'},
                {from: 'b', to: 'c'},
              ],
              steps: [
                {at: 'go', do: 'send', path: ['a', 'b', 'c'], label: 'write 7'},
                {at: 'flip', do: 'set', id: 'b', color: 'amber'},
                ...(ping ? [{at: 'flip', do: 'pulse', ids: ['b']}] : []),
              ],
            },
            narration: {
              en: 'The writer {go}{flip}sends write seven through the relay to the reader, and the reader keeps it, and that is all for now.',
              hi: 'Writer {go}{flip}भेजता है write seven relay के ज़रिए reader तक, और reader उसे रख लेता है, बस इतना ही।',
            },
          },
          board.scenes[1]!,
        ],
      });
    const take = (storyboard: Parameters<typeof estimateTiming>[0]): VoiceTiming => {
      const estimate = estimateTiming(storyboard, 'hi');
      const [first, ...rest] = estimate.scenes;
      return {...estimate, source: 'tts', scenes: [{...first!, cueTimes: {...first!.cueTimes, flip: first!.cueTimes.go! + 0.45}}, ...rest]};
    };
    const fact = 'the message label "write 7" crowds the box "b"';
    const leg = (storyboard: Parameters<typeof estimateTiming>[0], timing: VoiceTiming): string[] =>
      lintIssues(storyboard, {timing}).filter((issue) => issue.fact === fact).map((issue) => /^on its way from "\w" to "\w"/.exec(issue.explanation)?.[0] ?? '');
    for (const ping of [false, true]) {
      const crowded = crowding(ping);
      project.writeStoryboard(crowded);
      // The estimate and the take find it on different legs of the way.
      expect(leg(crowded, estimateTiming(crowded, 'hi'))).toEqual(['on its way from "a" to "b"']);
      expect(leg(crowded, take(crowded))).toEqual(['on its way from "b" to "c"']);

      const {stages} = fakeStages();
      stages.narrate = async (options) => {
        fs.writeFileSync(options.outputFile, 'voice');
        return {voiceFile: options.outputFile, timing: take(options.storyboard), stats: NARRATION_STATS, warnings: []};
      };
      const said = (await produce('cached', stages)).warnings.filter((warning) => warning.includes(fact));
      // The estimate's warning, and from the take only what changes what the author can do: with a ping as well as the
      // set, the take leaves the set alone to move.
      expect(said).toEqual([
        ...loadStoryboard(TOPIC, project.config.languages).warnings.filter((warning) => warning.includes(fact)),
        ...(ping
          ? [`scenes[0].visual.steps[0]: ${fact}, as the estimate found too. With the recorded Hindi voice, cue the set step that changes it about a second before or after this message, or send this message without a label.`]
          : []),
      ]);
      expect(said).toHaveLength(ping ? 2 : 1);
      expect(said.join('\n')).not.toMatch(/only with the recorded/);
    }
  });
});
