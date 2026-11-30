/**
 * What a produce run leaves on disk, and what that allows to be uploaded.
 * The heavy stages are stand-ins, so these run in milliseconds.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {storyboardSchema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {narrationFingerprint, previewTiming, type SavedTiming} from '../../src/pipeline/inspect';
import {unpublishableReason} from '../../src/pipeline/daily';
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
    // The review's case: a badge over the head of the arrow into its box. In the text's own timing it pops up long
    // after the message has landed; in the take, while the message lands and the box is drawn larger.
    const tools = ['t1', 't2', 't3', 't4'];
    const badged = storyboardSchema.parse({
      ...board,
      scenes: [
        {
          id: 'cue',
          visual: {
            type: 'diagram',
            rows: [['agent'], tools],
            nodes: [{id: 'agent', kind: 'agent', label: 'Agent'}, ...tools.map((id) => ({id, kind: 'tool', label: 'Tool'}))],
            edges: tools.map((id) => ({from: 'agent', to: id})),
            steps: [
              {at: 'go', do: 'send', path: ['agent', 't2']},
              {at: 'mark', do: 'badge', id: 't2', text: 'wrong tool'},
            ],
          },
          narration: {
            en: 'The agent {go}calls the second tool, and a good while later, after some more words here, we {mark}mark it as the wrong one.',
            hi: 'Agent दूसरे tool को {go}call करता है, और काफ़ी देर बाद, कुछ और बातों के बाद, हम उसे {mark}wrong tool बताते हैं।',
          },
        },
        board.scenes[1]!,
      ],
    });
    project.writeStoryboard(badged);
    const fact = 'the badge "wrong tool" on "t2" covers the head of the arrow between it and "agent"';
    const estimated = loadStoryboard(TOPIC, project.config.languages).warnings.filter((warning) => warning.includes(fact));
    expect(estimated).toEqual([`scenes[0].visual.steps[1]: ${fact}. Keep it to 5 characters, or say it with the box's second line.`]);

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
});
