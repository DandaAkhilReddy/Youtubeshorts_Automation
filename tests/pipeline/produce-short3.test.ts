/**
 * A produce run of the 3-minute Short, next to the 59-second one of the same topic: where each storyboard is read
 * from and where each video lands, what the stages are handed, and what the report records. The heavy stages are
 * stand-ins, as in produce.test.ts, so these run in milliseconds; tests/integration/short3.test.ts runs the real mix,
 * mux and gate.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {readWavMono} from '../../src/audio/pcm';
import {TOTAL_SAMPLES} from '../../src/core/constants';
import type {RenderProps} from '../../src/core/resolve';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {unpublishableReason} from '../../src/pipeline/daily';
import {inspectStoryboard, publishedNarrations, spokenFingerprint, voicedNarrations} from '../../src/pipeline/inspect';
import {languageFingerprint} from '../../src/pipeline/madeFrom';
import {PATHS, ROOT, outputPaths, storyboardDir, storyboardPath} from '../../src/pipeline/paths';
import {loadStoryboard, produceShort, sha256File, type ProduceReport, type ProduceStages} from '../../src/pipeline/produce';
import {NARRATION_STATS, TOPIC, fakeStages, sampleStoryboard, scratchProject, snapshot, type ScratchProject} from './project';

const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'shorts3', `${TOPIC}.json`);
const longStoryboard = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));

let project: ScratchProject;

/** Put a 3-minute storyboard where the project keeps those. */
const writeLong = (storyboard: StoryboardV2 = longStoryboard()): void => {
  fs.mkdirSync(PATHS.shorts3, {recursive: true});
  fs.writeFileSync(storyboardPath(storyboard.topicId, 'short3'), `${JSON.stringify(storyboard, null, 2)}\n`);
};

beforeEach(() => {
  project = scratchProject();
  project.config.audio.music = 'none';
  // The topic has both: its 59-second storyboard, and a 3-minute one.
  project.writeStoryboard(sampleStoryboard());
  writeLong();
});
afterEach(() => project.remove());

/** Stand-in stages that also keep what each was handed. */
function recordingStages(): {stages: ProduceStages; calls: string[]; handed: {mix: unknown[]; render: RenderProps[]; mux: unknown[][]; verify: unknown[][]}} {
  const {stages, calls} = fakeStages();
  const handed = {mix: [] as unknown[], render: [] as RenderProps[], mux: [] as unknown[][], verify: [] as unknown[][]};
  const {mixTrack, renderShort, muxShort, verifyShort} = stages;
  return {
    calls,
    handed,
    stages: {
      ...stages,
      mixTrack: async (options) => {
        handed.mix.push(options);
        return {...(await mixTrack(options)), samples: options.totalSamples ?? TOTAL_SAMPLES};
      },
      renderShort: async (props, output, options) => {
        handed.render.push(props);
        return renderShort(props, output, options);
      },
      muxShort: async (...args) => {
        handed.mux.push(args);
        return muxShort(...args);
      },
      verifyShort: async (...args) => {
        handed.verify.push(args);
        return verifyShort(...args);
      },
    },
  };
}

const long = (voice: 'tts' | 'cached' | 'silent', stages: Partial<ProduceStages> = fakeStages().stages) => produceShort({topicId: TOPIC, language: 'en', config: project.config, voice, format: 'short3'}, stages);
const short = (voice: 'tts' | 'cached' | 'silent', stages: Partial<ProduceStages> = fakeStages().stages) => produceShort({topicId: TOPIC, language: 'en', config: project.config, voice}, stages);

describe('where the storyboards of a format are kept', () => {
  it('keeps the 3-minute ones in content/shorts3, and reads each format from its own folder', () => {
    expect(path.relative(project.root, storyboardDir())).toBe(path.join('content', 'storyboards'));
    expect(path.relative(project.root, storyboardDir('short3'))).toBe(path.join('content', 'shorts3'));
    expect(path.relative(project.root, storyboardPath(TOPIC))).toBe(path.join('content', 'storyboards', `${TOPIC}.json`));
    expect(path.relative(project.root, storyboardPath(TOPIC, 'short3'))).toBe(path.join('content', 'shorts3', `${TOPIC}.json`));
    expect(loadStoryboard(TOPIC, project.config.languages).storyboard.schemaVersion).toBe(1);
    expect(loadStoryboard(TOPIC, project.config.languages, {format: 'short59'}).storyboard.schemaVersion).toBe(1);
    const loaded = loadStoryboard(TOPIC, project.config.languages, {format: 'short3'});
    expect(loaded.storyboard.schemaVersion).toBe(2);
    expect(loaded.storyboard.parts).toHaveLength(3);
    expect(loaded.sha256).toBe(sha256File(storyboardPath(TOPIC, 'short3')));
    // The channel of the tests publishes in three languages; this storyboard is written in English so far.
    expect(loaded.missingLanguages).toEqual(['hi', 'te']);
  });

  it('says which storyboard is missing, and refuses one of the other format in a folder', () => {
    fs.rmSync(storyboardPath(TOPIC, 'short3'));
    expect(() => loadStoryboard(TOPIC, project.config.languages, {format: 'short3'})).toThrow(`No 3-minute Short storyboard for "${TOPIC}" at ${path.join('content', 'shorts3', `${TOPIC}.json`)}`);
    fs.rmSync(storyboardPath(TOPIC));
    expect(() => loadStoryboard(TOPIC, project.config.languages)).toThrow(`No storyboard for "${TOPIC}" at ${path.join('content', 'storyboards', `${TOPIC}.json`)}`);
    // A 59-second storyboard saved among the 3-minute ones is not a 3-minute Short, and the other way round.
    fs.writeFileSync(storyboardPath(TOPIC, 'short3'), JSON.stringify(sampleStoryboard()));
    expect(() => loadStoryboard(TOPIC, project.config.languages, {format: 'short3'})).toThrow(/schemaVersion: this is a 59-second storyboard .* and a 3-minute Short .* was asked for/);
    fs.writeFileSync(storyboardPath(TOPIC), JSON.stringify(longStoryboard()));
    expect(() => loadStoryboard(TOPIC, project.config.languages)).toThrow(/schemaVersion: this is a 3-minute Short .* and a 59-second storyboard .* was asked for/);
  });

  it('does not count a 3-minute narration as voiced because the 59-second video of its topic is out', () => {
    fs.writeFileSync(PATHS.manualPosts, JSON.stringify({about: 'Handed over to be uploaded by hand.', posts: [{date: '2026-12-01', topicId: TOPIC, language: 'en', episode: 1, title: 'Load Balancing'}]}));
    const published = publishedNarrations();
    expect(published(sampleStoryboard(), 'en')).toBe(true);
    expect(published(longStoryboard(), 'en')).toBe(false);
    // So what the estimate finds in the 3-minute narration is an error, as for any narration still to be voiced: here,
    // over the budget of its 13 scenes.
    const tooLong = longStoryboard();
    tooLong.scenes[7]!.narration.en = `${tooLong.scenes[7]!.narration.en} ${'And then a little more, and more again. '.repeat(5)}`;
    const inspection = inspectStoryboard(tooLong, ['en'], {format: 'short3'});
    expect(inspection.ok).toBe(false);
    // Too many characters, and, since the words added cue no step, a picture that stands while they are said.
    expect(inspection.issues.filter((issue) => issue.level === 'error').map((issue) => issue.path)).toEqual(['narration.en', 'scenes[7].visual']);
    // Told that it is voiced, the same check only warns: so it matters that the records do not say so.
    expect(inspectStoryboard(tooLong, ['en'], {format: 'short3', voiced: () => true}).ok).toBe(true);
  });
});

describe('a 3-minute Short handed over', () => {
  /** The posts of content/manual-posts.json, in the project. */
  const handOver = (...posts: object[]): void => fs.writeFileSync(PATHS.manualPosts, JSON.stringify({about: 'Handed over to be uploaded by hand.', posts}));
  const post = (spokenSha256: string | null, format: string | undefined = 'short3') => ({
    date: '2026-12-13',
    topicId: TOPIC,
    language: 'en',
    episode: 1,
    title: 'Load Balancing in 3 minutes',
    ...(format !== undefined ? {format} : {}),
    ...(spokenSha256 !== null ? {spokenSha256} : {}),
  });

  it('is identified by the words it says, with the cue markers left out', () => {
    const board = longStoryboard();
    const spoken = spokenFingerprint(board, 'en');
    expect(spoken).toMatch(/^[0-9a-f]{64}$/);
    // A marker moved, added or taken out leaves the words, and so the take, as they were.
    const moved = longStoryboard();
    moved.scenes[2]!.narration.en = `{early}${moved.scenes[2]!.narration.en}`;
    expect(spokenFingerprint(moved, 'en')).toBe(spoken);
    // A word changed, or moved across scenes, makes another narration.
    const changed = longStoryboard();
    changed.scenes[2]!.narration.en = `${changed.scenes[2]!.narration.en} Really.`;
    expect(spokenFingerprint(changed, 'en')).not.toBe(spoken);
    const across = longStoryboard();
    const [last, ...rest] = across.scenes[2]!.narration.en.split(' ').reverse();
    across.scenes[2]!.narration.en = rest.reverse().join(' ');
    across.scenes[3]!.narration.en = `${last} ${across.scenes[3]!.narration.en}`;
    expect(spokenFingerprint(across, 'en')).not.toBe(spoken);
    // A language a scene has no narration in has no take.
    expect(spokenFingerprint(board, 'hi')).toBeNull();
  });

  it('counts as voiced when a post of its format records the words it says now, and as a new narration once they change', () => {
    const board = longStoryboard();
    const spoken = spokenFingerprint(board, 'en')!;
    handOver(post(spoken));
    expect(publishedNarrations()(board, 'en')).toBe(true);
    // Not held to the length of a 59-second take, which a 3-minute narration is three times over.
    expect(voicedNarrations()(board, 'en')).toBe(true);
    // Nor in a language it was not handed over in.
    expect(publishedNarrations()(board, 'hi')).toBe(false);
    // A cue marker moved since re-times a step: the same take, still voiced.
    const moved = longStoryboard();
    const raw = moved.scenes[3]!.narration.en;
    const first = raw.match(/\{[a-z][a-z0-9_-]*\}/)![0];
    moved.scenes[3]!.narration.en = `${first}${raw.replace(first, '')}`;
    expect(spokenFingerprint(moved, 'en')).toBe(spoken);
    expect(voicedNarrations()(moved, 'en')).toBe(true);
    // One word changed: a narration still to be voiced.
    const changed = longStoryboard();
    changed.scenes[3]!.narration.en = `${changed.scenes[3]!.narration.en} Really.`;
    expect(publishedNarrations()(changed, 'en')).toBe(false);
    expect(voicedNarrations()(changed, 'en')).toBe(false);
  });

  it('counts for the 3-minute storyboard only, as a 59-second post counts for the 59-second one only', () => {
    handOver(post(spokenFingerprint(longStoryboard(), 'en')));
    expect(publishedNarrations()(longStoryboard(), 'en')).toBe(true);
    expect(publishedNarrations()(sampleStoryboard(), 'en')).toBe(false);
    // A 3-minute post without the words of its take, as the first ones were recorded, makes nothing voiced.
    handOver(post(null));
    expect(publishedNarrations()(longStoryboard(), 'en')).toBe(false);
    // A post of a topic remade: the one of the words it says now counts, whichever comes first.
    handOver(post('0'.repeat(64)), post(spokenFingerprint(longStoryboard(), 'en')));
    expect(publishedNarrations()(longStoryboard(), 'en')).toBe(true);
  });

  it('makes what the estimate finds warnings, as for any narration voiced already', () => {
    // Over the budget of its 13 scenes.
    const tooLong = longStoryboard();
    tooLong.scenes[7]!.narration.en = `${tooLong.scenes[7]!.narration.en} ${'And then a little more, and more again. '.repeat(5)}`;
    expect(inspectStoryboard(tooLong, ['en'], {format: 'short3'}).ok).toBe(false);
    handOver(post(spokenFingerprint(tooLong, 'en')));
    const voiced = inspectStoryboard(tooLong, ['en'], {format: 'short3'});
    expect(voiced.ok).toBe(true);
    expect(voiced.issues.filter((issue) => issue.path === 'narration.en').map((issue) => issue.level)).toEqual(['warning']);
  });

  it('is recorded from the report of the run that made it: a run with a voice writes the words it says, a silent one none', async () => {
    await long('cached');
    const report = JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en', 'final', 'short3').report, 'utf8')) as ProduceReport;
    expect(report.spokenSha256).toBe(spokenFingerprint(longStoryboard(), 'en'));
    await long('silent');
    const preview = JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en', 'preview', 'short3').report, 'utf8')) as ProduceReport;
    expect(preview).not.toHaveProperty('spokenSha256');
    // A 59-second Short records none: its posts go by topic.
    await short('cached');
    expect(JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en').report, 'utf8'))).not.toHaveProperty('spokenSha256');
  });
});

describe('where the videos of a format land', () => {
  it('keeps everything of a 3-minute Short in a folder of its own inside the topic, named after the format', () => {
    const inTopic = (file: string): string => path.relative(path.join(project.root, 'out', TOPIC, 'en'), file);
    expect(inTopic(outputPaths(TOPIC, 'en').video)).toBe(`${TOPIC}-en.mp4`);
    expect(inTopic(outputPaths(TOPIC, 'en', 'final', 'short59').video)).toBe(`${TOPIC}-en.mp4`);
    const final = outputPaths(TOPIC, 'en', 'final', 'short3');
    expect(inTopic(final.video)).toBe(path.join('short3', `${TOPIC}-en-short3.mp4`));
    expect(inTopic(final.captions)).toBe(path.join('short3', `${TOPIC}-en-short3.srt`));
    expect(inTopic(final.report)).toBe(path.join('short3', 'report.json'));
    expect(inTopic(final.stills)).toBe(path.join('short3', 'stills'));
    expect(inTopic(final.sheets)).toBe(path.join('short3', 'sheets'));
    expect(inTopic(outputPaths(TOPIC, 'en', 'preview', 'short3').video)).toBe(path.join('short3', 'preview', `${TOPIC}-en-short3.preview.mp4`));
    expect(inTopic(outputPaths(TOPIC, 'en', {sample: 'blackboard'}, 'short3').video)).toBe(path.join('short3', 'templates', 'blackboard', `${TOPIC}-en-short3.blackboard.mp4`));
    expect(inTopic(outputPaths(TOPIC, 'en').sheets)).toBe('sheets');
  });

  it('makes the two videos of a topic side by side, neither touching the other', async () => {
    await short('cached');
    const dir = outputPaths(TOPIC, 'en').dir;
    const insideLong = (relative: string): boolean => relative.split(path.sep)[0] === 'short3';
    const before = snapshot(dir, insideLong);
    expect(Object.keys(before).sort()).toEqual([`${TOPIC}-en.mp4`, `${TOPIC}-en.srt`, 'mix.wav', 'props.json', 'report.json', 'timing.json', 'video-silent.mp4', 'voice.wav']);

    const result = await long('cached');
    expect(result.video).toBe(outputPaths(TOPIC, 'en', 'final', 'short3').video);
    expect(result.captions).toBe(outputPaths(TOPIC, 'en', 'final', 'short3').captions);
    await long('silent');
    expect(snapshot(dir, insideLong)).toEqual(before);
    expect(Object.keys(snapshot(path.join(dir, 'short3'), (relative) => relative.split(path.sep)[0] === 'preview')).sort()).toEqual([
      `${TOPIC}-en-short3.mp4`,
      `${TOPIC}-en-short3.srt`,
      'mix.wav',
      'props.json',
      'report.json',
      'timing.json',
      'video-silent.mp4',
      'voice.wav',
    ]);

    // And the other way round: the 59-second run leaves the 3-minute files alone, and is still what upload looks at.
    const longBefore = snapshot(path.join(dir, 'short3'));
    await short('cached');
    await short('silent');
    expect(snapshot(path.join(dir, 'short3'))).toEqual(longBefore);
    expect(unpublishableReason(TOPIC, 'en')).toBeNull();
  });
});

describe('a run of the 3-minute Short', () => {
  it('hands every stage the length worked out for this one video, and records the format', async () => {
    const {stages, handed} = recordingStages();
    const result = await long('cached', stages);
    const out = outputPaths(TOPIC, 'en', 'final', 'short3');

    // The stand-in voice is the estimate, relabelled as a take: 2,301 characters at the English rate.
    const timing = {...estimateTiming(longStoryboard(), 'en'), source: 'tts' as const};
    const frames = Math.ceil((timing.scenes.at(-1)!.end + 1.5) * 30 - 1e-6);
    expect(frames).toBe(4549);

    const props = JSON.parse(fs.readFileSync(out.props, 'utf8')) as RenderProps;
    expect(props).toMatchObject({format: 'short3', width: 1080, height: 1920, durationInFrames: frames});
    expect(props.parts).toEqual(longStoryboard().parts);
    expect(props.subscribe!.map((window) => window.size)).toEqual(['small', 'full']);
    expect(handed.render).toEqual([props]);

    expect(handed.mix).toEqual([expect.objectContaining({voice: out.voice, output: out.mix, totalSamples: frames * 1600})]);
    expect(handed.mux).toEqual([[out.silentVideo, out.mix, out.video, {frames, seconds: frames / 30, samples: frames * 1600}]]);
    expect(handed.verify).toEqual([[out.video, {deep: true, format: 'short3', frames}]]);

    const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as ProduceReport;
    expect(report.format).toBe('short3');
    // What `verify --format short3 --frames <n>` is told, to hold the file to its plan again.
    expect(report.frames).toBe(frames);
    expect(report.verify.ok).toBe(true);
    expect(report.storyboardSha256).toBe(sha256File(storyboardPath(TOPIC, 'short3')));
    expect(report.storyboardLanguageSha256).toBe(languageFingerprint(longStoryboard(), 'en'));
    expect(report.videoSha256).toBe(sha256File(result.video));
    expect(result.narration).toEqual(NARRATION_STATS);
  });

  it('writes a caption track whose last line stays up after the last word, inside the video', async () => {
    await long('cached');
    const srt = fs.readFileSync(outputPaths(TOPIC, 'en', 'final', 'short3').captions, 'utf8');
    const stamps = [...srt.matchAll(/^(\d\d):(\d\d):(\d\d),(\d\d\d) --> (\d\d):(\d\d):(\d\d),(\d\d\d)$/gm)].map((match) => {
      const [h1, m1, s1, ms1, h2, m2, s2, ms2] = match.slice(1).map(Number) as [number, number, number, number, number, number, number, number];
      return {start: h1 * 3600 + m1 * 60 + s1 + ms1 / 1000, end: h2 * 3600 + m2 * 60 + s2 + ms2 / 1000};
    });
    expect(stamps.length).toBeGreaterThan(40);
    const lastWord = estimateTiming(longStoryboard(), 'en').scenes.at(-1)!.end;
    expect(stamps.at(-1)!.start).toBeGreaterThan(140);
    expect(stamps.at(-1)!.end).toBeGreaterThan(lastWord);
    expect(stamps.at(-1)!.end).toBeLessThanOrEqual(4549 / 30);
    // The whole narration, to its last words.
    expect(srt.trimEnd().split('\n').at(-1)).toMatch(/the next one\.$/);
    expect(srt).toContain('Why does your app crash');
  });

  it('writes a silent voice track and a silent mix of exactly the video\'s length when it has no voice and no bed', async () => {
    const {stages, calls, handed} = recordingStages();
    const result = await long('silent', stages);
    const out = outputPaths(TOPIC, 'en', 'preview', 'short3');
    expect(result.video).toBe(out.video);
    expect(result.captions).toBeNull();
    expect(calls).toEqual(['render', 'mux', 'verify']);
    const props = handed.render[0]!;
    const voice = readWavMono(out.voice)!;
    expect(voice).toHaveLength(props.durationInFrames! * 1600);
    expect(voice.every((sample) => sample === 0)).toBe(true);
    // Stereo, 16 bits, behind a 44-byte header.
    expect(fs.statSync(out.mix).size).toBe(44 + props.durationInFrames! * 1600 * 4);
    expect(handed.verify).toEqual([[out.video, {deep: false, format: 'short3', frames: props.durationInFrames}]]);
  });

  it('says what the picture does with the recorded voice when it stands longer than the estimate promised', async () => {
    const {stages} = fakeStages();
    // A take in which the agenda is read at half the speed the estimate assumed: its steps come twice as far apart.
    stages.narrate = async (options) => {
      const estimate = estimateTiming(options.storyboard, options.language);
      const agenda = estimate.scenes[1]!;
      const stretch = (time: number): number => (time <= agenda.start ? time : time >= agenda.end ? time + (agenda.end - agenda.start) : agenda.start + 2 * (time - agenda.start));
      const scenes = estimate.scenes.map((scene) => ({
        start: stretch(scene.start),
        end: stretch(scene.end),
        cueTimes: Object.fromEntries(Object.entries(scene.cueTimes).map(([id, time]) => [id, stretch(time)])),
        words: scene.words.map((word) => ({...word, start: stretch(word.start), end: stretch(word.end)})),
      }));
      fs.writeFileSync(options.outputFile, 'voice');
      return {voiceFile: options.outputFile, timing: {...estimate, source: 'tts', scenes}, stats: NARRATION_STATS, warnings: []};
    };
    const result = await long('cached', stages);
    const still = result.warnings.filter((warning) => /with the recorded English voice, nothing new is drawn/.test(warning));
    expect(still.length).toBeGreaterThan(0);
    expect(still[0]).toMatch(/^scenes\[1\]\.visual: with the recorded English voice, nothing new is drawn for \d\.\d s from \d+\.\d s, in scene "agenda"\.$/);
    // The estimate found none, and with the take as the estimate has it, none is said.
    expect((await long('cached')).warnings.filter((warning) => /nothing new is drawn/.test(warning))).toEqual([]);
  });

  it('refuses a storyboard the template does not pass before any stage runs', async () => {
    const broken = longStoryboard();
    broken.scenes[0]!.role = 'teach';
    writeLong(broken);
    const {stages, calls} = fakeStages();
    await expect(long('tts', stages)).rejects.toThrow(/Storyboard "load-balancing" is invalid:\nERROR scenes\[0\]\.role: the first scene of a 3-minute Short is its hook/);
    expect(calls).toEqual([]);
  });

  it('keeps one bed per topic for the format, as long as its longest video, apart from the 59-second bed', async () => {
    project.config.audio.music = 'pad';
    const {stages, handed} = recordingStages();
    await long('silent', stages);
    const bed = path.join(PATHS.audioCache, `pad-${TOPIC}-short3.wav`);
    expect((handed.mix[0] as {music: string}).music).toBe(bed);
    // 179 seconds, stereo, 16 bits.
    expect(fs.statSync(bed).size).toBe(44 + 179 * 48_000 * 4);
    expect(fs.existsSync(path.join(PATHS.audioCache, `pad-${TOPIC}.wav`))).toBe(false);
    // Made once: a second run, of whatever length its voice gives it, plays the same file.
    const made = fs.statSync(bed).mtimeMs;
    await long('cached', stages);
    expect(fs.statSync(bed).mtimeMs).toBe(made);
    expect((handed.mix[1] as {music: string}).music).toBe(bed);
  }, 120_000);
});

describe('a run of the 59-second Short, now that there are formats', () => {
  it('hands every stage exactly what it was handed before: no length, no format', async () => {
    const {stages, handed} = recordingStages();
    await short('cached', stages);
    const out = outputPaths(TOPIC, 'en');
    expect(handed.mix).toEqual([{voice: out.voice, music: null, musicGainDb: -16, targetLufs: -14, output: out.mix}]);
    expect(handed.mux).toEqual([[out.silentVideo, out.mix, out.video]]);
    expect(handed.verify).toEqual([[out.video, {deep: true}]]);
    expect(Object.keys(handed.render[0]!)).toEqual(['topicId', 'language', 'title', 'kicker', 'hook', 'episode', 'scenes', 'voiceEndFrame', 'captions', 'brand', 'audioSrc']);
    // Asked for by its name, it is the same run.
    const named = recordingStages();
    await produceShort({topicId: TOPIC, language: 'en', config: project.config, voice: 'cached', format: 'short59'}, named.stages);
    expect(named.handed.mix).toEqual(handed.mix);
    expect(named.handed.mux).toEqual(handed.mux);
    expect(named.handed.verify).toEqual(handed.verify);
    expect(named.handed.render).toEqual(handed.render);
  });

  it('records its format in the report, and is still the video upload looks at', async () => {
    await short('cached');
    const report = JSON.parse(fs.readFileSync(outputPaths(TOPIC, 'en').report, 'utf8')) as ProduceReport;
    expect(report.format).toBe('short59');
    expect(report.frames).toBe(1770);
    expect(unpublishableReason(TOPIC, 'en')).toBeNull();
    // A 3-minute Short of the topic, made or not, is nothing upload knows of.
    await long('cached');
    expect(unpublishableReason(TOPIC, 'en')).toBeNull();
    fs.rmSync(outputPaths(TOPIC, 'en').report);
    expect(unpublishableReason(TOPIC, 'en')).not.toBeNull();
  });

  it('writes its silent tracks at 2,832,000 samples, and its bed under the name it always had', async () => {
    project.config.audio.music = 'pad';
    const {stages, handed} = recordingStages();
    await short('silent', stages);
    expect(readWavMono(outputPaths(TOPIC, 'en', 'preview').voice)).toHaveLength(TOTAL_SAMPLES);
    const bed = path.join(PATHS.audioCache, `pad-${TOPIC}.wav`);
    expect((handed.mix[0] as {music: string}).music).toBe(bed);
    expect(fs.statSync(bed).size).toBe(44 + TOTAL_SAMPLES * 4);
  }, 60_000);
});
